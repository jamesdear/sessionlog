import type { LocalAscent } from '../store/records';

/**
 * Level: a SCORE, not a prediction. Like 8a.nu's "best ten in twelve months", every
 * number here is an arbitrary choice made to be explainable; nothing is fitted or meant
 * to estimate ability.
 *
 *   - Every send earns points: 4^V on an even V ladder (V0 = 1, V1 = 4, V6 = 4,096),
 *     scaled by how many tries it took (a flash ×3.3, a long siege down to ×0.87).
 *   - Points add up: a session's, week's or month's points are a plain sum.
 *   - A score is shown as a decimal V grade, log₄(points): one V6 alone is V6.00,
 *     four V6 are V7.00.
 *
 * Only V-graded boulders score (FONT / FRENCH_B entries in gym data are traverses,
 * circuit boards and sport routes). Time decay belongs to the running level, not to a
 * session's score, and isn't here yet.
 *
 * The effort model is ../health's (health/grades.py): one session is 20 tries, tries
 * sit on a log ladder √20 apart (flash 0, ten minutes 1, one session 2, five sessions
 * 3), and the bonus is exp(-level) - exp(-2) grade steps: +0.87 for a flash, 0 for
 * a one-session send, never below -0.14.
 */

export const BASE = 4;
const SESSION_TRIES = 20;
const SPACING = Math.sqrt(SESSION_TRIES);
const BASELINE = 2; // one session: scores exactly its grade

/** Position on the even V ladder: V0 = 0, V6 = 6, V0+ = 1/3, V0- = -1/3, VB = -1. */
export function vStep(grade: string | null | undefined): number | null {
  if (!grade) return null;
  if (grade === 'VB') return -1;
  const m = /^V(\d+)([+-]?)$/.exec(grade.trim());
  if (!m) return null;
  return Number(m[1]) + (m[2] === '+' ? 1 / 3 : m[2] === '-' ? -1 / 3 : 0);
}

/** Grade steps added for the tries a send took (accumulated across sessions). */
export function effortBonus(tries: number) {
  const level = Math.log(Math.max(tries, 1)) / Math.log(SPACING);
  return Math.exp(-level) - Math.exp(-BASELINE);
}

/**
 * Points for every scoring send, by ascent id. Takes the whole history, because the
 * tries behind a send count from the previous send on that route, across sessions.
 * A repeat (the route already sent before) scores its grade with no effort bonus,
 * so re-doing an old problem in one go isn't a flash.
 */
export function scoreAscents(all: LocalAscent[]): Map<string, number> {
  const out = new Map<string, number>();
  const pending = new Map<string, number>();
  const sentBefore = new Set<string>();
  for (const a of [...all].sort((x, y) => x.ts - y.ts)) {
    if (a.route.type !== 'BOULDER' || a.route.system !== 'HUECO') continue;
    const rid = a.route.id;
    const tries = (pending.get(rid) ?? 0) + Math.max(1, a.tries);
    if (a.outcome === 'attempt') {
      pending.set(rid, tries);
      continue;
    }
    pending.set(rid, 0);
    const v = vStep(a.route.grade);
    if (v == null) continue;
    const bonus = sentBefore.has(rid) ? 0 : effortBonus(tries);
    sentBefore.add(rid);
    out.set(a.id, BASE ** (v + bonus));
  }
  return out;
}

/** A points total as a decimal V grade (null for no points). */
export function levelOf(points: number): number | null {
  return points > 0 ? Math.log(points) / Math.log(BASE) : null;
}

/** The score of a group of climbs (a session, a week…): log₄ of their points. */
export function groupLevel(ascents: LocalAscent[], points: Map<string, number>): number | null {
  let sum = 0;
  for (const a of ascents) sum += points.get(a.id) ?? 0;
  return levelOf(sum);
}

/** 6.214 → "V6.21" */
export const formatLevel = (v: number) => `V${v.toFixed(2)}`;
