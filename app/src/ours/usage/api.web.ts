import { dataAuth } from '../../api/dataAuth';
import type { Usage } from './types';

/** Who uses sessionlog.io, from our server (server/usage.py). Null unless I'm an admin. */
export async function fetchUsage(): Promise<Usage | null> {
  const res = await fetch('/data/usage', { headers: { Authorization: await dataAuth() } });
  if (res.status === 403 || res.status === 401) return null;
  if (!res.ok) throw new Error(`Site activity: ${res.status}`);
  return (await res.json()) as Usage;
}
