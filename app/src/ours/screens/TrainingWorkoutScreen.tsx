import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Chip, Press, T } from '../../components/ui';
import { alert } from '../../lib/alert';
import { colors, radius, space, type } from '../../theme';
import { SessionHeader } from '../components/SessionHeader';
import { GRIPS, gripLabel } from '../hangboard/boards';
import { Stepper } from '../hangboard/Stepper';
import type { ScreenProps } from '../nav';
import { ChipRow } from '../training/ChipRow';
import { exerciseOrHang, loadRange, loadRuler, loadText, type Exercise } from '../training/exercises';
import { allExercises, findWorkout, useTraining } from '../training/store';
import { allAlike, blankBlock, type Block, counted, minutes, newBlockId, newWorkoutId, oneHanded, type SetTarget, straight, SWITCH_S, totalSeconds, type Workout } from '../training/workouts';

const secs = (v: number) => (v >= 60 ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` : `${v} s`);

/** Make a workout, change one of yours, or copy a built-in one to change. */
export default function TrainingWorkoutScreen({ route: { params }, navigation }: ScreenProps<'TrainingWorkout'>) {
  const insets = useSafeAreaInsets();
  const save = useTraining((p) => p.saveWorkout);
  const del = useTraining((p) => p.deleteWorkout);
  const exercises = allExercises(useTraining());
  const [w, setW] = useState<Workout>(() => {
    const prefs = useTraining.getState();
    if (params.id) {
      const cur = findWorkout(prefs, params.id);
      if (cur) return cur;
    }
    if (params.draft) return params.draft;
    if (params.copyOf) {
      const src = findWorkout(prefs, params.copyOf);
      // block ids are kept: they only need to be unique within the workout
      if (src) return { ...src, id: newWorkoutId(), name: `${src.name} (mine)`, builtin: false };
    }
    return { id: newWorkoutId(), name: '', blocks: [blankBlock()] };
  });
  const existing = !!params.id;

  const setBlock = (i: number, patch: Partial<Block>) => setW((x) => ({ ...x, blocks: x.blocks.map((b, j) => (j === i ? { ...b, ...patch } : b)) }));
  const move = (i: number, d: -1 | 1) =>
    setW((x) => {
      const blocks = [...x.blocks];
      const j = i + d;
      if (j < 0 || j >= blocks.length) return x;
      [blocks[i], blocks[j]] = [blocks[j], blocks[i]];
      return { ...x, blocks };
    });
  const copy = (i: number) => setW((x) => ({ ...x, blocks: [...x.blocks.slice(0, i + 1), { ...x.blocks[i], id: newBlockId() }, ...x.blocks.slice(i + 1)] }));
  const removeBlock = (i: number) => setW((x) => ({ ...x, blocks: x.blocks.filter((_, j) => j !== i) }));

  const done = () => {
    if (!w.name.trim()) return alert('Name it', 'Give the workout a name.');
    if (!w.blocks.length) return alert('No exercises', 'Add at least one exercise.');
    save({ ...w, name: w.name.trim(), builtin: false, blocks: w.blocks.map((b) => ({ ...b, name: b.name.trim() || exerciseOrHang(exercises, b.exerciseId).name })) });
    navigation.goBack();
  };
  const remove = () =>
    alert(`Delete ${w.name || 'this workout'}?`, 'Sets you’ve done with it stay in your sessions.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          del(w.id);
          navigation.goBack();
        },
      },
    ]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SessionHeader title={existing ? 'Edit workout' : 'New workout'} sub={`≈ ${minutes(totalSeconds(w))}`} onBack={navigation.goBack} top={insets.top} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }} keyboardShouldPersistTaps="handled">
          <TextInput value={w.name} onChangeText={(name) => setW((x) => ({ ...x, name }))} placeholder="Workout name" placeholderTextColor={colors.text3} style={s.title} />

          {w.blocks.map((b, i) => (
            <Card key={b.id} style={{ gap: space.xs }}>
              <View style={s.blockHead}>
                <T v="caption" color={colors.text3} style={{ flex: 1 }}>
                  {`EXERCISE ${i + 1}`}
                </T>
                <Press onPress={() => move(i, -1)} disabled={i === 0} style={s.iconBtn}>
                  <Ionicons name="arrow-up" size={18} color={i === 0 ? colors.line2 : colors.text2} />
                </Press>
                <Press onPress={() => move(i, 1)} disabled={i === w.blocks.length - 1} style={s.iconBtn}>
                  <Ionicons name="arrow-down" size={18} color={i === w.blocks.length - 1 ? colors.line2 : colors.text2} />
                </Press>
                <Press onPress={() => copy(i)} style={s.iconBtn}>
                  <Ionicons name="copy-outline" size={18} color={colors.text2} />
                </Press>
                <Press onPress={() => removeBlock(i)} style={s.iconBtn}>
                  <Ionicons name="trash-outline" size={18} color={colors.danger} />
                </Press>
              </View>
              <BlockEditor b={b} exercises={exercises} last={i === w.blocks.length - 1} onChange={(patch) => setBlock(i, patch)} />
            </Card>
          ))}

          <Button label="Add an exercise" icon="add" tone="ghost" onPress={() => setW((x) => ({ ...x, blocks: [...x.blocks, blankBlock(x.blocks[x.blocks.length - 1]?.exerciseId)] }))} />
          <Button label="Save" onPress={done} />
          {existing ? (
            <Press onPress={remove} style={s.delete}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
              <T v="bodyMed" color={colors.danger} style={{ marginLeft: space.sm }}>
                Delete workout
              </T>
            </Press>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** One block: the exercise, how it's done, and its sets. */
function BlockEditor({ b, exercises, last, onChange }: { b: Block; exercises: Exercise[]; last: boolean; onChange: (patch: Partial<Block>) => void }) {
  const [picking, setPicking] = useState(false);
  const ex = exerciseOrHang(exercises, b.exerciseId);
  const t0 = b.targets[0] ?? { reps: 5, onS: null, offS: 0, restAfterS: 120 };
  const timed = !counted(t0);
  const alike = allAlike(b.targets);
  /** Change every set alike (the shape of straight sets). */
  const setAll = (patch: Partial<SetTarget>) => onChange({ targets: b.targets.map((t) => ({ ...t, ...patch })) });
  const setCount = (n: number) => {
    const ts = b.targets.slice(0, n);
    while (ts.length < n) ts.push({ ...(ts[ts.length - 1] ?? t0) });
    onChange({ targets: ts });
  };
  const setOne = (k: number, patch: Partial<SetTarget>) => onChange({ targets: b.targets.map((t, j) => (j === k ? { ...t, ...patch } : t)) });
  const pick = (e: Exercise) => {
    setPicking(false);
    const was = exerciseOrHang(exercises, b.exerciseId);
    const keepName = b.name.trim() && b.name !== was.name;
    const measure = e.measure === 'time' ? 10 : e.measure === 'reps' ? null : t0.onS;
    onChange({
      exerciseId: e.id,
      name: keepName ? b.name : e.grip ? gripLabel(b.grip ?? 'half') : e.name,
      grip: e.grip ? (b.grip ?? 'half') : null,
      depthMm: e.grip ? b.depthMm : null,
      hands: e.oneHand ? b.hands : 2,
      targets: b.targets.map((t) => (measure === null ? { ...t, onS: null, offS: 0, reps: t.onS == null ? t.reps : 5 } : t.onS == null && e.measure === 'time' ? { ...t, onS: measure, reps: 1 } : t)),
    });
  };

  return (
    <>
      <Press onPress={() => setPicking((x) => !x)} style={s.exRow}>
        <T v="h3" style={{ flex: 1 }}>
          {ex.name}
        </T>
        <T v="smallMed" color={colors.accentText}>
          {picking ? 'Cancel' : 'Change'}
        </T>
      </Press>
      {picking ? <ChipRow swipe options={exercises.map((e) => ({ id: e.id, label: e.name }))} value={ex.id} onChange={(id) => pick(exercises.find((e) => e.id === id)!)} /> : null}
      <TextInput value={b.name} onChangeText={(name) => onChange({ name })} placeholder={`Name, e.g. ${ex.grip ? 'Half crimp' : ex.name}`} placeholderTextColor={colors.text3} style={s.input} />
      {ex.grip ? <ChipRow label="Grip" swipe options={GRIPS} value={b.grip} onChange={(grip) => onChange({ grip })} /> : null}
      {ex.oneHand ? (
        <View style={s.chips}>
          <Chip label="Two hands" active={!oneHanded(b)} onPress={() => onChange({ hands: 2 })} />
          <Chip label="One hand (left, then right)" active={oneHanded(b)} onPress={() => onChange({ hands: 1, switchS: b.switchS ?? SWITCH_S })} />
        </View>
      ) : null}
      {ex.measure === 'either' ? (
        <View style={s.chips}>
          <Chip label="Timed" active={timed} onPress={() => setAll({ onS: t0.onS ?? 10, reps: 1 })} />
          <Chip label="Counted reps" active={!timed} onPress={() => setAll({ onS: null, offS: 0, reps: 5 })} />
        </View>
      ) : null}
      {ex.grip ? <Stepper label="Edge depth" value={b.depthMm ?? 0} onChange={(v) => onChange({ depthMm: v || null })} max={60} format={(v) => (v ? `${v} mm` : 'Any')} /> : null}

      <Stepper label="Sets" value={b.targets.length} onChange={setCount} min={1} max={30} />
      {timed ? (
        <>
          <Stepper label={`${ex.word?.one ? ex.word.one[0].toUpperCase() + ex.word.one.slice(1) : 'Hold'}`} value={t0.onS ?? 10} onChange={(onS) => setAll({ onS })} min={1} max={600} big={5} format={secs} ruler={{ major: 10 }} />
          <Stepper label={`${ex.word?.one ?? 'rep'}s per set`.replace(/^./, (c) => c.toUpperCase())} value={t0.reps} onChange={(reps) => setAll({ reps })} min={1} max={30} />
          {t0.reps > 1 ? <Stepper label={`Rest between ${ex.word?.one ?? 'rep'}s`} value={t0.offS} onChange={(offS) => setAll({ offS })} max={300} big={10} format={secs} /> : null}
        </>
      ) : alike ? (
        <Stepper label="Reps per set" value={t0.reps} onChange={(reps) => setAll({ reps })} min={1} max={100} big={5} />
      ) : (
        b.targets.map((t, k) => <Stepper key={k} label={`Set ${k + 1} reps`} value={t.reps} onChange={(reps) => setOne(k, { reps })} min={1} max={100} />)
      )}
      {!timed && b.targets.length > 1 ? (
        <Press onPress={() => (alike ? setOne(1, { reps: t0.reps + 1 }) : onChange({ targets: straight(b.targets.length, t0.reps, null, 0, t0.restAfterS) }))} style={s.link}>
          <T v="smallMed" color={colors.accentText}>
            {alike ? 'Different reps each set (a pyramid)' : 'The same reps each set'}
          </T>
        </Press>
      ) : null}
      {oneHanded(b) ? <Stepper label="Rest between hands" value={b.switchS ?? SWITCH_S} onChange={(switchS) => onChange({ switchS })} step={5} big={30} max={600} format={secs} /> : null}
      {b.targets.length > 1 || !last ? (
        <Stepper label="Rest between sets" value={t0.restAfterS} onChange={(restAfterS) => setAll({ restAfterS })} step={15} big={60} max={900} format={secs} />
      ) : null}
      {ex.load !== 'body' ? (
        <Stepper label="First load" value={b.startLoadKg} onChange={(startLoadKg) => onChange({ startLoadKg })} step={0.5} big={5} {...loadRange(ex.load)} format={(v) => loadText(v, ex.load)} ruler={loadRuler(ex.load)} />
      ) : null}
      <TextInput
        value={b.note ?? ''}
        onChangeText={(note) => onChange({ note: note || undefined })}
        placeholder="Note (shown before it starts)"
        placeholderTextColor={colors.text3}
        style={[s.input, { marginTop: space.xs }]}
        multiline
      />
    </>
  );
}

const s = StyleSheet.create({
  title: { ...type.h1, color: colors.text, paddingVertical: space.xs },
  blockHead: { flexDirection: 'row', alignItems: 'center' },
  exRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingVertical: space.xs },
  input: { ...type.body, color: colors.text, borderBottomWidth: 1, borderBottomColor: colors.line2, paddingVertical: 6, paddingHorizontal: 0 },
  link: { paddingVertical: space.sm },
  delete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: space.md },
});
