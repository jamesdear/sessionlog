import { board, EDGE_SIZES, edgeHold, type Hold } from '../hangboard/boards';
import { GYM_BOARDS } from '../knownGyms';

/**
 * Training kit (TRAINING.md §3): what kind of equipment there is, and the items at a place.
 * Pure (no React), so scripts test it.
 *
 * An item's positions (holds, edges, rungs) come from the hold catalogue when it's a known
 * board (hangboard/boards.ts: a Beastmaker's holds, or "any edge by depth"), or are named by
 * hand (loose holds, a block's edges). An unknown depth stays null, never guessed.
 */

export type EquipmentTypeId =
  | 'hangboard'
  | 'hanging-holds'
  | 'pickup-block'
  | 'lifting-edge'
  | 'campus'
  | 'pullup-bar'
  | 'rings'
  | 'dumbbell'
  | 'kettlebell'
  | 'barbell'
  | 'cable'
  | 'bench'
  | 'none';

export type EquipmentType = {
  id: EquipmentTypeId;
  name: string;
  /** Holds or edges to pick from: a known board's, named by hand, or none. */
  positions: 'board' | 'named' | 'none';
  /** Edges by depth come ready to pick (any block or edge has some depth), besides any named. */
  depths?: boolean;
  /** A word for one of its positions ("hold", "edge", "rung"). */
  positionWord?: string;
};

export const EQUIPMENT_TYPES: EquipmentType[] = [
  { id: 'hangboard', name: 'Hangboard', positions: 'board', positionWord: 'hold' },
  { id: 'hanging-holds', name: 'Hanging holds', positions: 'named', positionWord: 'hold' },
  { id: 'pickup-block', name: 'Pickup block', positions: 'named', positionWord: 'edge', depths: true },
  { id: 'lifting-edge', name: 'Lifting edge', positions: 'named', positionWord: 'edge', depths: true },
  { id: 'campus', name: 'Campus board', positions: 'named', positionWord: 'rung' },
  { id: 'pullup-bar', name: 'Pull-up bar', positions: 'none' },
  { id: 'rings', name: 'Rings', positions: 'none' },
  { id: 'dumbbell', name: 'Dumbbells', positions: 'none' },
  { id: 'kettlebell', name: 'Kettlebells', positions: 'none' },
  { id: 'barbell', name: 'Barbell', positions: 'none' },
  { id: 'cable', name: 'Cable machine', positions: 'none' },
  { id: 'bench', name: 'Bench', positions: 'none' },
  { id: 'none', name: 'No equipment', positions: 'none' },
];
export const equipmentType = (id: string): EquipmentType => EQUIPMENT_TYPES.find((t) => t.id === id) ?? EQUIPMENT_TYPES[EQUIPMENT_TYPES.length - 1];

export type Position = Hold;

/** An item at a place: "Beastmaker 1000 at RavensWall", "Tension Block at home". */
export type Equipment = {
  id: string;
  typeId: EquipmentTypeId;
  /** The place it's at (hangboard/store.ts placeKey: a gym's venue id, 'home' or 'other'). */
  placeKey: string;
  name: string;
  /** A known board from the hold catalogue: its holds are the positions. */
  boardId?: string;
  /** A known pickup block or lifting edge (BLOCKS): its edges come with it, as positions. */
  blockId?: string;
  /** Positions named by hand (when there's no known board), or a known block's edges. */
  positions?: Position[];
  notes?: string;
};

/**
 * What can be picked on an item: a known board's holds; else those added by hand, and for a
 * block or lifting edge every edge depth too (6–40 mm), so it works without setting up.
 */
export function positionsOf(e: Pick<Equipment, 'boardId' | 'blockId' | 'positions' | 'typeId'>): Position[] {
  if (e.boardId) return board(e.boardId).holds;
  const own = e.positions ?? [];
  if (!byDepth(e)) return own;
  const taken = new Set(own.map((p) => p.mm));
  return [...own.filter((p) => p.mm == null), ...[...EDGE_SIZES.filter((mm) => !taken.has(mm)).map(edgeHold), ...own.filter((p) => p.mm != null)].sort((a, b) => a.mm! - b.mm!)];
}

/** Chosen by depth (a stepper, not a list): the plain "Edge", a pickup block, a lifting edge. */
export const byDepth = (e: Pick<Equipment, 'boardId' | 'blockId' | 'typeId'>) =>
  e.boardId === 'edges' || (!e.boardId && !!equipmentType(e.typeId).depths && (!e.blockId || !!knownBlock(e.blockId)?.adjustable));

/** Whether holds or edges can be added to an item by hand (not a known board's). */
export const canAddPositions = (e: Pick<Equipment, 'boardId' | 'typeId'>) => !e.boardId && equipmentType(e.typeId).positions === 'named';

/** An item's id that stays the same however often it's worked out: a known board at a place. */
export const boardItemId = (boardId: string, placeKey: string) => `${boardId}@${placeKey}`;

export const newEquipmentId = () => 'eq' + Math.random().toString(36).slice(2, 10);
export const newPositionId = () => 'pos' + Math.random().toString(36).slice(2, 8);

/** A known board as an item at a place. */
export function boardItem(boardId: string, placeKey: string): Equipment {
  const b = board(boardId);
  return { id: boardItemId(boardId, placeKey), typeId: 'hangboard', placeKey, name: b.name, boardId };
}

/**
 * Pickup blocks and lifting edges people commonly have, with their edges as the maker gives
 * them. A depth the maker doesn't give stays null. An adjustable edge (one that slides) is
 * chosen by depth, like any edge.
 */
export type KnownBlock = {
  id: string;
  name: string;
  maker: string;
  typeId: 'pickup-block' | 'lifting-edge';
  edges: { id: string; name: string; mm: number | null }[];
  adjustable?: boolean;
  /** What to say about its edges, when the depths alone would mislead. */
  note?: string;
};
const edge = (mm: number, name = `${mm} mm edge`) => ({ id: `e${mm}`, name, mm });
/** A grip that isn't an edge (a pinch's width isn't a depth): named, no depth. */
const grip = (id: string, name: string) => ({ id, name, mm: null });
// Sources (checked 2026-12): the makers' pages and catalogues, or the maker's copy at a retailer.
export const BLOCKS: KnownBlock[] = [
  {
    id: 'tension-block',
    name: 'The Block',
    maker: 'Tension',
    typeId: 'pickup-block',
    edges: [edge(20), edge(10), edge(8), edge(6), grip('pocket1', '1-finger pocket'), grip('pocket2', '2-finger pocket'), grip('pinch-shallow', 'Shallow pinch'), grip('pinch2', '2-finger pinch'), grip('pinch-wide', 'Wide pinch')],
  },
  {
    id: 'mxedge-lift-large',
    name: 'MXEdge Lift (large)',
    maker: 'Lattice',
    typeId: 'pickup-block',
    note: 'Lattice · MX22, MX16, MX12 edges, 3 pinches, a mono',
    // MX sizes: what a straight edge would be, by Lattice's measure (the edge isn't one depth)
    edges: [edge(22, 'MX22 edge'), edge(16, 'MX16 edge'), edge(12, 'MX12 edge'), grip('pinch-100', 'Pinch 100 mm'), grip('pinch-57', 'Pinch 57 mm'), grip('pinch-16', 'Pinch 16 mm'), grip('mono', 'Mono')],
  },
  {
    id: 'mxedge-lift-small',
    name: 'MXEdge Lift (small)',
    maker: 'Lattice',
    typeId: 'pickup-block',
    note: 'Lattice · MX18, MX14, MX8 edges, 3 pinches, a mono',
    edges: [edge(18, 'MX18 edge'), edge(14, 'MX14 edge'), edge(8, 'MX8 edge'), grip('pinch-100', 'Pinch 100 mm'), grip('pinch-57', 'Pinch 57 mm'), grip('pinch-16', 'Pinch 16 mm'), grip('mono', 'Mono')],
  },
  { id: 'yy-mini-crux', name: 'Mini Crux', maker: 'YY Vertical', typeId: 'pickup-block', edges: [edge(25), edge(20), edge(15), edge(10), grip('pinch', 'Pinch')] },
  { id: 'pocketmaster', name: 'PocketMaster', maker: 'The Climbing Doctor', typeId: 'pickup-block', edges: [edge(18), edge(14), edge(10), edge(6), grip('pinch-30', 'Pinch 30 mm'), grip('pinch-100', 'Pinch 100 mm')] },
  ...[20, 15, 10].map((mm): KnownBlock => ({ id: `kilter-foxy-${mm}`, name: `Foxy Lifting Edge ${mm}`, maker: 'Kilter Grips', typeId: 'lifting-edge', edges: [edge(mm)] })),
];
export const knownBlock = (id: string) => BLOCKS.find((b) => b.id === id) ?? null;
export const blockItemId = (blockId: string, placeKey: string) => `${blockId}@${placeKey}`;

/** A known block as an item at a place, its edges ready to pick (and to add to). */
export function blockItem(blockId: string, placeKey: string): Equipment {
  const b = knownBlock(blockId)!;
  return { id: blockItemId(b.id, placeKey), typeId: b.typeId, placeKey, name: b.name, blockId: b.id, positions: b.edges.map((x) => ({ id: `${b.id}-${x.id}`, name: x.name, mm: x.mm })) };
}

/** A place's kit until you say otherwise: what the hangboard had (boards per place). */
export function defaultKit(placeKey: string): Equipment[] {
  return (GYM_BOARDS[placeKey] ?? ['edges']).map(
    (b): Equipment =>
      b === 'hanging' ? { id: boardItemId('hanging', placeKey), typeId: 'hanging-holds', placeKey, name: 'Hanging holds', positions: [] } : boardItem(b, placeKey),
  );
}
