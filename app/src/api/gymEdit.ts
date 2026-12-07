import type { ApiRoute, ClimbType, Venue, Zone } from './types';
import { currentAccess } from './client';
import { dataAuth } from './dataAuth';
import { DATA_URL } from './secrets';
import { fetchKey } from '../store/cache';
import { fetchRoutes, fetchVenues, fetchZones } from '../data/hooks';
import { gymGet } from './gym';

/**
 * Building a gym: making one, adding and taking down its routes and zones, its history and
 * undo, and claiming it for the gym (server/gyms.py). Every change is the climber's own, signed
 * in; after one, the screens showing that gym read it again.
 */

export class GymError extends Error {}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (!DATA_URL) throw new GymError('No data server set up.');
  const res = await fetch(`${DATA_URL.replace(/\/$/, '')}/gym${path}`, {
    method,
    headers: {
      Authorization: await dataAuth(),
      // the phone says who it is itself; on the web the site does (web/Caddyfile)
      'X-Login': `Bearer ${await currentAccess()}`,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const detail = await res
      .json()
      .then((j) => (typeof j?.detail === 'string' ? j.detail : null))
      .catch(() => null);
    if (res.status === 401 || res.status === 403) throw new GymError('Sign in to change gyms.');
    throw new GymError(detail ? detail[0].toUpperCase() + detail.slice(1) : `That didn’t work (${res.status}).`);
  }
  return res.json() as Promise<T>;
}

export type GymFields = {
  name?: string;
  city?: string | null;
  country?: string | null;
  description?: string | null;
  boulder_grade_system?: 'HUECO' | 'FONT';
  sport_grade_system?: string;
  climb_types?: ClimbType[];
};

export type RouteFields = {
  name?: string | null;
  colors?: string;
  zone?: string | null;
  circuit?: string | null;
  climb_type?: ClimbType;
  grade_value?: string | null;
  description?: string | null;
  status?: 'ACTIVE' | 'STRIPPED';
};

export type Edit = {
  seq: number;
  at: number;
  by: 'gym' | 'climber';
  mine: boolean;
  kind: 'gym' | 'zone' | 'route' | 'map';
  id: string;
  before: Record<string, any> | null;
  after: Record<string, any>;
  undoes: number | null;
};

/** Read a gym's lists again, so every screen showing them catches up. */
export async function refreshGym(venueId: string) {
  await Promise.all([
    fetchKey('venues', fetchVenues),
    fetchKey(`venue:${venueId}`, () => gymGet(`/venues/${venueId}`)),
    fetchKey(`zones:${venueId}`, () => fetchZones(venueId)),
    fetchKey(`routes:${venueId}:BOULDER`, () => fetchRoutes(venueId, 'BOULDER')),
    fetchKey(`routes:${venueId}:SPORT`, () => fetchRoutes(venueId, 'SPORT')),
  ]).catch(() => {});
}

export async function createGym(f: GymFields & { name: string }): Promise<Venue> {
  const v = await send<Venue>('POST', '/venues', f);
  await fetchKey('venues', fetchVenues).catch(() => {});
  return v;
}

export async function editGym(venueId: string, f: GymFields) {
  await send('PATCH', `/venues/${venueId}`, f);
  await refreshGym(venueId);
}

export async function addZone(venueId: string, name: string, climb_type: ClimbType): Promise<Zone> {
  const z = await send<Zone>('POST', `/venues/${venueId}/zones`, { name, climb_type });
  await fetchKey(`zones:${venueId}`, () => fetchZones(venueId)).catch(() => {});
  return z;
}

export async function addRoute(venueId: string, f: RouteFields): Promise<ApiRoute> {
  const r = await send<ApiRoute>('POST', `/venues/${venueId}/routes`, f);
  void refreshGym(venueId);
  return r;
}

export async function editRoute(venueId: string, routeId: string, f: RouteFields) {
  await send('PATCH', `/routes/${routeId}`, f);
  void refreshGym(venueId);
}

export const gymHistory = (venueId: string, before?: number) =>
  send<{ edits: Edit[] }>('GET', `/venues/${venueId}/history${before ? `?before=${before}` : ''}`).then((r) => r.edits);

export async function undoEdit(venueId: string, seq: number) {
  await send('POST', `/edits/${seq}/undo`);
  await refreshGym(venueId);
}

export const claimGym = (venueId: string, note: string) => send<{ ok: boolean; already?: boolean }>('POST', `/venues/${venueId}/claim`, { note });
