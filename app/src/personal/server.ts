import { currentAccess } from '../api/client';
import { dataAuth, hasDataServer } from '../api/dataAuth';
import { DATA_URL } from '../api/secrets';
import { hangs } from '../store/hangs';
import { getJSON, kv, setJSON } from '../store/kv';
import { markPushed, pendingChanges, queueAll } from '../store/records';
import { sessions } from '../store/sessions';
import { training } from '../store/training';
import { climbRow, hangRow, type Row, sessionFromRow, sessionRow, trainingFromRow, trainingRow } from './serverRows';
import { serverChange } from './serverState';

/**
 * The person's own database on the data server (DATA.md, server/me.py): a sync backend
 * alongside the sheet (and a linked gym app, where there is one), on for everyone with a data server.
 *
 *   push  gym climbs, sessions and training sets (and hangboard sets logged before training) as they change (the stores' queues, like the
 *         sheet's); outdoor ticks, MoonBoard climbs and settings as copies: each source's rows
 *         are compared with what was last sent, and only changed ones go
 *   pull  sessions and training sets changed on other devices since the last pull, merged in
 *         (newest wins). Gym climbs are pulled only where no gym app is linked
 *         (ours/serverSources.ts), so none is ever sent to one a second time.
 *
 * The first sync on a device sends everything it has. Each sync starts by asking which file
 * the server has (serverState.ts): a file lost and made again gets everything again; one put
 * back from a backup is taken as it is.
 */

/**
 * A copy of something kept elsewhere, sent up whole: outdoor ticks, MoonBoard, settings. With
 * `pull`, read back too when `when()` (this device can't read it where it's kept: an account
 * not linked here), what changed since last time handed to `apply`.
 */
export type ServerSource = { table: string; rows: () => Row[]; pull?: ServerPull };
export type ServerPull = { when: () => boolean; apply: (rows: Row[]) => void };
const pulls: ({ table: string } & ServerPull)[] = [];
/** Read a table back from the server when `when()` (gym climbs on a device with no gym app linked). */
export function addServerPull(p: { table: string } & ServerPull) {
  if (!pulls.some((x) => x.table === p.table)) pulls.push(p);
}
const pullKey = (table: string) => `server:pulled:${table}`;
const sources: ServerSource[] = [];
export function addServerSource(s: ServerSource) {
  if (!sources.some((x) => x.table === s.table)) sources.push(s);
}

const PRIMED = 'server:primed';
/**
 * Raised when rows the server turned away would now go in, so every device sends everything once
 * more (the server keeps what it has, newest wins, and takes the rest). 2: climbs on routes whose
 * grade number isn't whole, turned away until 2026-12-03.
 */
const PRIME = '2';
const SINCE = 'server:since';
const DB = 'server:db';
const sentKey = (table: string) => `server:sent:${table}`;
const BATCH = 1000;

export const serverAvailable = hasDataServer;

/** Queue everything for the server (a device's first sync, or after it was cleared). */
export function primeServer() {
  queueAll('server');
  sessions.queueAll('server');
  hangs.queueAll('server');
  training.queueAll('server');
  for (const s of sources) kv.remove(sentKey(s.table));
  kv.set(PRIMED, PRIME);
}

type Reply = {
  rev: number;
  more: boolean;
  rows: Record<string, Row[]>;
  accepted: number;
  rejected: { table: string; id: string; error: string }[];
  /** The file's id, and whether it was put back from a backup (server/me.py). */
  db: string;
  replace: boolean;
};

async function call(body: object): Promise<Reply> {
  const res = await fetch(`${DATA_URL.replace(/\/$/, '')}/me/sync`, {
    method: 'POST',
    headers: {
      Authorization: await dataAuth(),
      // the phone says who it is itself; on the web the site does (web/Caddyfile)
      'X-Login': `Bearer ${await currentAccess()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? 'Sign in again to keep your data in sync.' : `Couldn’t reach your SessionLog database (${res.status}).`);
  return res.json();
}

const MAX_REQUEST = 4 * 1024 * 1024; // under the server's 8 MB (server/me.py MAX_BODY)

/**
 * Send rows to the person's database in requests of a safe size, newest wins (server/me.py).
 * For adding from a file (importFile.web.ts): the same way in as sync, nothing else.
 */
export async function sendRows(rows: [string, Row][]): Promise<{ accepted: number; rejected: number }> {
  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < rows.length; ) {
    const changes: Record<string, Row[]> = {};
    let size = 0;
    let n = 0;
    while (i < rows.length && n < BATCH) {
      const [t, r] = rows[i];
      const len = JSON.stringify(r).length + 1;
      if (n && size + len > MAX_REQUEST) break;
      (changes[t] ??= []).push(r);
      size += len;
      n++;
      i++;
    }
    const r = await call({ since: 0, changes, tables: [] });
    accepted += r.accepted;
    rejected += r.rejected.length;
  }
  return { accepted, rejected };
}

/** A short fingerprint of a row, to tell whether a copy changed since it was sent. */
function hash(r: Row) {
  const t = JSON.stringify(r);
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) | 0;
  return String(h);
}

export async function syncServer() {
  if (kv.getString(PRIMED) !== PRIME) primeServer();

  // ── which file is it? (before sending anything: a restored file mustn't get old rows merged in) ──
  const hello = await call({ since: Number(kv.getString(SINCE) ?? 0), changes: {}, tables: [] });
  const change = serverChange(kv.getString(DB) ?? null, Number(kv.getString(SINCE) ?? 0), hello);
  let unsent: { sessions: ReturnType<typeof sessions.pending>; sets: ReturnType<typeof training.pending> } | null = null;
  if (change === 'resend' || change === 'replace') {
    if (change === 'replace') {
      unsent = { sessions: sessions.pending('server'), sets: training.pending('server') };
      sessions.reset();
      training.reset();
      hangs.clearQueue('server');
      console.warn('[server] your database was put back from a backup: taking its sessions and training sets');
    }
    primeServer();
    kv.set(SINCE, '0');
    for (const t of [...pulls.map((p) => p.table), ...sources.map((s) => s.table)]) kv.remove(pullKey(t));
  }
  if (change !== 'same') kv.set(DB, hello.db);

  // ── push: the app's own records, from their queues ──
  const climbs = pendingChanges('server');
  const sess = sessions.pending('server');
  const sets = hangs.pending('server');
  const tsets = training.pending('server');
  const now = Date.now();

  // ── push: copies, where changed since last sent ──
  const copies: { table: string; rows: Row[]; sent: Record<string, string> }[] = [];
  for (const s of sources) {
    const sent = getJSON<Record<string, string>>(sentKey(s.table)) ?? {};
    const rows = s.rows();
    const out: Row[] = [];
    const next: Record<string, string> = {};
    for (const r of rows) {
      const h = hash(r);
      next[String(r.id)] = h;
      if (sent[String(r.id)] !== h) out.push({ ...r, updated_at: now });
    }
    for (const id of Object.keys(sent)) if (!(id in next)) out.push({ id, updated_at: now, deleted: 1 });
    copies.push({ table: s.table, rows: out, sent: next });
  }

  const all: [string, Row][] = [
    ...climbs.map((c) => ['climbs', climbRow(c)] as [string, Row]),
    ...sess.map((c) => ['sessions', sessionRow(c)] as [string, Row]),
    ...sets.map((c) => ['hang_sets', hangRow(c)] as [string, Row]),
    ...tsets.map((c) => ['training_sets', trainingRow(c)] as [string, Row]),
    ...copies.flatMap((c) => c.rows.map((r) => [c.table, r] as [string, Row])),
  ];
  let rejected = 0;
  for (let i = 0; i < all.length; i += BATCH) {
    const changes: Record<string, Row[]> = {};
    for (const [t, r] of all.slice(i, i + BATCH)) (changes[t] ??= []).push(r);
    const r = await call({ since: 0, changes, tables: [] });
    rejected += r.rejected.length;
    if (r.rejected.length) console.warn('[server] rows turned away', r.rejected.slice(0, 5));
  }
  // a row turned away would be turned away again: it's logged (here and on the server), not retried
  markPushed('server', climbs);
  sessions.markPushed('server', sess);
  hangs.markPushed('server', sets);
  training.markPushed('server', tsets);
  for (const c of copies) setJSON(sentKey(c.table), c.sent);

  // ── pull: sessions and training sets from other devices ──
  let since = Number(kv.getString(SINCE) ?? 0);
  for (let more = true; more; ) {
    const r = await call({ since, changes: {}, tables: ['sessions', 'training_sets'] });
    if (r.rows.sessions?.length) sessions.merge(r.rows.sessions.map(sessionFromRow), 'server');
    if (r.rows.training_sets?.length) training.merge(r.rows.training_sets.map(trainingFromRow), 'server');
    since = r.rev;
    more = r.more;
    kv.set(SINCE, String(since));
  }

  // ── pull: what this device can't read where it's kept (an account not linked here) ──
  const back = [...sources.filter((s) => s.pull).map((s) => ({ table: s.table, ...s.pull! })), ...pulls];
  for (const p of back) {
    if (!p.when()) continue;
    let from = Number(kv.getString(pullKey(p.table)) ?? 0);
    for (let more = true; more; ) {
      const r = await call({ since: from, changes: {}, tables: [p.table] });
      const rows = r.rows[p.table] ?? [];
      if (rows.length) p.apply(rows);
      from = r.rev;
      more = r.more;
      kv.set(pullKey(p.table), String(from));
    }
    // what came back is what the server has: not to send up again
    const s = sources.find((x) => x.table === p.table);
    if (s) setJSON(sentKey(s.table), Object.fromEntries(s.rows().map((row) => [String(row.id), hash(row)])));
  }

  // after a restore, what this device hadn't sent yet goes back on top (newest wins), and up next time
  if (unsent) {
    if (unsent.sessions.length) sessions.merge(unsent.sessions, null);
    if (unsent.sets.length) training.merge(unsent.sets, null);
  }
  return { sent: all.length, rejected, change };
}
