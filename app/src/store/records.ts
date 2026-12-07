import { create } from 'zustand';
import type { RouteLite } from '../api/types';
import { pad } from '../lib/dates';
import { getJSON, kv, setJSON } from './kv';
import { OLD_GYM_APP } from './names';

/**
 * Personal climb records: the phone's copy of your logbook, which every screen reads.
 *
 * One record per logged entry (an attempt, top or flash, with its tries), the shape gym apps
 * log in, so it maps 1:1 onto other datastores:
 *   outcome  = flash | top | attempt
 *   tries    = attempts in the entry, including the send
 *   gtId     = the entry's id in a linked gym app, once it's there (personal/gymApp.ts)
 *
 * Backends (a linked gym app, Google Sheets, the data server) are replicas. Each has its own queue of changed
 * ids still to push; a change that arrives from one backend is queued for the others.
 * Records are stored in month buckets (`r:YYYY-MM`) so a new entry rewrites one small
 * bucket. Deletions leave tombstones (with the gtId) so they can be pushed too.
 * Conflicts between datastores are last-write-wins on `updatedAt`.
 */

export type Outcome = 'flash' | 'top' | 'attempt';
export type RouteSnap = Pick<RouteLite, 'id' | 'name' | 'color' | 'zone' | 'circuit' | 'type' | 'gi' | 'grade' | 'system'>;
export type BackendId = 'gymApp' | 'sheets' | 'server';
export const BACKENDS: BackendId[] = ['gymApp', 'sheets', 'server'];

export type LocalAscent = {
  id: string;
  ts: number;
  outcome: Outcome;
  tries: number;
  venueId: string;
  venueName: string;
  route: RouteSnap;
  /** Points the linked gym app gives it (null until known). */
  points?: number | null;
  /** The entry's id in the linked gym app, once it's there. */
  gtId?: string | null;
  /** Signature (success|count|ts) of what was last sent to / read from the linked gym app. */
  gtSig?: string | null;
  /** Set when sent to the linked gym app but its id there isn't known yet (linked on the next read). */
  gtPosted?: number | null;
  /** A send on a route already sent (false until known). */
  isRepeat?: boolean;
  // sport-only fields
  sportType?: string | null;
  restsCount?: number | null;
  segmentsCount?: number | null;
  notes?: string | null;
  updatedAt?: number;
  /** @deprecated pre-0.4 field: the second value meant imported. Use gtId. */
  source?: string;
};

/** A record or a deletion, as exchanged with backends. */
export type Change =
  | { id: string; updatedAt: number; deleted: true; gtId?: string | null }
  | (LocalAscent & { updatedAt: number; deleted?: false });

type Tomb = { at: number; gtId: string | null };

const IDX = 'r:index';
const TOMBS = 'r:tombs';
const dirtyKey = (b: BackendId) => `r:dirty:${b}`;

const byId = new Map<string, LocalAscent>();
const byGt = new Map<string, string>(); // gtId → id
let tombs: Record<string, Tomb> = {};
const dirty: Record<BackendId, Set<string>> = { gymApp: new Set(), sheets: new Set(), server: new Set() };

/** Backends that should receive local changes (set by the sync engine). */
let targets: () => BackendId[] = () => [];
export function setQueueTargets(fn: () => BackendId[]) {
  targets = fn;
}

export const monthOf = (ts: number) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
export const updatedOf = (a: LocalAscent) => a.updatedAt ?? a.ts;
export const success = (a: Pick<LocalAscent, 'outcome'>) => a.outcome !== 'attempt';
export const sigOf = (a: LocalAscent) => `${success(a)}|${a.tries}|${a.ts}`;

function index(a: LocalAscent) {
  byId.set(a.id, a);
  if (a.gtId) byGt.set(a.gtId, a.id);
}
function unindex(a: LocalAscent) {
  byId.delete(a.id);
  if (a.gtId && byGt.get(a.gtId) === a.id) byGt.delete(a.gtId);
}

function load() {
  const months = getJSON<string[]>(IDX);
  if (months) {
    for (const m of months)
      for (const a of getJSON<LocalAscent[]>(`r:${m}`) ?? []) {
        // 0.3 imports had id gt-<uuid> and no gtId
        if (!a.gtId && OLD_GYM_APP && a.source === OLD_GYM_APP && a.id.startsWith('gt-')) a.gtId = a.id.slice(3);
        index(a);
      }
    const t = getJSON<Record<string, Tomb | number>>(TOMBS) ?? {};
    for (const [id, v] of Object.entries(t)) tombs[id] = typeof v === 'number' ? { at: v, gtId: null } : v;
    for (const b of BACKENDS) dirty[b] = new Set(getJSON<string[]>(dirtyKey(b)) ?? []);
    // the gym app's queue, under its name from before Dec 2026 (store/names.ts)
    const oldQueue = OLD_GYM_APP ? getJSON<string[]>(`r:dirty:${OLD_GYM_APP}`) : undefined;
    if (oldQueue) {
      oldQueue.forEach((id) => dirty.gymApp.add(id));
      kv.remove(`r:dirty:${OLD_GYM_APP}`);
      saveDirty();
    }
    // 0.3 kept one queue, for the sheet
    const legacyDirty = getJSON<string[]>('r:dirty');
    if (legacyDirty) {
      legacyDirty.forEach((id) => dirty.sheets.add(id));
      kv.remove('r:dirty');
      saveDirty();
    }
    return;
  }
  // first run after 0.2: move the single-blob store into month buckets. These climbs
  // were never sent anywhere; they're not queued for the linked gym app automatically.
  const legacy = getJSON<{ state?: { items?: LocalAscent[] } }>('ascents')?.state?.items ?? [];
  for (const a of legacy) index({ ...a, updatedAt: a.ts });
  writeMonths(new Set(legacy.map((a) => monthOf(a.ts))));
  if (!getJSON(IDX)) setJSON(IDX, []);
  kv.remove('ascents');
}

function writeMonths(months: Set<string>) {
  if (!months.size) return;
  const buckets = new Map<string, LocalAscent[]>();
  for (const m of months) buckets.set(m, []);
  for (const a of byId.values()) buckets.get(monthOf(a.ts))?.push(a);
  const idx = new Set(getJSON<string[]>(IDX) ?? []);
  for (const [m, list] of buckets) {
    if (list.length) {
      setJSON(`r:${m}`, list);
      idx.add(m);
    } else {
      kv.remove(`r:${m}`);
      idx.delete(m);
    }
  }
  setJSON(IDX, [...idx].sort());
}

function saveDirty() {
  for (const b of BACKENDS) setJSON(dirtyKey(b), [...dirty[b]]);
}

function queue(id: string, except?: BackendId | null) {
  for (const b of targets()) if (b !== except) dirty[b].add(id);
}

const sorted = () => [...byId.values()].sort((a, b) => b.ts - a.ts);
const pendingCount = () => targets().reduce((n, b) => n + dirty[b].size, 0);
const newId = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

function commit(months: Set<string>, opts: { tombs?: boolean; notify?: boolean } = {}) {
  writeMonths(months);
  if (opts.tombs) setJSON(TOMBS, tombs);
  saveDirty();
  useAscents.setState({ items: sorted(), pending: pendingCount() });
  if (opts.notify) notify();
}

type Records = {
  /** Live records, newest first. */
  items: LocalAscent[];
  /** Changes waiting to be pushed to the enabled backends. */
  pending: number;
  add: (a: Omit<LocalAscent, 'id' | 'ts'> & { ts?: number }) => LocalAscent;
  remove: (id: string) => void;
};

load();

export const useAscents = create<Records>()((set) => ({
  items: sorted(),
  pending: 0,
  add: (a) => {
    const now = Date.now();
    const item: LocalAscent = { points: null, gtId: null, isRepeat: false, ...a, ts: a.ts ?? now, id: newId(), updatedAt: now };
    index(item);
    queue(item.id);
    writeMonths(new Set([monthOf(item.ts)]));
    saveDirty();
    set((s) => ({ items: s.items.length && item.ts < s.items[0].ts ? sorted() : [item, ...s.items], pending: pendingCount() }));
    notify();
    return item;
  },
  remove: (id) => {
    const a = byId.get(id);
    if (!a) return;
    unindex(a);
    tombs[id] = { at: Date.now(), gtId: a.gtId ?? null };
    queue(id);
    writeMonths(new Set([monthOf(a.ts)]));
    setJSON(TOMBS, tombs);
    saveDirty();
    set((s) => ({ items: s.items.filter((x) => x.id !== id), pending: pendingCount() }));
    notify();
  },
}));

// ── change listeners (the sync engine debounces a push on local changes) ────
const changeListeners = new Set<() => void>();
function notify() {
  changeListeners.forEach((f) => f());
}
export function onLocalChange(fn: () => void) {
  changeListeners.add(fn);
  return () => void changeListeners.delete(fn);
}

// ── operations used by backends and the sync engine ────────────────────────

export const getRecord = (id: string) => byId.get(id);
export const idForGt = (gtId: string) => byGt.get(gtId);
export const tombOf = (id: string) => tombs[id];

/**
 * Merge changes from `origin` (a backend, or null for a local import). Each accepted
 * change is queued for every enabled backend except the origin. A change only wins
 * if it's newer than what's here (or, with `onlyNew`, if nothing with that id or gtId
 * exists or was deleted here).
 */
export function mergeChanges(changes: Change[], opts: { origin: BackendId | null; onlyNew?: boolean }) {
  const months = new Set<string>();
  let n = 0;
  for (const c of changes) {
    const cur = byId.get(c.id);
    if (opts.onlyNew && (cur || tombs[c.id] || (c.gtId && byGt.has(c.gtId)))) continue;
    // the same linked-app climb under another id (e.g. the phone's copy, read from a sheet): one is enough
    if (!cur && c.gtId && byGt.has(c.gtId) && byGt.get(c.gtId) !== c.id) continue;
    const curUpdated = cur ? updatedOf(cur) : (tombs[c.id]?.at ?? -1);
    if (c.updatedAt <= curUpdated) continue;
    if (c.deleted) {
      if (!cur) continue;
      unindex(cur);
      tombs[c.id] = { at: c.updatedAt, gtId: cur.gtId ?? c.gtId ?? null };
      months.add(monthOf(cur.ts));
    } else {
      const { deleted: _d, ...rec } = c;
      if (cur) {
        unindex(cur);
        months.add(monthOf(cur.ts));
        // a datastore that doesn't know the linked-app id mustn't erase it
        if (!rec.gtId && cur.gtId) rec.gtId = cur.gtId;
        if (rec.gtSig === undefined) rec.gtSig = cur.gtSig;
      }
      index(rec);
      delete tombs[rec.id];
      months.add(monthOf(rec.ts));
    }
    queue(c.id, opts.origin);
    n++;
  }
  if (n) commit(months, { tombs: true, notify: opts.origin === null });
  return n;
}

/**
 * Update a record in place on behalf of a backend (e.g. the linked gym app assigned its gtId,
 * points or repeat flag). Queued for the other backends, not the one that sent it.
 */
export function patchRecord(id: string, patch: Partial<LocalAscent>, origin: BackendId) {
  const cur = byId.get(id);
  if (!cur) return;
  unindex(cur);
  const next = { ...cur, ...patch, updatedAt: Date.now() };
  index(next);
  queue(id, origin);
  commit(new Set([monthOf(cur.ts), monthOf(next.ts)]));
}

/** Remove a record because a backend deleted it there. */
export function deleteFromBackend(id: string, origin: BackendId) {
  const cur = byId.get(id);
  if (!cur) return;
  unindex(cur);
  tombs[id] = { at: Date.now(), gtId: cur.gtId ?? null };
  queue(id, origin);
  commit(new Set([monthOf(cur.ts)]), { tombs: true });
}

/** Changes queued for a backend, oldest first. */
export function pendingChanges(b: BackendId): Change[] {
  const out: Change[] = [];
  for (const id of dirty[b]) {
    const a = byId.get(id);
    if (a) out.push({ ...a, updatedAt: updatedOf(a) });
    else if (tombs[id]) out.push({ id, updatedAt: tombs[id].at, deleted: true, gtId: tombs[id].gtId });
    else dirty[b].delete(id);
  }
  return out.sort((x, y) => ('ts' in x ? x.ts : x.updatedAt) - ('ts' in y ? y.ts : y.updatedAt));
}

/** Mark pushed changes done for a backend, unless they changed again since. */
export function markPushed(b: BackendId, pushed: Change[]) {
  for (const c of pushed) {
    const a = byId.get(c.id);
    const now = a ? updatedOf(a) : tombs[c.id]?.at;
    if (now == null || now === c.updatedAt) dirty[b].delete(c.id);
  }
  saveDirty();
  useAscents.setState({ pending: pendingCount() });
}

/** Queue one record for one backend. */
export function enqueue(b: BackendId, id: string) {
  dirty[b].add(id);
  saveDirty();
  useAscents.setState({ pending: pendingCount() });
}

/** Drop a change from a backend's queue (it can't be applied there). */
export function unqueue(b: BackendId, id: string) {
  dirty[b].delete(id);
  saveDirty();
  useAscents.setState({ pending: pendingCount() });
}

/** Queue every record (optionally filtered) for one backend, e.g. a newly connected sheet. */
export function queueAll(b: BackendId, filter: (a: LocalAscent) => boolean = () => true, withDeletions = true) {
  for (const a of byId.values()) if (filter(a)) dirty[b].add(a.id);
  if (withDeletions) for (const id of Object.keys(tombs)) dirty[b].add(id);
  saveDirty();
  useAscents.setState({ pending: pendingCount() });
}

export function clearQueue(b: BackendId) {
  dirty[b].clear();
  saveDirty();
  useAscents.setState({ pending: pendingCount() });
}

export const queued = (b: BackendId) => dirty[b].size;

/** Recompute the pending count after the set of enabled backends changes. */
export function refreshPending() {
  useAscents.setState({ pending: pendingCount() });
}

export function recordCounts() {
  let linked = 0;
  let phoneOnly = 0;
  for (const a of byId.values()) {
    if (a.gtId) linked++;
    else if (!a.gtPosted) phoneOnly++; // posted, its entry not found yet: not phone-only
  }
  return { total: byId.size, onGymApp: linked, phoneOnly };
}

/** Records with a linked-app id, grouped by local date: used to spot deletions there. */
export function linkedOn(date: string) {
  const out: LocalAscent[] = [];
  for (const a of byId.values()) {
    if (!a.gtId) continue;
    const d = new Date(a.ts);
    if (`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` === date) out.push(a);
  }
  return out;
}

export const isQueued = (b: BackendId, id: string) => dirty[b].has(id);

/** Per-route progress from records. */
export function summariseLocal(items: LocalAscent[]) {
  const by = new Map<string, { tries: number; sent: boolean; flash: boolean; last: number }>();
  // items are newest-first; iterate oldest-first so "flash" means first-ever entry
  for (let i = items.length - 1; i >= 0; i--) {
    const a = items[i];
    const cur = by.get(a.route.id) ?? { tries: 0, sent: false, flash: false, last: 0 };
    if (a.outcome === 'flash' && cur.tries === 0) cur.flash = true;
    cur.tries += a.tries;
    cur.sent ||= a.outcome !== 'attempt';
    cur.last = Math.max(cur.last, a.ts);
    by.set(a.route.id, cur);
  }
  return by;
}
