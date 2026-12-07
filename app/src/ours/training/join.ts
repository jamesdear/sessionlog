import { SESSION_GAP } from '../../personal/sessionize';
import type { TrainingSet } from '../../store/training';
import { loadText } from './exercises';

/**
 * Attaching training sets to their sessions. A set names its stored session, so this is a
 * lookup; a set whose session is gone shows nowhere. Sets keep an open session open (as climbs
 * do) and stretch its span. Pure (no React), so scripts test it.
 */

type View = { session: { id: string; end: number | null } | null; start: number; end: number; open: boolean };

/** A set's seconds on the clock: held reps, or counted reps at a few seconds each. */
const setSeconds = (t: Pick<TrainingSet, 'reps' | 'onS' | 'offS'>) => (t.onS != null ? (t.onS + (t.offS ?? 0)) * t.reps : t.reps * 4);

export function attachTraining<V extends View>(views: V[], sets: TrainingSet[], now = Date.now()): (V & { training: TrainingSet[] })[] {
  const by = new Map<string, TrainingSet[]>();
  for (const t of sets) (by.get(t.sessionId) ?? by.set(t.sessionId, []).get(t.sessionId)!).push(t);
  return views.map((v) => {
    const training = (v.session && by.get(v.session.id)) || [];
    if (!training.length) return { ...v, training };
    training.sort((a, b) => a.ts - b.ts);
    const t = training[training.length - 1];
    const last = t.ts + setSeconds(t) * 1000;
    const byHand = v.session!.end != null;
    return {
      ...v,
      training,
      end: byHand ? v.end : Math.max(v.end, last),
      open: v.open || (!byHand && now - last <= SESSION_GAP && now >= v.start),
    };
  });
}

/** Done in full? A timed set let go of early, or a counted one with reps missing, wasn't. */
export const short = (t: Pick<TrainingSet, 'onS' | 'done' | 'reps' | 'failedAtS'>) => (t.onS == null ? t.done < t.reps : t.failedAtS != null);

/** "3/5 reps", "4/6 × 7 s", "10 s". */
export const shapeOf = (t: Pick<TrainingSet, 'onS' | 'done' | 'reps'>) => (t.onS == null ? `${t.done}/${t.reps} reps` : t.reps > 1 ? `${t.done}/${t.reps} × ${t.onS} s` : `${t.onS} s`);

/** One line for a set: "L · +10 kg · 10 s ✓", "+10 kg · 10 s · let go at 6.5 s", "24 kg · 4/5 reps ✗". */
export function setLine(t: TrainingSet) {
  const hand = t.hand === 'left' ? 'L · ' : t.hand === 'right' ? 'R · ' : '';
  const load = loadText(t.loadKg, t.loadMode);
  const end = t.onS != null && t.failedAtS != null ? ` · let go at ${t.failedAtS} s` : short(t) ? ' ✗' : ' ✓';
  return `${hand}${load ? `${load} · ` : ''}${shapeOf(t)}${end}`;
}

/** What a session's sets came to: by exercise, then block, in the order done. */
export type TrainingGroup = { key: string; exercise: string; block: string | null; grip: string | null; equipment: string; position: string | null; sets: TrainingSet[] };

export function groupSets(sets: TrainingSet[]): TrainingGroup[] {
  const out: TrainingGroup[] = [];
  for (const t of sets) {
    const key = `${t.exerciseId}|${t.workoutId}|${t.blockId}|${t.equipmentId}|${t.positionId}`;
    const g = out[out.length - 1];
    if (g && g.key === key) g.sets.push(t);
    else out.push({ key, exercise: t.exerciseName, block: t.blockName, grip: t.grip, equipment: t.equipmentName, position: t.positionName, sets: [t] });
  }
  return out;
}

export function summarise(sets: TrainingSet[]) {
  const short_ = sets.filter(short).length;
  const time = sets.reduce((n, t) => n + (t.onS != null ? t.done * t.onS + (t.failedAtS ?? 0) : 0), 0);
  const reps = sets.reduce((n, t) => n + (t.onS == null ? t.done : 0), 0);
  const exercises = [...new Set(sets.map((t) => t.exerciseName))];
  const workouts = [...new Set(sets.map((t) => t.workoutName).filter((x): x is string => !!x))];
  return { sets: sets.length, short: short_, time, reps, exercises, workouts };
}
