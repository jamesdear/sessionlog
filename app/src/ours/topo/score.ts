import { BASE, effortBonus } from '../../lib/level';
import { fontToV } from '../bleau/score';
import type { TopoEntry } from './model';

/**
 * The Topo's boulder ticks in the score, the same way as bleau.info's (bleau/score.ts): their
 * Font grade on the V ladder, plus the effort bonus. Tries from the style: flash or onsight is
 * a flash (1), anything else (red point…) one session (20), so it scores exactly its grade.
 * Routes (sport, trad) don't score: the score is a bouldering one.
 */

export const topoKey = (e: Pick<TopoEntry, 'id'>) => `topo:${e.id}`;

export function scoreTopo(entries: TopoEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of entries) {
    if (e.genre !== 'Boulder') continue;
    const v = fontToV(e.grade);
    if (v == null) continue;
    const tries = e.style === 'flash' || e.style === 'onsight' ? 1 : 20;
    out.set(topoKey(e), BASE ** (v + effortBonus(tries)));
  }
  return out;
}
