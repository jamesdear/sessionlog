import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Press, T } from '../../components/ui';
import { correctSet, type TrainingSet } from '../../store/training';
import { colors, radius, space } from '../../theme';
import { Stepper } from '../hangboard/Stepper';
import { loadText } from './exercises';
import { shapeOf, short } from './join';
import { handLabel } from './workouts';

/** Saying how a set really went, after it's logged: in the rest after it, or at the end. */

export function FinishedRow({ h, last, onFixed }: { h: TrainingSet; last: boolean; onFixed: (h: TrainingSet) => void }) {
  const [open, setOpen] = React.useState(false);
  const load = loadText(h.loadKg, h.loadMode);
  return (
    <View style={[s.setRow, last && { borderBottomWidth: 0 }, { flexDirection: 'column', alignItems: 'stretch' }]}>
      <Press onPress={() => setOpen((o) => !o)} style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <T v="bodyMed" numberOfLines={1}>
            {[h.blockName ?? h.exerciseName, h.positionName ?? h.equipmentName].filter(Boolean).join(' · ')}
          </T>
          <T v="small" color={colors.text3}>
            {[h.hand !== 'both' ? handLabel(h.hand) : null, load || null, shapeOf(h)].filter(Boolean).join(' · ')}
          </T>
        </View>
        {short(h) ? (
          <T v="smallMed" color={colors.danger}>
            {h.onS == null ? `${h.done} of ${h.reps} reps` : `let go at ${h.failedAtS} s`}
          </T>
        ) : (
          <Ionicons name="checkmark-circle" size={20} color={colors.send} />
        )}
      </Press>
      {open ? (
        <FixEditor
          set={h}
          onDone={(x) => {
            setOpen(false);
            if (x) onFixed(x);
          }}
        />
      ) : null}
    </View>
  );
}

const lastOf = (h: TrainingSet) => (h.hand !== 'both' ? `Last set, ${h.hand} hand` : 'Last set');

/** How the last set went, with a way to say it didn't (or did) go as logged. */
export function FixSet({ set: h, onFixed, dark }: { set: TrainingSet; onFixed: (h: TrainingSet) => void; dark?: boolean }) {
  const [open, setOpen] = React.useState(false);
  const fg2 = dark ? colors.textOnDark2 : colors.text2;
  const failed = short(h);
  const isCounted = h.onS == null;
  return (
    <View style={{ alignItems: 'center', gap: space.sm, alignSelf: 'stretch' }}>
      <T v="bodyMed" color={fg2}>
        {isCounted
          ? `${lastOf(h)}: ${h.done} of ${h.reps} reps${failed ? '' : ' ✓'}`
          : failed
            ? `${lastOf(h)}: let go at ${h.failedAtS} s${h.reps > 1 ? ` on rep ${h.done + 1}` : ''}`
            : `${lastOf(h)}: ${h.reps > 1 ? `all ${h.reps} held` : 'held'} ✓`}
      </T>
      {open ? (
        <FixEditor
          set={h}
          dark={dark}
          onDone={(x) => {
            setOpen(false);
            if (x) onFixed(x);
          }}
        />
      ) : (
        <Press onPress={() => setOpen(true)} style={[s.fixBtn, { borderColor: dark ? 'rgba(255,255,255,0.3)' : colors.line2 }]}>
          <T v="smallMed" color={dark ? '#fff' : colors.navy}>
            {failed ? 'Change how it went' : isCounted ? 'Did fewer reps?' : 'Let go early?'}
          </T>
        </Press>
      )}
    </View>
  );
}

/** Set how far a set got: reps done in full, and (timed) when the next one stopped. */
export function FixEditor({ set: h, dark, onDone }: { set: TrainingSet; dark?: boolean; onDone: (h: TrainingSet | null) => void }) {
  const isCounted = h.onS == null;
  const [done, setDone] = React.useState(short(h) ? h.done : Math.max(0, h.reps - 1));
  const [at, setAt] = React.useState(h.failedAtS ?? Math.max(1, Math.round((h.onS ?? 2) / 2)));
  const fg2 = dark ? colors.textOnDark2 : colors.text3;
  const save = (full: boolean) => onDone(correctSet(h.id, full ? { done: h.reps, failedAtS: null } : { done, failedAtS: isCounted ? null : at }));
  return (
    <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
      {isCounted || h.reps > 1 ? (
        <>
          <T v="caption" color={fg2}>
            {isCounted ? 'REPS DONE' : 'REPS HELD TO THE END'}
          </T>
          <Stepper value={done} onChange={setDone} step={1} big={1} min={0} max={h.reps - 1} format={(n) => `${n} of ${h.reps}`} dark={dark} />
        </>
      ) : null}
      {!isCounted ? (
        <>
          <T v="caption" color={fg2}>
            {`LET GO${h.reps > 1 ? ` OF REP ${done + 1}` : ''} AFTER`}
          </T>
          <Stepper value={at} onChange={setAt} step={1} big={5} min={0} max={h.onS ?? 0} format={(n) => `${n} s`} dark={dark} ruler={{ major: 5, px: 16 }} />
        </>
      ) : null}
      <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
        <Press onPress={() => save(false)} style={[s.fixBtn, { backgroundColor: colors.danger, borderColor: colors.danger }]}>
          <T v="smallMed" color="#fff">
            Save
          </T>
        </Press>
        {short(h) ? (
          <Press onPress={() => save(true)} style={[s.fixBtn, { borderColor: dark ? 'rgba(255,255,255,0.3)' : colors.line2 }]}>
            <T v="smallMed" color={dark ? '#fff' : colors.navy}>
              {isCounted ? 'All of them after all' : 'Held it after all'}
            </T>
          </Press>
        ) : null}
        <Press onPress={() => onDone(null)} style={[s.fixBtn, { borderColor: dark ? 'rgba(255,255,255,0.3)' : colors.line2 }]}>
          <T v="smallMed" color={dark ? '#fff' : colors.navy}>
            Cancel
          </T>
        </Press>
      </View>
    </View>
  );
}


const s = StyleSheet.create({
  fixBtn: { height: 40, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  setRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
});
