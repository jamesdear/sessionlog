import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';
import { Chip, Press, T } from '../../components/ui';
import { colors, radius, space, type } from '../../theme';
import { BOARDS } from '../hangboard/boards';
import { blockItem, blockItemId, BLOCKS, boardItem, boardItemId, equipmentType, newEquipmentId, type Equipment, type EquipmentTypeId } from './kit';
import { kitAt, useTraining } from './store';

/**
 * Adding equipment: which kind, then which one (a known board or block, or your own, named).
 * On the Training screen's equipment list, and wherever an exercise needs kit that isn't
 * down for the place yet, so a place's kit fills in as it's used.
 */

/** Weights come in many sizes: one item is the lot, and each set says what it was. */
const RACK_NOTE: Partial<Record<EquipmentTypeId, string>> = {
  dumbbell: 'One item covers all the dumbbells here. You set the weight with each set you do.',
  kettlebell: 'One item covers all the kettlebells here. You set the weight with each set you do.',
  barbell: 'You set the weight on the bar with each set you do.',
  cable: 'You set the weight on the stack with each set you do.',
};

/**
 * Under the kind you picked to add: which one. Known hangboards and blocks to choose from, or
 * your own, named. A panel set in from the chips, so it reads as a step on from them.
 */
export function AddPanel({ typeId, place, kit, onAdd }: { typeId: EquipmentTypeId; place: string; kit: Equipment[]; onAdd: (e: Equipment) => void }) {
  const [name, setName] = useState('');
  const t = equipmentType(typeId);
  const has = (id: string) => kit.some((e) => e.id === id);
  const known: { id: string; name: string; note?: string; make: () => Equipment }[] =
    typeId === 'hangboard'
      ? BOARDS.filter((b) => b.id !== 'hanging' && !has(boardItemId(b.id, place))).map((b) => ({ id: b.id, name: b.name, note: b.note, make: () => boardItem(b.id, place) }))
      : BLOCKS.filter((b) => b.typeId === typeId && !has(blockItemId(b.id, place))).map((b) => ({
          id: b.id,
          name: b.name,
          note: b.note ?? `${b.maker} · ${edgesText(b.edges)}`,
          make: () => blockItem(b.id, place),
        }));
  const own = () => onAdd({ id: newEquipmentId(), typeId, placeKey: place, name: name.trim() || t.name, positions: [] });
  const what = typeId === 'hangboard' ? 'hangboard' : typeId === 'pickup-block' ? 'block' : typeId === 'lifting-edge' ? 'edge' : null;
  return (
    <View style={s.panel}>
      {what ? (
        <T v="caption" color={colors.text3}>
          {`WHICH ${what.toUpperCase()}?`}
        </T>
      ) : null}
      {RACK_NOTE[typeId] ? (
        <T v="small" color={colors.text2}>
          {RACK_NOTE[typeId]}
        </T>
      ) : null}
      {known.map((k) => (
        <Press key={k.id} onPress={() => onAdd(k.make())} style={s.pick} accessibilityLabel={`Add ${k.name}`}>
          <View style={{ flex: 1 }}>
            <T v="bodyMed">{k.name}</T>
            {k.note ? (
              <T v="small" color={colors.text3}>
                {k.note}
              </T>
            ) : null}
          </View>
          <Ionicons name="add-circle" size={24} color={colors.accentText} />
        </Press>
      ))}
      {what && known.length ? (
        <T v="small" color={colors.text3} style={{ marginTop: space.xs }}>
          {`Not listed? Name yours${typeId === 'hangboard' ? '' : ', then add its edges'}:`}
        </T>
      ) : null}
      <View style={s.addRow}>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder={`Name, e.g. ${typeId === 'pickup-block' ? 'my wooden block' : typeId === 'hangboard' ? 'home board' : t.name}`}
          placeholderTextColor={colors.text3}
          style={[s.input, { flex: 1, backgroundColor: colors.card }]}
          onSubmitEditing={own}
          autoFocus={!known.length}
        />
        <Press onPress={own} style={s.addBtn} accessibilityLabel={`Add ${name.trim() || t.name}`}>
          <Ionicons name="add" size={20} color="#fff" />
        </Press>
      </View>
    </View>
  );
}

const edgesText = (edges: { mm: number | null }[]) => {
  const mm = edges.map((e) => e.mm).filter((m): m is number => m != null);
  const more = edges.length - mm.length;
  return (mm.length ? `${mm.join(', ')} mm${mm.length > 1 ? ' edges' : ' edge'}` : '') + (more ? `${mm.length ? ', ' : ''}${more} more grip${more > 1 ? 's' : ''}` : '');
};


/** Add an item to a place's kit (or, if it's there already, leave it), and say which it is. */
export function addToKit(place: string, e: Equipment): Equipment {
  const st = useTraining.getState();
  const kit = kitAt(st, place);
  const there = kit.find((x) => x.id === e.id);
  if (there) return there;
  st.setKit(place, [...kit, e]);
  return e;
}

/**
 * For an exercise with nothing to do it on here yet (or another one to use today): what it's
 * on, then which one. What's chosen is added to the place's kit, for next time.
 */
export function KitFor({
  types,
  place,
  kit,
  onAdded,
  title,
  onCancel,
}: {
  types: EquipmentTypeId[];
  place: string;
  kit: Equipment[];
  onAdded: (e: Equipment) => void;
  title?: string;
  onCancel?: () => void;
}) {
  const ts = types.filter((t) => t !== 'none');
  const [typeId, setTypeId] = useState<EquipmentTypeId | null>(ts.length === 1 ? ts[0] : null);
  return (
    <View style={{ gap: space.sm }}>
      <View style={s.head}>
        <T v="bodyMed" style={{ flex: 1 }}>
          {title ?? 'What are you using?'}
        </T>
        {onCancel ? (
          <Press onPress={onCancel} style={s.cancel}>
            <T v="bodyMed" color={colors.accentText}>
              Cancel
            </T>
          </Press>
        ) : null}
      </View>
      {ts.length > 1 ? (
        <View style={s.chips}>
          {ts.map((t) => (
            <Chip key={t} label={equipmentType(t).name} active={typeId === t} onPress={() => setTypeId(t)} />
          ))}
        </View>
      ) : null}
      {typeId ? <AddPanel key={typeId} typeId={typeId} place={place} kit={kit} onAdd={(e) => onAdded(addToKit(place, e))} /> : null}
      <T v="small" color={colors.text3}>
        It’s added to the equipment here, for next time.
      </T>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center' },
  cancel: { minHeight: 40, justifyContent: 'center', paddingLeft: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  panel: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.bg, borderLeftWidth: 3, borderLeftColor: colors.accent },
  pick: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48, paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.sm, backgroundColor: colors.card },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { ...type.body, color: colors.text, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 6 },
  addBtn: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
