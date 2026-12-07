import type { TopoEntry } from '../topo/model';

/**
 * 8a.nu ticks, as the data server gives them (server/eighta.py), and how they join the app's
 * other outdoor ticks. 8a.nu leaves out projects and repeats, so each is a first send. Pure, so
 * scripts test it.
 */

export type EightaTick = {
  /** '<platform>:<ascent id>' ('eight_a:11528010'; vertical_life for ticks logged in Vertical-Life). */
  id: string;
  /** YYYY-MM-DD: 8a.nu keeps no time. */
  ymd: string;
  name: string;
  /** Font for boulders ('7B+'), French for routes ('7c'). */
  grade: string;
  category: 'bouldering' | 'sportclimbing' | string;
  /** onsight | flash | redpoint | toprope | go, or 8a.nu's own code. */
  style: string;
  tries: number | null;
  crag: string;
  sector: string | null;
  area: string | null;
  country: string | null;
  rating: number | null;
  comment: string | null;
};

export type EightaEntry = EightaTick & { /** Local midnight of the tick's day. */ dateMs: number };

const SLUG = /^[a-z0-9][a-z0-9_-]{0,79}$/;

/** The username from what someone types: the slug itself, or a link to their profile. */
export function eightaUsername(input: string): string {
  const s = input.trim();
  const m = s.match(/8a\.nu\/(?:[a-z]{2}\/)?user\/([^/?#\s]+)/i);
  const slug = (m ? decodeURIComponent(m[1]) : s.replace(/^@/, '')).toLowerCase();
  if (!SLUG.test(slug)) throw new Error('That isn’t an 8a.nu username. It’s the part after 8a.nu/user/ in your profile’s link.');
  return slug;
}

const STYLE: Record<string, string> = { onsight: 'Onsight', flash: 'Flash', redpoint: 'Redpoint', toprope: 'Top rope', go: 'Go' };

/** An 8a.nu tick as an outdoor tick (shown, joined to sessions and scored like The Topo's). */
export function asOutdoor(e: EightaEntry, username: string): TopoEntry {
  const boulder = e.category === 'bouldering';
  return {
    id: `8a:${e.id}`,
    ymd: e.ymd,
    dateMs: e.dateMs,
    path: '',
    url: `https://www.8a.nu/user/${username}/${boulder ? 'bouldering' : 'sportclimbing'}`,
    source: '8a',
    name: e.name,
    grade: e.grade,
    myGrade: null,
    crag: e.crag,
    genre: boulder ? 'Boulder' : 'Sport',
    style: e.style,
    styleLabel: STYLE[e.style] ?? e.style,
    comment: e.comment,
  };
}

const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b(ss|sit|sit start|assis)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

/**
 * The Topo's ticks and 8a.nu's together. A climb logged on both (or on bleau.info as well, for
 * Font) shows once: an 8a.nu tick on the same day with the same name as one from The Topo or
 * bleau.info is left out, so it isn't counted or scored twice.
 */
export function outdoorTicks(topo: TopoEntry[], eighta: EightaEntry[], username: string | null, bleau: { ymd: string; name: string }[]): TopoEntry[] {
  if (!eighta.length || !username) return topo;
  const seen = new Set([...topo, ...bleau].map((t) => `${t.ymd}|${norm(t.name)}`));
  const extra = eighta.filter((e) => !seen.has(`${e.ymd}|${norm(e.name)}`)).map((e) => asOutdoor(e, username));
  return [...topo, ...extra].sort((a, b) => (a.ymd < b.ymd ? 1 : a.ymd > b.ymd ? -1 : 0));
}
