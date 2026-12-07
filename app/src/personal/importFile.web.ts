import { readRows, type SqlJs } from './readDatabase';
import { sendRows } from './server';

/**
 * Adding from a database file, on the website. The file is read here, in the browser (SQLite
 * compiled to JavaScript, loaded only when it's needed), and its rows go to the person's
 * database the way sync sends them, through the server's checks (server/me.py). The server
 * never opens a file someone sends it: a hostile file can only upset the tab of whoever picked it.
 *
 * A file from an older SessionLog is brought up to date here first (schemaSql.ts, the server's
 * migrations); one from a newer SessionLog is refused. Only the tables and columns the schema
 * has are read. Newest wins, row by row, so adding an old file loses nothing.
 */
const MAX_FILE = 64 * 1024 * 1024;

export const canUploadDatabase = true;

type Result = { accepted: number; rows: number; rejected: number };

export function pickAndUploadDatabase(): Promise<Result | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.db,.sqlite,.sqlite3,application/vnd.sqlite3,application/x-sqlite3';
    input.style.display = 'none';
    input.setAttribute('data-sessionlog', 'add-from-file');
    // in the page while the picker is open: Safari can skip the change event otherwise
    document.body.appendChild(input);
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return resolve(null);
      addFromFile(file).then(resolve, reject);
    };
    input.addEventListener('cancel', () => {
      input.remove();
      resolve(null);
    });
    input.click();
  });
}

export async function addFromFile(file: Blob): Promise<Result> {
  if (file.size > MAX_FILE) throw new Error('That file is too big to be a SessionLog database.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.slice(0, 15)) !== 'SQLite format 3') throw new Error('That isn’t a SessionLog database (not a SQLite file).');
  const rows = readRows(await sqlite(), bytes);
  return { ...(await sendRows(rows)), rows: rows.length };
}

let loading: Promise<SqlJs> | null = null;
function sqlite(): Promise<SqlJs> {
  loading ??= import('sql.js/dist/sql-wasm-inline.js').then((m: any) => (m.default ?? m)());
  return loading;
}
