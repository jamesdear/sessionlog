import { BASE, effortBonus } from '../../lib/level';
import { type BleauStyle, gradeRank } from './model';
import type { BleauEntry } from './model';

/**
 * Font ticks in the score (lib/level.ts): the same points, 4^(V + effort bonus), added in
 * with the gym's. A SCORE, not a prediction: the choices below are arbitrary and explainable.
 *
 * Font → V, for now: 5+ is V4 and 7a is V6.5, evenly between (each Font step 2.5/7 ≈ 0.36 of a
 * V grade), and on at the same rate beyond: 6a V4.36, 6b V5.07, 6c V5.79, 7b V7.21, 8a V8.64.
 *
 * Tries, from bleau.info's "attempts": first attempt is a flash (1); second attempt 2; first day
 * one session (20 tries, the grade exactly); after days a few sessions (100); don't know as one
 * session. bleau.info has one tick per problem, so there are no repeats.
 */

const FROM = gradeRank('5+');
const TO = gradeRank('7a');
const LOW_V = 4;
const HIGH_V = 6.5;
const PER_STEP = (HIGH_V - LOW_V) / (TO - FROM);

/** A Font grade as a V step on the score's ladder (null for one it doesn't know, like P). */
export function fontToV(grade: string): number | null {
  const r = gradeRank(grade);
  return r < 0 ? null : LOW_V + (r - FROM) * PER_STEP;
}

export const STYLE_TRIES: Record<BleauStyle, number> = {
  'first attempt': 1,
  'second attempt': 2,
  'first day': 20,
  'after days': 100,
  "don't know": 20,
};

/** A tick's key in the points map, apart from gym ascent ids. */
export const bleauKey = (e: Pick<BleauEntry, 'problemId'>) => `bleau:${e.problemId}`;

/** Points for each scoring tick, by bleauKey. */
export function scoreBleau(entries: BleauEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    const v = fontToV(e.grade);
    if (v != null) out.set(bleauKey(e), BASE ** (v + effortBonus(STYLE_TRIES[e.style])));
  }
  return out;
}
