import React, { useRef } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { Chip, T } from '../../components/ui';
import { colors, space } from '../../theme';

/**
 * A labelled choice of one, as buttons. Phone first: a long list (exercises, grips) is one line
 * you swipe along rather than rows that push the rest down the screen; a short one wraps.
 */
export function ChipRow<K extends string>({
  label,
  options,
  value,
  onChange,
  swipe,
}: {
  label?: string;
  options: { id: K; label: string }[];
  value: K | null | undefined;
  onChange: (id: K) => void;
  swipe?: boolean;
}) {
  const scroller = useRef<ScrollViewInstance>(null);
  // the chosen one in view, even when it's far along a swiped line
  const chips = options.map((o) => (
    <View key={o.id} onLayout={o.id === value && swipe ? (e) => scroller.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - space.xl), animated: false }) : undefined}>
      <Chip label={o.label} active={o.id === value} onPress={() => onChange(o.id)} />
    </View>
  ));
  return (
    <View style={{ gap: space.xs }}>
      {label ? (
        <T v="caption" color={colors.text3}>
          {label.toUpperCase()}
        </T>
      ) : null}
      {swipe ? (
        <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.line} keyboardShouldPersistTaps="handled">
          {chips}
        </ScrollView>
      ) : (
        <View style={s.wrap}>{chips}</View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  // to the card's edges, so a swiped line doesn't stop short of them
  bleed: { marginHorizontal: -space.lg },
  line: { gap: space.sm, paddingHorizontal: space.lg },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
