import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Chip, Empty, Press, Spinner, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';
import { fetchReports, fetchShot, setDone, type Report } from '../feedback/api';
import type { ScreenProps } from '../nav';

/**
 * Account → Reports (admins only): the bugs and ideas people sent with the button on every
 * screen (feedback/FeedbackButton), newest first, each with where they were and, when there is
 * one, the picture of the screen. Tick one off when it's dealt with.
 */
export default function ReportsScreen({ navigation }: ScreenProps<'Reports'>) {
  const insets = useSafeAreaInsets();
  const [list, setList] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [showDone, setShowDone] = useState(false);

  const run = useCallback(
    () =>
      fetchReports()
        .then((r) => {
          setList(r);
          setError(r ? null : 'Only admins can see reports.');
        })
        .catch((e) => setError((e as Error).message))
        .finally(() => setBusy(false)),
    [],
  );
  useEffect(() => void run(), [run]);
  const load = () => {
    setBusy(true);
    void run();
  };
  const toggle = (r: Report) => {
    setList((l) => l?.map((x) => (x.id === r.id ? { ...x, done: !r.done } : x)) ?? l);
    void setDone(r.id, !r.done);
  };

  const open = list?.filter((r) => !r.done) ?? [];
  const shown = showDone ? (list ?? []) : open;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={navigation.goBack} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Press>
        <T v="h2" color={colors.text} style={{ marginLeft: space.sm, flex: 1 }}>
          Reports
        </T>
        <Press onPress={load} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="refresh" size={22} color={colors.text} />
        </Press>
      </View>
      {!list ? (
        busy ? (
          <Spinner style={{ marginTop: space.xxl }} />
        ) : (
          <Empty icon="bug-outline" title="No reports" body={error ?? undefined} />
        )
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }} refreshControl={<RefreshControl refreshing={busy} onRefresh={load} />}>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Chip label="Open" count={open.length} active={!showDone} onPress={() => setShowDone(false)} />
            <Chip label="All" count={list.length} active={showDone} onPress={() => setShowDone(true)} />
          </View>
          {shown.map((r) => (
            <ReportCard key={r.id} r={r} onToggle={() => toggle(r)} />
          ))}
          {!shown.length ? (
            <T v="small" color={colors.text3}>
              Nothing {showDone ? 'yet' : 'open'}.
            </T>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const KIND = {
  bug: { icon: 'bug-outline', color: colors.danger },
  idea: { icon: 'bulb-outline', color: colors.flash },
  crash: { icon: 'warning-outline', color: colors.danger }, // sent by the app itself
} as const;

function ReportCard({ r, onToggle }: { r: Report; onToggle: () => void }) {
  const [shot, setShot] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    if (r.shot) void fetchShot(r.id).then(setShot);
  }, [r.id, r.shot]);
  const when = new Date(r.at * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const d = r.device ?? {};

  return (
    <Card style={{ gap: space.sm, opacity: r.done ? 0.6 : 1 }}>
      <View style={s.row}>
        <Ionicons name={KIND[r.kind].icon} size={18} color={KIND[r.kind].color} />
        <T v="smallMed" style={{ flex: 1, marginLeft: space.sm }} numberOfLines={1}>
          {r.email}
        </T>
        <T v="small" color={colors.text3}>
          {when}
        </T>
      </View>
      {/* a crash's stack only under More */}
      <T v={r.kind === 'crash' ? 'small' : 'body'}>{r.kind === 'crash' && !more ? r.text.split('\n')[0] : r.text}</T>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <T v="small" color={colors.text2}>
            {r.screen}
            {r.params ? ` ${JSON.stringify(r.params)}` : ''}
          </T>
          <T v="small" color={colors.text3}>
            {[d.platform, d.window, d.build].filter(Boolean).join(' · ')}
          </T>
        </View>
      </View>
      {shot ? (
        <Press onPress={() => setMore((m) => !m)}>
          <Image source={shot} style={more ? s.shotBig : s.shot} contentFit="contain" contentPosition="top" />
        </Press>
      ) : null}
      <Press onPress={() => setMore((m) => !m)} style={s.link}>
        <T v="small" color={colors.accentText}>
          {more ? 'Less' : 'More'}
        </T>
      </Press>
      {more ? (
        <T v="small" color={colors.text3} selectable>
          {JSON.stringify(d, null, 2)}
        </T>
      ) : null}
      <Press onPress={onToggle} style={s.done}>
        <Ionicons name={r.done ? 'checkbox' : 'square-outline'} size={20} color={r.done ? colors.send : colors.text3} />
        <T v="small" style={{ marginLeft: space.sm }}>
          Done
        </T>
      </Press>
    </Card>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.sm, paddingBottom: space.md, flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  shot: { width: '100%', height: 200, borderRadius: radius.sm, backgroundColor: colors.bg },
  shotBig: { width: '100%', aspectRatio: 390 / 844, borderRadius: radius.sm, backgroundColor: colors.bg },
  link: { alignSelf: 'flex-start', minHeight: 32, minWidth: 48, justifyContent: 'center' },
  done: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', minHeight: 40, paddingRight: space.md },
});
