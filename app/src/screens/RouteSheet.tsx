import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, FadeOut, LinearTransition, useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import type { RouteLite } from '../api/types';
import { closeSheet, SheetDragArea, toast, useSheetCtx } from '../components/Sheet';
import { SlideToTick } from '../components/SlideToTick';
import { ColorFill, isLight, Press, ProgressBadge, routeColors, T, Tag, titleCase } from '../components/ui';
import { mergeProgress, useLocalProgress, useMyAscents, useServerProgress } from '../data/hooks';
import { relative, shortDate } from '../lib/dates';
import { useAscents, usePrefs } from '../store/local';
import { colors, radius, space, type } from '../theme';

export const ROUTE_SHEET_PEEK = 236;

type Props = {
  route: RouteLite;
  venueName: string;
  alt: string | null;
  onShowOnMap?: (r: RouteLite) => void;
  /**
   * SessionLog's way of logging: a send can be undone from its toast, and a "Log attempt"
   * button logs one try at a time, with the count so far. Without it, the sheet works as the
   * other gym apps' do (slide to tick, a Tries stepper and Submit).
   */
  quick?: boolean;
};

/** Route bottom sheet: coloured header, slide-to-tick + tries, drag up for details. */
export function RouteSheet({ route: r, venueName, alt, onShowOnMap, quick }: Props) {
  const insets = useSafeAreaInsets();
  const ctx = useSheetCtx();
  const local = useLocalProgress();
  const serverProgress = useServerProgress();
  const p = mergeProgress(r, local.get(r.id), serverProgress);
  const add = useAscents((s) => s.add);
  const remove = useAscents((s) => s.remove);
  const all = useMyAscents();
  const entries = useMemo(() => all.filter((a) => a.route.id === r.id), [all, r.id]);
  const isProject = usePrefs((s) => s.projects.includes(r.id));
  const toggleProject = usePrefs((s) => s.toggleProject);
  const [triesOpen, setTriesOpen] = useState(false);
  const [tries, setTries] = useState(1);
  const bump = useSharedValue(1);
  const bumpStyle = useAnimatedStyle(() => ({ transform: [{ scale: bump.value }] }));

  const multi = routeColors(r.color).length > 1;
  const light = isLight(r.color);
  const fg = light ? colors.ink : '#fff';
  const fg2 = light ? colors.text2 : 'rgba(255,255,255,0.82)';
  const snapshot = { id: r.id, name: r.name, color: r.color, zone: r.zone, circuit: r.circuit, type: r.type, gi: r.gi, grade: r.grade, system: r.system };

  const tick = () => {
    const flash = p.tries === 0;
    const a = add({ outcome: flash ? 'flash' : 'top', tries: 1, venueId: r.venue, venueName, route: snapshot });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    toast(flash ? `Flashed ${r.grade}!` : `Ticked ${r.grade}`, flash ? 'flash' : 'send', quick ? { label: 'Undo', onPress: () => remove(a.id) } : undefined);
    setTimeout(closeSheet, 420);
  };

  const submitTries = () => {
    add({ outcome: 'attempt', tries, venueId: r.venue, venueName, route: snapshot });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    toast(`${tries} ${tries === 1 ? 'try' : 'tries'} logged`);
    setTriesOpen(false);
    setTries(1);
  };

  /** One try, logged straight away (quick). */
  const logAttempt = () => {
    const a = add({ outcome: 'attempt', tries: 1, venueId: r.venue, venueName, route: snapshot });
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    toast(`Attempt ${p.tries + 1} logged`, 'info', { label: 'Undo', onPress: () => remove(a.id) });
  };

  const step = (d: number) => {
    const n = Math.max(1, Math.min(99, tries + d));
    if (n === tries) return;
    Haptics.selectionAsync();
    bump.set(withSequence(withTiming(1.2, { duration: 60 }), withSpring(1, { damping: 12, stiffness: 420 })));
    setTries(n);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.card }}>
      {/* ── coloured header = drag handle ───────────────── */}
      <SheetDragArea>
        <Press onPress={ctx?.expand} ripple="rgba(255,255,255,0.15)" style={[s.header, { backgroundColor: routeColors(r.color)[0] }]}>
          {multi ? <ColorFill color={r.color} /> : null}
          <View style={[s.handle, { backgroundColor: light ? 'rgba(1,0,36,0.25)' : 'rgba(255,255,255,0.6)' }]} />
          <View style={s.headRow}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                <Text style={[type.h1, { color: fg, fontSize: 22 }]}>{r.grade}</Text>
                {alt ? <Text style={[type.smallMed, { color: fg2, marginLeft: 8 }]}>≈ {alt}</Text> : null}
                {r.name ? (
                  <Text numberOfLines={1} style={[type.bodyMed, { color: fg, marginLeft: 10, flexShrink: 1 }]}>
                    {r.name}
                  </Text>
                ) : null}
              </View>
              <View style={s.metaRow}>
                <Text style={[type.small, { color: fg2 }]}>{r.sends} ascents</Text>
                <View style={[s.vr, { backgroundColor: fg2 }]} />
                <Text style={[type.small, { color: fg2 }]}>{r.betas} betas</Text>
                {r.circuit ? (
                  <>
                    <View style={[s.vr, { backgroundColor: fg2 }]} />
                    <Text numberOfLines={1} style={[type.small, { color: fg2, flexShrink: 1 }]}>
                      {r.circuit}
                    </Text>
                  </>
                ) : null}
              </View>
            </View>
            {onShowOnMap && r.mapId ? (
              <Press
                borderless
                onPress={() => {
                  closeSheet();
                  onShowOnMap(r);
                }}
                style={s.roundBtn}
              >
                <Ionicons name="map" size={20} color={colors.accentText} />
              </Press>
            ) : null}
            <Press borderless onPress={closeSheet} style={[s.roundBtn, { marginLeft: space.sm }]}>
              <Ionicons name="close" size={24} color={colors.accentText} />
            </Press>
          </View>
        </Press>
      </SheetDragArea>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 48 }} bounces={false} showsVerticalScrollIndicator={false}>
        {/* ── tick / tries ───────────────────────────── */}
        <View style={s.actions}>
          <View style={s.row}>
            <SlideToTick disabled={triesOpen} onTick={tick} label={p.tries === 0 ? 'Slide to flash' : 'Slide to tick'} tint={p.tries === 0 ? colors.flash : colors.send} />
            {quick ? (
              <Press onPress={logAttempt} style={s.triesBtn}>
                <Ionicons name="refresh" size={18} color={colors.ink} style={{ marginRight: 6 }} />
                <Text style={[type.h3, { color: colors.ink }]}>Log attempt</Text>
              </Press>
            ) : (
            <Press onPress={() => setTriesOpen((v) => !v)} style={[s.triesBtn, triesOpen && { backgroundColor: colors.card, borderColor: colors.line2 }]}>
              <Text style={[type.h3, { color: colors.ink }]}>Tries</Text>
              <Ionicons name={triesOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.ink} style={{ marginLeft: 4 }} />
            </Press>
            )}
          </View>
          {quick ? (
            <T v="smallMed" color={colors.text2} style={{ marginTop: space.sm, marginLeft: space.xs }}>
              {p.sent
                ? `${p.flash ? 'Flashed' : 'Sent'}${p.tries > 1 ? ` · ${p.tries} attempts so far` : ''}`
                : p.tries
                  ? `${p.tries} ${p.tries === 1 ? 'attempt' : 'attempts'} so far`
                  : 'Not tried yet'}
            </T>
          ) : null}
          {triesOpen ? (
            <Animated.View entering={FadeIn.duration(140)} exiting={FadeOut.duration(100)} layout={LinearTransition.duration(160)} style={s.triesRow}>
              <Press onPress={() => step(-1)} borderless style={s.stepBtn}>
                <Ionicons name="remove" size={22} color={colors.ink} />
              </Press>
              <Animated.Text style={[type.h3, { color: colors.ink, minWidth: 72, textAlign: 'center' }, bumpStyle]}>
                {tries} {tries === 1 ? 'Try' : 'Tries'}
              </Animated.Text>
              <Press onPress={() => step(1)} borderless style={s.stepBtn}>
                <Ionicons name="add" size={22} color={colors.ink} />
              </Press>
              <View style={{ flex: 1 }} />
              <Press onPress={submitTries} style={s.submit} ripple="rgba(255,255,255,0.25)">
                <Text style={[type.h3, { color: '#fff' }]}>Submit</Text>
              </Press>
            </Animated.View>
          ) : null}
        </View>

        {/* ── votes strip ────────────────────────────── */}
        <View style={s.strip}>
          <View style={[s.stripCell, { borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.line2 }]}>
            <Text style={[type.small, { color: colors.text2 }]}>{r.stars != null ? r.stars.toFixed(1) : '-'}</Text>
            <View style={{ flexDirection: 'row', marginHorizontal: 6 }}>
              {[1, 2, 3, 4, 5].map((i) => (
                <Ionicons key={i} name={r.stars != null && r.stars >= i - 0.25 ? 'star' : 'star'} size={14} color={r.stars != null && r.stars >= i - 0.25 ? colors.flash : colors.line2} />
              ))}
            </View>
            <Text style={[type.small, { color: colors.text2 }]}>({r.likes} likes)</Text>
          </View>
          <View style={s.stripCell}>
            <Text style={[type.small, { color: colors.text2 }]}>
              {r.climbers} climbers · {r.flashes} flashes
            </Text>
          </View>
        </View>

        {/* ── expanded content ───────────────────────── */}
        <View style={s.section}>
          <View style={s.progressRow}>
            <ProgressBadge flash={p.flash} sent={p.sent} tries={p.tries} size={36} />
            <View style={{ marginLeft: space.md, flex: 1 }}>
              <T v="h3">{p.flash ? 'Flashed' : p.sent ? 'Sent' : p.tries ? `Project · ${p.tries} ${p.tries === 1 ? 'try' : 'tries'}` : 'Not tried yet'}</T>
              <T v="small" color={colors.text3}>
                Last attempt {relative(entries[0]?.ts ?? (serverProgress ? r.myLast : null))}
              </T>
            </View>
          </View>
          <Press
            onPress={() => {
              Haptics.selectionAsync();
              toggleProject(r.id);
            }}
            style={[s.projectBtn, isProject && { backgroundColor: colors.ink }]}
          >
            <Ionicons name={isProject ? 'diamond' : 'diamond-outline'} size={18} color={isProject ? '#fff' : colors.ink} />
            <Text style={[type.h3, { color: isProject ? '#fff' : colors.ink, marginLeft: 8 }]}>{isProject ? 'In your projects' : 'Add to projects'}</Text>
          </Press>
        </View>

        {r.styles.length + r.holds.length + r.skills.length ? (
          <View style={s.section}>
            <T v="h3" style={{ marginBottom: space.sm }}>
              Route traits
            </T>
            <View style={s.tags}>
              {r.styles.map((x) => (
                <Tag key={'s' + x} label={titleCase(x)} tone="blue" />
              ))}
              {r.holds.map((x) => (
                <Tag key={'h' + x} label={titleCase(x)} />
              ))}
              {r.skills.map((x) => (
                <Tag key={'k' + x} label={titleCase(x)} tone="gold" />
              ))}
            </View>
          </View>
        ) : null}

        <View style={s.section}>
          <T v="h3" style={{ marginBottom: space.xs }}>
            Details
          </T>
          <KV k="Wall" v={r.zone ?? '—'} />
          <KV k="Circuit" v={r.circuit ?? '—'} />
          <KV k="Set" v={`${shortDate(r.setAt)} · ${relative(r.setAt)}`} />
          <KV k="Comes down" v={shortDate(r.endsAt)} />
          {r.setters.length ? <KV k="Setters" v={r.setters.join(', ')} /> : null}
          <KV k="First ascent" v={r.fa ? 'Claimed' : 'Up for grabs'} last />
          {r.description ? (
            <T v="small" color={colors.text2} style={{ marginTop: space.sm }}>
              {r.description}
            </T>
          ) : null}
        </View>

        {entries.length ? (
          <View style={s.section}>
            <T v="h3" style={{ marginBottom: space.xs }}>
              Your log
            </T>
            {entries.map((a) => (
              <View key={a.id} style={s.entry}>
                {a.outcome === 'flash' ? (
                  <MaterialCommunityIcons name="lightning-bolt" size={18} color="#C99500" />
                ) : a.outcome === 'top' ? (
                  <Ionicons name="checkmark-circle" size={18} color={colors.send} />
                ) : (
                  <Ionicons name="refresh" size={18} color={colors.text3} />
                )}
                <T v="bodyMed" style={{ flex: 1, marginLeft: space.sm }}>
                  {a.outcome === 'flash' ? 'Flash' : a.outcome === 'top' ? 'Tick' : `${a.tries} ${a.tries === 1 ? 'try' : 'tries'}`}
                </T>
                <T v="small" color={colors.text3}>
                  {relative(a.ts)}
                </T>
                <Press borderless onPress={() => remove(a.id)} style={{ padding: 6, marginLeft: 4 }}>
                  <Ionicons name="trash-outline" size={18} color={colors.text3} />
                </Press>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

function KV({ k, v, last }: { k: string; v: string; last?: boolean }) {
  return (
    <View style={[s.kv, last && { borderBottomWidth: 0 }]}>
      <T v="small" color={colors.text3}>
        {k}
      </T>
      <T v="smallMed" style={{ flexShrink: 1, textAlign: 'right', marginLeft: space.lg }}>
        {v}
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingBottom: space.lg, overflow: 'hidden' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, marginTop: 8, marginBottom: space.md },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  vr: { width: 1, height: 14, marginHorizontal: 8, opacity: 0.6 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  actions: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.md, backgroundColor: '#F7F7F9' },
  row: { flexDirection: 'row', alignItems: 'center' },
  triesBtn: {
    marginLeft: space.sm,
    height: 60,
    paddingHorizontal: space.lg,
    borderRadius: 30,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.bg,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  triesRow: { flexDirection: 'row', alignItems: 'center', marginTop: space.md, backgroundColor: colors.bg, borderRadius: 30, padding: 6 },
  stepBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  submit: { height: 44, paddingHorizontal: 22, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  strip: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line2 },
  stripCell: { flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  section: { paddingHorizontal: space.lg, paddingVertical: space.lg, borderBottomWidth: 6, borderBottomColor: colors.bg },
  progressRow: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
  projectBtn: { height: 48, borderRadius: radius.md, backgroundColor: colors.bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  tags: { flexDirection: 'row', flexWrap: 'wrap' },
  kv: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  entry: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
});
