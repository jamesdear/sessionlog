import { create } from 'zustand';
import { getJSON, kv, setJSON } from './kv';
import type { BackendId } from './records';

/**
 * A replicated collection of records on the phone, synced to backends: the same scheme
 * as the climb records (records.ts) without the gym-app specifics.
 *
 *   - records are stored in buckets (`{prefix}:{bucket}`, e.g. one per month) so a change
 *     rewrites one small bucket; `{prefix}:index` lists the buckets
 *   - deletions leave tombstones (`{prefix}:tombs`) so they can be pushed too
 *   - each backend has a queue of changed ids still to push (`{prefix}:dirty:{backend}`);
 *     a change that arrives from one backend is queued for the others
 *   - conflicts are last-write-wins on `updatedAt`
 */

export type Rec = { id: string; updatedAt: number };
export type CollChange<T extends Rec> = { id: string; updatedAt: number; deleted: true } | (T & { deleted?: false });

export type Collection<T extends Rec> = ReturnType<typeof createCollection<T>>;

export function createCollection<T extends Rec>(opts: {
  prefix: string;
  /** Bucket a record is stored in. */
  bucketOf: (r: T) => string;
  /** Order of `items` (default: newest updatedAt first). */
  compare?: (a: T, b: T) => number;
  /** Backends this collection can be stored in (others never get its changes). */
  backends: BackendId[];
}) {
  const { prefix, bucketOf, backends } = opts;
  const compare = opts.compare ?? ((a: T, b: T) => b.updatedAt - a.updatedAt);
  const IDX = `${prefix}:index`;
  const TOMBS = `${prefix}:tombs`;
  const dirtyKey = (b: BackendId) => `${prefix}:dirty:${b}`;

  const byId = new Map<string, T>();
  let tombs: Record<string, number> = {};
  const dirty = Object.fromEntries(backends.map((b) => [b, new Set<string>()])) as Record<BackendId, Set<string>>;
  let targets: () => BackendId[] = () => [];

  // ── persistence ──
  for (const bucket of getJSON<string[]>(IDX) ?? []) for (const r of getJSON<T[]>(`${prefix}:${bucket}`) ?? []) byId.set(r.id, r);
  tombs = getJSON<Record<string, number>>(TOMBS) ?? {};
  for (const b of backends) dirty[b] = new Set(getJSON<string[]>(dirtyKey(b)) ?? []);

  function writeBuckets(buckets: Set<string>) {
    if (!buckets.size) return;
    const lists = new Map<string, T[]>();
    for (const k of buckets) lists.set(k, []);
    for (const r of byId.values()) lists.get(bucketOf(r))?.push(r);
    const idx = new Set(getJSON<string[]>(IDX) ?? []);
    for (const [k, list] of lists) {
      if (list.length) {
        setJSON(`${prefix}:${k}`, list);
        idx.add(k);
      } else {
        kv.remove(`${prefix}:${k}`);
        idx.delete(k);
      }
    }
    setJSON(IDX, [...idx].sort());
  }
  const saveDirty = () => backends.forEach((b) => setJSON(dirtyKey(b), [...dirty[b]]));
  const queue = (id: string, except?: BackendId | null) => {
    for (const b of targets()) if (b !== except && dirty[b]) dirty[b].add(id);
  };
  const sorted = () => [...byId.values()].sort(compare);
  const pendingCount = () => targets().reduce((n, b) => n + (dirty[b]?.size ?? 0), 0);

  const useStore = create<{ items: T[]; pending: number }>()(() => ({ items: sorted(), pending: 0 }));
  const listeners = new Set<() => void>();

  function commit(buckets: Set<string>, opts: { tombs?: boolean; notify?: boolean } = {}) {
    writeBuckets(buckets);
    if (opts.tombs) setJSON(TOMBS, tombs);
    saveDirty();
    useStore.setState({ items: sorted(), pending: pendingCount() });
    if (opts.notify) listeners.forEach((f) => f());
  }

  return {
    useStore,
    get: (id: string) => byId.get(id),
    all: () => useStore.getState().items,

    /** Backends that should receive local changes (set by the sync engine). */
    setTargets(fn: () => BackendId[]) {
      targets = () => fn().filter((b) => backends.includes(b));
    },
    onLocalChange(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },

    /** Create or replace a record locally (updatedAt is stamped). */
    put(r: Omit<T, 'updatedAt'>): T {
      const prev = byId.get(r.id);
      const next = { ...r, updatedAt: Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1) } as T;
      byId.set(next.id, next);
      delete tombs[next.id];
      queue(next.id);
      commit(new Set([bucketOf(next), ...(prev ? [bucketOf(prev)] : [])]), { tombs: true, notify: true });
      return next;
    },

    remove(id: string) {
      const prev = byId.get(id);
      if (!prev) return;
      byId.delete(id);
      tombs[id] = Math.max(Date.now(), prev.updatedAt + 1);
      queue(id);
      commit(new Set([bucketOf(prev)]), { tombs: true, notify: true });
    },

    /**
     * Merge changes from `origin` (a backend, or null for a local import). A change wins
     * only if it's newer than what's here; accepted changes are queued for the other
     * backends.
     */
    merge(changes: CollChange<T>[], origin: BackendId | null) {
      const buckets = new Set<string>();
      let n = 0;
      for (const c of changes) {
        const cur = byId.get(c.id);
        if (c.updatedAt <= (cur ? cur.updatedAt : (tombs[c.id] ?? -1))) continue;
        if (c.deleted) {
          if (!cur) continue;
          byId.delete(c.id);
          tombs[c.id] = c.updatedAt;
          buckets.add(bucketOf(cur));
        } else {
          const { deleted: _d, ...rec } = c;
          if (cur) buckets.add(bucketOf(cur));
          byId.set(rec.id, rec as unknown as T);
          delete tombs[rec.id];
          buckets.add(bucketOf(rec as unknown as T));
        }
        queue(c.id, origin);
        n++;
      }
      if (n) commit(buckets, { tombs: true, notify: origin === null });
      return n;
    },

    /** Changes queued for a backend. */
    pending(b: BackendId): CollChange<T>[] {
      const out: CollChange<T>[] = [];
      for (const id of dirty[b] ?? []) {
        const r = byId.get(id);
        if (r) out.push(r);
        else if (tombs[id] != null) out.push({ id, updatedAt: tombs[id], deleted: true });
        else dirty[b].delete(id);
      }
      return out.sort((x, y) => x.updatedAt - y.updatedAt);
    },

    /** Mark pushed changes done for a backend, unless they changed again since. */
    markPushed(b: BackendId, pushed: CollChange<T>[]) {
      for (const c of pushed) {
        const now = byId.get(c.id)?.updatedAt ?? tombs[c.id];
        if (now == null || now === c.updatedAt) dirty[b]?.delete(c.id);
      }
      saveDirty();
      useStore.setState({ pending: pendingCount() });
    },

    /** Queue everything for one backend, e.g. a newly connected sheet. */
    queueAll(b: BackendId) {
      if (!dirty[b]) return;
      for (const id of byId.keys()) dirty[b].add(id);
      for (const id of Object.keys(tombs)) dirty[b].add(id);
      saveDirty();
      useStore.setState({ pending: pendingCount() });
    },

    /**
     * Forget every record and queue on this device, without telling any backend: for taking
     * the server's copy instead of this one (personal/server.ts, after a restore).
     */
    reset() {
      for (const k of getJSON<string[]>(IDX) ?? []) kv.remove(`${prefix}:${k}`);
      setJSON(IDX, []);
      byId.clear();
      tombs = {};
      setJSON(TOMBS, tombs);
      for (const b of backends) dirty[b]?.clear();
      saveDirty();
      useStore.setState({ items: [], pending: pendingCount() });
    },

    clearQueue(b: BackendId) {
      dirty[b]?.clear();
      saveDirty();
      useStore.setState({ pending: pendingCount() });
    },

    queued: (b: BackendId) => dirty[b]?.size ?? 0,
    refreshPending: () => useStore.setState({ pending: pendingCount() }),
  };
}
