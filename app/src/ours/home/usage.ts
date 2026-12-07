import type { OurSessionView } from '../data';
import { DAY } from '../lib/dashboard';

/**
 * Which activities someone uses, worked out from what they log and what they've linked: Home
 * shows a card for each one in use, so a gym-only climber sees one card and someone who
 * trains, boards and goes to Font sees four. Nothing to set up and nothing to hide.
 *
 *   in use   logged within its window, or its account is linked (even with nothing read yet)
 *   fading   logged before, but not within its window: a quiet line, not a card
 *
 * Outdoor activities get a year, because they're seasonal: a winter at the gym shouldn't
 * forget Font.
 */

/** The activities Home knows how to show, and the session field that holds each. */
export const HOME_ACTIVITIES = ['bouldering', 'training', 'moonboard', 'font', 'outdoor'] as const;
export type HomeActivity = (typeof HOME_ACTIVITIES)[number];

const WINDOW: Record<HomeActivity, number> = {
  bouldering: 90 * DAY,
  training: 90 * DAY,
  moonboard: 90 * DAY,
  font: 365 * DAY,
  outdoor: 365 * DAY,
};

/** A linked account: when it was last read (null: linked, never read yet). */
export type Link = { lastRead: number | null };
export type Links = Partial<Record<'moonboard' | 'font' | 'outdoor', Link>>;

export type Use = { id: HomeActivity; last: number | null; link: Link | null };

export const holds = (v: OurSessionView, id: HomeActivity) =>
  id === 'bouldering'
    ? v.ascents.length > 0
    : id === 'training'
      ? v.training.length > 0
      : id === 'moonboard'
        ? v.moon.length > 0
        : id === 'font'
          ? v.bleau.length > 0
          : v.topo.length > 0;

/** When each activity was last logged (newest-first views, so the first hit is the latest). */
function lastLogged(views: OurSessionView[]): Map<HomeActivity, number> {
  const out = new Map<HomeActivity, number>();
  for (const v of views) {
    for (const id of HOME_ACTIVITIES) if (!out.has(id) && holds(v, id)) out.set(id, v.start);
    if (out.size === HOME_ACTIVITIES.length) break;
  }
  return out;
}

/** In use (most recent first; linked-but-empty last) and fading (most recent first). */
export function activityUse(views: OurSessionView[], links: Links, now: number): { inUse: Use[]; fading: Use[] } {
  const last = lastLogged(views);
  const inUse: Use[] = [];
  const fading: Use[] = [];
  for (const id of HOME_ACTIVITIES) {
    const t = last.get(id) ?? null;
    const link = (links as Record<string, Link | undefined>)[id] ?? null;
    const u = { id, last: t, link };
    if ((t != null && now - t <= WINDOW[id]) || link) inUse.push(u);
    else if (t != null) fading.push(u);
  }
  const recent = (a: Use, b: Use) => (b.last ?? -Infinity) - (a.last ?? -Infinity);
  return { inUse: inUse.sort(recent), fading: fading.sort(recent) };
}
