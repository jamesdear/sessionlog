import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Chip, Press, T } from '../../components/ui';
import { colors, space } from '../../theme';
import HomeView, { type HomeActions } from '../home/HomeView';
import { mockPeople } from '../home/mockWorld';
import type { ScreenProps } from '../nav';

/**
 * The Home lab (development only): Home as each made-up person (home/mockWorld) would see
 * it, with a switcher across the top. Nothing here reads or writes real data; the buttons
 * on Home only say what they'd do.
 */
export default function HomeLabScreen({ navigation }: ScreenProps<'HomeLab'>) {
  const insets = useSafeAreaInsets();
  const [now] = useState(() => Date.now());
  const people = useMemo(() => mockPeople(now), [now]);
  const [id, setId] = useState(people[0].id);
  const [said, setSaid] = useState<string | null>(null);
  const p = people.find((x) => x.id === id)!;

  const say = (what: string) => () => setSaid(what);
  const actions: HomeActions = {
    start: say('Start (or resume) a session'),
    openSession: (sid) => setSaid(`Open session ${sid}`),
    startAt: (_v, name) => setSaid(`Start a session at ${name}`),
    openLinks: say('Account → linked accounts'),
  };

  const top = (
    <View style={[s.bar, { paddingTop: insets.top + space.sm }]}>
      <View style={s.row}>
        <Press onPress={() => navigation.goBack()} hitSlop={10} style={{ marginRight: space.sm }}>
          <Ionicons name="chevron-back" size={22} color="#fff" />
        </Press>
        <T v="caption" color={colors.textOnDark2}>
          HOME LAB · MADE-UP PEOPLE
        </T>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingVertical: space.sm }}>
        {people.map((x) => (
          <Chip
            key={x.id}
            label={x.name}
            dark
            active={x.id === id}
            onPress={() => {
              setId(x.id);
              setSaid(null);
            }}
          />
        ))}
      </ScrollView>
      <T v="small" color={colors.textOnDark2}>
        {p.about}
      </T>
      {said ? (
        <T v="smallMed" color={colors.flash} style={{ marginTop: 4 }}>
          {`Would: ${said}`}
        </T>
      ) : null}
    </View>
  );

  return <HomeView name={p.name.split(' ')[0]} views={p.views} points={p.points} links={p.links} now={now} actions={actions} top={top} />;
}

const s = StyleSheet.create({
  bar: { backgroundColor: colors.navy2, paddingHorizontal: space.lg, paddingBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center' },
});
