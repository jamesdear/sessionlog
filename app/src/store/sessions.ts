import { pad } from '../lib/dates';
import { createCollection } from './collection';

/**
 * Sessions: the unit of training that climbs, notes and (later) other training data
 * belong to. See personal/sessionize.ts for how climbs are grouped into sessions.
 *
 * Only sessions that carry something of their own (notes, or a start made by hand) are
 * stored; every other session is worked out from the climbs. Climbs never store which
 * session they're in: a climb belongs to the stored session at the same gym whose time
 * window covers it, so climbs from anywhere else fall into place too.
 *
 * Sessions live on the phone, in the person's database and in the Google Sheet ("Sessions" tab).
 */

export type Session = {
  id: string;
  /** When it started (a start made by hand, or the first climb's time). */
  start: number;
  /** Set when ended by hand; null = it closes itself after SESSION_GAP without climbs. */
  end: number | null;
  /** Null for a session away from a gym (home fingerboard, outdoors…): no climbs join it. */
  venueId: string | null;
  venueName: string | null;
  notes: string | null;
  updatedAt: number;
};

const monthOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

export const sessions = createCollection<Session>({
  prefix: 's',
  bucketOf: (s) => monthOf(s.start),
  compare: (a, b) => b.start - a.start,
  backends: ['sheets', 'server'],
});

export const useSessionRecords = sessions.useStore;

const newId = () => 's' + Math.random().toString(36).slice(2) + Date.now().toString(36);

/** Start a session by hand (e.g. before a fingerboard session, or to note intent up front). */
export function startSession(p: { venueId: string | null; venueName: string | null; notes?: string | null; start?: number }): Session {
  return sessions.put({ id: newId(), start: p.start ?? Date.now(), end: null, venueId: p.venueId, venueName: p.venueName, notes: p.notes ?? null });
}

export function endSession(id: string, at = Date.now()) {
  const s = sessions.get(id);
  if (s) sessions.put({ ...s, end: Math.max(at, s.start) });
}

/**
 * Save a session's details. A session worked out from climbs (no stored record yet)
 * is stored from its first climb, still closing itself by the gap rule, so it keeps
 * exactly the same climbs.
 */
export function saveSession(
  view: { session: Session | null; start: number; venueId: string | null; venueName: string | null },
  patch: Partial<Pick<Session, 'notes' | 'end' | 'start'>>,
): Session {
  const base = view.session ?? { id: newId(), start: view.start, end: null, venueId: view.venueId, venueName: view.venueName, notes: null };
  return sessions.put({ ...base, ...patch });
}

/** Delete a stored session (its notes go; its climbs regroup by themselves). */
export const deleteSession = (id: string) => sessions.remove(id);
