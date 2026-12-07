import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kv } from '../../store/kv';
import type { EightaEntry } from './model';

export type { EightaEntry };

/**
 * 8a.nu ticks on this device, newest first: a copy (they're logged on 8a.nu), read in by a
 * linked account where there is one, or from your own database on the data server.
 */
type State = {
  /** The linked 8a.nu username (null: not linked here). */
  username: string | null;
  /** Every tick, newest first. */
  entries: EightaEntry[];
  lastSync: number | null;
  status: 'idle' | 'syncing' | 'error';
  error: string | null;
};

const storage = createJSONStorage(() => ({
  getItem: (k) => kv.getString(k) ?? null,
  setItem: (k, v) => kv.set(k, v),
  removeItem: (k) => void kv.remove(k),
}));

export const useEighta = create<State>()(
  persist((): State => ({ username: null, entries: [], lastSync: null, status: 'idle', error: null }), {
    name: 'eighta',
    storage,
    partialize: (s) => ({ username: s.username, entries: s.entries, lastSync: s.lastSync }) as State,
  }),
);
