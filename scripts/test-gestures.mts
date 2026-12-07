// The gym plan's two-finger gesture (app/src/ours/lib/twoFingers.ts): the point under the
// fingers stays under them however they pinch, turn and slide; a small turn doesn't tilt it.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const G = await import(join(root, 'app/src/ours/lib/twoFingers.ts'));

const box = { w: 390, h: 600 };
const O = { minZoom: 0.8, maxZoom: 10, turnAfter: (12 * Math.PI) / 180 };
const near = (a: number, b: number, msg: string) => assert.ok(Math.abs(a - b) < 1e-6, `${msg}: ${a} vs ${b}`);
const deg = (d: number) => (d * Math.PI) / 180;

/** Fingers at angle `a`, `d` apart, about centre c (screen px). */
const fingers = (c: { x: number; y: number }, d: number, a: number) => [
  { x: c.x - (d / 2) * Math.cos(a), y: c.y - (d / 2) * Math.sin(a) },
  { x: c.x + (d / 2) * Math.cos(a), y: c.y + (d / 2) * Math.sin(a) },
];
/** Where plan point p is on screen (box coordinates) for view v. */
const onScreen = (v: any, p: { x: number; y: number }) => {
  const c = Math.cos(v.r);
  const s = Math.sin(v.r);
  return { x: box.w / 2 + v.tx + v.s * (p.x * c - p.y * s), y: box.h / 2 + v.ty + v.s * (p.x * s + p.y * c) };
};

// from several starting views (zoomed, turned, moved), fingers off-centre
for (const v0 of [
  { s: 1, r: 0, tx: 0, ty: 0 },
  { s: 3, r: deg(40), tx: -80, ty: 55 },
  { s: 1.7, r: deg(-130), tx: 120, ty: -200 },
]) {
  const c0 = { x: 90, y: 420 };
  const [a0, b0] = fingers(c0, 120, deg(20));
  const g = G.twoDown(v0, a0, b0, box);
  const under = { x: g.px, y: g.py };
  const at = onScreen(v0, under);
  near(at.x, c0.x, 'the point found is under the fingers (x)');
  near(at.y, c0.y, 'the point found is under the fingers (y)');

  // a pinch that wobbles 8°: zooms about the fingers, doesn't turn
  const [a1, b1] = fingers({ x: 110, y: 400 }, 200, deg(28));
  const v1 = G.twoMove(g, false, a1, b1, box, O);
  assert.equal(v1.turning, false, 'a small turn while pinching is not a turn');
  near(v1.r, v0.r, 'no tilt');
  near(v1.s, (v0.s * 200) / 120, 'zoom follows the spread');
  const p1 = onScreen(v1, under);
  near(p1.x, 110, 'the point stays under the fingers as they pinch (x)');
  near(p1.y, 400, 'the point stays under the fingers as they pinch (y)');

  // past the threshold it turns, starting from where it was (no jump), about the fingers
  let st = g;
  let turning = false;
  let prevR = v0.r;
  for (let k = 1; k <= 30; k++) {
    const c = { x: 90 + k * 3, y: 420 - k * 2 };
    const [a, b] = fingers(c, 120 + k, deg(20 + k * 3));
    const v = G.twoMove(st, turning, a, b, box, O);
    if (v.turning && !turning) {
      st = v.start;
      turning = true;
      assert.ok(Math.abs(v.r - v0.r) < deg(3.1), 'turning starts from where it was, no jump');
    }
    assert.ok(Math.abs(v.r - prevR) < deg(3.1), 'each step turns only as far as the fingers did');
    prevR = v.r;
    const p = onScreen(v, under);
    near(p.x, c.x, `step ${k}: under the fingers (x)`);
    near(p.y, c.y, `step ${k}: under the fingers (y)`);
  }
  assert.ok(turning, 'a real turn turns');
  near(prevR - v0.r, deg(90 - 12), 'turns as the fingers did, less what it waited for');
}

// across the ±180° line the turn carries on smoothly
{
  const v0 = { s: 1, r: 0, tx: 0, ty: 0 };
  const [a0, b0] = fingers({ x: 200, y: 300 }, 100, deg(170));
  const g = G.twoDown(v0, a0, b0, box);
  const [a1, b1] = fingers({ x: 200, y: 300 }, 100, deg(-160)); // turned +30°
  const v = G.twoMove(g, true, a1, b1, box, O);
  near(v.r, deg(30), 'turning past 180° is a small turn, not a spin');
}

console.log('gestures: ok');
