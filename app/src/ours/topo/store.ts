import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { kv } from '../../store/kv';
import type { TopoEntry } from './model';

export type { TopoEntry };

/**
 * Outdoor ticks on this device, newest first. Logged elsewhere (The Topo), so SessionLog only
 * keeps a copy: read in by a linked account where there is one, or from your own database on
 * the data server (serverSources.ts).
 */
type State = {
  /** The linked Topo username (null: not linked here). */
  username: string | null;
  /** Every tick, newest first. */
  entries: TopoEntry[];
  lastSync: number | null;
  status: 'idle' | 'syncing' | 'error';
  error: string | null;
};

const storage = createJSONStorage(() => ({
  getItem: (k) => kv.getString(k) ?? null,
  setItem: (k, v) => kv.set(k, v),
  removeItem: (k) => void kv.remove(k),
}));

export const useTopo = create<State>()(
  persist((): State => ({ username: null, entries: [], lastSync: null, status: 'idle', error: null }), {
    name: 'topo',
    storage,
    partialize: (s) => ({ username: s.username, entries: s.entries, lastSync: s.lastSync }) as State,
  }),
);
