/**
 * API keys are made on the website (api.web.ts): its sign-in goes through the site's
 * /session, which the phone app doesn't reach. Account shows them only on the web.
 */
import type { ApiKey } from './types';

export const keysHere = false;
const notHere = () => Promise.reject(new Error('API keys are made on sessionlog.io.'));
export const listKeys = (): Promise<ApiKey[]> => notHere();
export const makeKey = (_name: string, _scope: ApiKey['scope']): Promise<ApiKey & { key: string }> => notHere();
export const revokeKey = (_id: string): Promise<void> => notHere();
