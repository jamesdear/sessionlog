import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as Haptics from 'expo-haptics';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { closeSheet, openSheet } from '../components/Sheet';
import { Press, T } from '../components/ui';
import { useSessions, useVenues } from '../data/hooks';
import type { SessionView } from '../personal/sessionize';
import { usePrefs } from '../store/local';
import { sessions, startSession } from '../store/sessions';
import { colors, space } from '../theme';
import type { RootParams } from './nav';
import { guessPlaces, placeFields, placeName, type Place } from './places';

type Nav = NativeStackNavigationProp<RootParams>;

/** The session running now, if any (started by hand, or worked out from recent climbs). */
export const openSession = (views: SessionView[]) => views.find((v) => v.open) ?? null;

/**
 * Start a session freestyle: say where you are, then pick activities as you go. If one is
 * running, open that instead.
 */
export function startOrResume(nav: Nav, views: SessionView[]) {
  const open = openSession(views);
  if (open) {
    nav.navigate('Session', { id: open.id });
    return;
  }
  openSheet(<WhereSheet nav={nav} onPick={(p) => startAt(nav, p)} />);
}

/** Start a session at a place and open it. */
export function startAt(nav: Nav, p: Place) {
  Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  if (p.kind === 'gym') usePrefs.getState().setVenue(p.venueId);
  const s = startSession(placeFields(p));
  nav.navigate('Session', { id: s.id });
}

/** Correct where an open session is (only while it has no climbs: climbs belong to their gym). */
export function changePlace(nav: Nav, v: SessionView) {
  if (!v.session || v.ascents.length) return;
  const stored = v.session;
  openSheet(
    <WhereSheet
      nav={nav}
      changing={stored.id}
      onPick={(p) => {
        if (p.kind === 'gym') usePrefs.getState().setVenue(p.venueId);
        sessions.put({ ...stored, ...placeFields(p) });
      }}
    />,
  );
}

const ICON: Record<Place['kind'], React.ComponentProps<typeof MaterialCommunityIcons>['name']> = {
  gym: 'map-marker-outline',
  home: 'home-outline',
  other: 'map-marker-question-outline',
};

/** "Where are you?": a shortlist of guesses, then any gym, then anywhere else. */
function WhereSheet({ nav, onPick, changing }: { nav: Nav; onPick: (p: Place) => void; changing?: string }) {
  const views = useSessions();
  const venues = useVenues().data;
  const venueId = usePrefs((p) => p.venueId);
  const guesses = guessPlaces(views, venues, venueId);

  const pick = (p: Place) => {
    closeSheet();
    onPick(p);
  };
  const otherGym = () => {
    closeSheet();
    nav.navigate('Venues', { then: changing ? { change: changing } : 'start' });
  };

  return (
    <View>
      <T v="h2">Where are you?</T>
      <T v="small" color={colors.text3} style={{ marginTop: 2, marginBottom: space.md }}>
        {changing ? 'Move this session.' : 'The session starts now; you pick what you do next.'}
      </T>
      {guesses.map((p, i) => (
        <Option key={p.kind === 'gym' ? p.venueId : p.kind} icon={ICON[p.kind]} title={placeName(p)} sub={i === 0 ? 'Best guess' : null} onPress={() => pick(p)} strong={i === 0} />
      ))}
      <Option icon="magnify" title="Another gym…" onPress={otherGym} />
      <Option icon={ICON.other} title="Somewhere else" sub="Outdoors, a friend’s wall… no gym climbs join it" onPress={() => pick({ kind: 'other' })} />
    </View>
  );
}

function Option({
  icon,
  title,
  sub,
  onPress,
  strong,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  title: string;
  sub?: string | null;
  onPress: () => void;
  strong?: boolean;
}) {
  return (
    <Press onPress={onPress} style={s.option}>
      <MaterialCommunityIcons name={icon} size={24} color={strong ? colors.accentText : colors.ink} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <T v="h3" color={strong ? colors.accentText : colors.text}>
          {title}
        </T>
        {sub ? (
          <T v="small" color={colors.text3}>
            {sub}
          </T>
        ) : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.text3} />
    </Press>
  );
}

const s = StyleSheet.create({
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
});
