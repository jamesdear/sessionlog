import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { ScrollView, type ScrollViewInstance, StyleSheet, TextInput, View } from 'react-native';
import { Press, T } from '../../components/ui';
import { colors, radius, space, type } from '../../theme';
import { edgeHold } from '../hangboard/boards';
import { Stepper } from '../hangboard/Stepper';
import { byDepth, canAddPositions, equipmentType, newPositionId, positionsOf, type Equipment, type Position } from './kit';
import { kitAt, useTraining, withPosition } from './store';

/**
 * The holds or edges of an item to pick from, with "+ Add" among them for one that isn't
 * listed (a pinch on the block, a new hanging hold). What's added is kept on the item, at its
 * place, for next time. An item chosen by depth (kit.ts byDepth) has a depth stepper instead
 * of a button per depth, beside any named ones.
 */
export function PositionChips({ item, selected, onPick }: { item: Equipment; selected: string | null | undefined; onPick: (p: Position, item: Equipment) => void }) {
  const depth = byDepth(item);
  const all = positionsOf(item);
  const sel = all.find((p) => p.id === selected) ?? null;
  // by depth: your own edge at that depth if there is one, else any edge that deep
  const atDepth = (mm: number) => (item.positions ?? []).find((p) => p.mm === mm) ?? edgeHold(mm);
  const chips = depth ? (item.positions ?? []).filter((p) => p.mm == null) : all;
  const onDepth = depth && (!sel || sel.mm != null);
  const scroller = useRef<ScrollViewInstance>(null);
  const scrollTo = (x: number) => scroller.current?.scrollTo({ x: Math.max(0, x - space.xl), animated: false });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [mm, setMm] = useState('');
  const word = equipmentType(item.typeId).positionWord ?? 'hold';
  const add = () => {
    if (!name.trim() && !mm.trim()) return;
    const n = parseFloat(mm);
    const depth = isFinite(n) && n > 0 ? n : null;
    const p: Position = { id: newPositionId(), name: name.trim() || `${depth} mm ${word}`, mm: depth };
    const next = withPosition(item, p);
    const st = useTraining.getState();
    st.setKit(item.placeKey, kitAt(st, item.placeKey).map((e) => (e.id === item.id ? next : e)));
    setAdding(false);
    setName('');
    setMm('');
    onPick(p, next);
  };
  return (
    <View style={{ gap: space.sm }}>
      {depth ? (
        <View style={{ opacity: onDepth ? 1 : 0.5 }}>
          <Stepper label="Edge depth" value={sel?.mm ?? 20} onChange={(mm) => onPick(atDepth(mm), item)} min={4} max={60} big={5} format={(v) => `${v} mm`} />
        </View>
      ) : null}
      {item.boardId && !depth ? (
        <T v="caption" color={colors.text3}>
          {`HOLD${sel ? ` · ${sel.name.toUpperCase()}` : ''}`}
        </T>
      ) : null}
      {/* a known board's many holds: one line you swipe, under its picture */}
      <Wrap swipe={!!item.boardId && !depth} scroller={scroller}>
        {chips.map((h) => {
          const on = selected === h.id;
          return (
            <Press key={h.id} onLayout={on ? (e) => scrollTo(e.nativeEvent.layout.x) : undefined} onPress={() => onPick(h, item)} style={[s.chip, on && { backgroundColor: colors.ink, borderColor: colors.ink }]}>
              <T v="smallMed" color={on ? '#fff' : colors.text}>
                {h.mm != null && !h.name.includes('mm') ? `${h.name} · ${h.mm} mm` : h.name}
              </T>
            </Press>
          );
        })}
        {canAddPositions(item) && !adding ? (
          <Press onPress={() => setAdding(true)} style={[s.chip, { borderStyle: 'dashed' }]}>
            <T v="smallMed" color={colors.accentText}>
              {depth ? '+ Add a pinch or other hold' : `+ Add ${/^[aeiou]/.test(word) ? 'an' : 'a'} ${word}`}
            </T>
          </Press>
        ) : null}
      </Wrap>
      {adding ? (
        <View style={s.addRow}>
          <TextInput value={name} onChangeText={setName} placeholder={word === 'edge' ? 'Name, e.g. pinch' : 'Name, e.g. sloper ball'} placeholderTextColor={colors.text3} style={[s.input, { flex: 1 }]} onSubmitEditing={add} autoFocus />
          <TextInput value={mm} onChangeText={setMm} placeholder="mm" placeholderTextColor={colors.text3} keyboardType="decimal-pad" style={[s.input, { width: 64 }]} onSubmitEditing={add} />
          <Press onPress={add} style={s.addBtn}>
            <Ionicons name="checkmark" size={20} color="#fff" />
          </Press>
          <Press onPress={() => setAdding(false)} style={s.cancel}>
            <Ionicons name="close" size={20} color={colors.text3} />
          </Press>
        </View>
      ) : null}
    </View>
  );
}

function Wrap({ swipe, scroller, children }: { swipe: boolean; scroller: React.RefObject<ScrollViewInstance | null>; children: React.ReactNode }) {
  if (!swipe) return <View style={s.chips}>{children}</View>;
  return (
    <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.line}>
      {children}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  bleed: { marginHorizontal: -space.lg },
  line: { gap: space.sm, paddingHorizontal: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingVertical: 8, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line2 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { ...type.body, color: colors.text, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 6 },
  addBtn: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  cancel: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
