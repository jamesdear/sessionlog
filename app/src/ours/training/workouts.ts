import type { GripId } from '../hangboard/boards';
import { EXERCISES, type Exercise, exerciseOrHang } from './exercises';

/**
 * Workouts (TRAINING.md §3): an ordered list of blocks, each an exercise done to a protocol.
 * Pure (no React), so scripts test it.
 *
 * A protocol is a list of set targets, not a fixed set of types: straight sets, repeaters,
 * a pyramid or a drop set are just lists whose targets are alike or differ. A target is timed
 * (`onS`: each rep is held that long, `offS` apart) or counted (`onS` null: the set waits for
 * "Set done"). One-handed, each set is done left then right.
 */

export type SetTarget = {
  reps: number;
  /** Seconds each rep is held (a hang, a timed lift); null = counted, ended by you. */
  onS: number | null;
  /** Seconds between reps within the set (repeaters' "3" in 7:3). */
  offS: number;
  /** Rest after the set (before the next one, or the next block). */
  restAfterS: number;
  /** A load for this set only (a pyramid's or drop set's); null = the block's. */
  loadKg?: number | null;
};

export type Block = {
  id: string;
  name: string;
  exerciseId: string;
  grip?: GripId | null;
  /** The depth meant (a suggestion when choosing the position); null = any. */
  depthMm?: number | null;
  /** Two hands (the default) or one, left then right each set. */
  hands?: 1 | 2;
  /** One-handed: seconds between the left hand's set and the right's. */
  switchS?: number;
  targets: SetTarget[];
  /** Starting load the first time (kg); after that, the last one used. */
  startLoadKg: number;
  note?: string;
};

export type Workout = { id: string; name: string; about?: string; builtin?: boolean; blocks: Block[] };

export type Hand = 'both' | 'left' | 'right';
export const oneHanded = (b: Pick<Block, 'hands'>) => b.hands === 1;
export const handLabel = (h: Hand) => (h === 'left' ? 'Left hand' : h === 'right' ? 'Right hand' : 'Two hands');
export const SWITCH_S = 30;
export const READY_S = 10;
export const PICKUP_START_KG = 20;
/** A counted rep's time on the clock, for estimates only. */
export const REP_S = 4;

// ── protocol templates ──

/** N alike sets: N × 10 s, N × 6 × 7:3, N × 5 reps. */
export function straight(sets: number, reps: number, onS: number | null, offS: number, restS: number): SetTarget[] {
  return Array.from({ length: sets }, () => ({ reps, onS, offS, restAfterS: restS }));
}
/** Counted sets climbing and falling: 1-2-3-2-1. */
export const pyramid = (reps: number[], restS: number): SetTarget[] => reps.map((r) => ({ reps: r, onS: null, offS: 0, restAfterS: restS }));

export const counted = (t: SetTarget) => t.onS == null;
export const allAlike = (ts: SetTarget[]) => ts.every((t) => t.reps === ts[0].reps && t.onS === ts[0].onS && t.offS === ts[0].offS);

/**
 * In words: "5 sets of 10 s", "6 sets of 6 × 7 s, 3 s rest", "4 sets of 5 reps", "sets of
 * 1-2-3-2-1 reps", each with ", each hand".
 */
export function blockShape(b: Pick<Block, 'targets' | 'hands'>) {
  const each = oneHanded(b) ? ', each hand' : '';
  const ts = b.targets;
  if (!ts.length) return 'No sets';
  const t = ts[0];
  const sets = ts.length === 1 ? '' : `${ts.length} sets of `;
  if (allAlike(ts)) {
    if (counted(t)) return `${sets}${t.reps} rep${t.reps === 1 ? '' : 's'}${each}`;
    if (t.reps === 1) return `${sets}${t.onS} s${each}`;
    return `${sets}${t.reps} × ${t.onS} s, ${t.offS} s rest${each}`;
  }
  if (ts.every(counted)) return `Sets of ${ts.map((x) => x.reps).join('-')} reps${each}`;
  return `${ts.length} sets${each}`;
}

// ── built-in workouts ──
// The hangboard ones keep their ids and their steps' ids as block ids, so "last time" finds
// sets hung before the refactor.

const hang = (b: Omit<Block, 'exerciseId'>): Block => ({ exerciseId: 'hang', ...b });
const pickup = (b: Omit<Block, 'exerciseId'>): Block => ({ exerciseId: 'pickup', hands: 1, switchS: SWITCH_S, ...b });

export const BUILTIN: Workout[] = [
  {
    id: 'warmup',
    name: 'Warm-up ramp',
    about: 'Easy hangs on big holds, building to the grip you train. Do it before max hangs or repeaters.',
    blocks: [
      hang({ id: 'jugs', name: 'Jugs', grip: 'jug', depthMm: null, targets: straight(1, 3, 10, 20, 60), startLoadKg: 0, note: 'Relaxed, shoulders engaged.' }),
      hang({ id: 'big-open', name: 'Big edge, open hand', grip: 'open', depthMm: 30, targets: straight(1, 3, 10, 20, 60), startLoadKg: 0, note: 'About half effort.' }),
      hang({ id: 'half-easy', name: 'Half crimp, building', grip: 'half', depthMm: 20, targets: straight(2, 3, 7, 23, 90), startLoadKg: 0, note: 'Feet on or weight off: 60–80% effort, more each hang.' }),
    ],
  },
  {
    id: 'maxhangs',
    name: 'Max hangs',
    about: 'Finger strength: short, heavy hangs with full rests. Hang with 2–3 s in reserve, never to failure.',
    blocks: [
      hang({ id: 'half', name: 'Half crimp', grip: 'half', depthMm: 20, targets: straight(5, 1, 10, 0, 180), startLoadKg: 0, note: 'A load you could hold for 12–13 s. Add weight when 10 s feels easy.' }),
      hang({ id: 'open', name: 'Open hand', grip: 'open', depthMm: 20, targets: straight(3, 1, 10, 0, 180), startLoadKg: 0, note: 'Same rule: 2–3 s in reserve.' }),
    ],
  },
  {
    id: 'repeaters',
    name: 'Repeaters 7:3',
    about: 'Strength-endurance: 7 s on, 3 s off, six hangs a set. The last set should be hard, but every hang held.',
    blocks: [hang({ id: 'half', name: 'Half crimp', grip: 'half', depthMm: 20, targets: straight(6, 6, 7, 3, 180), startLoadKg: 0, note: 'Take weight off if a hang fails early.' })],
  },
  {
    id: 'onearm',
    name: 'One-arm hangs',
    about: 'Max hangs one hand at a time: left, then right, each set. Take weight off with a pulley until 10 s is hard but held.',
    blocks: [
      hang({ id: 'half', name: 'Half crimp, one arm', grip: 'half', depthMm: 20, hands: 1, switchS: SWITCH_S, targets: straight(4, 1, 10, 0, 180), startLoadKg: 0, note: 'Shoulder engaged, no twisting. Set the load (− for weight off) to leave 2–3 s in reserve.' }),
    ],
  },
  {
    id: 'pickups-max',
    name: 'Max pickups',
    about: 'Finger strength on a block: lift and hold 10 s, one hand at a time, a load you could hold for 12–13 s.',
    blocks: [
      pickup({ id: 'half', name: 'Half crimp', grip: 'half', depthMm: 20, targets: straight(4, 1, 10, 0, 120), startLoadKg: PICKUP_START_KG, note: 'Arm straight, lift by standing up, no twisting. The load is all of it, block and pin included.' }),
      pickup({ id: 'open', name: 'Open hand', grip: 'open', depthMm: 20, targets: straight(3, 1, 10, 0, 120), startLoadKg: PICKUP_START_KG, note: 'Same rule: a load you could hold for 12–13 s.' }),
    ],
  },
  {
    id: 'pickups-reps',
    name: 'Pickup reps',
    about: 'Lift and put down, counted rather than timed: 5 lifts a set, each hand. Pick the load you could do 7 or 8 times.',
    blocks: [pickup({ id: 'half', name: 'Half crimp', grip: 'half', depthMm: 20, targets: straight(4, 5, null, 0, 120), startLoadKg: PICKUP_START_KG, note: 'Lift to standing, a second at the top, down under control.' })],
  },
  {
    id: 'pull-strength',
    name: 'Pulling strength',
    about: 'Weighted pull-ups, then a pyramid, then leg raises: the pulling half of a gym session.',
    blocks: [
      { id: 'weighted', name: 'Weighted pull-ups', exerciseId: 'pullup', targets: straight(4, 4, null, 0, 180), startLoadKg: 0, note: 'A load you could do 6 times. Full lock-off at the top.' },
      { id: 'pyramid', name: 'Pull-up pyramid', exerciseId: 'pullup', targets: pyramid([1, 2, 3, 4, 3, 2, 1], 45), startLoadKg: 0, note: 'Bodyweight, smooth and controlled.' },
      { id: 'legs', name: 'Leg raises', exerciseId: 'leg-raise', targets: straight(3, 8, null, 0, 60), startLoadKg: 0, note: 'Toes to bar if you can, no swing.' },
    ],
  },
].map((w) => ({ ...w, builtin: true }));

// ── the timeline ──

/**
 *   start      waiting for you to start the block (choose the item, position and load)
 *   ready      the count-in before a block's first set
 *   work       a rep held (timed), or a whole counted set (no clock: you say when it's done)
 *   rest       between reps of a timed set
 *   switch     one-handed: between the left hand's set and the right's
 *   setRest    between sets of a block
 *   blockRest  after a block's last set, before the next block
 */
export type PhaseKind = 'start' | 'ready' | 'work' | 'rest' | 'switch' | 'setRest' | 'blockRest';
export type Phase = { kind: PhaseKind; block: number; set: number; rep: number; dur: number; hand: Hand };

export function phases(w: Workout): Phase[] {
  const out: Phase[] = [];
  w.blocks.forEach((b, block) => {
    const sides: Hand[] = oneHanded(b) ? ['left', 'right'] : ['both'];
    const first = sides[0];
    const last = sides[sides.length - 1];
    out.push({ kind: 'start', block, set: 0, rep: 0, dur: 0, hand: first });
    out.push({ kind: 'ready', block, set: 0, rep: 0, dur: READY_S, hand: first });
    b.targets.forEach((t, set) => {
      sides.forEach((hand, k) => {
        if (counted(t)) out.push({ kind: 'work', block, set, rep: t.reps - 1, dur: 0, hand });
        else
          for (let rep = 0; rep < t.reps; rep++) {
            out.push({ kind: 'work', block, set, rep, dur: t.onS!, hand });
            if (rep < t.reps - 1 && t.offS > 0) out.push({ kind: 'rest', block, set, rep, dur: t.offS, hand });
          }
        if (k < sides.length - 1) out.push({ kind: 'switch', block, set, rep: t.reps - 1, dur: b.switchS ?? SWITCH_S, hand: sides[k + 1] });
      });
      if (set < b.targets.length - 1) out.push({ kind: 'setRest', block, set, rep: t.reps - 1, dur: t.restAfterS, hand: last });
    });
    const lastT = b.targets[b.targets.length - 1];
    if (block < w.blocks.length - 1 && lastT) out.push({ kind: 'blockRest', block, set: b.targets.length - 1, rep: lastT.reps - 1, dur: lastT.restAfterS, hand: last });
  });
  return out;
}

/** The phase after the set (and hand) that phase `i` is in: where stopping early jumps to. */
export function afterSet(ps: Phase[], i: number): number {
  const { block, set, hand } = ps[i];
  let j = i;
  while (j < ps.length && ps[j].block === block && ps[j].set === set && ps[j].hand === hand && (ps[j].kind === 'work' || ps[j].kind === 'rest')) j++;
  return j;
}

/** Seconds on the clock (counted sets at REP_S a rep), count-ins and rests included. */
export function totalSeconds(w: Workout) {
  return phases(w).reduce((n, p) => {
    if (p.kind !== 'work' || p.dur) return n + p.dur;
    const t = w.blocks[p.block].targets[p.set];
    return n + t.reps * REP_S;
  }, 0);
}

/** Seconds working (held, or counted reps at REP_S). */
export function workSeconds(w: Workout) {
  return w.blocks.reduce((n, b) => n + b.targets.reduce((m, t) => m + t.reps * (t.onS ?? REP_S), 0) * (oneHanded(b) ? 2 : 1), 0);
}

export const minutes = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

export const newBlockId = () => 'bl' + Math.random().toString(36).slice(2, 8);
export const newWorkoutId = () => 'w' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export const blankBlock = (exerciseId = 'hang'): Block => {
  const ex = exerciseOrHang(EXERCISES, exerciseId);
  const timed = ex.measure !== 'reps';
  return {
    id: newBlockId(),
    name: ex.grip ? 'Half crimp' : ex.name,
    exerciseId: ex.id,
    grip: ex.grip ? 'half' : null,
    depthMm: ex.grip ? 20 : null,
    hands: 2,
    targets: timed ? straight(3, 1, 10, 0, 180) : straight(3, 5, null, 0, 120),
    startLoadKg: ex.id === 'pickup' ? PICKUP_START_KG : 0,
  };
};

/** The exercises a workout uses, for listing workouts that fit a place's kit first. */
export const exercisesOf = (w: Workout, list: Exercise[]) => [...new Set(w.blocks.map((b) => b.exerciseId))].map((id) => exerciseOrHang(list, id));

// ── alerts while the app is in the background ──

export type Alert = { at: number; title: string; body: string };

/**
 * What to announce from phase i (which ends at `endsAt`) until the timer next waits for you (a
 * block's start, or a counted set) or the workout ends. `where(block)` says what a block is
 * done on (position and load); `ex(block)` its exercise.
 */
export function alertsAhead(w: Workout, ps: Phase[], i: number, endsAt: number, where: (block: number) => string, ex: (block: number) => Exercise): Alert[] {
  const out: Alert[] = [];
  const word = (block: number) => (ex(block).word?.one ?? 'go').replace(/^./, (c) => c.toUpperCase());
  let t = endsAt;
  if (ps[i + 1]?.kind === 'work' && ps[i + 1].dur && ps[i].dur >= 20) {
    out.push({ at: endsAt - 10_000, title: `${word(ps[i + 1].block)} in 10 s`, body: `${w.blocks[ps[i + 1].block].name} · ${where(ps[i + 1].block)}` });
  }
  for (let j = i + 1; j <= ps.length; j++) {
    const p = ps[j];
    const was = ps[j - 1];
    if (!p) {
      out.push({ at: t, title: 'Workout done', body: `${w.name}: open the app to see how it went.` });
      break;
    }
    const b = w.blocks[p.block];
    const tg = b.targets[p.set];
    if (p.kind === 'start') {
      out.push({ at: t, title: 'Exercise done', body: `Open the app to set up ${b.name}.` });
      break;
    }
    if (p.kind === 'work' && !p.dur) {
      out.push({ at: t, title: `GO · ${tg.reps} rep${tg.reps === 1 ? '' : 's'}${p.hand !== 'both' ? ` · ${p.hand.toUpperCase()} hand` : ''}`, body: `${b.name}, set ${p.set + 1} of ${b.targets.length} · ${where(p.block)}` });
      break; // a counted set waits for you
    }
    if (p.kind === 'work') {
      const n = tg.reps > 1 ? ` · ${p.rep + 1} of ${tg.reps}` : '';
      out.push({ at: t, title: `${word(p.block).toUpperCase()} ${tg.onS} s${p.hand !== 'both' ? ` · ${p.hand.toUpperCase()} hand` : ''}`, body: `${b.name}, set ${p.set + 1} of ${b.targets.length}${n} · ${where(p.block)}` });
    } else if (was?.kind === 'work') {
      const stop = ex(was.block).word?.stop ?? 'Stop';
      const title =
        p.kind === 'rest'
          ? `${stop} · rest ${p.dur} s`
          : p.kind === 'switch'
            ? `Switch to your ${p.hand} hand · ${p.dur} s`
            : p.kind === 'setRest'
              ? `Set done · rest ${minutes(p.dur)}`
              : `${b.name} done · rest ${minutes(p.dur)}`;
      const body = p.kind === 'blockRest' ? `Next: ${w.blocks[p.block + 1]?.name ?? 'the next exercise'}` : `${b.name}, set ${p.set + 1} of ${b.targets.length}`;
      out.push({ at: t, title, body });
    }
    if (ps[j + 1]?.kind === 'work' && ps[j + 1].dur && p.dur >= 20) {
      const nx = w.blocks[ps[j + 1].block];
      out.push({ at: t + (p.dur - 10) * 1000, title: `${word(ps[j + 1].block)} in 10 s`, body: `${nx.name} · ${where(ps[j + 1].block)}` });
    }
    t += p.dur * 1000;
  }
  return out;
}
