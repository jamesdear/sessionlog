import { hasGymApp } from '../api/client';
import { addServerPull, addServerSource } from '../personal/server';
import { climbFromRow, type Row } from '../personal/serverRows';
import { mergeChanges, unqueue } from '../store/records';
import { kv } from '../store/kv';
import { type BleauEntry, useBleau } from './bleau/store';
import { useMoon } from './moonboard/store';
import { useTopo } from './topo/store';
import { type EightaEntry, useEighta } from './eighta/store';

/**
 * Copies of what's kept elsewhere, for the person's own database (personal/server.ts,
 * server/schema/001_initial.sql): outdoor ticks, MoonBoard climbs, and the person's settings.
 * Sent when they change. Outdoor ticks come back to a device where that account isn't linked
 * (signed in somewhere new), and gym climbs to one with no gym app linked: there's nowhere else
 * for it to read them.
 */
const n = <T>(v: T | undefined) => (v === undefined ? null : v);

/** A persisted store's saved state, as JSON, without the version wrapper. */
function saved(key: string): string | null {
  const raw = kv.getString(key);
  if (!raw) return null;
  try {
    return JSON.stringify(JSON.parse(raw).state ?? null);
  } catch {
    return null;
  }
}

/** Rows read back into a list kept newest first: changed ones replace, deleted ones go. */
function mergeRows<E>(list: E[], rows: Row[], key: (e: E) => string, from: (r: Row) => E, ymd: (e: E) => string): E[] {
  const by = new Map(list.map((e) => [key(e), e]));
  for (const r of rows) {
    if (r.deleted) by.delete(String(r.id));
    else by.set(String(r.id), from(r));
  }
  return [...by.values()].sort((a, b) => ymd(b).localeCompare(ymd(a)));
}
const s = (v: Row[string]) => (v == null ? null : String(v));
/** Local midnight of a YYYY-MM-DD day (as the bleau and Topo syncs keep it). */
const midnight = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
};

export function registerServerSources() {
  // gym climbs, on a device with no gym app linked: from here. Never queued for one (they're
  // there already, or were logged where it isn't), so linking it later can't send them twice.
  addServerPull({
    table: 'climbs',
    when: () => !hasGymApp(),
    apply: (rows) => {
      const changes = rows.map(climbFromRow);
      mergeChanges(changes, { origin: 'server' });
      for (const c of changes) unqueue('gymApp', c.id);
    },
  });
  addServerSource({
    table: 'bleau_ticks',
    pull: {
      when: () => !useBleau.getState().username,
      apply: (rows) =>
        useBleau.setState({
          entries: mergeRows(
            useBleau.getState().entries,
            rows,
            (e) => e.problemId,
            (r) => ({
              problemId: String(r.id), ymd: String(r.ymd), name: String(r.name), grade: String(r.grade), myGrade: s(r.my_grade),
              areaId: String(r.area_id), areaName: String(r.area_name), style: s(r.style) as BleauEntry['style'],
              rating: r.rating == null ? null : Number(r.rating), remark: s(r.remark), dateMs: midnight(String(r.ymd)),
            }),
            (e) => e.ymd,
          ),
        }),
    },
    rows: () =>
      useBleau.getState().entries.map(
        (e): Row => ({
          id: e.problemId, ymd: e.ymd, name: e.name, grade: e.grade, my_grade: n(e.myGrade), area_id: e.areaId, area_name: e.areaName,
          style: n(e.style), rating: n(e.rating), remark: n(e.remark),
        }),
      ),
  });
  addServerSource({
    table: 'topo_ticks',
    pull: {
      when: () => !useTopo.getState().username,
      apply: (rows) =>
        useTopo.setState({
          entries: mergeRows(
            useTopo.getState().entries,
            rows,
            (e) => e.id,
            (r) => ({
              id: String(r.id), ymd: String(r.ymd), path: String(r.path), name: String(r.name), grade: String(r.grade), myGrade: s(r.my_grade),
              crag: String(r.crag), genre: String(r.genre), style: String(r.style), styleLabel: String(r.style_label), comment: s(r.comment),
              dateMs: midnight(String(r.ymd)),
            }),
            (e) => e.ymd,
          ),
        }),
    },
    rows: () =>
      useTopo.getState().entries.map(
        (e): Row => ({
          id: e.id, ymd: e.ymd, path: e.path, name: e.name, grade: e.grade, my_grade: n(e.myGrade), crag: e.crag, genre: e.genre,
          style: e.style, style_label: e.styleLabel, comment: n(e.comment),
        }),
      ),
  });
  addServerSource({
    table: 'eighta_ticks',
    rows: () =>
      useEighta.getState().entries.map(
        (e): Row => ({
          id: e.id, ymd: e.ymd, name: e.name, grade: e.grade, category: e.category, style: e.style, tries: n(e.tries), crag: e.crag,
          sector: n(e.sector), area: n(e.area), country: n(e.country), rating: n(e.rating), comment: n(e.comment),
        }),
      ),
    pull: {
      when: () => !useEighta.getState().username,
      apply: (rows) =>
        useEighta.setState({
          entries: mergeRows(
            useEighta.getState().entries,
            rows,
            (e) => e.id,
            (r): EightaEntry => ({
              id: String(r.id), ymd: String(r.ymd), name: String(r.name), grade: String(r.grade), category: String(r.category), style: String(r.style),
              tries: r.tries == null ? null : Number(r.tries), crag: String(r.crag), sector: s(r.sector), area: s(r.area), country: s(r.country),
              rating: r.rating == null ? null : Number(r.rating), comment: s(r.comment), dateMs: midnight(String(r.ymd)),
            }),
            (e) => e.ymd,
          ),
        }),
    },
  });
  // bundled with the phone app (none on the web): never send deletions from a device that has none
  if (useMoon.getState().entries.length)
    addServerSource({
      table: 'moon_climbs',
      rows: () =>
        useMoon.getState().entries.map(
          (e): Row => ({
            id: e.sourceId, ymd: e.ymd, name: e.name, setter: e.setter, grade_font: e.font, grade_v: e.grade, my_font: n(e.userFont),
            outcome: e.outcome, tries: e.tries, label: e.label, angle: e.angle, board: e.board,
          }),
        ),
    });
  addServerSource({
    table: 'settings',
    rows: () =>
      (['hangboard', 'prefs', 'training'] as const).flatMap((id) => {
        const value = saved(id);
        return value ? [{ id, value } as Row] : [];
      }),
  });
}
