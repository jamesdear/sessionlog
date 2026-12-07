import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React, { memo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  PressableProps,
  StyleProp,
  StyleSheet,
  Text,
  TextProps,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { colors, fonts, radius, space, type } from '../theme';
import { routeColors } from '../lib/routeColors';

export { routeColors };

// ── Text ───────────────────────────────────────────────────────────────────
type Variant = keyof typeof type;
export const T = memo(function T({
  v = 'body',
  color = colors.text,
  style,
  ...rest
}: TextProps & { v?: Variant; color?: string }) {
  return <Text {...rest} style={[type[v], { color }, style]} />;
});

// ── Pressable with native ripple (feedback without a JS round-trip) ────────
export function Press({
  style,
  ripple = 'rgba(1,0,36,0.08)',
  borderless,
  ...rest
}: PressableProps & { style?: StyleProp<ViewStyle>; ripple?: string; borderless?: boolean }) {
  return (
    <Pressable
      android_ripple={{ color: ripple, borderless, foreground: true }}
      hitSlop={6}
      unstable_pressDelay={0}
      {...rest}
      style={style}
    />
  );
}

// ── Route colour swatch ────────────────────────────────────────────────────
/** A route's colours filling its parent (which clips it): one colour, or a stripe for each. */
export const ColorFill = memo(function ColorFill({ color }: { color: string }) {
  const cs = routeColors(color);
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { flexDirection: 'row' }]}>
      {cs.map((c, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: c }} />
      ))}
    </View>
  );
});

export const Swatch = memo(function Swatch({ color, size = 14, ring }: { color: string; size?: number; ring?: string | null }) {
  const light = isLight(color);
  const multi = routeColors(color).length > 1;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: routeColors(color)[0],
        borderWidth: light ? StyleSheet.hairlineWidth * 2 : 0,
        borderColor: colors.line2,
        ...(ring ? { outlineColor: ring, outlineWidth: 2, outlineOffset: 1 } : null),
      }}
    >
      {multi ? <ColorFill color={color} /> : null}
    </View>
  );
});

/** Text over stripes of route colours: white with a dark halo, so it reads on any of them. */
export const onStripes = { color: '#fff', textShadowColor: 'rgba(1,0,36,0.85)', textShadowRadius: 3, textShadowOffset: { width: 0, height: 0 } } as const;

/** Whether dark text reads on the colour. Several colours: no (text on stripes is light, with a shadow). */
export function isLight(color: string) {
  const cs = routeColors(color);
  if (cs.length > 1) return false;
  const h = cs[0].replace('#', '');
  if (h.length < 6) return false;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 186;
}

/** Big grade block tinted with the route's hold colour — the left edge of every route row. */
export const GradeBlock = memo(function GradeBlock({
  grade,
  color,
  size = 52,
  sub,
}: {
  grade: string;
  color: string;
  size?: number;
  sub?: string | null;
}) {
  const light = isLight(color);
  return (
    <View
      style={[
        s.gradeBlock,
        {
          width: size,
          height: size,
          backgroundColor: routeColors(color)[0],
          borderWidth: light ? 1 : 0,
          overflow: 'hidden',
        },
      ]}
    >
      {routeColors(color).length > 1 ? <ColorFill color={color} /> : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        style={[type.grade, { fontSize: size * 0.4, lineHeight: size * 0.46, color: light ? colors.ink : '#fff' }, routeColors(color).length > 1 && onStripes]}
      >
        {grade}
      </Text>
      {sub ? (
        <Text numberOfLines={1} style={[type.caption, { fontSize: 9, color: light ? colors.text2 : 'rgba(255,255,255,0.85)' }]}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
});

// ── Progress badge (flash = gold bolt, send = green tick, tries = count) ───
export const ProgressBadge = memo(function ProgressBadge({
  flash,
  sent,
  tries,
  size = 28,
}: {
  flash: boolean;
  sent: boolean;
  tries: number;
  size?: number;
}) {
  if (flash)
    return (
      <View style={[s.badge, { width: size, height: size, backgroundColor: colors.flash }]}>
        <MaterialCommunityIcons name="lightning-bolt" size={size * 0.62} color={colors.ink} />
      </View>
    );
  if (sent)
    return (
      <View style={[s.badge, { width: size, height: size, backgroundColor: colors.send }]}>
        <Ionicons name="checkmark" size={size * 0.64} color="#fff" />
      </View>
    );
  if (tries > 0)
    return (
      <View style={[s.badge, { width: size, height: size, backgroundColor: colors.line }]}>
        <Text style={[type.smallMed, { color: colors.text2, fontSize: size * 0.42 }]}>{tries}</Text>
      </View>
    );
  return <View style={[s.badge, { width: size, height: size, borderWidth: 1.5, borderColor: colors.line2 }]} />;
});

// ── Chips ──────────────────────────────────────────────────────────────────
export const Chip = memo(function Chip({
  label,
  active,
  onPress,
  icon,
  dark,
  count,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  dark?: boolean;
  count?: number;
}) {
  const bg = active ? (dark ? '#fff' : colors.ink) : dark ? 'rgba(255,255,255,0.1)' : colors.card;
  const fg = active ? (dark ? colors.ink : '#fff') : dark ? '#fff' : colors.text;
  return (
    <Press
      onPress={onPress}
      style={[s.chip, { backgroundColor: bg, borderColor: active ? bg : dark ? 'rgba(255,255,255,0.18)' : colors.line2 }]}
      ripple={active ? 'rgba(255,255,255,0.2)' : undefined}
    >
      {icon ? <Ionicons name={icon} size={14} color={fg} style={{ marginRight: 4 }} /> : null}
      <Text style={[type.smallMed, { color: fg }]}>{label}</Text>
      {count != null ? <Text style={[type.small, { color: active ? fg : colors.text3, marginLeft: 4 }]}>{count}</Text> : null}
    </Press>
  );
});

export const Tag = memo(function Tag({ label, tone = 'grey' }: { label: string; tone?: 'grey' | 'blue' | 'gold' | 'green' }) {
  const bg = { grey: colors.bg, blue: colors.accentSoft, gold: colors.flashSoft, green: colors.sendSoft }[tone];
  return (
    <View style={[s.tag, { backgroundColor: bg }]}>
      <Text style={[type.caption, { color: colors.text2 }]}>{label}</Text>
    </View>
  );
});

// ── Segmented control ──────────────────────────────────────────────────────
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  dark,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
  dark?: boolean;
}) {
  return (
    <View style={[s.seg, dark && { backgroundColor: 'rgba(255,255,255,0.1)' }]}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Press
            key={o.key}
            onPress={() => onChange(o.key)}
            style={[s.segItem, on && { backgroundColor: dark ? '#fff' : colors.card, ...shadow(1) }]}
          >
            <Text style={[type.smallMed, { color: on ? colors.ink : dark ? colors.textOnDark2 : colors.text2 }]}>{o.label}</Text>
          </Press>
        );
      })}
    </View>
  );
}

// ── Misc ───────────────────────────────────────────────────────────────────
export function Card({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function Stat({ value, label, color = colors.text, style }: { value: string | number; label: string; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    // a gap after each, so two labels side by side never read as one ("NOT FINISHEDTIME HELD")
    <View style={[{ flex: 1, paddingRight: space.sm }, style]}>
      <Text style={[type.stat, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[type.caption, { color: colors.text3, textTransform: 'uppercase' }]}>{label}</Text>
    </View>
  );
}

export function Empty({ icon = 'leaf-outline', title, body, action }: { icon?: keyof typeof Ionicons.glyphMap; title: string; body?: string; action?: React.ReactNode }) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={36} color={colors.text3} />
      <T v="h3" style={{ marginTop: space.md, textAlign: 'center' }}>
        {title}
      </T>
      {body ? (
        <T v="small" color={colors.text3} style={{ marginTop: space.xs, textAlign: 'center' }}>
          {body}
        </T>
      ) : null}
      {action ? <View style={{ marginTop: space.lg }}>{action}</View> : null}
    </View>
  );
}

export function Spinner({ dark, style }: { dark?: boolean; style?: StyleProp<ViewStyle> }) {
  return <ActivityIndicator color={dark ? '#fff' : colors.ink} style={style} />;
}

export function Button({
  label,
  onPress,
  tone = 'primary',
  icon,
  loading,
  disabled,
  style,
}: {
  label: string;
  onPress?: () => void;
  tone?: 'primary' | 'send' | 'flash' | 'ghost' | 'dark';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: colors.accent, send: colors.send, flash: colors.flash, ghost: 'transparent', dark: colors.ink }[tone];
  const fg = tone === 'flash' ? colors.ink : tone === 'ghost' ? colors.accentText : '#fff';
  return (
    <Press
      onPress={onPress}
      disabled={disabled || loading}
      ripple="rgba(255,255,255,0.25)"
      style={[s.button, { backgroundColor: bg, opacity: disabled ? 0.45 : 1 }, tone === 'ghost' && { borderWidth: 1, borderColor: colors.line2 }, style]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={fg} style={{ marginRight: 8 }} /> : null}
          <Text style={[type.h3, { color: fg }]}>{label}</Text>
        </>
      )}
    </Press>
  );
}

export function shadow(level: 1 | 2 | 3): ViewStyle {
  return { elevation: level * 2, shadowColor: colors.ink, shadowOpacity: 0.08 * level, shadowRadius: 3 * level, shadowOffset: { width: 0, height: level } };
}

export const titleCase = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());

const s = StyleSheet.create({
  gradeBlock: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', borderColor: colors.line2, paddingHorizontal: 2 },
  badge: { borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 34,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    marginRight: space.sm,
    overflow: 'hidden',
  },
  tag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.sm, marginRight: 6, marginBottom: 6 },
  seg: { flexDirection: 'row', backgroundColor: colors.line, borderRadius: radius.md, padding: 3 },
  segItem: { flex: 1, alignItems: 'center', justifyContent: 'center', height: 32, borderRadius: radius.sm, overflow: 'hidden' },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg },
  empty: { alignItems: 'center', justifyContent: 'center', padding: space.xxl },
  button: { height: 52, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.xl, overflow: 'hidden' },
});

export { fonts };
