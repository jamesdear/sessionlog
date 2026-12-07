import { dataAuth } from '../api/dataAuth';
import { DATA_URL } from '../api/secrets';

/** What a download can be: the SQLite file itself, or the same data as an Excel workbook. */
export type DataFormat = 'db' | 'xlsx';
const PATH: Record<DataFormat, string> = { db: 'database', xlsx: 'spreadsheet' };

/**
 * The person's whole database (server/me.py): as one SQLite file (GET /me/database) to open with
 * any SQLite tool or run SessionLog on yourself (DATA.md), or as an Excel workbook, a sheet per
 * table (GET /me/spreadsheet). The site adds who's asking (web/Caddyfile), as for sync.
 */
export const canDownloadDatabase = true;
export async function downloadDatabase(format: DataFormat = 'db'): Promise<void> {
  const res = await fetch(`${DATA_URL.replace(/\/$/, '')}/me/${PATH[format]}`, { headers: { Authorization: await dataAuth() } }).catch(() => {
    throw new Error('Couldn’t reach SessionLog: are you online?');
  });
  if (!res.ok) throw new Error(`Couldn’t fetch your data (${res.status}).`);
  const name = /filename="?([^";]+)"?/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `sessionlog.${format}`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Pick a SessionLog database file and merge it into the person's own (server/me.py): newest row wins. */
