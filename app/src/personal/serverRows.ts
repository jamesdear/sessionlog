import type { CollChange } from '../store/collection';
import type { HangSet } from '../store/hangs';
import type { Change, LocalAscent } from '../store/records';
import type { Session } from '../store/sessions';
import type { TrainingSet } from '../store/training';

/**
 * The app's records as rows of the person's own database (server/schema/*.sql: column names
 * and meanings are defined there). Pure, so scripts test it.
 *
 * Gym climbs, sessions and hangboard sets are records the app owns: they go up as they change
 * and (sessions, hangboard sets) come back from other devices. Outdoor ticks, MoonBoard climbs
 * and settings are copies of something kept elsewhere: they go up, and come back only to a
 * device that can't read them where they're kept (see server.ts). Gym climbs come back the same
 * way, to a device with no gym app linked.
 */
export type Row = Record<string, string | number | null>;

const n = <T>(v: T | undefined) => (v === undefined ? null : v);
const tomb = (c: { id: string; updatedAt: number }): Row => ({ id: c.id, updated_at: c.updatedAt, deleted: 1 });

export function climbRow(c: Change): Row {
  if (c.deleted) return tomb(c);
  return {
    id: c.id,
    ts: c.ts,
    outcome: c.outcome,
    tries: c.tries,
    venue_id: c.venueId,
    venue_name: c.venueName,
    route_id: c.route.id,
    route_name: n(c.route.name),
    route_color: c.route.color,
    route_zone: n(c.route.zone),
    route_circuit: n(c.route.circuit),
    route_type: c.route.type,
    route_grade: c.route.grade,
    route_gi: c.route.gi,
    route_system: n(c.route.system),
    points: n(c.points),
    is_repeat: c.isRepeat ? 1 : 0,
    sport_type: n(c.sportType),
    rests_count: n(c.restsCount),
    segments_count: n(c.segmentsCount),
    notes: n(c.notes),
    gt_id: n(c.gtId),
    gt_sig: n(c.gtSig),
    gt_posted_at: n(c.gtPosted),
    updated_at: c.updatedAt ?? c.ts,
  };
}

export function sessionRow(c: CollChange<Session>): Row {
  if (c.deleted) return tomb(c);
  return { id: c.id, start_at: c.start, end_at: c.end, venue_id: c.venueId, venue_name: c.venueName, notes: c.notes, updated_at: c.updatedAt };
}

export function climbFromRow(r: Row): Change {
  const id = String(r.id);
  const updatedAt = Number(r.updated_at);
  const gtId = r.gt_id == null ? null : String(r.gt_id);
  if (r.deleted) return { id, updatedAt, deleted: true, gtId };
  const s = (v: Row[string]) => (v == null ? null : String(v));
  return {
    id,
    updatedAt,
    ts: Number(r.ts),
    outcome: String(r.outcome) as LocalAscent['outcome'],
    tries: Number(r.tries),
    venueId: String(r.venue_id),
    venueName: String(r.venue_name),
    route: {
      id: String(r.route_id),
      name: s(r.route_name),
      color: String(r.route_color),
      zone: s(r.route_zone),
      circuit: s(r.route_circuit),
      type: String(r.route_type),
      gi: Number(r.route_gi),
      grade: String(r.route_grade),
      system: s(r.route_system),
    } as any,
    points: r.points == null ? null : Number(r.points),
    isRepeat: !!Number(r.is_repeat),
    sportType: s(r.sport_type),
    restsCount: r.rests_count == null ? null : Number(r.rests_count),
    segmentsCount: r.segments_count == null ? null : Number(r.segments_count),
    notes: s(r.notes),
    gtId,
    gtSig: s(r.gt_sig),
    gtPosted: r.gt_posted_at == null ? null : Number(r.gt_posted_at),
  };
}

export function sessionFromRow(r: Row): CollChange<Session> {
  const id = String(r.id);
  const updatedAt = Number(r.updated_at);
  if (r.deleted) return { id, updatedAt, deleted: true };
  return {
    id,
    updatedAt,
    start: Number(r.start_at),
    end: r.end_at == null ? null : Number(r.end_at),
    venueId: r.venue_id == null ? null : String(r.venue_id),
    venueName: r.venue_name == null ? null : String(r.venue_name),
    notes: r.notes == null ? null : String(r.notes),
  };
}

export function hangRow(c: CollChange<HangSet>): Row {
  if (c.deleted) return tomb(c);
  return {
    id: c.id,
    session_id: c.sessionId,
    ts: c.ts,
    workout_id: c.workoutId,
    workout_name: c.workout,
    step_id: c.stepId,
    step_name: c.step,
    board_id: c.boardId,
    board_name: c.board,
    hold_id: c.holdId,
    hold_name: c.hold,
    grip: c.grip,
    edge_mm: c.edgeMm,
    load_kg: c.loadKg,
    hand: c.hand ?? 'both',
    hang_s: c.hangS,
    rest_s: c.restS,
    reps: c.reps,
    done: c.done,
    failed_at_s: c.failedAtS,
    notes: c.notes,
    updated_at: c.updatedAt,
  };
}

export function hangFromRow(r: Row): CollChange<HangSet> {
  const id = String(r.id);
  const updatedAt = Number(r.updated_at);
  if (r.deleted) return { id, updatedAt, deleted: true };
  const str = (v: Row[string]) => (v == null ? '' : String(v));
  return {
    id,
    updatedAt,
    sessionId: str(r.session_id),
    ts: Number(r.ts),
    workoutId: str(r.workout_id),
    workout: str(r.workout_name),
    stepId: str(r.step_id),
    step: str(r.step_name),
    boardId: str(r.board_id),
    board: str(r.board_name),
    holdId: str(r.hold_id),
    hold: str(r.hold_name),
    grip: str(r.grip),
    edgeMm: r.edge_mm == null ? null : Number(r.edge_mm),
    loadKg: Number(r.load_kg),
    hangS: Number(r.hang_s),
    restS: Number(r.rest_s),
    reps: Number(r.reps),
    done: Number(r.done),
    failedAtS: r.failed_at_s == null ? null : Number(r.failed_at_s),
    hand: r.hand === 'left' || r.hand === 'right' ? r.hand : 'both',
    notes: r.notes == null ? null : String(r.notes),
  };
}

export function trainingRow(c: CollChange<TrainingSet>): Row {
  if (c.deleted) return tomb(c);
  return {
    id: c.id,
    session_id: c.sessionId,
    ts: c.ts,
    workout_id: c.workoutId,
    workout_name: c.workoutName,
    block_id: c.blockId,
    block_name: c.blockName,
    exercise_id: c.exerciseId,
    exercise_name: c.exerciseName,
    grip: c.grip,
    equipment_id: c.equipmentId,
    equipment_name: c.equipmentName,
    equipment_type_id: c.equipmentTypeId,
    position_id: c.positionId,
    position_name: c.positionName,
    depth_mm: c.depthMm,
    hand: c.hand,
    load_kg: c.loadKg,
    load_mode: c.loadMode,
    bodyweight_kg: c.bodyweightKg,
    reps: c.reps,
    on_s: c.onS,
    off_s: c.offS,
    done: c.done,
    failed_at_s: c.failedAtS,
    notes: c.notes,
    updated_at: c.updatedAt,
  };
}

export function trainingFromRow(r: Row): CollChange<TrainingSet> {
  const id = String(r.id);
  const updatedAt = Number(r.updated_at);
  if (r.deleted) return { id, updatedAt, deleted: true };
  const s = (v: Row[string]) => (v == null ? null : String(v));
  const n = (v: Row[string]) => (v == null ? null : Number(v));
  const mode = r.load_mode === 'external' || r.load_mode === 'body' ? r.load_mode : 'body±';
  return {
    id,
    updatedAt,
    sessionId: String(r.session_id ?? ''),
    ts: Number(r.ts),
    workoutId: s(r.workout_id),
    workoutName: s(r.workout_name),
    blockId: s(r.block_id),
    blockName: s(r.block_name),
    exerciseId: String(r.exercise_id ?? ''),
    exerciseName: String(r.exercise_name ?? ''),
    grip: s(r.grip),
    equipmentId: String(r.equipment_id ?? ''),
    equipmentName: String(r.equipment_name ?? ''),
    equipmentTypeId: String(r.equipment_type_id ?? ''),
    positionId: s(r.position_id),
    positionName: s(r.position_name),
    depthMm: n(r.depth_mm),
    hand: r.hand === 'left' || r.hand === 'right' ? r.hand : 'both',
    loadKg: Number(r.load_kg ?? 0),
    loadMode: mode,
    bodyweightKg: n(r.bodyweight_kg),
    reps: Number(r.reps ?? 0),
    onS: n(r.on_s),
    offS: n(r.off_s),
    done: Number(r.done ?? 0),
    failedAtS: n(r.failed_at_s),
    notes: s(r.notes),
  };
}
