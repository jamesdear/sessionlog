import type { EquipmentTypeId } from './kit';

/**
 * Exercises (TRAINING.md §3): movements done on kit. Built in, plus your own (copied, never
 * edited in place). Pure.
 *
 *   measure   time (held for, e.g. a hang), reps (counted, e.g. pull-ups), or either: the
 *             protocol says, set by set (a timed pickup, or five pickups counted)
 *   load      how the load counts:
 *               body±     bodyweight plus added, or minus with a pulley (hangs, pull-ups)
 *               external  the whole weight lifted (pickups, curls)
 *               body      bodyweight only (leg raises)
 *   grip      a grip is chosen each time (a variable, not a separate exercise)
 */
export type LoadMode = 'body±' | 'external' | 'body';
export type Measure = 'time' | 'reps' | 'either';

export type Exercise = {
  id: string;
  name: string;
  equipmentTypes: EquipmentTypeId[];
  measure: Measure;
  load: LoadMode;
  grip?: boolean;
  /** Can be done one hand at a time. */
  oneHand?: boolean;
  builtin?: boolean;
  /** What one go is called, and stopping early. */
  word?: { one: string; stop: string };
};

export const EXERCISES: Exercise[] = [
  { id: 'hang', name: 'Hang', equipmentTypes: ['hangboard', 'hanging-holds', 'campus', 'pullup-bar', 'rings'], measure: 'time', load: 'body±', grip: true, oneHand: true, word: { one: 'hang', stop: 'Let go' } },
  { id: 'pickup', name: 'Pickup', equipmentTypes: ['pickup-block', 'lifting-edge'], measure: 'either', load: 'external', grip: true, oneHand: true, word: { one: 'lift', stop: 'Put it down' } },
  { id: 'pullup', name: 'Pull-up', equipmentTypes: ['pullup-bar', 'rings', 'hangboard', 'hanging-holds'], measure: 'reps', load: 'body±', grip: true },
  { id: 'chinup', name: 'Chin-up', equipmentTypes: ['pullup-bar', 'rings'], measure: 'reps', load: 'body±' },
  { id: 'lockoff', name: 'Lock-off', equipmentTypes: ['pullup-bar', 'rings', 'hangboard'], measure: 'time', load: 'body±', oneHand: true, word: { one: 'hold', stop: 'Let go' } },
  { id: 'leg-raise', name: 'Hanging leg raise', equipmentTypes: ['pullup-bar', 'rings'], measure: 'reps', load: 'body' },
  { id: 'dip', name: 'Dip', equipmentTypes: ['rings', 'bench'], measure: 'reps', load: 'body±' },
  { id: 'pushup', name: 'Push-up', equipmentTypes: ['none', 'rings'], measure: 'reps', load: 'body±' },
  { id: 'plank', name: 'Plank', equipmentTypes: ['none'], measure: 'time', load: 'body', word: { one: 'hold', stop: 'Stop' } },
  { id: 'row', name: 'Row', equipmentTypes: ['dumbbell', 'cable', 'barbell', 'rings'], measure: 'reps', load: 'external', oneHand: true },
  { id: 'curl', name: 'Curl', equipmentTypes: ['dumbbell', 'cable', 'barbell'], measure: 'reps', load: 'external', oneHand: true },
  { id: 'wrist-curl', name: 'Wrist curl', equipmentTypes: ['dumbbell', 'barbell'], measure: 'reps', load: 'external', oneHand: true },
  { id: 'reverse-wrist-curl', name: 'Reverse wrist curl', equipmentTypes: ['dumbbell', 'barbell'], measure: 'reps', load: 'external', oneHand: true },
  { id: 'press', name: 'Shoulder press', equipmentTypes: ['dumbbell', 'kettlebell', 'barbell'], measure: 'reps', load: 'external', oneHand: true },
  { id: 'deadlift', name: 'Deadlift', equipmentTypes: ['barbell', 'kettlebell', 'dumbbell'], measure: 'reps', load: 'external' },
  { id: 'squat', name: 'Squat', equipmentTypes: ['barbell', 'dumbbell', 'kettlebell', 'none'], measure: 'reps', load: 'external' },
  { id: 'campus-ladder', name: 'Campus ladder', equipmentTypes: ['campus'], measure: 'reps', load: 'body', grip: true },
].map((e) => ({ ...e, builtin: true }) as Exercise);

export const findExercise = (list: Exercise[], id: string) => list.find((e) => e.id === id) ?? null;
export const exerciseOrHang = (list: Exercise[], id: string) => findExercise(list, id) ?? EXERCISES[0];

/** One go ("hang", "lift", "rep"), and the word for stopping early ("Let go", "Put it down"). */
export const oneWord = (e: Exercise, counted: boolean) => (counted ? 'rep' : (e.word?.one ?? 'rep'));
export const stopWord = (e: Exercise) => e.word?.stop ?? 'Stop';

/** "+10 kg", "Bodyweight", "−5 kg" (body±); "24 kg" (external); "" (body). */
export function loadText(kg: number, mode: LoadMode) {
  if (mode === 'body') return '';
  if (mode === 'external') return `${kg} kg`;
  return kg === 0 ? 'Bodyweight' : kg > 0 ? `+${kg} kg` : `−${-kg} kg`;
}
/** A load on a ruler's long tick: +10, −10, 0. */
export const loadMark = (kg: number, mode: LoadMode) => (mode === 'external' || kg === 0 ? String(kg) : kg > 0 ? `+${kg}` : `−${-kg}`);
/** The ruler under a load: a long tick every 5 kg, close ticks so one swipe covers 20 kg or more. */
/** What the load means, said for what it's lifted with. */
export function loadHint(mode: LoadMode, typeId: string | undefined) {
  if (mode !== 'external') return 'Weight you add, or take off with a pulley (shown as −).';
  if (typeId === 'pickup-block' || typeId === 'lifting-edge') return 'The total weight you lift, the block included.';
  if (typeId === 'dumbbell' || typeId === 'kettlebell') return 'The weight of one, as marked on it.';
  if (typeId === 'barbell') return 'The total weight, the bar included.';
  return 'The weight you lift.';
}
export const loadRuler = (mode: LoadMode) => ({ major: 5, px: 8, mark: (kg: number) => loadMark(kg, mode) });
export const loadRange = (mode: LoadMode) => (mode === 'external' ? { min: 0, max: 300 } : { min: -80, max: 150 });

export const newExerciseId = () => 'ex' + Math.random().toString(36).slice(2, 10);
