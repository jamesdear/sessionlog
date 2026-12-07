import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { FlashList } from '@shopify/flash-list';
import React, { useCallback, useMemo } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty, Press, T } from '../../components/ui';
import { sessionScore, useOurPoints, useOurSessions, type OurSessionView } from '../data';
import { clock, duration, monthName } from '../../lib/dates';
import { formatLevel, vStep } from '../../lib/level';
import { summariseBleau } from '../bleau/join';
import { fontToV } from '../bleau/score';
import { summariseTopo } from '../topo/join';
import type { RootParams } from '../nav';
import { sessionSummary } from '../../personal/sessionize';
import { syncNow } from '../../personal/sync';
import { colors, radius, space, type } from '../../theme';

type Row = { kind: 'month'; key: string; label: string; count: number } | { kind: 'session'; key: string; view: OurSessionView };
export type Nav = NativeStackNavigationProp<RootParams>;
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

/** Every session, newest first, by month: the Logbook's default view. */
export function SessionsList() {
  const nav = useNavigation<Nav>();
  const insets = useSafeAreaInsets();
  const views = useOurSessions();
  const points = useOurPoints();

  const rows = useMemo(() => {
    const out: Row[] = [];
    let month = null as Extract<Row, { kind: 'month' }> | null;
    for (const v of views) {
      const d = new Date(v.start);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (month?.key !== key) {
        const label = `${monthName(d.getMonth() + 1)}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`;
        month = { kind: 'month', key, label, count: 0 };
        out.push(month);
      }
      month.count++;
      out.push({ kind: 'session', key: v.id, view: v });
    }
    return out;
  }, [views]);

  const open = useCallback((v: OurSessionView) => nav.navigate('Session', { id: v.id }), [nav]);
  const renderItem = useCallback(
    ({ item }: { item: Row }) =>
      item.kind === 'month' ? (
        <View style={s.monthHead}>
          <T v="caption" color={colors.text3}>
            {item.label.toUpperCase()}
          </T>
          <T v="caption" color={colors.text3}>
            {item.count} {item.count === 1 ? 'SESSION' : 'SESSIONS'}
          </T>
        </View>
      ) : (
        <SessionRow view={item.view} points={points} onPress={open} />
      ),
    [open, points],
  );

  return (
    <FlashList
      data={rows}
      renderItem={renderItem}
      keyExtractor={(r) => r.key}
      getItemType={(r) => r.kind}
      contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xxl }}
      refreshControl={<RefreshControl refreshing={false} onRefresh={() => syncNow(true)} colors={[colors.ink]} />}
      ListEmptyComponent={<Empty icon="time-outline" title="No sessions yet" body="Climbs you log group into sessions by themselves. Tap + to start one by hand." />}
    />
  );
}

function SessionRow({ view: v, points, onPress }: { view: OurSessionView; points: Map<string, number>; onPress: (v: OurSessionView) => void }) {
  const sum = useMemo(() => sessionSummary(v), [v]);
  const level = useMemo(() => sessionScore(v, points).level, [v, points]); // gym and Font together
  const best = useMemo(
    () => bestGrade(sum.best_grade_value, [v.bleau.length ? summariseBleau(v.bleau).bestGrade : null, v.topo.length ? summariseTopo(v.topo).bestGrade : null]),
    [sum.best_grade_value, v.bleau, v.topo],
  );
  const d = new Date(v.start);
  const away = !v.venueId;
  const dayOnly = !v.ascents.length && (v.moon.length > 0 || v.bleau.length > 0 || v.topo.length > 0); // imported: a day, no time
  const meta = [
    v.open ? `${clock(v.start)} – now` : v.ascents.length || v.session?.end != null ? `${clock(v.start)}–${clock(v.end)}` : dayOnly ? null : clock(v.start),
    v.end > v.start && !v.open ? duration(v.end - v.start) : null,
    v.ascents.length ? `${sum.routes_sent_count}/${sum.routes_count} sent` : null,
    v.moon.length ? `${v.moon.length} MoonBoard` : null,
    v.bleau.length ? `${v.bleau.length} Font` : null,
    v.topo.length ? `${v.topo.length} outdoor` : null,
    v.training.length ? `${v.training.length} training ${v.training.length === 1 ? 'set' : 'sets'}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Press onPress={() => onPress(v)} style={s.row}>
      <View style={[s.badge, v.open && { backgroundColor: colors.sendSoft }]}>
        <Text style={[type.stat, { color: colors.ink, fontSize: 22, lineHeight: 24 }]}>{d.getDate()}</Text>
        <Text style={[type.caption, { color: colors.text3 }]}>{WEEKDAYS[d.getDay()]}</Text>
      </View>
      <View style={{ flex: 1, marginLeft: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {away ? (
            <MaterialCommunityIcons
              name={v.venueName === 'Home' ? 'home-outline' : v.bleau.length ? 'pine-tree' : v.topo.length ? 'terrain' : 'map-marker-outline'}
              size={17}
              color={colors.ink}
              style={{ marginRight: 4 }}
            />
          ) : null}
          <T v="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
            {v.venueName ?? 'Somewhere else'}
          </T>
          {v.open ? <LiveDot /> : null}
        </View>
        {meta ? (
          <T v="small" color={colors.text3} numberOfLines={1}>
            {meta}
          </T>
        ) : null}
        {v.notes ? (
          <T v="small" color={colors.text2} numberOfLines={1} style={{ marginTop: 2 }}>
            <Ionicons name="document-text-outline" size={12} color={colors.text3} /> {v.notes}
          </T>
        ) : null}
      </View>
      {level != null ? (
        <View style={s.levelPill}>
          <Text style={[type.h3, { color: colors.accentText }]}>{formatLevel(level)}</Text>
        </View>
      ) : null}
      {best ? (
        <View style={[s.bestPill, level != null && { marginLeft: 6 }]}>
          <Text style={[type.h3, { color: colors.send }]}>{best}</Text>
        </View>
      ) : null}
      <Ionicons name="chevron-forward" size={18} color={colors.text3} style={{ marginLeft: 6 }} />
    </Press>
  );
}

/**
 * A session's hardest send, gym or outdoor, in its own grade ("V6", "7a"). They're compared on
 * the score's V ladder (bleau/score.ts); a gym grade off that ladder wins by default.
 */
function bestGrade(gym: string | null, outdoor: (string | null)[]): string | null {
  let best: string | null = null;
  for (const g of outdoor) if (g && (!best || (fontToV(g) ?? -99) > (fontToV(best) ?? -99))) best = g;
  if (!gym || !best) return gym ?? best;
  const g = vStep(gym);
  const f = fontToV(best);
  return g == null || f == null || g >= f ? gym : best;
}

export function LiveDot({ label = 'LIVE' }: { label?: string }) {
  return (
    <View style={s.live}>
      <View style={s.liveDot} />
      <Text style={[type.caption, { color: colors.send, fontSize: 10 }]}>{label}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  monthHead: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: space.lg, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.lg, padding: space.md, marginBottom: space.sm, overflow: 'hidden' },
  badge: { width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  levelPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.accentSoft },
  bestPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colors.sendSoft },
  live: { flexDirection: 'row', alignItems: 'center', marginLeft: space.sm, paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill, backgroundColor: colors.sendSoft },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.send, marginRight: 4 },
});
