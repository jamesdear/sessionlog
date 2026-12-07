import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  interpolateColor,
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { colors, type } from '../theme';

const KNOB = 52;
const PAD = 4;
const THRESHOLD = 0.82;

/** "Slide to tick" — the whole gesture runs on the UI thread; onTick fires once on release past the threshold. */
export function SlideToTick({ label = 'Slide to tick', disabled, onTick, tint = colors.send }: { label?: string; disabled?: boolean; onTick: () => void; tint?: string }) {
  const [width, setWidth] = useState(0);
  const max = Math.max(1, width - KNOB - PAD * 2);
  const x = useSharedValue(0);
  const armed = useSharedValue(0);

  const buzz = (strong: boolean) =>
    strong ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium) : Haptics.selectionAsync();

  // tick haptic when crossing the threshold, either direction
  useAnimatedReaction(
    () => (x.value / max >= THRESHOLD ? 1 : 0),
    (now, prev) => {
      if (prev != null && now !== prev) {
        armed.value = withTiming(now, { duration: 90 });
        runOnJS(buzz)(now === 1);
      }
    },
    [max],
  );

  const pan = Gesture.Pan()
    .enabled(!disabled)
    .activeOffsetX([-4, 4])
    .failOffsetY([-14, 14])
    .onUpdate((e) => {
      x.value = Math.min(max, Math.max(0, e.translationX));
    })
    .onEnd(() => {
      if (x.value / max >= THRESHOLD) {
        x.value = withSequence(withTiming(max, { duration: 80 }), withTiming(max, { duration: 260 }), withSpring(0, { damping: 20, stiffness: 220 }));
        runOnJS(onTick)();
      } else {
        x.value = withSpring(0, { damping: 18, stiffness: 300 });
      }
    });

  const knobStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { scale: 1 + armed.value * 0.06 }],
    backgroundColor: interpolateColor(armed.value, [0, 1], ['#FFFFFF', tint]),
  }));
  const fillStyle = useAnimatedStyle(() => ({
    width: x.value + KNOB + PAD,
    backgroundColor: interpolateColor(armed.value, [0, 1], ['rgba(69,210,126,0.18)', tint]),
  }));
  const labelStyle = useAnimatedStyle(() => ({ opacity: interpolate(x.value, [0, max * 0.5], [1, 0], 'clamp') }));
  const arrowStyle = useAnimatedStyle(() => ({ opacity: 1 - armed.value }));
  const tickStyle = useAnimatedStyle(() => ({ opacity: armed.value, position: 'absolute' }));

  return (
    <View style={[s.track, disabled && { opacity: 0.45 }]} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      <Animated.View style={[s.fill, fillStyle]} />
      <Animated.Text style={[type.h3, s.label, labelStyle]}>{label}</Animated.Text>
      <GestureDetector gesture={pan}>
        <Animated.View style={[s.knob, knobStyle]} hitSlop={12}>
          <Animated.View style={arrowStyle}>
            <Ionicons name="arrow-forward" size={24} color={colors.navy} />
          </Animated.View>
          <Animated.View style={tickStyle}>
            <Ionicons name="checkmark" size={26} color="#fff" />
          </Animated.View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const s = StyleSheet.create({
  track: {
    flex: 1,
    height: KNOB + PAD * 2,
    borderRadius: (KNOB + PAD * 2) / 2,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: (KNOB + PAD * 2) / 2 },
  label: { position: 'absolute', left: KNOB + PAD * 2 + 14, color: colors.navy },
  knob: {
    position: 'absolute',
    left: PAD,
    width: KNOB,
    height: KNOB,
    borderRadius: KNOB / 2,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: colors.navy,
    shadowOpacity: 0.15,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
});

