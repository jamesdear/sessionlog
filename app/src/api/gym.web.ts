import { ApiError } from './client';
import { dataAuth } from './dataAuth';

/**
 * Shared gym data on the web, from the data server (server/gym.py): gyms climbers built there,
 * one copy for everyone. Paths are as under /data/gym.
 */
async function get(path: string): Promise<Response> {
  const res = await fetch(`/data/gym${path}`, { headers: { Authorization: await dataAuth() } });
  if (!res.ok) throw new ApiError(res.status, `gym data ${res.status}`);
  return res;
}

export const gymGet = async <T>(path: string): Promise<T> => (await (await get(path)).json()) as T;

export const gymMapSvg = async (mapId: string): Promise<string> => (await get(`/maps/${mapId}.svg`)).text();
