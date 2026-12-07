import { currentAccess } from '../../api/client';
import type { ApiKey } from './types';

/** API keys (server/api_keys.py), made and revoked with this sign-in, through the site's /session. */
export const keysHere = true;

async function call<T>(path: string, init: { method?: string; body?: object } = {}): Promise<T> {
  const res = await fetch(`/session/keys${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { Authorization: `Bearer ${await currentAccess()}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  }).catch(() => {
    throw new Error('Couldn’t reach SessionLog: are you online?');
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { detail?: string }).detail ?? `API keys: ${res.status}`);
  return json as T;
}

export const listKeys = async () => (await call<{ keys: ApiKey[] }>('')).keys;
export const makeKey = (name: string, scope: ApiKey['scope']) => call<ApiKey & { key: string }>('', { body: { name, scope } });
export const revokeKey = async (id: string) => void (await call(`/${id}`, { method: 'DELETE' }));
