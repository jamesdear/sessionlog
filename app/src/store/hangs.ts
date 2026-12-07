import { pad } from '../lib/dates';
import { createCollection } from './collection';

/**
 * Hangboard sets: one record per set hung (a set is one or more hangs on the same hold,
 * with short rests between them). They belong to a stored session by id, like the notes
 * do, and live on the phone and in the Google Sheet ("Hangs" tab).
 *
 * A record keeps names as well as ids (workout, step, board, hold) so the sheet reads on
 * its own and an old set still makes sense after its workout is edited or deleted.
 */

export type HangSet = {
  id: string;
  sessionId: string;
  /** When the set's first hang started. */
  ts: number;
  workoutId: string;
  workout: string;
  stepId: string;
  step: string;
  boardId: string;
  board: string;
  holdId: string;
  hold: string;
  grip: string;
  /** The hold's depth, when it has one. */
  edgeMm: number | null;
  /** Added (+) or taken off with a pulley (−), kg. 0 = bodyweight. */
  loadKg: number;
  /** As planned: seconds on, seconds off between hangs, hangs in the set. */
  hangS: number;
  restS: number;
  reps: number;
  /** Hangs held for their full time. */
  done: number;
  /** Seconds into the hang that was let go of, if one was. */
  failedAtS: number | null;
  /** Which hand(s): one-handed sets are logged one per hand. */
  hand: 'both' | 'left' | 'right';
  notes: string | null;
  updatedAt: number;
};

const monthOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const hangs = createCollection<HangSet>({
  prefix: 'h',
  bucketOf: (h) => monthOf(h.ts),
  compare: (a, b) => a.ts - b.ts,
  backends: ['sheets', 'server'],
});

export const useHangRecords = hangs.useStore;

const newId = () => 'h' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export function logHangSet(h: Omit<HangSet, 'id' | 'updatedAt'>): HangSet {
  return hangs.put({ ...h, id: newId() });
}

/** Drop every set of a session (when the session itself is deleted). */
export function deleteSessionHangs(sessionId: string) {
  for (const h of hangs.all()) if (h.sessionId === sessionId) hangs.remove(h.id);
}

/** Correct how a set went (e.g. it was logged as held but wasn't). */
export function correctHangSet(id: string, how: { done: number; failedAtS: number | null }): HangSet | null {
  const cur = hangs.all().find((h) => h.id === id);
  if (!cur) return null;
  const { updatedAt: _, ...rest } = cur;
  return hangs.put({ ...rest, done: Math.max(0, Math.min(cur.reps, how.done)), failedAtS: how.failedAtS });
}
