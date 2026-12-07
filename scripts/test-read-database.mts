// Reading a database file on the device (app/src/personal/readDatabase.ts), with real files
// made by the server's own code (server/person_db.py): a normal one, a hostile one, one from a
// newer SessionLog, and things that aren't SessionLog databases at all.
//
//   node --no-warnings scripts/test-read-database.mts
import { registerHooks, createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
const { readRows } = await import(join(root, 'app/src/personal/readDatabase.ts'));
const require = createRequire(join(root, 'app/package.json'));
const SQL = await require('sql.js/dist/sql-wasm-inline.js')();

const dir = mkdtempSync(join(tmpdir(), 'read-db-'));
/** A database file made by the server's code, then changed by `sql`. */
function made(name: string, sql: string) {
  const path = join(dir, name);
  execFileSync('uv', ['run', '-q', 'python', '-c', `
import sqlite3, sys, person_db
c = person_db.open_person(sys.argv[1]); c.close()
c = sqlite3.connect(sys.argv[1]); c.executescript(sys.argv[2]); c.commit(); c.close()
`, path, sql], { cwd: join(root, 'server') });
  return new Uint8Array(readFileSync(path));
}

// a normal file: every row of the schema's tables, without the server's change numbers
const normal = made('normal.db', `
INSERT INTO sessions (id, start_at, notes, updated_at, rev) VALUES ('s1', 1, 'felt strong', 5, 9);
INSERT INTO sessions (id, start_at, updated_at, deleted) VALUES ('s2', 1, 6, 1);
INSERT INTO settings (id, value, updated_at) VALUES ('prefs', '{"a":1}', 7);
`);
const rows = readRows(SQL, normal);
assert.deepEqual(rows.map(([t, r]: any) => [t, r.id]), [['sessions', 's1'], ['sessions', 's2'], ['settings', 'prefs']]);
const s1 = rows[0][1];
assert.equal(s1.notes, 'felt strong');
assert.ok(!('rev' in s1), "the server's change number stays behind");
assert.equal(rows[1][1].deleted, 1, 'deletions travel');

// a hostile file: what it adds is never read or run, and names are quoted
const hostile = made('hostile.db', `
CREATE TABLE "x"" ; DROP TABLE sessions; --" (id TEXT);
CREATE TABLE secrets (id TEXT PRIMARY KEY, updated_at INTEGER, token TEXT);
INSERT INTO secrets VALUES ('a', 1, 'sk-live');
ALTER TABLE sessions ADD COLUMN "evil"" , (SELECT 1)" TEXT;
CREATE VIEW climbs_view AS SELECT * FROM secrets;
CREATE TABLE log (what TEXT);
CREATE TRIGGER t AFTER INSERT ON meta BEGIN INSERT INTO log VALUES ('ran'); END;
INSERT INTO sessions (id, start_at, updated_at) VALUES ('s1', 1, 5);
`);
const got = readRows(SQL, hostile);
assert.deepEqual(got.map(([t]: any) => t), ['sessions'], 'only the schema’s own tables, never a view');
assert.deepEqual(Object.keys(got[0][1]).sort(), ['deleted', 'end_at', 'id', 'notes', 'start_at', 'updated_at', 'venue_id', 'venue_name'], 'only its own columns');

// newer SessionLog: refused; not a SessionLog database: refused
assert.throws(() => readRows(SQL, made('newer.db', 'PRAGMA user_version = 99;')), /newer SessionLog/);
assert.throws(() => readRows(SQL, made('zero.db', 'PRAGMA user_version = 0;')), /isn’t a SessionLog database/);
assert.throws(() => readRows(SQL, new TextEncoder().encode('SQLite format 3\0 but not really')));

// a file from before training (schema 2) is brought up to date here, its hangboard sets as training sets
const older = made('older.db', `
INSERT INTO sessions (id, start_at, venue_name, updated_at) VALUES ('s', 1, 'Home', 1);
INSERT INTO hang_sets (id, session_id, ts, workout_id, workout_name, step_id, step_name, board_id, board_name, hold_id, hold_name, grip, edge_mm, load_kg, hand, hang_s, rest_s, reps, done, updated_at)
  VALUES ('h1', 's', 5, 'maxhangs', 'Max hangs', 'half', 'Half crimp', 'edges', 'Edge', 'edge-20', '20 mm edge', 'Half crimp', 20, -5, 'both', 10, 0, 1, 1, 9);
DROP TRIGGER hang_sets_to_training; DROP TRIGGER hang_sets_to_training_changed; DROP TRIGGER hang_sets_to_training_deleted;
DROP VIEW hang_as_training; DROP TABLE training_sets; DROP TABLE eighta_ticks; PRAGMA user_version = 2;
`);
const up = readRows(SQL, older);
const t = up.find(([table]: any) => table === 'training_sets');
assert.ok(t, 'brought up to schema 3');
assert.equal(t[1].equipment_id, 'edges@home');
assert.ok(up.length && readRows(SQL, made('eighta.db', "INSERT INTO eighta_ticks (id, ymd, name, grade, category, style, crag, updated_at) VALUES ('eight_a:1', '2026-09-07', 'King of Drunks', '7A', 'bouldering', 'flash', 'Llanberis Pass', 1);")).some(([table]: any) => table === 'eighta_ticks'), '8a.nu ticks are read too');

console.log('read database: ok');
