import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { signOut, slAbout } from '../../api/client';
import { AppSwitch } from '../../components/AppSwitch';
import { toast } from '../../components/Sheet';
import { Button, Card, Chip, Press, T } from '../../components/ui';
import { useDisplaySystem, useProfile } from '../../data/hooks';
import { DISPLAY_SYSTEMS } from '../../lib/grades';
import { clearCache } from '../../store/cache';
import { useAscents, usePersonal, usePrefs } from '../../store/local';
import { colors, radius, space, type } from '../../theme';
import type { RootParams } from '../nav';
import { SOURCES } from '../sources';
import { fetchPeople } from '../people/api';
import { keysHere } from '../apiKeys/api';
import { GYM_APP } from '../../personal/gymApp';

/** Accounts that will link here later, each bringing its own logbook in. */
/**
 * The Account tab: who I am, the accounts linked to it, where my data lives, and app
 * settings.
 */
export default function AccountScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootParams>>();
  const insets = useSafeAreaInsets();
  const profile = useProfile().data;
  const setSystem = usePrefs((s) => s.setSystem);
  const boulder = useDisplaySystem('BOULDER');
  const sport = useDisplaySystem('SPORT');
  const linked = usePersonal((s) => s.gymApp);
  const sheets = usePersonal((s) => !!s.sheets);
  const count = useAscents((s) => s.items.length);
  const where = ['This device', linked && GYM_APP, sheets && 'Google Sheet'].filter(Boolean).join(' + ');
  // People, Site activity and Reports show only for admins: the server says (null for anyone else)
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    fetchPeople()
      .then((p) => setAdmin(!!p))
      .catch(() => {});
  }, []);
  const name = profile?.name || [profile?.first_name, profile?.last_name].filter(Boolean).join(' ');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.lg }]}>
        {profile?.picture_url ? (
          <Image source={profile.picture_url} style={s.avatar} cachePolicy="disk" />
        ) : (
          <View style={[s.avatar, s.initial]}>
            <T v="h2" color={colors.ink}>
              {(name || '?')[0].toUpperCase()}
            </T>
          </View>
        )}
        <View style={{ flex: 1, marginLeft: space.md }}>
          <T v="h1" color={colors.text} numberOfLines={1}>
            {name || 'Account'}
          </T>
          <T v="small" color={colors.text2} numberOfLines={1}>
            {profile?.email ?? ''}
          </T>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}>
        <Card style={{ gap: space.md }}>
          <T v="h3">Linked accounts</T>
          <SignedInWith />
          {/* other services go through this site for the people on its list only (server/connectors.py); a phone reaches them itself */}
          {Platform.OS !== 'web' || slAbout()?.listed ? SOURCES.map(({ key, Account }) => (Account ? <Account key={key} /> : null)) : null}
        </Card>

        <Press onPress={() => nav.navigate('PersonalData')} style={s.link}>
          <View style={{ flex: 1 }}>
            <T v="h3">Your data</T>
            <T v="small" color={colors.text3} style={{ marginTop: 4 }}>
              {where} · {count} entr{count === 1 ? 'y' : 'ies'}
            </T>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.text3} />
        </Press>

        {keysHere ? (
          <Press onPress={() => nav.navigate('ApiKeys')} style={s.link}>
            <View style={{ flex: 1 }}>
              <T v="h3">API keys</T>
              <T v="small" color={colors.text3} style={{ marginTop: 4 }}>
                For scripts and tools to reach your data
              </T>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.text3} />
          </Press>
        ) : null}

        {admin ? (
          <Press onPress={() => nav.navigate('People')} style={s.link}>
            <View style={{ flex: 1 }}>
              <T v="h3">People</T>
              <T v="small" color={colors.text3} style={{ marginTop: 4 }}>
                Invite people; who has private and admin
              </T>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.text3} />
          </Press>
        ) : null}
        {/* Site activity is the website's own (usage/api.web.ts) */}
        {admin && Platform.OS === 'web' ? (
          <Press onPress={() => nav.navigate('SiteActivity')} style={s.link}>
            <View style={{ flex: 1 }}>
              <T v="h3">Site activity</T>
              <T v="small" color={colors.text3} style={{ marginTop: 4 }}>
                Who uses sessionlog.io, and when
              </T>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.text3} />
          </Press>
        ) : null}
        {admin ? (
          <Press onPress={() => nav.navigate('Reports')} style={s.link}>
            <View style={{ flex: 1 }}>
              <T v="h3">Reports</T>
              <T v="small" color={colors.text3} style={{ marginTop: 4 }}>
                Bugs and ideas people sent
              </T>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.text3} />
          </Press>
        ) : null}

        <Card>
          <T v="h3">Bouldering grades</T>
          <View style={s.chips}>
            {DISPLAY_SYSTEMS.filter((d) => d.for.includes('BOULDER')).map((d) => (
              <Chip key={d.id} label={d.label} active={boulder === d.id} onPress={() => setSystem('boulder', d.id)} />
            ))}
          </View>
          <T v="h3" style={{ marginTop: space.lg }}>
            Sport grades
          </T>
          <View style={s.chips}>
            {DISPLAY_SYSTEMS.filter((d) => d.for.includes('SPORT')).map((d) => (
              <View key={d.id} style={{ marginBottom: space.sm }}>
                <Chip label={d.label} active={sport === d.id} onPress={() => setSystem('sport', d.id)} />
              </View>
            ))}
          </View>
        </Card>

        <AppSwitch />

        <Button
          label="Clear cached data"
          tone="ghost"
          icon="refresh"
          onPress={() => {
            clearCache();
            toast('Cache cleared');
          }}
        />
        <Button label="Sign out" tone="dark" icon="log-out-outline" onPress={signOut} />

        <T v="caption" color={colors.text3} style={{ textAlign: 'center', marginTop: space.lg }}>
          SESSIONLOG 0.1 · NOT AFFILIATED WITH GRIPTONITE
        </T>
      </ScrollView>
    </View>
  );
}

/** Signed in to SessionLog itself (Google, an emailed code): with what. */
function SignedInWith() {
  const a = slAbout();
  if (!a) return null;
  return (
    <View style={s.account}>
      <MaterialCommunityIcons name="account-circle-outline" size={22} color={colors.ink} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <T v="bodyMed">SessionLog</T>
        <T v="small" color={colors.text3} numberOfLines={1}>
          {a.email ?? ''}
        </T>
      </View>
      <T v="caption" color={colors.send}>
        SIGNED IN
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  linkBtn: { minHeight: 40, minWidth: 56, alignItems: 'flex-end', justifyContent: 'center' },
  input: { ...type.body, color: colors.text, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, paddingHorizontal: space.md, height: 44 },
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.lg, paddingBottom: space.lg, flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.line },
  initial: { alignItems: 'center', justifyContent: 'center' },
  account: { flexDirection: 'row', alignItems: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.sm },
  link: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, overflow: 'hidden' },
});
