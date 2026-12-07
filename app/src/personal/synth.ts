import type { ClimbType, DayAttempt, DaySession, LogbookDay, LogbookMonth } from '../api/types';
import { pad, parseYmd, ymd } from '../lib/dates';
import type { LocalAscent } from '../store/records';

/**
 * The in-app backend's "API": builds the logbook's shapes (api/types.ts) from local records, so the logbook, day and profile screens render either
 * backend unchanged.
 */

export type RecordIndex = {
  byDate: Map<string, LocalAscent[]>; // YYYY-MM-DD → entries, oldest first
  dates: string[]; // ascending
  streaks: { start_date: string; end_date: string; days_count: number }[];
};

let lastItems: LocalAscent[] | null = null;
let lastIndex: RecordIndex | null = null;

/** Index records by local date. Memoised on the items array (it's immutable per change). */
export function indexRecords(items: LocalAscent[]): RecordIndex {
  if (items === lastItems && lastIndex) return lastIndex;
  const byDate = new Map<string, LocalAscent[]>();
  for (let i = items.length - 1; i >= 0; i--) {
    const a = items[i];
    const d = ymd(new Date(a.ts));
    const list = byDate.get(d);
    if (list) list.push(a);
    else byDate.set(d, [a]);
  }
  const dates = [...byDate.keys()].sort();
  lastItems = items;
  lastIndex = { byDate, dates, streaks: weeklyStreaks(dates) };
  return lastIndex;
}

const dayNo = (date: string) => Math.round(parseYmd(date).getTime() / 86_400_000);
const STREAK_GAP = 7;

/**
 * Streaks: runs of climbing days at most 7 days apart, two days or more.
 */
function weeklyStreaks(dates: string[]) {
  const out: RecordIndex['streaks'] = [];
  let start = 0;
  for (let i = 1; i <= dates.length; i++) {
    if (i < dates.length && dayNo(dates[i]) - dayNo(dates[i - 1]) <= STREAK_GAP) continue;
    if (i - start > 1) out.push({ start_date: dates[start], end_date: dates[i - 1], days_count: i - start });
    start = i;
  }
  return out;
}

const sent = (a: LocalAscent) => a.outcome !== 'attempt';

function best(entries: LocalAscent[]) {
  let b: LocalAscent | null = null;
  for (const a of entries) if (sent(a) && a.route.gi >= 0 && (!b || a.route.gi > b.route.gi)) b = a;
  return b;
}

export function monthFromRecords(ix: RecordIndex, y: number, m: number): LogbookMonth {
  const prefix = `${y}-${pad(m)}`;
  const days: LogbookMonth['days'] = [];
  const all: LocalAscent[] = [];
  for (const date of ix.dates) {
    if (!date.startsWith(prefix)) continue;
    const entries = ix.byDate.get(date)!;
    all.push(...entries);
    const b = best(entries);
    days.push({
      day: date,
      total_score: entries.reduce((n, a) => n + (a.points ?? 0), 0),
      attempts_count: entries.reduce((n, a) => n + a.tries, 0),
      climb_types: [...new Set(entries.map((a) => a.route.type))] as ClimbType[],
      best_grade_value: b?.route.grade ?? null,
      best_grade_internal: b?.route.gi ?? null,
      venues_count: new Set(entries.map((a) => a.venueId)).size,
    });
  }
  const b = best(all);
  const end = `${prefix}-31`;
  const start = `${prefix}-01`;
  return {
    summary: {
      total_score: days.reduce((n, d) => n + d.total_score, 0),
      attempts_count: days.reduce((n, d) => n + d.attempts_count, 0),
      best_grade_value: b?.route.grade ?? null,
      best_grade_internal: b?.route.gi ?? null,
    },
    days: days.reverse(),
    // a streak is listed in the months it starts and ends in
    streaks: ix.streaks.filter((s) => (s.start_date >= start && s.start_date <= end) || (s.end_date >= start && s.end_date <= end)),
  };
}

const dayPath = (d: string | undefined) => (d ? `/logbook/${d.replace(/-/g, '/')}` : null);

export function dayFromRecords(ix: RecordIndex, date: string): LogbookDay {
  const entries = ix.byDate.get(date) ?? [];
  const i = ix.dates.indexOf(date);
  // nearest climbing days either side (works for dates with no entries too)
  let lo = i;
  if (i < 0) {
    lo = ix.dates.findIndex((d) => d > date);
    lo = lo < 0 ? ix.dates.length : lo;
  }
  const prev = ix.dates[(i < 0 ? lo : i) - 1];
  const next = ix.dates[i < 0 ? lo : i + 1];

  const byVenue = new Map<string, LocalAscent[]>();
  for (const a of entries) {
    const list = byVenue.get(a.venueId);
    if (list) list.push(a);
    else byVenue.set(a.venueId, [a]);
  }
  const sessions: DaySession[] = [...byVenue.values()].map((list) => {
    const attempts: DayAttempt[] = list.map((a) => ({
      uuid: a.id,
      route: {
        uuid: a.route.id,
        name: a.route.name,
        climb_type: a.route.type,
        colors: a.route.color,
        grade_system: a.route.system,
        grade_value: a.route.grade,
        zone: a.route.zone ? { uuid: '', name: a.route.zone } : null,
        circuit: a.route.circuit ? { uuid: '', name: a.route.circuit } : null,
      },
      timestamp: new Date(a.ts).toISOString(),
      success: sent(a),
      count: a.tries,
      is_repeat: false,
      is_first_attempt: a.outcome === 'flash',
      score: a.points ?? 0,
    }));
    return {
      venue: { uuid: list[0].venueId, name: list[0].venueName, logo: null },
      attempts,
      summary: { ...summariseEntries(list), average_grade_value: null },
    };
  });
  return { prev_day: dayPath(prev), next_day: dayPath(next), sessions };
}

/** Summary of a group of entries (a day, or a stored session). */
export function summariseEntries(list: LocalAscent[]) {
  const sends = list.filter(sent);
  const b = best(list);
  return {
    total_score: list.reduce((n, a) => n + (a.points ?? 0), 0),
    attempts_count: list.reduce((n, a) => n + a.tries, 0),
    successes_count: sends.length,
    flashes_count: list.filter((a) => a.outcome === 'flash').length,
    best_grade_value: b?.route.grade ?? null,
    best_grade_internal: b?.route.gi ?? null,
    // distinct routes sent / distinct routes tried
    success_rate: new Set(sends.map((a) => a.route.id)).size / Math.max(1, new Set(list.map((a) => a.route.id)).size),
  };
}

/** Profile stats for one discipline, from local records. */
export function statsFromRecords(items: LocalAscent[], type: ClimbType) {
  let attempts = 0;
  let sends = 0;
  let flashes = 0;
  let score = 0;
  for (const a of items) {
    if (a.route.type !== type) continue;
    attempts += a.tries;
    if (sent(a)) sends++;
    if (a.outcome === 'flash') flashes++;
    score += a.points ?? 0;
  }
  return { attempts_count: attempts, successes_count: sends, flashes_count: flashes, total_score: score };
}
