import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from '../../components/Sheet';
import { Button, Card, Chip, Empty, Press, Spinner, T } from '../../components/ui';
import { alert } from '../../lib/alert';
import { colors, radius, space, type } from '../../theme';
import type { ScreenProps } from '../nav';
import { fetchPeople, removePerson, setPerson, type People, type Person } from '../people/api';

/**
 * Account → People (admins only): who's invited, and their roles. Private opens the private
 * integrations (Griptonite and the other services); admin opens this screen, Site activity and
 * Reports. The server checks every change (server/people.py).
 */
export default function PeopleScreen({ navigation }: ScreenProps<'People'>) {
  const insets = useSafeAreaInsets();
  const [data, setData] = useState<People | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [email, setEmail] = useState('');
  const [priv, setPriv] = useState(false);
  const [adding, setAdding] = useState(false);

  const run = useCallback(
    () =>
      fetchPeople()
        .then((p) => {
          setData(p);
          setError(p ? null : 'Only admins can see people.');
        })
        .catch((e) => setError((e as Error).message))
        .finally(() => setBusy(false)),
    [],
  );
  useEffect(() => void run(), [run]);
  const load = () => {
    setBusy(true);
    void run();
  };
  const change = (p: Promise<People>) =>
    p.then(setData).catch((e) => {
      toast((e as Error).message, 'error');
      void run();
    });

  const add = () => {
    setAdding(true);
    void setPerson(email.trim(), priv ? { private: true } : {})
      .then((p) => {
        setData(p);
        setEmail('');
        setPriv(false);
        toast('Added', 'send');
      })
      .catch((e) => toast((e as Error).message, 'error'))
      .finally(() => setAdding(false));
  };
  const remove = (p: Person) =>
    alert(`Remove ${p.email}?`, 'They’re uninvited and lose their roles.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void change(removePerson(p.email)) },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={navigation.goBack} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Press>
        <T v="h2" color={colors.text} style={{ marginLeft: space.sm, flex: 1 }}>
          People
        </T>
        <Press onPress={load} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="refresh" size={22} color={colors.text} />
        </Press>
      </View>
      {!data ? (
        busy ? (
          <Spinner style={{ marginTop: space.xxl }} />
        ) : (
          <Empty icon="people-outline" title="No people" body={error ?? undefined} />
        )
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={busy} onRefresh={load} />}
        >
          <Card style={{ gap: space.md }}>
            <T v="h3">Add someone</T>
            <TextInput
              style={s.input}
              placeholder="their@email.com"
              placeholderTextColor={colors.text3}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              onSubmitEditing={add}
            />
            <View style={s.row}>
              <Chip label="Private" icon={priv ? 'checkmark' : 'add'} active={priv} onPress={() => setPriv((v) => !v)} />
            </View>
            <T v="small" color={colors.text3}>
              {data.inviteOnly ? 'They can sign in from now on.' : 'Anyone may sign in already.'} Private also opens Griptonite and the other services.
            </T>
            <Button label="Add" icon="person-add-outline" onPress={add} loading={adding} disabled={!email.includes('@')} />
          </Card>

          {data.people.map((p) => (
            <Card key={p.email} style={{ gap: space.sm }}>
              <View style={s.row}>
                <T v="bodyMed" style={{ flex: 1 }} numberOfLines={1}>
                  {p.email}
                </T>
                {p.fixed ? null : (
                  <Press onPress={() => remove(p)} borderless style={{ padding: 6 }}>
                    <Ionicons name="trash-outline" size={18} color={colors.text3} />
                  </Press>
                )}
              </View>
              <View style={s.row}>
                <Chip label="Private" active={p.private || p.admin} onPress={p.admin ? undefined : () => void change(setPerson(p.email, { private: !p.private }))} />
                <Chip label={p.fixed ? 'Admin (server)' : 'Admin'} active={p.admin} onPress={p.fixed ? undefined : () => void change(setPerson(p.email, { admin: !p.admin }))} />
                {!p.invited ? <T v="small" color={colors.danger}>not invited</T> : null}
              </View>
            </Card>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.sm, paddingBottom: space.md, flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' },
  input: { ...type.body, color: colors.text, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, paddingHorizontal: space.md, height: 44 },
});
