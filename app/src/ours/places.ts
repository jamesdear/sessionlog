import type { Venue } from '../api/types';
import type { SessionView } from '../personal/sessionize';
import { ACTIVITIES, type Activity } from './activities';
import { GYM_LACKS } from './knownGyms';

/**
 * Where a session happens. A gym is a venue (server/gym.py); anywhere else (home, a friend's
 * wall, outdoors) has no venue, so no gym climbs join a session there.
 */
export type Place = { kind: 'gym'; venueId: string; name: string } | { kind: 'home' } | { kind: 'other'; name?: string };

export const placeName = (p: Place) => (p.kind === 'gym' ? p.name : p.kind === 'home' ? 'Home' : (p.name ?? 'Somewhere else'));

/** A session's place, from what it stores (a venue, else its name). */
export function placeOf(v: Pick<SessionView, 'venueId' | 'venueName'>): Place {
  if (v.venueId) return { kind: 'gym', venueId: v.venueId, name: v.venueName ?? 'Gym' };
  return v.venueName === 'Home' ? { kind: 'home' } : v.venueName ? { kind: 'other', name: v.venueName } : { kind: 'other' };
}

/** What a place stores on its session. */
export const placeFields = (p: Place) =>
  p.kind === 'gym' ? { venueId: p.venueId, venueName: p.name } : { venueId: null, venueName: p.kind === 'home' ? 'Home' : (p.name ?? null) };

/**
 * A shortlist of where I probably am, best guess first. For now the guesses come from
 * habit: the gym the app is set to, then the places of recent sessions. Later they'll be
 * ranked by where the phone is (location against venue coordinates, known Wi-Fi), without
 * the picker changing.
 */
export function guessPlaces(views: SessionView[], venues: Venue[] | undefined, currentVenueId: string | null, max = 3): Place[] {
  const out: Place[] = [];
  const seen = new Set<string>();
  const add = (p: Place) => {
    const key = p.kind === 'gym' ? p.venueId : p.kind;
    if (seen.has(key) || out.length >= max) return;
    seen.add(key);
    out.push(p);
  };
  const cur = venues?.find((v) => v.uuid === currentVenueId);
  if (cur) add({ kind: 'gym', venueId: cur.uuid, name: cur.name });
  for (const v of views) {
    const p = placeOf(v);
    if (p.kind !== 'other' && (v.ascents.length || v.notes || p.kind === 'home')) add(p);
  }
  if (!seen.has('home')) out.push({ kind: 'home' }); // always offered
  return out;
}


/**
 * The activities a place offers. A gym offers everything it isn't known to lack (but Font
 * or other outdoor climbing); home everything but bouldering and outdoor climbing; anywhere else everything but gym bouldering. Later each place will remember what it has.
 */
export function activitiesAt(p: Place): Activity[] {
  if (p.kind === 'other') return ACTIVITIES.filter((a) => a.id !== 'bouldering');
  if (p.kind === 'home') return ACTIVITIES.filter((a) => a.id !== 'bouldering' && a.id !== 'font' && a.id !== 'outdoor');
  const lacks = GYM_LACKS[p.venueId] ?? [];
  return ACTIVITIES.filter((a) => a.id !== 'font' && a.id !== 'outdoor' && !lacks.includes(a.id));
}
