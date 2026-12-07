import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kv } from '../../store/kv';
import type { BleauEntry } from './model';

export type { BleauEntry };

/**
 * Fontainebleau ticks on this device, newest first. Logged elsewhere (bleau.info), so SessionLog
 * only keeps a copy: read in by a linked account where there is one, or from your own
 * database on the data server (serverSources.ts). They never go to the sheet as gym climbs, and
 * can't be double-logged.
 */
type State = {
  /** The linked bleau.info username (null: not linked here). */
  username: string | null;
  /** Every tick, newest first. */
  entries: BleauEntry[];
  lastSync: number | null;
  status: 'idle' | 'syncing' | 'error';
  error: string | null;
  /** While reading: how far along. */
  progress: { done: number; total: number } | null;
};

const storage = createJSONStorage(() => ({
  getItem: (k) => kv.getString(k) ?? null,
  setItem: (k, v) => kv.set(k, v),
  removeItem: (k) => void kv.remove(k),
}));

export const useBleau = create<State>()(
  persist(
    (): State => ({ username: null, entries: [], lastSync: null, status: 'idle', error: null, progress: null }),
    {
      name: 'bleau',
      storage,
      partialize: (s) => ({ username: s.username, entries: s.entries, lastSync: s.lastSync }) as State,
    },
  ),
);
