/**
 * Site activity (server/usage.py) is the website's: on the phone there's nothing to show,
 * since the app talks to other services itself. The web build reads it (api.web.ts).
 */
import type { Usage } from './types';

export const fetchUsage = async (): Promise<Usage | null> => null;
