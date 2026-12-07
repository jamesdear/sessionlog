import type { ClimbType, GradesResponse } from '../api/types';

/**
 * Gym grades: every system maps label → internal number
 * (`/grades` → mappings[SYSTEM][label]). Routes carry `grade_internal`, so
 * converting to any display system = nearest label by internal value.
 */
export type GradeTable = {
  systems: Record<string, string[]>; // ordered labels
  map: Record<string, Record<string, number>>;
  labels: Record<string, string>; // custom system display names
};

export function buildGradeTable(g: GradesResponse): GradeTable {
  const systems: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(g)) if (Array.isArray(v)) systems[k] = v as string[];
  const labels: Record<string, string> = {};
  for (const [k, v] of Object.entries(g.custom_systems ?? {})) labels[k] = v.label;
  return { systems, map: g.mappings ?? {}, labels };
}

export const DISPLAY_SYSTEMS: { id: string; label: string; for: ClimbType[] }[] = [
  { id: 'FONT', label: 'Font (F6a)', for: ['BOULDER'] },
  { id: 'HUECO', label: 'V-scale (V4)', for: ['BOULDER'] },
  { id: 'FRENCH', label: 'French (6a+)', for: ['SPORT', 'LEAD', 'AUTOBELAY'] },
  { id: 'YDS', label: 'YDS (5.10a)', for: ['SPORT', 'LEAD', 'AUTOBELAY'] },
  { id: 'UIAA', label: 'UIAA', for: ['SPORT', 'LEAD', 'AUTOBELAY'] },
  { id: 'EWBANK', label: 'Ewbank', for: ['SPORT', 'LEAD', 'AUTOBELAY'] },
];

export function internalOf(t: GradeTable | undefined, system: string | null, label: string | number | null) {
  if (!t || !system || label == null) return null;
  const v = t.map[system]?.[String(label)];
  return v ?? null;
}

const memo = new Map<string, string | null>();

export function labelFor(t: GradeTable | undefined, system: string, internal: number | null): string | null {
  if (!t || internal == null) return null;
  const k = system + '|' + internal;
  const hit = memo.get(k);
  if (hit !== undefined) return hit;
  const m = t.map[system];
  if (!m) return null;
  let best: string | null = null;
  let bestD = Infinity;
  for (const label of t.systems[system] ?? Object.keys(m)) {
    const d = Math.abs(m[label] - internal);
    if (d < bestD) {
      bestD = d;
      best = label;
    }
  }
  memo.set(k, best);
  return best;
}

/**
 * The display-system grade a route falls into, as that grade's internal value
 * (-1 when ungraded). Routes graded in another system land on the nearest grade,
 * so every route sits in exactly one bucket of the display system.
 */
export function bucketGi(t: GradeTable | undefined, system: string, internal: number): number {
  if (internal < 0) return -1;
  const label = labelFor(t, system, internal);
  const v = label != null ? t?.map[system]?.[label] : undefined;
  return v ?? internal; // no table yet / unknown system: fall back to the raw value
}

/** Ordered buckets for a grade pyramid in a display system. */
export function bucketsFor(t: GradeTable | undefined, system: string): { label: string; internal: number }[] {
  if (!t) return [];
  const m = t.map[system] ?? {};
  return (t.systems[system] ?? []).map((label) => ({ label, internal: m[label] })).filter((b) => b.internal != null);
}

export function defaultSystem(type: ClimbType) {
  return type === 'BOULDER' ? 'FONT' : 'FRENCH';
}
