// The Google Sheets datastore (personal/sheets.ts) against an in-memory Drive + Sheets API:
// creating and finding the app's spreadsheet, the row wire format, merging rules,
// hand-edit detection by fingerprint, growing the grid, batching, and token refresh.
//
//   node --no-warnings scripts/test-sheets.mts
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

// the app imports without extensions; resolve them to .ts
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx);
    } catch (e) {
      if (spec.startsWith('.')) return next(spec + '.ts', ctx);
      throw e;
    }
  },
});
const root = join(dirname(new URL(import.meta.url).pathname), '..');
const S = await import(join(root, 'app/src/personal/sheets.ts'));
const { fakeGoogle } = await import(join(root, 'scripts/mocks/google-api.mjs'));

const G = fakeGoogle();
(globalThis as any).fetch = G.fetch;
// like Google sign-in: hands out a cached token until told it's stale
const refreshed: (string | undefined)[] = [];
let cached: string | null = null;
const token = async (stale?: string) => {
  refreshed.push(stale);
  if (stale || !cached) cached = G.state.token;
  return cached;
};
const api = S.googleSheets(token);
const T = S.TABLES;
const col = (t: any, name: string) => t.cols.indexOf(name);

// ── A1 helpers ──
assert.equal(S.colName(1), 'A');
assert.equal(S.colName(26), 'Z');
assert.equal(S.colName(27), 'AA');

// ── open: creates the sheet once, then finds it ──
const first = await api.open();
assert.equal(first.created, true);
const again = await api.open();
assert.deepEqual([again.id, again.created], [first.id, false], 'found again by its Drive tag');
const id = first.id;
assert.equal(G.files[0].sheets.length, 1, 'no tabs until a source is chosen');
await api.read(id); // the app's tables, as when they're ticked
const climbsTab = () => G.tab(id, 'Climbs');
assert.deepEqual(climbsTab().cells[0], [...S.COLUMNS], 'Climbs header');
assert.deepEqual(G.tab(id, 'Sessions').cells[0], [...S.SESSION_COLUMNS], 'Sessions header');
assert.deepEqual(G.tab(id, 'Hangs').cells[0], [...S.HANG_COLUMNS], 'Hangs header');
assert.deepEqual(G.tab(id, 'Training').cells[0], [...S.TRAINING_COLUMNS], 'Training header');
assert.equal(G.files[0].sheets.length, 4, 'Sheet1 became Climbs, no stray tab');

// ── write and read back ──
let snap = await api.read(id);
assert.deepEqual(snap.rows, { climbs: [], sessions: [], hangs: [], training: [] });

const base = {
  ts: Date.UTC(2022, 11, 1, 10, 49), updatedAt: 1000, outcome: 'flash', tries: 1, points: 85,
  isRepeat: false, sportType: null, restsCount: null, segmentsCount: null, notes: null, gtId: 'a',
  venueId: 'v1', venueName: 'EustonWall',
  route: { id: 'r1', name: null, color: '#ff0000', zone: 'Cave', circuit: 'Reds', type: 'BOULDER', gi: 17.5, grade: 'V4', system: 'HUECO' },
};
const recs = [
  { ...base, id: 'gt-a' },
  {
    ...base, id: 'b', gtId: null, outcome: 'top', tries: 3, points: null, isRepeat: true,
    sportType: 'LEAD', restsCount: 1, segmentsCount: 4, notes: 'fell at the crux',
    route: { ...base.route, type: 'SPORT', grade: '7', system: 'FONT', name: 'Crimpy' },
  },
];
let changed = S.apply(T.climbs, snap.rows.climbs, recs.map(S.toRow), 50);
assert.deepEqual([...changed], [0, 1]);
await api.write(id, snap, { climbs: changed, sessions: new Set(), hangs: new Set() });

snap = await api.read(id);
const fresh = S.incoming(T.climbs, snap.rows.climbs, {}, 99);
assert.equal(fresh.length, 2, 'new to this phone');
const back = fresh.map(S.fromRow);
assert.deepEqual(back[0], recs[0], 'record a round-trips');
assert.deepEqual(back[1], recs[1], 'record b round-trips (numeric-looking grade stays a string)');

// nothing new once seen
let seen = S.seenOf(T.climbs, snap.rows.climbs);
assert.equal(S.incoming(T.climbs, snap.rows.climbs, seen, 99).length, 0);

// ── merge rules ──
assert.equal(S.apply(T.climbs, snap.rows.climbs, [S.toRow({ ...recs[0], tries: 9, updatedAt: 500 })], 60).size, 0, 'stale change ignored');
changed = S.apply(T.climbs, snap.rows.climbs, [S.toRow({ ...recs[0], outcome: 'top', updatedAt: 2000 }), S.toRow({ id: 'b', updatedAt: 3000, deleted: true })], 60);
assert.equal(changed.size, 2, 'newer change and deletion win');
await api.write(id, snap, { climbs: changed, sessions: new Set(), hangs: new Set() });
snap = await api.read(id);
const rowB = snap.rows.climbs.find((r: string[]) => r[col(T.climbs, 'id')] === 'b');
assert.equal(rowB[col(T.climbs, 'route')], 'Crimpy', 'deleted row keeps its details');
assert.equal(rowB[col(T.climbs, 'deleted')], 'TRUE');
const after = S.incoming(T.climbs, snap.rows.climbs, seen, 99).map(S.fromRow);
assert.deepEqual(after.find((c: any) => c.id === 'b'), { id: 'b', updatedAt: 3001, deleted: true, gtId: null }, 'deletion reads back (a change since last seen: stamped after the row)');
seen = S.seenOf(T.climbs, snap.rows.climbs);

// ── hand edit: the row no longer matches its fingerprint ──
climbsTab().cells[1][col(T.climbs, 'tries')] = '4'; // data row 1 is cells[1]
snap = await api.read(id);
const edited = S.incoming(T.climbs, snap.rows.climbs, seen, 12345);
assert.equal(edited.length, 1);
assert.equal(edited[0].updated_at, '12345', 'hand edit stamped now');
assert.equal(S.fromRow(edited[0]).tries, 4);
// a hand-added row without an id is ignored
climbsTab().cells.push(['2026-01-01', '10:00', 'Somewhere']);
snap = await api.read(id);
assert.equal(S.incoming(T.climbs, snap.rows.climbs, S.seenOf(T.climbs, snap.rows.climbs), 1).length, 0);

// ── grows past the grid, in requests of at most 500 rows ──
const many = Array.from({ length: 1500 }, (_, i) => S.toRow({ ...base, id: `m${i}`, updatedAt: 5000 }));
changed = S.apply(T.climbs, snap.rows.climbs, many, 70);
assert.equal(changed.size, 1500);
G.calls.length = 0;
await api.write(id, snap, { climbs: changed, sessions: new Set(), hangs: new Set() });
const writes = G.calls.filter((c: any) => c.url.includes('values:batchUpdate'));
assert.equal(writes.length, 3);
assert.ok(writes.every((w: any) => w.body.data.reduce((n: number, d: any) => n + d.values.length, 0) <= 500));
snap = await api.read(id);
assert.equal(snap.rows.climbs.length, 1503);
assert.ok(snap.tabs.climbs.rowCount >= 1504, 'grid grew');

// only changed rows are written back
changed = S.apply(T.climbs, snap.rows.climbs, [S.toRow({ ...base, id: 'm7', tries: 2, updatedAt: 6000 })], 80);
G.calls.length = 0;
await api.write(id, snap, { climbs: changed, sessions: new Set(), hangs: new Set() });
const one = G.calls.filter((c: any) => c.url.includes('values:batchUpdate'));
assert.deepEqual(one[0].body.data.map((d: any) => d.range), [`'Climbs'!A${2 + 3 + 7}:AA${2 + 3 + 7}`]);

// ── an expired token is refreshed once ──
G.state.token = 'tok-2';
refreshed.length = 0;
await api.read(id);
assert.deepEqual(refreshed.filter(Boolean), ['tok-1'], 'the refused token is dropped once, then retried');

// ── a tab deleted by hand comes back ──
G.files[0].sheets = G.files[0].sheets.filter((s: any) => s.title !== 'Sessions');
snap = await api.read(id);
assert.deepEqual(G.tab(id, 'Sessions').cells[0], [...S.SESSION_COLUMNS]);
assert.equal(snap.rows.climbs.length, 1503, 'climbs untouched');

// ── a tab made before a column was added grows it at the end ──
{
  const hangs = G.tab(id, 'Hangs');
  const old = S.HANG_COLUMNS.slice(0, S.HANG_COLUMNS.indexOf('hand'));
  hangs.cells = [[...old], ['2026-11-30', '18:00', 'Max hangs'].concat(Array(old.length - 3).fill(''))];
  hangs.cells[1][old.indexOf('id')] = 'h-old';
  hangs.cells[1][old.indexOf('session_id')] = 's1';
  hangs.cells[1][old.indexOf('ts')] = '1';
  hangs.columnCount = old.length;
  snap = await api.read(id);
  assert.equal(hangs.columnCount, S.HANG_COLUMNS.length, 'widened');
  assert.deepEqual(hangs.cells[0], [...S.HANG_COLUMNS], 'the new column is named');
  assert.equal(snap.rows.hangs.length, 1);
  assert.equal(S.fromHangRow(Object.fromEntries(S.HANG_COLUMNS.map((c: string, i: number) => [c, snap.rows.hangs[0][i]]))).hand, 'both', 'an old row reads as two hands');
  // a header changed by hand is left alone
  hangs.cells[0] = ['my', 'own', 'columns'];
  await api.read(id);
  assert.deepEqual(hangs.cells[0], ['my', 'own', 'columns']);
  hangs.cells = [[...S.HANG_COLUMNS]];
}

// ── a sheet that's gone says so ──
G.files[0].trashed = true;
await assert.rejects(api.read(id), /has gone/);

console.log('all sheet tests passed');
