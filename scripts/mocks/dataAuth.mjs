// Stand-in for app/src/api/dataAuth.ts: no data server in tests, so nothing reaches a real one.
export const hasDataServer = () => false;
export async function dataAuth() {
  throw new Error('no data server in tests');
}
