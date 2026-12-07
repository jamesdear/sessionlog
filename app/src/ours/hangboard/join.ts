import { SESSION_GAP } from '../../personal/sessionize';
import type { HangSet } from '../../store/hangs';

/**
 * Attaching hangboard sets to their sessions. A set names its stored session, so this is a
 * lookup; a set whose session is gone shows nowhere. Sets keep an open session open (as
 * climbs do) and stretch its span. Pure (no React), so scripts test it.
 */

type View = { session: { id: string; end: number | null } | null; start: number; end: number; open: boolean };

export function attachHangs<V extends View>(views: V[], sets: HangSet[], now = Date.now()): (V & { hangs: HangSet[] })[] {
  const by = new Map<string, HangSet[]>();
  for (const h of sets) (by.get(h.sessionId) ?? by.set(h.sessionId, []).get(h.sessionId)!).push(h);
  return views.map((v) => {
    const hangs = (v.session && by.get(v.session.id)) || [];
    if (!hangs.length) return { ...v, hangs };
    hangs.sort((a, b) => a.ts - b.ts);
    const h = hangs[hangs.length - 1];
    const last = h.ts + (h.hangS + h.restS) * h.reps * 1000;
    const byHand = v.session!.end != null;
    return {
      ...v,
      hangs,
      end: byHand ? v.end : Math.max(v.end, last),
      open: v.open || (!byHand && now - last <= SESSION_GAP && now >= v.start),
    };
  });
}

/** What a session's sets came to: per step, in the order done. */
export type HangGroup = { key: string; workout: string; step: string; grip: string; board: string; hold: string; sets: HangSet[] };

export function groupHangs(sets: HangSet[]): HangGroup[] {
  const out: HangGroup[] = [];
  for (const h of sets) {
    const key = `${h.workoutId}|${h.stepId}|${h.boardId}|${h.holdId}`;
    const g = out[out.length - 1];
    if (g && g.key === key) g.sets.push(h);
    else out.push({ key, workout: h.workout, step: h.step, grip: h.grip, board: h.board, hold: h.hold, sets: [h] });
  }
  return out;
}

export function summariseHangs(sets: HangSet[]) {
  const hangs = sets.reduce((n, h) => n + h.done + (h.failedAtS != null ? 1 : 0), 0);
  const failed = sets.filter((h) => h.failedAtS != null).length;
  const time = sets.reduce((n, h) => n + h.done * h.hangS + (h.failedAtS ?? 0), 0);
  const maxLoad = sets.length ? Math.max(...sets.map((h) => h.loadKg)) : 0;
  return { sets: sets.length, hangs, failed, time, maxLoad };
}
