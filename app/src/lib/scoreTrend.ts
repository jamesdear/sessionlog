import type { LocalAscent } from '../store/records';
import { BASE, levelOf } from './level';

/**
 * The performance score over time: a SCORE, like the session scores (lib/level.ts), not a
 * prediction. On any date it is log₄ of every send's points so far, each discounted for its
 * age by exp(-2 × years ago): points halve every 4.2 months (ln 2 / 2 years), as in
 * ../health's health/grades.py (DECAY_PER_YEAR = 2, a six-month window).
 *
 * Discounting a term inside a base-4 sum is the same as sliding its grade down by
 * 2 / ln 4 = 1.44 grades a year, so a single V6 scores V6.00 the day it's sent, V5.28 six
 * months later and V4.56 after a year, unless more sends top it up.
 */

export const DECAY_PER_YEAR = 2;
const YEAR = 365.25 * 24 * 3600 * 1000;
const WEEK = 7 * 24 * 3600 * 1000;

export type ScorePoint = { ts: number; level: number };
/** Anything scored: a send's id (its key in the points map) and when it was. */
type Scored = Pick<LocalAscent, 'id' | 'ts'>;

/**
 * The score at the end of every week from the first send to `until`, plus one point right
 * after each session's last send so peaks aren't smoothed away.
 */
export function scoreSeries(ascents: Scored[], points: Map<string, number>, until = Date.now()): ScorePoint[] {
  const sends = ascents
    .filter((a) => points.has(a.id))
    .map((a) => ({ ts: a.ts, p: points.get(a.id)! }))
    .sort((a, b) => a.ts - b.ts);
  if (!sends.length) return [];
  const times = new Set<number>();
  for (let t = sends[0].ts; t <= until; t += WEEK) times.add(t);
  times.add(until);
  sends.forEach((s, i) => {
    if (i === sends.length - 1 || sends[i + 1].ts - s.ts > 6 * 3600 * 1000) times.add(s.ts);
  });

  const out: ScorePoint[] = [];
  let sum = 0;
  let at = sends[0].ts;
  let i = 0;
  for (const t of [...times].sort((a, b) => a - b)) {
    while (i < sends.length && sends[i].ts <= t) {
      sum = sum * Math.exp((-DECAY_PER_YEAR * (sends[i].ts - at)) / YEAR) + sends[i].p;
      at = sends[i].ts;
      i++;
    }
    const level = levelOf(sum * Math.exp((-DECAY_PER_YEAR * (t - at)) / YEAR));
    if (level != null) out.push({ ts: t, level });
  }
  return out;
}

/** The score today. */
export function currentScore(ascents: Scored[], points: Map<string, number>, now = Date.now()): number | null {
  let sum = 0;
  for (const a of ascents) {
    const p = points.get(a.id);
    if (p && a.ts <= now) sum += p * Math.exp((-DECAY_PER_YEAR * (now - a.ts)) / YEAR);
  }
  return levelOf(sum);
}

export const GRADES_PER_YEAR = DECAY_PER_YEAR / Math.log(BASE);
