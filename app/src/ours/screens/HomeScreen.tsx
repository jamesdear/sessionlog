import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import React, { useMemo, useState } from 'react';
import { Chip } from '../../components/ui';
import { useProfile } from '../../data/hooks';
import { useBleau } from '../bleau/store';
import { useOurPoints, useOurSessions } from '../data';
import { useEighta } from '../eighta/store';
import HomeView, { type HomeActions } from '../home/HomeView';
import type { Links } from '../home/usage';
import type { RootParams } from '../nav';
import { startAt, startOrResume } from '../session';
import { useTopo } from '../topo/store';

type Nav = NativeStackNavigationProp<RootParams>;

/**
 * Home: what the app opens on. The same frame for everyone, then a card for each activity
 * this person uses (home/HomeView). In development a Lab button opens Home as made-up people.
 */
export default function HomeScreen() {
  const nav = useNavigation<Nav>();
  const profile = useProfile().data;
  const points = useOurPoints();
  const views = useOurSessions();
  const [now] = useState(() => Date.now()); // fixed while the page is open

  const bleau = useBleau((s) => (s.username ? s.lastSync : undefined));
  const topo = useTopo((s) => (s.username ? s.lastSync : undefined));
  const eighta = useEighta((s) => (s.username ? s.lastSync : undefined));
  // the MoonBoard is a bundled import, not a linked account: it shows when there are climbs
  const links = useMemo<Links>(() => {
    const out: Links = {};
    if (bleau !== undefined) out.font = { lastRead: bleau };
    if (topo !== undefined || eighta !== undefined) out.outdoor = { lastRead: Math.max(topo ?? 0, eighta ?? 0) || null };
    return out;
  }, [bleau, topo, eighta]);

  const actions: HomeActions = {
    start: () => startOrResume(nav, views),
    openSession: (id) => nav.navigate('Session', { id }),
    startAt: (venueId, name) => startAt(nav, { kind: 'gym', venueId, name }),
    openLinks: () => nav.navigate('Tabs', { screen: 'Account' }),
  };

  return (
    <HomeView
      name={profile?.first_name || profile?.name || null}
      views={views}
      points={points}
      links={links}
      now={now}
      actions={actions}
      headerRight={__DEV__ ? <Chip label="Lab" icon="flask-outline" dark onPress={() => nav.navigate('HomeLab')} /> : null}
    />
  );
}
