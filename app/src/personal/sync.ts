import { AppState } from 'react-native';
import { create } from 'zustand';
import { usePersonal } from '../store/local';
import { hangs } from '../store/hangs';
import { kv } from '../store/kv';
import { sessions } from '../store/sessions';
import { training } from '../store/training';
import { type BackendId, markPushed, onLocalChange, pendingChanges, queueAll, refreshPending, setQueueTargets } from '../store/records';
import { hasGymApp } from '../api/client';
import { importHistory, pullRecent, pushGymApp } from './gymApp';
import { serverAvailable, syncServer } from './server';
import { accessToken } from './google';
import { TABLES, TABLE_IDS, apply, googleSheets, type Grid, type Table, type TableId, toHangRow, toRow, toSessionRow, toTrainingRow } from './sheets';

/**
 * Sync engine. The phone's record store is what every screen reads (instant, offline).
 * A linked gym app, where a build has one (personal/gymApp.ts), is two-way: queued local changes
 * are pushed, then its changes are pulled and merged (and queued for the sheet). The Google Sheet is write-only: an export, never read
 * back (see syncSheets).
 *
 * Sessions (store/sessions.ts), training sets (store/training.ts) and hangboard sets from before
 * training (store/hangs.ts) sync the same way, to the sheet and the server.
 *
 * The person's own database on the data server (personal/server.ts, DATA.md) is on whenever
 * there's a data server: everything goes there, and sessions and
 * hangboard sets come back from the person's other devices.
 *
 * The gym app runs first so its ids reach the sheet and the server in the same pass.
 * Runs after local changes (debounced), when the app comes to the foreground, and on demand.
 */

type BackendStatus = { status: 'idle' | 'syncing' | 'error'; error: string | null };
type SyncState = Record<BackendId, BackendStatus>;
const IDLE: BackendStatus = { status: 'idle', error: null };
export const useSync = create<SyncState>()(() => ({ gymApp: IDLE, sheets: IDLE, server: IDLE }));
const setStatus = (b: BackendId, s: Partial<BackendStatus>) => useSync.setState((st) => ({ [b]: { ...st[b], ...s } }) as Partial<SyncState>);

/** Backends currently switched on. */
export function enabledBackends(): BackendId[] {
  const p = usePersonal.getState();
  const out: BackendId[] = [];
  if (p.gymApp && hasGymApp()) out.push('gymApp');
  if (p.sheets) out.push('sheets');
  if (serverAvailable()) out.push('server');
  return out;
}

/** Row fingerprints kept by the old two-way sync: cleared when a sheet is disconnected. */
export const forgetSeen = (id: string) => kv.remove(`sheets:seen:${id}`);

/**
 * A source mirrored whole into its own tab of the sheet (bleau.info, The Topo, MoonBoard):
 * read-only data with no change log, so its tab is rewritten when its rows change. The app
 * that has the source registers it (the engine doesn't know them).
 */
export type SheetMirror = Table & {
  key: string;
  label: string;
  /** The tab's rows, in `cols` order. */
  rows: () => Grid;
  /** Calls back when the source's data changes; returns an unsubscribe. */
  subscribe: (fn: () => void) => () => void;
};
const mirrors: SheetMirror[] = [];
export const sheetMirrors = () => mirrors;
export function addSheetMirror(m: SheetMirror) {
  if (mirrors.some((x) => x.key === m.key)) return;
  mirrors.push(m);
  m.subscribe(() => schedule());
}

/** What the app's own tables are called in the sheet's source list. */
export const CORE_SOURCES: { key: TableId; label: string }[] = [
  { key: 'climbs', label: 'Gym climbs' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'training', label: 'Training' },
];

/**
 * Whether a source (a table or a mirror's key) goes to the sheet: only once it's ticked. A sheet
 * linked before there was a choice (no `include`) keeps getting the app's own tables.
 */
export const sheetIncludes = (key: string) => {
  const inc = usePersonal.getState().sheets?.include;
  // a sheet that took the hangboard takes training, which replaced it
  if (inc && key === 'training' && inc.training === undefined) return inc.hangs === true;
  return inc ? inc[key] === true : TABLE_IDS.includes(key as TableId);
};

/** Tick or untick a source. Ticking it again writes all of it. */
export function setSheetInclude(key: string, on: boolean) {
  const p = usePersonal.getState();
  if (!p.sheets) return;
  const was = p.sheets.include ?? Object.fromEntries(TABLE_IDS.map((k) => [k, true])); // linked before the choice
  p.patch({ sheets: { ...p.sheets, include: { ...was, [key]: on } } });
  if (on) {
    if (key === 'climbs') queueAll('sheets');
    else if (key === 'sessions') sessions.queueAll('sheets');
    else if (key === 'hangs') hangs.queueAll('sheets');
    else if (key === 'training') training.queueAll('sheets');
    else kv.remove(mirrorKey(p.sheets.id, key));
    void syncNow();
  }
}

const mirrorKey = (sheet: string, key: string) => `sheets:mirror:${sheet}:${key}`;
/** A short fingerprint of a tab's rows, to skip rewriting it when nothing changed. */
function fingerprint(rows: Grid) {
  const t = JSON.stringify(rows);
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0;
  return `${rows.length}:${h}`;
}

/**
 * One pass with the Google Sheet, which is write-only: an export of the app's records for
 * reading in Sheets, never a source. Nothing in it comes back into the app (hand edits,
 * another device's rows): reading it as a source let one device take another's rows for new
 * climbs and send them on again. Each ticked source has its own tab. The app's
 * tables are read only to find which row is which; their queued changes are written into
 * their rows. A mirrored source's tab is rewritten whole when its rows change.
 * Hand edits stay until the app next changes that record.
 */
async function syncSheets() {
  const cfg = usePersonal.getState().sheets;
  if (!cfg) return;
  const g = googleSheets(accessToken);
  const ids = TABLE_IDS.filter(sheetIncludes);
  const snap = await g.read(cfg.id, ids);
  const now = Date.now();

  // an unticked table's changes are dropped (ticking it again queues everything)
  const pending = pendingChanges('sheets');
  const sp = sessions.pending('sheets');
  const hp = hangs.pending('sheets');
  const tp = training.pending('sheets');
  const changed: Partial<Record<TableId, Set<number>>> = {};
  if (snap.rows.climbs) changed.climbs = apply(TABLES.climbs, snap.rows.climbs, pending.map(toRow), now);
  if (snap.rows.sessions) changed.sessions = apply(TABLES.sessions, snap.rows.sessions, sp.map(toSessionRow), now);
  if (snap.rows.hangs) changed.hangs = apply(TABLES.hangs, snap.rows.hangs, hp.map(toHangRow), now);
  if (snap.rows.training) changed.training = apply(TABLES.training, snap.rows.training, tp.map(toTrainingRow), now);
  await g.write(cfg.id, snap, changed);
  markPushed('sheets', pending);
  sessions.markPushed('sheets', sp);
  hangs.markPushed('sheets', hp);
  training.markPushed('sheets', tp);

  for (const m of mirrors) {
    if (!sheetIncludes(m.key)) continue;
    const rows = m.rows();
    const fp = fingerprint(rows);
    if (kv.getString(mirrorKey(cfg.id, m.key)) === fp) continue;
    await g.replaceTab(cfg.id, m, rows);
    kv.set(mirrorKey(cfg.id, m.key), fp);
  }

  const p = usePersonal.getState();
  p.patch({ sheets: p.sheets && { ...p.sheets, url: snap.url || p.sheets.url }, lastSync: { ...p.lastSync, sheets: Date.now() } });
}

async function syncGymApp(force: boolean) {
  const failed = await pushGymApp();
  if (!usePersonal.getState().importedAt) await importHistory();
  else await pullRecent(force);
  if (failed.length) throw new Error(`${failed.length} climb${failed.length === 1 ? '' : 's'} couldn't be sent: ${failed[0]}`);
}

let running: Promise<void> | null = null;
let again = false;

export function syncNow(force = false): Promise<void> {
  if (running) {
    again = true; // a change arrived mid-sync: run once more afterwards
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        for (const b of enabledBackends()) {
          setStatus(b, { status: 'syncing', error: null });
          try {
            if (b === 'gymApp') await syncGymApp(force);
            else if (b === 'sheets') await syncSheets();
            else {
              await syncServer();
              const p = usePersonal.getState();
              p.patch({ lastSync: { ...p.lastSync, server: Date.now() } });
            }
            setStatus(b, { status: 'idle', error: null });
          } catch (e) {
            setStatus(b, { status: 'error', error: (e as Error).message });
          }
        }
        force = false;
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

/** A sheet was just connected: write everything to it. */
export function startSheetSync() {
  const cfg = usePersonal.getState().sheets;
  if (cfg) for (const m of mirrors) kv.remove(mirrorKey(cfg.id, m.key));
  queueAll('sheets');
  sessions.queueAll('sheets');
  hangs.queueAll('sheets');
  training.queueAll('sheets');
  return syncNow();
}

let started = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Sync shortly (changes come in bursts). */
function schedule() {
  if (!started || !enabledBackends().length) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 2000);
}

/** Wire up background sync. Call once at startup. */
export function startSyncEngine() {
  if (started) return;
  started = true;
  setQueueTargets(enabledBackends);
  sessions.setTargets(enabledBackends);
  hangs.setTargets(enabledBackends);
  training.setTargets(enabledBackends);
  refreshPending();
  sessions.refreshPending();
  hangs.refreshPending();
  training.refreshPending();
  usePersonal.subscribe(() => {
    refreshPending();
    sessions.refreshPending();
    hangs.refreshPending();
    training.refreshPending();
  });
  const later = schedule;
  onLocalChange(later);
  sessions.onLocalChange(later);
  hangs.onLocalChange(later);
  training.onLocalChange(later);
  AppState.addEventListener('change', (s) => {
    if (s === 'active') void syncNow();
  });
}
