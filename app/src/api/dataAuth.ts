import { DATA_TOKEN, DATA_URL } from './secrets';

/** Whether a data server is set up (secrets.ts), and how to sign a request to it. */
export const hasDataServer = () => !!DATA_URL && !!DATA_TOKEN;
export async function dataAuth(): Promise<string> {
  return `Bearer ${DATA_TOKEN}`;
}
