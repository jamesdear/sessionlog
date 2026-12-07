/* eslint-disable react-hooks/refs -- the run lives in a ref that the clock mutates and render() redraws from, as in TrainingTimerScreen */
import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import React, { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Empty, Press, T } from '../../components/ui';
import { alert } from '../../lib/alert';
import { logSet, useTrainingSets, type TrainingSet } from '../../store/training';
import { colors, fonts, radius, space } from '../../theme';
import { findSession } from '../components/SessionHeader';
import { useOurSessions } from '../data';
import { clearAlerts, prepareAlerts, scheduleAlerts } from '../hangboard/alerts';
import { BoardDiagram, hasDiagram } from '../hangboard/BoardDiagram';
import { edgeHold, gripLabel, GRIPS, suggestHold, type GripId } from '../hangboard/boards';
import { cue } from '../hangboard/sounds';
import { Stepper } from '../hangboard/Stepper';
import type { ScreenProps } from '../nav';
import { placeOf } from '../places';
import { KitFor } from '../training/AddKit';
import { ChipRow } from '../training/ChipRow';
import { type Exercise, loadHint, loadRange, loadRuler, loadText, stopWord } from '../training/exercises';
import { asWorkout, type FreeHands, type FreeSetup } from '../training/free';
import { short } from '../training/join';
import { byDepth, canAddPositions, positionsOf, type Equipment, type Position } from '../training/kit';
import { PositionChips } from '../training/PositionChips';
import { FinishedRow, FixSet } from '../training/SetFix';
import { allExercises, itemsFor, kitAt, lastSetOf, pickItem, placeKey, useTraining } from '../training/store';
import { PICKUP_START_KG, SWITCH_S, type Alert, type Hand } from '../training/workouts';

/**
 * Just train: an exercise at a time, with no workout behind it. Choose it and go: a count-in,
 * then the set (held to a time, held until you let go, or reps you count), then a rest that
 * counts down to the time you set (or up, if you didn't). Go again, change to something else,
 * or finish. Every set is logged as it ends and can be corrected in the rest after it; at the
 * end the lot can be saved as a workout to do again.
 *
 * The clock is wall time, and away from the app what's next is a notification (as the timer).
 */

const stamp = () => Date.now();
const READY_S = 5;
const clockText = (s: number) => (s >= 60 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : String(Math.floor(s)));
const restText = (v: number) => (v >= 60 ? `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}` : `${v} s`);

type Stage = 'setup' | 'ready' | 'work' | 'rest' | 'done';
type Run = {
  stage: Stage;
  /** When the stage began. */
  t0: number;
  /** The hand the next (or current) set is done with. */
  hand: Hand;
  /** The load the current set is done with. */
  setLoad: number;
  ids: string[];
  ticked: string;
  /** The rest's end has been sounded. */
  rang: boolean;
};

const ADD = '+add';

export default function TrainingFreeScreen({ route: { params }, navigation }: ScreenProps<'TrainingFree'>) {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const views = useOurSessions();
  const v = findSession(views, params.sessionId);
  const prefs = useTraining();
  const history = useTrainingSets((s) => s.items);
  const pk = v ? placeKey(placeOf(v)) : 'other';
  const kit = kitAt(prefs, pk);
  // every exercise: those with kit here first; one without asks what it's on, and adds it
  const usable = useMemo(() => allExercises(prefs), [prefs]);
  const [another, setAnother] = useState(false);
  const sessionId = v?.session?.id ?? params.sessionId;

  // ── what's being done ──
  const [su, setSu] = useState<FreeSetup | null>(() => params.preset ?? null);
  const [pick, setPick] = useState<Position | null>(null);
  const ex: Exercise | null = usable.find((e) => e.id === su?.exerciseId) ?? null;
  const items = ex ? itemsFor(kit, ex, pk) : [];
  const item: Equipment | null = items.find((e) => e.id === su?.itemId) ?? (ex ? pickItem(items, history, null, null, ex.id, prefs.lastItem[pk]) : null);
  const positions = item ? positionsOf(item) : [];
  const last = ex && item ? lastSetOf(history, null, null, item.id, ex.id) : null;
  const pos: Position | null =
    (pick && positions.some((p) => p.id === pick.id)) || (pick && item && byDepth(item))
      ? pick
      : (positions.find((p) => p.id === su?.positionId) ??
        (item && byDepth(item) && su?.depthMm != null ? (item.positions ?? []).find((p) => p.mm === su.depthMm) ?? edgeHold(su.depthMm) : null) ??
        (positions.length ? suggestHold(positions, { mm: item && byDepth(item) ? (last?.depthMm ?? 20) : null, grip: su?.grip ?? '' }, last?.positionId) : null));

  const choose = (e: Exercise) => {
    const its = itemsFor(kit, e, pk);
    const it = pickItem(its, history, null, null, e.id, prefs.lastItem[pk]);
    const l = it ? lastSetOf(history, null, null, it.id, e.id) : null;
    const timed = e.measure === 'time' || (e.measure === 'either' && l?.onS != null);
    setPick(null);
    setAnother(false);
    setSu({
      exerciseId: e.id,
      itemId: it?.id ?? null,
      positionId: l?.positionId ?? null,
      depthMm: l?.depthMm ?? null,
      grip: e.grip ? ((GRIPS.find((g) => g.label === l?.grip)?.id ?? 'half') as GripId) : null,
      hands: e.oneHand && l && l.hand !== 'both' ? 'alt' : 'both',
      timed,
      onS: l?.onS ?? 10,
      reps: l?.onS == null ? (l?.reps ?? 5) : 5,
      restS: timed ? 180 : 120,
      switchS: SWITCH_S,
      loadKg: l ? l.loadKg : e.id === 'pickup' ? PICKUP_START_KG : 0,
    });
  };
  const change = (patch: Partial<FreeSetup>) => setSu((x) => (x ? { ...x, ...patch } : x));

  // ── the clock ──
  const [clock, render] = useReducer((_: number, t: number) => t, 0);
  const run = useRef<Run>({ stage: 'setup', t0: 0, hand: 'both', setLoad: 0, ids: [], ticked: '', rang: false });
  const r = run.current;
  const ctx = useRef({ su, ex, item, pos, sessionId, prefs, pk });
  ctx.current = { su, ex, item, pos, sessionId, prefs, pk };

  const firstHand = (h: FreeHands): Hand => (h === 'alt' ? 'left' : h);
  /** The rest now: in turn, after the left hand's set it's the switch (the next hand is the right). */
  const restNow = (su: FreeSetup) => (su.hands === 'alt' && run.current.hand === 'right' ? su.switchS : su.restS);
  const log = (done: number, onS: number | null, failedAtS: number | null) => {
    const { su, ex, item, pos, sessionId, prefs, pk } = ctx.current;
    if (!su || !ex || !item) return;
    const t = logSet({
      sessionId,
      ts: r.t0,
      workoutId: null,
      workoutName: null,
      blockId: null,
      blockName: null,
      exerciseId: ex.id,
      exerciseName: ex.name,
      grip: ex.grip && su.grip ? gripLabel(su.grip) : null,
      equipmentId: item.id,
      equipmentName: item.name,
      equipmentTypeId: item.typeId,
      positionId: pos?.id ?? null,
      positionName: pos?.name ?? null,
      depthMm: pos?.mm ?? null,
      hand: r.hand,
      loadKg: ex.load === 'body' ? 0 : r.setLoad,
      loadMode: ex.load,
      bodyweightKg: ex.load === 'body±' ? (prefs.bodyweight?.kg ?? null) : null,
      reps: su.timed ? 1 : su.reps,
      onS,
      offS: su.timed ? 0 : null,
      done,
      failedAtS,
      notes: null,
    });
    r.ids.push(t.id);
    if (item.typeId !== 'none') prefs.setLastItem(pk, item.id);
  };
  const toRest = (at: number) => {
    cue.stop();
    r.stage = 'rest';
    r.t0 = at;
    r.rang = false;
    if (ctx.current.su?.hands === 'alt') r.hand = r.hand === 'left' ? 'right' : 'left';
  };
  const toWork = (at: number) => {
    cue.go();
    r.stage = 'work';
    r.t0 = at;
    r.setLoad = ctx.current.su?.loadKg ?? 0;
  };

  useEffect(() => {
    cue.warm();
    void prepareAlerts();
    const tick = () => {
      const { su } = ctx.current;
      const now = Date.now();
      if (!su) return;
      if (r.stage === 'ready') {
        const left = r.t0 + READY_S * 1000 - now;
        const sec = Math.ceil(left / 1000);
        if (sec <= 3 && sec > 0 && r.ticked !== `r${sec}`) {
          r.ticked = `r${sec}`;
          cue.tick();
        }
        if (left <= 0) toWork(r.t0 + READY_S * 1000);
      } else if (r.stage === 'work' && su.timed && su.onS != null) {
        const end = r.t0 + su.onS * 1000;
        if (now >= end) {
          log(1, su.onS, null);
          toRest(end);
        }
      } else if (r.stage === 'rest' && restNow(su) != null && !r.rang) {
        const left = r.t0 + restNow(su)! * 1000 - now;
        const sec = Math.ceil(left / 1000);
        if (sec <= 3 && sec > 0 && r.ticked !== `s${sec}`) {
          r.ticked = `s${sec}`;
          cue.tick();
        }
        if (left <= 0) {
          r.rang = true;
          cue.go();
        }
      }
      if (r.stage === 'ready' || r.stage === 'work' || r.stage === 'rest') render(now);
    };
    const id = setInterval(tick, 100);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        clearAlerts();
        tick();
        return;
      }
      const { su, ex, item, pos } = ctx.current;
      if (!su || !ex) return;
      const where = [pos?.name ?? item?.name, loadText(su.loadKg, ex.load)].filter(Boolean).join(' · ');
      const word = (ex.word?.one ?? 'go').toUpperCase();
      const side = r.hand !== 'both' ? ` · ${r.hand.toUpperCase()} HAND` : '';
      const out: Alert[] = [];
      if (r.stage === 'ready') {
        const go = r.t0 + READY_S * 1000;
        out.push({ at: go, title: su.timed ? `${word}${su.onS != null ? ` ${su.onS} s` : ''}${side}` : `GO · ${su.reps} reps${side}`, body: where });
        if (su.timed && su.onS != null) out.push({ at: go + su.onS * 1000, title: `${stopWord(ex)} · rest`, body: `${ex.name}: held ${su.onS} s` });
      } else if (r.stage === 'work' && su.timed && su.onS != null) {
        out.push({ at: r.t0 + su.onS * 1000, title: `${stopWord(ex)} · rest`, body: `${ex.name}: held ${su.onS} s` });
      } else if (r.stage === 'rest' && restNow(su) != null && !r.rang) {
        out.push({ at: r.t0 + restNow(su)! * 1000, title: r.hand === 'right' && su.hands === 'alt' ? 'Right hand now' : 'Rest’s up', body: `Next: ${ex.name}${side ? `, ${r.hand} hand` : ''} · ${where}` });
      }
      if (out.length) void scheduleAlerts(out);
    });
    return () => {
      clearInterval(id);
      sub.remove();
      clearAlerts();
      cue.release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one clock for the screen's life; it reads the latest through ctx
  }, []);

  // leaving part-way through a set: ask (sets already done are saved either way)
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        const st = run.current.stage;
        if (st !== 'ready' && st !== 'work') return;
        e.preventDefault();
        alert('Stop this set?', 'It won’t be logged. Sets you’ve done are saved.', [
          { text: 'Keep going', style: 'cancel' },
          {
            text: 'Stop',
            style: 'destructive',
            onPress: () => {
              run.current.stage = 'done';
              navigation.dispatch(e.data.action);
            },
          },
        ]);
      }),
    [navigation],
  );

  const sets = history.filter((t) => r.ids.includes(t.id));

  if (!v) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
        <Empty icon="barbell-outline" title="This session is gone" action={<Button label="Back" onPress={navigation.goBack} />} />
      </View>
    );
  }

  const go = () => {
    if (!su || !ex || !item) return;
    // one hand, or both: that one; in turn: carry on from where the last set left off
    if (su.hands !== 'alt' || r.hand === 'both') r.hand = firstHand(su.hands);
    r.ticked = '';
    if (su.timed) {
      r.stage = 'ready';
      r.t0 = Date.now();
    } else toWork(Date.now());
    render(stamp());
  };
  const letGo = () => {
    if (!su) return;
    const held = Math.round((Date.now() - r.t0) / 100) / 10;
    if (su.onS == null) log(1, held, null);
    else log(0, su.onS, Math.min(su.onS, held));
    toRest(Date.now());
    render(stamp());
  };
  const setDone = () => {
    if (!su) return;
    log(su.reps, null, null);
    toRest(Date.now());
    render(stamp());
  };
  const cancelSet = () => {
    r.stage = r.ids.length ? 'rest' : 'setup';
    r.t0 = Date.now();
    r.rang = true;
    render(stamp());
  };
  const toSetup = () => {
    r.stage = 'setup';
    render(stamp());
  };
  const finish = () => {
    if (!r.ids.length) return navigation.goBack();
    r.stage = 'done';
    render(stamp());
  };
  const saveAsWorkout = () => {
    const d = new Date();
    const w = asWorkout(sets, `My session ${d.getDate()}/${d.getMonth() + 1}`, allExercises(prefs));
    if (w) navigation.navigate('TrainingWorkout', { draft: w });
  };

  // ── done ──
  if (r.stage === 'done') {
    const full = sets.filter((h) => !short(h)).length;
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.xl }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }}>
          <Ionicons name="checkmark-circle" size={56} color={colors.send} style={{ alignSelf: 'center' }} />
          <T v="h1" style={{ textAlign: 'center' }}>
            Done
          </T>
          <T v="body" color={colors.text2} style={{ textAlign: 'center' }}>
            {`${full} of ${sets.length} sets completed. They’re saved in the session.`}
          </T>
          <T v="small" color={colors.text3} style={{ textAlign: 'center' }}>
            Tap a set to change how it went.
          </T>
          <Card style={{ paddingVertical: space.xs }}>
            {sets.map((h, i) => (
              <FinishedRow key={h.id} h={h} last={i === sets.length - 1} onFixed={() => render(stamp())} />
            ))}
          </Card>
          <Button label="Save as a workout" icon="bookmark-outline" tone="ghost" onPress={saveAsWorkout} />
          <T v="small" color={colors.text3} style={{ textAlign: 'center' }}>
            To do the same again another day: the sets, rests and loads you did, as a workout you can name and change.
          </T>
          <Button label="Back to the session" onPress={navigation.goBack} />
        </ScrollView>
      </View>
    );
  }

  // ── choosing what to do ──
  if (r.stage === 'setup' || !su || !ex || !item) {
    const range = ex ? loadRange(ex.load) : { min: 0, max: 0 };
    const diagram = item?.boardId && hasDiagram(item.boardId) && item.boardId !== 'edges' ? item.boardId : null;
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={[s.top, { paddingTop: insets.top + space.sm }]}>
          <Press onPress={r.ids.length ? finish : navigation.goBack} borderless accessibilityRole="button" accessibilityLabel="Close" style={s.iconBtn}>
            <Ionicons name="close" size={26} color={colors.text} />
          </Press>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <T v="bodyMed">Just train</T>
            <T v="small" color={colors.text3}>
              {r.ids.length ? `${r.ids.length} ${r.ids.length === 1 ? 'set' : 'sets'} so far` : 'One exercise at a time'}
            </T>
          </View>
          <View style={s.iconBtn} />
        </View>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }} keyboardShouldPersistTaps="handled">
          {(
            <Card style={{ gap: space.sm }}>
              <ChipRow label="Exercise" swipe options={usable.map((e) => ({ id: e.id, label: e.name }))} value={ex?.id} onChange={(id) => choose(usable.find((e) => e.id === id)!)} />
              {ex && su && (!item || another) ? (
                <KitFor
                  key={ex.id}
                  types={ex.equipmentTypes}
                  place={pk}
                  kit={kit}
                  title={item ? `${ex.name}: what else are you using?` : `${ex.name}: what are you using?`}
                  onCancel={item ? () => setAnother(false) : undefined}
                  onAdded={(e) => {
                    setAnother(false);
                    setPick(null);
                    change({ itemId: e.id, positionId: null });
                  }}
                />
              ) : null}
              {ex && item && su && !another ? (
                <>
                  {ex.equipmentTypes.some((t) => t !== 'none') ? (
                    <ChipRow
                      label="On"
                      options={[...items.map((e) => ({ id: e.id, label: e.name })), { id: ADD, label: '+ Add another' }]}
                      value={item.id}
                      onChange={(id) => {
                        if (id === ADD) return setAnother(true);
                        setPick(null);
                        change({ itemId: id, positionId: null });
                      }}
                    />
                  ) : null}
                  {ex.grip ? <ChipRow label="Grip" swipe options={GRIPS} value={su.grip} onChange={(grip) => change({ grip })} /> : null}
                  {diagram ? <BoardDiagram board={diagram} selected={pos?.id} mm={pos?.mm} width={Math.min(screenW - 4 * space.lg, 520)} onPick={(id) => setPick(positions.find((p) => p.id === id) ?? null)} /> : null}
                  {positions.length || canAddPositions(item) ? (
                    <PositionChips
                      item={item}
                      selected={pos?.id}
                      onPick={(p, it) => {
                        setPick(p);
                        if (it.id !== item.id) change({ itemId: it.id });
                      }}
                    />
                  ) : null}
                  {ex.oneHand ? (
                    <ChipRow
                      label="Hands"
                      options={[
                        { id: 'both', label: 'Both' },
                        { id: 'alt', label: 'Left, right in turn' },
                        { id: 'left', label: 'Left' },
                        { id: 'right', label: 'Right' },
                      ]}
                      value={su.hands}
                      onChange={(hands: FreeHands) => {
                        change({ hands });
                        r.hand = firstHand(hands);
                      }}
                    />
                  ) : null}
                  {ex.measure === 'either' ? (
                    <ChipRow
                      label="Counted or timed"
                      options={[
                        { id: 'counted', label: 'Count reps' },
                        { id: 'timed', label: 'Time a hold' },
                      ]}
                      value={su.timed ? 'timed' : 'counted'}
                      onChange={(id) => change({ timed: id === 'timed' })}
                    />
                  ) : null}
                  {su.timed ? (
                    <>
                      <ChipRow
                        label={`How long${ex.word ? ` each ${ex.word.one}` : ''}`}
                        options={[
                          { id: 'set', label: 'A set time' },
                          { id: 'open', label: `Until I ${stopWord(ex).toLowerCase()}` },
                        ]}
                        value={su.onS == null ? 'open' : 'set'}
                        onChange={(id) => change({ onS: id === 'open' ? null : (last?.onS ?? 10) })}
                      />
                      {su.onS != null ? <Stepper label="Hold for" value={su.onS} onChange={(onS) => change({ onS })} min={1} max={600} big={5} format={(x) => `${x} s`} ruler={{ major: 10 }} /> : null}
                    </>
                  ) : (
                    <Stepper label="Reps" value={su.reps} onChange={(reps) => change({ reps })} min={1} max={100} big={5} />
                  )}
                  <ChipRow
                    label="Rest after each set"
                    options={[
                      { id: 'set', label: 'Count down' },
                      { id: 'open', label: 'Count up' },
                    ]}
                    value={su.restS == null ? 'open' : 'set'}
                    onChange={(id) => change({ restS: id === 'open' ? null : su.timed ? 180 : 120 })}
                  />
                  {su.restS != null ? (
                    <Stepper label={su.hands === 'alt' ? 'Rest after both hands' : 'Rest'} value={su.restS} onChange={(restS) => change({ restS })} step={15} big={60} min={15} max={900} format={restText} ruler={{ major: 60, px: 16, mark: (x) => `${x / 60}m` }} />
                  ) : null}
                  {su.hands === 'alt' ? (
                    <Stepper label="Rest between hands" value={su.switchS} onChange={(switchS) => change({ switchS })} step={5} big={30} min={0} max={600} format={restText} ruler={{ major: 30, px: 12 }} />
                  ) : null}
                </>
              ) : null}
            </Card>
          )}
          {ex && item && su && ex.load !== 'body' ? (
            <Card style={{ gap: space.xs }}>
              <T v="caption" color={colors.text3}>
                LOAD
              </T>
              <Stepper value={su.loadKg} onChange={(loadKg) => change({ loadKg })} step={0.5} big={5} min={range.min} max={range.max} format={(x) => loadText(x, ex.load)} size="lg" ruler={loadRuler(ex.load)} />
              <T v="small" color={colors.text3} style={{ textAlign: 'center' }}>
                {loadHint(ex.load, item.typeId)}
              </T>
              {last ? (
                <T v="small" color={colors.text2} style={{ textAlign: 'center' }}>
                  {`Last time (${new Date(last.ts).getDate()}/${new Date(last.ts).getMonth() + 1}): ${[loadText(last.loadKg, last.loadMode), last.positionName].filter(Boolean).join(' on ')}`}
                </T>
              ) : null}
            </Card>
          ) : null}
          <Button label="Go" icon="play" tone="send" onPress={go} disabled={!ex || !item} />
          {r.ids.length ? (
            <Press onPress={finish} style={s.link}>
              <T v="smallMed" color={colors.text3}>
                Finish
              </T>
            </Press>
          ) : null}
        </ScrollView>
      </View>
    );
  }

  // ── running: count-in, the set, the rest ──
  const now = clock; // every move between stages redraws with its time (render(stamp()))
  const since = Math.max(0, (now - r.t0) / 1000);
  const working = r.stage === 'work';
  const counting = working && !su.timed;
  const bg = working ? colors.send : r.stage === 'ready' ? colors.blue : colors.navy;
  const fg = working ? colors.navy : '#fff';
  const fg2 = working ? colors.navy3 : colors.textOnDark2;
  const side = r.hand !== 'both' ? ` · ${r.hand.toUpperCase()} HAND` : '';
  const word = (ex.word?.one ?? 'hold').toUpperCase();
  const rest = restNow(su);
  const restLeft = rest != null ? rest - since : null;
  const over = restLeft != null && restLeft <= 0;
  const big =
    r.stage === 'ready'
      ? String(Math.max(1, Math.ceil(READY_S - since)))
      : counting
        ? String(su.reps)
        : working
          ? su.onS != null
            ? clockText(Math.max(0, Math.ceil(su.onS - since)))
            : since < 60
              ? since.toFixed(1)
              : clockText(since)
          : restLeft != null && !over
            ? clockText(Math.ceil(restLeft))
            : `${over ? '+' : ''}${clockText(over ? -restLeft! : since)}`;
  const label =
    r.stage === 'ready'
      ? `GET READY${side}`
      : counting
        ? `GO${side}`
        : working
          ? `${word}${side}`
          : over
            ? 'REST’S UP'
            : restLeft != null
              ? 'REST'
              : 'RESTING';
  const under =
    r.stage === 'ready'
      ? su.timed
        ? su.onS != null
          ? `then ${word.toLowerCase()} ${su.onS} s`
          : `then ${word.toLowerCase()} until you ${stopWord(ex).toLowerCase()}`
        : null
      : counting
        ? 'reps, at your own pace'
        : working
          ? su.onS != null
            ? `held ${Math.min(su.onS, Math.floor(since))} s of ${su.onS} s`
            : 'seconds held'
          : `next: ${su.timed ? (su.onS != null ? `${word.toLowerCase()} ${su.onS} s` : `${word.toLowerCase()} until you ${stopWord(ex).toLowerCase()}`) : `${su.reps} reps`}${r.hand !== 'both' ? `, ${r.hand} hand` : ''}`;
  const lastSet: TrainingSet | undefined = sets[sets.length - 1];
  const range = loadRange(ex.load);
  const diagram = item.boardId && hasDiagram(item.boardId) ? item.boardId : null;

  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      <View style={[s.top, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={r.stage === 'rest' ? finish : cancelSet} borderless accessibilityRole="button" accessibilityLabel={r.stage === 'rest' ? 'Finish' : 'Stop this set'} style={s.iconBtn}>
          <Ionicons name="close" size={26} color={fg} />
        </Press>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <T v="small" color={fg2}>
            Just train
          </T>
          <T v="smallMed" color={fg}>
            {`Set ${r.ids.length + (r.stage === 'rest' ? 0 : 1)}${r.stage === 'rest' ? ' done' : ''}`}
          </T>
        </View>
        <View style={s.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={[s.running, { paddingBottom: insets.bottom + space.lg }]}>
        <View style={{ alignItems: 'center' }}>
          <T v="h2" color={fg2} style={{ letterSpacing: 2 }}>
            {label}
          </T>
          <Text style={[s.clock, { color: over && r.stage === 'rest' ? colors.flash : fg }]} adjustsFontSizeToFit numberOfLines={1}>
            {big}
          </Text>
          {under ? (
            <T v="h3" color={fg2} style={{ marginTop: -space.sm, marginBottom: space.md }}>
              {under}
            </T>
          ) : null}
          {diagram && pos && r.stage !== 'rest' ? (
            <View style={{ marginBottom: space.sm }}>
              <BoardDiagram board={diagram} selected={pos.id} mm={pos.mm} width={Math.min(screenW - 2 * space.lg, 420)} dark lit={working ? colors.navy : colors.flash} />
            </View>
          ) : null}
          <T v="h2" color={fg} style={{ textAlign: 'center' }}>
            {[pos?.name ?? (item.typeId !== 'none' ? item.name : null), loadText(r.stage === 'work' ? r.setLoad : su.loadKg, ex.load)].filter(Boolean).join(' · ')}
          </T>
          <T v="body" color={fg2} style={{ textAlign: 'center' }}>
            {ex.grip && su.grip ? `${ex.name} · ${gripLabel(su.grip)}` : ex.name}
          </T>
        </View>

        {r.stage === 'rest' ? (
          <View style={{ alignItems: 'center', gap: space.sm }}>
            {lastSet ? <FixSet set={lastSet} onFixed={() => render(stamp())} dark /> : null}
            {ex.load !== 'body' ? (
              <>
                <T v="caption" color={colors.textOnDark2}>
                  LOAD FOR THE NEXT SET
                </T>
                <Stepper value={su.loadKg} onChange={(loadKg) => change({ loadKg })} step={0.5} big={5} min={range.min} max={range.max} format={(x) => loadText(x, ex.load)} dark size="lg" ruler={loadRuler(ex.load)} />
              </>
            ) : null}
          </View>
        ) : null}

        <View style={s.controls}>
          {r.stage === 'rest' ? (
            <>
              <Press onPress={go} style={[s.letGo, { backgroundColor: colors.send }]} ripple="rgba(255,255,255,0.25)">
                <Ionicons name="play" size={22} color={colors.navy} />
                <T v="h2" color={colors.navy} style={{ marginLeft: space.sm }}>
                  {r.hand !== 'both' && su.hands === 'alt' ? `Go again · ${r.hand} hand` : 'Go again'}
                </T>
              </Press>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <Press onPress={toSetup} style={[s.ctrl, { borderColor: 'rgba(255,255,255,0.3)' }]}>
                  <Ionicons name="swap-horizontal" size={20} color="#fff" />
                  <T v="bodyMed" color="#fff" style={{ marginLeft: space.xs }}>
                    Change
                  </T>
                </Press>
                <Press onPress={finish} style={[s.ctrl, { borderColor: 'rgba(255,255,255,0.3)' }]}>
                  <Ionicons name="flag-outline" size={20} color="#fff" />
                  <T v="bodyMed" color="#fff" style={{ marginLeft: space.xs }}>
                    Finish
                  </T>
                </Press>
              </View>
            </>
          ) : counting ? (
            <Press onPress={setDone} style={[s.letGo, { backgroundColor: colors.navy }]} ripple="rgba(255,255,255,0.25)">
              <Ionicons name="checkmark" size={24} color="#fff" />
              <T v="h2" color="#fff" style={{ marginLeft: space.sm }}>
                Set done
              </T>
            </Press>
          ) : working ? (
            <Press onPress={letGo} style={s.letGo} ripple="rgba(255,255,255,0.25)">
              <Ionicons name="hand-left-outline" size={22} color="#fff" />
              <T v="h2" color="#fff" style={{ marginLeft: space.sm }}>
                {stopWord(ex)}
              </T>
            </Press>
          ) : (
            <Press onPress={() => (toWork(Date.now()), render(stamp()))} style={[s.ctrl, { borderColor: 'rgba(255,255,255,0.3)', flex: 0 }]}>
              <Ionicons name="play-skip-forward" size={20} color="#fff" />
              <T v="bodyMed" color="#fff" style={{ marginLeft: space.xs }}>
                Start now
              </T>
            </Press>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingBottom: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  link: { alignItems: 'center', paddingVertical: space.md },
  running: { flexGrow: 1, justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: space.xl, gap: space.lg },
  clock: { fontFamily: fonts.condBold, fontSize: 168, lineHeight: 184, fontVariant: ['tabular-nums'] },
  controls: { gap: space.md },
  letGo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 64, borderRadius: radius.lg, backgroundColor: colors.danger },
  ctrl: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 52, borderRadius: radius.lg, borderWidth: 1 },
});
