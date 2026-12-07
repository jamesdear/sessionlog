import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Empty } from '../../components/ui';
import { useSessions } from '../../data/hooks';
import { duration } from '../../lib/dates';
import { colors } from '../../theme';
import { findSession, SessionHeader, useNow } from '../components/SessionHeader';
import type { ScreenProps } from '../nav';
import { placeName, placeOf } from '../places';
import { ClimbView } from './ClimbScreen';

/**
 * Bouldering inside a session: the gym's floorplan (or route list) under the session's
 * header, with the time so far and sends. Back returns to the session.
 */
export default function SessionClimbScreen({ route: { params }, navigation }: ScreenProps<'SessionClimb'>) {
  const insets = useSafeAreaInsets();
  const v = findSession(useSessions(), params.id);
  const now = useNow(!!v?.open);

  if (!v) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <SessionHeader title="Bouldering" onBack={navigation.goBack} top={insets.top} />
        <Empty icon="time-outline" title="This session is gone" body="It may have been deleted." />
      </View>
    );
  }

  const sends = v.ascents.filter((a) => a.outcome !== 'attempt').length;
  const sub = [placeName(placeOf(v)), duration((v.open ? now : v.end) - v.start), `${sends} ${sends === 1 ? 'send' : 'sends'}`].join(' · ');
  return (
    <View style={{ flex: 1, backgroundColor: colors.navy }}>
      <SessionHeader title="Bouldering" sub={sub} live={v.open} onBack={navigation.goBack} top={insets.top} />
      <ClimbView inSession since={v.start} />
    </View>
  );
}
