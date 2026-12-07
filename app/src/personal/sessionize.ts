import type { Session } from '../store/sessions';
import type { LocalAscent } from '../store/records';
import { summariseEntries } from './synth';

/**
 * Groups climbs into sessions. Pure (no React Native), so scripts can test it.
 *
 * The rule, one pass over the climbs oldest-first:
 *   - a climb joins a session at the same gym that's still open at the climb's time:
 *     one started (stored) no later than LEAD after the climb, and not yet closed;
 *   - a session closes at its explicit `end`, or else SESSION_GAP after its last
 *     climb (after its start, if it has none yet);
 *   - if several are open, the one started most recently wins (a stored one on a tie);
 *   - a climb with no open session starts a new one, worked out (not stored).
 *
 * A session stored from a worked-out one starts at its first climb and has no end, so
 * it gets exactly the same climbs. Stored sessions with no gym never get climbs.
 */

export const SESSION_GAP = 3 * 60 * 60_000;
/** Server vs tap time: a climb this much before a session's start still joins it. */
const LEAD = 15 * 60_000;

export type SessionView = {
  /** The stored session's id, or `auto:<first climb id>` for one worked out from climbs. */
  id: string;
  /** The stored record; null when nothing about the session is saved yet. */
  session: Session | null;
  start: number;
  /** Its explicit end, else the last climb's time (else its start). */
  end: number;
  /** No explicit end, and the last activity is within SESSION_GAP of now. */
  open: boolean;
  venueId: string | null;
  venueName: string | null;
  notes: string | null;
  /** Climbs, oldest first. */
  ascents: LocalAscent[];
};

type Acc = { view: SessionView; last: number; cap: number | null; stored: boolean };
const limit = (a: Acc) => (a.cap != null ? a.cap + LEAD : a.last + SESSION_GAP);

/** Sessions from climbs and stored sessions, newest first. */
export function groupSessions(ascents: LocalAscent[], stored: Session[], now = Date.now()): SessionView[] {
  const climbs = [...ascents].sort((a, b) => a.ts - b.ts);
  const st = [...stored].sort((a, b) => a.start - b.start);
  const out: Acc[] = [];
  let active: Acc[] = [];
  let si = 0;

  const begin = (s: Session) => {
    const acc: Acc = {
      view: { id: s.id, session: s, start: s.start, end: s.end ?? s.start, open: false, venueId: s.venueId, venueName: s.venueName, notes: s.notes, ascents: [] },
      last: s.start,
      cap: s.end,
      stored: true,
    };
    out.push(acc);
    if (s.venueId) active.push(acc);
  };

  for (const a of climbs) {
    while (si < st.length && st[si].start - LEAD <= a.ts) begin(st[si++]);
    active = active.filter((acc) => a.ts <= limit(acc)); // closed for good: limits only grow by joining
    let pick: Acc | null = null;
    for (const acc of active) {
      if (acc.view.venueId !== a.venueId) continue;
      if (!pick || acc.view.start > pick.view.start || (acc.view.start === pick.view.start && acc.stored && !pick.stored)) pick = acc;
    }
    if (!pick) {
      pick = {
        view: { id: `auto:${a.id}`, session: null, start: a.ts, end: a.ts, open: false, venueId: a.venueId, venueName: a.venueName, notes: null, ascents: [] },
        last: a.ts,
        cap: null,
        stored: false,
      };
      out.push(pick);
      active.push(pick);
    }
    pick.view.ascents.push(a);
    pick.last = Math.max(pick.last, a.ts);
  }
  while (si < st.length) begin(st[si++]);

  for (const acc of out) {
    const v = acc.view;
    if (acc.cap == null) v.end = acc.last;
    v.open = acc.cap == null && now - acc.last <= SESSION_GAP && now >= v.start - LEAD;
  }
  return out.map((a) => a.view).sort((x, y) => y.start - x.start);
}

/** The session a climb at `venueId` logged at `ts` would join (or null: it would start one). */
export const sessionAt = (views: SessionView[], venueId: string, ts = Date.now()) =>
  views.find((v) => v.open && v.venueId === venueId && v.start - LEAD <= ts) ?? null;

/** Session totals for analysis: the session summary plus duration and volume. */
export function sessionSummary(v: SessionView) {
  return {
    ...summariseEntries(v.ascents),
    routes_count: new Set(v.ascents.map((a) => a.route.id)).size,
    /** Distinct routes sent: pairs with routes_count (successes_count counts every send, repeats included). */
    routes_sent_count: new Set(v.ascents.filter((a) => a.outcome !== 'attempt').map((a) => a.route.id)).size,
    duration_ms: v.end - v.start,
  };
}
