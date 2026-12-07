import type { ClimbType } from '../api/types';
import { pad } from '../lib/dates';
import type { CollChange } from '../store/collection';
import type { Change, Outcome } from '../store/records';
import type { HangSet } from '../store/hangs';
import type { TrainingSet } from '../store/training';
import type { Session } from '../store/sessions';

import { SHEET_TAG } from '../store/names';
/**
 * Google Sheets datastore, through the Sheets and Drive APIs as the signed-in user
 * (personal/google.ts, scope drive.file). The app creates its own spreadsheet,
 * "SessionLog", tagged in Drive so it's found again after a reinstall; it can't see
 * any other file.
 *
 * Tab "Climbs" holds one row per record, "Sessions" one per stored session and "Hangs" one
 * per hangboard set (store/hangs.ts), for reading. It's write-only (personal/sync.ts): each
 * sync reads the tabs only to find each record's row, then writes back the rows that changed.
 * Nothing in the sheet comes back into the app.
 */


// Human-readable columns first, then the record's fields (store/records.ts): gt_id is its id in
// a linked gym app, plus repeat and sport fields.
export const COLUMNS = [
  'date', 'time', 'gym', 'route', 'grade', 'type', 'outcome', 'tries', 'points', 'repeat',
  'zone', 'circuit', 'colour', 'grade_system', 'sport_type', 'rests', 'segments', 'notes', 'deleted',
  'id', 'gt_id', 'gi', 'gym_id', 'route_id', 'ts', 'updated_at', 'synced_at',
] as const;
type Row = Partial<Record<(typeof COLUMNS)[number], string | number | boolean | null>>;

export const SESSION_COLUMNS = ['date', 'start', 'end', 'gym', 'notes', 'deleted', 'id', 'gym_id', 'start_ts', 'end_ts', 'updated_at', 'synced_at'] as const;
type SessionRow = Partial<Record<(typeof SESSION_COLUMNS)[number], string | number | boolean | null>>;

export const HANG_COLUMNS = [
  'date', 'time', 'workout', 'step', 'board', 'hold', 'grip', 'edge_mm', 'load_kg', 'hang_s', 'rest_s', 'reps', 'done', 'failed_at_s',
  'notes', 'deleted', 'id', 'session_id', 'workout_id', 'step_id', 'board_id', 'hold_id', 'ts', 'updated_at', 'synced_at',
  // added later: new columns go at the end, so a tab made before them only grows (see addHeaders)
  'hand',
] as const;
type HangRow = Partial<Record<(typeof HANG_COLUMNS)[number], string | number | boolean | null>>;

/** Training sets (store/training.ts): any exercise on any kit. Replaces "Hangs", which stays as it was. */
export const TRAINING_COLUMNS = [
  'date', 'time', 'workout', 'block', 'exercise', 'grip', 'equipment', 'position', 'depth_mm', 'hand', 'load_kg', 'load_mode',
  'bodyweight_kg', 'reps', 'on_s', 'off_s', 'done', 'failed_at_s', 'notes', 'deleted', 'id', 'session_id', 'workout_id', 'block_id',
  'exercise_id', 'equipment_id', 'equipment_type', 'position_id', 'ts', 'updated_at', 'synced_at',
] as const;
type TrainingRow = Partial<Record<(typeof TRAINING_COLUMNS)[number], string | number | boolean | null>>;


// ── wire format ─────────────────────────────────────────────────────────────

export function toRow(c: Change): Row {
  if (c.deleted) return { id: c.id, gt_id: c.gtId ?? '', deleted: 'TRUE', updated_at: c.updatedAt };
  const d = new Date(c.ts);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    gym: c.venueName,
    route: c.route.name ?? '',
    grade: c.route.grade,
    type: c.route.type,
    outcome: c.outcome,
    tries: c.tries,
    points: c.points ?? '',
    repeat: c.isRepeat ? 'TRUE' : '',
    zone: c.route.zone ?? '',
    circuit: c.route.circuit ?? '',
    colour: c.route.color,
    grade_system: c.route.system ?? '',
    sport_type: c.sportType ?? '',
    rests: c.restsCount ?? '',
    segments: c.segmentsCount ?? '',
    notes: c.notes ?? '',
    deleted: '',
    id: c.id,
    gt_id: c.gtId ?? '',
    gi: c.route.gi,
    gym_id: c.venueId,
    route_id: c.route.id,
    ts: c.ts,
    updated_at: c.updatedAt,
  };
}

const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const num = (v: unknown, dflt: number) => (v === '' || v == null || isNaN(Number(v)) ? dflt : Number(v));
const OUTCOMES: Outcome[] = ['flash', 'top', 'attempt'];

export function fromRow(r: Row): Change | null {
  const id = str(r.id);
  const updatedAt = num(r.updated_at, 0);
  if (!id) return null;
  if (String(r.deleted ?? '').toUpperCase() === 'TRUE') return { id, updatedAt, deleted: true, gtId: str(r.gt_id) };
  const ts = num(r.ts, NaN);
  if (isNaN(ts)) return null;
  const outcome = String(r.outcome ?? '').toLowerCase() as Outcome;
  return {
    id,
    ts,
    updatedAt,
    outcome: OUTCOMES.includes(outcome) ? outcome : 'attempt',
    tries: Math.max(1, num(r.tries, 1)),
    points: r.points === '' || r.points == null ? null : num(r.points, 0),
    isRepeat: String(r.repeat ?? '').toUpperCase() === 'TRUE',
    sportType: str(r.sport_type),
    restsCount: r.rests === '' || r.rests == null ? null : num(r.rests, 0),
    segmentsCount: r.segments === '' || r.segments == null ? null : num(r.segments, 0),
    notes: str(r.notes),
    gtId: str(r.gt_id),
    venueId: str(r.gym_id) ?? '',
    venueName: str(r.gym) ?? '',
    route: {
      id: str(r.route_id) ?? '',
      name: str(r.route),
      color: str(r.colour) ?? '#8B93A7',
      zone: str(r.zone),
      circuit: str(r.circuit),
      type: (str(r.type) ?? 'BOULDER') as ClimbType,
      gi: num(r.gi, -1),
      grade: str(r.grade) ?? '?',
      system: str(r.grade_system),
    },
  };
}

const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

export function toSessionRow(c: CollChange<Session>): SessionRow {
  if (c.deleted) return { id: c.id, deleted: 'TRUE', updated_at: c.updatedAt };
  const d = new Date(c.start);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    start: hm(d),
    end: c.end == null ? '' : hm(new Date(c.end)),
    gym: c.venueName ?? '',
    notes: c.notes ?? '',
    deleted: '',
    id: c.id,
    gym_id: c.venueId ?? '',
    start_ts: c.start,
    end_ts: c.end ?? '',
    updated_at: c.updatedAt,
  };
}

export function fromSessionRow(r: SessionRow): CollChange<Session> | null {
  const id = str(r.id);
  const updatedAt = num(r.updated_at, 0);
  if (!id) return null;
  if (String(r.deleted ?? '').toUpperCase() === 'TRUE') return { id, updatedAt, deleted: true };
  const start = num(r.start_ts, NaN);
  if (isNaN(start)) return null;
  return {
    id,
    updatedAt,
    start,
    end: r.end_ts === '' || r.end_ts == null ? null : num(r.end_ts, start),
    venueId: str(r.gym_id),
    venueName: str(r.gym),
    notes: str(r.notes),
  };
}

export function toHangRow(c: CollChange<HangSet>): HangRow {
  if (c.deleted) return { id: c.id, deleted: 'TRUE', updated_at: c.updatedAt };
  const d = new Date(c.ts);
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: hm(d),
    workout: c.workout,
    step: c.step,
    board: c.board,
    hold: c.hold,
    grip: c.grip,
    edge_mm: c.edgeMm ?? '',
    load_kg: c.loadKg,
    hang_s: c.hangS,
    rest_s: c.restS,
    reps: c.reps,
    done: c.done,
    failed_at_s: c.failedAtS ?? '',
    hand: c.hand === 'both' ? '' : c.hand,
    notes: c.notes ?? '',
    deleted: '',
    id: c.id,
    session_id: c.sessionId,
    workout_id: c.workoutId,
    step_id: c.stepId,
    board_id: c.boardId,
    hold_id: c.holdId,
    ts: c.ts,
    updated_at: c.updatedAt,
  };
}

export function toTrainingRow(c: CollChange<TrainingSet>): TrainingRow {
  if (c.deleted) return { id: c.id, deleted: 'TRUE', updated_at: c.updatedAt };
  const d = new Date(c.ts);
  const e = (v: string | number | null) => v ?? '';
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: hm(d),
    workout: e(c.workoutName),
    block: e(c.blockName),
    exercise: c.exerciseName,
    grip: e(c.grip),
    equipment: c.equipmentName,
    position: e(c.positionName),
    depth_mm: e(c.depthMm),
    hand: c.hand === 'both' ? '' : c.hand,
    load_kg: c.loadMode === 'body' ? '' : c.loadKg,
    load_mode: c.loadMode,
    bodyweight_kg: e(c.bodyweightKg),
    reps: c.reps,
    on_s: e(c.onS),
    off_s: c.onS == null ? '' : e(c.offS),
    done: c.done,
    failed_at_s: e(c.failedAtS),
    notes: e(c.notes),
    deleted: '',
    id: c.id,
    session_id: c.sessionId,
    workout_id: e(c.workoutId),
    block_id: e(c.blockId),
    exercise_id: c.exerciseId,
    equipment_id: c.equipmentId,
    equipment_type: c.equipmentTypeId,
    position_id: e(c.positionId),
    ts: c.ts,
    updated_at: c.updatedAt,
  };
}

export function fromHangRow(r: HangRow): CollChange<HangSet> | null {
  const id = str(r.id);
  const updatedAt = num(r.updated_at, 0);
  if (!id) return null;
  if (String(r.deleted ?? '').toUpperCase() === 'TRUE') return { id, updatedAt, deleted: true };
  const ts = num(r.ts, NaN);
  const sessionId = str(r.session_id);
  if (isNaN(ts) || !sessionId) return null;
  const reps = Math.max(1, num(r.reps, 1));
  return {
    id,
    updatedAt,
    sessionId,
    ts,
    workoutId: str(r.workout_id) ?? '',
    workout: str(r.workout) ?? '',
    stepId: str(r.step_id) ?? '',
    step: str(r.step) ?? '',
    boardId: str(r.board_id) ?? '',
    board: str(r.board) ?? '',
    holdId: str(r.hold_id) ?? '',
    hold: str(r.hold) ?? '',
    grip: str(r.grip) ?? '',
    edgeMm: r.edge_mm === '' || r.edge_mm == null ? null : num(r.edge_mm, 0),
    loadKg: num(r.load_kg, 0),
    hangS: num(r.hang_s, 0),
    restS: num(r.rest_s, 0),
    reps,
    done: Math.min(reps, Math.max(0, num(r.done, reps))),
    failedAtS: r.failed_at_s === '' || r.failed_at_s == null ? null : num(r.failed_at_s, 0),
    hand: r.hand === 'left' || r.hand === 'right' ? r.hand : 'both',
    notes: str(r.notes),
  };
}


// ── reconciling a tab with the phone (pure) ─────────────────────────────────

export const TABLES = {
  climbs: { sheet: 'Climbs', cols: COLUMNS as readonly string[] },
  sessions: { sheet: 'Sessions', cols: SESSION_COLUMNS as readonly string[] },
  hangs: { sheet: 'Hangs', cols: HANG_COLUMNS as readonly string[] },
  training: { sheet: 'Training', cols: TRAINING_COLUMNS as readonly string[] },
};
export type TableId = keyof typeof TABLES;
/** A tab: its name and header row. */
export type Table = { sheet: string; cols: readonly string[] };
export const TABLE_IDS = Object.keys(TABLES) as TableId[];

/** A tab's data rows (header excluded), every cell a string, each row cols.length long. */
export type Grid = string[][];
/** Fingerprint of each row as this phone last saw it, by record id. */
export type Seen = Record<string, string>;

const cell = (v: unknown) => (v == null ? '' : String(v));

/** FNV-1a over the row's cells; the two timestamps the app maintains are left out. */
function fingerprint(t: Table, r: string[]) {
  let h = 0x811c9dc5;
  t.cols.forEach((c, i) => {
    if (c === 'updated_at' || c === 'synced_at') return;
    const s = (r[i] ?? '') + '\u001f';
    for (let j = 0; j < s.length; j++) h = Math.imul(h ^ s.charCodeAt(j), 0x01000193);
  });
  return (h >>> 0).toString(36);
}

/** What to remember after a sync: every row with an id, as it now stands. */
export function seenOf(t: Table, rows: Grid): Seen {
  const id = t.cols.indexOf('id');
  const out: Seen = {};
  for (const r of rows) if (r[id] && !(r[id] in out)) out[r[id]] = fingerprint(t, r);
  return out;
}

/**
 * Rows that are new to this phone, or edited by hand since it last saw them. A hand edit
 * has no timestamp of its own, so it's stamped `now` (or just after the row's own
 * updated_at, if that's later): the latest edit wins.
 * Rows without an id are ignored, and only the first row of a repeated id counts.
 */
export function incoming(t: Table, rows: Grid, seen: Seen, now: number): Record<string, string>[] {
  const id = t.cols.indexOf('id');
  const done = new Set<string>();
  const out: Record<string, string>[] = [];
  for (const r of rows) {
    const k = r[id];
    if (!k || done.has(k)) continue;
    done.add(k);
    if (seen[k] === fingerprint(t, r)) continue;
    const o: Record<string, string> = {};
    t.cols.forEach((c, i) => (o[c] = r[i] ?? ''));
    // after the phone's last write to the row, so it wins even if the clock lags
    if (k in seen || !o.updated_at) o.updated_at = String(Math.max(now, (Number(o.updated_at) || 0) + 1));
    out.push(o);
  }
  return out;
}

/**
 * Apply the phone's changes to the rows in place. A row the sheet holds a newer version of
 * is left alone; a deletion keeps the row's details and marks it deleted. Returns the
 * indexes of the rows that changed (new rows are appended).
 */
export function apply(t: Table, rows: Grid, records: Record<string, unknown>[], now: number): Set<number> {
  const C = t.cols;
  const id = C.indexOf('id');
  const upd = C.indexOf('updated_at');
  const del = C.indexOf('deleted');
  const syn = C.indexOf('synced_at');
  const where = new Map<string, number>();
  rows.forEach((r, i) => r[id] && !where.has(r[id]) && where.set(r[id], i));
  const changed = new Set<number>();
  for (const rec of records) {
    const k = cell(rec.id);
    const i = where.get(k);
    if (i != null && Number(rows[i][upd]) >= Number(rec.updated_at)) continue; // sheet is newer
    if (rec.deleted === 'TRUE' && i != null) {
      rows[i][del] = 'TRUE';
      rows[i][upd] = cell(rec.updated_at);
      rows[i][syn] = String(now);
    } else {
      const row = C.map((c) => (c === 'synced_at' ? String(now) : cell(rec[c])));
      if (i != null) rows[i] = row;
      else {
        where.set(k, rows.length);
        rows.push(row);
      }
    }
    changed.add(i ?? rows.length - 1);
  }
  return changed;
}

// ── Google APIs ─────────────────────────────────────────────────────────────

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';
/** Drive appProperty that marks the app's spreadsheet. */
const TAG = { key: SHEET_TAG, value: 'logbook' };
const WRITE_BLOCK = 500; // rows per values:batchUpdate request

/** A1 column letters: 1 → A, 27 → AA. */
export function colName(n: number) {
  let s = '';
  for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const a1 = (t: Table, fromRow: number, toRow?: number) => `'${t.sheet}'!A${fromRow}:${colName(t.cols.length)}${toRow ?? ''}`;

/** Gets an access token; `stale` is one the API just refused. */
export type TokenSource = (stale?: string) => Promise<string>;

/** The tabs read, by table (only the ones asked for). */
export type Snapshot = {
  url: string;
  rows: Partial<Record<TableId, Grid>>;
  tabs: Partial<Record<TableId, { sheetId: number; rowCount: number }>>;
};

function explain(status: number, json: any) {
  const e = json?.error ?? {};
  const reason = e.errors?.[0]?.reason ?? e.details?.find((d: any) => d.reason)?.reason ?? e.status;
  if (status === 404) return 'The SessionLog sheet has gone (deleted, or in the bin?). Connect again to make a new one.';
  if (/accessNotConfigured|SERVICE_DISABLED/.test(String(reason)) || /has not been used|is disabled/.test(e.message ?? ''))
    return "The Google Sheets or Drive API isn't switched on for this app's Google Cloud project.";
  if (status === 403) return "Google refused access to the sheet. Connect again and allow SessionLog to manage its file.";
  if (status === 429) return 'Google is rate-limiting syncs. It will catch up shortly.';
  return e.message || `Google returned an error (${status}).`;
}

export function googleSheets(token: TokenSource) {
  async function api<T = any>(url: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
    let t = await token();
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: init.method ?? 'GET',
          headers: { Authorization: `Bearer ${t}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
          body: init.body ? JSON.stringify(init.body) : undefined,
        });
      } catch {
        throw new Error("Couldn't reach Google. Check your connection.");
      }
      if (res.status === 401 && attempt === 0) {
        t = await token(t);
        continue;
      }
      const text = await res.text();
      let json: any = {};
      try {
        json = text ? JSON.parse(text) : {};
      } catch {
        // not JSON: leave it to the status
      }
      if (!res.ok) throw new Error(explain(res.status, json));
      return json as T;
    }
  }

  const batch = (id: string, requests: object[]) => api(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: { requests } });

  /** Add any missing tab, with its header row, frozen, every cell formatted as plain text. */
  async function ensureTabs(id: string, have: { sheetId: number; title: string }[], tables: Table[]) {
    const missing = tables.filter((t) => !have.some((s) => s.title === t.sheet));
    // the sheet still has only the blank tab it was made with ("Sheet1", in the account's language)
    const known = new Set([...TABLE_IDS.map((k) => TABLES[k].sheet), ...tables.map((t) => t.sheet)]);
    const fresh = have.length === 1 && !known.has(have[0].title) && /^\S+ ?1$/.test(have[0].title);
    if (!missing.length) return false;
    const reqs: object[] = [];
    missing.forEach((t, n) => {
      const props = { title: t.sheet, gridProperties: { frozenRowCount: 1, columnCount: t.cols.length } };
      // a new spreadsheet comes with one empty "Sheet1": it becomes the first tab
      if (fresh && n === 0 && have.length === 1) reqs.push({ updateSheetProperties: { properties: { sheetId: have[0].sheetId, ...props }, fields: 'title,gridProperties(frozenRowCount,columnCount)' } });
      else reqs.push({ addSheet: { properties: props } });
    });
    const r = await batch(id, reqs);
    const ids = missing.map((_, n) => r.replies?.[n]?.addSheet?.properties?.sheetId ?? have[0].sheetId);
    await batch(
      id,
      missing.flatMap((k, n) => [
        { repeatCell: { range: { sheetId: ids[n] }, cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' } } }, fields: 'userEnteredFormat.numberFormat' } },
        { repeatCell: { range: { sheetId: ids[n], startRowIndex: 0, endRowIndex: 1 }, cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold' } },
      ]),
    );
    await api(`${SHEETS}/${id}/values:batchUpdate`, {
      method: 'POST',
      body: { valueInputOption: 'RAW', data: missing.map((t) => ({ range: a1(t, 1, 1), values: [t.cols] })) },
    });
    return true;
  }

  /**
   * Columns added since a tab was made go on at its end, named in the header row. Only when
   * the tab's header is the start of the app's (a tab whose columns were moved or renamed by
   * hand is left as it is).
   */
  async function addHeaders(id: string, tabs: { k: TableId; header: string[] }[]) {
    const stale = tabs.filter(({ k, header }) => {
      const cols = TABLES[k].cols;
      return header.length > 0 && header.length < cols.length && header.every((h, i) => h === cols[i]);
    });
    if (!stale.length) return;
    await api(`${SHEETS}/${id}/values:batchUpdate`, {
      method: 'POST',
      body: { valueInputOption: 'RAW', data: stale.map(({ k }) => ({ range: a1(TABLES[k], 1, 1), values: [TABLES[k].cols] })) },
    });
  }

  async function meta(id: string) {
    return api<{ spreadsheetUrl: string; sheets: { properties: { sheetId: number; title: string; gridProperties: { rowCount: number; columnCount?: number } } }[] }>(
      `${SHEETS}/${id}?fields=spreadsheetUrl,sheets.properties(sheetId,title,gridProperties(rowCount,columnCount))`,
    );
  }

  return {
    /** The app's spreadsheet, found by its Drive tag, or a new one. */
    async open(): Promise<{ id: string; url: string; created: boolean }> {
      const q = encodeURIComponent(`appProperties has { key='${TAG.key}' and value='${TAG.value}' } and trashed=false`);
      const found = await api<{ files: { id: string; webViewLink: string }[] }>(`${DRIVE}?q=${q}&orderBy=createdTime&fields=files(id,webViewLink)&spaces=drive`);
      if (found.files?.length) return { id: found.files[0].id, url: found.files[0].webViewLink, created: false };
      const f = await api<{ id: string; webViewLink: string }>(`${DRIVE}?fields=id,webViewLink`, {
        method: 'POST',
        body: { name: 'SessionLog', mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { [TAG.key]: TAG.value } },
      });
      const m = await meta(f.id);
      // no tabs yet: the first source ticked takes over the blank one Google makes
      return { id: f.id, url: m.spreadsheetUrl ?? f.webViewLink, created: true };
    },

    /** The given tabs, whole. Makes any that are missing (new, or deleted by hand). */
    async read(id: string, ids: TableId[] = TABLE_IDS): Promise<Snapshot> {
      let m = await meta(id);
      if (await ensureTabs(id, m.sheets.map((s) => s.properties), ids.map((k) => TABLES[k]))) m = await meta(id);
      // header rows too: a tab made before a column was added gets it (at the end) here,
      // after its grid is widened (reading past a tab's last column is refused)
      const widen = ids.flatMap((k) => {
        const p = m.sheets.find((s) => s.properties.title === TABLES[k].sheet)!.properties;
        const need = TABLES[k].cols.length - (p.gridProperties.columnCount ?? TABLES[k].cols.length);
        return need > 0 ? [{ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: need } }] : [];
      });
      if (widen.length) await batch(id, widen);
      if (!ids.length) return { url: m.spreadsheetUrl, rows: {}, tabs: {} };
      const ranges = ids.map((k) => `ranges=${encodeURIComponent(a1(TABLES[k], 1))}`).join('&');
      const v = await api<{ valueRanges: { values?: string[][] }[] }>(`${SHEETS}/${id}/values:batchGet?${ranges}&valueRenderOption=FORMATTED_VALUE`);
      await addHeaders(
        id,
        ids.map((k, n) => ({ k, header: v.valueRanges[n]?.values?.[0] ?? [] })),
      );
      const rows = {} as Snapshot['rows'];
      const tabs = {} as Snapshot['tabs'];
      ids.forEach((k, n) => {
        const w = TABLES[k].cols.length;
        rows[k] = (v.valueRanges[n]?.values ?? []).slice(1).map((r) => Array.from({ length: w }, (_, i) => cell(r[i])));
        const p = m.sheets.find((s) => s.properties.title === TABLES[k].sheet)!.properties;
        tabs[k] = { sheetId: p.sheetId, rowCount: p.gridProperties.rowCount };
      });
      return { url: m.spreadsheetUrl, rows, tabs };
    },

    /** Write back the rows that changed, growing a tab first if it's too short. */
    async write(id: string, snap: Snapshot, changed: Partial<Record<TableId, Set<number>>>) {
      const ks = (Object.keys(changed) as TableId[]).filter((k) => snap.rows[k] && snap.tabs[k]);
      const grow = ks.flatMap((k) => {
        const need = snap.rows[k]!.length + 1 - snap.tabs[k]!.rowCount;
        return need > 0 ? [{ appendDimension: { sheetId: snap.tabs[k]!.sheetId, dimension: 'ROWS', length: need + 100 } }] : [];
      });
      if (grow.length) await batch(id, grow);
      // contiguous runs of changed rows, each one range
      const data: { range: string; values: string[][] }[] = [];
      for (const k of ks) {
        const idx = [...changed[k]!].sort((a, b) => a - b);
        for (let s = 0; s < idx.length; ) {
          let e = s;
          while (e + 1 < idx.length && idx[e + 1] === idx[e] + 1 && e + 1 - s < WRITE_BLOCK) e++;
          data.push({ range: a1(TABLES[k], idx[s] + 2, idx[e] + 2), values: snap.rows[k]!.slice(idx[s], idx[e] + 1) });
          s = e + 1;
        }
      }
      // at most WRITE_BLOCK rows per request
      let part: typeof data = [];
      let n = 0;
      const flush = async () => {
        if (part.length) await api(`${SHEETS}/${id}/values:batchUpdate`, { method: 'POST', body: { valueInputOption: 'RAW', data: part } });
        part = [];
        n = 0;
      };
      for (const d of data) {
        if (n + d.values.length > WRITE_BLOCK) await flush();
        part.push(d);
        n += d.values.length;
      }
      await flush();
    },

    /**
     * Replace a tab's rows (all but the header) with `rows`: for sources mirrored whole, like
     * bleau.info or The Topo, that have no change log. Makes the tab if it's missing.
     */
    async replaceTab(id: string, t: Table, rows: Grid) {
      let m = await meta(id);
      if (await ensureTabs(id, m.sheets.map((s) => s.properties), [t])) m = await meta(id);
      const p = m.sheets.find((s) => s.properties.title === t.sheet)!.properties;
      const grow: object[] = [];
      const needRows = rows.length + 1 - p.gridProperties.rowCount;
      if (needRows > 0) grow.push({ appendDimension: { sheetId: p.sheetId, dimension: 'ROWS', length: needRows + 50 } });
      const needCols = t.cols.length - (p.gridProperties.columnCount ?? t.cols.length);
      if (needCols > 0) grow.push({ appendDimension: { sheetId: p.sheetId, dimension: 'COLUMNS', length: needCols } });
      if (grow.length) await batch(id, grow);
      await api(`${SHEETS}/${id}/values/${encodeURIComponent(a1(t, 2))}:clear`, { method: 'POST', body: {} });
      const data = [{ range: a1(t, 1, 1), values: [[...t.cols]] }];
      for (let i = 0; i < rows.length; i += WRITE_BLOCK) data.push({ range: a1(t, i + 2, Math.min(rows.length, i + WRITE_BLOCK) + 1), values: rows.slice(i, i + WRITE_BLOCK) });
      for (let i = 0; i < data.length; i += 20) await api(`${SHEETS}/${id}/values:batchUpdate`, { method: 'POST', body: { valueInputOption: 'RAW', data: data.slice(i, i + 20) } });
    },
  };
}
