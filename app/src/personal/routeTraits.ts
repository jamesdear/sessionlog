import { useSyncExternalStore } from 'react';
import { dataAuth, hasDataServer } from '../api/dataAuth';
import { DATA_URL } from '../api/secrets';
import type { RouteTraits } from '../lib/flash';
import { getJSON, setJSON } from '../store/kv';

/**
 * Route traits (gym tags and climbers' trait votes) for the routes in my logbook, for the
 * stats page's wall-angle split:
 *
 *   1. the phone keeps its own copy (MMKV, one blob);
 *   2. routes it lacks are looked up on the data server (server/app.py).
 *
 * Without a data server (api/dataAuth) there are none.
 */

export type StoredTraits = RouteTraits & { status: string | null; venue: string | null; fetchedAt: number };

const KEY = 'rt:all';

let all: Record<string, StoredTraits> = getJSON(KEY) ?? {};
let snapshot = new Map(Object.entries(all));
const listeners = new Set<() => void>();
type Progress = { running: boolean; done: number; total: number; error?: string };
let progress: Progress = { running: false, done: 0, total: 0 };

function emit() {
  snapshot = new Map(Object.entries(all));
  listeners.forEach((f) => f());
}
function setProgress(p: Partial<Progress>) {
  progress = { ...progress, ...p };
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** Every route's traits on the phone, by route id. */
export function useRouteTraits(): Map<string, StoredTraits> {
  return useSyncExternalStore(subscribe, () => snapshot);
}

export function useRouteTraitsProgress(): Progress {
  return useSyncExternalStore(subscribe, () => progress);
}

const nonZero = (d: Record<string, number> | undefined) => Object.fromEntries(Object.entries(d ?? {}).filter(([, n]) => n > 0));

/** A route record, cut down to what the stats page needs. */
export function traitsOf(r: any, fetchedAt = Date.now()): StoredTraits {
  const c = r.traits_votes?.counts ?? {};
  return {
    id: r.uuid,
    style: r.style ?? null,
    styles: r.styles ?? [],
    holds: r.holds ?? [],
    skills: r.skills ?? [],
    votes: { styles: nonZero(c.styles), holds: nonZero(c.holds), skills: nonZero(c.skills) },
    status: r.status ?? null,
    venue: typeof r.venue === 'string' ? r.venue : (r.venue?.uuid ?? null),
    fetchedAt,
  };
}

async function server<T>(method: 'POST' | 'PUT', path: string, body: unknown): Promise<T> {
  const res = await fetch(`${DATA_URL.replace(/\/$/, '')}${path}`, {
    method,
    headers: { Authorization: await dataAuth(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`data server ${res.status}`);
  return res.json();
}

const hasServer = hasDataServer;
let running: Promise<void> | null = null;

/** Make sure the phone has traits for these routes. Safe to call often: one run at a time. */
export function syncRouteTraits(routeIds: string[]): Promise<void> {
  if (!running) running = run([...new Set(routeIds)]).finally(() => (running = null));
  return running;
}

async function run(ids: string[]) {
  const save = () => {
    setJSON(KEY, all);
    emit();
  };
  try {
    // 2. what the server already has
    let missing = ids.filter((id) => !all[id]);
    if (missing.length && hasServer()) {
      for (let i = 0; i < missing.length; i += 1000) {
        const r = await server<{ routes: StoredTraits[] }>('POST', '/routes/lookup', { ids: missing.slice(i, i + 1000) });
        for (const t of r.routes) if (!all[t.id] || t.fetchedAt > all[t.id].fetchedAt) all[t.id] = t;
      }
      save();
    }
  } catch (e) {
    setProgress({ error: e instanceof Error ? e.message : String(e) });
  } finally {
    setProgress({ running: false });
  }
}
