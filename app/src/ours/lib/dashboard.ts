import { vStep } from '../../lib/level';
import type { SessionView } from '../../personal/sessionize';
import type { LocalAscent } from '../../store/records';

/**
 * Plain counts for the Home dashboard. Nothing here is fitted: every figure is a count or
 * a maximum over a time window, so it can be checked by hand against the logbook.
 *
 * Session figures cover any activity; the bouldering figures use V-graded gym boulders,
 * the same set the flash level and the performance score use.
 */

export const DAY = 24 * 3600 * 1000;

const isBoulder = (a: LocalAscent) => a.route.type === 'BOULDER' && a.route.system === 'HUECO';
const inWindow = (ts: number, from: number, to: number) => ts >= from && ts < to;

/** What other activities a session may hold, beside gym climbs (ours/data.ts attaches them). */
type Extras = Partial<Record<'moon' | 'bleau' | 'topo' | 'training', unknown[]>>;

/**
 * A session that holds something: climbs of any kind, training, or notes (an empty one just
 * started doesn't count). A MoonBoard evening or a Font day is a session like a gym one.
 */
export const hasContent = (v: SessionView & Extras) =>
  v.ascents.length > 0 || !!v.notes || !!v.moon?.length || !!v.bleau?.length || !!v.topo?.length || !!v.training?.length;

/** The most recent session that's over and holds something. */
export const lastSession = <V extends SessionView & Extras>(views: V[]): V | null =>
  views.find((v) => !v.open && hasContent(v)) ?? null;

export type SessionWindow = { sessions: number; time: number };

/** Sessions started in [from, to), and their total time. */
export function sessionWindow(views: (SessionView & Extras)[], from: number, to: number): SessionWindow {
  let sessions = 0;
  let time = 0;
  for (const v of views) {
    if (!hasContent(v) || !inWindow(v.start, from, to)) continue;
    sessions++;
    time += Math.max(0, v.end - v.start);
  }
  return { sessions, time };
}

/** Sessions per week (Monday to Sunday) for the last `weeks` weeks, oldest first; the last is this week. */
export function weeklySessions(views: (SessionView & Extras)[], weeks: number, now: number): { from: number; count: number }[] {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // this Monday
  const starts = Array.from({ length: weeks }, (_, i) => {
    const w = new Date(d);
    w.setDate(d.getDate() - 7 * (weeks - 1 - i));
    return w.getTime();
  });
  const out = starts.map((from) => ({ from, count: 0 }));
  for (const v of views) {
    if (!hasContent(v)) continue;
    for (let i = out.length - 1; i >= 0; i--) {
      const to = i + 1 < out.length ? out[i + 1].from : Infinity;
      if (inWindow(v.start, out[i].from, to)) {
        out[i].count++;
        break;
      }
    }
  }
  return out;
}

export type BoulderWindow = {
  /** Distinct routes sent. */
  sent: number;
  /** Distinct routes flashed. */
  flashed: number;
  /** Routes tried in the window and not sent in it. */
  unsent: number;
};

/** Gym boulder counts for climbs logged in [from, to). */
export function boulderWindow(ascents: LocalAscent[], from: number, to: number): BoulderWindow {
  const sent = new Set<string>();
  const flashed = new Set<string>();
  const tried = new Set<string>();
  for (const a of ascents) {
    if (!isBoulder(a) || !inWindow(a.ts, from, to)) continue;
    tried.add(a.route.id);
    if (a.outcome !== 'attempt') sent.add(a.route.id);
    if (a.outcome === 'flash') flashed.add(a.route.id);
  }
  return { sent: sent.size, flashed: flashed.size, unsent: [...tried].filter((r) => !sent.has(r)).length };
}

export type Hardest = { ascent: LocalAscent; v: number };

/** The hardest V-graded gym boulder sent (or flashed) since `since`; the latest wins a tie. */
export function hardest(ascents: LocalAscent[], since: number, flashOnly = false): Hardest | null {
  let best: Hardest | null = null;
  for (const a of ascents) {
    if (!isBoulder(a) || a.ts < since) continue;
    if (flashOnly ? a.outcome !== 'flash' : a.outcome === 'attempt') continue;
    const v = vStep(a.route.grade);
    if (v == null) continue;
    if (!best || v > best.v || (v === best.v && a.ts > best.ascent.ts)) best = { ascent: a, v };
  }
  return best;
}

export type PyramidRow = { v: number; flashed: number; sent: number };

/**
 * Distinct routes sent since `since`, by whole V grade (V3+ counts as V3), hardest first.
 * A route counts once, as flashed if any of its sends was a flash.
 */
export function pyramid(ascents: LocalAscent[], since: number): PyramidRow[] {
  const best = new Map<string, { v: number; flash: boolean }>();
  for (const a of ascents) {
    if (!isBoulder(a) || a.ts < since || a.outcome === 'attempt') continue;
    const v = vStep(a.route.grade);
    if (v == null) continue;
    const cur = best.get(a.route.id);
    best.set(a.route.id, { v: Math.round(v), flash: (cur?.flash ?? false) || a.outcome === 'flash' });
  }
  const rows = new Map<number, PyramidRow>();
  for (const { v, flash } of best.values()) {
    const r = rows.get(v) ?? { v, flashed: 0, sent: 0 };
    if (flash) r.flashed++;
    else r.sent++;
    rows.set(v, r);
  }
  return [...rows.values()].sort((a, b) => b.v - a.v);
}

/** "V5", "VB" for a whole step. */
export const vLabel = (v: number) => (v < 0 ? 'VB' : `V${v}`);
