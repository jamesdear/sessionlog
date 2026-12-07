import type { LocalAscent } from '../store/records';
import { vStep } from './level';

/**
 * Flash model: how likely I am to flash a boulder, as a function of its V grade, time and
 * wall angle. Unlike the level score (lib/level.ts), this IS a fitted model, and its
 * numbers come with uncertainty.
 *
 *   P(flash) = 1 / (1 + 4^(v − L(t) − d_style))
 *
 *   v        the route's V grade on the even ladder (vStep: V0 = 0, V0+ = 1/3, VB = −1)
 *   L(t)     my level: the grade I flash half the time. A cubic B-spline in time with knots
 *            at quantiles of my climbing dates, so long breaks get no knots of their own
 *   4        odds against a flash ×4 per V grade, fixed (fitted: 4.09, 95% 3.5–5.1)
 *   d_style  an offset per wall angle (climbers' top-voted style, plus the gym's tags),
 *            shrunk towards 0 by a normal prior of sd 1 grade so a style flashed every
 *            time stays finite
 *
 * Only routes I eventually sent are used: I always log the failed goes on a route I go
 * on to send, but not reliably on routes I give up on, so "flashed or not" is only
 * trustworthy for sent routes. All grades are used. Intervals are 90%, from the curvature
 * of the fit (Laplace approximation), not bootstrapped.
 */

export const BASE = 4;
const K = Math.log(BASE);
const KNOTS = 6;
const DEGREE = 3;
const PRIOR_SD = 1;
const MIN_STYLE_ROUTES = 8;
const Z90 = 1.6449;
const YEAR = 365.25 * 24 * 3600 * 1000;

/** Climbers' trait votes and the gym's tags for one route (personal/routeTraits.ts). */
export type RouteTraits = {
  id: string;
  /** The gym's tags. */
  style: string | null;
  styles: string[];
  holds: string[];
  skills: string[];
  /** Climbers' vote counts per category, e.g. { styles: { OVERHANG: 2 } }. */
  votes: { styles?: Record<string, number>; holds?: Record<string, number>; skills?: Record<string, number> };
};

/** The wall angles a route counts as: the top-voted style (ties included) plus the gym's tags. */
export function wallAngles(t: RouteTraits | undefined): string[] {
  if (!t) return [];
  const out = new Set<string>();
  const counts = t.votes.styles ?? {};
  const top = Math.max(0, ...Object.values(counts));
  if (top > 0) for (const [k, n] of Object.entries(counts)) if (n === top) out.add(k);
  for (const s of t.styles.length ? t.styles : t.style ? [t.style] : []) out.add(s);
  return [...out].sort();
}

export type FlashRow = { route: string; ts: number; t: number; v: number; flashed: boolean; angles: string[] };

/** One row per HUECO boulder I sent: its grade, when I first tried it, and whether that first go was a send. */
export function flashRows(ascents: LocalAscent[], traits: Map<string, RouteTraits>): { rows: FlashRow[]; t0: number } {
  const byRoute = new Map<string, LocalAscent[]>();
  for (const a of ascents) {
    if (a.route.type !== 'BOULDER' || a.route.system !== 'HUECO') continue;
    const list = byRoute.get(a.route.id);
    if (list) list.push(a);
    else byRoute.set(a.route.id, [a]);
  }
  let t0 = Infinity;
  for (const a of ascents) t0 = Math.min(t0, a.ts);
  const rows: FlashRow[] = [];
  for (const [route, list] of byRoute) {
    list.sort((x, y) => x.ts - y.ts);
    if (!list.some((a) => a.outcome !== 'attempt')) continue;
    const first = list[0];
    const v = vStep(first.route.grade);
    if (v == null) continue;
    const flashed = first.outcome === 'flash' || (first.outcome === 'top' && first.tries === 1 && !first.isRepeat);
    rows.push({ route, ts: first.ts, t: (first.ts - t0) / YEAR, v, flashed, angles: wallAngles(traits.get(route)) });
  }
  rows.sort((a, b) => a.ts - b.ts);
  return { rows, t0 };
}

// ---------- cubic B-spline basis, as scikit-learn's SplineTransformer(knots='quantile', extrapolation='constant') ----------

function percentile(sorted: number[], p: number) {
  const i = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(i);
  return lo + 1 < sorted.length ? sorted[lo] + (i - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo];
}

export class Spline {
  knots: number[];
  lo: number;
  hi: number;
  n: number;

  constructor(xs: number[], nKnots = KNOTS) {
    const s = [...xs].sort((a, b) => a - b);
    const base = Array.from({ length: nKnots }, (_, i) => percentile(s, (100 * i) / (nKnots - 1)));
    const dMin = base[1] - base[0];
    const dMax = base[nKnots - 1] - base[nKnots - 2];
    const pre = Array.from({ length: DEGREE }, (_, i) => base[0] - dMin * (DEGREE - i));
    const post = Array.from({ length: DEGREE }, (_, i) => base[nKnots - 1] + dMax * (i + 1));
    this.knots = [...pre, ...base, ...post];
    this.lo = base[0];
    this.hi = base[nKnots - 1];
    this.n = this.knots.length - DEGREE - 1;
  }

  /** The basis functions at x (held at the boundary value outside the data). */
  at(x: number): number[] {
    const xc = Math.min(Math.max(x, this.lo), this.hi - 1e-12 * Math.max(1, Math.abs(this.hi)));
    const t = this.knots;
    // Cox–de Boor, degree 0 up to DEGREE
    let b: number[] = t.slice(0, -1).map((_, i) => (t[i] <= xc && xc < t[i + 1] ? 1 : 0));
    for (let d = 1; d <= DEGREE; d++) {
      const nb: number[] = [];
      for (let i = 0; i < t.length - d - 1; i++) {
        const l = t[i + d] > t[i] ? ((xc - t[i]) / (t[i + d] - t[i])) * b[i] : 0;
        const r = t[i + d + 1] > t[i + 1] ? ((t[i + d + 1] - xc) / (t[i + d + 1] - t[i + 1])) * b[i + 1] : 0;
        nb.push(l + r);
      }
      b = nb;
    }
    return b.slice(0, this.n);
  }
}

// ---------- small dense linear algebra ----------

/** Inverse of a symmetric positive-definite matrix (Cholesky). */
function invSPD(a: number[][]): number[][] {
  const n = a.length;
  const L = a.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = a[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  const inv = a.map(() => new Array(n).fill(0));
  for (let c = 0; c < n; c++) {
    const y = new Array(n).fill(0);
    for (let i = 0; i < n; i++) {
      let s = i === c ? 1 : 0;
      for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
      y[i] = s / L[i][i];
    }
    for (let i = n - 1; i >= 0; i--) {
      let s = y[i];
      for (let k = i + 1; k < n; k++) s -= L[k][i] * inv[k][c];
      inv[i][c] = s / L[i][i];
    }
  }
  return inv;
}

const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
const quad = (x: number[], m: number[][]) => x.reduce((s, xi, i) => s + xi * dot(m[i], x), 0);

// ---------- the fit ----------

export type FlashFit = {
  rows: FlashRow[];
  t0: number;
  spline: Spline;
  angles: string[];
  /** spline coefficients, then one offset per angle */
  theta: number[];
  cov: number[][];
  converged: boolean;
};

/**
 * Penalised maximum likelihood by Newton's method; cov is the inverse Hessian at the optimum.
 * withAngles: fit the wall-angle offsets too. Leave them out for the level over time: with
 * them, L(t) becomes my level on a route with no angle data, not my level overall.
 */
export function fitFlash(rows: FlashRow[], t0: number, withAngles = false): FlashFit | null {
  if (rows.length < 30) return null;
  const spline = new Spline(rows.map((r) => r.t));
  const counts = new Map<string, number>();
  if (withAngles) for (const r of rows) for (const a of r.angles) counts.set(a, (counts.get(a) ?? 0) + 1);
  const angles = [...counts].filter(([, n]) => n >= MIN_STYLE_ROUTES).map(([a]) => a).sort();
  const ns = spline.n;
  const p = ns + angles.length;
  const X = rows.map((r) => [...spline.at(r.t), ...angles.map((a) => (r.angles.includes(a) ? 1 : 0))]);
  // prior precision: offsets ~ N(0, PRIOR_SD²); a whisper of ridge on the spline keeps it finite
  const prec = Array.from({ length: p }, (_, i) => (i < ns ? 1e-6 : 1 / PRIOR_SD ** 2));

  const objective = (th: number[]) => {
    let f = 0;
    rows.forEach((r, i) => {
      const z = K * (dot(X[i], th) - r.v);
      f += Math.log1p(Math.exp(-Math.abs(z))) + Math.max(z, 0) - (r.flashed ? z : 0);
    });
    return f + th.reduce((s, x, i) => s + 0.5 * prec[i] * x * x, 0);
  };

  let th = [...new Array(ns).fill(4.5), ...new Array(angles.length).fill(0)];
  let f = objective(th);
  let H: number[][] = [];
  let converged = false;
  for (let it = 0; it < 100; it++) {
    const g = th.map((x, i) => prec[i] * x);
    H = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => (i === j ? prec[i] : 0)));
    rows.forEach((r, i) => {
      const x = X[i];
      const z = K * (dot(x, th) - r.v);
      const q = 1 / (1 + Math.exp(-z));
      const w = q * (1 - q) * K * K;
      for (let a = 0; a < p; a++) {
        if (!x[a]) continue;
        g[a] += (q - (r.flashed ? 1 : 0)) * K * x[a];
        for (let b = 0; b < p; b++) if (x[b]) H[a][b] += w * x[a] * x[b];
      }
    });
    const step = invSPD(H).map((row) => -dot(row, g));
    let s = 1;
    let next = th.map((x, i) => x + s * step[i]);
    let fn = objective(next);
    while (fn > f && s > 1e-6) {
      s /= 2;
      next = th.map((x, i) => x + s * step[i]);
      fn = objective(next);
    }
    const done = f - fn < 1e-9;
    th = next;
    f = fn;
    if (done) {
      converged = true;
      break;
    }
  }
  return { rows, t0, spline, angles, theta: th, cov: invSPD(H), converged };
}

export type Estimate = { value: number; lo: number; hi: number };

function estimate(x: number[], fit: FlashFit): Estimate {
  const value = dot(x, fit.theta);
  const sd = Math.sqrt(Math.max(quad(x, fit.cov), 0));
  return { value, lo: value - Z90 * sd, hi: value + Z90 * sd };
}

/** My level (50% flash grade) at a time, before any wall-angle offset. */
export function levelAt(fit: FlashFit, ts: number): Estimate {
  return estimate([...fit.spline.at((ts - fit.t0) / YEAR), ...fit.angles.map(() => 0)], fit);
}

export type Gap = { from: number; to: number };

/**
 * Breaks in my climbing: stretches of over `minDays` with no logged session of any kind
 * (any climb, any outcome, any grade system), from the last session before to the first after.
 * With `now`, the stretch since the last session counts too, once it passes `minDays`.
 */
export function sessionGaps(ascents: LocalAscent[], now?: number, minDays = 60): Gap[] {
  const ts = ascents.map((a) => a.ts).sort((a, b) => a - b);
  if (now != null && ts.length) ts.push(now);
  const gaps: Gap[] = [];
  for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > minDays * 24 * 3600 * 1000) gaps.push({ from: ts[i - 1], to: ts[i] });
  return gaps;
}

export type LevelPoint = Estimate & { month: string; ts: number; routes: number; breakBefore: boolean };

/**
 * Level for every month with a sent route, placed at the average date of that month's routes
 * (so a point never lands inside a break); breakBefore marks a gap (sessionGaps) since the
 * previous point.
 */
export function levelSeries(fit: FlashFit, gaps: Gap[] = []): LevelPoint[] {
  const months = new Map<string, number[]>();
  for (const r of fit.rows) {
    const d = new Date(r.ts);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.set(key, [...(months.get(key) ?? []), r.ts]);
  }
  let prev: number | null = null;
  return [...months.keys()].sort().map((month) => {
    const tss = months.get(month)!;
    const ts = tss.reduce((a, b) => a + b, 0) / tss.length;
    const p = prev;
    const breakBefore = p != null && gaps.some((g) => g.from < ts && g.to > p);
    prev = ts;
    return { month, ts, routes: tss.length, breakBefore, ...levelAt(fit, ts) };
  });
}

export type AngleEstimate = Estimate & {
  angle: string;
  /** the angle's grade minus the reference: compared with my average route that has angle data */
  offset: Estimate;
  routes: number;
};

/**
 * 50% flash grade per wall angle. Time is my level averaged over the routes of the 12 months
 * to my last one (the curve's very end rests on few routes).
 *
 * The fit's offsets are relative to routes with NO angle data (about half of them), which
 * come out easier for their grade than voted routes, so raw offsets are mostly negative. The
 * reference is therefore my average route that HAS angle data: level + the route-weighted mean
 * offset, and each angle's `offset` is its difference from that, so an angle is "clear" when
 * it differs from my typical voted route, not from unvoted ones.
 */
export function byAngle(fit: FlashFit): { reference: Estimate; angles: AngleEstimate[] } {
  const last = fit.rows[fit.rows.length - 1].ts;
  const recent = fit.rows.filter((r) => last - r.ts < YEAR);
  const sBar = new Array(fit.spline.n).fill(0);
  for (const r of recent) fit.spline.at(r.t).forEach((b, i) => (sBar[i] += b / recent.length));
  const routes = fit.angles.map((angle) => fit.rows.filter((r) => r.angles.includes(angle)).length);
  const total = routes.reduce((x, y) => x + y, 0);
  const wBar = routes.map((n) => n / total);
  const noTime = sBar.map(() => 0);
  const reference = estimate([...sBar, ...wBar], fit);
  const angles = fit.angles.map((angle, j) => {
    const e = wBar.map((_, i) => (i === j ? 1 : 0));
    return {
      angle,
      routes: routes[j],
      offset: estimate([...noTime, ...e.map((x, i) => x - wBar[i])], fit),
      ...estimate([...sBar, ...e], fit),
    };
  });
  return { reference, angles: angles.sort((x, y) => y.value - x.value) };
}

/** P(flash) for a route of grade v at a time, given its wall angles. */
export function pFlash(fit: FlashFit, ts: number, v: number, angles: string[] = []): number {
  const x = [...fit.spline.at((ts - fit.t0) / YEAR), ...fit.angles.map((a) => (angles.includes(a) ? 1 : 0))];
  return 1 / (1 + BASE ** (v - dot(x, fit.theta)));
}
