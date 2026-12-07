import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg';
import type { ClimbType, RouteLite } from '../../api/types';
import { FloorPlan, type FloorPlanHandle } from '../components/FloorPlan';
import { LiveSession } from '../components/LiveSession';
import { RouteRow } from '../../components/RouteRow';
import { openSheet } from '../../components/Sheet';
import { Empty, Press, Spinner, T, titleCase } from '../../components/ui';
import {
  mergeProgress,
  Progress,
  useDisplaySystem,
  useGrades,
  useLocalProgress,
  useServerProgress,
  useRoutes,
  useVenueDetail,
  useVenues,
} from '../../data/hooks';
import { bucketGi, labelFor } from '../../lib/grades';
import { summariseLocal, useAscents, useFilters, usePrefs } from '../../store/local';
import { monthStart } from '../../lib/dates';
import { colors, fonts, radius, space, type } from '../../theme';
import { CircuitSheet } from '../../screens/CircuitSheet';
import { FilterSheet } from '../../screens/FilterSheet';
import { ROUTE_SHEET_PEEK, RouteSheet } from '../../screens/RouteSheet';

/**
 * A gym's routes, on its floorplan or as a list. `inSession`: shown inside a session, under
 * the session's header, so it drops its own top padding, the logbook button and the live pill.
 */
export function ClimbView({ inSession = false, since }: { inSession?: boolean; since?: number }) {
  const insets = useSafeAreaInsets();
  const venues = useVenues();
  const { venueId, climbType, setVenue, setClimbType } = usePrefs();

  useEffect(() => {
    if (!venueId && venues.data?.length) setVenue(venues.data[0].uuid, venues.data[0].climb_types[0]);
  }, [venueId, venues.data, setVenue]);

  const venue = useVenueDetail(venueId).data;
  const venueLite = venues.data?.find((v) => v.uuid === venueId);
  const types = (venue?.climb_types ?? venueLite?.climb_types ?? ['BOULDER']) as ClimbType[];
  const type_ = types.includes(climbType) ? climbType : types[0];

  const routesQ = useRoutes(venueId, type_);
  const routes = routesQ.data;
  const table = useGrades();
  const system = useDisplaySystem(type_);
  const local = useLocalProgress();
  const serverProgress = useServerProgress();
  const f = useFilters();
  const ascents = useAscents((s) => s.items);
  // the filter counting only this month's or this session's climbs (a comp's month, today's projects)
  const from = f.within === 'month' ? monthStart() : f.within === 'session' && since != null ? since : null;
  const scoped = useMemo(() => (from == null ? null : summariseLocal(ascents.filter((a) => a.ts >= from))), [ascents, from]);
  const mapRef = useRef<FloorPlanHandle>(null);
  useEffect(() => {
    if (inSession) useFilters.getState().set({ view: 'map' }); // gym bouldering in a session starts on the floorplan
  }, [inSession]);

  // maps that have routes of this discipline, in venue order: drawn together as one floorplan
  const maps = useMemo(() => {
    const used = new Set((routes ?? []).map((r) => r.mapId));
    return (venue?.maps ?? []).filter((m) => m.available && used.has(m.uuid));
  }, [venue, routes]);

  // derived per-route data, once per data change
  const derived = useMemo(() => {
    const prog = new Map<string, Progress>();
    const alt = new Map<string, string | null>();
    const bucket = new Map<string, number>(); // route → display-system grade (internal value)
    const stepMap = new Map<number, string>(); // grade steps for the range filter
    for (const r of routes ?? []) {
      prog.set(r.id, mergeProgress(r, local.get(r.id), serverProgress));
      const b = bucketGi(table, system, r.gi);
      bucket.set(r.id, b);
      if (b >= 0 && !stepMap.has(b)) stepMap.set(b, (r.system === system ? r.grade : labelFor(table, system, b)) ?? r.grade);
      if (r.system !== system && r.gi >= 0) {
        const l = labelFor(table, system, r.gi);
        alt.set(r.id, l && l !== r.grade ? l : null);
      }
    }
    const steps = [...stepMap.entries()].sort((a, b) => a[0] - b[0]).map(([gi, label]) => ({ gi, label }));
    return { prog, alt, bucket, steps };
  }, [routes, local, serverProgress, table, system]);

  // everything except the map filter → used for the circuit counter + list
  const filtered = useMemo(() => {
    if (!routes) return [];
    const { prog } = derived;
    const out = routes.filter((r) => {
      if (f.circuit && r.circuit !== f.circuit) return false;
      const p = scoped ? { tries: scoped.get(r.id)?.tries ?? 0, sent: !!scoped.get(r.id)?.sent } : prog.get(r.id)!;
      if (f.progress === 'sent' && !p.sent) return false;
      // to do: not sent yet (a route you've only tried stays, or logging a try would hide it)
      if (f.progress === 'todo' && p.sent) return false;
      if (f.progress === 'tried' && (p.sent || p.tries === 0)) return false;
      if (f.minGi != null || f.maxGi != null) {
        const b = derived.bucket.get(r.id)!;
        if (b < 0) return false;
        if (f.minGi != null && b < f.minGi) return false;
        if (f.maxGi != null && b > f.maxGi) return false;
      }
      if (f.styles.length && !r.styles.some((x) => f.styles.includes(x))) return false;
      if (f.holds.length && !r.holds.some((x) => f.holds.includes(x))) return false;
      return true;
    });
    const by = {
      'grade-asc': (a: RouteLite, b: RouteLite) => a.gi - b.gi,
      'grade-desc': (a: RouteLite, b: RouteLite) => b.gi - a.gi,
      newest: (a: RouteLite, b: RouteLite) => (b.setAt ?? '').localeCompare(a.setAt ?? ''),
      popular: (a: RouteLite, b: RouteLite) => b.sends - a.sends,
    }[f.sort];
    return out.sort(by);
  }, [routes, derived, scoped, f.circuit, f.progress, f.minGi, f.maxGi, f.styles, f.holds, f.sort]);

  const list = filtered;

  const counter = useMemo(() => {
    const scope = (routes ?? []).filter((r) => !f.circuit || r.circuit === f.circuit);
    let sent = 0;
    for (const r of scope) if (derived.prog.get(r.id)?.sent) sent++;
    return { sent, total: scope.length };
  }, [routes, derived, f.circuit]);
  const extraFilters = (f.progress !== 'all' ? 1 : 0) + (f.minGi != null || f.maxGi != null ? 1 : 0) + f.styles.length + f.holds.length;

  // stable callbacks (rows/pins never re-render because a closure changed)
  const latest = useRef({ venueName: '', derived });
  // updated after each render (not during it), before the user can tap anything
  useLayoutEffect(() => {
    latest.current = { venueName: venue?.name ?? venueLite?.name ?? '', derived };
  });
  const showOnMap = useCallback((r: RouteLite) => {
    useFilters.getState().set({ view: 'map', map: null });
    Haptics.selectionAsync();
    setTimeout(() => mapRef.current?.focus(r), 60);
  }, []);
  const openRoute = useCallback(
    (r: RouteLite) => {
      const d = latest.current.derived;
      openSheet(<RouteSheet route={r} venueName={latest.current.venueName} alt={d.alt.get(r.id) ?? null} onShowOnMap={showOnMap} quick />, { peek: ROUTE_SHEET_PEEK });
    },
    [showOnMap],
  );

  const renderItem = useCallback(
    ({ item }: { item: RouteLite }) => (
      <RouteRow route={item} progress={derived.prog.get(item.id)!} alt={derived.alt.get(item.id) ?? null} onOpen={openRoute} onMap={showOnMap} />
    ),
    [derived, openRoute, showOnMap],
  );

  const isMap = f.view === 'map' && maps.length > 0;

  const dark = isMap;

  return (
    <View style={[s.root, { backgroundColor: dark ? colors.navy : colors.card }]}>
      {dark ? <DotGrid /> : null}

      {/* ── top bar ──────────────────────────────────── */}
      <View style={{ paddingTop: inSession ? space.md : insets.top + space.sm }}>
        <View style={s.topBar}>
          {types.length > 1 ? (
            <View style={[s.typeSwitch, dark && { backgroundColor: 'rgba(255,255,255,0.12)' }]}>
              {types.map((t) => (
                <Press key={t} onPress={() => setClimbType(t)} style={[s.typeItem, t === type_ && { backgroundColor: dark ? '#fff' : colors.navy }]}>
                  <Text style={[type.smallMed, { color: t === type_ ? (dark ? colors.navy : '#fff') : dark ? colors.textOnDark2 : colors.text2 }]}>{titleCase(t)}</Text>
                </Press>
              ))}
            </View>
          ) : (
            <Text numberOfLines={1} style={[type.smallMed, { color: dark ? colors.textOnDark2 : colors.text3, flex: 1, textAlign: 'center' }]}>
              {venue?.name ?? venueLite?.name ?? ''}
            </Text>
          )}
          <Press onPress={() => routes && openSheet(<FilterSheet routes={routes} steps={derived.steps} within={{ session: since != null }} />)} borderless style={[s.roundBtn, dark && s.roundBtnDark]}>
            <Ionicons name="funnel" size={20} color={colors.navy} />
            {extraFilters ? <View style={s.dot} /> : null}
          </Press>
        </View>
      </View>

      {/* ── content ──────────────────────────────────── */}
      <View style={{ flex: 1 }}>
        {!routes && routesQ.loading ? (
          <Spinner dark={dark} style={{ marginTop: space.xxl }} />
        ) : routesQ.error && !routes ? (
          <Empty icon="cloud-offline-outline" title="Couldn't load routes" body={routesQ.error.message} />
        ) : isMap ? (
          <Animated.View key="plan" entering={FadeIn.duration(160)} style={{ flex: 1 }}>
            <FloorPlan ref={mapRef} venueId={venueId} maps={maps} routes={list} progress={derived.prog} selected={null} onPin={openRoute} />
          </Animated.View>
        ) : (
          <FlashList
            data={list}
            renderItem={renderItem}
            keyExtractor={(r) => r.id}
            extraData={derived}
            refreshControl={<RefreshControl refreshing={!!routes && routesQ.loading} onRefresh={routesQ.refresh} colors={[colors.navy]} />}
            ListHeaderComponent={
              <Press onPress={() => routes && openSheet(<FilterSheet routes={routes} steps={derived.steps} within={{ session: since != null }} />)} style={s.sortRow}>
                <Text style={[type.small, { color: colors.text3, flex: 1 }]}>{list.length} routes</Text>
                <Ionicons name="chevron-up" size={16} color={colors.navy} />
                <Text style={[type.smallMed, { color: colors.navy, marginLeft: 8, fontFamily: fonts.semibold }]}>Sort by</Text>
                <View style={s.vr} />
                <Text style={[type.small, { color: colors.text2 }]}>
                  {{ 'grade-asc': 'Default', 'grade-desc': 'Hardest', newest: 'Newest', popular: 'Popular' }[f.sort]}
                </Text>
              </Press>
            }
            ListEmptyComponent={<Empty icon="search" title="No routes match" body="Try clearing some filters." />}
            contentContainerStyle={{ paddingBottom: 110 }}
          />
        )}
      </View>

      {/* ── floating bottom bar ──────────────────────── */}
      <View style={s.liveSlot} pointerEvents="box-none">
        {inSession ? null : <LiveSession venueId={venueId} />}
      </View>
      <View style={s.bottomBar} pointerEvents="box-none">
        <Press
          onPress={() => routes && openSheet(<CircuitSheet routes={routes} progress={derived.prog} />)}
          style={s.circuitPill}
          ripple="rgba(1,0,36,0.06)"
        >
          <Ring value={counter.total ? counter.sent / counter.total : 0} />
          <Text numberOfLines={1} style={[type.h3, { color: colors.navy, marginLeft: space.md, flex: 1 }]}>
            {f.circuit ?? 'All circuits'}
          </Text>
          <Text style={[type.h3, { color: colors.navy }]}>
            {counter.sent}
            <Text style={{ fontFamily: fonts.regular, color: colors.text2 }}>/{counter.total}</Text>
          </Text>
        </Press>
        {maps.length ? (
          <Press
            borderless
            onPress={() => {
              Haptics.selectionAsync();
              f.set({ view: isMap ? 'list' : 'map', map: null });
            }}
            style={s.fab}
          >
            <Ionicons name={isMap ? 'list' : 'map'} size={24} color={colors.navy} />
          </Press>
        ) : null}
      </View>
    </View>
  );
}

/** Sent/total progress ring. */
function Ring({ value }: { value: number }) {
  const r = 14;
  const c = 2 * Math.PI * r;
  return (
    <Svg width={34} height={34}>
      <Circle cx={17} cy={17} r={r} stroke={colors.line2} strokeWidth={3} fill="none" />
      <Circle
        cx={17}
        cy={17}
        r={r}
        stroke={colors.send}
        strokeWidth={3}
        fill="none"
        strokeDasharray={`${c * value} ${c}`}
        strokeLinecap="round"
        transform="rotate(-90 17 17)"
      />
    </Svg>
  );
}

/** Dotted navy canvas behind the map (one SVG pattern — cheap). */
const DotGrid = React.memo(function DotGrid() {
  return (
    <Svg style={StyleSheet.absoluteFill}>
      <Defs>
        <Pattern id="dots" width={14} height={14} patternUnits="userSpaceOnUse">
          <Circle cx={2} cy={2} r={1.1} fill="rgba(158,157,193,0.22)" />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#dots)" />
    </Svg>
  );
});

const s = StyleSheet.create({
  root: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, gap: space.md },
  roundBtn: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  roundBtnDark: { backgroundColor: '#E9E9EF' },
  dot: { position: 'absolute', top: 10, right: 10, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.blue, borderWidth: 1.5, borderColor: '#fff' },
  typeSwitch: { flex: 1, flexDirection: 'row', backgroundColor: colors.bg, borderRadius: radius.pill, padding: 3 },
  typeItem: { flex: 1, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingHorizontal: space.lg,
    height: 40,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line2,
  },
  vr: { width: 1, height: 16, backgroundColor: colors.line2, marginHorizontal: 8 },
  liveSlot: { position: 'absolute', left: space.md, right: space.md, bottom: space.md + 60 + space.sm },
  bottomBar: { position: 'absolute', left: space.md, right: space.md, bottom: space.md, flexDirection: 'row', alignItems: 'center', gap: space.sm },
  circuitPill: {
    flex: 1,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.bg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
    paddingRight: space.lg,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: colors.navy,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  fab: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: colors.navy,
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
});
