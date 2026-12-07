import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SessionsList } from '../components/SessionsList';
import { StatsView } from '../components/Stats';
import { useOurSessions } from '../data';
import { startOrResume } from '../session';
import { Press, Segmented, T } from '../../components/ui';
import type { RootParams } from '../nav';
import { colors, space } from '../../theme';

type View_ = 'sessions' | 'stats';

/** The Log tab: every session to drill into, and the stats across them. */
export default function LogScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootParams>>();
  const insets = useSafeAreaInsets();
  const views = useOurSessions();
  const [view, setView] = useState<View_>('sessions');
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.lg }]}>
        <View style={s.titleRow}>
          <T v="h1" color="#fff" style={{ flex: 1 }}>
            Log
          </T>
          <Press onPress={() => startOrResume(nav, views)} borderless style={s.btn}>
            <Ionicons name="add" size={26} color={colors.navy} />
          </Press>
        </View>
        <Segmented<View_>
          dark
          options={[
            { key: 'sessions', label: 'Sessions' },
            { key: 'stats', label: 'Stats' },
          ]}
          value={view}
          onChange={setView}
        />
      </View>
      {view === 'sessions' ? <SessionsList /> : <StatsView />}
    </View>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.navy, paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  btn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#E9E9EF', alignItems: 'center', justifyContent: 'center' },
});
