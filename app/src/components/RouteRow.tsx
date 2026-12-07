import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { RouteLite } from '../api/types';
import type { Progress } from '../data/hooks';
import { relative } from '../lib/dates';
import { colors, fonts, space, type } from '../theme';
import { Press, Swatch } from './ui';

export const ROW_HEIGHT = 69;

type Props = {
  route: RouteLite;
  progress: Progress;
  alt: string | null; // grade in user's display system, when different
  onOpen: (r: RouteLite) => void;
  onMap: (r: RouteLite) => void;
};

/** List row as in the reference app: colour dot + grade, "set X ago | N ascents", map button. */
export const RouteRow = memo(
  function RouteRow({ route: r, progress: p, alt, onOpen, onMap }: Props) {
    return (
      <Press style={s.row} onPress={() => onOpen(r)}>
        <View style={{ flex: 1 }}>
          <View style={s.line}>
            <Swatch color={r.color} size={22} />
            <Text style={[type.h2, s.grade]}>{r.grade}</Text>
            {alt ? <Text style={[type.small, { color: colors.text3, marginLeft: 6 }]}>{alt}</Text> : null}
            {p.flash ? (
              <MaterialCommunityIcons name="lightning-bolt" size={18} color="#E0A800" style={{ marginLeft: 6 }} />
            ) : p.sent ? (
              <Ionicons name="checkmark-circle" size={18} color={colors.send} style={{ marginLeft: 6 }} />
            ) : p.tries ? (
              <Text style={[type.caption, s.tries]}>{p.tries} {p.tries === 1 ? 'TRY' : 'TRIES'}</Text>
            ) : null}
            {r.name ? (
              <Text numberOfLines={1} style={[type.small, { color: colors.text2, marginLeft: 8, flexShrink: 1 }]}>
                {r.name}
              </Text>
            ) : null}
          </View>
          <View style={s.meta}>
            <Text style={[type.small, { color: colors.text2 }]}>{relative(r.setAt)}</Text>
            <View style={s.vr} />
            <Text style={[type.small, { color: colors.text2 }]}>{r.sends} ascents</Text>
            {r.circuit ? (
              <>
                <View style={s.vr} />
                <Text numberOfLines={1} style={[type.small, { color: colors.text3, flexShrink: 1 }]}>
                  {r.circuit}
                </Text>
              </>
            ) : null}
          </View>
        </View>
        {r.mapId && r.mx >= 0 ? (
          <Press onPress={() => onMap(r)} borderless style={s.mapBtn}>
            <Ionicons name="map" size={20} color={colors.accentText} />
          </Press>
        ) : null}
      </Press>
    );
  },
  (a, b) =>
    a.route === b.route &&
    a.alt === b.alt &&
    a.progress.flash === b.progress.flash &&
    a.progress.sent === b.progress.sent &&
    a.progress.tries === b.progress.tries,
);

const s = StyleSheet.create({
  row: {
    height: ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.lg,
    backgroundColor: colors.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line2,
  },
  line: { flexDirection: 'row', alignItems: 'center' },
  grade: { color: colors.ink, marginLeft: 10, fontFamily: fonts.bold },
  tries: { color: colors.text2, backgroundColor: colors.bg, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginLeft: 6, overflow: 'hidden' },
  meta: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  vr: { width: 1, height: 14, backgroundColor: colors.line2, marginHorizontal: 8 },
  mapBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
