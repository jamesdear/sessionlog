import type { Alert } from '../training/workouts';

/**
 * No background alerts on the web: a browser can't schedule notifications for later, so the
 * timer cues only while its tab is open (sounds.ts). Metro picks this over alerts.ts on web.
 */
export const prepareAlerts = async (): Promise<boolean> => false;
export async function scheduleAlerts(_list: Alert[]) {}
export function clearAlerts() {}
