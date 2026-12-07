import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { RouteLite } from '../api/types';
import { closeSheet } from '../components/Sheet';
import { Press, Swatch, T } from '../components/ui';
import type { Progress } from '../data/hooks';
import { useFilters } from '../store/local';
import { colors, space, type } from '../theme';

/** Circuit picker with per-circuit progress (sent / total). */
export function CircuitSheet({ routes, progress }: { routes: RouteLite[]; progress: Map<string, Progress> }) {
  const current = useFilters((s) => s.circuit);
  const set = useFilters((s) => s.set);

  const rows = useMemo(() => {
    const m = new Map<string, { name: string; color: string; total: number; sent: number; minGi: number }>();
    for (const r of routes) {
      if (!r.circuit) continue;
      const c = m.get(r.circuit) ?? { name: r.circuit, color: r.circuitColor ?? r.color, total: 0, sent: 0, minGi: Infinity };
      c.total++;
      if (progress.get(r.id)?.sent) c.sent++;
      c.minGi = Math.min(c.minGi, r.gi);
      m.set(r.circuit, c);
    }
    return [...m.values()].sort((a, b) => a.minGi - b.minGi);
  }, [routes, progress]);
  const allSent = useMemo(() => routes.filter((r) => progress.get(r.id)?.sent).length, [routes, progress]);

  const pick = (name: string | null) => {
    Haptics.selectionAsync();
    set({ circuit: name });
    closeSheet();
  };

  return (
    <View>
      <T v="h2" style={{ marginBottom: space.sm }}>
        Circuits
      </T>
      <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
        <Row name="All circuits" color={null} sent={allSent} total={routes.length} on={!current} onPress={() => pick(null)} />
        {rows.map((c) => (
          <Row key={c.name} name={c.name} color={c.color} sent={c.sent} total={c.total} on={current === c.name} onPress={() => pick(c.name)} />
        ))}
      </ScrollView>
    </View>
  );
}

function Row({ name, color, sent, total, on, onPress }: { name: string; color: string | null; sent: number; total: number; on: boolean; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={s.row}>
      {color ? <Swatch color={color} size={20} /> : <Ionicons name="layers-outline" size={20} color={colors.navy} />}
      <Text style={[type.bodyMed, { color: colors.navy, flex: 1, marginLeft: space.md }]} numberOfLines={1}>
        {name}
      </Text>
      <View style={s.bar}>
        <View style={[s.fill, { width: `${total ? (sent / total) * 100 : 0}%` }]} />
      </View>
      <Text style={[type.smallMed, { color: colors.text2, width: 54, textAlign: 'right' }]}>
        {sent}/{total}
      </Text>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={20} color={on ? colors.blue : colors.line2} style={{ marginLeft: space.sm }} />
    </Press>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', height: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, overflow: 'hidden' },
  bar: { width: 56, height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.send },
});
