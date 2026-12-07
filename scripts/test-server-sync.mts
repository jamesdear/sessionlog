// A device syncing with the person's database (app/src/personal/server.ts) against a stand-in
// for server/me.py: rows up and down, the server's file lost and made again (the device sends
// everything again), and a file put back from a backup (the device takes it, keeping only what
// it hadn't sent).
//
//   node --no-warnings scripts/test-server-sync.mts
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
    if (spec.endsWith('/api/client')) return { url: mock('client.mjs'), shortCircuit: true };
    if (spec.endsWith('/api/dataAuth')) return { url: mock('dataAuth-on.mjs'), shortCircuit: true };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
const app = (p: string) => import(join(root, 'app/src', p));
const { serverChange } = await app('personal/serverState.ts');

// ── the decision ──
const reply = (db: string, replace = false, rev = 10) => ({ db, replace, rev });
assert.equal(serverChange(null, 0, reply('a')), 'adopt');
assert.equal(serverChange('a', 5, reply('a')), 'same');
assert.equal(serverChange('a', 50, reply('a')), 'resend', 'the file is behind this device');
assert.equal(serverChange('a', 5, reply('b')), 'resend', 'a new file');
assert.equal(serverChange('a', 5, reply('b', true)), 'replace', 'a file put back');
assert.equal(serverChange('b', 0, reply('b', true)), 'same', 'once taken, a restored file is just the file');

// ── a stand-in server: newest wins, change numbers, a file id ──
type Row = Record<string, any>;
const server = {
  db: 'db_1',
  replace: false,
  rev: 0,
  tables: {} as Record<string, Map<string, Row>>,
  snapshot() {
    return { rev: this.rev, tables: Object.fromEntries(Object.entries(this.tables).map(([t, m]) => [t, new Map([...m].map(([k, v]) => [k, { ...v }]))])) };
  },
};
(globalThis as any).fetch = async (url: string, init: any) => {
  assert.ok(url.endsWith('/me/sync'), `only the person's database: ${url}`);
  const body = JSON.parse(init.body);
  let accepted = 0;
  for (const [t, rows] of Object.entries<Row[]>(body.changes ?? {})) {
    const m = (server.tables[t] ??= new Map());
    for (const r of rows) {
      const cur = m.get(r.id);
      if (cur && cur.updated_at >= r.updated_at) continue;
      if (r.deleted && !cur) continue;
      m.set(r.id, r.deleted ? { ...cur, deleted: 1, updated_at: r.updated_at, rev: ++server.rev } : { ...r, deleted: 0, rev: ++server.rev });
      accepted++;
    }
  }
  const rows: Record<string, Row[]> = {};
  for (const t of body.tables ?? Object.keys(server.tables))
    for (const r of server.tables[t]?.values() ?? []) if (r.rev > body.since) (rows[t] ??= []).push(r);
  const out = { rev: server.rev, more: false, rows, accepted, rejected: [], db: server.db, replace: server.replace };
  return { ok: true, status: 200, json: async () => out };
};

const { sessions } = await app('store/sessions.ts');
const { hangs } = await app('store/hangs.ts');
const { syncServer } = await app('personal/server.ts');
sessions.setTargets(() => ['server']);
hangs.setTargets(() => ['server']);
const notes = () => Object.fromEntries(sessions.all().map((s: any) => [s.id, s.notes]));
const onServer = (t: string) => [...(server.tables[t]?.values() ?? [])].filter((r) => !r.deleted).map((r) => r.id).sort();
const session = (id: string, notes: string) => sessions.put({ id, start: 1, end: 2, venueId: null, venueName: null, notes });

// ── rows go up ──
session('s1', 'good session');
hangs.put({
  id: 'h1', sessionId: 's1', ts: 1, workoutId: 'max', workout: 'Max hangs', stepId: 'a', step: 'Half crimp', boardId: 'bm', board: 'BM',
  holdId: 'e20', hold: '20 mm', grip: 'Half crimp', edgeMm: 20, loadKg: 5, hangS: 10, restS: 3, reps: 5, done: 5, failedAtS: null, hand: 'both', notes: null,
});
assert.equal((await syncServer()).change, 'adopt');
assert.deepEqual(onServer('sessions'), ['s1']);
assert.deepEqual(onServer('hang_sets'), ['h1']);
assert.equal((await syncServer()).change, 'same');
assert.equal((await syncServer()).sent, 0, 'nothing new to send');

// ── the server's file is lost and made again: the device sends everything ──
const good = server.snapshot();
Object.assign(server, { db: 'db_2', rev: 0, tables: {} });
assert.equal((await syncServer()).change, 'resend');
assert.deepEqual(onServer('sessions'), ['s1'], 'the device filled it again');
assert.deepEqual(onServer('hang_sets'), ['h1']);

// ── a mistake, then the file put back from before it ──
sessions.remove('s1');
await syncServer();
assert.deepEqual(onServer('sessions'), [], 'the mistake reached the server');
const mistaken = server.db;
session('s2', 'logged before hearing of the restore'); // not sent yet
Object.assign(server, { db: 'db_3', replace: true, ...structuredClone(good) });
assert.notEqual(server.db, mistaken);
const r = await syncServer();
assert.equal(r.change, 'replace');
assert.deepEqual(notes(), { s1: 'good session', s2: 'logged before hearing of the restore' }, 'the restored session is back, and the unsent one kept');
assert.equal(sessions.all().find((s: any) => s.id === 's1') ? true : false, true);
assert.deepEqual(onServer('sessions'), ['s1'], "the device didn't send its deletion back");
await syncServer();
assert.deepEqual(onServer('sessions'), ['s1', 's2'], 'and the unsent one goes up next');
assert.deepEqual(onServer('hang_sets'), ['h1']);
assert.equal((await syncServer()).change, 'same');

// ── read back: an account not linked here (signed in somewhere new) ──
{
  const { addServerSource, addServerPull } = await app('personal/server.ts');
  // another device sent two ticks
  const put = (t: string, r: Row) => (server.tables[t] ??= new Map()).set(r.id, { ...r, deleted: 0, updated_at: 5, rev: ++server.rev });
  put('bleau_ticks', { id: 'canche/1', name: 'La Marie-Rose', ymd: '2026-11-02' });
  put('bleau_ticks', { id: 'canche/2', name: 'Duroxmanie', ymd: '2026-11-03' });
  let linked = false;
  let ticks: { id: string; name: string; ymd: string }[] = [];
  addServerSource({
    table: 'bleau_ticks',
    rows: () => ticks.map((t) => ({ id: t.id, name: t.name, ymd: t.ymd })),
    pull: {
      when: () => !linked,
      apply: (rows: Row[]) => {
        const by = new Map(ticks.map((t) => [t.id, t]));
        for (const r of rows) r.deleted ? by.delete(r.id) : by.set(r.id, { id: r.id, name: r.name, ymd: r.ymd });
        ticks = [...by.values()];
      },
    },
  });
  const before = server.rev;
  await syncServer();
  assert.deepEqual(ticks.map((t) => t.id).sort(), ['canche/1', 'canche/2'], 'not linked here: read back from the server');
  await syncServer();
  assert.equal(server.rev, before, 'what came back isn’t sent up again');
  // one deleted on the other device: gone here too
  const gone = server.tables.bleau_ticks.get('canche/1')!;
  Object.assign(gone, { deleted: 1, updated_at: 9, rev: ++server.rev });
  await syncServer();
  assert.deepEqual(ticks.map((t) => t.id), ['canche/2']);
  // linked here: it reads them from the account itself, not back from the server
  linked = true;
  put('bleau_ticks', { id: 'canche/3', name: 'Later', ymd: '2026-11-09' });
  await syncServer();
  assert.deepEqual(ticks.map((t) => t.id), ['canche/2'], 'linked: the account is where they come from');

  // gym climbs, when there's no gym app linked here
  let gymApp = false;
  const seen: string[] = [];
  addServerPull({ table: 'climbs', when: () => !gymApp, apply: (rows: Row[]) => seen.push(...rows.map((r) => r.id)) });
  put('climbs', { id: 'c1', ts: 1 });
  await syncServer();
  assert.deepEqual(seen, ['c1'], 'no gym app here: gym climbs from the server');
  gymApp = true;
  put('climbs', { id: 'c2', ts: 2 });
  await syncServer();
  assert.deepEqual(seen, ['c1'], 'with a gym app: from the gym app');
}

console.log('server sync: ok');
