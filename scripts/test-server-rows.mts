// The app's records as rows of the person's own database (personal/serverRows.ts): every row
// has exactly the columns server/schema/*.sql gives its table (the server turns away unknown
// columns, and a missing NOT NULL one), and sessions and hangboard sets come back unchanged.
//
//   node --no-warnings scripts/test-server-rows.mts
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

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
const R = await import(join(root, 'app/src/personal/serverRows.ts'));

// columns per table, from the schema's CREATE TABLEs
const sql = readdirSync(join(root, 'server/schema')).sort().map((f) => readFileSync(join(root, 'server/schema', f), 'utf8')).join('\n');
const tables: Record<string, { all: Set<string>; required: Set<string> }> = {};
for (const m of sql.matchAll(/CREATE TABLE (\w+) \(([\s\S]*?)\n\);/g)) {
  const all = new Set<string>();
  const required = new Set<string>();
  for (const line of m[2].split('\n')) {
    const c = /^\s+(\w+)\s+(TEXT|INTEGER|REAL)([^-]*)/.exec(line);
    if (!c) continue;
    all.add(c[1]);
    if (/NOT NULL/.test(c[3]) && !/DEFAULT/.test(c[3])) required.add(c[1]);
  }
  tables[m[1]] = { all, required };
}
// the server sets these itself
const SERVER = ['deleted', 'rev'];

function fits(table: string, row: Record<string, unknown>) {
  const t = tables[table];
  assert.ok(t, table);
  const extra = Object.keys(row).filter((k) => !t.all.has(k));
  assert.deepEqual(extra, [], `${table}: columns the schema doesn't have`);
  const missing = [...t.all].filter((k) => !SERVER.includes(k) && !(k in row));
  assert.deepEqual(missing, [], `${table}: columns left out`);
  for (const k of t.required) if (!SERVER.includes(k)) assert.notEqual(row[k], null, `${table}.${k} is NOT NULL`);
}

const climb = {
  id: 'c1', ts: 1_700_000_000_000, outcome: 'flash', tries: 1, venueId: 'v1', venueName: 'The Arch',
  route: { id: 'r1', name: null, color: 'red', zone: 'Cave', circuit: null, type: 'BOULDER', grade: '6B', gi: 42, system: 'font' },
  isRepeat: false, source: 'local', updatedAt: 1_700_000_000_500, gtId: 'gt1', gtSig: 'true|1|1700000000000',
};
fits('climbs', R.climbRow(climb));
assert.equal(R.climbRow(climb).updated_at, 1_700_000_000_500);
assert.equal(R.climbRow({ ...climb, updatedAt: undefined }).updated_at, climb.ts, 'an old climb with no updatedAt uses its time');
assert.deepEqual(R.climbRow({ id: 'c2', updatedAt: 5, deleted: true }), { id: 'c2', updated_at: 5, deleted: 1 });

const session = { id: 's1', start: 1, end: 2, venueId: null, venueName: null, notes: 'felt strong', updatedAt: 3 };
fits('sessions', R.sessionRow(session));
assert.deepEqual(R.sessionFromRow({ ...R.sessionRow(session), deleted: 0, rev: 7 }), session);

const set = {
  id: 'h1', sessionId: 's1', ts: 10, workoutId: 'max', workout: 'Max hangs', stepId: 'a', step: 'Half crimp', boardId: 'bm1000',
  board: 'Beastmaker 1000', holdId: 'edge-20', hold: '20 mm edge', grip: 'Half crimp', edgeMm: 20, loadKg: -5, hangS: 10, restS: 3,
  reps: 6, done: 5, failedAtS: 7.5, hand: 'left', notes: null, updatedAt: 11,
};
fits('hang_sets', R.hangRow(set));
assert.deepEqual(R.hangFromRow({ ...R.hangRow(set), deleted: 0, rev: 1 }), set);
assert.equal(R.hangRow({ ...set, hand: undefined }).hand, 'both', 'sets from before one-handed hangs');
assert.deepEqual(R.hangFromRow({ id: 'h1', updated_at: 12, deleted: 1 }), { id: 'h1', updatedAt: 12, deleted: true });

const tset = {
  id: 't1', sessionId: 's1', ts: 10, workoutId: 'pull-strength', workoutName: 'Pulling strength', blockId: 'weighted', blockName: 'Weighted pull-ups',
  exerciseId: 'pullup', exerciseName: 'Pull-up', grip: null, equipmentId: 'eq1', equipmentName: 'Bar', equipmentTypeId: 'pullup-bar',
  positionId: null, positionName: null, depthMm: null, hand: 'both', loadKg: 10, loadMode: 'body±', bodyweightKg: 71.5, reps: 4, onS: null,
  offS: null, done: 4, failedAtS: null, notes: 'felt good', updatedAt: 11,
};
fits('training_sets', R.trainingRow(tset));
assert.deepEqual(R.trainingFromRow({ ...R.trainingRow(tset), deleted: 0, rev: 1 }), tset);
const timed = { ...tset, exerciseId: 'hang', onS: 7, offS: 3, grip: 'Half crimp', positionId: 'edge-20', positionName: '20 mm edge', depthMm: 20, loadMode: 'body±', loadKg: -5, hand: 'left', failedAtS: 4.5 };
assert.deepEqual(R.trainingFromRow({ ...R.trainingRow(timed), deleted: 0, rev: 1 }), timed);

console.log('server rows: ok');

// the app's copy of the schema (for reading a file on the device) is the server's
const { schemaModule } = await import(join(root, 'scripts/gen-schema.mjs'));
assert.equal(readFileSync(join(root, 'app/src/personal/schemaSql.ts'), 'utf8'), schemaModule(), 'run node scripts/gen-schema.mjs');
console.log('schema copy: ok');
