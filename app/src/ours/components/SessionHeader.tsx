import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Press, T } from '../../components/ui';
import type { SessionView } from '../../personal/sessionize';
import { colors, space } from '../../theme';

/**
 * Find a session by the id it was opened with. A worked-out session's id
 * (`auto:<first climb id>`) can change as climbs come and go, so fall back to the
 * session holding that climb.
 */
export function findSession(views: SessionView[], id: string) {
  const hit = views.find((v) => v.id === id);
  if (hit) return hit;
  // a day of bleau.info or Topo ticks, since stored (notes added): the session now holding that day's ticks
  for (const src of ['bleau', 'topo'] as const) {
    if (!id.startsWith(`${src}:`)) continue;
    const day = id.slice(src.length + 1);
    return views.find((v) => (v as { [k in typeof src]?: { ymd: string }[] })[src]?.some((e) => e.ymd === day)) ?? null;
  }
  if (!id.startsWith('auto:')) return null;
  const climb = id.slice(5);
  return views.find((v) => v.ascents.some((a) => a.id === climb)) ?? null;
}

/** Re-render every `ms` while `on`, for a running clock. */
export function useNow(on: boolean, ms = 30_000) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [on, ms]);
  return now;
}

/**
 * The navy bar across the top of a session and everything inside it (the session page,
 * the gym's floorplan while logging), so they read as one place.
 */
export function SessionHeader({ title, sub, onBack, top, live }: { title: string; sub?: string | null; onBack: () => void; top: number; live?: boolean }) {
  return (
    <View style={[s.header, { paddingTop: top + space.sm }]}>
      <Press onPress={onBack} borderless accessibilityRole="button" accessibilityLabel="Back" style={s.navBtn} ripple="rgba(0,0,0,0.08)">
        <Ionicons name="arrow-back" size={24} color={colors.text} />
      </Press>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <T v="h2" color={colors.text} numberOfLines={1}>
          {title}
        </T>
        {sub ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {live ? <View style={s.liveDot} /> : null}
            <T v="small" color={colors.text2} numberOfLines={1}>
              {sub}
            </T>
          </View>
        ) : null}
      </View>
      <View style={s.navBtn} />
    </View>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.sm, paddingBottom: space.md, flexDirection: 'row', alignItems: 'center' },
  navBtn: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.send, marginRight: 6 },
});
