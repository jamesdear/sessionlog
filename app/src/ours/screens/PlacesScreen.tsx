import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Press, T } from '../../components/ui';
import { useVenues } from '../../data/hooks';
import { relative } from '../../lib/dates';
import { usePrefs } from '../../store/local';
import { colors, radius, space } from '../../theme';
import { useOurSessions } from '../data';
import type { RootParams } from '../nav';
import { placeName, placeOf, type Place } from '../places';

type Row = { key: string; place: Place; sessions: number; last: number | null };

/**
 * The Places tab: where I train. Every place a session has been at (a gym, home), most
 * recent first, and the gym the app is set to even before a session there. A gym opens its
 * page. Later: register your own places (a home board, a friend's wall, a crag).
 */
export default function PlacesScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootParams>>();
  const insets = useSafeAreaInsets();
  const views = useOurSessions();
  const venues = useVenues().data;
  const current = usePrefs((p) => p.venueId);

  const rows = useMemo(() => {
    const by = new Map<string, Row>();
    for (const v of views) {
      const place = placeOf(v);
      if (place.kind === 'other') continue;
      const key = place.kind === 'gym' ? place.venueId : 'home';
      const row = by.get(key) ?? { key, place, sessions: 0, last: null };
      row.sessions++;
      row.last = Math.max(row.last ?? 0, v.end);
      by.set(key, row);
    }
    const cur = venues?.find((x) => x.uuid === current);
    if (cur && !by.has(cur.uuid)) by.set(cur.uuid, { key: cur.uuid, place: { kind: 'gym', venueId: cur.uuid, name: cur.name }, sessions: 0, last: null });
    return [...by.values()].sort((a, b) => (b.last ?? Infinity) - (a.last ?? Infinity));
  }, [views, venues, current]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.lg }]}>
        <T v="h1" color={colors.text}>
          Places
        </T>
      </View>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.sm, paddingBottom: insets.bottom + space.xxl }}>
        {rows.map((r) => {
          const gym = r.place.kind === 'gym' ? r.place : null;
          const logo = gym ? venues?.find((x) => x.uuid === gym.venueId)?.logo?.url : null;
          const sub = [r.sessions ? `${r.sessions} ${r.sessions === 1 ? 'session' : 'sessions'}` : 'No sessions yet', r.last ? `last ${relative(r.last)}` : null]
            .filter(Boolean)
            .join(' · ');
          return (
            <Press key={r.key} onPress={gym ? () => nav.navigate('Place', { venueId: gym.venueId }) : undefined} style={s.row}>
              {logo ? (
                <Image source={logo} style={s.logo} cachePolicy="disk" />
              ) : (
                <View style={[s.logo, s.icon]}>
                  <MaterialCommunityIcons name={gym ? 'map-marker-outline' : 'home-outline'} size={24} color={colors.ink} />
                </View>
              )}
              <View style={{ flex: 1, marginLeft: space.md }}>
                <T v="h3" numberOfLines={1}>
                  {placeName(r.place)}
                </T>
                <T v="small" color={colors.text3}>
                  {sub}
                </T>
              </View>
              {gym && gym.venueId === current ? (
                <T v="caption" color={colors.send} style={{ marginRight: space.sm }}>
                  YOUR GYM
                </T>
              ) : null}
              {gym ? <Ionicons name="chevron-forward" size={20} color={colors.text3} /> : null}
            </Press>
          );
        })}

        <Button label="Find a gym" icon="search" tone="ghost" onPress={() => nav.navigate('Venues')} />
        <T v="small" color={colors.text3} style={{ textAlign: 'center', marginTop: space.sm }}>
          Adding your own places, like a home board or a crag, is coming.
        </T>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.lg, paddingBottom: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.lg, padding: space.md, overflow: 'hidden' },
  logo: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: '#fff' },
  icon: { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
});
