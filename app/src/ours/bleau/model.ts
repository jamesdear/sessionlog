/**
 * Fontainebleau ticks, as SessionLog keeps them: one per problem (bleau.info lists ascents
 * only, so every tick is a send), with how it went. Pure, so scripts test it.
 */

export type BleauStyle = 'first attempt' | 'second attempt' | 'first day' | 'after days' | "don't know";

/** One tick, from the ascents list. */
export type BleauTick = {
  /** The problem's path without .html ("canche/11057"): one tick per problem, so it's the key. */
  problemId: string;
  name: string;
  /** The problem's grade on bleau.info (Font: "6b+", or "4-" below 6a). */
  grade: string;
  areaId: string;
  areaName: string;
  /** YYYY-MM-DD. */
  ymd: string;
};

/** What only the problem page says about my tick. */
export type BleauDetails = {
  style: BleauStyle;
  /** My grade for it, when I gave one. */
  myGrade: string | null;
  /** My stars, 1–5, when I gave some. */
  rating: number | null;
  remark: string | null;
};


/** Font grades in order, as bleau.info's grading list has them ("P" last: a project). */
const ORDER = ['1', '1+', '2-', '2', '2+', '3-', '3', '3+', '4-', '4', '4+', '5-', '5', '5+'].concat(
  ...['6', '7', '8'].map((n) => ['a', 'a+', 'b', 'b+', 'c', 'c+'].map((l) => n + l)),
  '9a',
);
/** A Font grade's place in the order, for comparing (-1 when unknown). */
export const gradeRank = (g: string) => ORDER.indexOf(g.trim().toLowerCase());

/** A tick's outcome, in the app's terms: a first-go send is a flash; tries only when the style says. */
export function outcomeOf(style: BleauStyle): { outcome: 'flash' | 'top'; tries: number | null } {
  if (style === 'first attempt') return { outcome: 'flash', tries: 1 };
  if (style === 'second attempt') return { outcome: 'top', tries: 2 };
  return { outcome: 'top', tries: null };
}

/** How a style reads. */
export const STYLE_LABEL: Record<BleauStyle, string> = {
  'first attempt': 'Flash',
  'second attempt': 'Second go',
  'first day': 'Same day',
  'after days': 'Over days',
  "don't know": 'Sent',
};

export type BleauEntry = BleauTick & BleauDetails & { /** Local midnight of the tick's day. */ dateMs: number };
