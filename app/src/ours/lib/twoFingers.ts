/**
 * Two fingers on a plan that can be zoomed, turned and moved (FloorPlan): where the plan goes
 * as they move. Pure (worklets, no React), so scripts test it.
 *
 * The plan is drawn translated, turned and scaled about its centre:
 *   screen = T + R(r) · (s · P), both from the middle of the box.
 * The point of the plan under the fingers when they came down stays under them: they pinch to
 * zoom about it, turn about it and drag it. The turn waits until they've turned `turnAfter`
 * (a pinch is never quite straight), then follows from there without a jump.
 */

export type Pt = { x: number; y: number };
export type View = { s: number; r: number; tx: number; ty: number };
/** When the fingers came down: the view then, the plan point under them, their spread and angle. */
export type TwoStart = { s: number; r: number; px: number; py: number; d: number; a: number };

/** The point of the plan (from its centre) under a screen point (from the box's middle). */
export function toPlan(v: View, x: number, y: number): Pt {
  'worklet';
  const dx = x - v.tx;
  const dy = y - v.ty;
  const c = Math.cos(-v.r);
  const sn = Math.sin(-v.r);
  return { x: (dx * c - dy * sn) / v.s, y: (dx * sn + dy * c) / v.s };
}

/** The translation that puts plan point (px, py) at screen point (fx, fy), at zoom s and turn a. */
export function placeAt(px: number, py: number, fx: number, fy: number, s: number, a: number): Pt {
  'worklet';
  const c = Math.cos(a);
  const sn = Math.sin(a);
  return { x: fx - s * (px * c - py * sn), y: fy - s * (px * sn + py * c) };
}

const mid = (p0: Pt, p1: Pt, box: { w: number; h: number }): Pt => {
  'worklet';
  return { x: (p0.x + p1.x) / 2 - box.w / 2, y: (p0.y + p1.y) / 2 - box.h / 2 };
};

/** Two fingers down (or a new pair, after a third lifts): what's under them, how far apart and at what angle. */
export function twoDown(v: View, p0: Pt, p1: Pt, box: { w: number; h: number }): TwoStart {
  'worklet';
  const f = mid(p0, p1, box);
  const p = toPlan(v, f.x, f.y);
  return { s: v.s, r: v.r, px: p.x, py: p.y, d: Math.hypot(p1.x - p0.x, p1.y - p0.y), a: Math.atan2(p1.y - p0.y, p1.x - p0.x) };
}

/**
 * The view for fingers now at p0, p1. `turning`: whether the turn has started; when it starts
 * here, the start is moved on by `turnAfter` so the plan turns from where it is (returned as
 * `start`, to keep).
 */
export function twoMove(
  g: TwoStart,
  turning: boolean,
  p0: Pt,
  p1: Pt,
  box: { w: number; h: number },
  o: { minZoom: number; maxZoom: number; turnAfter: number },
): View & { turning: boolean; start: TwoStart } {
  'worklet';
  const f = mid(p0, p1, box);
  const d = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  let da = Math.atan2(p1.y - p0.y, p1.x - p0.x) - g.a;
  da = Math.atan2(Math.sin(da), Math.cos(da)); // −π … π
  let start = g;
  if (!turning && Math.abs(da) > o.turnAfter) {
    turning = true;
    start = { ...g, a: g.a + Math.sign(da) * o.turnAfter };
    da -= Math.sign(da) * o.turnAfter;
  }
  const s = Math.min(o.maxZoom, Math.max(o.minZoom, (g.s * d) / Math.max(1, g.d)));
  const r = turning ? g.r + da : g.r;
  const t = placeAt(g.px, g.py, f.x, f.y, s, r);
  return { s, r, tx: t.x, ty: t.y, turning, start };
}
