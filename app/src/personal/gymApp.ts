import { create } from 'zustand';
import type { LogbookMonth, Paged, Profile, Venue } from '../api/types';

/**
 * Where another service is a two-way backend for gym climbs (logging to it, reading its logbook
 * back), this file talks to it. In SessionLog as published there's none: climbs live here and on
 * your own data server, and history comes in from a data export (personal/exports).
 */

/** The linked gym app's name, as the screens say it. */
export const GYM_APP = 'Gym app';

export const gymAppProfile = (): Promise<Profile> => Promise.reject(new Error('no gym app here'));
export const gymAppVenues = (): Promise<Paged<Venue>> => Promise.reject(new Error('no gym app here'));
export const gymAppMonth = (_profileId: string, _y: number, _m: number): LogbookMonth | undefined => undefined;

type ImportState = { running: boolean; step: string; done: number; total: number; error: string | null };
export const useImport = create<ImportState>()(() => ({ running: false, step: '', done: 0, total: 0, error: null }));

export async function pullRecent(_force = false) {}
export async function importHistory() {}
export async function pushGymApp(): Promise<string[]> {
  return [];
}
