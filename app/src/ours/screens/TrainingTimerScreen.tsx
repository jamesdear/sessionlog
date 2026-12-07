/* eslint-disable react-hooks/refs -- the run lives in refs that the clock mutates and render() redraws from: one source of truth for the 100 ms loop, event handlers and the screen */
import { Ionicons } from '@expo/vector-icons';
import { useKeepAwake } from 'expo-keep-awake';
import React, { useEffect, useMemo, useReducer, useRef } from 'react';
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
import { gripLabel, suggestHold } from '../hangboard/boards';
import { cue } from '../hangboard/sounds';
import { Stepper } from '../hangboard/Stepper';
import type { ScreenProps } from '../nav';
import { placeOf } from '../places';
import { type Exercise, loadHint, loadRange, loadRuler, loadText, stopWord } from '../training/exercises';
import { short } from '../training/join';
import { byDepth, canAddPositions, positionsOf, type Equipment, type Position } from '../training/kit';
import { PositionChips } from '../training/PositionChips';
import { FinishedRow, FixSet } from '../training/SetFix';
import { exerciseOf, findWorkout, itemsFor, kitAt, lastSetOf, pickItem, placeKey, useTraining } from '../training/store';
import { afterSet, alertsAhead, blockShape, counted, minutes, phases, type Phase } from '../training/workouts';

/**
 * Running a workout: any exercise, on the kit here. The clock is wall time (each phase ends
 * `dur` after it began, not after so many ticks), so a slow frame never stretches a hang. Each
 * block opens on a screen to choose the item, position and load, and runs on its own from the
 * count-in to the last set. A timed set is logged when its last rep ends, or when you stop
 * early; a counted set has no clock and waits for "Set done". A set can be corrected in the
 * rest after it, or at the end.
 *
 * Leaving the app doesn't stop the clock: what's coming is scheduled as notifications
 * (hangboard/alerts.ts), and coming back catches the timer up (logging the sets done meanwhile).
 */

const stamp = () => Date.now();

type Setup = { item: Equipment; pos: Position | null; loadKg: number };
type Run = {
  i: number;
  /** When phase i began (moved on by pauses). */
  t0: number;
  paused: number | null;
  /** The last count-in tick played, as `phase:second`. */
  ticked: string;
  /** The current set: when it began, and the load it's done with. */
  setTs: number;
  setLoad: number;
  finished: boolean;
};

/** "Hang", "Lift", "Rep": one go, capitalised. */
const goWord = (ex: Exercise, isCounted: boolean) => (isCounted ? 'Rep' : (ex.word?.one ?? 'hold').replace(/^./, (c) => c.toUpperCase()));

export default function TrainingTimerScreen({ route: { params }, navigation }: ScreenProps<'TrainingTimer'>) {
  useKeepAwake();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();
  const views = useOurSessions();
  const v = findSession(views, params.sessionId);
  const prefs = useTraining();
  const history = useTrainingSets((s) => s.items);
  const w = useMemo(() => findWorkout(prefs, params.workoutId), [prefs, params.workoutId]);
  const ps = useMemo(() => (w ? phases(w) : []), [w]);
  const pk = v ? placeKey(placeOf(v)) : 'other';
  const kit = kitAt(prefs, pk);
  const exOf = (block: number) => exerciseOf(prefs, w!.blocks[block].exerciseId);

  // the time of the last redraw: the clock face reads this, not Date.now()
  const [clock, render] = useReducer((_: number, t: number) => t, 0);
  const run = useRef<Run>({ i: 0, t0: 0, paused: null, ticked: '', setTs: 0, setLoad: 0, finished: false });
  const setups = useRef<Record<number, Setup>>({});
  const logged = useRef<TrainingSet[]>([]);
  const controls = useRef<{ enter: (j: number, at: number) => void; end: (at: number, failedAt?: number) => void } | null>(null);
  // the latest of everything the clock needs, without restarting it
  const ctx = useRef({ ps, w, prefs, sessionId: v?.session?.id ?? params.sessionId, pk });
  ctx.current = { ps, w, prefs, sessionId: v?.session?.id ?? params.sessionId, pk };

  /** The item, position and load a block starts with: as it was last done here, else suggested. */
  const setupOf = (block: number): Setup | null => {
    if (setups.current[block]) return setups.current[block];
    const b = w?.blocks[block];
    if (!b) return null;
    const items = itemsFor(kit, exOf(block), pk);
    const item = pickItem(items, history, w!.id, b.id, b.exerciseId, prefs.lastItem[pk]);
    if (!item) return null;
    return (setups.current[block] = setupOn(block, item));
  };
  const setupOn = (block: number, item: Equipment): Setup => {
    const b = w!.blocks[block];
    const last = lastSetOf(history, w!.id, b.id, item.id);
    const positions = positionsOf(item);
    // the depth meant only steers an item that goes by depth (else the nearest known depth wins, e.g. a 10 mm pocket)
    const pos = positions.length ? suggestHold(positions, { mm: byDepth(item) ? (b.depthMm ?? null) : null, grip: b.grip ?? '' }, last?.positionId) : null;
    return { item, pos, loadKg: last ? last.loadKg : b.startLoadKg };
  };

  // ── the clock ──
  useEffect(() => {
    cue.warm();
    void prepareAlerts();
    const log = (p: Phase, done: number, failedAtS: number | null) => {
      const { w, prefs, sessionId, pk } = ctx.current;
      const b = w!.blocks[p.block];
      const t = b.targets[p.set];
      const su = setups.current[p.block];
      if (!su) return;
      const ex = exerciseOf(prefs, b.exerciseId);
      logged.current.push(
        logSet({
          sessionId,
          ts: run.current.setTs,
          workoutId: w!.id,
          workoutName: w!.name,
          blockId: b.id,
          blockName: b.name,
          exerciseId: ex.id,
          exerciseName: ex.name,
          grip: ex.grip && b.grip ? gripLabel(b.grip) : null,
          equipmentId: su.item.id,
          equipmentName: su.item.name,
          equipmentTypeId: su.item.typeId,
          positionId: su.pos?.id ?? null,
          positionName: su.pos?.name ?? null,
          depthMm: su.pos?.mm ?? null,
          hand: p.hand,
          loadKg: ex.load === 'body' ? 0 : run.current.setLoad,
          loadMode: ex.load,
          bodyweightKg: ex.load === 'body±' ? (prefs.bodyweight?.kg ?? null) : null,
          reps: t.reps,
          onS: t.onS,
          offS: t.onS == null ? null : t.offS,
          done,
          failedAtS,
          notes: null,
        }),
      );
      if (su.item.typeId !== 'none') prefs.setLastItem(pk, su.item.id);
    };
    const enter = (j: number, at: number) => {
      const { ps, w } = ctx.current;
      const r = run.current;
      const was = ps[r.i];
      r.i = j;
      r.t0 = at;
      const p = ps[j];
      if (!p) {
        if (was?.kind === 'work') cue.stop();
        r.finished = true;
        return;
      }
      if (p.kind === 'work') {
        cue.go();
        // a set starts on its first rep; a counted set is one phase, on its last rep
        if (p.rep === 0 || counted(w!.blocks[p.block].targets[p.set])) {
          r.setTs = at;
          r.setLoad = setups.current[p.block]?.loadKg ?? 0;
        }
      } else if (was?.kind === 'work') cue.stop();
    };
    /** Phase i is over at `at`: done in full, or stopped `failedAt` seconds in. */
    const end = (at: number, failedAt?: number) => {
      const { ps, w } = ctx.current;
      const r = run.current;
      const p = ps[r.i];
      if (p.kind === 'work') {
        const reps = w!.blocks[p.block].targets[p.set].reps;
        if (failedAt != null) {
          log(p, p.rep, failedAt);
          return enter(afterSet(ps, r.i), at);
        }
        if (p.rep === reps - 1) log(p, reps, null);
      }
      enter(r.i + 1, at);
    };
    controls.current = { enter, end };

    /** A phase with no clock, that waits for you: a block's start screen, or a counted set. */
    const waits = (p: Phase | undefined) => !!p && (p.kind === 'start' || (p.kind === 'work' && !p.dur));
    const tick = () => {
      const { ps } = ctx.current;
      const r = run.current;
      if (r.finished || r.paused != null) return;
      const from = r.i;
      for (let guard = 0; guard < 50; guard++) {
        const p = ps[r.i];
        if (!p || waits(p)) break;
        const left = r.t0 + p.dur * 1000 - Date.now();
        // 3-2-1 before a timed rep, when there's time to count
        if (ps[r.i + 1]?.kind === 'work' && ps[r.i + 1].dur && p.dur >= 5 && left > 0) {
          const sec = Math.ceil(left / 1000);
          const key = `${r.i}:${sec}`;
          if (sec <= 3 && r.ticked !== key) {
            r.ticked = key;
            cue.tick();
          }
        }
        if (left > 0) break;
        end(r.t0 + p.dur * 1000);
        if (r.finished) break;
      }
      // a phase with no clock: only re-render it when something moved
      if (r.i !== from || r.finished || !waits(ps[r.i])) render(stamp());
    };
    const id = setInterval(tick, 100);
    // away from the app the clock runs on, and notifications say what's happening
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        clearAlerts();
        tick();
        return;
      }
      const { ps, w, prefs } = ctx.current;
      const r = run.current;
      const p = ps[r.i];
      if (r.finished || r.paused != null || !p || waits(p) || !w) return;
      const where = (k: number) => {
        const su = setups.current[k];
        if (!su) return '';
        const ex = exerciseOf(prefs, w.blocks[k].exerciseId);
        return [su.pos?.name ?? su.item.name, loadText(su.loadKg, ex.load)].filter(Boolean).join(' · ');
      };
      void scheduleAlerts(alertsAhead(w, ps, r.i, r.t0 + p.dur * 1000, where, (k) => exerciseOf(prefs, w.blocks[k].exerciseId)));
    });
    return () => {
      clearInterval(id);
      sub.remove();
      clearAlerts();
      cue.release();
    };
  }, []);

  // ask before leaving a workout part-way
  useEffect(
    () =>
      navigation.addListener('beforeRemove', (e) => {
        const r = run.current;
        if (r.finished || (r.i === 0 && !logged.current.length)) return;
        e.preventDefault();
        alert('Stop this workout?', logged.current.length ? 'The sets you’ve done are saved.' : undefined, [
          { text: 'Keep going', style: 'cancel' },
          {
            text: 'Stop',
            style: 'destructive',
            onPress: () => {
              r.finished = true;
              navigation.dispatch(e.data.action);
            },
          },
        ]);
      }),
    [navigation],
  );

  if (!w || !v) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
        <Empty icon="barbell-outline" title={w ? 'This session is gone' : 'This workout is gone'} action={<Button label="Back" onPress={navigation.goBack} />} />
      </View>
    );
  }

  const r = run.current;
  const now = r.paused ?? clock;
  const p = ps[r.i];

  const fixed = (h: TrainingSet) => {
    logged.current = logged.current.map((x) => (x.id === h.id ? h : x));
    render(stamp());
  };
  if (r.finished || !p) return <Finished sets={logged.current} top={insets.top} bottom={insets.bottom} onDone={navigation.goBack} onFixed={fixed} />;

  const b = w.blocks[p.block];
  const tg = b.targets[p.set];
  const ex = exOf(p.block);
  const su = setupOf(p.block);
  const items = itemsFor(kit, ex, pk);
  const positions = su ? positionsOf(su.item) : [];
  const left = Math.max(0, r.t0 + p.dur * 1000 - now);
  const secs = Math.ceil(left / 1000);
  const working = p.kind === 'work';
  /** A counted set under way: no clock, you say when it's done. */
  const counting = working && !p.dur;
  const range = loadRange(ex.load);
  const fmtLoad = (kg: number) => loadText(kg, ex.load);
  const bg = working ? colors.send : p.kind === 'ready' ? colors.blue : p.kind === 'start' ? colors.bg : colors.navy;
  const fg = p.kind === 'start' ? colors.text : working ? colors.navy : '#fff';
  const fg2 = p.kind === 'start' ? colors.text3 : working ? colors.navy3 : colors.textOnDark2;
  const side = p.hand !== 'both' ? ` · ${p.hand.toUpperCase()} HAND` : '';
  const word = goWord(ex, counted(tg));
  const label = {
    start: '',
    ready: `GET READY${side}`,
    work: counting ? `GO${side}` : `${word.toUpperCase()}${side}`,
    rest: `REST${side}`,
    switch: `SWITCH TO ${p.hand.toUpperCase()} HAND`,
    setRest: 'NEXT SET IN',
    blockRest: 'NEXT EXERCISE IN',
  }[p.kind];
  const nextBlock = p.kind === 'blockRest' ? w.blocks[p.block + 1] : null;
  const progress = ps.slice(0, r.i).reduce((n, q) => n + q.dur, 0) + (p.dur - left / 1000);
  const total = ps.reduce((n, q) => n + q.dur, 0);
  const lastLogged = logged.current[logged.current.length - 1];
  // what the big number is counting to
  const nextWork = ps.slice(r.i + 1).find((q) => q.kind === 'work' || q.kind === 'start');
  const nextT = nextWork?.kind === 'work' ? w.blocks[nextWork.block].targets[nextWork.set] : null;
  const under = counting
    ? 'reps, at your own pace'
    : working
      ? `held ${Math.min(p.dur, Math.floor((now - r.t0) / 1000))} s of ${p.dur} s`
      : nextT && nextWork
        ? `then ${counted(nextT) ? `${nextT.reps} reps` : `${goWord(exOf(nextWork.block), false).toLowerCase()} ${nextT.onS} s`}${nextWork.hand !== 'both' ? `, ${nextWork.hand} hand` : ''}`
        : null;
  const skipLabel = { start: 'Start', ready: 'Start now', work: '', rest: 'Skip rest', switch: 'Other hand now', setRest: 'Next set now', blockRest: 'Next exercise now' }[p.kind];

  // looked up when used: on the first render the clock's effect hasn't set them yet, and the
  // start screen doesn't redraw while it waits, so a copy taken now would do nothing
  const enter = (j: number, at: number) => controls.current?.enter(j, at);
  const end = (at: number, failedAt?: number) => controls.current?.end(at, failedAt);
  const pause = () => {
    if (r.paused == null) r.paused = Date.now();
    else {
      r.t0 += Date.now() - r.paused;
      r.paused = null;
    }
    render(stamp());
  };
  const skip = () => {
    if (r.paused != null) pause();
    enter(r.i + 1, Date.now());
    render(stamp());
  };
  /** A counted set's reps are done: log it (as all done; it can be corrected in the rest). */
  const setDone = () => {
    end(Date.now());
    render(stamp());
  };
  const stopEarly = () => {
    if (r.paused != null) pause();
    end(Date.now(), Math.min(p.dur, Math.round((Date.now() - r.t0) / 100) / 10));
    render(stamp());
  };
  const skipBlock = () => {
    const j = ps.findIndex((q, k) => k > r.i && q.kind === 'start');
    enter(j < 0 ? ps.length : j, Date.now());
    render(stamp());
  };
  const change = (patch: Partial<Setup>) => {
    if (su) setups.current[p.block] = { ...su, ...patch };
    render(stamp());
  };
  const chooseItem = (e: Equipment) => {
    setups.current[p.block] = setupOn(p.block, e);
    render(stamp());
  };
  const diagram = su?.item.boardId && hasDiagram(su.item.boardId) ? su.item.boardId : null;

  return (
    <View style={{ flex: 1, backgroundColor: bg }}>
      <View style={[s.top, { paddingTop: insets.top + space.sm }]}>
        <Press onPress={navigation.goBack} borderless accessibilityRole="button" accessibilityLabel="Close" style={s.iconBtn}>
          <Ionicons name="close" size={26} color={fg} />
        </Press>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <T v="small" color={fg2} numberOfLines={1}>
            {w.name}
          </T>
          {/* the workout's exercises, this one marked */}
          <View style={s.steps}>
            {w.blocks.map((x, k) => (
              <T key={x.id} v={k === p.block ? 'bodyMed' : 'small'} color={k === p.block ? fg : fg2} numberOfLines={1} style={{ flexShrink: 1 }}>
                {`${k < p.block ? '✓ ' : ''}${x.name}`}
                {k < w.blocks.length - 1 ? '  ›' : ''}
              </T>
            ))}
          </View>
          {p.kind !== 'start' ? (
            <T v="smallMed" color={fg}>
              {p.kind === 'blockRest'
                ? `${b.name} done`
                : `Set ${Math.min(b.targets.length, p.set + 1 + (p.kind === 'setRest' ? 1 : 0))} of ${b.targets.length}${p.hand !== 'both' && p.kind !== 'setRest' ? ` · ${p.hand} hand` : ''}${tg.reps > 1 && !counted(tg) && (p.kind === 'work' || p.kind === 'rest') ? ` · ${word.toLowerCase()} ${p.rep + 1 + (p.kind === 'rest' ? 1 : 0)} of ${tg.reps}` : ''}`}
            </T>
          ) : null}
        </View>
        <View style={s.iconBtn} />
      </View>
      <View style={[s.bar, { backgroundColor: p.kind === 'start' ? colors.line : 'rgba(255,255,255,0.2)' }]}>
        <View style={{ width: `${Math.min(100, (progress / Math.max(1, total)) * 100)}%`, height: '100%', backgroundColor: p.kind === 'start' ? colors.blue : fg }} />
      </View>

      {p.kind === 'start' ? (
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }}>
          <T v="h1">{b.name}</T>
          <T v="body" color={colors.text2}>
            {[b.name === ex.name ? null : ex.name, ex.grip && b.grip ? gripLabel(b.grip) : null, blockShape(b), b.targets.length > 1 ? `${minutes(tg.restAfterS)} between sets` : null].filter(Boolean).join(' · ')}
          </T>
          {b.note ? (
            <T v="small" color={colors.text3}>
              {b.note}
            </T>
          ) : null}
          {!su ? (
            <Card style={{ gap: space.sm }}>
              <T v="bodyMed">{`Nothing here for ${ex.name}`}</T>
              <T v="small" color={colors.text3}>
                Add it to the kit here on the Training screen, or skip this exercise.
              </T>
            </Card>
          ) : (
            <Card style={{ gap: space.sm }}>
              <T v="caption" color={colors.text3}>
                {`EQUIPMENT${b.depthMm != null && positions.length ? ` · AIM FOR ABOUT ${b.depthMm} MM` : ''}`}
              </T>
              {items.length > 1 ? (
                <View style={s.chips}>
                  {items.map((e) => {
                    const on = su.item.id === e.id;
                    return (
                      <Press key={e.id} onPress={() => chooseItem(e)} style={[s.hold, on && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
                        <T v="smallMed" color={on ? '#fff' : colors.text}>
                          {e.name}
                        </T>
                      </Press>
                    );
                  })}
                </View>
              ) : (
                <T v="bodyMed">{su.item.name}</T>
              )}
              {diagram ? (
                <BoardDiagram
                  board={diagram}
                  selected={su.pos?.id}
                  mm={su.pos?.mm}
                  width={Math.min(screenW - 2 * space.lg - 2 * space.md, 520)}
                  onPick={(id) => {
                    const h = positions.find((x) => x.id === id);
                    if (h) change({ pos: h });
                  }}
                />
              ) : null}
              {positions.length || canAddPositions(su.item) ? <PositionChips item={su.item} selected={su.pos?.id} onPick={(pos, item) => change({ pos, item })} /> : null}
            </Card>
          )}
          {su && ex.load !== 'body' ? (
            <Card style={{ gap: space.xs }}>
              <T v="caption" color={colors.text3}>
                LOAD
              </T>
              <View style={{ alignItems: 'center' }}>
                <Stepper value={su.loadKg} onChange={(loadKg) => change({ loadKg })} step={0.5} big={5} min={range.min} max={range.max} format={fmtLoad} size="lg" ruler={loadRuler(ex.load)} />
              </View>
              <T v="small" color={colors.text3} style={{ textAlign: 'center' }}>
                {`${loadHint(ex.load, su.item.typeId)} Swipe the ruler to change it fast, or tap the number to type it.`}
              </T>
              <LastTime sets={history} workoutId={w.id} blockId={b.id} itemId={su.item.id} />
            </Card>
          ) : null}
          <Button label="Start" icon="play" tone="send" onPress={skip} disabled={!su} />
          <Press onPress={skipBlock} style={s.skipStep}>
            <T v="smallMed" color={colors.text3}>
              {p.block < w.blocks.length - 1 ? 'Skip this exercise' : 'Skip this exercise and finish'}
            </T>
          </Press>
        </ScrollView>
      ) : (
        <View style={[s.running, { paddingBottom: insets.bottom + space.lg }]}>
          <View style={{ alignItems: 'center' }}>
            <T v="h2" color={fg2} style={{ letterSpacing: 2 }}>
              {r.paused != null ? 'PAUSED' : label}
            </T>
            <Text style={[s.clock, { color: fg }]} adjustsFontSizeToFit numberOfLines={1}>
              {counting ? tg.reps : secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}` : secs}
            </Text>
            {under ? (
              <T v="h3" color={fg2} style={{ marginTop: -space.sm, marginBottom: space.md }}>
                {under}
              </T>
            ) : null}
            {nextBlock ? (
              <T v="h2" color={fg} style={{ textAlign: 'center' }}>
                {`Next: ${nextBlock.name}`}
              </T>
            ) : (
              <>
                {diagram && su?.pos ? (
                  <View style={{ marginBottom: space.sm }}>
                    <BoardDiagram board={diagram} selected={su.pos.id} mm={su.pos.mm} width={Math.min(screenW - 2 * space.lg, 420)} dark lit={working ? colors.navy : colors.flash} />
                  </View>
                ) : null}
                <T v="h2" color={fg} style={{ textAlign: 'center' }}>
                  {[su?.pos?.name ?? su?.item.name, fmtLoad(p.kind === 'work' || p.kind === 'rest' ? r.setLoad : (su?.loadKg ?? 0))].filter(Boolean).join(' · ')}
                </T>
                <T v="body" color={fg2} style={{ textAlign: 'center' }}>
                  {ex.grip && b.grip ? gripLabel(b.grip) : ex.name}
                </T>
              </>
            )}
          </View>

          {p.kind === 'setRest' || p.kind === 'blockRest' || p.kind === 'switch' ? (
            <View style={{ alignItems: 'center', gap: space.sm }}>
              {lastLogged ? <FixSet set={lastLogged} onFixed={fixed} dark /> : null}
              {p.kind === 'setRest' && ex.load !== 'body' ? (
                <>
                  <T v="caption" color={colors.textOnDark2}>
                    LOAD FOR THE NEXT SET
                  </T>
                  <Stepper value={su?.loadKg ?? 0} onChange={(loadKg) => change({ loadKg })} step={0.5} big={5} min={range.min} max={range.max} format={fmtLoad} dark size="lg" ruler={loadRuler(ex.load)} />
                </>
              ) : null}
            </View>
          ) : null}

          <View style={s.controls}>
            {counting ? (
              <Press onPress={setDone} style={[s.letGo, { backgroundColor: colors.navy }]} ripple="rgba(255,255,255,0.25)">
                <Ionicons name="checkmark" size={24} color="#fff" />
                <T v="h2" color="#fff" style={{ marginLeft: space.sm }}>
                  Set done
                </T>
              </Press>
            ) : working ? (
              <Press onPress={stopEarly} style={s.letGo} ripple="rgba(255,255,255,0.25)">
                <Ionicons name="hand-left-outline" size={22} color="#fff" />
                <T v="h2" color="#fff" style={{ marginLeft: space.sm }}>
                  {stopWord(ex)}
                </T>
              </Press>
            ) : null}
            <View style={{ flexDirection: 'row', gap: space.md, display: counting ? 'none' : 'flex' }}>
              <Press onPress={pause} style={[s.ctrl, { borderColor: working ? 'rgba(1,0,36,0.3)' : 'rgba(255,255,255,0.3)' }]}>
                <Ionicons name={r.paused != null ? 'play' : 'pause'} size={20} color={fg} />
                <T v="bodyMed" color={fg} style={{ marginLeft: space.xs }}>
                  {r.paused != null ? 'Resume' : 'Pause'}
                </T>
              </Press>
              {!working ? (
                <Press onPress={skip} style={[s.ctrl, { borderColor: 'rgba(255,255,255,0.3)' }]}>
                  <Ionicons name="play-skip-forward" size={20} color={fg} />
                  <T v="bodyMed" color={fg} style={{ marginLeft: space.xs }}>
                    {skipLabel}
                  </T>
                </Press>
              ) : null}
            </View>
          </View>
        </View>
      )}
    </View>
  );
}

function LastTime({ sets, workoutId, blockId, itemId }: { sets: TrainingSet[]; workoutId: string; blockId: string; itemId: string }) {
  const last = lastSetOf(sets, workoutId, blockId, itemId);
  if (!last) return null;
  const same = sets.filter((h) => h.sessionId === last.sessionId && h.blockId === blockId && h.workoutId === workoutId && h.equipmentId === itemId);
  const full = same.filter((h) => !short(h)).length;
  const d = new Date(last.ts);
  const load = loadText(last.loadKg, last.loadMode);
  return (
    <T v="small" color={colors.text2} style={{ textAlign: 'center', marginTop: space.xs }}>
      {`Last time (${d.getDate()}/${d.getMonth() + 1}): ${load}${last.positionName ? ` on ${last.positionName}` : ''}, ${full} of ${same.length} sets completed`}
    </T>
  );
}

function Finished({ sets, top, bottom, onDone, onFixed }: { sets: TrainingSet[]; top: number; bottom: number; onDone: () => void; onFixed: (h: TrainingSet) => void }) {
  const full = sets.filter((h) => !short(h)).length;
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: top + space.xl }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: bottom + space.xxl }}>
        <Ionicons name="checkmark-circle" size={56} color={colors.send} style={{ alignSelf: 'center' }} />
        <T v="h1" style={{ textAlign: 'center' }}>
          Workout done
        </T>
        <T v="body" color={colors.text2} style={{ textAlign: 'center' }}>
          {sets.length ? `${full} of ${sets.length} sets completed. They’re saved in the session.` : 'No sets were done.'}
        </T>
        {sets.length ? (
          <T v="small" color={colors.text3} style={{ textAlign: 'center' }}>
            Tap a set to change how it went.
          </T>
        ) : null}
        {sets.length ? (
          <Card style={{ paddingVertical: space.xs }}>
            {sets.map((h, i) => (
              <FinishedRow key={h.id} h={h} last={i === sets.length - 1} onFixed={onFixed} />
            ))}
          </Card>
        ) : null}
        <Button label="Back to the session" onPress={onDone} />
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, paddingBottom: space.sm },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  bar: { height: 4, marginHorizontal: space.lg, borderRadius: 2, overflow: 'hidden' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  hold: { paddingVertical: 8, paddingHorizontal: space.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line2 },
  skipStep: { alignItems: 'center', paddingVertical: space.md },
  running: { flex: 1, justifyContent: 'space-between', paddingHorizontal: space.lg, paddingTop: space.xxl },
  clock: { fontFamily: fonts.condBold, fontSize: 168, lineHeight: 184, fontVariant: ['tabular-nums'] },
  controls: { gap: space.md },
  letGo: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 64, borderRadius: radius.lg, backgroundColor: colors.danger },
  ctrl: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 52, borderRadius: radius.lg, borderWidth: 1 },
  steps: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 6, marginTop: 2 },
});
