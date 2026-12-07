import React, { forwardRef, memo, useCallback, useImperativeHandle, useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, interpolate, runOnJS, SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { SvgXml } from 'react-native-svg';
import type { RouteLite, VenueMap } from '../../api/types';
import { ColorFill, isLight, onStripes, routeColors } from '../../components/ui';
import { useMapSvg, type Progress } from '../../data/hooks';
import { colors, fonts, radius } from '../../theme';
import { areaBox, layoutFor, type Placement } from '../layouts';
import { twoDown, twoMove } from '../lib/twoFingers';

const PIN = 30;
const PAD = 16;
const MAX_ZOOM = 10;
/** From this zoom pins can be tapped (below it, a tap zooms in). */
const ZOOMED = 2.2;
/** The zoom a single tap goes to. */
const TAP_ZOOM = 4;
/** Settling moves glide to rest, with no overshoot (a spring's bounce read as the plan jumping). */
/** How far two fingers turn before the plan turns with them (a pinch is never quite straight). */
const TURN_AFTER = (12 * Math.PI) / 180;
/** Let go this near north up and it snaps there. */
const SNAP_NORTH = (10 * Math.PI) / 180;
const GLIDE = { duration: 260, easing: Easing.out(Easing.cubic) };

export type FloorPlanHandle = { focus: (r: RouteLite) => void; reset: () => void };

type Props = {
  venueId: string | null;
  maps: VenueMap[];
  routes: RouteLite[];
  progress: Map<string, Progress>;
  selected: string | null;
  onPin: (r: RouteLite) => void;
};

/** A point on an area map, on the whole-centre canvas. */
function toCanvas(m: VenueMap, p: Placement, x: number, y: number) {
  let lx = (x - m.width / 2) * p.scale;
  const ly = (y - m.height / 2) * p.scale;
  if (p.mirror) lx = -lx;
  const a = (p.rotate * Math.PI) / 180;
  return { x: p.x + lx * Math.cos(a) - ly * Math.sin(a), y: p.y + lx * Math.sin(a) + ly * Math.cos(a) };
}

/**
 * The whole centre as one floorplan: every area map placed where it really is (layouts.ts),
 * every route on it. Zoomed out, routes are dots and a tap zooms in where you tap; zoomed in,
 * they're grade pins you tap to open (hit-tested on the UI thread, so nothing re-renders
 * while you zoom). Pinch, pan and double-tap work as on an area map, and two fingers turn it
 * (pins and names stay upright); double-tap goes back to the whole centre, north up.
 */
export const FloorPlan = memo(
  forwardRef<FloorPlanHandle, Props>(function FloorPlan({ venueId, maps, routes, progress, selected, onPin }, ref) {
    const [box, setBox] = useState({ w: 0, h: 0 });
    const layout = useMemo(() => layoutFor(venueId, maps), [venueId, maps]);
    const bounds = useMemo(() => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; // prettier-ignore
      for (const m of maps) {
        const b = areaBox(m, layout[m.uuid]);
        x0 = Math.min(x0, b.x0);
        y0 = Math.min(y0, b.y0);
        x1 = Math.max(x1, b.x1);
        y1 = Math.max(y1, b.y1);
      }
      return { x0, y0, w: x1 - x0, h: y1 - y0 };
    }, [maps, layout]);
    const fit = box.w && bounds.w > 0 ? Math.min((box.w - 2 * PAD) / bounds.w, (box.h - 2 * PAD) / bounds.h) : 0;
    const w = bounds.w * fit;
    const h = bounds.h * fit;

    // every route's place on the content, in px
    const placed = useMemo(() => {
      const byId = new Map(maps.map((m) => [m.uuid, m]));
      const out: { r: RouteLite; x: number; y: number }[] = [];
      for (const r of routes) {
        const m = r.mapId ? byId.get(r.mapId) : undefined;
        if (!m || r.mx < 0) continue;
        const c = toCanvas(m, layout[m.uuid], r.mx, r.my);
        out.push({ r, x: (c.x - bounds.x0) * fit, y: (c.y - bounds.y0) * fit });
      }
      return out;
    }, [routes, maps, layout, bounds, fit]);
    // the same positions as plain numbers, for hit-testing taps on the UI thread
    const xs = useMemo(() => placed.map((q) => q.x), [placed]);
    const ys = useMemo(() => placed.map((q) => q.y), [placed]);
    const tapPin = useCallback((i: number) => placed[i] && onPin(placed[i].r), [placed, onPin]);

    const scale = useSharedValue(1);
    const tx = useSharedValue(0);
    const ty = useSharedValue(0);
    /** The plan's turn, in radians. */
    const rot = useSharedValue(0);
    // two fingers: the zoom and turn they began at, the point of the plan under them (from the
    // centre), and how far apart and at what angle they were
    const twoStart = useSharedValue({ s: 1, r: 0, px: 0, py: 0, d: 1, a: 0 });
    const twoOn = useSharedValue(false);
    const turning = useSharedValue(false);
    /** Two fingers just lifted: the taps they make lifting aren't taps (cleared by the next touch). */
    const afterTwo = useSharedValue(false);
    const panStart = useSharedValue({ x: 0, y: 0 });

    // the content is drawn translated, turned and scaled about its centre:
    //   screen = T + R(rot) · (scale · P), both from the middle of the box
    /** The point of the plan (from its centre) under a screen point (from the box's middle). */
    const toPlan = (x: number, y: number) => {
      'worklet';
      const dx = x - tx.value;
      const dy = y - ty.value;
      const c = Math.cos(-rot.value);
      const sn = Math.sin(-rot.value);
      return { x: (dx * c - dy * sn) / scale.value, y: (dx * sn + dy * c) / scale.value };
    };
    /** The translation that puts plan point (px, py) at screen point (fx, fy), at zoom s and turn a. */
    const placeAt = (px: number, py: number, fx: number, fy: number, s: number, a: number) => {
      'worklet';
      const c = Math.cos(a);
      const sn = Math.sin(a);
      return { x: fx - s * (px * c - py * sn), y: fy - s * (px * sn + py * c) };
    };

    // loose bounds: any point of the plan can be brought to the middle of the screen, so
    // letting go only moves the plan if it was dragged right off
    const clamp = () => {
      'worklet';
      // turned, either side of the plan can lie along either axis
      const mx = (Math.max(w, h) * scale.value) / 2;
      const my = mx;
      const x = Math.min(mx, Math.max(-mx, tx.value));
      const y = Math.min(my, Math.max(-my, ty.value));
      if (x !== tx.value) tx.value = withTiming(x, GLIDE);
      if (y !== ty.value) ty.value = withTiming(y, GLIDE);
    };
    /** Zoom to `s`, with the screen point (x, y) moving to the middle. */
    const zoomTo = (s: number, x: number, y: number) => {
      'worklet';
      const c = toPlan(x - box.w / 2, y - box.h / 2);
      const t = placeAt(c.x, c.y, 0, 0, s, rot.value);
      scale.value = withTiming(s, GLIDE);
      tx.value = withTiming(t.x, GLIDE);
      ty.value = withTiming(t.y, GLIDE);
    };
    const home = () => {
      'worklet';
      scale.value = withTiming(1, GLIDE);
      tx.value = withTiming(0, GLIDE);
      ty.value = withTiming(0, GLIDE);
      rot.value = withTiming(0, GLIDE);
    };

    /** Two fingers down (or a new pair): what's under them, and how far apart and turned. */
    const anchor = (p0: { x: number; y: number }, p1: { x: number; y: number }) => {
      'worklet';
      twoStart.value = twoDown({ s: scale.value, r: rot.value, tx: tx.value, ty: ty.value }, p0, p1, box);
      if (!twoOn.value) turning.value = false;
      twoOn.value = true;
    };
    /** Fingers off: north up if it's nearly there; back to full size if zoomed out past it (where it is, as it's turned). */
    const settle = () => {
      'worklet';
      afterTwo.value = true;
      const turn = 2 * Math.PI;
      const a = ((rot.value % turn) + turn) % turn; // 0 … 2π
      const near = a < Math.PI ? a : a - turn; // −π … π
      if (Math.abs(near) < SNAP_NORTH) rot.value = withTiming(rot.value - near, GLIDE);
      const s0 = scale.value;
      if (s0 < 1) {
        // grow back about the middle of the screen
        tx.value = withTiming(tx.value / s0, GLIDE);
        ty.value = withTiming(ty.value / s0, GLIDE);
        scale.value = withTiming(1, GLIDE);
      } else clamp();
    };

    // two fingers: the point of the plan under them stays under them as they move apart, turn
    // and slide (one gesture for all three, so the turn is always about the fingers). The turn
    // waits until the fingers have turned a little, so a pinch doesn't tilt the plan.
    const two = Gesture.Manual()
      .onTouchesDown((e, m) => {
        const ts = e.allTouches;
        if (ts.length < 2) {
          if (!twoOn.value) afterTwo.value = false;
          return;
        }
        anchor(ts[0], ts[1]);
        m.activate();
      })
      .onTouchesMove((e) => {
        const ts = e.allTouches;
        if (ts.length < 2 || !twoOn.value) return;
        const v = twoMove(twoStart.value, turning.value, ts[0], ts[1], box, { minZoom: 0.8, maxZoom: MAX_ZOOM, turnAfter: TURN_AFTER });
        if (v.turning !== turning.value) {
          turning.value = true;
          twoStart.value = v.start;
        }
        scale.value = v.s;
        rot.value = v.r;
        tx.value = v.tx;
        ty.value = v.ty;
      })
      .onTouchesUp((e, m) => {
        const gone = new Set(e.changedTouches.map((t) => t.id));
        const left = e.allTouches.filter((t) => !gone.has(t.id));
        if (left.length >= 2) {
          anchor(left[0], left[1]); // a third finger lifted: carry on with the two still down
          return;
        }
        if (twoOn.value) settle();
        twoOn.value = false;
        if (left.length === 0) m.end();
      })
      .onTouchesCancelled((_e, m) => {
        if (twoOn.value) settle();
        twoOn.value = false;
        m.end();
      });

    // minDistance: a tap's natural finger wobble must not start a pan
    // one finger only: two fingers are the pinch's (which also moves the plan)
    const pan = Gesture.Pan()
      .maxPointers(1)
      .minDistance(10)
      .onStart((e) => {
        panStart.value = { x: tx.value - e.translationX, y: ty.value - e.translationY };
      })
      .onUpdate((e) => {
        tx.value = panStart.value.x + e.translationX;
        ty.value = panStart.value.y + e.translationY;
      })
      .onEnd(() => clamp());

    const doubleTap = Gesture.Tap()
      .numberOfTaps(2)
      .maxDelay(240)
      .onEnd((e) => {
        if (twoOn.value || afterTwo.value) return;
        if (scale.value > 1.5 || rot.value !== 0) home();
        else zoomTo(TAP_ZOOM, e.x, e.y);
      });
    // zoomed out, a tap zooms in where you tap; zoomed in, it opens the pin under the finger
    const tap = Gesture.Tap()
      .maxDuration(250)
      .onEnd((e) => {
        if (twoOn.value || afterTwo.value) return;
        if (scale.value < ZOOMED) {
          zoomTo(TAP_ZOOM, e.x, e.y);
          return;
        }
        const c = toPlan(e.x - box.w / 2, e.y - box.h / 2);
        const cx = c.x + w / 2;
        const cy = c.y + h / 2;
        const reach = (pinPx(scale.value) / 2 + 10) / scale.value;
        let best = -1;
        let bestD = reach * reach;
        for (let i = 0; i < xs.length; i++) {
          const d = (xs[i] - cx) ** 2 + (ys[i] - cy) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
        if (best >= 0) runOnJS(tapPin)(best);
      });

    const gesture = Gesture.Simultaneous(two, pan, Gesture.Exclusive(doubleTap, tap));

    useImperativeHandle(
      ref,
      () => ({
        focus: (r) => {
          const p = placed.find((q) => q.r.id === r.id);
          if (!p) return;
          const s = TAP_ZOOM + 1;
          const t = placeAt(p.x - w / 2, p.y - h / 2, 0, 0, s, rot.value);
          scale.value = withTiming(s, { duration: 320 });
          tx.value = withTiming(t.x, { duration: 320 });
          ty.value = withTiming(t.y, { duration: 320 });
        },
        reset: () => {
          scale.value = withTiming(1, { duration: 220 });
          tx.value = withTiming(0, { duration: 220 });
          ty.value = withTiming(0, { duration: 220 });
          rot.value = withTiming(0, { duration: 220 });
        },
      }),
      [placed, w, h, scale, tx, ty, rot],
    );

    const contentStyle = useAnimatedStyle(() => ({
      transform: [{ translateX: tx.value }, { translateY: ty.value }, { rotate: `${rot.value}rad` }, { scale: scale.value }],
    }));
    const labelStyle = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, (ZOOMED - scale.value) / (ZOOMED - 1.2))) }));

    return (
      <View style={StyleSheet.absoluteFill} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        <GestureDetector gesture={gesture}>
          <View style={s.center} collapsable={false}>
            {fit > 0 ? (
              <Animated.View style={[{ width: w, height: h }, contentStyle]}>
                {maps.map((m) => (
                  <Area key={m.uuid} map={m} p={layout[m.uuid]} fit={fit} x0={bounds.x0} y0={bounds.y0} />
                ))}
                {placed.map(({ r, x, y }) => (
                  <Pin key={r.id} r={r} x={x} y={y} p={progress.get(r.id)} selected={selected === r.id} zoom={scale} rot={rot} />
                ))}
                <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, labelStyle]}>
                  {maps.map((m) => {
                    const p = layout[m.uuid];
                    return (
                      <Upright key={m.uuid} rot={rot} style={[s.label, { left: (p.x - bounds.x0) * fit, top: (p.y - bounds.y0) * fit }]}>
                        <Text style={s.labelText} numberOfLines={1}>
                          {m.name}
                        </Text>
                      </Upright>
                    );
                  })}
                </Animated.View>
              </Animated.View>
            ) : null}
          </View>
        </GestureDetector>
      </View>
    );
  }),
);

/** One area's map, rotated and scaled into place. */
const Area = memo(function Area({ map, p, fit, x0, y0 }: { map: VenueMap; p: Placement; fit: number; x0: number; y0: number }) {
  const svg = useMapSvg(map.uuid).data;
  const k = fit * p.scale;
  const w = map.width * k;
  const h = map.height * k;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (p.x - x0) * fit - w / 2,
        top: (p.y - y0) * fit - h / 2,
        width: w,
        height: h,
        transform: [{ rotate: `${p.rotate}deg` }, { scaleX: p.mirror ? -1 : 1 }],
      }}
    >
      {svg ? <SvgXml xml={svg} width={w} height={h} /> : null}
    </View>
  );
});

/** A view kept upright on the turned plan. */
function Upright({ rot, style, children }: { rot: SharedValue<number>; style: any; children: React.ReactNode }) {
  const upright = useAnimatedStyle(() => ({ transform: [{ rotate: `${-rot.value}rad` }] }));
  return <Animated.View style={[style, upright]}>{children}</Animated.View>;
}

/** A pin's size on screen at a zoom: 6px for the whole centre, a full pin from 4×. */
function pinPx(z: number) {
  'worklet';
  return Math.min(PIN, 6 + 8 * (z - 1));
}

/**
 * A route: a small dot zoomed out, growing into a grade pin as you zoom in. Its on-screen
 * size is 6px at the whole-centre view and a full pin from 4× zoom.
 */
const Pin = memo(function Pin({
  r,
  x,
  y,
  p,
  selected,
  zoom,
  rot,
}: {
  r: RouteLite;
  x: number;
  y: number;
  p?: Progress;
  selected: boolean;
  zoom: SharedValue<number>;
  rot: SharedValue<number>;
}) {
  // counter-turned, so the grade stays upright however the plan is turned
  const style = useAnimatedStyle(() => ({
    transform: [{ rotate: `${-rot.value}rad` }, { scale: (pinPx(zoom.value) / (PIN * zoom.value)) * (selected ? 1.35 : 1) }],
  }));
  const textStyle = useAnimatedStyle(() => ({ opacity: interpolate(zoom.value, [2.6, 3.6], [0, 1], 'clamp') }));
  const light = isLight(r.color);
  const ring = p?.flash ? colors.flash : p?.sent ? colors.sendBright : selected ? '#fff' : light ? colors.text3 : 'rgba(255,255,255,0.9)';
  const label = /^F\d/.test(r.grade) ? r.grade.slice(1) : r.grade;
  return (
    <Animated.View pointerEvents="none" style={[s.pinWrap, { left: x - PIN / 2, top: y - PIN / 2 }, style]}>
      <View style={[s.pin, { backgroundColor: routeColors(r.color)[0], borderColor: ring, borderWidth: p?.sent || selected ? 2.5 : 1.5 }]}>
        {routeColors(r.color).length > 1 ? <ColorFill color={r.color} /> : null}
        <Animated.Text style={[s.pinText, { color: light ? colors.navy : '#fff' }, routeColors(r.color).length > 1 && onStripes, textStyle]} numberOfLines={1} adjustsFontSizeToFit>
          {label}
        </Animated.Text>
      </View>
    </Animated.View>
  );
});

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  pinWrap: { position: 'absolute', width: PIN, height: PIN },
  pin: { width: PIN, height: PIN, borderRadius: PIN / 2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 1, overflow: 'hidden' },
  pinText: { fontFamily: fonts.condBold, fontSize: 14, lineHeight: 16 },
  // a zero-size anchor at the area's centre; the name centres itself on it
  label: { position: 'absolute', width: 0, height: 0, alignItems: 'center', justifyContent: 'center', overflow: 'visible' },
  labelText: {
    position: 'absolute',
    fontFamily: fonts.semibold,
    fontSize: 11,
    color: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: 'rgba(1,0,36,0.8)',
    maxWidth: 200,
  },
});
