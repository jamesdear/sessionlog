/**
 * Outdoor ticks away from Font (a route or boulder, its crag, the day and how it went), as
 * SessionLog keeps them. The Topo's tick list is where they come from first; 8a.nu ticks join
 * them in the same shape (eighta/parse.ts). Pure, so scripts test it.
 */

export type TopoTick = {
  /** Route path and date ("powerlines-16423/foreign-invasion@2026-07-31"): a route ticked twice is two ticks. */
  id: string;
  /** The route's page, from the site root. */
  path: string;
  name: string;
  /** The route's grade ("7A"), and mine when I graded it differently. */
  grade: string;
  myGrade: string | null;
  crag: string;
  /** Boulder, Sport, Trad… as The Topo calls it. */
  genre: string;
  /** onsight | flash | redpoint | toprope | …, as The Topo's CSS class has it. */
  style: string;
  /** How The Topo writes the style ("Red point"). */
  styleLabel: string;
  comment: string | null;
  /** YYYY-MM-DD. */
  ymd: string;
  /** Where it's logged, when not The Topo (an 8a.nu tick shown alongside: eighta/parse.ts). */
  source?: '8a';
  /** Its page, when not The Topo's (path then is empty). */
  url?: string;
};

export type TopoEntry = TopoTick & { /** Local midnight of the tick's day. */ dateMs: number };

const KINDS = '(?:bouldering|boulders?|sport|trad|climbing|multi-?pitch)';
const KIND_SUFFIX = new RegExp(`\\s+-\\s+${KINDS}(?:\\s*(?:,|&|and)\\s*${KINDS})*$`, 'i');
/** A crag as a place name, without the kinds of climbing: "ROADCREW - Bouldering, Sport & Trad" → "ROADCREW". */
export const cragPlace = (crag: string) => crag.replace(KIND_SUFFIX, '').trim() || crag;

/** Whether a tick was sent first go (flash or onsight). */
export const firstGo = (t: Pick<TopoTick, 'style'>) => t.style === 'flash' || t.style === 'onsight';
