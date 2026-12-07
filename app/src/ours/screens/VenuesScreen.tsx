import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import React, { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Venue } from '../../api/types';
import { Empty, Press, Spinner, T, titleCase } from '../../components/ui';
import { useVenues } from '../../data/hooks';
import type { ScreenProps } from '../nav';
import { useFilters, usePrefs } from '../../store/local';
import { sessions, startSession } from '../../store/sessions';
import { placeFields } from '../places';
import { colors, fonts, radius, space } from '../../theme';

type Item = { kind: 'header'; title: string } | { kind: 'venue'; v: Venue };

export default function VenuesScreen({ navigation, route }: ScreenProps<'Venues'>) {
  const then = route.params?.then;
  const insets = useSafeAreaInsets();
  const { data, loading } = useVenues();
  const current = usePrefs((s) => s.venueId);
  const setVenue = usePrefs((s) => s.setVenue);
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim().toLowerCase()); // typing stays responsive

  const items = useMemo<Item[]>(() => {
    const all = data ?? [];
    if (query) {
      return all
        .filter((v) => v.name.toLowerCase().includes(query) || (v.city ?? '').toLowerCase().includes(query))
        .map((v) => ({ kind: 'venue', v }));
    }
    const recent = all.filter((v) => v.last_selection_timestamp).slice(0, 6);
    const ids = new Set(recent.map((v) => v.uuid));
    const rest = all.filter((v) => !ids.has(v.uuid)).sort((a, b) => a.name.localeCompare(b.name));
    return [
      ...(recent.length ? [{ kind: 'header', title: 'RECENT' } as Item, ...recent.map((v) => ({ kind: 'venue', v }) as Item)] : []),
      { kind: 'header', title: 'ALL GYMS' },
      ...rest.map((v) => ({ kind: 'venue', v }) as Item),
    ];
  }, [data, query]);

  const choose = useCallback(
    (v: Venue) => {
      setVenue(v.uuid, v.climb_types[0]);
      useFilters.getState().reset();
      const place = placeFields({ kind: 'gym', venueId: v.uuid, name: v.name });
      if (then === 'start') {
        navigation.replace('Session', { id: startSession(place).id });
        return;
      }
      if (then) {
        const cur = sessions.get(then.change);
        if (cur) sessions.put({ ...cur, ...place });
      }
      navigation.goBack();
    },
    [navigation, setVenue, then],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <View style={s.titleRow}>
          <T v="h1" color={colors.text}>
            Choose a gym
          </T>
          <Press onPress={navigation.goBack} borderless style={{ padding: 6 }}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Press>
        </View>
        <View style={s.search}>
          <Ionicons name="search" size={18} color={colors.text2} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search gyms or cities"
            placeholderTextColor={colors.text2}
            style={s.input}
            autoCorrect={false}
          />
          {q ? (
            <Press onPress={() => setQ('')} borderless>
              <Ionicons name="close-circle" size={18} color={colors.text2} />
            </Press>
          ) : null}
        </View>
      </View>
      {!data && loading ? (
        <Spinner style={{ marginTop: space.xxl }} />
      ) : (
        <FlashList
          data={items}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(it) => (it.kind === 'header' ? 'h:' + it.title : it.v.uuid)}
          getItemType={(it) => it.kind}
          renderItem={({ item }) =>
            item.kind === 'header' ? (
              <T v="caption" color={colors.text3} style={s.section}>
                {item.title}
              </T>
            ) : (
              <Press style={s.row} onPress={() => choose(item.v)}>
                {item.v.logo?.url ? (
                  <Image source={item.v.logo.url} style={s.logo} cachePolicy="disk" recyclingKey={item.v.uuid} />
                ) : (
                  <View style={[s.logo, s.logoEmpty]}>
                    <Ionicons name="business" size={18} color={colors.text3} />
                  </View>
                )}
                <View style={{ flex: 1, marginLeft: space.md }}>
                  <T v="bodyMed" numberOfLines={1}>
                    {item.v.name}
                  </T>
                  <T v="small" color={colors.text3} numberOfLines={1}>
                    {[item.v.city, item.v.country].filter(Boolean).join(', ')} · {item.v.climb_types.map(titleCase).join(', ')}
                  </T>
                </View>
                {item.v.uuid === current ? <Ionicons name="checkmark-circle" size={22} color={colors.send} /> : null}
              </Press>
            )
          }
          ListEmptyComponent={<Empty icon="search" title="No gyms found" />}
          ListFooterComponent={
            <Press style={s.add} onPress={() => navigation.navigate('GymNew')}>
              <Ionicons name="add-circle-outline" size={22} color={colors.accentText} />
              <View style={{ flex: 1, marginLeft: space.md }}>
                <T v="bodyMed" color={colors.accentText}>
                  Add a gym
                </T>
                <T v="small" color={colors.text3}>
                  Not here? Add it, and its routes: anyone who climbs there can.
                </T>
              </View>
            </Press>
          }
          contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.lg, paddingBottom: space.lg },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  search: {
    marginTop: space.md,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.md,
  },
  input: { flex: 1, color: colors.text, fontFamily: fonts.regular, fontSize: 15, marginLeft: space.sm, paddingVertical: 0 },
  section: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, height: 68, backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  logo: { width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.bg },
  logoEmpty: { alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.lg, marginTop: space.md, backgroundColor: colors.card },
});
