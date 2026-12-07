import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Chip, Empty, Press, T } from '../../components/ui';
import { alert } from '../../lib/alert';
import { toast } from '../../components/Sheet';
import { logSet, removeSet, restoreSet, useTrainingSets, type TrainingSet } from '../../store/training';
import { colors, radius, space, type } from '../../theme';
import { findSession, SessionHeader } from '../components/SessionHeader';
import { useOurSessions } from '../data';
import { BoardDiagram, hasDiagram } from '../hangboard/BoardDiagram';
import { board, gripLabel, GRIPS, suggestHold, type GripId } from '../hangboard/boards';
import { Stepper } from '../hangboard/Stepper';
import type { ScreenProps } from '../nav';
import { placeName, placeOf } from '../places';
import { exerciseOrHang, loadRange, loadRuler, loadText, type Exercise } from '../training/exercises';
import { byDepth, canAddPositions, EQUIPMENT_TYPES, equipmentType, newPositionId, positionsOf, type Equipment, type EquipmentTypeId } from '../training/kit';
import { AddPanel, KitFor } from '../training/AddKit';
import { ChipRow } from '../training/ChipRow';
import { asWorkout, recentSetups } from '../training/free';
import { groupSets, setLine } from '../training/join';
import { PositionChips } from '../training/PositionChips';
import {
  allExercises,
  allWorkouts,
  BODYWEIGHT_STALE_MS,
  exerciseOf,
  fitsKit,
  itemsFor,
  kitAt,
  lastSetOf,
  pickItem,
  placeKey,
  useTraining,
  withPosition,
} from '../training/store';
import { blockShape, minutes, PICKUP_START_KG, totalSeconds, type Workout } from '../training/workouts';

/**
 * Training in a session (TRAINING.md §4): the kit here; training without a plan (or a set done
 * already, logged by hand); what's been done today; then the workouts, those that fit the kit
 * here first.
 */
export default function TrainingScreen({ route: { params }, navigation }: ScreenProps<'Training'>) {
  const insets = useSafeAreaInsets();
  const views = useOurSessions();
  const v = findSession(views, params.sessionId);
  const prefs = useTraining();
  const [editKit, setEditKit] = useState(false);

  if (!v) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <SessionHeader title="Training" onBack={navigation.goBack} top={insets.top} />
        <Empty icon="time-outline" title="This session is gone" />
      </View>
    );
  }

  const place = placeOf(v);
  const pk = placeKey(place);
  const kit = kitAt(prefs, pk);
  const list = allExercises(prefs);
  const workouts = allWorkouts(prefs);
  const fits = workouts.filter((w) => fitsKit(w, kit, list, pk));
  const rest = workouts.filter((w) => !fits.includes(w));
  const sessionId = v.session?.id ?? params.sessionId;

  const start = (w: Workout) => {
    const missing = w.blocks.map((b) => exerciseOf(prefs, b.exerciseId)).filter((ex) => !itemsFor(kit, ex, pk).length);
    const go = () => navigation.navigate('TrainingTimer', { sessionId, workoutId: w.id });
    if (!missing.length) return go();
    alert(
      'Some equipment is missing',
      `There’s nothing here for ${[...new Set(missing.map((e) => e.name))].join(', ')}. Add it under Equipment here, or skip ${missing.length === 1 ? 'that exercise' : 'those exercises'} when you get to it.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Start anyway', onPress: go }],
    );
  };
  const card = (w: Workout) => (
    <WorkoutCard
      key={w.id}
      w={w}
      exercises={list}
      onStart={() => start(w)}
      onEdit={() => navigation.navigate('TrainingWorkout', w.builtin ? { copyOf: w.id } : { id: w.id })}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SessionHeader title="Training" sub={placeName(place)} live={v.open} onBack={navigation.goBack} top={insets.top} />
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }} keyboardShouldPersistTaps="handled">
        <View style={s.headRow}>
          <T v="h3">Equipment here</T>
          <Press onPress={() => setEditKit((x) => !x)} style={s.link}>
            <T v="smallMed" color={colors.accentText}>
              {editKit ? 'Done' : 'Change'}
            </T>
          </Press>
        </View>
        {editKit ? (
          <KitEditor place={pk} kit={kit} />
        ) : kit.length ? (
          <View style={s.chips}>
            {kit.map((e) => (
              <View key={e.id} style={s.itemChip}>
                <T v="smallMed">{e.name}</T>
              </View>
            ))}
          </View>
        ) : (
          <T v="small" color={colors.text3}>
            Nothing here yet. Tap Change to add a hangboard, a pickup block, a pull-up bar, weights…
          </T>
        )}

        <Bodyweight />

        <JustTrain place={pk} kit={kit} exercises={list} sessionId={sessionId} onGo={(preset) => navigation.navigate('TrainingFree', { sessionId, preset })} />

        <Today
          sessionId={sessionId}
          onSave={(sets) => {
            const d = new Date();
            const w = asWorkout(sets, `My session ${d.getDate()}/${d.getMonth() + 1}`, list);
            if (w) navigation.navigate('TrainingWorkout', { draft: w });
          }}
        />

        <T v="h3" style={{ marginTop: space.sm }}>
          Workouts
        </T>
        {fits.map(card)}
        {rest.length ? (
          <T v="caption" color={colors.text3} style={{ marginTop: space.sm }}>
            {fits.length ? 'NEED EQUIPMENT THAT ISN’T HERE' : 'NONE OF THESE FIT THE EQUIPMENT HERE'}
          </T>
        ) : null}
        {rest.map(card)}
        <Button label="New workout" icon="add" tone="ghost" onPress={() => navigation.navigate('TrainingWorkout', {})} />
      </ScrollView>
    </View>
  );
}

function WorkoutCard({ w, exercises, onStart, onEdit }: { w: Workout; exercises: Exercise[]; onStart: () => void; onEdit: () => void }) {
  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <Press onPress={onStart} style={{ padding: space.lg, gap: space.xs }}>
        <View style={s.headRow}>
          <T v="h2" style={{ flex: 1 }}>
            {w.name}
          </T>
          <T v="small" color={colors.text3}>
            ≈ {minutes(totalSeconds(w))}
          </T>
        </View>
        {w.about ? (
          <T v="small" color={colors.text2}>
            {w.about}
          </T>
        ) : null}
        <View style={{ marginTop: space.xs }}>
          {w.blocks.map((b) => {
            // the exercise is named when the workout mixes them; the grip when the name doesn't say it
            const ex = exerciseOrHang(exercises, b.exerciseId);
            const mixed = new Set(w.blocks.map((x) => x.exerciseId)).size > 1;
            const grip = b.grip && !b.name.toLowerCase().includes(gripLabel(b.grip).toLowerCase()) ? gripLabel(b.grip) : null;
            const parts = [mixed && b.name !== ex.name ? ex.name : null, b.name, grip, b.depthMm != null ? `${b.depthMm} mm` : null, blockShape(b)];
            return (
              <T key={b.id} v="small" color={colors.text3}>
                {parts.filter(Boolean).join(' · ')}
              </T>
            );
          })}
        </View>
      </Press>
      <View style={s.cardFoot}>
        <Press onPress={onEdit} style={s.footBtn}>
          <Ionicons name={w.builtin ? 'copy-outline' : 'create-outline'} size={16} color={colors.text2} />
          <T v="smallMed" color={colors.text2} style={{ marginLeft: space.xs }}>
            {w.builtin ? 'Copy and change' : 'Edit'}
          </T>
        </Press>
        <Press onPress={onStart} style={[s.footBtn, { flex: 1, justifyContent: 'flex-end' }]}>
          <T v="smallMed" color={colors.accentText} style={{ marginRight: space.xs }}>
            Start
          </T>
          <Ionicons name="play" size={16} color={colors.accentText} />
        </Press>
      </View>
    </Card>
  );
}

// ── the kit here ──

/** Kinds of item you can add (a known board is chosen from the catalogue). */
const ADDABLE = EQUIPMENT_TYPES.filter((t) => t.id !== 'none');

function KitEditor({ place, kit }: { place: string; kit: Equipment[] }) {
  const setKit = useTraining((p) => p.setKit);
  const [adding, setAdding] = useState<EquipmentTypeId | null>(null);
  const remove = (e: Equipment) =>
    alert(`Remove ${e.name} from here?`, 'Sets you’ve done on it stay in your sessions.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => setKit(place, kit.filter((x) => x.id !== e.id)) },
    ]);
  const add = (e: Equipment) => {
    if (kit.some((x) => x.id === e.id)) return;
    setKit(place, [...kit, e]);
    setAdding(null);
  };
  return (
    <Card style={{ gap: space.sm }}>
      {kit.map((e, i) => (
        <View key={e.id} style={[{ gap: space.xs }, i > 0 && s.divided]}>
          <View style={s.headRow}>
            <View style={{ flex: 1 }}>
              <T v="bodyMed">{e.name}</T>
              {kindOf(e) ? (
                <T v="small" color={colors.text3}>
                  {kindOf(e)}
                </T>
              ) : null}
            </View>
            <Press onPress={() => remove(e)} style={s.iconBtn}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </Press>
          </View>
          {!e.boardId && equipmentType(e.typeId).positions === 'named' ? <Positions place={place} kit={kit} item={e} /> : null}
        </View>
      ))}
      <T v="caption" color={colors.text3} style={{ marginTop: space.sm }}>
        ADD
      </T>
      <View style={s.chips}>
        {ADDABLE.map((t) => (
          <Chip key={t.id} label={t.name} active={adding === t.id} onPress={() => setAdding(adding === t.id ? null : t.id)} />
        ))}
      </View>
      {adding ? <AddPanel key={adding} typeId={adding} place={place} kit={kit} onAdd={add} /> : null}
    </Card>
  );
}

/** What an item is, under its name, when the name doesn't say: "Pickup block", "Any edge, by its depth". */
function kindOf(e: Equipment) {
  const k = e.boardId ? (board(e.boardId).note ?? equipmentType(e.typeId).name) : equipmentType(e.typeId).name;
  return k === e.name ? null : k;
}

/** An item's holds or edges, named by hand, depth if you know it. */
function Positions({ place, kit, item }: { place: string; kit: Equipment[]; item: Equipment }) {
  const setKit = useTraining((p) => p.setKit);
  const [name, setName] = useState('');
  const [mm, setMm] = useState('');
  const word = equipmentType(item.typeId).positionWord ?? 'hold';
  const save = (e: Equipment) => setKit(place, kit.map((x) => (x.id === e.id ? e : x)));
  const submit = () => {
    if (!name.trim()) return;
    const n = parseFloat(mm);
    save(withPosition(item, { id: newPositionId(), name: name.trim(), mm: isFinite(n) && n > 0 ? n : null }));
    setName('');
    setMm('');
  };
  const ps = item.positions ?? [];
  const depths = equipmentType(item.typeId).depths;
  return (
    <View style={{ gap: space.xs, paddingBottom: space.sm }}>
      {ps.length ? (
        <View style={s.chips}>
          {ps.map((h) => (
            <Press
              key={h.id}
              onPress={() =>
                alert(`Remove ${h.name}?`, undefined, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Remove', style: 'destructive', onPress: () => save({ ...item, positions: ps.filter((x) => x.id !== h.id) }) },
                ])
              }
              style={s.itemChip}
            >
              <T v="smallMed">{h.mm != null && !h.name.includes('mm') ? `${h.name} · ${h.mm} mm` : h.name}</T>
              <Ionicons name="close" size={14} color={colors.text3} style={{ marginLeft: 4 }} />
            </Press>
          ))}
        </View>
      ) : (
        <T v="small" color={colors.text3}>
          {depths ? `You set the edge depth each time you use it. Add anything else here, like a pinch.` : `No ${word}s yet. Add each one, with its depth in mm if you know it.`}
        </T>
      )}
      <View style={s.addRow}>
        <TextInput value={name} onChangeText={setName} placeholder={depths ? 'Name, e.g. pinch' : `Name, e.g. ${word === 'edge' ? 'small edge' : 'sloper ball'}`} placeholderTextColor={colors.text3} style={[s.input, { flex: 1 }]} onSubmitEditing={submit} />
        <TextInput value={mm} onChangeText={setMm} placeholder="mm" placeholderTextColor={colors.text3} keyboardType="decimal-pad" style={[s.input, { width: 64 }]} onSubmitEditing={submit} />
        <Press onPress={submit} style={s.addBtn}>
          <Ionicons name="add" size={20} color="#fff" />
        </Press>
      </View>
    </View>
  );
}

// ── bodyweight ──

const stamp = () => Date.now();

function Bodyweight() {
  const bw = useTraining((p) => p.bodyweight);
  const set = useTraining((p) => p.setBodyweight);
  const [open, setOpen] = useState(false);
  const [kg, setKg] = useState(bw?.kg ?? 70);
  const stale = !bw || stamp() - bw.at > BODYWEIGHT_STALE_MS;
  return (
    <Card style={{ gap: space.xs }}>
      <Press onPress={() => setOpen((x) => !x)} style={s.headRow}>
        <View style={{ flex: 1 }}>
          <T v="bodyMed">{bw ? `Bodyweight ${bw.kg} kg` : 'Bodyweight'}</T>
          <T v="small" color={stale ? colors.danger : colors.text3}>
            {bw ? `Updated ${new Date(bw.at).toLocaleDateString()}${stale ? '. Still right?' : ''}` : 'Not set yet. Tap to add it.'}
          </T>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text3} />
      </Press>
      {open ? (
        <View style={{ alignItems: 'center', gap: space.sm }}>
          <Stepper value={kg} onChange={setKg} step={0.5} big={5} min={30} max={200} format={(x) => `${x} kg`} ruler={{ major: 5, px: 8 }} />
          <Button
            label="Save"
            onPress={() => {
              set(kg);
              setOpen(false);
            }}
          />
        </View>
      ) : null}
    </Card>
  );
}

// ── training without a plan ──

/**
 * Just train: go, with an exercise chosen there, or one of the last few things you did, ready to
 * do again. Under it, a set already done can be logged by hand.
 */
function JustTrain({ place, kit, exercises, sessionId, onGo }: { place: string; kit: Equipment[]; exercises: Exercise[]; sessionId: string; onGo: (preset?: ReturnType<typeof recentSetups>[number]['setup']) => void }) {
  const history = useTrainingSets((s) => s.items);
  const [logging, setLogging] = useState(false);
  const recent = useMemo(() => {
    const usable = exercises.filter((e) => itemsFor(kit, e, place).some(Boolean));
    return recentSetups(history, (t) => usable.some((e) => e.id === t.exerciseId && itemsFor(kit, e, place).some((i) => i.id === t.equipmentId)));
  }, [history, exercises, kit, place]);
  return (
    <Card style={{ gap: space.sm }}>
      <T v="h3">Just train</T>
      <T v="small" color={colors.text2}>
        Pick an exercise and go: a timer for each set, a rest between, as many sets as you like. Change exercise whenever you want.
      </T>
      {recent.length ? (
        <>
          <T v="caption" color={colors.text3} style={{ marginTop: space.xs }}>
            SAME AGAIN
          </T>
          {recent.map(({ setup, set }) => (
            <Press key={set.id} onPress={() => onGo(setup)} style={s.again}>
              <Ionicons name="play" size={16} color={colors.accentText} />
              <View style={{ flex: 1, marginLeft: space.sm }}>
                <T v="bodyMed" numberOfLines={1}>
                  {[set.exerciseName, set.grip, set.positionName].filter(Boolean).join(' · ')}
                </T>
                <T v="small" color={colors.text3} numberOfLines={1}>
                  {[
                    setup.hands === 'alt' ? 'Left, right in turn' : setup.hands !== 'both' ? `${setup.hands === 'left' ? 'Left' : 'Right'} hand` : null,
                    loadText(set.loadKg, set.loadMode) || null,
                    set.onS != null ? `${set.onS} s` : `${set.reps} reps`,
                    setup.restS != null ? `rest ${minutes(setup.restS)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </T>
              </View>
            </Press>
          ))}
        </>
      ) : null}
      <Button label={recent.length ? 'Something else' : 'Go'} icon="play" tone={recent.length ? 'ghost' : 'send'} onPress={() => onGo()} />
      <Press onPress={() => setLogging((x) => !x)} style={[s.headRow, { paddingVertical: space.sm }]}>
        <T v="smallMed" color={colors.accentText}>
          Already done one? Log it
        </T>
        <Ionicons name={logging ? 'chevron-up' : 'chevron-down'} size={16} color={colors.accentText} />
      </Press>
      {logging ? <QuickSet place={place} kit={kit} exercises={exercises} sessionId={sessionId} /> : null}
    </Card>
  );
}

/** What's been done in this session: every set, by exercise, each one you can take back. */
function Today({ sessionId, onSave }: { sessionId: string; onSave: (sets: TrainingSet[]) => void }) {
  const all = useTrainingSets((s) => s.items);
  const sets = useMemo(() => all.filter((t) => t.sessionId === sessionId), [all, sessionId]);
  if (!sets.length) return null;
  const free = sets.filter((t) => !t.workoutId);
  const take = (t: TrainingSet) => {
    removeSet(t.id);
    toast('Set removed', 'info', { label: 'Undo', onPress: () => restoreSet(t) });
  };
  return (
    <Card style={{ gap: space.xs }}>
      <T v="h3">{`Today · ${sets.length} ${sets.length === 1 ? 'set' : 'sets'}`}</T>
      {groupSets(sets).map((g) => (
        <View key={g.key + g.sets[0].id} style={[s.divided, { gap: 2 }]}>
          <T v="bodyMed" numberOfLines={1}>
            {[g.block ?? g.exercise, g.block ? null : g.grip, g.position ?? (g.equipment !== 'No equipment' ? g.equipment : null)].filter(Boolean).join(' · ')}
          </T>
          {g.sets.map((t) => (
            <View key={t.id} style={s.headRow}>
              <T v="small" color={colors.text2} style={{ flex: 1 }}>
                {setLine(t)}
              </T>
              <Press onPress={() => take(t)} style={s.smallBtn} accessibilityLabel="Remove this set">
                <Ionicons name="close" size={16} color={colors.text3} />
              </Press>
            </View>
          ))}
        </View>
      ))}
      {free.length ? (
        <Press onPress={() => onSave(free)} style={[s.headRow, { paddingVertical: space.md }]}>
          <T v="smallMed" color={colors.accentText}>
            {free.length === sets.length ? 'Save these as a workout' : 'Save the sets outside workouts as a workout'}
          </T>
          <Ionicons name="bookmark-outline" size={16} color={colors.accentText} />
        </Press>
      ) : null}
    </Card>
  );
}

// ── a set by hand ──

/** Log one set already done, outside a workout: "5 pull-ups at +10 kg", "a 30 s plank". */
const ADD_ITEM = '+add';

function QuickSet({ place, kit, exercises, sessionId }: { place: string; kit: Equipment[]; exercises: Exercise[]; sessionId: string }) {
  const { width } = useWindowDimensions();
  const prefs = useTraining();
  const history = useTrainingSets((s) => s.items);
  const [exId, setExId] = useState<string | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const [posId, setPosId] = useState<string | null>(null);
  const [grip, setGrip] = useState<GripId>('half');
  const [hand, setHand] = useState<'both' | 'left' | 'right'>('both');
  const [timed, setTimed] = useState(false);
  const [reps, setReps] = useState(5);
  const [secs, setSecs] = useState(10);
  const [load, setLoad] = useState<number | null>(null);

  const usable = exercises;
  const [another, setAnother] = useState(false);
  const ex = usable.find((e) => e.id === exId) ?? null;
  const items = ex ? itemsFor(kit, ex, place) : [];
  const item = items.find((e) => e.id === itemId) ?? (ex ? pickItem(items, history, null, null, ex.id, prefs.lastItem[place]) : null);
  const positions = item ? positionsOf(item) : [];
  const last = ex && item ? lastSetOf(history, null, null, item.id, ex.id) : null;
  // a depth only when the item goes by depth (else the nearest known depth wins, e.g. a 10 mm pocket)
  const pos = positions.find((p) => p.id === posId) ?? (positions.length ? suggestHold(positions, { mm: byDepth(item!) ? (last?.depthMm ?? 20) : null, grip }, last?.positionId) : null);
  const isTimed = ex ? (ex.measure === 'either' ? timed : ex.measure === 'time') : false;
  const kg = load ?? last?.loadKg ?? (ex?.id === 'pickup' ? PICKUP_START_KG : 0);

  const choose = (e: Exercise) => {
    setExId(e.id);
    setAnother(false);
    setItemId(null);
    setPosId(null);
    setLoad(null);
    setTimed(e.measure === 'time');
  };
  const save = (held: boolean) => {
    if (!ex || !item) return;
    const t = logSet({
      sessionId,
      ts: stamp(),
      workoutId: null,
      workoutName: null,
      blockId: null,
      blockName: null,
      exerciseId: ex.id,
      exerciseName: ex.name,
      grip: ex.grip ? gripLabel(grip) : null,
      equipmentId: item.id,
      equipmentName: item.name,
      equipmentTypeId: item.typeId,
      positionId: pos?.id ?? null,
      positionName: pos?.name ?? null,
      depthMm: pos?.mm ?? null,
      hand,
      loadKg: ex.load === 'body' ? 0 : kg,
      loadMode: ex.load,
      bodyweightKg: ex.load === 'body±' ? (prefs.bodyweight?.kg ?? null) : null,
      reps: isTimed ? 1 : reps,
      onS: isTimed ? secs : null,
      offS: isTimed ? 0 : null,
      done: held ? (isTimed ? 1 : reps) : 0,
      failedAtS: null,
      notes: null,
    });
    if (item.typeId !== 'none') prefs.setLastItem(place, item.id);
    toast(`${ex.name} logged`, 'send', { label: 'Undo', onPress: () => removeSet(t.id) });
  };

  return (
    <View style={{ gap: space.sm }}>
      <ChipRow label="Exercise" swipe options={usable.map((e) => ({ id: e.id, label: e.name }))} value={ex?.id} onChange={(id) => choose(usable.find((e) => e.id === id)!)} />
      {ex && (!item || another) ? (
        <KitFor
          key={ex.id}
          types={ex.equipmentTypes}
          place={place}
          kit={kit}
          title={item ? `${ex.name}: what else did you use?` : `${ex.name}: what did you use?`}
          onCancel={item ? () => setAnother(false) : undefined}
          onAdded={(e) => {
            setAnother(false);
            setItemId(e.id);
            setPosId(null);
          }}
        />
      ) : null}
      {ex && item && !another ? (
        <>
          {ex.equipmentTypes.some((t) => t !== 'none') ? (
            <ChipRow
              label="On"
              options={[...items.map((e) => ({ id: e.id, label: e.name })), { id: ADD_ITEM, label: '+ Add another' }]}
              value={item.id}
              onChange={(id) => (id === ADD_ITEM ? setAnother(true) : (setItemId(id), setPosId(null)))}
            />
          ) : null}
          {ex.grip ? <ChipRow label="Grip" swipe options={GRIPS} value={grip} onChange={setGrip} /> : null}
          {item.boardId && hasDiagram(item.boardId) && item.boardId !== 'edges' ? (
            <BoardDiagram board={item.boardId} selected={pos?.id} mm={pos?.mm} width={Math.min(width - 4 * space.lg, 520)} onPick={(id) => setPosId(id)} />
          ) : null}
          {positions.length || canAddPositions(item) ? <PositionChips item={item} selected={pos?.id} onPick={(p) => setPosId(p.id)} /> : null}
          {ex.oneHand ? (
            <ChipRow
              label="Hands"
              options={[
                { id: 'both', label: 'Both' },
                { id: 'left', label: 'Left' },
                { id: 'right', label: 'Right' },
              ]}
              value={hand}
              onChange={setHand}
            />
          ) : null}
          {ex.measure === 'either' ? (
            <ChipRow
              label="Counted or timed"
              options={[
                { id: 'counted', label: 'Count reps' },
                { id: 'timed', label: 'Time a hold' },
              ]}
              value={timed ? 'timed' : 'counted'}
              onChange={(id) => setTimed(id === 'timed')}
            />
          ) : null}
          {isTimed ? (
            <Stepper label="Held for" value={secs} onChange={setSecs} min={1} max={600} big={5} format={(x) => `${x} s`} ruler={{ major: 10 }} />
          ) : (
            <Stepper label="Reps" value={reps} onChange={setReps} min={1} max={100} big={5} />
          )}
          {ex.load !== 'body' ? (
            <Stepper label="Load" value={kg} onChange={setLoad} step={0.5} big={5} {...loadRange(ex.load)} format={(x) => loadText(x, ex.load)} ruler={loadRuler(ex.load)} />
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}>
              <Button label={isTimed ? 'Held it' : 'Done'} icon="checkmark" onPress={() => save(true)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={isTimed ? 'Didn’t hold' : 'Didn’t finish'} tone="ghost" onPress={() => save(false)} />
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  // a word to tap: room round it for a thumb
  link: { paddingVertical: space.sm, paddingLeft: space.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, paddingTop: space.sm },
  itemChip: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line2 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  footBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, paddingHorizontal: space.lg },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  input: { ...type.body, color: colors.text, borderWidth: 1, borderColor: colors.line2, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 6 },
  again: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, paddingHorizontal: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line2 },
  smallBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  addBtn: { width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
