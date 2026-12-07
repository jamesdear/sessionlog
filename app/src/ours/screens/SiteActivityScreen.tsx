import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Empty, Press, Spinner, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';
import type { ScreenProps } from '../nav';
import { fetchUsage } from '../usage/api';
import type { Usage } from '../usage/types';

/**
 * Account → Site activity (admins only, web): who uses sessionlog.io and when, from the
 * hourly counts the site keeps of its requests (server/usage.py). Requests, not screens: one
 * visit makes many, so they show how busy, not how many pages.
 */
export default function SiteActivityScreen({ navigation }: ScreenProps<'SiteActivity'>) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  const run = useCallback(
    () =>
      fetchUsage()
        .then((u) => {
          setData(u);
          setError(u ? null : 'Only admins can see site activity.');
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

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={navigation.goBack} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Press>
        <T v="h2" color={colors.text} style={{ marginLeft: space.sm, flex: 1 }}>
          Site activity
        </T>
        <Press onPress={load} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="refresh" size={22} color={colors.text} />
        </Press>
      </View>
      {!data ? (
        busy ? (
          <Spinner style={{ marginTop: space.xxl }} />
        ) : (
          <Empty icon="pulse-outline" title="No site activity" body={error ?? undefined} />
        )
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}
          refreshControl={<RefreshControl refreshing={busy} onRefresh={load} />}
        >
          <People data={data} />
          <SignIns data={data} />
          <Daily data={data} />
          <Areas data={data} />
          {data.refused.length ? <Refused data={data} /> : null}
          <T v="small" color={colors.text3}>
            Counts of the site’s requests, to our data server and to other services, by hour and account, kept {90} days. One visit makes many requests.
          </T>
        </ScrollView>
      )}
    </View>
  );
}

/** "4 min ago", "3 h ago", "yesterday", "12 Nov". */
function ago(sec: number, now: number) {
  const m = Math.floor((now - sec) / 60);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  if (h < 48) return 'yesterday';
  return new Date(sec * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function People({ data }: { data: Usage }) {
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">People</T>
      <View style={s.headRow}>
        <T v="caption" color={colors.text3} style={{ flex: 1 }}>
          LAST SEEN
        </T>
        {['24H', '7D', '30D'].map((h) => (
          <T key={h} v="caption" color={colors.text3} style={s.num}>
            {h}
          </T>
        ))}
      </View>
      {data.people.map((p) => {
        const live = data.now - p.lastSeen < 10 * 60;
        return (
          <View key={p.email} style={s.row}>
            <View style={{ flex: 1, marginRight: space.sm }}>
              <T v="bodyMed" numberOfLines={1}>
                {p.email}
              </T>
              <T v="small" color={live ? colors.send : colors.text3}>
                {live ? '● ' : ''}
                {ago(p.lastSeen, data.now)}
              </T>
            </View>
            {[p.day, p.week, p.month].map((n, i) => (
              <T key={i} v="small" color={n ? colors.text : colors.text3} style={s.num}>
                {n}
              </T>
            ))}
          </View>
        );
      })}
      {!data.people.length ? (
        <T v="small" color={colors.text3}>
          Nobody yet.
        </T>
      ) : null}
    </Card>
  );
}

const REASONS: Record<string, string> = { invalid_grant: 'wrong email or password' };

/** Password sign-ins, worked or not (server/signin.py). */
function SignIns({ data }: { data: Usage }) {
  const list = data.signins ?? [];
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">Sign-ins</T>
      {list.slice(0, 20).map((x, i) => (
        <View key={`${x.at}-${i}`} style={s.row}>
          <Ionicons name={x.ok ? 'checkmark-circle' : 'close-circle'} size={18} color={x.ok ? colors.send : colors.danger} style={{ marginRight: space.sm }} />
          <View style={{ flex: 1 }}>
            <T v="body" numberOfLines={1}>
              {x.username}
            </T>
            {!x.ok ? (
              <T v="small" color={colors.danger} numberOfLines={1}>
                {REASONS[x.reason ?? ''] ?? x.reason ?? 'failed'}
              </T>
            ) : null}
          </View>
          <T v="small" color={colors.text3}>
            {ago(x.at, data.now)}
          </T>
        </View>
      ))}
      {!list.length ? (
        <T v="small" color={colors.text3}>
          None yet.
        </T>
      ) : null}
    </Card>
  );
}

function Daily({ data }: { data: Usage }) {
  // the last `days` days, empty ones included
  const by = new Map(data.daily.map((d) => [d.day, d]));
  const days: { day: string; requests: number; people: number }[] = [];
  for (let i = data.days - 1; i >= 0; i--) {
    const day = new Date((data.now - i * 86400) * 1000).toISOString().slice(0, 10);
    days.push(by.get(day) ?? { day, requests: 0, people: 0 });
  }
  const max = Math.max(1, ...days.map((d) => d.requests));
  const active = days.filter((d) => d.requests).length;
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">Each day</T>
      <T v="small" color={colors.text3}>
        {active} of the last {data.days} days had visits. Bar height: requests; the number: people.
      </T>
      <View style={s.bars}>
        {days.map((d) => (
          <View key={d.day} style={s.barCol}>
            {d.people ? (
              <T v="caption" color={colors.text3} style={{ fontSize: 9 }}>
                {d.people}
              </T>
            ) : null}
            <View style={[s.bar, { height: Math.max(d.requests ? 3 : 1, (d.requests / max) * 90), backgroundColor: d.requests ? colors.accent : colors.line }]} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <T v="caption" color={colors.text3}>
          {days[0].day.slice(5)}
        </T>
        <T v="caption" color={colors.text3}>
          TODAY
        </T>
      </View>
    </Card>
  );
}

function Areas({ data }: { data: Usage }) {
  if (!data.areas.length) return null;
  const max = data.areas[0].requests;
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">What’s used (7 days)</T>
      {data.areas.map((a) => (
        <View key={a.area} style={s.row}>
          <T v="small" style={{ width: 130 }} numberOfLines={1}>
            {a.area}
          </T>
          <View style={{ flex: 1, marginHorizontal: space.sm }}>
            <View style={[s.hbar, { width: `${(a.requests / max) * 100}%` }]} />
          </View>
          <T v="small" color={colors.text3} style={s.num}>
            {a.requests}
          </T>
        </View>
      ))}
    </Card>
  );
}

function Refused({ data }: { data: Usage }) {
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">Turned away</T>
      <T v="small" color={colors.text3}>
        Accounts that signed in but aren’t on the invite list.
      </T>
      {data.refused.map((r) => (
        <View key={r.email} style={s.row}>
          <T v="body" numberOfLines={1} style={{ flex: 1 }}>
            {r.email}
          </T>
          <T v="small" color={colors.text3}>
            {ago(r.lastAt, data.now)}
          </T>
        </View>
      ))}
    </Card>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.sm, paddingBottom: space.md, flexDirection: 'row', alignItems: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4 },
  num: { width: 44, textAlign: 'right' },
  bars: { flexDirection: 'row', alignItems: 'flex-end', height: 110, gap: 2 },
  barCol: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 2 },
  hbar: { height: 8, borderRadius: radius.pill, backgroundColor: colors.accent },
});
