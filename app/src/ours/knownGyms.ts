import type { ActivityId } from './activities';
import type { BoardId } from './hangboard/boards';
import type { Layout } from './layouts';

/**
 * What's known about particular gyms, by venue id, set by hand until each gym keeps its own
 * (its page, edited by the people who climb there). None yet.
 */

/** How a gym's area maps fit together (layouts.ts), arranged by hand. */
export const KNOWN_LAYOUTS: Record<string, Layout> = {};

/** What a gym doesn't have (everything else is offered: places.ts). */
export const GYM_LACKS: Record<string, ActivityId[]> = {};

/** The boards a gym has, until you say otherwise (hangboard/store.ts, training/kit.ts). */
export const GYM_BOARDS: Record<string, BoardId[]> = {};
