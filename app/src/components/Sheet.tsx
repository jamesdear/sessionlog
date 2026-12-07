import { Ionicons } from '@expo/vector-icons';
import React, { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { BackHandler, Dimensions, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';

type PanGesture = ReturnType<typeof Gesture.Pan>;
import Animated, { Easing, runOnJS, SharedValue, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { colors, radius, space, type } from '../theme';

// ── Bottom sheet ───────────────────────────────────────────────────────────
export type SheetOpts = {
  /** Expandable sheet: opens at `peek` px tall, drag the SheetDragArea up to expand to near full height. */
  peek?: number;
  backdrop?: number; // max backdrop opacity
};
type SheetState = {
  node: ReactNode | null;
  opts: SheetOpts;
  id: number;
  open: (n: ReactNode, o?: SheetOpts) => void;
  close: () => void;
};
const useSheet = create<SheetState>((set) => ({
  node: null,
  opts: {},
  id: 0,
  open: (node, opts = {}) => set((s) => ({ node, opts, id: s.id + 1 })),
  close: () => set({ node: null }),
}));
export const openSheet = (n: ReactNode, o?: SheetOpts) => useSheet.getState().open(n, o);
export const closeSheet = () => useSheet.getState().close();
/** A sheet is up (pull-to-reload leaves the page alone then: it would lose what's typed in it). */
export const sheetOpen = () => !!useSheet.getState().node;

type Ctx = { pan: PanGesture; expanded: SharedValue<number>; expand: () => void };
const SheetCtx = createContext<Ctx | null>(null);
export const useSheetCtx = () => useContext(SheetCtx);

/** Wrap a sheet's header in this to make it the drag handle of an expandable sheet. */
export function SheetDragArea({ children }: { children: ReactNode }) {
  const ctx = useSheetCtx();
  if (!ctx) return <>{children}</>;
  return <GestureDetector gesture={ctx.pan}>{children}</GestureDetector>;
}

const SCREEN_H = Dimensions.get('window').height;
const SPRING = { damping: 28, stiffness: 340, mass: 0.85 };

export function SheetHost() {
  const { node, id, opts } = useSheet();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<{ node: ReactNode; id: number; opts: SheetOpts } | null>(null);
  const expandable = !!shown?.opts.peek;
  const fullH = SCREEN_H - insets.top - 8;

  const y = useSharedValue(SCREEN_H); // translateY of the panel
  const h = useSharedValue(SCREEN_H); // measured height (fixed sheets)
  const collapsedY = useSharedValue(0); // expandable: resting translateY when collapsed
  const startY = useSharedValue(0);
  const expanded = useSharedValue(0); // 0 collapsed → 1 expanded
  const maxBackdrop = useSharedValue(0.5);

  const unmount = useCallback(() => setShown(null), []);
  // a collapsed (peeking) expandable sheet leaves the screen behind it usable — e.g. tap the
  // next pin on the map; the backdrop only captures touches for fixed sheets / when expanded
  const [blocking, setBlocking] = useState(true);

  // a new sheet: shown as this render draws (React's "adjust state when a prop changes"), so
  // the effect below only animates; whether it replaces a peeking sheet is noted on the way
  const [opened, setOpened] = useState<{ id: number; swapping: boolean } | null>(null);
  if (node && opened?.id !== id) {
    setOpened({ id, swapping: !!shown?.opts.peek }); // peek sheet → peek sheet: swap content in place
    setShown({ node, id, opts });
    setBlocking(!opts.peek);
  }

  useEffect(() => {
    if (node) {
      maxBackdrop.set(opts.backdrop ?? (opts.peek ? 0.25 : 0.5));
      if (opts.peek) {
        // compute in JS: a shared value written from JS isn't readable back until the UI thread applies it
        const target = fullH - opts.peek - insets.bottom;
        const swapping = opened?.swapping ?? false;
        collapsedY.set(target);
        if (!swapping) y.set(SCREEN_H);
        y.set(withSpring(target, SPRING));
      } else {
        collapsedY.set(0); // fixed sheet: drop any snap point left by a previous expandable one
        y.set(SCREEN_H);
        y.set(withSpring(0, SPRING));
      }
      expanded.set(0);
    } else if (shown) {
      y.set(
        withTiming(SCREEN_H, { duration: 200, easing: Easing.in(Easing.quad) }, (done) => {
          if (done) runOnJS(unmount)();
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node, id]);

  useEffect(() => {
    if (!node) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (expandable && expanded.value > 0.5) {
        y.set(withSpring(collapsedY.value, SPRING));
        expanded.set(withTiming(0));
        setBlocking(false);
      } else closeSheet();
      return true;
    });
    return () => sub.remove();
  }, [node, expandable, expanded, y, collapsedY]);

  const expand = useCallback(() => {
    y.set(withSpring(0, SPRING));
    expanded.set(withTiming(1, { duration: 220 }));
    setBlocking(true);
  }, [y, expanded]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-8, 8])
        .failOffsetX([-24, 24])
        .onBegin(() => {
          startY.set(y.value);
        })
        .onUpdate((e) => {
          const min = 0;
          y.set(Math.max(min, startY.value + e.translationY));
          if (collapsedY.value > 0) expanded.set(1 - Math.min(1, y.value / collapsedY.value));
        })
        .onEnd((e) => {
          const cy = collapsedY.value;
          if (cy > 0) {
            // expandable: snap to expanded / collapsed / dismissed
            const projected = y.value + e.velocityY * 0.15;
            if (projected > cy + 90) {
              runOnJS(closeSheet)();
            } else if (projected < cy / 2) {
              y.set(withSpring(0, SPRING));
              expanded.set(withTiming(1, { duration: 180 }));
              runOnJS(setBlocking)(true);
            } else {
              y.set(withSpring(cy, SPRING));
              expanded.set(withTiming(0, { duration: 180 }));
              runOnJS(setBlocking)(false);
            }
          } else if (e.translationY > h.value * 0.3 || e.velocityY > 900) {
            runOnJS(closeSheet)();
          } else {
            y.set(withSpring(0, SPRING));
          }
        }),
    [y, h, startY, collapsedY, expanded],
  );

  const ctx = useMemo<Ctx>(() => ({ pan, expanded, expand }), [pan, expanded, expand]);

  const panelStyle = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  const backdropStyle = useAnimatedStyle(() => {
    if (collapsedY.value > 0) return { opacity: expanded.value * 0.55 }; // peek: no dimming
    const open = 1 - Math.min(1, Math.max(0, y.value / Math.max(1, h.value)));
    return { opacity: open * maxBackdrop.value };
  });

  if (!shown) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <Animated.View pointerEvents={blocking ? 'auto' : 'none'} style={[StyleSheet.absoluteFill, { backgroundColor: colors.navy }, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSheet} />
      </Animated.View>
      {expandable ? (
        <Animated.View style={[s.panel, s.panelExp, { height: fullH, top: insets.top + 8 }, panelStyle]}>
          <SheetCtx.Provider value={ctx}>
            <View key={shown.id} style={{ flex: 1 }}>
              {shown.node}
            </View>
          </SheetCtx.Provider>
        </Animated.View>
      ) : (
        <GestureDetector gesture={pan}>
          <Animated.View onLayout={(e) => h.set(e.nativeEvent.layout.height)} style={[s.panel, s.panelFit, { paddingBottom: insets.bottom + space.lg }, panelStyle]}>
            <View style={s.handle} />
            <View key={shown.id}>{shown.node}</View>
          </Animated.View>
        </GestureDetector>
      )}
    </View>
  );
}

// ── Toast ──────────────────────────────────────────────────────────────────
/** A button on a toast (e.g. Undo); the toast then stays up longer and takes taps. */
export type ToastAction = { label: string; onPress: () => void };
type ToastState = {
  msg: string | null;
  tone: 'send' | 'flash' | 'info' | 'error';
  id: number;
  action: ToastAction | null;
  show: (m: string, tone?: ToastState['tone'], action?: ToastAction) => void;
  drop: (id: number) => void;
  /** Gone from the screen (faded out): nothing left behind to cover what's under it. */
  clear: (id: number) => void;
};
const useToast = create<ToastState>((set) => ({
  msg: null,
  tone: 'info',
  id: 0,
  action: null,
  show: (msg, tone = 'info', action) => set((s) => ({ msg, tone, id: s.id + 1, action: action ?? null })),
  drop: (id) => set((s) => (s.id === id ? { action: null } : s)),
  clear: (id) => set((s) => (s.id === id ? { msg: null, action: null } : s)),
}));
export const toast = (m: string, tone?: ToastState['tone'], action?: ToastAction) => useToast.getState().show(m, tone, action);

export function ToastHost() {
  const { msg, tone, id, action, drop, clear } = useToast();
  const insets = useSafeAreaInsets();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!msg) return;
    t.set(withSpring(1, { damping: 18, stiffness: 260 }));
    const timer = setTimeout(
      () => {
        drop(id);
        t.set(
          withTiming(0, { duration: 180 }, (done) => {
            if (done) runOnJS(clear)(id);
          }),
        );
      },
      useToast.getState().action ? 5000 : 1900,
    );
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const style = useAnimatedStyle(() => ({
    opacity: t.value,
    transform: [{ translateY: (1 - t.value) * -30 }, { scale: 0.92 + t.value * 0.08 }],
  }));
  if (!msg) return null;
  const bg = { send: colors.send, flash: colors.flash, info: colors.navy, error: colors.danger }[tone];
  const fg = tone === 'flash' ? colors.navy : '#fff';
  const icon = { send: 'checkmark-circle', flash: 'flash', info: 'information-circle', error: 'alert-circle' }[tone] as any;
  return (
    <Animated.View pointerEvents={action ? 'auto' : 'none'} style={[s.toast, { top: insets.top + 8, backgroundColor: bg }, action && { paddingRight: 6 }, style]}>
      <Ionicons name={icon} size={18} color={fg} />
      <Text style={[type.bodyMed, { color: fg, marginLeft: 8 }]}>{msg}</Text>
      {action ? (
        <Pressable
          onPress={() => {
            drop(id);
            t.set(
              withTiming(0, { duration: 140 }, (done) => {
                if (done) runOnJS(clear)(id);
              }),
            );
            action.onPress();
          }}
          hitSlop={8}
          style={s.toastAction}
        >
          <Text style={[type.bodyMed, { color: fg, textDecorationLine: 'underline' }]}>{action.label}</Text>
        </Pressable>
      ) : null}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  panel: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg + 4,
    borderTopRightRadius: radius.lg + 4,
    overflow: 'hidden',
    elevation: 16,
  },
  panelFit: { bottom: 0, paddingHorizontal: space.lg, maxHeight: SCREEN_H * 0.9 },
  panelExp: {},
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.line2, marginTop: 8, marginBottom: space.md },
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    height: 44,
    borderRadius: 22,
    elevation: 20,
  },
  toastAction: { marginLeft: 12, height: 36, paddingHorizontal: 12, borderRadius: 18, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
});
