// Hangboard (ours/hangboard): the timeline a workout runs as, choosing a hold, attaching sets
// to sessions, and a set's round trip through the "Hangs" tab of the Google Sheet.
//
//   node --no-warnings scripts/test-hangboard.mts
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const mock = (f: string) => pathToFileURL(join(root, 'scripts/mocks', f)).href;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'react-native-mmkv') return { url: mock('mmkv.mjs'), shortCircuit: true };
    if (spec === 'react-native') return { url: mock('react-native.mjs'), shortCircuit: true };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});

const app = (p: string) => import(join(root, 'app/src', p));
const W = await app('ours/hangboard/workouts.ts');
const B = await app('ours/hangboard/boards.ts');
const J = await app('ours/hangboard/join.ts');
const Sh = await app('personal/sheets.ts');
const { SESSION_GAP } = await app('personal/sessionize.ts');

const K: Record<string, string> = { start: "S", ready: "R", hang: "H", rest: "r", switch: "/", setRest: "-", stepRest: "=" };
const kinds = (ps: any[]) => ps.map((p) => K[p.kind]).join("");

// ── timeline ──────────────────────────────────────────────────────────────────
{
  const max = W.BUILTIN.find((w: any) => w.id === 'maxhangs');
  const ps = W.phases(max);
  // step 1: start, ready, 5 × (hang, set rest) without a rest after the last; step rest; step 2: 3 hangs
  assert.equal(kinds(ps), 'SRH-H-H-H-H=' + 'SRH-H-H');
  assert.equal(ps.filter((p: any) => p.kind === 'hang').length, 8);
  assert.ok(ps.filter((p: any) => p.kind === 'hang').every((p: any) => p.dur === 10));
  assert.equal(ps.find((p: any) => p.kind === 'setRest').dur, 180);
  // 10 s ready ×2, 8 × 10 s hangs, 4 + 2 set rests and one step rest of 180 s
  assert.equal(W.totalSeconds(max), 20 + 80 + 7 * 180);
  assert.equal(W.hangSeconds(max), 80);
}
{
  const rep = W.BUILTIN.find((w: any) => w.id === 'repeaters');
  const ps = W.phases(rep);
  const hangs = ps.filter((p: any) => p.kind === 'hang');
  assert.equal(hangs.length, 36, '6 sets × 6 hangs');
  assert.equal(ps.filter((p: any) => p.kind === 'rest').length, 30, 'no 3 s rest after the last hang of a set');
  assert.deepEqual(
    hangs.slice(0, 7).map((p: any) => [p.set, p.rep]),
    [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [1, 0]],
  );
  // a set of 7:3 × 6 takes a minute less 3 s
  const set0 = ps.filter((p: any) => p.set === 0 && (p.kind === 'hang' || p.kind === 'rest'));
  assert.equal(set0.reduce((n: number, p: any) => n + p.dur, 0), 57);

  // letting go mid-set jumps past the rest of the set, to the set rest
  const third = ps.findIndex((p: any) => p.kind === 'hang' && p.set === 1 && p.rep === 2);
  const to = W.afterSet(ps, third);
  assert.equal(ps[to].kind, 'setRest');
  assert.equal(ps[to].set, 1);
  // …and on the last set, past the end
  const lastHang = ps.length - 1;
  assert.equal(ps[lastHang].kind, 'hang');
  assert.equal(W.afterSet(ps, lastHang - 4), ps.length);
}
{
  // a rest of 0 between hangs: back-to-back hangs, no rest phase
  const w = { id: 'x', name: 'x', steps: [{ ...W.blankStep(), reps: 3, restS: 0, sets: 1 }] };
  assert.equal(kinds(W.phases(w)), 'SRHHH');
  assert.equal(W.stepShape({ reps: 6, sets: 6, hangS: 7, restS: 3 }), '6 × 6 × 7:3');
  assert.equal(W.stepShape({ reps: 1, sets: 5, hangS: 10, restS: 0 }), '5 × 10 s');
  assert.equal(W.formatLoad(0), 'Bodyweight');
  assert.equal(W.formatLoad(7.5), '+7.5 kg');
  assert.equal(W.formatLoad(-10), '−10 kg');
}

{
  // one-handed: each set is the left hand, a switch rest, then the right
  const one = W.BUILTIN.find((w: any) => w.id === 'onearm');
  const ps = W.phases(one);
  assert.equal(kinds(ps), 'SRH/H-H/H-H/H-H/H');
  assert.deepEqual(ps.filter((p: any) => p.kind === 'hang').slice(0, 4).map((p: any) => p.hand), ['left', 'right', 'left', 'right']);
  assert.equal(ps.find((p: any) => p.kind === 'switch').hand, 'right', 'the switch says which hand is next');
  assert.equal(ps.find((p: any) => p.kind === 'switch').dur, W.SWITCH_S);
  assert.equal(W.hangSeconds(one), 4 * 2 * 10);
  assert.equal(W.stepShape(one.steps[0]), '4 × 10 s, each hand');
  // the left hand letting go still leaves the right hand's turn
  const left = ps.findIndex((p: any) => p.kind === 'hang' && p.hand === 'left');
  assert.equal(ps[W.afterSet(ps, left)].kind, 'switch');
  // one-handed repeaters: the rests stay with their hand
  const w = { id: 'x', name: 'x', steps: [{ ...W.blankStep(), reps: 2, restS: 3, sets: 1, hands: 1, switchS: 20 }] };
  const rp = W.phases(w);
  assert.equal(kinds(rp), 'SRHrH/HrH');
  assert.equal(W.afterSet(rp, 2), 5, 'letting go of the left: on to the switch');
  assert.equal(rp[5].dur, 20);
  // two hands is the default (workouts saved before hands existed)
  assert.ok(W.phases(W.BUILTIN.find((x: any) => x.id === 'maxhangs')).every((p: any) => p.hand === 'both'));
  // alerts name the hand
  const al = W.alertsAhead(one, ps, 2, 0, () => '');
  assert.equal(al[0].title, 'Switch to your right hand · 30 s');
  assert.equal(al[2].title, 'HANG 10 s · RIGHT hand');
}

// ── choosing a hold ───────────────────────────────────────────────────────────
{
  const edges = B.board('edges').holds;
  assert.equal(B.suggestHold(edges, { mm: 20, grip: 'half' })!.id, 'edge-20');
  assert.equal(B.suggestHold(edges, { mm: 21, grip: 'half' })!.id, 'edge-20', 'nearest depth');
  assert.equal(B.suggestHold(edges, { mm: 20, grip: 'half' }, 'edge-15')!.id, 'edge-15', 'last used wins');
  assert.equal(B.suggestHold(edges, { mm: 20, grip: 'half' }, 'gone')!.id, 'edge-20', 'a hold no longer there is ignored');
  const bm = B.board('bm1000').holds;
  assert.equal(B.suggestHold(bm, { mm: null, grip: 'jug' })!.id, 'jug');
  assert.equal(B.suggestHold(bm, { mm: 20, grip: 'half' })!.id, 'pocket-4-small', 'the only BM1000 hold with a known depth');
  assert.equal(B.suggestHold([], { mm: 20, grip: 'half' }), null);
  const loose = [{ id: 'a', name: 'Pinch block', mm: null }];
  assert.equal(B.suggestHold(loose, { mm: 20, grip: 'half' })!.id, 'a');
}

// ── sets in sessions ──────────────────────────────────────────────────────────
const T0 = new Date(2026, 10, 20, 18, 0).getTime();
const M = 60_000;
let n = 0;
const set = (p: any = {}) => ({
  id: `h${++n}`, sessionId: 's1', ts: T0, workoutId: 'maxhangs', workout: 'Max hangs', stepId: 'half', step: 'Half crimp',
  boardId: 'bm1000', board: 'Beastmaker 1000', holdId: 'pocket-4-med', hold: 'Medium 4-finger', grip: 'Half crimp', edgeMm: null,
  loadKg: 10, hangS: 10, restS: 0, reps: 1, done: 1, failedAtS: null, hand: 'both', notes: null, updatedAt: 1, ...p,
});
{
  const view = (p: any) => ({ id: p.id, session: { id: p.id, end: p.end ?? null }, start: T0, end: T0, open: false, ...p });
  const sets = [set({ ts: T0 + 20 * M }), set({ ts: T0 + 5 * M }), set({ sessionId: 'gone' })];
  const [a, b] = J.attachHangs([view({ id: 's1' }), view({ id: 's2' })], sets, T0 + 30 * M);
  assert.deepEqual(a.hangs.map((h: any) => h.ts), [T0 + 5 * M, T0 + 20 * M], 'oldest first');
  assert.equal(b.hangs.length, 0);
  assert.equal(a.end, T0 + 20 * M + 10_000, 'span runs to the end of the last hang');
  assert.equal(a.open, true, 'a recent set keeps the session open');
  const [later] = J.attachHangs([view({ id: 's1' })], sets, T0 + 20 * M + SESSION_GAP + M);
  assert.equal(later.open, false, 'closes after the gap');
  const [ended] = J.attachHangs([view({ id: 's1', end: T0 + M })], sets, T0 + 30 * M);
  assert.equal(ended.end, T0 + M, 'a session ended by hand keeps its end');
  assert.equal(ended.open, false);
  const [worked] = J.attachHangs([{ id: 'auto:x', session: null, start: T0, end: T0, open: false }], sets, T0);
  assert.equal(worked.hangs.length, 0, 'only stored sessions hold sets');
}
{
  const sets = [set(), set(), set({ failedAtS: 6.4, done: 0 }), set({ stepId: 'open', step: 'Open hand' }), set()];
  const g = J.groupHangs(sets);
  assert.deepEqual(g.map((x: any) => [x.step, x.sets.length]), [['Half crimp', 3], ['Open hand', 1], ['Half crimp', 1]], 'runs, in the order done');
  const sum = J.summariseHangs([...sets, set({ reps: 6, hangS: 7, restS: 3, done: 3, failedAtS: 2, loadKg: -5 })]);
  assert.equal(sum.sets, 6);
  assert.equal(sum.failed, 2);
  assert.equal(sum.hangs, 4 + 1 + 3 + 1, 'held hangs, and each hang let go of');
  assert.equal(sum.time, 40 + 6.4 + 21 + 2);
  assert.equal(sum.maxLoad, 10);
}

// ── the "Hangs" tab ───────────────────────────────────────────────────────────
{
  assert.ok(Sh.TABLE_IDS.includes('hangs'));
  const h = set({ id: 'hx', failedAtS: 7.2, done: 0, edgeMm: 10, loadKg: -12.5, hand: 'left', updatedAt: 99 });
  const row = Sh.toHangRow(h);
  assert.equal(row.date, '2026-11-20');
  assert.equal(row.time, '18:00');
  assert.equal(row.load_kg, -12.5);
  assert.equal(row.hand, 'left');
  // through the sheet's cells (every cell a string) and back
  const cells: Record<string, string> = {};
  for (const c of Sh.HANG_COLUMNS) cells[c] = row[c] == null ? '' : String(row[c]);
  assert.deepEqual(Sh.fromHangRow(cells), h);
  // no failure, no depth: blank cells
  const ok = set({ id: 'hy', updatedAt: 5 });
  const r2 = Sh.toHangRow(ok);
  assert.equal(r2.failed_at_s, '');
  assert.equal(r2.edge_mm, '');
  assert.equal(r2.hand, '', 'two hands: blank');
  const c2: Record<string, string> = {};
  for (const c of Sh.HANG_COLUMNS) c2[c] = r2[c] == null ? '' : String(r2[c]);
  assert.deepEqual(Sh.fromHangRow(c2), ok);
  // deletions and junk
  assert.deepEqual(Sh.fromHangRow(Sh.toHangRow({ id: 'hz', updatedAt: 7, deleted: true })), { id: 'hz', updatedAt: 7, deleted: true });
  assert.equal(Sh.fromHangRow({ id: 'q', ts: 'x', session_id: 's' }), null);
  assert.equal(Sh.fromHangRow({ id: 'q', ts: '1', session_id: '' }), null, 'a set needs its session');
}

// ── alerts while the app is in the background ─────────────────────────────────
{
  const max = W.BUILTIN.find((w: any) => w.id === 'maxhangs');
  const ps = W.phases(max);
  const where = () => 'Medium 4-finger · +10 kg';
  // in the first set rest (after hang 1): the rest of step 1, stopping at step 2's start screen
  const i = ps.findIndex((p: any) => p.kind === 'setRest');
  const end = 1_000_000;
  const al = W.alertsAhead(max, ps, i, end, where);
  const titles = al.map((a: any) => a.title);
  assert.equal(titles[0], 'Hang in 10 s', 'a warning before the hang the current rest leads to');
  assert.equal(al[0].at, end - 10_000);
  assert.equal(titles.filter((t: string) => t === 'HANG 10 s').length, 4, 'hangs 2–5 of step 1');
  assert.equal(titles[titles.length - 1], 'Exercise done', 'stops at the next start screen');
  assert.ok(!titles.includes('Workout done'));
  const hang2 = al.find((a: any) => a.title === 'HANG 10 s');
  assert.equal(hang2.at, end);
  assert.match(hang2.body, /set 2 of 5 · Medium 4-finger · \+10 kg/);
  // in order
  for (let k = 1; k < al.length; k++) assert.ok(al[k].at >= al[k - 1].at, 'alerts come in time order');
  // the last step runs to the end of the workout
  const lastSet = ps.map((p: any) => p.kind).lastIndexOf('setRest');
  const tail = W.alertsAhead(max, ps, lastSet, end, where);
  assert.equal(tail[tail.length - 1].title, 'Workout done');
  // repeaters: short rests get "let go" alerts but no 10 s warning
  const rep = W.BUILTIN.find((w: any) => w.id === 'repeaters');
  const rps = W.phases(rep);
  const r = W.alertsAhead(rep, rps, rps.findIndex((p: any) => p.kind === 'hang'), end, where);
  assert.equal(r[0].title, 'Let go · rest 3 s');
  assert.equal(r[1].title, 'HANG 7 s');
  assert.equal(r[1].at, end + 3000);
}

// ── route colours ────────────────────────────────────────────────────────────
{
  const { routeColors } = await app('lib/routeColors.ts');
  assert.deepEqual(routeColors('#1A7342'), ['#1A7342']);
  assert.deepEqual(routeColors('#181717:#EFDC37'), ['#181717', '#EFDC37']);
  assert.deepEqual(routeColors('#1A7342,#EA8432'), ['#1A7342', '#EA8432']);
  assert.equal(routeColors('#181717,#1A7342,#2B75B7,#84878D,#EA8432,#913D93,#EF8AAB,#EFDC37,#FF2323,#FFFFFF').length, 10);
  assert.deepEqual(routeColors(null), ['#8B93A7']);
  assert.deepEqual(routeColors('junk'), ['#8B93A7']);
}

// ── the board catalogue ──────────────────────────────────────────────────────
{
  const drawn = B.BOARDS.filter((b: any) => b.outline);
  assert.ok(drawn.length >= 8, 'the common boards are drawn');
  for (const b of drawn) {
    const ids = b.holds.map((h: any) => h.id);
    assert.equal(new Set(ids).size, ids.length, `${b.id}: hold ids are unique`);
    assert.ok(b.outline.wMm > 0 && b.outline.hMm > 0, `${b.id}: has a size`);
    for (const h of b.holds) {
      assert.ok(h.shapes?.length, `${b.id}/${h.id}: is on the board`);
      for (const [x0, x1, y0, y1] of h.shapes) assert.ok(0 <= x0 && x0 < x1 && x1 <= 1 && 0 <= y0 && y0 < y1 && y1 <= 1, `${b.id}/${h.id}: inside the board`);
    }
  }
  assert.equal(new Set(B.BOARDS.map((b: any) => b.id)).size, B.BOARDS.length, 'board ids are unique');
  // an edge board with published depths: the nearest edge is suggested
  assert.equal(B.suggestHold(B.board('grindstone').holds, { mm: 20, grip: 'half' })!.id, 'edge-20');
  assert.equal(B.suggestHold(B.board('lattice').holds, { mm: 18, grip: 'half' })!.id, 'edge-20');
}

console.log('hangboard: ok');
