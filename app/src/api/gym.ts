import { ApiError } from './client';
import { dataAuth } from './dataAuth';
import { DATA_URL } from './secrets';

/**
 * Gym data on the phone (a venue's page, routes, zones, the grade table, floor plans), from the
 * data server's shared copy (server/gym.py), as on the web (gym.web.ts).
 */
async function get(path: string): Promise<Response> {
  if (!DATA_URL) throw new ApiError(503, 'No data server set up (api/secrets.ts)');
  const res = await fetch(`${DATA_URL}/gym${path}`, { headers: { Authorization: await dataAuth() } });
  if (!res.ok) throw new ApiError(res.status, `gym data ${res.status}`);
  return res;
}

export const gymGet = async <T>(path: string): Promise<T> => (await (await get(path)).json()) as T;

export const gymMapSvg = async (mapId: string): Promise<string> => (await get(`/maps/${mapId}.svg`)).text();
