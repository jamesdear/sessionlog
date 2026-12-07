// Stand-in for app/src/api/dataAuth.ts with a data server: tests fake its fetch.
export const hasDataServer = () => true;
export async function dataAuth() {
  return 'Bearer test-data-token';
}
