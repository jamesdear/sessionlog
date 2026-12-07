// Sessions: how climbs group into sessions (personal/sessionize.ts), the session store
// (store/sessions.ts on store/collection.ts), and syncing sessions to a Google Sheet
// through the real sync engine against an in-memory Google Sheets API.
//
//   node --no-warnings scripts/test-sessions.mts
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
    if (spec === '@react-native-google-signin/google-signin') return { url: mock('google-signin.mjs'), shortCircuit: true };
    if (spec.endsWith('/api/client')) return { url: mock('client.mjs'), shortCircuit: true };
    if (spec.endsWith('/api/dataAuth')) return { url: mock('dataAuth.mjs'), shortCircuit: true };
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});

const app = (p: string) => import(join(root, 'app/src', p));
const { groupSessions, sessionAt, sessionSummary, SESSION_GAP } = await app('personal/sessionize.ts');
const S = await app('store/sessions.ts');
const Sh = await app('personal/sheets.ts');
const { usePersonal } = await app('store/local.ts');
const R = await app('store/records.ts');
const Sync = await app('personal/sync.ts');

const H = 3_600_000;
const M = 60_000;
const T0 = new Date(2026, 10, 20, 18, 0).getTime(); // a Friday, 18:00 local
let n = 0;
const climb = (ts: number, venueId = 'v1', extra: any = {}) => ({
  id: `a${++n}`, ts, outcome: 'top', tries: 2, venueId, venueName: venueId === 'v1' ? 'Wall One' : 'Wall Two', points: 100,
  route: { id: `r${n}`, name: null, color: '#f00', zone: null, circuit: null, type: 'BOULDER', gi: 17, grade: 'V4', system: 'HUECO' },
  updatedAt: ts, ...extra,
});
const stored = (p: any) => ({ id: `s${++n}`, end: null, venueId: 'v1', venueName: 'Wall One', notes: null, updatedAt: 1, ...p });
const ids = (v: any) => v.ascents.map((a: any) => a.id);

// ── grouping ────────────────────────────────────────────────────────────────
{
  // one visit, two gyms the same day, and a long break splitting a visit
  const a = [climb(T0), climb(T0 + 40 * M), climb(T0 + 2 * H), climb(T0 + H, 'v2'), climb(T0 + 2 * H + SESSION_GAP + M)];
  const v = groupSessions(a, [], T0 + 30 * H);
  assert.equal(v.length, 3, 'v1 visit, v2 visit, v1 after a long break');
  const [late, v2, first] = v;
  assert.deepEqual(ids(first), [a[0].id, a[1].id, a[2].id]);
  assert.deepEqual(ids(v2), [a[3].id]);
  assert.deepEqual(ids(late), [a[4].id]);
  assert.equal(first.id, `auto:${a[0].id}`);
  assert.equal(first.session, null);
  assert.equal(first.end, T0 + 2 * H);
  assert.ok(v.every((x: any) => !x.open), 'all closed a day later');
  const sum = sessionSummary(first);
  assert.equal(sum.attempts_count, 6);
  assert.equal(sum.successes_count, 3);
  assert.equal(sum.routes_count, 3);
  assert.equal(sum.routes_sent_count, 3);
  assert.equal(sum.duration_ms, 2 * H);
  // a route sent twice (a repeat) and one only tried: sends count both, routes sent can't pass routes
  const mixed = sessionSummary({ ...first, ascents: [...first.ascents, { ...first.ascents[0], id: 'rep' }, climb(T0 + 50 * M, 'v1', { outcome: 'attempt' })] });
  assert.equal(mixed.successes_count, 4, 'every send, repeat included');
  assert.equal(mixed.routes_count, 4);
  assert.equal(mixed.routes_sent_count, 3, 'the repeat is one route; the attempt is not sent');
  // input order doesn't matter
  assert.deepEqual(groupSessions([...a].reverse(), [], T0 + 30 * H).map(ids), v.map(ids));
}
{
  // open: last climb within the gap
  const a = [climb(T0), climb(T0 + H)];
  const [v] = groupSessions(a, [], T0 + 2 * H);
  assert.equal(v.open, true);
  assert.equal(sessionAt([v], 'v1', T0 + 2 * H)?.id, v.id, 'a climb now would join it');
  assert.equal(sessionAt([v], 'v2', T0 + 2 * H), null, 'not at another gym');
  assert.equal(groupSessions(a, [], T0 + H + SESSION_GAP + M)[0].open, false, 'closes itself after the gap');
}
{
  // storing a worked-out session (e.g. to add notes) keeps exactly its climbs
  const a = [climb(T0 - 5 * H), climb(T0), climb(T0 + 30 * M), climb(T0 + 2 * H), climb(T0 + 2 * H + SESSION_GAP + M)];
  const before = groupSessions(a, [], T0 + 30 * H);
  const target = before.find((x: any) => x.id === `auto:${a[1].id}`)!;
  const s = stored({ start: target.start, notes: 'technique session on slabs' });
  const after = groupSessions(a, [s], T0 + 30 * H);
  assert.deepEqual(after.map(ids), before.map(ids), 'same grouping');
  const got = after.find((x: any) => x.id === s.id)!;
  assert.equal(got.notes, 'technique session on slabs');
  assert.deepEqual(ids(got), ids(target));
}
{
  // a session started by hand: climbs join it, a climb a little before the start (server
  // time) joins too, and starting one mid-visit splits the visit there
  const a = [climb(T0 - 10 * M), climb(T0 + 20 * M), climb(T0 + 2 * H), climb(T0 + 3 * H)];
  const mid = stored({ start: T0 + 2 * H - 5 * M });
  const s = stored({ start: T0 });
  const v = groupSessions(a, [s, mid], T0 + 30 * H);
  assert.deepEqual(v.map(ids), [[a[2].id, a[3].id], [a[0].id, a[1].id]]);
  assert.deepEqual(v.map((x: any) => x.id), [mid.id, s.id]);
}
{
  // ended by hand: later climbs make a new session; no gym: no climbs, still listed
  const a = [climb(T0 + 10 * M), climb(T0 + H)];
  const ended = stored({ start: T0, end: T0 + 30 * M });
  const home = stored({ start: T0 - 3 * H, venueId: null, venueName: null, notes: 'fingerboard' });
  const v = groupSessions(a, [ended, home], T0 + H + 10 * M);
  assert.deepEqual(v.map(ids), [[a[1].id], [a[0].id], []]);
  assert.equal(v[0].open, true);
  assert.equal(v[1].open, false, 'ended by hand');
  assert.equal(v[1].end, T0 + 30 * M);
  assert.equal(v[2].notes, 'fingerboard');
  assert.equal(v[2].open, false, 'no activity for over the gap');
  // a session started by hand with nothing logged yet is open
  const fresh = stored({ start: T0 + H + 5 * M });
  assert.equal(groupSessions([], [fresh], T0 + H + 10 * M)[0].open, true);
}

// ── store ───────────────────────────────────────────────────────────────────
usePersonal.getState().patch({ gymApp: false, sheets: null });
S.sessions.setTargets(Sync.enabledBackends);
R.setQueueTargets(Sync.enabledBackends);
{
  const s = S.startSession({ venueId: 'v1', venueName: 'Wall One', start: T0 });
  assert.equal(S.sessions.get(s.id).end, null);
  assert.equal(S.sessions.queued('sheets'), 0, 'nothing queued without a sheet');
  S.endSession(s.id, T0 + H);
  assert.equal(S.sessions.get(s.id).end, T0 + H);
  const view = { session: null, start: T0 - 48 * H, venueId: 'v2', venueName: 'Wall Two' };
  const saved = S.saveSession(view, { notes: 'capillarisation' });
  assert.equal(saved.start, T0 - 48 * H);
  assert.equal(saved.end, null);
  const again = S.saveSession({ ...view, session: saved }, { notes: 'capillarisation, easy' });
  assert.equal(again.id, saved.id, 'updates the stored one');
  assert.ok(again.updatedAt > saved.updatedAt);
  assert.equal(S.useSessionRecords.getState().items.length, 2);
  // stale merge loses, newer merge wins, deletion is tombstoned
  assert.equal(S.sessions.merge([{ ...again, notes: 'old', updatedAt: 5 }], 'sheets'), 0);
  assert.equal(S.sessions.merge([{ ...again, notes: 'from sheet', updatedAt: again.updatedAt + 10 }], 'sheets'), 1);
  assert.equal(S.sessions.get(saved.id).notes, 'from sheet');
  S.deleteSession(s.id);
  assert.equal(S.sessions.get(s.id), undefined);
  assert.equal(S.sessions.merge([{ ...s, updatedAt: s.updatedAt + 1 }], 'sheets'), 0, 'older than the deletion');
}

// ── sheet sync, through the Sheets API ──────────────────────────────────────
const { fakeGoogle } = await import(join(root, 'scripts/mocks/google-api.mjs'));
const G = fakeGoogle();
const g: any = globalThis;
g.fetch = G.fetch;
g.__googleToken = G.state.token;
{
  // a climb so the climbs side is exercised alongside
  R.useAscents.getState().add({ ...climb(T0), id: undefined, updatedAt: undefined });
  const sheet = await Sh.googleSheets(async () => G.state.token).open();
  usePersonal.getState().patch({ sheets: { id: sheet.id, url: sheet.url, email: null } });
  await Sync.startSheetSync();
  assert.equal(Sync.useSync.getState().sheets.status, 'idle', String(Sync.useSync.getState().sheets.error));
  assert.equal(R.queued('sheets'), 0, 'climbs synced');
  assert.equal(S.sessions.queued('sheets'), 0, 'sessions synced');
  const cols = Sh.SESSION_COLUMNS as readonly string[];
  const rows = G.tab(sheet.id, 'Sessions').cells;
  assert.equal(rows.length, 3, 'header, session, deleted session');
  const row = rows.find((r: any[]) => r[cols.indexOf('notes')] === 'from sheet');
  assert.ok(row, 'session row written');
  assert.equal(row[cols.indexOf('gym')], 'Wall Two');
  assert.equal(G.tab(sheet.id, 'Climbs').cells.length, 2, 'header, climb');

  // a sync with nothing to do writes nothing
  G.calls.length = 0;
  await Sync.syncNow();
  assert.equal(G.calls.filter((c: any) => c.url.includes('values:batchUpdate')).length, 0);

  // the sheet is an export: a hand edit there stays there and never changes the app
  const id = row[cols.indexOf('id')];
  row[cols.indexOf('notes')] = 'slight tendon strain, right ring finger';
  await Sync.syncNow();
  assert.equal(S.sessions.get(id).notes, 'from sheet', "the sheet doesn't write back");
  assert.equal(S.sessions.queued('sheets'), 0);

  // a change on the phone is written over it
  const back = S.sessions.get(id);
  S.saveSession({ session: back, start: back.start, venueId: back.venueId, venueName: back.venueName }, { notes: 'iced it' });
  await Sync.syncNow();
  assert.equal(row[cols.indexOf('notes')], 'iced it');
  assert.equal(S.sessions.get(id).notes, 'iced it', 'and the phone keeps it');

  // signed-in token expired: refreshed, sync carries on
  G.state.token = 'tok-9';
  g.__googleToken = 'tok-9';
  await Sync.syncNow();
  assert.equal(Sync.useSync.getState().sheets.status, 'idle');

  // round trip of the wire format, ended session included
  const ended = { id: 'x', start: T0, end: T0 + H, venueId: null, venueName: null, notes: null, updatedAt: 7 };
  assert.deepEqual(Sh.fromSessionRow(Object.fromEntries(Object.entries(Sh.toSessionRow(ended)).map(([k, v]) => [k, String(v)]))), ended);
}

console.log('all session tests passed');
