import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { currentAccess } from '../api/client';
import { dataAuth } from '../api/dataAuth';
import { DATA_URL } from '../api/secrets';

/** What a download can be: the SQLite file itself, or the same data as an Excel workbook. */
export type DataFormat = 'db' | 'xlsx';
const KIND: Record<DataFormat, { path: string; mimeType: string; UTI: string; title: string }> = {
  db: { path: 'database', mimeType: 'application/vnd.sqlite3', UTI: 'public.database', title: 'Your SessionLog database' },
  xlsx: { path: 'spreadsheet', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', UTI: 'org.openxmlformats.spreadsheetml.sheet', title: 'Your SessionLog data' },
};

/**
 * The person's whole database on the phone (server/me.py): the SQLite file (GET /me/database)
 * or an Excel workbook of it (GET /me/spreadsheet), saved to the cache, then handed to the
 * share sheet (Save to Files, AirDrop, mail…).
 */
export const canDownloadDatabase = true;
export async function downloadDatabase(format: DataFormat = 'db'): Promise<void> {
  const k = KIND[format];
  const name = `sessionlog-${new Date().toISOString().slice(0, 10)}.${format}`;
  const dest = new File(Paths.cache, name);
  if (dest.exists) dest.delete();
  const file = await File.downloadFileAsync(`${DATA_URL.replace(/\/$/, '')}/me/${k.path}`, dest, {
    headers: { Authorization: await dataAuth(), 'X-Login': `Bearer ${await currentAccess()}` },
  });
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this phone.');
  await Sharing.shareAsync(file.uri, { mimeType: k.mimeType, dialogTitle: k.title, UTI: k.UTI });
}
