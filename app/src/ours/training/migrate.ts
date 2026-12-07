import type { HangSet } from '../../store/hangs';
import type { TrainingSet } from '../../store/training';
import { board, type Hold } from '../hangboard/boards';
import { boardItem, boardItemId, defaultKit, type Equipment } from './kit';
import { type Block, SWITCH_S, straight, type Workout } from './workouts';

/**
 * From the hangboard to training (TRAINING.md §6): its setup, your workouts and the sets you
 * hung. Pure: the stores call it (training/store.ts) and scripts test it. Deterministic, so
 * running it again gives the same result (ids are kept or derived, never made up).
 *
 *   boards per place     → items at the place (a known board, its holds as positions)
 *   hanging holds        → a "Hanging holds" item per place, its holds as named positions
 *   your workouts        → workouts whose blocks are hangs, steps' ids kept as block ids
 *   hangboard sets       → training sets, same ids, same updatedAt; the item is the board at
 *                          the place of the set's session
 */

/** The old hangboard workout, as stored (hangboard/workouts.ts before the refactor). */
type OldStep = {
  id: string;
  name: string;
  grip: string;
  edgeMm: number | null;
  hangS: number;
  restS: number;
  reps: number;
  sets: number;
  setRestS: number;
  loadKg: number;
  hands?: 1 | 2;
  switchS?: number;
  note?: string;
};
type OldWorkout = { id: string; name: string; about?: string; steps: OldStep[] };
export type OldHangPrefs = {
  workouts?: OldWorkout[];
  boards?: Record<string, string[]>;
  hanging?: Record<string, Hold[]>;
  lastBoard?: Record<string, string>;
};
type SessionPlace = { id: string; venueId: string | null; venueName: string | null };

/** A session's place key, as hangboard/store.ts placeKey has it. */
export const placeKeyOf = (s: Pick<SessionPlace, 'venueId' | 'venueName'> | undefined) => (s?.venueId ? s.venueId : s?.venueName === 'Home' ? 'home' : 'other');

const itemFor = (boardId: string, place: string, hanging: Record<string, Hold[]>): Equipment =>
  boardId === 'hanging'
    ? { id: boardItemId('hanging', place), typeId: 'hanging-holds', placeKey: place, name: 'Hanging holds', positions: hanging[place] ?? [] }
    : boardItem(boardId, place);

export function kitFrom(prefs: OldHangPrefs, places: string[] = []): Equipment[] {
  const hanging = prefs.hanging ?? {};
  const keys = [...new Set([...Object.keys(prefs.boards ?? {}), ...Object.keys(hanging), ...places])];
  const out: Equipment[] = [];
  for (const place of keys) {
    const chosen = prefs.boards?.[place];
    const items = chosen ? chosen.map((b) => itemFor(b, place, hanging)) : defaultKit(place).map((e) => (e.typeId === 'hanging-holds' ? { ...e, positions: hanging[place] ?? [] } : e));
    // hanging holds named at a place whose boards don't include them: keep them
    if (hanging[place]?.length && !items.some((e) => e.typeId === 'hanging-holds')) items.push(itemFor('hanging', place, hanging));
    out.push(...items);
  }
  return out;
}

export function workoutFrom(w: OldWorkout): Workout {
  return {
    id: w.id,
    name: w.name,
    about: w.about,
    blocks: w.steps.map(
      (s): Block => ({
        id: s.id,
        name: s.name,
        exerciseId: 'hang',
        grip: s.grip as Block['grip'],
        depthMm: s.edgeMm,
        hands: s.hands ?? 2,
        ...(s.hands === 1 ? { switchS: s.switchS ?? SWITCH_S } : {}),
        targets: straight(s.sets, s.reps, s.hangS, s.restS, s.setRestS),
        startLoadKg: s.loadKg,
        ...(s.note ? { note: s.note } : {}),
      }),
    ),
  };
}

export function setFrom(h: HangSet, session: SessionPlace | undefined): TrainingSet {
  const place = placeKeyOf(session);
  const hangingHolds = h.boardId === 'hanging';
  return {
    id: h.id,
    sessionId: h.sessionId,
    ts: h.ts,
    workoutId: h.workoutId,
    workoutName: h.workout,
    blockId: h.stepId,
    blockName: h.step,
    exerciseId: 'hang',
    exerciseName: 'Hang',
    grip: h.grip || null,
    equipmentId: boardItemId(h.boardId, place),
    equipmentName: h.board || (hangingHolds ? 'Hanging holds' : board(h.boardId).name),
    equipmentTypeId: hangingHolds ? 'hanging-holds' : 'hangboard',
    positionId: h.holdId || null,
    positionName: h.hold || null,
    depthMm: h.edgeMm,
    hand: h.hand ?? 'both',
    loadKg: h.loadKg,
    loadMode: 'body±',
    bodyweightKg: null,
    reps: h.reps,
    onS: h.hangS,
    offS: h.restS,
    done: h.done,
    failedAtS: h.failedAtS,
    notes: h.notes,
    updatedAt: h.updatedAt,
  };
}

/** The last item used at each place, from the last board used there. */
export const lastItemFrom = (prefs: OldHangPrefs): Record<string, string> =>
  Object.fromEntries(Object.entries(prefs.lastBoard ?? {}).map(([place, b]) => [place, boardItemId(b, place)]));

export function fromHangboard(prefs: OldHangPrefs, sets: HangSet[], sessions: SessionPlace[]) {
  const byId = new Map(sessions.map((s) => [s.id, s]));
  const used = [...new Set(sets.map((h) => placeKeyOf(byId.get(h.sessionId))))];
  const kit = kitFrom(prefs, used);
  // every set's item exists, even a board since taken off its place's list
  for (const h of sets) {
    const place = placeKeyOf(byId.get(h.sessionId));
    if (!kit.some((e) => e.id === boardItemId(h.boardId, place))) kit.push(itemFor(h.boardId, place, prefs.hanging ?? {}));
  }
  return {
    kit,
    workouts: (prefs.workouts ?? []).map(workoutFrom),
    sets: sets.map((h) => setFrom(h, byId.get(h.sessionId))),
    lastItem: lastItemFrom(prefs),
  };
}
