import { create } from 'zustand';
import type { MoonEntry } from './model';

export type { MoonEntry };

/** Where a board is, so its climbs join sessions there. */
export type MoonPlace = { venueId: string; venueName: string };

/**
 * MoonBoard climbs on this device, newest day first, and the place the board is at. Filled by
 * whatever reads them in (a logbook import); empty otherwise.
 */
export const useMoon = create<{ entries: MoonEntry[]; place: MoonPlace | null }>()(() => ({ entries: [], place: null }));
