import { addSheetMirror } from '../personal/sync';
import { STYLE_LABEL } from './bleau/model';
import { useBleau } from './bleau/store';
import { useMoon } from './moonboard/store';
import { useTopo } from './topo/store';
import { useEighta } from './eighta/store';

/**
 * The read-only sources, each written to its own tab of the Google Sheet when it's ticked
 * (personal/sync.ts rewrites a tab when its rows change). Never merged with the gym climbs,
 * and never read back: the sheet is an export.
 */
const newestFirst = <T extends { ymd: string }>(list: T[]) => [...list].sort((a, b) => (a.ymd < b.ymd ? 1 : a.ymd > b.ymd ? -1 : 0));
const s = (v: unknown) => (v == null ? '' : String(v));
const never = () => () => {};

export function registerSheetMirrors() {
  addSheetMirror({
    key: 'font',
    label: 'Font (bleau.info)',
    sheet: 'Font (bleau.info)',
    cols: ['date', 'area', 'problem', 'grade', 'my_grade', 'style', 'rating', 'remark', 'link', 'id'],
    rows: () =>
      newestFirst(useBleau.getState().entries).map((e) => [
        e.ymd, e.areaName, e.name, e.grade, s(e.myGrade), STYLE_LABEL[e.style] ?? e.style, s(e.rating), s(e.remark), `https://bleau.info/${e.problemId}.html`, e.problemId,
      ]),
    subscribe: (fn) => useBleau.subscribe((st, prev) => st.entries !== prev.entries && fn()),
  });
  addSheetMirror({
    key: 'topo',
    label: 'Outdoors (The Topo)',
    sheet: 'The Topo',
    cols: ['date', 'crag', 'route', 'type', 'grade', 'my_grade', 'style', 'comment', 'link', 'id'],
    rows: () =>
      newestFirst(useTopo.getState().entries).map((e) => [
        e.ymd, e.crag, e.name, e.genre, e.grade, s(e.myGrade), e.styleLabel, s(e.comment), `https://thetopo.com${e.path}`, e.id,
      ]),
    subscribe: (fn) => useTopo.subscribe((st, prev) => st.entries !== prev.entries && fn()),
  });
  addSheetMirror({
    key: 'eighta',
    label: 'Outdoors (8a.nu)',
    sheet: '8a.nu',
    cols: ['date', 'crag', 'sector', 'area', 'country', 'name', 'type', 'grade', 'style', 'tries', 'rating', 'comment', 'id'],
    rows: () =>
      newestFirst(useEighta.getState().entries).map((e) => [
        e.ymd, e.crag, s(e.sector), s(e.area), s(e.country), e.name, e.category === 'bouldering' ? 'Boulder' : 'Sport', e.grade, e.style, s(e.tries), s(e.rating), s(e.comment), e.id,
      ]),
    subscribe: (fn) => useEighta.subscribe((st, prev) => st.entries !== prev.entries && fn()),
  });
  // bundled with the app (none on the web), so it only changes with a new build
  if (useMoon.getState().entries.length)
    addSheetMirror({
      key: 'moon',
      label: 'MoonBoard',
      sheet: 'MoonBoard',
      cols: ['date', 'problem', 'setter', 'grade', 'font', 'my_font', 'outcome', 'tries', 'moonboard_says', 'angle', 'board', 'id'],
      rows: () =>
        newestFirst(useMoon.getState().entries).map((e) => [
          e.ymd, e.name, e.setter, e.grade, e.font, s(e.userFont), e.outcome, s(e.tries), e.label, s(e.angle), e.board, e.sourceId,
        ]),
      subscribe: never,
    });
}
