import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, TextInput, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDecay, withTiming } from 'react-native-reanimated';
import Svg, { Path, Text as SvgText } from 'react-native-svg';
import { Press, T } from '../../components/ui';
import { colors, fonts, radius, space, type } from '../../theme';

/** A ruler under the number: swipe it (it flings) to move a long way fast. */
export type RulerOpts = {
  /** A labelled long tick every `major` (e.g. 5 kg, 10 s). */
  major: number;
  /** The label under a long tick; the number itself if not given. */
  mark?: (v: number) => string;
  /** Pixels between ticks (default 12): smaller to cover more with one swipe. */
  px?: number;
};

/**
 * A number with − and + either side. A long press steps by `big`. With `ruler`, a ruler you swipe
 * sits under it and the number can be tapped and typed, for values that move a long way (a load
 * 40 kg off, a hang of 45 s).
 */
export function Stepper({
  label,
  value,
  onChange,
  step = 1,
  big,
  min = 0,
  max = 999,
  format = String,
  dark,
  size = 'md',
  ruler,
}: {
  label?: string;
  value: number;
  onChange: (v: number) => void;
  step?: number;
  big?: number;
  min?: number;
  max?: number;
  format?: (v: number) => string;
  dark?: boolean;
  size?: 'md' | 'lg';
  ruler?: RulerOpts;
}) {
  const fit = (v: number) => Math.min(max, Math.max(min, Math.round(Math.round(v / step) * step * 100) / 100));
  const set = (v: number) => onChange(fit(v));
  const fg = dark ? '#fff' : colors.ink;
  const btn = size === 'lg' ? 52 : 40; // big enough for a thumb on a phone
  const [typing, setTyping] = useState<string | null>(null);
  const textV = size === 'lg' ? (format(value).length > 7 ? 'h2' : 'h1') : 'bodyMed';
  const valueW = size === 'lg' ? 130 : 96;
  const commit = () => {
    if (typing == null) return;
    // a phone keypad may give a comma for the point, and a person may type the − we show
    const n = parseFloat(typing.replace(',', '.').replace('−', '-').replace(/[^\d.+-]/g, ''));
    setTyping(null);
    if (Number.isFinite(n)) set(n);
  };
  const row = (
    <View style={s.row}>
      {label ? (
        <T v="body" color={dark ? colors.textOnDark2 : colors.text2} style={{ flex: 1 }}>
          {label}
        </T>
      ) : null}
      <Press
        onPress={() => set(value - step)}
        onLongPress={big ? () => set(value - big) : undefined}
        disabled={value <= min}
        style={[s.btn, { width: btn, height: btn, borderColor: dark ? 'rgba(255,255,255,0.25)' : colors.line2, opacity: value <= min ? 0.35 : 1 }]}
      >
        <Ionicons name="remove" size={size === 'lg' ? 26 : 18} color={fg} />
      </Press>
      {/* a long value ("Bodyweight") a size down, so it clears the buttons on a phone */}
      {typing != null ? (
        <TextInput
          value={typing}
          onChangeText={setTyping}
          onBlur={commit}
          onSubmitEditing={commit}
          autoFocus
          selectTextOnFocus
          keyboardType={Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'numeric'}
          returnKeyType="done"
          style={[type[textV], s.input, { color: fg, width: valueW, borderColor: dark ? colors.flash : colors.accent }]}
        />
      ) : ruler ? (
        <Press onPress={() => setTyping(String(value))} style={{ width: valueW, height: btn, justifyContent: 'center' }} accessibilityHint="Type a number">
          <T v={textV} color={fg} style={{ textAlign: 'center' }} numberOfLines={1}>
            {format(value)}
          </T>
        </Press>
      ) : (
        <T v={textV} color={fg} style={{ minWidth: valueW, textAlign: 'center' }} numberOfLines={1}>
          {format(value)}
        </T>
      )}
      <Press
        onPress={() => set(value + step)}
        onLongPress={big ? () => set(value + big) : undefined}
        disabled={value >= max}
        style={[s.btn, { width: btn, height: btn, borderColor: dark ? 'rgba(255,255,255,0.25)' : colors.line2, opacity: value >= max ? 0.35 : 1 }]}
      >
        <Ionicons name="add" size={size === 'lg' ? 26 : 18} color={fg} />
      </Press>
    </View>
  );
  if (!ruler) return row;
  return (
    <View style={{ alignSelf: 'stretch' }}>
      {label ? row : <View style={{ alignItems: 'center' }}>{row}</View>}
      <Ruler value={value} onChange={onChange} step={step} min={min} max={max} major={ruler.major} mark={ruler.mark} px={ruler.px ?? 12} dark={dark} />
    </View>
  );
}

const R = 150; // ticks drawn either side of the middle; redrawn when it moves half that
const H = 52;

function Ruler({
  value,
  onChange,
  step,
  min,
  max,
  major,
  mark = String,
  px: PX,
  dark,
}: {
  value: number;
  onChange: (v: number) => void;
  step: number;
  min: number;
  max: number;
  major: number;
  mark?: (v: number) => string;
  px: number;
  dark?: boolean;
}) {
  const [w, setW] = useState(0);
  const pos = useSharedValue(value / step); // in ticks, fractional while moving
  const start = useSharedValue(0);
  const moving = useSharedValue(0); // a finger or a fling is moving it
  const lo = Math.ceil(min / step - 1e-9);
  const hi = Math.floor(max / step + 1e-9);
  const [mid, setMid] = useState(Math.round(value / step)); // the tick the drawn strip is around
  const midV = useSharedValue(mid);
  const buzz = useRef(0);

  const send = (i: number) => {
    onChange(Math.round(i * step * 100) / 100);
    const now = Date.now();
    if (Platform.OS !== 'web' && now - buzz.current > 35) {
      buzz.current = now;
      Haptics.selectionAsync().catch(() => {});
    }
  };
  // a new tick under the line while moving: that's the value
  useAnimatedReaction(
    () => Math.min(hi, Math.max(lo, Math.round(pos.get()))),
    (i, prev) => {
      if (prev != null && i !== prev && moving.get()) runOnJS(send)(i);
      if (Math.abs(i - midV.get()) > R / 2) {
        midV.set(i);
        runOnJS(setMid)(i);
      }
    },
  );
  // moved some other way (the buttons, typed, a new set): glide there
  useEffect(() => {
    if (moving.get()) return;
    const i = Math.round(value / step);
    if (Math.round(pos.get()) !== i) pos.set(withTiming(i, { duration: 180 }));
  }, [value, step, pos, moving]);

  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .onBegin(() => {
      cancelAnimation(pos);
      moving.set(1);
      start.set(pos.get());
    })
    .onUpdate((e) => {
      pos.set(Math.min(hi, Math.max(lo, start.get() - e.translationX / PX)));
    })
    .onFinalize((e, ok) => {
      const settle = () => {
        'worklet';
        pos.set(
          withTiming(Math.round(pos.get()), { duration: 120 }, (done) => {
            if (done) moving.set(0);
          }),
        );
      };
      if (!ok) return settle();
      pos.set(
        withDecay({ velocity: -e.velocityX / PX, clamp: [lo, hi], deceleration: 0.996 }, (done) => {
          if (done) settle();
        }),
      );
    });

  const strip = useAnimatedStyle(() => ({ transform: [{ translateX: w / 2 - pos.get() * PX }] }));

  // the drawn ticks: R either side of `mid`, within min..max
  const a = Math.max(lo, mid - R);
  const b = Math.min(hi, mid + R);
  const per = Math.max(1, Math.round(major / step));
  const half = per % 2 === 0 ? per / 2 : 0;
  const { d, labels } = useMemo(() => {
    let path = '';
    const ls: { x: number; t: string }[] = [];
    for (let i = a; i <= b; i++) {
      const x = (i - a) * PX + 0.5;
      const len = i % per === 0 ? 22 : half && i % half === 0 ? 14 : 8;
      path += `M${x} 0V${len}`;
      if (i % per === 0) ls.push({ x, t: mark(Math.round(i * step * 100) / 100) });
    }
    return { d: path, labels: ls };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `mark` is a new function each render; what it says only changes with these
  }, [a, b, per, half, step, PX]);

  const ink = dark ? 'rgba(255,255,255,0.45)' : colors.text3;
  const pointer = dark ? colors.flash : colors.accent;
  const pad = 24; // room for the end labels
  return (
    <GestureDetector gesture={pan}>
      <View style={s.ruler} onLayout={(e) => setW(e.nativeEvent.layout.width)} accessibilityLabel="Swipe to change">
        {w ? (
          <Animated.View style={[{ position: 'absolute', top: 0, left: 0, height: H }, strip]}>
            <Svg width={(b - a) * PX + 1 + pad * 2} height={H} style={{ position: 'absolute', left: a * PX - pad }}>
              <Path d={d} stroke={ink} strokeWidth={1.5} transform={`translate(${pad} 0)`} />
              {labels.map((l) => (
                <SvgText key={l.x} x={l.x + pad} y={40} fontSize={12} fontFamily={fonts.medium} fill={ink} textAnchor="middle">
                  {l.t}
                </SvgText>
              ))}
            </Svg>
          </Animated.View>
        ) : null}
        <View pointerEvents="none" style={[s.pointer, { left: w / 2 - 1.5, backgroundColor: pointer }]} />
      </View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.xs },
  btn: { borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: { textAlign: 'center', borderBottomWidth: 2, paddingVertical: 0 },
  ruler: { height: H, overflow: 'hidden', alignSelf: 'stretch' },
  pointer: { position: 'absolute', top: 0, width: 3, height: 28, borderRadius: 1.5 },
});
