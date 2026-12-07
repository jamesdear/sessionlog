import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kv } from '../../store/kv';
import type { HangSet } from '../../store/hangs';
import type { Place } from '../places';
import { board, type BoardId, type Hold } from './boards';
import { BUILTIN, type Workout } from './workouts';
import { GYM_BOARDS } from '../knownGyms';

/**
 * Hangboard setup kept on the phone: your own workouts, which boards each place has, and
 * the hanging holds at each place. (The sets you hang are records: store/hangs.ts.)
 */

const storage = createJSONStorage(() => ({
  getItem: (k) => kv.getString(k) ?? null,
  setItem: (k, v) => kv.set(k, v),
  removeItem: (k) => void kv.remove(k),
}));

/** A place's key for what's kept per place. */
export const placeKey = (p: Place) => (p.kind === 'gym' ? p.venueId : p.kind);

/** What a place has until you say otherwise. */
const DEFAULT_BOARDS: Record<string, BoardId[]> = GYM_BOARDS;

type HangPrefs = {
  workouts: Workout[];
  boards: Record<string, BoardId[]>;
  /** The hanging holds at each place, by place key. */
  hanging: Record<string, Hold[]>;
  /** The board last used at each place. */
  lastBoard: Record<string, BoardId>;
  saveWorkout: (w: Workout) => void;
  deleteWorkout: (id: string) => void;
  toggleBoard: (place: string, b: BoardId) => void;
  addHangingHold: (place: string, name: string, mm: number | null) => Hold;
  removeHangingHold: (place: string, id: string) => void;
  setLastBoard: (place: string, b: BoardId) => void;
};

export const useHangPrefs = create<HangPrefs>()(
  persist(
    (set) => ({
      workouts: [],
      boards: {},
      hanging: {},
      lastBoard: {},
      saveWorkout: (w) => set((s) => ({ workouts: s.workouts.some((x) => x.id === w.id) ? s.workouts.map((x) => (x.id === w.id ? w : x)) : [...s.workouts, w] })),
      deleteWorkout: (id) => set((s) => ({ workouts: s.workouts.filter((x) => x.id !== id) })),
      toggleBoard: (place, b) =>
        set((s) => {
          const cur = s.boards[place] ?? DEFAULT_BOARDS[place] ?? ['edges'];
          const next = cur.includes(b) ? cur.filter((x) => x !== b) : [...cur, b];
          return { boards: { ...s.boards, [place]: next.length ? next : cur } };
        }),
      addHangingHold: (place, name, mm) => {
        const h: Hold = { id: 'hh' + Math.random().toString(36).slice(2, 8), name, mm };
        set((s) => ({ hanging: { ...s.hanging, [place]: [...(s.hanging[place] ?? []), h] } }));
        return h;
      },
      removeHangingHold: (place, id) => set((s) => ({ hanging: { ...s.hanging, [place]: (s.hanging[place] ?? []).filter((h) => h.id !== id) } })),
      setLastBoard: (place, b) => set((s) => ({ lastBoard: { ...s.lastBoard, [place]: b } })),
    }),
    { name: 'hangboard', storage },
  ),
);

export const boardsAt = (s: Pick<HangPrefs, 'boards'>, place: string): BoardId[] => s.boards[place] ?? DEFAULT_BOARDS[place] ?? ['edges'];

/** A board's holds at a place (hanging holds differ by place). */
export const holdsOf = (s: Pick<HangPrefs, 'hanging'>, b: BoardId, place: string): Hold[] => (b === 'hanging' ? (s.hanging[place] ?? []) : board(b).holds);

export const allWorkouts = (s: Pick<HangPrefs, 'workouts'>) => [...BUILTIN, ...s.workouts];
export const findWorkout = (s: Pick<HangPrefs, 'workouts'>, id: string) => allWorkouts(s).find((w) => w.id === id) ?? null;

/** The last set of a step on a board: where the next one's hold and load come from. */
export function lastSetOf(sets: HangSet[], workoutId: string, stepId: string, boardId: string): HangSet | null {
  for (let i = sets.length - 1; i >= 0; i--) {
    const h = sets[i];
    if (h.workoutId === workoutId && h.stepId === stepId && h.boardId === boardId) return h;
  }
  return null;
}
