import { useMemo } from 'react';
import { hasGymApp, slAbout } from '../api/client';
import { gymGet, gymMapSvg } from '../api/gym';
import type {
  ApiRoute,
  ClimbType,
  GradesResponse,
  Paged,
  Profile,
  RouteLite,
  Venue,
  VenueDetail,
  Zone,
} from '../api/types';
import { buildGradeTable, defaultSystem } from '../lib/grades';
import { scoreAscents } from '../lib/level';
import { useCached } from '../store/cache';
import { gymAppMonth, gymAppProfile, gymAppVenues, useImport } from '../personal/gymApp';
import { dayFromRecords, indexRecords, monthFromRecords, statsFromRecords } from '../personal/synth';
import { groupSessions, type SessionView } from '../personal/sessionize';
import { syncNow } from '../personal/sync';
import { useSessionRecords } from '../store/sessions';
import { summariseLocal, useAscents, usePersonal, usePrefs } from '../store/local';
import type { LocalAscent } from '../store/records';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function toLite(r: ApiRoute): RouteLite {
  return {
    id: r.uuid,
    venue: r.venue,
    name: r.name,
    color: r.colors || '#8B93A7',
    zoneId: r.zone?.uuid ?? null,
    zone: r.zone?.name ?? null,
    circuit: r.circuit?.name ?? null,
    circuitColor: r.circuit?.colors?.[0] ?? null,
    type: r.climb_type,
    gi: r.grade_internal ?? -1,
    grade: r.grade_value == null ? '?' : String(r.grade_value),
    system: r.grade_system,
    styles: r.styles ?? (r.style ? [r.style] : []),
    holds: r.holds ?? [],
    skills: r.skills ?? [],
    setAt: r.start_time,
    endsAt: r.scheduled_end_time,
    setters: (r.setters ?? []).map((s) => [s.first_name, s.last_name].filter(Boolean).join(' ')).filter(Boolean),
    sends: r.successes_count ?? 0,
    flashes: r.flashes_count ?? 0,
    climbers: r.climbers_count ?? 0,
    stars: r.feedback?.average_star_rating ?? null,
    likes: r.feedback?.counts?.likes_count ?? 0,
    fa: !!r.has_first_ascent,
    tag: r.tag?.number ?? null,
    description: r.description,
    height: r.height,
    mapId: r.map ?? null,
    mx: r.map_position?.x ?? -1,
    my: r.map_position?.y ?? -1,
    betas: r.beta_counts?.count ?? 0,
    myFlash: !!r.attempts?.flash,
    mySends: r.attempts?.successes ?? 0,
    myTries: r.attempts?.count ?? 0,
    myLast: r.attempts?.last_attempt_time ?? null,
  };
}

export function useProfile() {
  return useCached<Profile>('profile', () => (hasGymApp() ? gymAppProfile() : Promise.resolve(slProfile())), { maxAge: 10 * MIN });
}

/** Who you are, as far as SessionLog knows (a linked gym app has its own profile). */
function slProfile(): Profile {
  const a = slAbout();
  const name = a?.name ?? a?.email?.split('@')[0] ?? '';
  return {
    uuid: '',
    email: a?.email ?? '',
    name,
    first_name: name,
    last_name: '',
    nickname: null,
    picture_url: null,
    ability: {},
    regular_climb_types: [],
    boulder_ability_display_grade_system: null,
    boulder_ability_category: null,
    sport_ability_category: null,
    sport_ability_display_grade_system: null,
    stats: {},
  } as unknown as Profile;
}

/** The gyms to choose from: the server's (server/gym.py), gyms built there included, and a linked gym app's. */
export async function fetchVenues(): Promise<Venue[]> {
  const r = hasGymApp() ? await gymAppVenues() : await gymGet<Paged<Venue>>('/venues');
  if (hasGymApp()) {
    // gyms built by climbers are on the data server only
    const built = await gymGet<Paged<Venue>>('/venues').catch(() => null);
    const have = new Set(r.data.map((v) => v.uuid));
    for (const v of built?.data ?? []) if (v.community && !have.has(v.uuid)) r.data.push(v);
  }
  return r.data
    .filter((v) => !v.hidden && !v.is_retired)
    .map((v) => ({ ...v, description: null })) // descriptions are long; fetched on demand
    .sort((a, b) => (b.last_selection_timestamp ?? '').localeCompare(a.last_selection_timestamp ?? '') || a.name.localeCompare(b.name));
}

export function useVenues() {
  return useCached<Venue[]>('venues', fetchVenues, { maxAge: DAY });
}

export function useGrades() {
  const q = useCached<GradesResponse>('grades', () => gymGet('/grades'), { maxAge: 7 * DAY });
  const table = useMemo(() => (q.data ? buildGradeTable(q.data) : undefined), [q.data]);
  return table;
}

export async function fetchRoutes(venueId: string, type: ClimbType): Promise<RouteLite[]> {
  const r = await gymGet<Paged<ApiRoute>>(`/venues/${venueId}/routes?climb_type=${type}`);
  return r.data.filter((x) => x.status === 'ACTIVE').map(toLite);
}

export function useRoutes(venueId: string | null, type: ClimbType) {
  return useCached<RouteLite[]>(venueId ? `routes:${venueId}:${type}` : null, () => fetchRoutes(venueId!, type), { maxAge: 2 * MIN });
}

export function useVenueDetail(venueId: string | null) {
  return useCached<VenueDetail>(venueId ? `venue:${venueId}` : null, () => gymGet(`/venues/${venueId}`), { maxAge: 6 * HOUR });
}

/** Floor-plan SVG for a venue map. */
export function useMapSvg(mapId: string | null) {
  return useCached<string>(
    mapId ? `mapsvg:${mapId}` : null,
    () => gymMapSvg(mapId!),
    { maxAge: 7 * DAY },
  );
}

export const fetchZones = async (venueId: string): Promise<Zone[]> => (await gymGet<Paged<Zone>>(`/venues/${venueId}/zones`)).data;

export function useZones(venueId: string | null) {
  return useCached<Zone[]>(venueId ? `zones:${venueId}` : null, () => fetchZones(venueId!), { maxAge: HOUR });
}

/**
 * Personal data always comes from the phone's records (see store/records.ts), kept in
 * step with the enabled backends by the sync engine. The logbook hooks build the same
 * responses from them (personal/synth.ts), so every backend renders the same.
 */
export function useLogbookMonth(profileId: string | undefined, y: number, m: number) {
  const items = useAscents((s) => s.items);
  const linked = usePersonal((s) => s.gymApp);
  const data = useMemo(() => {
    const month = monthFromRecords(indexRecords(items), y, m);
    // a linked gym app's own streaks, when we have them, win over the ones worked out here
    const gt = linked && profileId ? gymAppMonth(profileId, y, m) : undefined;
    return gt?.streaks ? { ...month, streaks: gt.streaks } : month;
  }, [items, y, m, linked, profileId]);
  const loading = useImport((s) => s.running);
  return { data, loading, error: undefined, refresh: refreshPersonal };
}

export function useLogbookDay(_profileId: string | undefined, date: string) {
  const items = useAscents((s) => s.items);
  const data = useMemo(() => dayFromRecords(indexRecords(items), date), [items, date]);
  const loading = useImport((s) => s.running);
  return { data, loading, error: undefined, refresh: refreshPersonal };
}

const refreshPersonal = () => syncNow(true);

/** Sessions (climbs grouped, plus stored sessions with their notes), newest first. */
export function useSessions(): SessionView[] {
  const items = useAscents((s) => s.items);
  const stored = useSessionRecords((s) => s.items);
  return useMemo(() => groupSessions(items, stored), [items, stored]);
}

/** Level points for every scoring send on the phone, by ascent id (see lib/level). */
export function useLevelPoints(): Map<string, number> {
  const items = useAscents((s) => s.items);
  return useMemo(() => scoreAscents(items), [items]);
}

/** Every record on the phone, newest first. */
export function useMyAscents(): LocalAscent[] {
  return useAscents((s) => s.items);
}

/** Profile stats for one discipline from the records; the global ranking is a linked gym app's. */
export function useStats(profile: Profile | undefined, type: ClimbType) {
  const items = useAscents((s) => s.items);
  return useMemo(() => ({ ...statsFromRecords(items, type), global_ranking: profile?.stats?.[type]?.global_ranking }), [items, profile, type]);
}

/** User's preferred display system per discipline. */
export function useDisplaySystem(type: ClimbType) {
  const profile = useProfile().data;
  const pref = usePrefs((s) => (type === 'BOULDER' ? s.boulderSystem : s.sportSystem));
  return (
    pref ??
    (type === 'BOULDER' ? profile?.boulder_ability_display_grade_system : profile?.sport_ability_display_grade_system) ??
    defaultSystem(type)
  );
}

/**
 * Until a linked gym app's history is on the phone, a route's progress also counts that
 * app's own per-route numbers (and only records not yet there, to avoid counting twice). Afterwards the records alone are the whole story.
 */
export function useServerProgress() {
  return usePersonal((s) => s.gymApp && !s.importedAt);
}

export function useLocalProgress() {
  const items = useAscents((s) => s.items);
  const server = useServerProgress();
  return useMemo(() => summariseLocal(server ? items.filter((a) => !a.gtId) : items), [items, server]);
}

export type Progress = { tries: number; sent: boolean; flash: boolean };

/** Merge a linked gym app's per-route progress (when `server`) with progress from records. */
export function mergeProgress(r: RouteLite, local?: { tries: number; sent: boolean; flash: boolean }, server = true): Progress {
  const myTries = server ? r.myTries : 0;
  const tries = myTries + (local?.tries ?? 0);
  const sent = (server && r.mySends > 0) || !!local?.sent;
  const flash = (server && r.myFlash) || (myTries === 0 && !!local?.flash);
  return { tries, sent, flash };
}
