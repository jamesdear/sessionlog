// Data exports from other apps (app/src/personal/exports): reading a .zip and CSV, and Griptonite's
// export as SessionLog climbs. The export here is made up.
//
//   node --no-warnings scripts/test-imports.mts
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import assert from 'node:assert/strict';

const root = join(dirname(new URL(import.meta.url).pathname), '..');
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
const app = (p: string) => import(join(root, 'app/src', p));
const { readZip, readCsv } = await app('personal/exports/files.ts');
const { fromGriptoniteExport, isGriptoniteExport, timeOf } = await app('personal/exports/griptonite.ts');

// ── CSV ──
assert.deepEqual(readCsv('a,b\n1,2\r\n"x, ""y""","line\nbreak"\n'), [
  { a: '1', b: '2' },
  { a: 'x, "y"', b: 'line\nbreak' },
]);
assert.deepEqual(readCsv('﻿a\n1'), [{ a: '1' }]);
assert.deepEqual(readCsv(''), []);

// ── zip: one stored file, one deflated, in a folder ──
function zip(files: [string, string, boolean][]): Uint8Array {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let off = 0;
  for (const [name, text, deflate] of files) {
    const raw = Buffer.from(text);
    const data = deflate ? deflateRawSync(raw) : raw;
    const n = Buffer.from(name);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(deflate ? 8 : 0, 8);
    l.writeUInt32LE(data.length, 18);
    l.writeUInt32LE(raw.length, 22);
    l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(off, 42);
    locals.push(l, n, data);
    centrals.push(c, n);
    off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(files.length, 8);
  e.writeUInt16LE(files.length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, e]));
}
const z = await readZip(zip([['export/', '', false], ['export/a.txt', 'stored', false], ['export/b.csv', 'x,y\n'.repeat(50), true]]));
assert.deepEqual([...z.keys()], ['a.txt', 'b.csv']);
assert.equal(new TextDecoder().decode(z.get('b.csv')), 'x,y\n'.repeat(50));
await assert.rejects(readZip(new Uint8Array(40)), /isn’t a .zip/);

// ── times ──
assert.equal(timeOf('2024-06-06 22:32:44.411940+01:00'), Date.parse('2024-06-06T21:32:44.411Z'));
assert.equal(timeOf('2024-06-06 22:32:44+00:00'), Date.parse('2024-06-06T22:32:44.000Z'));
assert.ok(Number.isNaN(timeOf('yesterday')));

// ── Griptonite's export ──
const ATTEMPTS = `route_id,route_name,grade_value,grade_system,gym_name,climb_type,timestamp,success,flash,sport_type,used_last_hold,zone_reached,hold_reached
r-flash,Blue 3,V3,HUECO,Test Wall,BOULDER,2025-03-01 18:00:00.000001+00:00,True,True,,,,
r-three,Red 5,V5,HUECO,Test Wall,BOULDER,2025-03-01 18:10:00.000001+00:00,False,False,,,,
r-three,Red 5,V5,HUECO,Test Wall,BOULDER,2025-03-01 18:10:00.000002+00:00,False,False,,,,
r-three,Red 5,V5,HUECO,Test Wall,BOULDER,2025-03-01 18:10:00.000003+00:00,True,False,,,,
r-three,Red 5,V5,HUECO,Test Wall,BOULDER,2025-03-08 18:00:00.000001+00:00,True,False,,,,
r-fail,"Green, the long one",V6,HUECO,Other Gym,BOULDER,2025-03-01 18:20:00.000001+00:00,False,False,,,,
r-fail,"Green, the long one",V6,HUECO,Other Gym,BOULDER,2025-03-01 18:20:00.000002+00:00,False,False,,,,
r-known,Yellow 2,V2,HUECO,Test Wall,BOULDER,2025-03-01 18:30:00.000001+00:00,True,True,,,,
,no route,V2,HUECO,Test Wall,BOULDER,2025-03-01 18:40:00+00:00,True,True,,,,
`;
const ROUTES = `route_id,name,collection_type,collection_name,collection_id,gym_name,climb_type,grade_value,grade_system,grade_ircra,styles,skills,holds,star_rating,difficulty_feedback,set_date,strip_date
r-three,Red 5,circuit,Reds,c1,Test Wall,BOULDER,V5,HUECO,19.5,,,,,,2025-02-01 10:00:00+00:00,
r-flash,Blue 3,circuit,Blues,c2,Test Wall,BOULDER,V3,HUECO,15.5,,,,,,2025-02-01 10:00:00+00:00,
`;
const files = new Map([
  ['Attempts.csv', ATTEMPTS],
  ['Routes.csv', ROUTES],
]);
assert.ok(isGriptoniteExport(files));
assert.ok(!isGriptoniteExport(new Map([['Attempts.csv', 'date,name\n']])));

const have = [
  // read from Griptonite before: the same climb, a few seconds off
  { id: 'gt-1', ts: Date.parse('2025-03-01T18:30:04Z'), outcome: 'flash', tries: 1, venueId: 'v-test', venueName: 'Test Wall', route: { id: 'r-known' } },
];
const r = fromGriptoniteExport(files, have, 5);
const by = Object.fromEntries(r.changes.map((c: any) => [`${c.route.id}@${new Date(c.ts).toISOString().slice(5, 10)}`, c]));
assert.deepEqual(Object.keys(by).sort(), ['r-fail@03-01', 'r-flash@03-01', 'r-three@03-01', 'r-three@03-08']);
assert.equal(r.known, 1, 'the climb the app already has');
assert.equal(r.bad, 1, 'the row with no route');

assert.equal(by['r-flash@03-01'].outcome, 'flash');
assert.equal(by['r-flash@03-01'].tries, 1);
assert.equal(by['r-three@03-01'].outcome, 'top', 'three tries, the send last');
assert.equal(by['r-three@03-01'].tries, 3);
assert.equal(by['r-three@03-01'].ts, Date.parse('2025-03-01T18:10:00.000Z'));
assert.equal(by['r-three@03-08'].tries, 1, 'a week later is another climb');
assert.equal(by['r-three@03-08'].outcome, 'top', 'sent before, so not a flash');
assert.equal(by['r-fail@03-01'].outcome, 'attempt');
assert.equal(by['r-fail@03-01'].tries, 2);
assert.equal(by['r-fail@03-01'].route.name, 'Green, the long one');

const red = by['r-three@03-01'];
assert.equal(red.route.gi, 19.5, 'the grade as the app keeps it, from Routes.csv');
assert.equal(red.route.circuit, 'Reds');
assert.equal(red.route.grade, 'V5');
assert.equal(red.venueId, 'v-test', 'a gym the app knows keeps its id');
assert.equal(by['r-fail@03-01'].venueId, 'gym:Other Gym');
assert.equal(by['r-fail@03-01'].route.gi, -1, 'not in Routes.csv');
assert.equal(red.updatedAt, 5);
assert.deepEqual(r.gyms, [
  { name: 'Test Wall', climbs: 3 },
  { name: 'Other Gym', climbs: 1 },
]);

// the same export again, once it's in: nothing new
const again = fromGriptoniteExport(files, [...have, ...r.changes]);
assert.equal(again.changes.length, 0);
assert.equal(again.known, 5);

console.log('imports: ok');
