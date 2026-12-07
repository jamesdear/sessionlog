import { ymd } from '../../lib/dates';
import type { BleauEntry } from './model';
import type { OurSessionView as MoonView } from '../moonboard/join';
import { gradeRank, STYLE_LABEL } from './model';

/**
 * Joining bleau.info ticks to sessions. Like MoonBoard it only attaches: it never changes a
 * session or a tick. Pure (no React), so scripts test it.
 *
 * A tick has a day but no time. It joins a session away from any gym that day (one started by
 * hand as "Somewhere else", say, for its notes); home doesn't count. Days with no such session
 * get one made from their ticks, named after Fontainebleau, like a session worked out from climbs.
 */

export const FONT = 'Fontainebleau';

export type BleauView = MoonView & { bleau: BleauEntry[] };

const outdoorsOn = (v: MoonView, day: string) =>
  !v.venueId && v.venueName !== 'Home' && day >= ymd(new Date(v.start)) && day <= ymd(new Date(v.end));

/** Attach each tick to a session, making one per day where none fits. Returns the sessions newest first. */
export function attachBleau(views: MoonView[], entries: BleauEntry[]): BleauView[] {
  const out: BleauView[] = views.map((v) => ({ ...v, bleau: [] }));
  const left = new Map<string, BleauEntry[]>();
  for (const e of entries) {
    const match = out.find((v) => outdoorsOn(v, e.ymd));
    if (match) match.bleau.push(e);
    else (left.get(e.ymd) ?? left.set(e.ymd, []).get(e.ymd)!).push(e);
  }
  for (const [day, ticks] of left) {
    out.push({
      id: `bleau:${day}`,
      session: null,
      start: ticks[0].dateMs,
      end: ticks[0].dateMs,
      open: false,
      venueId: null,
      venueName: FONT,
      notes: null,
      ascents: [],
      moon: [],
      bleau: ticks,
    });
  }
  return out.sort((a, b) => b.start - a.start);
}

/** A day's Font ticks at a glance, kept apart from the gym numbers. */
export function summariseBleau(entries: BleauEntry[]) {
  const best = entries.reduce<BleauEntry | null>((b, e) => (!b || gradeRank(e.grade) > gradeRank(b.grade) ? e : b), null);
  return {
    count: entries.length,
    flashes: entries.filter((e) => e.style === 'first attempt').length,
    bestGrade: best?.grade ?? null,
    areas: [...new Set(entries.map((e) => e.areaName))],
  };
}

/** Ticks hardest first. */
export const byGrade = (entries: BleauEntry[]) => [...entries].sort((a, b) => gradeRank(b.grade) - gradeRank(a.grade) || a.name.localeCompare(b.name));

export { STYLE_LABEL };
