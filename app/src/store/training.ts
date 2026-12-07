import { pad } from '../lib/dates';
import { createCollection } from './collection';

/**
 * Training sets (TRAINING.md §3, LoggedSet): one record per set, per hand, of any exercise on
 * any kit. Raw facts only: what was done, on which item and position, at what load and
 * bodyweight, how long or how many. Comparisons are worked out when shown, never stored.
 *
 * Names are copied onto the set (workout, block, exercise, item, position) so it still reads
 * after any of them is edited or deleted. Sets hung before the refactor keep their ids (h…).
 * They belong to a session by id, like notes; the database table is training_sets.
 */
export type TrainingSet = {
  id: string;
  sessionId: string;
  /** When the set started. */
  ts: number;
  workoutId: string | null;
  workoutName: string | null;
  blockId: string | null;
  blockName: string | null;
  exerciseId: string;
  exerciseName: string;
  /** The grip, as shown ("Half crimp"), when the exercise has one. */
  grip: string | null;
  equipmentId: string;
  equipmentName: string;
  equipmentTypeId: string;
  positionId: string | null;
  positionName: string | null;
  /** The position's depth, as known then. */
  depthMm: number | null;
  hand: 'both' | 'left' | 'right';
  /** As set: added (+) or taken off (−) for body±, the whole weight for external, 0 for body. */
  loadKg: number;
  loadMode: 'body±' | 'external' | 'body';
  /** Bodyweight then, when known (body± loads only mean something against it). */
  bodyweightKg: number | null;
  /** The target: reps, and for a timed set seconds on and off. */
  reps: number;
  onS: number | null;
  offS: number | null;
  /** Reps done in full. */
  done: number;
  /** Seconds into the rep that was let go of or put down, if one was. */
  failedAtS: number | null;
  notes: string | null;
  updatedAt: number;
};

const monthOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const training = createCollection<TrainingSet>({
  prefix: 't',
  bucketOf: (s) => monthOf(s.ts),
  compare: (a, b) => a.ts - b.ts,
  backends: ['sheets', 'server'],
});

export const useTrainingSets = training.useStore;

const newId = () => 't' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export function logSet(s: Omit<TrainingSet, 'id' | 'updatedAt'>): TrainingSet {
  return training.put({ ...s, id: newId() });
}

/** Take a set back (logged by mistake). */
export function removeSet(id: string) {
  training.remove(id);
}

/** Put a set taken back where it was (undo). */
export function restoreSet(t: TrainingSet) {
  const { updatedAt: _, ...rest } = t;
  return training.put(rest);
}

/** Drop every set of a session (when the session itself is deleted). */
export function deleteSessionSets(sessionId: string) {
  for (const s of training.all()) if (s.sessionId === sessionId) training.remove(s.id);
}

/** Correct how a set went (e.g. it was logged as held but wasn't). */
export function correctSet(id: string, how: { done: number; failedAtS: number | null }): TrainingSet | null {
  const cur = training.get(id);
  if (!cur) return null;
  const { updatedAt: _, ...rest } = cur;
  return training.put({ ...rest, done: Math.max(0, Math.min(cur.reps, how.done)), failedAtS: how.failedAtS });
}
