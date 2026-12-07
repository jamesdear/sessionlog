import { ymd } from '../../lib/dates';
import type { SessionView } from '../../personal/sessionize';
import type { MoonEntry } from './model';
import type { MoonPlace } from './store';

/**
 * Joining MoonBoard climbs to sessions. MoonBoard is imported read-only, so this only
 * attaches — it never changes a session or a climb. Pure (no React), so scripts test it.
 *
 * Shared code can't know about MoonBoard (the fork rule), so the join lives here and ours
 * screens read useOurSessions (data.ts) in place of useSessions.
 */

export type OurSessionView = SessionView & { moon: MoonEntry[] };
/** A MoonBoard climb with the place its board is at. */
type MoonAt = MoonEntry & { venueId: string };

/** The session a MoonBoard climb joins: same place, and the climb's day within its span. */
function covers(v: SessionView, e: MoonAt) {
  return v.venueId === e.venueId && e.ymd >= ymd(new Date(v.start)) && e.ymd <= ymd(new Date(v.end));
}

/**
 * Attach each MoonBoard climb to a session. A climb joins a matching session at its place
 * that day; where none exists, the day's climbs make a MoonBoard-only session (like a
 * session worked out from gym climbs). The board is at `place` (none: nothing joins).
 * Returns the sessions newest first.
 */
export function attachMoon(views: SessionView[], entries: MoonEntry[], place: MoonPlace | null): OurSessionView[] {
  if (!place) return views.map((v) => ({ ...v, moon: [] as MoonEntry[] })).sort((a, b) => b.start - a.start);
  const placed: MoonAt[] = entries.map((e) => ({ ...e, venueId: place.venueId }));
  const out: OurSessionView[] = views.map((v) => ({ ...v, moon: [] }));
  const left: MoonAt[] = [];

  for (const e of placed) {
    // among this place's sessions that day, the one with the most climbs (then earliest)
    const match = out
      .filter((v) => covers(v, e))
      .sort((a, b) => b.ascents.length - a.ascents.length || a.start - b.start)[0];
    if (match) match.moon.push(e);
    else left.push(e);
  }

  // days with MoonBoard climbs but no session there: make one per day
  const byDay = new Map<string, MoonAt[]>();
  for (const e of left) (byDay.get(e.ymd) ?? byDay.set(e.ymd, []).get(e.ymd)!).push(e);
  for (const [day, moon] of byDay) {
    out.push({
      id: `moon:${place.venueId}:${day}`,
      session: null,
      start: moon[0].dateMs,
      end: moon[0].dateMs,
      open: false,
      venueId: place.venueId,
      venueName: place.venueName,
      notes: null,
      ascents: [],
      moon,
    });
  }

  return out.sort((a, b) => b.start - a.start);
}
