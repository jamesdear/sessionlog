import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Press, T } from '../../components/ui';
import { alert } from '../../lib/alert';
import { colors, space } from '../../theme';

/**
 * A linked outdoor account under Account → Linked accounts (bleau.info, The Topo, 8a.nu): what
 * came in, and a button each to read again and to unlink. The row itself does nothing when
 * tapped; unlinking takes its own button and a yes.
 */
export function LinkedAccountRow({
  icon,
  name,
  username,
  line,
  status,
  onRefresh,
  onUnlink,
  unlinkMessage,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  name: string;
  username: string;
  line: string | null;
  status: 'idle' | 'syncing' | 'error' | string;
  onRefresh: () => void;
  onUnlink: () => void;
  /** What unlinking does, for the question before it. */
  unlinkMessage: string;
}) {
  const busy = status === 'syncing';
  const failed = status === 'error';
  const unlink = () =>
    alert(`Unlink ${name}?`, unlinkMessage, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Unlink', style: 'destructive', onPress: onUnlink },
    ]);

  return (
    <View style={s.row}>
      <MaterialCommunityIcons name={icon} size={22} color={colors.ink} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <View style={s.title}>
          <T v="bodyMed">{name}</T>
          <T v="caption" color={failed ? colors.danger : colors.send}>
            {busy ? 'SYNCING' : failed ? 'ERROR' : 'LINKED'}
          </T>
        </View>
        <T v="small" color={failed ? colors.danger : colors.text3} numberOfLines={2}>
          {username} · {line}
        </T>
      </View>
      <Press onPress={busy ? undefined : onRefresh} disabled={busy} style={s.icon} accessibilityLabel={`Read ${name} again`} accessibilityRole="button">
        {busy ? <ActivityIndicator size="small" color={colors.text3} /> : <Ionicons name="refresh" size={20} color={colors.accentText} />}
      </Press>
      <Press onPress={unlink} style={s.unlink} accessibilityLabel={`Unlink ${name}`} accessibilityRole="button">
        <T v="smallMed" color={colors.danger}>
          Unlink
        </T>
      </Press>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  unlink: { minWidth: 56, height: 40, alignItems: 'flex-end', justifyContent: 'center' },
});
