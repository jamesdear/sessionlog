import { CATALOGUE } from './catalogue';

/**
 * What you hang from. A board is a set of holds; a place (places.ts) has one or more
 * boards, and you choose among them at the start of a workout. Pure (no React).
 *
 *   edges     no particular board: any edge, chosen by depth (a portable edge, a lift block,
 *             a board whose holds you only know by size)
 *   bm1000    Beastmaker 1000, holds as Beastmaker names them. Beastmaker doesn't publish
 *             depths; only the small 4-finger pockets (10 mm) are known.
 *   hanging   loose holds hanging from a bar (blocks, pinches, balls): no fixed set, each
 *             place keeps its own list, named by hand (store.ts)
 */

export type HoldKind = 'jug' | 'sloper' | 'pocket' | 'edge' | 'pinch' | 'other';
/** Where a hold is on its board, front-on: x0, x1, y0, y1 as fractions of width and height. */
export type Shape = [number, number, number, number];
export type Hold = {
  id: string;
  name: string;
  mm: number | null;
  kind?: HoldKind;
  /** Each place the hold is on the board (a left/right pair is two). */
  shapes?: Shape[];
};
export type BoardId = string;
/**
 * A board's outline, for drawing it (BoardDiagram): its size, and how its corners round.
 * stadium: fully rounded ends; split: two halves with a gap (fractions of width, gap).
 */
export type Outline = { wMm: number; hMm: number; shape: 'stadium' | 'rounded' | 'split'; radius?: number; gap?: [number, number] };
export type Board = { id: BoardId; name: string; short: string; holds: Hold[]; note?: string; outline?: Outline };

export const EDGE_SIZES = [6, 8, 10, 12, 14, 15, 16, 18, 20, 22, 25, 30, 35, 40];
export const edgeHold = (mm: number): Hold => ({ id: `edge-${mm}`, name: `${mm} mm edge`, mm });

// Measured off Beastmaker's front-on photo (580 × 150 mm, symmetric). Which top-edge sloper
// is 20° and which 35° isn't published: the outer panels as 35° is a best guess.
const pair = (x0: number, x1: number, y0: number, y1: number): Shape[] => [
  [x0, x1, y0, y1],
  [1 - x1, 1 - x0, y0, y1],
];
const BM1000_SHAPES: Record<string, Shape[]> = {
  jug: pair(0.03, 0.205, 0, 0.17),
  'sloper-35': pair(0.232, 0.373, 0.035, 0.17),
  'sloper-20': [[0.373, 0.627, 0.035, 0.17]],
  'pocket-4-med': pair(0.038, 0.177, 0.2, 0.34),
  'pocket-3-top': pair(0.378, 0.482, 0.2, 0.34),
  'pocket-4-deep': pair(0.022, 0.169, 0.43, 0.59),
  'pocket-2-deep': pair(0.193, 0.27, 0.43, 0.59),
  'pocket-3-deep': pair(0.29, 0.4, 0.43, 0.59),
  'pocket-4-vdeep': [[0.421, 0.579, 0.43, 0.59]],
  'pocket-4-small': pair(0.106, 0.262, 0.73, 0.87),
  'pocket-2-med': pair(0.283, 0.361, 0.73, 0.87),
  'pocket-3-med': pair(0.383, 0.49, 0.73, 0.87),
};
const kindOf = (id: string): HoldKind => (id === 'jug' ? 'jug' : id.startsWith('sloper') ? 'sloper' : id.startsWith('pocket') ? 'pocket' : 'other');

const BM1000: Hold[] = [
  { id: 'jug', name: 'Jugs', mm: null },
  { id: 'sloper-20', name: '20° sloper', mm: null },
  { id: 'sloper-35', name: '35° sloper', mm: null },
  { id: 'pocket-4-vdeep', name: 'Very deep 4-finger (middle)', mm: null },
  { id: 'pocket-4-deep', name: 'Deep 4-finger', mm: null },
  { id: 'pocket-4-med', name: 'Medium 4-finger', mm: null },
  { id: 'pocket-4-small', name: 'Small 4-finger', mm: 10 },
  { id: 'pocket-3-deep', name: 'Deep 3-finger', mm: null },
  // the top row's middle pair: on the board, not in Beastmaker's list of holds
  { id: 'pocket-3-top', name: 'Top 3-finger', mm: null },
  { id: 'pocket-3-med', name: 'Medium 3-finger', mm: null },
  { id: 'pocket-2-deep', name: 'Deep 2-finger', mm: null },
  { id: 'pocket-2-med', name: 'Medium 2-finger', mm: null },
];

export const BOARDS: Board[] = [
  { id: 'edges', name: 'Edge', short: 'Edge', holds: EDGE_SIZES.map(edgeHold), note: 'Any edge, by its depth' },
  {
    id: 'bm1000',
    name: 'Beastmaker 1000',
    short: 'BM1000',
    holds: BM1000.map((h) => ({ ...h, kind: kindOf(h.id), shapes: BM1000_SHAPES[h.id] })),
    outline: { wMm: 580, hMm: 150, shape: 'stadium', radius: 0.4 },
  },
  ...CATALOGUE,
  { id: 'hanging', name: 'Hanging holds', short: 'Hanging', holds: [], note: 'Loose holds hanging from a bar' },
];

export const board = (id: string) => BOARDS.find((b) => b.id === id) ?? BOARDS[0];

export type GripId = 'half' | 'open' | 'drag3' | 'full' | 'front3' | 'front2' | 'middle2' | 'pinch' | 'sloper' | 'jug';
export const GRIPS: { id: GripId; label: string }[] = [
  { id: 'half', label: 'Half crimp' },
  { id: 'open', label: 'Open hand' },
  { id: 'drag3', label: '3-finger drag' },
  { id: 'full', label: 'Full crimp' },
  { id: 'front3', label: 'Front 3' },
  { id: 'front2', label: 'Front 2' },
  { id: 'middle2', label: 'Middle 2' },
  { id: 'pinch', label: 'Pinch' },
  { id: 'sloper', label: 'Sloper' },
  { id: 'jug', label: 'Jug' },
];
export const gripLabel = (id: string) => GRIPS.find((g) => g.id === id)?.label ?? id;

/**
 * The hold to suggest for a step on a board: the one it was last done on, else the one
 * closest in depth to what the step asks for (of those with a known depth), else the first.
 */
export function suggestHold(holds: Hold[], want: { mm: number | null; grip: string }, lastHoldId?: string | null): Hold | null {
  if (!holds.length) return null;
  const last = lastHoldId ? holds.find((h) => h.id === lastHoldId) : null;
  if (last) return last;
  if (want.grip === 'jug') return holds.find((h) => h.id === 'jug') ?? holds[holds.length - 1];
  if (want.grip === 'sloper') return holds.find((h) => h.id.startsWith('sloper')) ?? holds[0];
  if (want.mm != null) {
    const sized = holds.filter((h) => h.mm != null);
    if (sized.length) return sized.reduce((a, b) => (Math.abs(b.mm! - want.mm!) < Math.abs(a.mm! - want.mm!) ? b : a));
  }
  return holds[0];
}
