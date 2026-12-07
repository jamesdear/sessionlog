import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSessions } from '../../data/hooks';
import { duration } from '../../lib/dates';
import type { RootParams } from '../nav';
import { SESSION_GAP, sessionAt } from '../../personal/sessionize';
import { colors, radius, space, type } from '../../theme';
import { Press } from '../../components/ui';

/** The session running at a gym, as a small pill: time so far and sends. Tap to open it. */
export function LiveSession({ venueId, style }: { venueId: string | null; style?: object }) {
  const nav = useNavigation<NativeStackNavigationProp<RootParams>>();
  const views = useSessions();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const v = venueId ? sessionAt(views, venueId, now) : null;
  if (!v || now - Math.max(v.end, v.start) > SESSION_GAP) return null;
  const sends = v.ascents.filter((a) => a.outcome !== 'attempt').length;

  return (
    <Press onPress={() => nav.navigate('Session', { id: v.id })} style={[s.pill, style]} ripple="rgba(255,255,255,0.2)">
      <View style={s.dot} />
      <Text style={[type.smallMed, { color: '#fff' }]}>
        Session · {duration(now - v.start)}
        {v.ascents.length ? ` · ${sends} ${sends === 1 ? 'send' : 'sends'}` : ''}
      </Text>
      {v.notes ? <Ionicons name="document-text-outline" size={14} color={colors.textOnDark2} style={{ marginLeft: 6 }} /> : null}
      <Ionicons name="chevron-forward" size={14} color={colors.textOnDark2} style={{ marginLeft: 4 }} />
    </Press>
  );
}

const s = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    height: 34,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.navy,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: colors.navy,
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.sendBright, marginRight: space.sm },
});
