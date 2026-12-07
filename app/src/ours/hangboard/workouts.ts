import type { GripId } from './boards';

/**
 * Hangboard workouts and the timeline a workout runs as. Pure (no React), so scripts test it.
 *
 * A workout is a list of steps. A step is one exercise: a grip on a hold, hung `reps` times
 * for `hangS` seconds with `restS` between hangs (a set), `sets` times with `setRestS`
 * between sets. A max hang is a set of one hang; 7:3 repeaters are sets of six.
 * One-handed, a set is hung with the left hand then the right, `switchS` apart.
 *
 * The built-in ones follow the usual shape of a session: warm up on big holds building to
 * the main grip, then max hangs (strength, done fresh), then repeaters (strength-endurance).
 */

export type Step = {
  id: string;
  name: string;
  grip: GripId;
  /** The depth the step is meant for (a suggestion when choosing the hold); null = any. */
  edgeMm: number | null;
  hangS: number;
  restS: number;
  reps: number;
  sets: number;
  setRestS: number;
  /** Starting load the first time (kg added, − for taken off); after that, the last one used. */
  loadKg: number;
  /** Two hands (the default) or one: one-handed, each set is left then right. */
  hands?: 1 | 2;
  /** One-handed: seconds between the left hand's hangs and the right's. */
  switchS?: number;
  note?: string;
};

export type Hand = 'both' | 'left' | 'right';
export const oneHanded = (s: Pick<Step, 'hands'>) => s.hands === 1;
export const SWITCH_S = 30;
export const handLabel = (h: Hand) => (h === 'left' ? 'Left hand' : h === 'right' ? 'Right hand' : 'Two hands');

export type Workout = { id: string; name: string; about?: string; builtin?: boolean; steps: Step[] };

export const BUILTIN: Workout[] = [
  {
    id: 'warmup',
    name: 'Warm-up ramp',
    about: 'Easy hangs on big holds, building to the grip you train. Do it before max hangs or repeaters.',
    builtin: true,
    steps: [
      { id: 'jugs', name: 'Jugs', grip: 'jug', edgeMm: null, hangS: 10, restS: 20, reps: 3, sets: 1, setRestS: 60, loadKg: 0, note: 'Relaxed, shoulders engaged.' },
      { id: 'big-open', name: 'Big edge, open hand', grip: 'open', edgeMm: 30, hangS: 10, restS: 20, reps: 3, sets: 1, setRestS: 60, loadKg: 0, note: 'About half effort.' },
      { id: 'half-easy', name: 'Half crimp, building', grip: 'half', edgeMm: 20, hangS: 7, restS: 23, reps: 3, sets: 2, setRestS: 90, loadKg: 0, note: 'Feet on or weight off: 60–80% effort, more each hang.' },
    ],
  },
  {
    id: 'maxhangs',
    name: 'Max hangs',
    about: 'Finger strength: short, heavy hangs with full rests. Hang with 2–3 s in reserve, never to failure.',
    builtin: true,
    steps: [
      { id: 'half', name: 'Half crimp', grip: 'half', edgeMm: 20, hangS: 10, restS: 0, reps: 1, sets: 5, setRestS: 180, loadKg: 0, note: 'A load you could hold for 12–13 s. Add weight when 10 s feels easy.' },
      { id: 'open', name: 'Open hand', grip: 'open', edgeMm: 20, hangS: 10, restS: 0, reps: 1, sets: 3, setRestS: 180, loadKg: 0, note: 'Same rule: 2–3 s in reserve.' },
    ],
  },
  {
    id: 'repeaters',
    name: 'Repeaters 7:3',
    about: 'Strength-endurance: 7 s on, 3 s off, six hangs a set. The last set should be hard, but every hang held.',
    builtin: true,
    steps: [{ id: 'half', name: 'Half crimp', grip: 'half', edgeMm: 20, hangS: 7, restS: 3, reps: 6, sets: 6, setRestS: 180, loadKg: 0, note: 'Take weight off if a hang fails early.' }],
  },
  {
    id: 'onearm',
    name: 'One-arm hangs',
    about: 'Max hangs one hand at a time: left, then right, each set. Take weight off with a pulley until 10 s is hard but held.',
    builtin: true,
    steps: [
      { id: 'half', name: 'Half crimp, one arm', grip: 'half', edgeMm: 20, hangS: 10, restS: 0, reps: 1, sets: 4, setRestS: 180, loadKg: 0, hands: 1, switchS: SWITCH_S, note: 'Shoulder engaged, no twisting. Set the load (− for weight off) to leave 2–3 s in reserve.' },
    ],
  },
];

// ── the timeline ──────────────────────────────────────────────────────────────

/**
 *   start     waiting for you to start the step (choose the hold and load): no clock
 *   ready     the count-in before a step's first hang
 *   hang      on the board
 *   rest      between hangs of a set
 *   switch    one-handed: between the left hand's hangs and the right's
 *   setRest   between sets of a step
 *   stepRest  after a step's last set, before the next step
 */
export type PhaseKind = 'start' | 'ready' | 'hang' | 'rest' | 'switch' | 'setRest' | 'stepRest';
/** `hand`: which hand(s) the hang (or the rest within a set) is for. */
export type Phase = { kind: PhaseKind; step: number; set: number; rep: number; dur: number; hand: Hand };

export const READY_S = 10;

export function phases(w: Workout): Phase[] {
  const out: Phase[] = [];
  w.steps.forEach((st, step) => {
    const sides: Hand[] = oneHanded(st) ? ['left', 'right'] : ['both'];
    const first = sides[0];
    const last = sides[sides.length - 1];
    out.push({ kind: 'start', step, set: 0, rep: 0, dur: 0, hand: first });
    out.push({ kind: 'ready', step, set: 0, rep: 0, dur: READY_S, hand: first });
    for (let set = 0; set < st.sets; set++) {
      sides.forEach((hand, k) => {
        for (let rep = 0; rep < st.reps; rep++) {
          out.push({ kind: 'hang', step, set, rep, dur: st.hangS, hand });
          if (rep < st.reps - 1 && st.restS > 0) out.push({ kind: 'rest', step, set, rep, dur: st.restS, hand });
        }
        if (k < sides.length - 1) out.push({ kind: 'switch', step, set, rep: st.reps - 1, dur: st.switchS ?? SWITCH_S, hand: sides[k + 1] });
      });
      if (set < st.sets - 1) out.push({ kind: 'setRest', step, set, rep: st.reps - 1, dur: st.setRestS, hand: last });
    }
    if (step < w.steps.length - 1) out.push({ kind: 'stepRest', step, set: st.sets - 1, rep: st.reps - 1, dur: st.setRestS, hand: last });
  });
  return out;
}

/**
 * The phase after the set that phase `i` is in: where letting go of a hang jumps to. One-
 * handed, that's the set's other hand (the left hand letting go still leaves the right's).
 */
export function afterSet(ps: Phase[], i: number): number {
  const { step, set, hand } = ps[i];
  let j = i;
  while (j < ps.length && ps[j].step === step && ps[j].set === set && ps[j].hand === hand && (ps[j].kind === 'hang' || ps[j].kind === 'rest')) j++;
  return j;
}

/** Seconds the workout takes on the clock (count-ins and rests included). */
export const totalSeconds = (w: Workout) => phases(w).reduce((n, p) => n + p.dur, 0);

/** Seconds actually hanging. */
export const hangSeconds = (w: Workout) => w.steps.reduce((n, s) => n + s.hangS * s.reps * s.sets * (oneHanded(s) ? 2 : 1), 0);

/** "5 × 10 s", "6 × 6 × 7:3", "4 × 10 s, each hand". */
export function stepShape(s: Pick<Step, 'reps' | 'sets' | 'hangS' | 'restS' | 'hands'>) {
  const each = oneHanded(s) ? ', each hand' : '';
  if (s.reps === 1) return `${s.sets} × ${s.hangS} s${each}`;
  return `${s.sets} × ${s.reps} × ${s.hangS}:${s.restS}${each}`;
}

export const formatLoad = (kg: number) => (kg === 0 ? 'Bodyweight' : kg > 0 ? `+${kg} kg` : `−${-kg} kg`);
export const minutes = (s: number) => (s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`);

export const newStepId = () => 'st' + Math.random().toString(36).slice(2, 8);
export const newWorkoutId = () => 'w' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export const blankStep = (): Step => ({ id: newStepId(), name: 'Half crimp', grip: 'half', edgeMm: 20, hangS: 10, restS: 0, reps: 1, sets: 3, setRestS: 180, loadKg: 0 });

/** A heads-up while the app is in the background: a notification at `at`. */
export type Alert = { at: number; title: string; body: string };

/**
 * What to announce from phase i (which ends at `endsAt`) until the timer next stops for you
 * (an exercise's start screen) or the workout ends: each hang starting, each set ending, and
 * "hang in 10 s" ahead of a hang that follows a long rest. `where(step)` says what a step
 * is hung on (hold and load), for the hang alerts.
 */
export function alertsAhead(w: Workout, ps: Phase[], i: number, endsAt: number, where: (step: number) => string): Alert[] {
  const out: Alert[] = [];
  let t = endsAt;
  // the phase you're in, if it's a long wait for a hang
  if (ps[i + 1]?.kind === 'hang' && ps[i].dur >= 20) {
    out.push({ at: endsAt - 10_000, title: 'Hang in 10 s', body: `${w.steps[ps[i + 1].step].name} · ${where(ps[i + 1].step)}` });
  }
  for (let j = i + 1; j <= ps.length; j++) {
    const p = ps[j];
    const was = ps[j - 1];
    if (!p) {
      out.push({ at: t, title: 'Workout done', body: `${w.name}: open the app to see how it went.` });
      break;
    }
    const st = w.steps[p.step];
    if (p.kind === 'start') {
      out.push({ at: t, title: 'Exercise done', body: `Open the app to set up ${st.name}.` });
      break;
    }
    if (p.kind === 'hang') {
      const n = st.reps > 1 ? ` · hang ${p.rep + 1} of ${st.reps}` : '';
      out.push({ at: t, title: `HANG ${st.hangS} s${p.hand !== 'both' ? ` · ${p.hand.toUpperCase()} hand` : ''}`, body: `${st.name}, set ${p.set + 1} of ${st.sets}${n} · ${where(p.step)}` });
    } else if (was?.kind === 'hang') {
      const title =
        p.kind === 'rest'
          ? `Let go · rest ${p.dur} s`
          : p.kind === 'switch'
            ? `Switch to your ${p.hand} hand · ${p.dur} s`
            : p.kind === 'setRest' ? `Set done · rest ${minutes(p.dur)}` : `${st.name} done · rest ${minutes(p.dur)}`;
      const body = p.kind === 'stepRest' ? `Next: ${w.steps[p.step + 1]?.name ?? 'the next exercise'}` : `${st.name}, set ${p.set + 1} of ${st.sets}`;
      out.push({ at: t, title, body });
    }
    // a hang after a long wait gets a 10 s warning
    if (ps[j + 1]?.kind === 'hang' && p.dur >= 20) {
      const nx = w.steps[ps[j + 1].step];
      out.push({ at: t + (p.dur - 10) * 1000, title: 'Hang in 10 s', body: `${nx.name} · ${where(ps[j + 1].step)}` });
    }
    t += p.dur * 1000;
  }
  return out;
}
