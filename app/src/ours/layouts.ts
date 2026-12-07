import type { VenueMap } from '../api/types';
import { KNOWN_LAYOUTS } from './knownGyms';

/**
 * How a gym's area maps fit together into one plan of the whole centre. A gym's data has only
 * separate area maps, with nothing saying where they sit, so a gym's layout is arranged by
 * hand: each area's centre (x, y) on a shared canvas, its rotation in degrees, its scale,
 * and whether it's mirrored. Gyms without one get every area stacked (autoLayout).
 */
export type Placement = { x: number; y: number; rotate: number; scale: number; mirror: boolean };
export type Layout = Record<string, Placement>;

const LAYOUTS = KNOWN_LAYOUTS;

/** Every area one under another, at the same width. */
export function autoLayout(maps: VenueMap[]): Layout {
  const W = 400;
  const out: Layout = {};
  let y = 0;
  for (const m of maps) {
    const scale = W / m.width;
    out[m.uuid] = { x: W / 2, y: y + (m.height * scale) / 2, rotate: 0, scale, mirror: false };
    y += m.height * scale + 24;
  }
  return out;
}

/** The layout for a gym's areas: its hand-made one if it has one that covers them all, else stacked. */
export function layoutFor(venueId: string | null, maps: VenueMap[]): Layout {
  const own = venueId ? LAYOUTS[venueId] : undefined;
  return own && maps.every((m) => own[m.uuid]) ? own : autoLayout(maps);
}

/** The box an area takes up on the canvas once rotated and scaled. */
export function areaBox(m: Pick<VenueMap, 'width' | 'height'>, p: Placement) {
  const a = (p.rotate * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  const hw = ((m.width * c + m.height * s) * p.scale) / 2;
  const hh = ((m.width * s + m.height * c) * p.scale) / 2;
  return { x0: p.x - hw, y0: p.y - hh, x1: p.x + hw, y1: p.y + hh };
}
