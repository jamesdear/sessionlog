// 8a.nu as a linked account (app/src/ours/eighta): usernames, its ticks as outdoor ticks, a
// climb logged on two sites counted once, and its boulders scored like The Topo's.
//
//   node --no-warnings scripts/test-eighta.mts
import { registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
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
const { eightaUsername, asOutdoor, outdoorTicks } = await app('ours/eighta/model.ts');
const { scoreTopo } = await app('ours/topo/score.ts');

// ── usernames ──
assert.equal(eightaUsername('mo-mirza'), 'mo-mirza');
assert.equal(eightaUsername('  Mo-Mirza '), 'mo-mirza');
assert.equal(eightaUsername('https://www.8a.nu/user/mo-mirza/bouldering'), 'mo-mirza');
assert.equal(eightaUsername('8a.nu/en/user/mo-mirza'), 'mo-mirza');
assert.throws(() => eightaUsername('mo mirza'));
assert.throws(() => eightaUsername('../admin'));

// ── as outdoor ticks ──
const tick = (id: string, ymd: string, name: string, extra = {}) => ({
  id, ymd, name, grade: '7A', category: 'bouldering', style: 'flash', tries: null, crag: 'Llanberis Pass', sector: null,
  area: 'North Wales', country: 'United Kingdom', rating: 5, comment: null, dateMs: new Date(ymd).getTime(), ...extra,
});
const king = tick('eight_a:1', '2026-09-07', 'King of Drunks');
const o = asOutdoor(king, 'mo-mirza');
assert.equal(o.id, '8a:eight_a:1');
assert.equal(o.genre, 'Boulder');
assert.equal(o.styleLabel, 'Flash');
assert.equal(o.source, '8a');
assert.equal(o.url, 'https://www.8a.nu/user/mo-mirza/bouldering');
assert.equal(asOutdoor(tick('eight_a:2', '2026-08-13', 'Fight club', { category: 'sportclimbing', grade: '7c', style: 'redpoint' }), 'mo-mirza').genre, 'Sport');

// ── each climb once ──
const topo = [{ ...asOutdoor(tick('x', '2026-09-09', 'Paul O’Grady'), 'x'), id: 'ogwen/paul-o-grady@2026-09-09', source: undefined, url: undefined }];
const bleau = [{ ymd: '2026-10-01', name: 'La Marie-Rose' }];
const eighta = [
  king,
  tick('eight_a:3', '2026-09-09', 'Paul O’Grady SS'), // on The Topo too
  tick('eight_a:4', '2026-10-01', 'La Marie Rose', { crag: 'Bas Cuvier' }), // on bleau.info too
];
const all = outdoorTicks(topo, eighta, 'mo-mirza', bleau);
assert.deepEqual(all.map((t: any) => t.id), ['ogwen/paul-o-grady@2026-09-09', '8a:eight_a:1'], 'logged twice: shown once; newest first');
assert.equal(outdoorTicks(topo, eighta, null, bleau), topo, 'not linked here: nothing from 8a.nu');

// ── scored like The Topo's boulders ──
const pts = scoreTopo(all);
assert.ok(pts.get('topo:8a:eight_a:1')! > 0, 'an 8a.nu boulder scores');
assert.equal(scoreTopo([o]).get('topo:8a:eight_a:1'), scoreTopo([{ ...o, id: 'same' }]).get('topo:same'), 'as The Topo’s would');
assert.equal(scoreTopo([asOutdoor(tick('eight_a:5', '2026-08-13', 'Route', { category: 'sportclimbing', grade: '7c' }), 'm')]).size, 0, 'routes don’t score');

console.log('eighta: ok');
