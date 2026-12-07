import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from '../../components/Sheet';
import { Button, Card, Chip, Press, Spinner, T } from '../../components/ui';
import { alert } from '../../lib/alert';
import { colors, radius, space, type } from '../../theme';
import { listKeys, makeKey, revokeKey } from '../apiKeys/api';
import type { ApiKey } from '../apiKeys/types';
import type { ScreenProps } from '../nav';

const SCOPES: { id: ApiKey['scope']; label: string; about: string }[] = [
  { id: 'read', label: 'Read only', about: 'Download your data, read reports. Changes nothing.' },
  { id: 'full', label: 'Full', about: 'Anything the app can do as you, changes included.' },
];

/**
 * Account → API keys (web): keys for scripts and tools to reach SessionLog as you
 * (server/api_keys.py). A new key is shown once, to copy; after that only its first characters.
 */
export default function ApiKeysScreen({ navigation }: ScreenProps<'ApiKeys'>) {
  const insets = useSafeAreaInsets();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [scope, setScope] = useState<ApiKey['scope']>('read');
  const [making, setMaking] = useState(false);
  const [fresh, setFresh] = useState<(ApiKey & { key: string }) | null>(null);

  const load = useCallback(
    () =>
      listKeys()
        .then((k) => {
          setKeys(k);
          setError(null);
        })
        .catch((e) => setError((e as Error).message)),
    [],
  );
  useEffect(() => void load(), [load]);

  const make = async () => {
    setMaking(true);
    try {
      const k = await makeKey(name.trim(), scope);
      setFresh(k);
      setName('');
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setMaking(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied', 'send');
    } catch {
      toast('Couldn’t copy: select it and copy it yourself', 'error');
    }
  };

  const revoke = (k: ApiKey) =>
    alert(`Revoke “${k.name}”?`, 'Anything using it stops working at once.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: () =>
          void revokeKey(k.id)
            .then(() => {
              if (fresh?.id === k.id) setFresh(null);
              return load();
            })
            .catch((e) => toast((e as Error).message, 'error')),
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={[s.header, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={navigation.goBack} borderless style={{ padding: 8 }} ripple="rgba(0,0,0,0.08)">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </Press>
        <T v="h2" color={colors.text} style={{ marginLeft: space.sm, flex: 1 }}>
          API keys
        </T>
      </View>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xl }} keyboardShouldPersistTaps="handled">
        {fresh ? (
          <Card style={{ gap: space.sm, borderWidth: 2, borderColor: colors.send }}>
            <T v="h3">“{fresh.name}” is ready</T>
            <T v="small" color={colors.text2}>
              Copy it now: it won’t be shown again.
            </T>
            <T v="small" selectable style={s.code}>
              {fresh.key}
            </T>
            <View style={s.row}>
              <Button label="Copy" icon="copy-outline" onPress={() => void copy(fresh.key)} style={{ flex: 1 }} />
              <Button label="Done" tone="ghost" onPress={() => setFresh(null)} style={{ flex: 1 }} />
            </View>
          </Card>
        ) : null}

        <Card style={{ gap: space.md }}>
          <T v="h3">New key</T>
          <TextInput style={s.input} placeholder="What it’s for, e.g. “laptop script”" placeholderTextColor={colors.text3} value={name} onChangeText={setName} maxLength={60} />
          <View style={s.row}>
            {SCOPES.map((o) => (
              <Chip key={o.id} label={o.label} active={scope === o.id} onPress={() => setScope(o.id)} />
            ))}
          </View>
          <T v="small" color={colors.text3}>
            {SCOPES.find((o) => o.id === scope)!.about}
          </T>
          <Button label="Make key" icon="key-outline" onPress={() => void make()} loading={making} disabled={!name.trim()} />
        </Card>

        <Card style={{ gap: space.sm }}>
          <T v="h3">Your keys</T>
          {!keys ? (
            error ? (
              <T v="small" color={colors.danger}>
                {error}
              </T>
            ) : (
              <Spinner />
            )
          ) : keys.length ? (
            keys.map((k) => (
              <View key={k.id} style={s.keyRow}>
                <View style={{ flex: 1 }}>
                  <T v="bodyMed" numberOfLines={1}>
                    {k.name}
                  </T>
                  <T v="small" color={colors.text3} numberOfLines={1}>
                    {k.hint}… · {k.scope === 'read' ? 'read only' : 'full'} · {k.usedAt ? `used ${day(k.usedAt)}` : 'never used'}
                  </T>
                </View>
                <Press onPress={() => revoke(k)} style={s.revoke} accessibilityLabel={`Revoke ${k.name}`}>
                  <T v="smallMed" color={colors.danger}>
                    Revoke
                  </T>
                </Press>
              </View>
            ))
          ) : (
            <T v="small" color={colors.text3}>
              None yet.
            </T>
          )}
        </Card>

        <Card style={{ gap: space.sm }}>
          <T v="h3">Using a key</T>
          <T v="small" color={colors.text2}>
            Send it as a bearer token to sessionlog.io/data. Your whole database, as a SQLite file:
          </T>
          <T v="small" selectable style={s.code}>
            {'curl -H "Authorization: Bearer slk_…" https://sessionlog.io/data/me/database -o sessionlog.db'}
          </T>
          <T v="small" color={colors.text2}>
            Admins can also read reports (/data/feedback) and site activity (/data/usage).
          </T>
        </Card>
      </ScrollView>
    </View>
  );
}

const day = (sec: number) => new Date(sec * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.sm, paddingBottom: space.md, flexDirection: 'row', alignItems: 'center' },
  row: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  input: { ...type.body, color: colors.text, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, paddingHorizontal: space.md, height: 44 },
  code: { fontFamily: 'monospace', backgroundColor: colors.bg, padding: space.sm, borderRadius: radius.sm, color: colors.text },
  keyRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  revoke: { minHeight: 40, minWidth: 64, alignItems: 'flex-end', justifyContent: 'center' },
});
