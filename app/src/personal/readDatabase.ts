import { MIGRATIONS } from './schemaSql';
import type { Row } from './serverRows';

/**
 * A SessionLog database file's rows, read with SQLite in JavaScript (sql.js), table by table as
 * the server's schema names them (importFile.web.ts). Only the schema's own tables and columns
 * are read; a file from an older SessionLog is brought up to date first, one from a newer one
 * is refused. Pure, so scripts test it.
 */
export type SqlJs = Awaited<ReturnType<typeof import('sql.js')['default']>>;

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;

/** The file's rows, table by table, as the server's schema names them. */
export function readRows(SQL: SqlJs, bytes: Uint8Array): [string, Row][] {
  // the schema's own tables and columns: a fresh database built from the migrations
  const ref = new SQL.Database();
  const db = new SQL.Database(bytes);
  try {
    for (const m of MIGRATIONS) ref.exec(m);
    const one = (d: typeof db, sql: string) => d.exec(sql)[0]?.values ?? [];
    db.exec('PRAGMA trusted_schema = OFF');
    const version = Number(one(db, 'PRAGMA user_version')[0]?.[0] ?? 0);
    if (version > MIGRATIONS.length) throw new Error('That file is from a newer SessionLog: update this one first.');
    if (version < 1) throw new Error('That isn’t a SessionLog database.');
    for (let n = version + 1; n <= MIGRATIONS.length; n++) db.exec(`BEGIN; ${MIGRATIONS[n - 1]}; PRAGMA user_version = ${n}; COMMIT;`);

    const theirs = new Set(one(db, "SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => String(r[0])));
    const out: [string, Row][] = [];
    for (const [t] of one(ref, "SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'meta' ORDER BY name")) {
      const table = String(t);
      if (!theirs.has(table)) continue;
      const have = new Set(one(db, `PRAGMA table_info(${quote(table)})`).map((r) => String(r[1])));
      const cols = one(ref, `PRAGMA table_info(${quote(table)})`)
        .map((r) => String(r[1]))
        .filter((c) => c !== 'rev' && have.has(c));
      if (!cols.includes('id') || !cols.includes('updated_at')) continue;
      const res = db.exec(`SELECT ${cols.map(quote).join(', ')} FROM ${quote(table)}`)[0];
      for (const v of res?.values ?? []) {
        const row: Row = {};
        cols.forEach((c, i) => {
          const x = v[i];
          row[c] = x instanceof Uint8Array ? null : (x as string | number | null);
        });
        out.push([table, row]);
      }
    }
    return out;
  } finally {
    db.close();
    ref.close();
  }
}
