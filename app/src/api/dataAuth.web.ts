import { currentAccess } from './client';
import { DATA_URL } from './secrets';

/**
 * On the web the data server is reached through our own site (/data). The page has no data
 * token: it sends the login it already has, and the site checks it with the data server before
 * swapping in the real token (web/Caddyfile).
 */
export const hasDataServer = () => !!DATA_URL;
export async function dataAuth(): Promise<string> {
  return `Bearer ${await currentAccess()}`;
}
