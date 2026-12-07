import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import type { RouteLite } from '../api/types';
import { closeSheet } from '../components/Sheet';
import { Button, Chip, Press, Segmented, T, titleCase } from '../components/ui';
import { Progress, Sort, useFilters, type Within } from '../store/local';
import { colors, radius, space } from '../theme';

const PROGRESS: { key: Progress; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'todo', label: 'To do' },
  { key: 'tried', label: 'Projects' },
  { key: 'sent', label: 'Sent' },
];

const SORTS: { key: Sort; label: string }[] = [
  { key: 'grade-asc', label: 'Easy first' },
  { key: 'grade-desc', label: 'Hard first' },
  { key: 'newest', label: 'Newest' },
  { key: 'popular', label: 'Popular' },
];

/**
 * Grade range steps through the display system's grades that occur at this venue
 * (`steps`, from ClimbScreen); routes in other systems are bucketed to the nearest one.
 */
/**
 * `within`: offer counting only this month's or this session's climbs (SessionLog); "To do"
 * there means unsent, so it's called that.
 */
export function FilterSheet({ routes, steps, within }: { routes: RouteLite[]; steps: { gi: number; label: string }[]; within?: { session: boolean } }) {
  const f = useFilters();
  const grades = useMemo(() => steps.map((x) => [x.label, x.gi] as [string, number]), [steps]);

  const facets = useMemo(() => {
    const st = new Map<string, number>();
    const ho = new Map<string, number>();
    for (const r of routes) {
      r.styles.forEach((x) => st.set(x, (st.get(x) ?? 0) + 1));
      r.holds.forEach((x) => ho.set(x, (ho.get(x) ?? 0) + 1));
    }
    const sort = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    return { styles: sort(st), holds: sort(ho) };
  }, [routes]);

  const minIdx = f.minGi == null ? 0 : Math.max(0, grades.findIndex(([, gi]) => gi >= f.minGi!));
  const maxIdx = f.maxGi == null ? grades.length - 1 : Math.max(0, findLastIndex(grades, ([, gi]) => gi <= f.maxGi!));

  // Steps the range ends; pushing one end into the other moves both together
  // (From = To = V4, From ▸ → V5–V5), so the range can be slid as a single grade.
  const move = (which: 'min' | 'max', d: number) => {
    const last = grades.length - 1;
    if (last < 0) return;
    let lo = minIdx;
    let hi = maxIdx;
    if (which === 'min') {
      lo = Math.max(0, Math.min(last, lo + d));
      if (lo > hi) hi = lo;
    } else {
      hi = Math.max(0, Math.min(last, hi + d));
      if (hi < lo) lo = hi;
    }
    if (lo === minIdx && hi === maxIdx) return;
    Haptics.selectionAsync();
    f.set({ minGi: lo === 0 ? null : grades[lo][1], maxGi: hi === last ? null : grades[hi][1] });
  };

  const toggle = (key: 'styles' | 'holds', v: string) => {
    const cur = f[key];
    f.set({ [key]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] } as any);
  };

  return (
    <View>
      <View style={s.titleRow}>
        <T v="h2">Filters</T>
        <Press onPress={() => f.set({ progress: 'all', within: 'ever', sort: 'grade-asc', minGi: null, maxGi: null, styles: [], holds: [] })} style={{ padding: 6 }}>
          <T v="smallMed" color={colors.accentText}>
            Reset
          </T>
        </Press>
      </View>
      <ScrollView style={{ maxHeight: 520 }} showsVerticalScrollIndicator={false}>
        <T v="caption" color={colors.text3} style={s.label}>
          SHOW
        </T>
        <Segmented options={within ? PROGRESS.map((p) => (p.key === 'todo' ? { ...p, label: 'Unsent' } : p)) : PROGRESS} value={f.progress} onChange={(progress) => f.set({ progress })} />
        {within && f.progress !== 'all' ? (
          <>
            <T v="caption" color={colors.text3} style={s.label}>
              COUNTING CLIMBS FROM
            </T>
            <Segmented
              options={[{ key: 'ever' as Within, label: 'Ever' }, { key: 'month' as Within, label: 'This month' }, ...(within.session ? [{ key: 'session' as Within, label: 'This session' }] : [])]}
              value={f.within === 'session' && !within.session ? 'ever' : f.within}
              onChange={(w) => f.set({ within: w })}
            />
          </>
        ) : null}

        <T v="caption" color={colors.text3} style={s.label}>
          SORT
        </T>
        <Segmented options={SORTS} value={f.sort} onChange={(sort) => f.set({ sort })} />

        {grades.length > 1 ? (
          <>
            <T v="caption" color={colors.text3} style={s.label}>
              GRADE RANGE
            </T>
            <View style={s.range}>
              <RangeEnd label="From" value={grades[minIdx]?.[0]} onDec={() => move('min', -1)} onInc={() => move('min', 1)} />
              <View style={s.rangeDash} />
              <RangeEnd label="To" value={grades[maxIdx]?.[0]} onDec={() => move('max', -1)} onInc={() => move('max', 1)} />
            </View>
          </>
        ) : null}

        {facets.styles.length ? (
          <>
            <T v="caption" color={colors.text3} style={s.label}>
              WALL ANGLE
            </T>
            <View style={s.wrap}>
              {facets.styles.map(([k, n]) => (
                <View key={k} style={{ marginBottom: space.sm }}>
                  <Chip label={titleCase(k)} count={n} active={f.styles.includes(k)} onPress={() => toggle('styles', k)} />
                </View>
              ))}
            </View>
          </>
        ) : null}

        {facets.holds.length ? (
          <>
            <T v="caption" color={colors.text3} style={s.label}>
              HOLDS
            </T>
            <View style={s.wrap}>
              {facets.holds.map(([k, n]) => (
                <View key={k} style={{ marginBottom: space.sm }}>
                  <Chip label={titleCase(k)} count={n} active={f.holds.includes(k)} onPress={() => toggle('holds', k)} />
                </View>
              ))}
            </View>
          </>
        ) : null}
      </ScrollView>
      <Button label="Show routes" onPress={closeSheet} style={{ marginTop: space.lg }} />
    </View>
  );
}

function RangeEnd({ label, value, onDec, onInc }: { label: string; value?: string; onDec: () => void; onInc: () => void }) {
  return (
    <View style={s.end}>
      <Press onPress={onDec} style={s.endBtn}>
        <Ionicons name="chevron-back" size={18} color={colors.ink} />
      </Press>
      <View style={{ alignItems: 'center', flex: 1 }}>
        <T v="caption" color={colors.text3}>
          {label}
        </T>
        <T v="grade">{value ?? '—'}</T>
      </View>
      <Press onPress={onInc} style={s.endBtn}>
        <Ionicons name="chevron-forward" size={18} color={colors.ink} />
      </Press>
    </View>
  );
}

function findLastIndex<T>(a: T[], fn: (x: T) => boolean) {
  for (let i = a.length - 1; i >= 0; i--) if (fn(a[i])) return i;
  return -1;
}

const s = StyleSheet.create({
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { marginTop: space.lg, marginBottom: space.sm },
  wrap: { flexDirection: 'row', flexWrap: 'wrap' },
  range: { flexDirection: 'row', alignItems: 'center' },
  rangeDash: { width: 12, height: 2, backgroundColor: colors.line2, marginHorizontal: space.sm },
  end: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg, borderRadius: radius.md, height: 64, paddingHorizontal: 4 },
  endBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});
