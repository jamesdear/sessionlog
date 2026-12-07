import { ymd } from '../../lib/dates';
import type { BleauView } from '../bleau/join';
import { gradeRank } from '../bleau/model';
import { cragPlace, firstGo } from './model';
import type { TopoEntry } from './model';

/**
 * Joining The Topo's ticks to sessions, as bleau.info's are (bleau/join.ts): it only attaches.
 * A tick has a day but no time. It joins a session away from any gym that day (not home);
 * days with none get one made from their ticks, named after the crag. Pure, so scripts test it.
 */

export type TopoView = BleauView & { topo: TopoEntry[] };

const outdoorsOn = (v: BleauView, day: string) =>
  !v.venueId && v.venueName !== 'Home' && day >= ymd(new Date(v.start)) && day <= ymd(new Date(v.end));

/** The crags of some ticks, as a place name: "POWERLINES", or "POWERLINES · SASSIES". */
export const cragsOf = (entries: TopoEntry[]) => [...new Set(entries.map((e) => cragPlace(e.crag)))].join(' · ');

export function attachTopo(views: BleauView[], entries: TopoEntry[]): TopoView[] {
  const out: TopoView[] = views.map((v) => ({ ...v, topo: [] }));
  const left = new Map<string, TopoEntry[]>();
  for (const e of entries) {
    const match = out.find((v) => outdoorsOn(v, e.ymd));
    if (match) match.topo.push(e);
    else (left.get(e.ymd) ?? left.set(e.ymd, []).get(e.ymd)!).push(e);
  }
  for (const [day, ticks] of left) {
    out.push({
      id: `topo:${day}`,
      session: null,
      start: ticks[0].dateMs,
      end: ticks[0].dateMs,
      open: false,
      venueId: null,
      venueName: cragsOf(ticks),
      notes: null,
      ascents: [],
      moon: [],
      bleau: [],
      topo: ticks,
    });
  }
  return out.sort((a, b) => b.start - a.start);
}

/** A day's Topo ticks at a glance. Grades compare on the Font ladder (boulders). */
export function summariseTopo(entries: TopoEntry[]) {
  const best = entries.reduce<TopoEntry | null>((b, e) => (!b || gradeRank(e.grade) > gradeRank(b.grade) ? e : b), null);
  return {
    count: entries.length,
    flashes: entries.filter(firstGo).length,
    bestGrade: best?.grade ?? null,
    crags: cragsOf(entries),
  };
}

/** Ticks hardest first. */
export const byGrade = (entries: TopoEntry[]) => [...entries].sort((a, b) => gradeRank(b.grade) - gradeRank(a.grade) || a.name.localeCompare(b.name));
