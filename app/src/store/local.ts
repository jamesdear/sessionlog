import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { ClimbType } from '../api/types';
import { kv } from './kv';
import { OLD_GYM_APP } from './names';

const storage = createJSONStorage(() => ({
  getItem: (k) => kv.getString(k) ?? null,
  setItem: (k, v) => kv.set(k, v),
  removeItem: (k) => void kv.remove(k),
}));

// ── Preferences ────────────────────────────────────────────────────────────
/**
 * Which app this is, where a build has a second one to switch to (components/AppSwitch.tsx).
 * App.tsx runs one or the other; SessionLog as published has only ours.
 */
export type AppMode = 'ours' | 'other';

type Prefs = {
  mode: AppMode;
  setMode: (m: AppMode) => void;
  venueId: string | null;
  climbType: ClimbType;
  boulderSystem: string | null; // null → profile default
  sportSystem: string | null;
  projects: string[]; // route ids
  toggleProject: (id: string) => void;
  setVenue: (id: string, type?: ClimbType) => void;
  setClimbType: (t: ClimbType) => void;
  setSystem: (kind: 'boulder' | 'sport', id: string) => void;
};

export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      mode: 'ours',
      setMode: (mode) => set({ mode }),
      venueId: null,
      climbType: 'BOULDER',
      boulderSystem: null,
      sportSystem: null,
      projects: [],
      toggleProject: (id) => set((s) => ({ projects: s.projects.includes(id) ? s.projects.filter((x) => x !== id) : [...s.projects, id] })),
      setVenue: (venueId, type) => set((s) => ({ venueId, climbType: type ?? s.climbType })),
      setClimbType: (climbType) => set({ climbType }),
      setSystem: (kind, id) => set(kind === 'boulder' ? { boulderSystem: id } : { sportSystem: id }),
    }),
    {
      name: 'prefs',
      storage,
      version: 1,
      // 1: the second app's mode got a neutral name (store/names.ts)
      migrate: (old: any) => ({ ...old, mode: old?.mode === 'ours' || !old?.mode ? 'ours' : 'other' }) as any,
    },
  ),
);

export const useMode = () => usePrefs((s) => s.mode);

// ── Route filters (per session, not persisted) ─────────────────────────────
export type Progress = 'all' | 'todo' | 'sent' | 'tried';
/** Sent, unsent or tried counting only climbs from: ever, since the 1st of this month (a month's comp), or this session. */
export type Within = 'ever' | 'month' | 'session';
export type Sort = 'grade-asc' | 'grade-desc' | 'newest' | 'popular';
type Filters = {
  zone: string | null;
  map: string | null;
  circuit: string | null;
  view: 'map' | 'list';
  progress: Progress;
  within: Within;
  sort: Sort;
  minGi: number | null;
  maxGi: number | null;
  styles: string[];
  holds: string[];
  set: (p: Partial<Omit<Filters, 'set' | 'reset'>>) => void;
  reset: () => void;
};
const FILTER_DEFAULTS = {
  zone: null,
  map: null as string | null,
  circuit: null as string | null,
  progress: 'all' as Progress,
  within: 'ever' as Within,
  sort: 'grade-asc' as Sort,
  minGi: null,
  maxGi: null,
  styles: [] as string[],
  holds: [] as string[],
};
export const useFilters = create<Filters>()((set) => ({
  ...FILTER_DEFAULTS,
  view: 'map',
  set: (p) => set(p),
  // keeps the current view mode
  reset: () => set(FILTER_DEFAULTS),
}));


// ── Climb records: see records.ts ──────────────────────────────────────────
export { summariseLocal, useAscents } from './records';
export type { BackendId, LocalAscent, Outcome } from './records';

// ── Personal data backends ─────────────────────────────────────────────────
/** The app's own Google spreadsheet (personal/sheets.ts), reached as the signed-in account. */
export type SheetsConfig = {
  id: string;
  url: string;
  email: string | null;
  /** Sources written to the sheet, each to its own tab, by key (personal/sync.ts). Only ticked ones (true). */
  include?: Record<string, boolean>;
};

type Personal = {
  /** Whether a linked gym app (personal/gymApp.ts) holds your climbs too, where there is one. */
  gymApp: boolean;
  sheets: SheetsConfig | null;
  /** A sheet was connected through the old Apps Script route: ask to connect again. */
  sheetsReconnect: boolean;
  /** When the linked gym app's full history was last read into this phone (null = never). */
  importedAt: number | null;
  lastSync: Partial<Record<'gymApp' | 'sheets' | 'server', number>>;
  patch: (p: Partial<Omit<Personal, 'patch'>>) => void;
};

export const usePersonal = create<Personal>()(
  persist(
    (set) => ({
      gymApp: true,
      sheets: null,
      sheetsReconnect: false,
      importedAt: null,
      lastSync: {},
      patch: (p) => set(p),
    }),
    {
      name: 'personal',
      storage,
      version: 4,
      // v1 (0.3) had one datastore; v1 and v2 reached the sheet through an Apps Script web app,
      // which v3 replaces with Google sign-in; v4 renames the gym app's setting (store/names.ts)
      migrate: (old: any, version) => {
        if (version >= 3) {
          const { [OLD_GYM_APP]: was, ...rest } = old ?? {};
          const { [OLD_GYM_APP]: last, ...lastSync } = old?.lastSync ?? {};
          return { ...rest, gymApp: was ?? true, lastSync: { ...lastSync, gymApp: last } };
        }
        return {
          gymApp: version < 2 ? true : old?.[OLD_GYM_APP] ?? true,
          sheets: null,
          sheetsReconnect: !!(version < 2 ? old?.store?.kind === 'sheets' : old?.sheets),
          importedAt: old?.importedAt ?? null,
          lastSync: version < 2 ? {} : { gymApp: old?.lastSync?.[OLD_GYM_APP] },
        } as any;
      },
    },
  ),
);
