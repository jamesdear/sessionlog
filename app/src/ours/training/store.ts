import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { hangs } from '../../store/hangs';
import { getJSON, kv } from '../../store/kv';
import { sessions } from '../../store/sessions';
import { training, type TrainingSet } from '../../store/training';
import { EXERCISES, type Exercise, findExercise } from './exercises';
import { defaultKit, type Equipment, type Position } from './kit';
import { fromHangboard, type OldHangPrefs } from './migrate';
import { BUILTIN, type Workout } from './workouts';
import type { Place } from '../places';

/** A place's key for what's kept per place: a gym's venue id, 'home' or 'other'. */
export const placeKey = (p: Place) => (p.kind === 'gym' ? p.venueId : p.kind);

/**
 * Training setup kept on the device (TRAINING.md): the kit at each place, your own workouts and
 * exercises, the item last used at each place, and your bodyweight. The sets themselves are
 * records (store/training.ts). Sent to your database as settings ('training', ours/serverSources.ts).
 *
 * A place's kit is what you've set, or until you change it, a default (kit.ts defaultKit).
 */
const storage = createJSONStorage(() => ({
  getItem: (k) => kv.getString(k) ?? null,
  setItem: (k, v) => kv.set(k, v),
  removeItem: (k) => void kv.remove(k),
}));

export type Bodyweight = { kg: number; at: number };

type TrainingPrefs = {
  /** Items at places you've set up (a place not here has its default kit). */
  kit: Equipment[];
  /** Places whose kit you've set (an empty list is a choice too). */
  kitPlaces: string[];
  workouts: Workout[];
  exercises: Exercise[];
  lastItem: Record<string, string>;
  bodyweight: Bodyweight | null;
  setKit: (place: string, items: Equipment[]) => void;
  saveWorkout: (w: Workout) => void;
  deleteWorkout: (id: string) => void;
  saveExercise: (e: Exercise) => void;
  setLastItem: (place: string, id: string) => void;
  setBodyweight: (kg: number) => void;
};

export const useTraining = create<TrainingPrefs>()(
  persist(
    (set) => ({
      kit: [],
      kitPlaces: [],
      workouts: [],
      exercises: [],
      lastItem: {},
      bodyweight: null,
      setKit: (place, items) =>
        set((s) => ({
          kit: [...s.kit.filter((e) => e.placeKey !== place), ...items.map((e) => ({ ...e, placeKey: place }))],
          kitPlaces: s.kitPlaces.includes(place) ? s.kitPlaces : [...s.kitPlaces, place],
        })),
      saveWorkout: (w) => set((s) => ({ workouts: s.workouts.some((x) => x.id === w.id) ? s.workouts.map((x) => (x.id === w.id ? w : x)) : [...s.workouts, w] })),
      deleteWorkout: (id) => set((s) => ({ workouts: s.workouts.filter((x) => x.id !== id) })),
      saveExercise: (e) => set((s) => ({ exercises: s.exercises.some((x) => x.id === e.id) ? s.exercises.map((x) => (x.id === e.id ? e : x)) : [...s.exercises, e] })),
      setLastItem: (place, id) => set((s) => ({ lastItem: { ...s.lastItem, [place]: id } })),
      setBodyweight: (kg) => set({ bodyweight: { kg, at: Date.now() } }),
    }),
    { name: 'training', storage, version: 1 },
  ),
);

type S = Pick<TrainingPrefs, 'kit' | 'kitPlaces' | 'workouts' | 'exercises'>;

/** The kit at a place: what you've set, else its default. */
export const kitAt = (s: Pick<S, 'kit' | 'kitPlaces'>, place: string): Equipment[] =>
  s.kitPlaces.includes(place) ? s.kit.filter((e) => e.placeKey === place) : defaultKit(place);

export const allExercises = (s: Pick<S, 'exercises'>) => [...EXERCISES, ...s.exercises];
export const exerciseOf = (s: Pick<S, 'exercises'>, id: string) => findExercise(allExercises(s), id) ?? EXERCISES[0];
export const allWorkouts = (s: Pick<S, 'workouts'>) => [...BUILTIN, ...s.workouts];
export const findWorkout = (s: Pick<S, 'workouts'>, id: string) => allWorkouts(s).find((w) => w.id === id) ?? null;

/** Doing it with no kit (push-ups, planks): an item that's always there. */
export const noneItem = (place: string): Equipment => ({ id: `none@${place}`, typeId: 'none', placeKey: place, name: 'No equipment' });

/** The items here an exercise can be done on (and "no kit", when it needs none). */
export function itemsFor(kit: Equipment[], ex: Exercise, place: string): Equipment[] {
  const fit = kit.filter((e) => ex.equipmentTypes.includes(e.typeId));
  return ex.equipmentTypes.includes('none') ? [...fit, noneItem(place)] : fit;
}

/** Whether every exercise in a workout can be done with the kit here. */
export const fitsKit = (w: Workout, kit: Equipment[], list: Exercise[], place: string) =>
  w.blocks.every((b) => itemsFor(kit, findExercise(list, b.exerciseId) ?? EXERCISES[0], place).length > 0);

/** The item a block starts on: the one it was last done on here, else the last used here, else the first. */
export function pickItem(items: Equipment[], sets: TrainingSet[], workoutId: string | null, blockId: string | null, exerciseId: string, lastItemId?: string): Equipment | null {
  const ids = new Set(items.map((e) => e.id));
  for (let i = sets.length - 1; i >= 0; i--) {
    const s = sets[i];
    if (!ids.has(s.equipmentId)) continue;
    if (blockId ? s.workoutId === workoutId && s.blockId === blockId : s.exerciseId === exerciseId) return items.find((e) => e.id === s.equipmentId)!;
  }
  return items.find((e) => e.id === lastItemId) ?? items[0] ?? null;
}

/** Positions named by hand on an item: add one. */
export function withPosition(e: Equipment, p: Position): Equipment {
  return { ...e, positions: [...(e.positions ?? []), p] };
}

/** The last set of a block on an item: where the next one's position and load come from. */
export function lastSetOf(sets: TrainingSet[], workoutId: string | null, blockId: string | null, equipmentId: string, exerciseId?: string): TrainingSet | null {
  for (let i = sets.length - 1; i >= 0; i--) {
    const s = sets[i];
    if (s.equipmentId !== equipmentId) continue;
    if (blockId ? s.workoutId === workoutId && s.blockId === blockId : s.exerciseId === exerciseId) return s;
  }
  return null;
}

/** Bodyweight older than this is asked for again. */
export const BODYWEIGHT_STALE_MS = 21 * 24 * 3600_000;
export const bodyweightNow = (b: Bodyweight | null) => (b ? b.kg : null);

// ── from the hangboard, once (TRAINING.md §6) ──

const MIGRATED = 'training:migrated';

/**
 * The hangboard's setup, your workouts and your sets, as training. Once per device; the old
 * keys are left as they were (copy, don't move). Running it again changes nothing.
 */
export function migrateFromHangboard() {
  if (kv.getString(MIGRATED)) return;
  const old = getJSON<{ state?: OldHangPrefs }>('hangboard')?.state ?? {};
  const out = fromHangboard(old, hangs.all(), sessions.all());
  const cur = useTraining.getState();
  const places = [...new Set(out.kit.map((e) => e.placeKey))];
  useTraining.setState({
    kit: [...cur.kit.filter((e) => !places.includes(e.placeKey)), ...out.kit],
    kitPlaces: [...new Set([...cur.kitPlaces, ...places])],
    workouts: [...cur.workouts, ...out.workouts.filter((w) => !cur.workouts.some((x) => x.id === w.id))],
    lastItem: { ...out.lastItem, ...cur.lastItem },
  });
  if (out.sets.length) {
    training.merge(out.sets, null);
    // the sheet's Training tab gets them all; the server already has them (schema 3), so it ignores them
    training.queueAll('sheets');
    training.queueAll('server');
  }
  kv.set(MIGRATED, String(Date.now()));
}
