import { GRIPS, type GripId } from '../hangboard/boards';
import type { TrainingSet } from '../../store/training';
import type { Exercise } from './exercises';
import { type Hand, newBlockId, newWorkoutId, REP_S, SWITCH_S, type Block, type SetTarget, type Workout } from './workouts';

/**
 * Training without a plan ("Just train"): pick an exercise, go, rest, go again, change, finish.
 * Each set is timed and logged as it happens, like a workout's, with no workout behind it. Pure
 * (no React), so scripts test it.
 */

/** Which hand: both, one, or left and right in turn (each set flips). */
export type FreeHands = 'both' | 'left' | 'right' | 'alt';

export type FreeSetup = {
  exerciseId: string;
  itemId: string | null;
  positionId: string | null;
  /** The depth, for an edge chosen by its depth (an edge of any depth has no id of its own). */
  depthMm: number | null;
  grip: GripId | null;
  hands: FreeHands;
  /** Timed (held) or counted. */
  timed: boolean;
  /** Timed: seconds to hold; null = until you let go (a stopwatch). */
  onS: number | null;
  /** Counted: reps to do. */
  reps: number;
  /** Rest after a set; null = no target, the clock counts up. */
  restS: number | null;
  /** Left and right in turn: the rest after the left hand's set, before the right's. */
  switchS: number;
  loadKg: number;
};

export const gripId = (label: string | null): GripId | null => GRIPS.find((g) => g.label === label)?.id ?? null;

/** A set's seconds on the clock: as held (let go early counts to when), or counted reps at REP_S. */
export function setSeconds(t: Pick<TrainingSet, 'reps' | 'onS' | 'offS' | 'done' | 'failedAtS'>) {
  if (t.onS == null) return t.reps * REP_S;
  if (t.failedAtS != null) return t.done * (t.onS + (t.offS ?? 0)) + t.failedAtS;
  return t.reps * t.onS + Math.max(0, t.reps - 1) * (t.offS ?? 0);
}

/** The setup a logged set was done with, ready to do again. */
export function setupOf(t: TrainingSet, restS: number | null = null): FreeSetup {
  return {
    exerciseId: t.exerciseId,
    itemId: t.equipmentId,
    positionId: t.positionId,
    depthMm: t.depthMm,
    grip: gripId(t.grip),
    hands: t.hand,
    timed: t.onS != null,
    onS: t.onS,
    reps: t.onS == null ? t.reps : 5,
    restS,
    switchS: SWITCH_S,
    loadKg: t.loadKg,
  };
}

/** Same exercise, grip and place on the kit, done the same way: one "same again" choice. */
const likeKey = (t: TrainingSet) => [t.exerciseId, t.grip, t.equipmentId, t.positionId, t.onS == null ? 'n' : 't', t.hand === 'both' ? 'b' : '1'].join('|');

/**
 * The last few different things you did (newest first), on kit that's here: each as a setup, at
 * the load you last used. A one-handed one alternates if you did both hands; the rest you took
 * is the usual gap between its sets.
 */
export function recentSetups(sets: TrainingSet[], here: (t: TrainingSet) => boolean, n = 4): { setup: FreeSetup; set: TrainingSet }[] {
  const out: { setup: FreeSetup; set: TrainingSet }[] = [];
  const seen = new Set<string>();
  for (let i = sets.length - 1; i >= 0 && out.length < n; i--) {
    const t = sets[i];
    const k = likeKey(t);
    if (seen.has(k) || !here(t)) continue;
    seen.add(k);
    const same = sets.filter((x) => x.sessionId === t.sessionId && likeKey(x) === k);
    const hands = new Set(same.map((x) => x.hand));
    const setup = setupOf(t, restOf(same));
    if (hands.has('left') && hands.has('right')) {
      // in turn: the rest is after the right hand's set, the switch after the left's
      setup.hands = 'alt';
      setup.restS = restOf(same, 'right');
      setup.switchS = restOf(same, 'left') ?? SWITCH_S;
    }
    out.push({ setup, set: t });
  }
  return out;
}

/** The middle gap between sets done one after another (after a set with that hand, if given), to the nearest 15 s; null if there's none. */
function restOf(same: TrainingSet[], after?: Hand): number | null {
  const gaps: number[] = [];
  for (let i = 1; i < same.length; i++) {
    if (after && same[i - 1].hand !== after) continue;
    const g = (same[i].ts - same[i - 1].ts) / 1000 - setSeconds(same[i - 1]);
    if (g > 0 && g < 15 * 60) gaps.push(g);
  }
  if (!gaps.length) return null;
  gaps.sort((a, b) => a - b);
  return Math.max(15, Math.round(gaps[Math.floor(gaps.length / 2)] / 15) * 15);
}

/** Same block: same exercise, grip and place on the kit, done the same way (and two hands or one). */
const blockKey = (t: TrainingSet) => [t.exerciseId, t.grip, t.equipmentId, t.positionId, t.onS == null ? 'n' : 't', t.hand === 'both' ? 'b' : '1'].join('|');

/**
 * Sets done as a workout to do again: one block for each run of alike sets, in order. Rests are
 * the gaps you took (to the nearest 15 s); held for or reps as you meant them (the target, or
 * what you held when there wasn't one); loads as you did them. Sets done left then right in
 * turn make a one-handed block. Null when there's nothing to make one from.
 */
export function asWorkout(sets: TrainingSet[], name: string, exercises: Exercise[]): Workout | null {
  const ss = [...sets].sort((a, b) => a.ts - b.ts);
  if (!ss.length) return null;
  const runs: TrainingSet[][] = [];
  for (const t of ss) {
    const r = runs[runs.length - 1];
    if (r && blockKey(r[0]) === blockKey(t)) r.push(t);
    else runs.push([t]);
  }
  const gapAfter = (t: TrainingSet) => {
    const k = ss.indexOf(t);
    const nx = ss[k + 1];
    if (!nx) return null;
    return Math.max(0, (nx.ts - t.ts) / 1000 - setSeconds(t));
  };
  const round15 = (s: number | null, dflt: number) => (s == null ? dflt : Math.max(15, Math.min(900, Math.round(s / 15) * 15)));

  const blocks: Block[] = runs.map((run) => {
    const t0 = run[0];
    const ex = exercises.find((e) => e.id === t0.exerciseId);
    // left then right in turn: a one-handed block, a set being the pair
    const alt = run.length >= 2 && run.every((t, i) => t.hand === (i % 2 === 0 ? run[0].hand : run[0].hand === 'left' ? 'right' : 'left')) && t0.hand !== 'both';
    const per = alt ? 2 : 1;
    const targets: SetTarget[] = [];
    for (let i = 0; i < run.length; i += per) {
      const t = run[i];
      const last = run[i + per - 1] ?? t;
      targets.push({
        reps: t.reps,
        onS: t.onS,
        offS: t.onS == null ? 0 : (t.offS ?? 0),
        restAfterS: round15(gapAfter(last), t.onS == null ? 120 : 180),
        loadKg: t.loadKg,
      });
    }
    const first = targets[0].loadKg ?? 0;
    for (const tg of targets) if (tg.loadKg === first) tg.loadKg = null;
    const grip = gripId(t0.grip);
    const b: Block = {
      id: newBlockId(),
      name: t0.grip ?? ex?.name ?? t0.exerciseName,
      exerciseId: t0.exerciseId,
      grip,
      depthMm: t0.depthMm,
      hands: alt || t0.hand !== 'both' ? 1 : 2,
      targets,
      startLoadKg: first,
    };
    if (alt) b.switchS = round15(gapAfter(run[0]), 30);
    return b;
  });
  return { id: newWorkoutId(), name, blocks };
}
