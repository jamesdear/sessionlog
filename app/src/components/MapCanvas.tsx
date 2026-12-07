import React, { forwardRef, memo, useImperativeHandle, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';
import type { RouteLite, VenueMap } from '../api/types';
import type { Progress } from '../data/hooks';
import { colors, fonts } from '../theme';
import { ColorFill, isLight, onStripes, routeColors } from './ui';

const PIN = 24;
const MAX_ZOOM = 5;
const SPRING = { damping: 22, stiffness: 220 };

export type MapCanvasHandle = { focus: (r: RouteLite) => void; reset: () => void };

type Props = {
  map: VenueMap;
  svg: string | undefined;
  routes: RouteLite[];
  progress: Map<string, Progress>;
  selected: string | null;
  onPin: (r: RouteLite) => void;
};

/** Floor plan + grade pins. Pinch / pan / double-tap zoom all run on the UI thread. */
export const MapCanvas = memo(
  forwardRef<MapCanvasHandle, Props>(function MapCanvas({ map, svg, routes, progress, selected, onPin }, ref) {
    const [box, setBox] = useState({ w: 0, h: 0 });
    const fit = box.w ? Math.min((box.w - 24) / map.width, (box.h - 24) / map.height) : 0;
    const w = map.width * fit;
    const h = map.height * fit;

    const scale = useSharedValue(1);
    const tx = useSharedValue(0);
    const ty = useSharedValue(0);
    const save = useSharedValue({ s: 1, x: 0, y: 0 });

    const clamp = () => {
      'worklet';
      const mx = Math.max(0, (w * scale.value - box.w) / 2 + 60);
      const my = Math.max(0, (h * scale.value - box.h) / 2 + 60);
      tx.value = withSpring(Math.min(mx, Math.max(-mx, tx.value)), SPRING);
      ty.value = withSpring(Math.min(my, Math.max(-my, ty.value)), SPRING);
    };

    const pinch = Gesture.Pinch()
      .onStart(() => {
        save.value = { s: scale.value, x: tx.value, y: ty.value };
      })
      .onUpdate((e) => {
        const s = Math.min(MAX_ZOOM, Math.max(0.8, save.value.s * e.scale));
        const fx = e.focalX - box.w / 2;
        const fy = e.focalY - box.h / 2;
        tx.value = fx - (s * (fx - save.value.x)) / save.value.s;
        ty.value = fy - (s * (fy - save.value.y)) / save.value.s;
        scale.value = s;
      })
      .onEnd(() => {
        if (scale.value < 1) {
          scale.value = withSpring(1, SPRING);
          tx.value = withSpring(0, SPRING);
          ty.value = withSpring(0, SPRING);
        } else clamp();
      });

    // minDistance: a tap's natural finger wobble must not start a pan (that nudged the map
    // and cancelled the pin press). Subtract the activation offset so the map doesn't leap
    // by that distance when a real pan does start.
    const pan = Gesture.Pan()
      .averageTouches(true)
      .minDistance(10)
      .onStart((e) => {
        save.value = { s: scale.value, x: tx.value - e.translationX, y: ty.value - e.translationY };
      })
      .onUpdate((e) => {
        tx.value = save.value.x + e.translationX;
        ty.value = save.value.y + e.translationY;
      })
      .onEnd(() => clamp());

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDelay(240)
      .onEnd((e) => {
        if (scale.value > 1.5) {
          scale.value = withSpring(1, SPRING);
          tx.value = withSpring(0, SPRING);
          ty.value = withSpring(0, SPRING);
        } else {
          const s = 2.5;
          const fx = e.x - box.w / 2;
          const fy = e.y - box.h / 2;
          scale.value = withSpring(s, SPRING);
          tx.value = withSpring(-fx * (s - 1), SPRING);
          ty.value = withSpring(-fy * (s - 1), SPRING);
        }
      });

    const gesture = Gesture.Simultaneous(pinch, pan, doubleTap);

    useImperativeHandle(
      ref,
      () => ({
        focus: (r) => {
          if (!fit || r.mx < 0) return;
          const s = 2.4;
          const px = r.mx * fit - w / 2;
          const py = r.my * fit - h / 2;
          scale.value = withTiming(s, { duration: 320 });
          tx.value = withTiming(-px * s, { duration: 320 });
          ty.value = withTiming(-py * s, { duration: 320 });
        },
        reset: () => {
          scale.value = withTiming(1, { duration: 220 });
          tx.value = withTiming(0, { duration: 220 });
          ty.value = withTiming(0, { duration: 220 });
        },
      }),
      [fit, w, h, scale, tx, ty],
    );

    const contentStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: scale.value }],
    }));

    return (
      <View style={StyleSheet.absoluteFill} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        <GestureDetector gesture={gesture}>
          <View style={s.center} collapsable={false}>
            {fit > 0 ? (
              <Animated.View style={[{ width: w, height: h }, contentStyle]}>
                {svg ? <SvgXml xml={svg} width={w} height={h} style={StyleSheet.absoluteFill} /> : null}
                {routes.map((r) =>
                  r.mx >= 0 ? (
                    <Pin key={r.id} r={r} x={r.mx * fit} y={r.my * fit} p={progress.get(r.id)} selected={selected === r.id} zoom={scale} onPress={onPin} />
                  ) : null,
                )}
              </Animated.View>
            ) : null}
          </View>
        </GestureDetector>
      </View>
    );
  }),
);

const Pin = memo(function Pin({
  r,
  x,
  y,
  p,
  selected,
  zoom,
  onPress,
}: {
  r: RouteLite;
  x: number;
  y: number;
  p?: Progress;
  selected: boolean;
  zoom: SharedValue<number>;
  onPress: (r: RouteLite) => void;
}) {
  // counter-scale so pins stay legible: grow a little as you zoom, but not with the map
  const style = useAnimatedStyle(() => ({ transform: [{ scale: Math.pow(zoom.value, -0.65) * (selected ? 1.35 : 1) }] }));
  const light = isLight(r.color);
  const ring = p?.flash ? colors.flash : p?.sent ? colors.sendBright : selected ? '#fff' : light ? colors.text3 : 'rgba(255,255,255,0.9)';
  // Font grades drop the 'F' on pins (as the reference app does): F6a+ → 6a+
  const label = /^F\d/.test(r.grade) ? r.grade.slice(1) : r.grade;
  return (
    <Animated.View style={[s.pinWrap, { left: x - PIN / 2, top: y - PIN / 2 }, style]}>
      <Pressable onPress={() => onPress(r)} hitSlop={6} style={[s.pin, { backgroundColor: routeColors(r.color)[0], borderColor: ring, borderWidth: p?.sent || selected ? 2.5 : 1.5 }]}>
        {routeColors(r.color).length > 1 ? <ColorFill color={r.color} /> : null}
        <Text style={[s.pinText, { color: light ? colors.navy : '#fff' }, routeColors(r.color).length > 1 && onStripes]} numberOfLines={1} adjustsFontSizeToFit>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
});

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pinWrap: { position: 'absolute', width: PIN, height: PIN },
  pin: { width: PIN, height: PIN, borderRadius: PIN / 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 1, overflow: 'hidden' },
  pinText: { fontFamily: fonts.condBold, fontSize: 10.5, lineHeight: 12 },
});
