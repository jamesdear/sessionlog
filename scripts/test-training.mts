// The training model (app/src/ours/training): protocols, the timeline, and the conversion of
// the hangboard's setup, workouts and sets. The key check: a hangboard workout converted to
// blocks runs exactly the timeline it ran before.
//
//   node --no-warnings scripts/test-training.mts
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
const mock = (f: string) => pathToFileURL(join(root, 'scripts/mocks', f)).href;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === 'react-native-mmkv') return { url: mock('mmkv.mjs'), shortCircuit: true };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
const app = (p: string) => import(join(root, 'app/src', p));
const T = await app('ours/training/workouts.ts');
const Old = await app('ours/hangboard/workouts.ts');
const M = await app('ours/training/migrate.ts');
const K = await app('ours/training/kit.ts');
const X = await app('ours/training/exercises.ts');

// ── the old timeline, renamed, is the new one ──
const rename = (p: any) => ({ kind: p.kind === 'hang' ? 'work' : p.kind === 'stepRest' ? 'blockRest' : p.kind, block: p.step, set: p.set, rep: p.rep, dur: p.dur, hand: p.hand });
for (const old of Old.BUILTIN) {
  const now = T.BUILTIN.find((w: any) => w.id === old.id);
  assert.ok(now, `built-in ${old.id} kept`);
  assert.deepEqual(now.blocks.map((b: any) => b.id), old.steps.map((s: any) => s.id), `${old.id}: block ids are the old step ids`);
  assert.deepEqual(T.phases(now), Old.phases(old).map(rename), `${old.id}: same timeline`);
  assert.equal(T.totalSeconds(now), Old.totalSeconds(old));
  assert.equal(T.workSeconds(now), Old.hangSeconds(old));
}
// your own workouts too, through the conversion
const mine = {
  id: 'wmine', name: 'Mine', steps: [
    { id: 's1', name: 'Front 3', grip: 'front3', edgeMm: 18, hangS: 7, restS: 3, reps: 6, sets: 3, setRestS: 150, loadKg: -5, note: 'easy' },
    { id: 's2', name: 'One arm', grip: 'half', edgeMm: 20, hangS: 10, restS: 0, reps: 1, sets: 2, setRestS: 120, loadKg: -20, hands: 1, switchS: 20 },
  ],
};
const conv = M.workoutFrom(mine);
assert.deepEqual(T.phases(conv), Old.phases(mine).map(rename), 'a converted workout runs as before');
assert.equal(conv.blocks[0].startLoadKg, -5);
assert.equal(conv.blocks[0].note, 'easy');
assert.equal(conv.blocks[1].switchS, 20);

// ── counted sets, pyramids, one hand ──
{
  const w = T.BUILTIN.find((x: any) => x.id === 'pickups-reps');
  const ps = T.phases(w);
  const work = ps.filter((p: any) => p.kind === 'work');
  assert.equal(work.length, 8, '4 sets × 2 hands, one phase each');
  assert.ok(work.every((p: any) => p.dur === 0 && p.rep === 4), 'a counted set has no clock');
  assert.deepEqual(work.slice(0, 2).map((p: any) => p.hand), ['left', 'right']);
  assert.equal(T.blockShape(w.blocks[0]), '4 sets of 5 reps, each hand');
  assert.equal(T.totalSeconds(w) > 0, true);
  // stopping early on the left still leaves the right
  const left = ps.findIndex((p: any) => p.kind === 'work');
  assert.equal(ps[T.afterSet(ps, left)].kind, 'switch');
}
{
  const w = T.BUILTIN.find((x: any) => x.id === 'pull-strength');
  assert.equal(T.blockShape(w.blocks[1]), 'Sets of 1-2-3-4-3-2-1 reps');
  // in words, never shorthand like 6 × 6 × 7:3
  const rep = T.BUILTIN.find((x: any) => x.id === 'repeaters');
  assert.equal(T.blockShape(rep.blocks[0]), '6 sets of 6 × 7 s, 3 s rest');
  assert.equal(T.blockShape(T.BUILTIN.find((x: any) => x.id === 'warmup').blocks[0]), '3 × 10 s, 20 s rest');
  assert.equal(T.blockShape(T.BUILTIN.find((x: any) => x.id === 'onearm').blocks[0]), '4 sets of 10 s, each hand');
  const sets = T.phases(w).filter((p: any) => p.kind === 'work' && p.block === 1).map((p: any) => w.blocks[1].targets[p.set].reps);
  assert.deepEqual(sets, [1, 2, 3, 4, 3, 2, 1]);
  // every built-in's exercises exist and fit the kit they say
  for (const b of T.BUILTIN.flatMap((x: any) => x.blocks)) assert.ok(X.findExercise(X.EXERCISES, b.exerciseId), b.exerciseId);
}
// loads read by mode
assert.equal(X.loadText(10, 'body±'), '+10 kg');
assert.equal(X.loadText(0, 'body±'), 'Bodyweight');
assert.equal(X.loadText(-5, 'body±'), '−5 kg');
assert.equal(X.loadText(24, 'external'), '24 kg');
assert.equal(X.loadText(0, 'body'), '');

// ── alerts: a counted set waits for you ──
{
  const w = T.BUILTIN.find((x: any) => x.id === 'pickups-reps');
  const ps = T.phases(w);
  const ex = () => X.EXERCISES.find((e: any) => e.id === 'pickup');
  const a = T.alertsAhead(w, ps, 1, 0, () => '20 mm', ex); // from the count-in
  assert.equal(a.length, 1);
  assert.match(a[0].title, /^GO · 5 reps · LEFT hand/);
  const timed = T.BUILTIN.find((x: any) => x.id === 'pickups-max');
  const b = T.alertsAhead(timed, T.phases(timed), 1, 0, () => '20 mm', ex);
  assert.match(b[0].title, /^LIFT 10 s · LEFT hand/);
  assert.match(b[1].title, /^Put it down|^Switch/);
}

// ── migrating the hangboard ──
const RW = 'a0000000-0000-4000-8000-000000000001'; // a gym
const prefs = {
  workouts: [mine],
  boards: { [RW]: ['bm1000', 'hanging'], home: ['edges'] },
  hanging: { [RW]: [{ id: 'hh1', name: 'Big pinch', mm: null }] },
  lastBoard: { [RW]: 'bm1000' },
};
const sessions = [
  { id: 'sRW', venueId: RW, venueName: 'RavensWall' },
  { id: 'sHome', venueId: null, venueName: 'Home' },
];
const hangSet = (p: any) => ({
  id: 'h1', sessionId: 'sRW', ts: 10, workoutId: 'maxhangs', workout: 'Max hangs', stepId: 'half', step: 'Half crimp', boardId: 'bm1000', board: 'Beastmaker 1000',
  holdId: 'pocket-4-med', hold: 'Medium 4-finger', grip: 'Half crimp', edgeMm: null, loadKg: 7.5, hangS: 10, restS: 0, reps: 1, done: 1, failedAtS: null, hand: 'both', notes: null, updatedAt: 99, ...p,
});
const sets = [
  hangSet({}),
  hangSet({ id: 'h2', boardId: 'hanging', board: 'Hanging holds', holdId: 'hh1', hold: 'Big pinch', grip: 'Pinch', hand: 'left', done: 0, failedAtS: 6.5 }),
  hangSet({ id: 'h3', sessionId: 'sHome', boardId: 'edges', board: 'Edge', holdId: 'edge-20', hold: '20 mm edge', edgeMm: 20 }),
  hangSet({ id: 'h4', sessionId: 'sHome', boardId: 'lattice', board: 'Lattice', holdId: 'x', hold: 'X' }), // a board home doesn't list
  hangSet({ id: 'h5', sessionId: 'gone' }), // its session was deleted
];
const out = M.fromHangboard(prefs, sets, sessions);
const kitIds = out.kit.map((e: any) => e.id).sort();
assert.deepEqual(kitIds, [`bm1000@${RW}`, `hanging@${RW}`, 'bm1000@other', 'edges@other', 'edges@home', 'lattice@home'].sort(), 'somewhere else gets the default edge, as before');
const hanging = out.kit.find((e: any) => e.id === `hanging@${RW}`);
assert.equal(hanging.typeId, 'hanging-holds');
assert.deepEqual(K.positionsOf(hanging).map((h: any) => h.name), ['Big pinch']);
assert.ok(K.positionsOf(out.kit.find((e: any) => e.id === `bm1000@${RW}`)).length > 5, 'a known board brings its holds');
assert.deepEqual(out.lastItem, { [RW]: `bm1000@${RW}` });
assert.deepEqual(out.workouts.map((w: any) => w.id), ['wmine']);

const [t1, t2, t3, t4, t5] = out.sets;
assert.deepEqual(out.sets.map((s: any) => s.id), ['h1', 'h2', 'h3', 'h4', 'h5'], 'ids kept');
assert.equal(t1.updatedAt, 99, 'updatedAt kept, so the server sees the same row from every device');
assert.equal(t1.equipmentId, `bm1000@${RW}`);
assert.equal(t1.equipmentTypeId, 'hangboard');
assert.equal(t1.exerciseId, 'hang');
assert.equal(t1.loadMode, 'body±');
assert.equal(t1.bodyweightKg, null, 'unknown then');
assert.equal(t1.onS, 10);
assert.equal(t1.blockId, 'half');
assert.equal(t2.equipmentId, `hanging@${RW}`);
assert.equal(t2.equipmentTypeId, 'hanging-holds');
assert.equal(t2.positionName, 'Big pinch');
assert.equal(t2.hand, 'left');
assert.equal(t2.failedAtS, 6.5);
assert.equal(t3.equipmentId, 'edges@home');
assert.equal(t3.depthMm, 20);
assert.equal(t4.equipmentId, 'lattice@home');
assert.equal(t5.equipmentId, 'bm1000@other', 'no session: somewhere else');
// again: the same
assert.deepEqual(M.fromHangboard(prefs, sets, sessions), out, 'deterministic');
// a place with no setup gets the default kit: its gym's boards where they're known, else an edge
assert.deepEqual(M.kitFrom({}, [RW]).map((e: any) => e.id), [`edges@${RW}`]);

// ── a block lists every edge depth without setting up; ones added by hand join them ──
{
  const block = { id: 'eq1', typeId: 'pickup-block', placeKey: 'home', name: 'Tension Block', positions: [{ id: 'p1', name: 'Pinch', mm: null }, { id: 'p2', name: 'Small edge', mm: 20 }] };
  const ps = K.positionsOf(block);
  assert.equal(ps[0].name, 'Pinch', 'named ones without a depth first');
  assert.equal(ps.filter((p: any) => p.mm === 20).length, 1, 'your 20 mm edge, not a second one');
  assert.equal(ps.find((p: any) => p.mm === 20).name, 'Small edge');
  assert.ok(ps.some((p: any) => p.id === 'edge-6') && ps.some((p: any) => p.id === 'edge-40'));
  assert.deepEqual(ps.filter((p: any) => p.mm != null).map((p: any) => p.mm), [...ps.filter((p: any) => p.mm != null).map((p: any) => p.mm)].sort((a, b) => a - b), 'by depth');
  assert.ok(K.canAddPositions(block));
  assert.ok(!K.canAddPositions(K.boardItem('bm1000', 'home')), 'a known board has its own holds');
  assert.deepEqual(K.positionsOf({ id: 'h', typeId: 'hanging-holds', placeKey: 'home', name: 'Hanging holds' }), [], 'hanging holds: only what you add');
}

// ── on the device, once, against the real stores ──
{
  const { kv } = await app('store/kv.ts');
  const { hangs } = await app('store/hangs.ts');
  const { sessions } = await app('store/sessions.ts');
  const { training } = await app('store/training.ts');
  const St = await app('ours/training/store.ts');
  kv.set('hangboard', JSON.stringify({ state: prefs, version: 0 }));
  sessions.put({ id: 'sRW', start: 1, end: 2, venueId: RW, venueName: 'RavensWall', notes: null });
  for (const h of sets.slice(0, 3)) hangs.merge([h], 'server');
  St.migrateFromHangboard();
  assert.deepEqual(training.all().map((x: any) => x.id).sort(), ['h1', 'h2', 'h3']);
  assert.equal(training.queued('sheets'), 3, 'all of them for the sheet’s Training tab');
  const st = St.useTraining.getState();
  assert.deepEqual(St.kitAt(st, RW).map((e: any) => e.id).sort(), [`bm1000@${RW}`, `hanging@${RW}`].sort());
  assert.deepEqual(St.kitAt(st, 'somewhere-new').map((e: any) => e.id), ['edges@somewhere-new'], 'a new place: the default');
  assert.equal(St.findWorkout(st, 'wmine').blocks.length, 2);
  assert.equal(St.findWorkout(st, 'maxhangs').builtin, true);
  assert.equal(st.lastItem[RW], `bm1000@${RW}`);
  assert.ok(kv.getString('hangboard'), 'the old keys stay');
  // again: nothing changes
  const before = JSON.stringify(St.useTraining.getState());
  St.migrateFromHangboard();
  assert.equal(JSON.stringify(St.useTraining.getState()), before);
  assert.equal(training.all().length, 3);
  // last set of a block on an item: where the next one's position and load come from
  assert.equal(St.lastSetOf(training.all(), 'maxhangs', 'half', `bm1000@${RW}`).id, 'h1');
}

// ── just training: same again, and the sets done as a workout ──
{
  const F = await app('ours/training/free.ts');
  const base = { sessionId: 's1', workoutId: null, workoutName: null, blockId: null, blockName: null, exerciseName: 'Hang', grip: 'Half crimp', equipmentId: 'bm', equipmentName: 'BM', equipmentTypeId: 'hangboard', positionId: 'e20', positionName: '20 mm', depthMm: 20, loadMode: 'body±', bodyweightKg: 70, reps: 1, offS: 0, notes: null, updatedAt: 0 };
  const at = (min: number, sec = 0) => Date.UTC(2026, 11, 3, 18, min, sec);
  let n = 0;
  const mk = (ts: number, o: any) => ({ ...base, id: 'f' + n++, ts, exerciseId: 'hang', hand: 'both', loadKg: 10, onS: 10, done: 1, failedAtS: null, ...o });
  // three 10 s hangs, 3 min apart (2:50 rest), the last at +12.5; then one-arm left/right; then pull-ups
  const sets = [
    mk(at(0), {}),
    mk(at(3), {}),
    mk(at(6), { loadKg: 12.5, failedAtS: 7, done: 0 }),
    mk(at(10), { hand: 'left', loadKg: -20 }),
    mk(at(10, 40), { hand: 'right', loadKg: -20 }),
    mk(at(13), { hand: 'left', loadKg: -20 }),
    mk(at(13, 40), { hand: 'right', loadKg: -20 }),
    mk(at(16), { exerciseId: 'pullup', exerciseName: 'Pull-up', grip: null, equipmentId: 'bar', positionId: null, positionName: null, depthMm: null, onS: null, offS: null, reps: 5, done: 5, loadKg: 0 }),
  ];
  const w = F.asWorkout(sets, 'Mine', X.EXERCISES);
  assert.equal(w.blocks.length, 3, 'hangs, one-arm hangs, pull-ups');
  const [h, one, pu] = w.blocks;
  assert.equal(h.exerciseId, 'hang');
  assert.equal(h.grip, 'half');
  assert.equal(h.depthMm, 20);
  assert.equal(h.hands, 2);
  assert.equal(h.startLoadKg, 10);
  assert.deepEqual(h.targets.map((t: any) => [t.onS, t.restAfterS, t.loadKg]), [[10, 165, null], [10, 165, null], [10, 240, 12.5]], 'rests as taken (to 15 s, after the hang: 4 min less the 7 s held); a load that differs kept');
  assert.equal(one.hands, 1, 'left then right in turn: one-handed');
  assert.equal(one.targets.length, 2, 'a set is the pair');
  assert.equal(one.switchS, 30);
  assert.equal(one.startLoadKg, -20);
  assert.equal(pu.exerciseId, 'pullup');
  assert.deepEqual(pu.targets, [{ reps: 5, onS: null, offS: 0, restAfterS: 120, loadKg: null }], 'counted; the last rest a default');
  assert.equal(T.phases(w).filter((p: any) => p.kind === 'work').length, 3 + 4 + 1, 'it runs: every set done again');
  assert.equal(F.asWorkout([], 'x', X.EXERCISES), null);

  // same again: newest first, one each, only on kit that's here; one-arm sets alternate
  const r = F.recentSetups(sets, () => true);
  assert.deepEqual(r.map((x: any) => x.setup.exerciseId), ['pullup', 'hang', 'hang']);
  assert.equal(r[1].setup.hands, 'alt');
  assert.equal(r[1].setup.loadKg, -20);
  assert.equal(r[1].setup.restS, 135, 'in turn, the rest is after the right hand: 2:20 less the 10 s hang, to 15 s');
  assert.equal(r[1].setup.switchS, 30, 'and the switch after the left: 40 s less the hang');
  assert.equal(r[2].setup.loadKg, 12.5, 'the load last used');
  assert.equal(r[2].setup.depthMm, 20);
  assert.equal(r[2].setup.restS, 165);
  assert.deepEqual(F.recentSetups(sets, (t: any) => t.equipmentId !== 'bar').map((x: any) => x.setup.exerciseId), ['hang', 'hang'], 'not on kit here: left out');
  // a stopwatch hang: held as long as it was
  assert.equal(F.setSeconds({ reps: 1, onS: 23.4, offS: 0, done: 1, failedAtS: null }), 23.4);
  assert.equal(F.setSeconds({ reps: 6, onS: 7, offS: 3, done: 2, failedAtS: 4 }), 24, 'let go on the third rep at 4 s');
}

// known blocks: their own edges to pick, not a depth for any edge; a pinch's width isn't a depth
{
  const tb = K.blockItem('tension-block', 'home');
  assert.equal(tb.id, 'tension-block@home');
  assert.equal(K.byDepth(tb), false, 'a known block: its edges, not any depth');
  assert.deepEqual(K.positionsOf(tb).filter((p: any) => p.mm != null).map((p: any) => p.mm), [20, 10, 8, 6]);
  assert.ok(K.positionsOf(tb).some((p: any) => p.name === 'Wide pinch' && p.mm == null));
  for (const b of K.BLOCKS) {
    assert.ok(new Set(b.edges.map((e: any) => e.id)).size === b.edges.length, `${b.id}: edge ids differ`);
    assert.ok(b.edges.every((e: any) => e.mm == null || /edge/i.test(e.name)), `${b.id}: only edges have a depth`);
  }
  const own = { id: 'eq1', typeId: 'pickup-block', placeKey: 'home', name: 'Mine', positions: [] };
  assert.equal(K.byDepth(own), true, 'your own block still goes by depth');
}

console.log('training: ok');
