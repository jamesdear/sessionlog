import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { claimGym } from '../../api/gymEdit';
import { toast } from '../../components/Sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Press, Spinner, T, Tag, titleCase } from '../../components/ui';
import { useVenueDetail } from '../../data/hooks';
import type { ScreenProps } from '../nav';
import { useFilters, usePrefs } from '../../store/local';
import { colors, radius, space, type } from '../../theme';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** A gym's page, from Places: where it is, when it's open, what it has. */
export default function PlaceScreen({ navigation, route }: ScreenProps<'Place'>) {
  const insets = useSafeAreaInsets();
  const { venueId } = route.params;
  const current = usePrefs((s) => s.venueId);
  const setVenue = usePrefs((s) => s.setVenue);
  const q = useVenueDetail(venueId);
  const v = q.data;
  const today = (new Date().getDay() + 6) % 7;
  const cover = v?.cover_media?.[0]?.url;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingBottom: space.xxl }}
      refreshControl={<RefreshControl refreshing={!!v && q.loading} onRefresh={q.refresh} colors={[colors.navy]} />}
    >
      <View style={[s.hero, { paddingTop: insets.top }]}>
        {cover ? <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" transition={200} /> : null}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(1,0,36,0.55)' }]} />
        <Press onPress={navigation.goBack} borderless style={[s.back, { top: insets.top + space.sm }]} ripple="rgba(255,255,255,0.2)">
          <Ionicons name="arrow-back" size={24} color="#fff" />
        </Press>
        <View style={s.heroBody}>
          {v?.logo?.url ? <Image source={v.logo.url} style={s.logo} cachePolicy="disk" /> : null}
          <View style={{ flex: 1, marginLeft: space.md }}>
            <T v="h1" color="#fff" numberOfLines={2}>
              {v?.name ?? (q.loading ? 'Loading…' : 'Gym')}
            </T>
            <T v="small" color={colors.textOnDark2}>
              {[v?.city, v?.country].filter(Boolean).join(', ')}
              {v?.community ? (v.verified ? ' · kept by the gym and its climbers' : ' · kept by its climbers') : ''}
            </T>
          </View>
        </View>
      </View>

      <View style={{ padding: space.lg, gap: space.md }}>
        {v && venueId !== current ? (
          <Button label="Make this my gym" icon="checkmark" tone="dark" onPress={() => {
              setVenue(v.uuid, v.climb_types[0]);
              useFilters.getState().reset();
            }} />
        ) : null}

        {v?.community ? (
          <Card style={{ gap: space.sm }}>
            <T v="h3">Routes</T>
            <T v="small" color={colors.text2}>
              Anyone who climbs here can add routes and take them down. Every change is kept, and any of them can be undone.
            </T>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="Add and take down" icon="create-outline" onPress={() => navigation.navigate('GymRoutes', { venueId })} style={{ flex: 1 }} />
              <Button label="History" tone="ghost" onPress={() => navigation.navigate('GymHistory', { venueId })} />
            </View>
          </Card>
        ) : null}

        {!v ? (
          <Spinner />
        ) : (
          <>

            {v.opening_times_text?.length ? (
              <Card>
                <T v="h3" style={{ marginBottom: space.sm }}>
                  Opening times
                </T>
                {v.opening_times_text.map((t, i) => (
                  <View key={i} style={[s.hours, i === today && { backgroundColor: colors.bg }]}>
                    <Text style={[type.smallMed, { color: i === today ? colors.navy : colors.text2, width: 48 }]}>{DAYS[i]}</Text>
                    <Text style={[type.small, { color: i === today ? colors.navy : colors.text2 }]}>{t}</Text>
                    {i === today ? <Ionicons name="time-outline" size={14} color={colors.send} style={{ marginLeft: 'auto' }} /> : null}
                  </View>
                ))}
              </Card>
            ) : null}

            {v.facilities?.length ? (
              <Card>
                <T v="h3" style={{ marginBottom: space.sm }}>
                  Facilities
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {v.facilities.map((x) => (
                    <Tag key={x} label={titleCase(x)} />
                  ))}
                </View>
              </Card>
            ) : null}

            {v.description ? (
              <Card>
                <T v="h3" style={{ marginBottom: space.sm }}>
                  About
                </T>
                <T v="small" color={colors.text2}>
                  {v.description}
                </T>
              </Card>
            ) : null}
            {v.community && !v.verified ? <Claim venueId={venueId} /> : null}
          </>
        )}
      </View>
    </ScrollView>
  );
}

/**
 * For a gym's staff: say it's theirs. Once checked, their changes show as the gym's. It doesn't
 * let them lock the page or remove anything; the climbers keep it too (server/gyms.py).
 */
function Claim({ venueId }: { venueId: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const r = await claimGym(venueId, note.trim());
      toast(r.already ? 'You’ve asked already: we’ll be in touch' : 'Thanks: we’ll check and be in touch', 'send');
      setOpen(false);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">Run this gym?</T>
      <T v="small" color={colors.text2}>
        Tell us, and once we’ve checked, your changes show as the gym’s. Your climbers keep the page too: nobody can lock it or take it down.
      </T>
      {open ? (
        <>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Your role, and how we can check (the gym’s website or email)"
            placeholderTextColor={colors.text3}
            multiline
            style={s.note}
          />
          <Button label="Send" onPress={() => void send()} loading={busy} disabled={!note.trim()} />
        </>
      ) : (
        <Button label="This is our gym" tone="ghost" onPress={() => setOpen(true)} />
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  note: {
    minHeight: 88,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line2,
    padding: space.md,
    fontSize: 16,
    color: colors.text,
    textAlignVertical: 'top',
  },
  hero: { height: 220, backgroundColor: colors.navy, justifyContent: 'flex-end', overflow: 'hidden' },
  heroBody: { flexDirection: 'row', alignItems: 'center', padding: space.lg },
  back: { position: 'absolute', left: space.sm, padding: 8, zIndex: 1 },
  logo: { width: 56, height: 56, borderRadius: radius.md, backgroundColor: '#fff' },
  hours: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderRadius: radius.sm },
});
