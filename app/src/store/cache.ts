import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { getJSON, kv, setJSON } from './kv';

/**
 * Tiny stale-while-revalidate cache.
 * - memory first, then MMKV (synchronous) → cached data renders on the first frame
 * - background revalidation when older than maxAge
 * - in-flight requests are de-duplicated per key
 */
export type Entry<T> = { data?: T; ts: number; loading: boolean; error?: Error };

const EMPTY: Entry<any> = Object.freeze({ ts: 0, loading: false });
const mem = new Map<string, Entry<any>>();
const listeners = new Map<string, Set<() => void>>();
const inflight = new Map<string, Promise<any>>();
const PREFIX = 'c:';

function read<T>(key: string): Entry<T> {
  let e = mem.get(key);
  if (!e) {
    const stored = getJSON<{ d: T; ts: number }>(PREFIX + key);
    e = stored ? { data: stored.d, ts: stored.ts, loading: false } : { ts: 0, loading: false };
    mem.set(key, e);
  }
  return e;
}

function write<T>(key: string, patch: Partial<Entry<T>>) {
  mem.set(key, { ...read<T>(key), ...patch });
  listeners.get(key)?.forEach((f) => f());
}

export function peek<T>(key: string): T | undefined {
  return read<T>(key).data;
}

export function put<T>(key: string, data: T, persist = true) {
  const ts = Date.now();
  write<T>(key, { data, ts, loading: false, error: undefined });
  if (persist) setJSON(PREFIX + key, { d: data, ts });
}

export function fetchKey<T>(key: string, fetcher: () => Promise<T>, persist = true): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing;
  write<T>(key, { loading: true });
  const p = fetcher()
    .then((d) => {
      put(key, d, persist);
      return d;
    })
    .catch((error: Error) => {
      write<T>(key, { loading: false, error });
      throw error;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function clearCache() {
  mem.clear();
  for (const k of kv.getAllKeys()) if (k.startsWith(PREFIX)) kv.remove(k);
  listeners.forEach((set) => set.forEach((f) => f()));
}

const noop = () => {};

type Opts = { maxAge?: number; persist?: boolean };

export function useCached<T>(key: string | null, fetcher: () => Promise<T>, opts: Opts = {}) {
  const { maxAge = 5 * 60_000, persist = true } = opts;
  const fetcherRef = useRef(fetcher);
  // the latest fetcher, kept after each render (not during it) for the fetches below
  useLayoutEffect(() => {
    fetcherRef.current = fetcher;
  });

  const subscribe = useCallback(
    (cb: () => void) => {
      if (!key) return () => {};
      let set = listeners.get(key);
      if (!set) listeners.set(key, (set = new Set()));
      set.add(cb);
      return () => void set!.delete(cb);
    },
    [key],
  );
  const snap = useSyncExternalStore(subscribe, () => (key ? read<T>(key) : (EMPTY as Entry<T>)));

  useEffect(() => {
    if (!key) return;
    const e = read<T>(key);
    if (Date.now() - e.ts > maxAge) fetchKey(key, () => fetcherRef.current(), persist).catch(() => {});
  }, [key, maxAge, persist]);

  const refresh = useCallback(
    (): Promise<void> => (key ? fetchKey(key, () => fetcherRef.current(), persist).then(noop, noop) : Promise.resolve()),
    [key, persist],
  );

  return { data: snap.data, loading: snap.loading, error: snap.error, refresh };
}
