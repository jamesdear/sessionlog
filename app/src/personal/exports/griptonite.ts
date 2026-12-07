import type { Change, LocalAscent, Outcome } from '../../store/records';
import { readCsv } from './files';

/**
 * Griptonite's data export (what it sends when you ask for your data) → SessionLog climbs.
 *
 *   Attempts.csv  one row per try: route_id, route_name, grade_value, grade_system, gym_name,
 *                 climb_type, timestamp, success, flash, sport_type, …
 *   Routes.csv    every route the gym set while you were there: route_id, name, collection_type,
 *                 collection_name, grade_ircra (the grade as a number, as the app keeps it), …
 *
 * A logged entry of several tries is several rows, microseconds apart, the send last: those
 * become one climb again, tries = the rows. Each climb gets an id from its route and time, so
 * importing the same export twice adds nothing; and a climb the app already has (read from
 * Griptonite some other way, within a couple of minutes) isn't added again.
 *
 * Pure: no storage, no network (scripts/test-imports.mts).
 */

type Row = Record<string, string>;

export type GriptoniteImport = {
  /** New climbs, ready for mergeChanges. */
  changes: Change[];
  /** Climbs in the export that were here already. */
  known: number;
  /** Rows that couldn't be read (no route or time). */
  bad: number;
  /** The gyms the climbs were at, by name, with how many. */
  gyms: { name: string; climbs: number }[];
};

const SAME_ENTRY_MS = 1000; // tries logged together are microseconds apart
const SAME_CLIMB_MS = 2 * 60_000; // the export's time vs the time the app has

/** "2024-06-06 22:32:44.411940+01:00" → ms. */
export function timeOf(s: string): number {
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.(\d+))?(Z|[+-]\d\d:?\d\d)?$/.exec(s.trim());
  if (!m) return NaN;
  const frac = (m[3] ?? '').padEnd(3, '0').slice(0, 3);
  return Date.parse(`${m[1]}T${m[2]}.${frac}${m[4] ?? 'Z'}`);
}

const yes = (s: string | undefined) => /^(true|1|yes)$/i.test((s ?? '').trim());
const orNull = (s: string | undefined) => (s && s.trim() ? s.trim() : null);

/** Is this Griptonite's export? (Its attempts file, by its columns.) */
export const isGriptoniteExport = (files: Map<string, string>) => /^\uFEFF?route_id,.*\btimestamp\b.*\bsuccess\b/.test(files.get('Attempts.csv') ?? '');

export function fromGriptoniteExport(files: Map<string, string>, have: LocalAscent[], now = Date.now()): GriptoniteImport {
  const attempts = readCsv(files.get('Attempts.csv') ?? '');
  const routes = new Map(readCsv(files.get('Routes.csv') ?? '').map((r) => [r.route_id, r]));

  // the gyms' ids, where the app already knows them by name
  const venueOf = new Map<string, string>();
  for (const a of have) if (a.venueName && !venueOf.has(a.venueName)) venueOf.set(a.venueName, a.venueId);

  // the app's climbs by route, to find the ones it already has
  const byRoute = new Map<string, LocalAscent[]>();
  for (const a of have) (byRoute.get(a.route.id) ?? byRoute.set(a.route.id, []).get(a.route.id)!).push(a);

  // rows by route, in time order, then folded into entries
  let bad = 0;
  const rowsByRoute = new Map<string, { r: Row; ms: number }[]>();
  for (const r of attempts) {
    const ms = timeOf(r.timestamp ?? '');
    if (!r.route_id || !Number.isFinite(ms)) {
      bad++;
      continue;
    }
    (rowsByRoute.get(r.route_id) ?? rowsByRoute.set(r.route_id, []).get(r.route_id)!).push({ r, ms });
  }

  const changes: Change[] = [];
  let known = 0;
  const gyms = new Map<string, number>();
  for (const [routeId, rows] of rowsByRoute) {
    rows.sort((a, b) => a.ms - b.ms);
    const entries: (typeof rows)[] = [];
    for (const r of rows) {
      const last = entries[entries.length - 1];
      const prev = last?.[last.length - 1];
      if (prev && !yes(prev.r.success) && r.ms - prev.ms < SAME_ENTRY_MS) last.push(r);
      else entries.push([r]);
    }
    for (const e of entries) {
      const { r: end, ms } = e[e.length - 1];
      const sent = yes(end.success);
      const outcome: Outcome = sent ? (yes(end.flash) && e.length === 1 ? 'flash' : 'top') : 'attempt';
      if (byRoute.get(routeId)?.some((a) => Math.abs(a.ts - ms) < SAME_CLIMB_MS && (a.outcome !== 'attempt') === sent)) {
        known++;
        continue;
      }
      const route = routes.get(routeId);
      const gym = end.gym_name?.trim() || route?.gym_name?.trim() || 'Unknown gym';
      gyms.set(gym, (gyms.get(gym) ?? 0) + 1);
      const gi = Number(route?.grade_ircra);
      const kind = route?.collection_type;
      changes.push({
        id: `gtx-${routeId}-${ms}`,
        updatedAt: now,
        ts: ms,
        outcome,
        tries: e.length,
        venueId: venueOf.get(gym) ?? `gym:${gym}`,
        venueName: gym,
        sportType: orNull(end.sport_type),
        route: {
          id: routeId,
          name: end.route_name || route?.name || '?',
          color: '#8B93A7',
          zone: kind === 'zone' ? orNull(route?.collection_name) : null,
          circuit: kind === 'circuit' ? orNull(route?.collection_name) : null,
          type: (end.climb_type || route?.climb_type || 'BOULDER') as LocalAscent['route']['type'],
          gi: route?.grade_ircra && Number.isFinite(gi) ? gi : -1,
          grade: end.grade_value || route?.grade_value || '?',
          system: end.grade_system || route?.grade_system || 'HUECO',
        },
      });
    }
  }
  changes.sort((a, b) => (a.deleted || b.deleted ? 0 : a.ts - b.ts));
  return { changes, known, bad, gyms: [...gyms].map(([name, climbs]) => ({ name, climbs })).sort((a, b) => b.climbs - a.climbs) };
}
