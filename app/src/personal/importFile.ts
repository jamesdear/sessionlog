/**
 * Adding from a database file is on the website for now (importFile.web.ts): the phone would need
 * a document picker and SQLite, so a new build.
 */
export const canUploadDatabase = false;
export async function pickAndUploadDatabase(): Promise<{ accepted: number; rows: number; rejected: number } | null> {
  throw new Error('Add from a database file on sessionlog.io.');
}
