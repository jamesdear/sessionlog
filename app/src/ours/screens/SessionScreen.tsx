import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { alert } from '../../lib/alert';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Empty, Press, Segmented, Stat, Swatch, T } from '../../components/ui';
import { sessionScore, useOurPoints, useOurSessions, type OurSessionView } from '../data';
import { clock, duration, prettyDay, ymd } from '../../lib/dates';
import { formatLevel } from '../../lib/level';
import type { ScreenProps } from '../nav';
import { sessionSummary, type SessionView } from '../../personal/sessionize';
import { openMoonApp, summariseMoon, type MoonEntry } from '../moonboard/model';
import { byGrade, STYLE_LABEL, summariseBleau } from '../bleau/join';
import type { BleauEntry } from '../bleau/store';
import { byGrade as topoByGrade, summariseTopo } from '../topo/join';
import { cragPlace, firstGo } from '../topo/model';
import type { TopoEntry } from '../topo/store';
import { groupSets, setLine, short, summarise } from '../training/join';
import { minutes } from '../training/workouts';
import { deleteSessionHangs } from '../../store/hangs';
import { deleteSessionSets, type TrainingSet } from '../../store/training';
import type { LocalAscent } from '../../store/records';
import { usePrefs } from '../../store/local';
import { deleteSession, saveSession, sessions } from '../../store/sessions';
import { colors, fonts, radius, space, type } from '../../theme';
import type { ActivityId } from '../activities';
import { ActivityGrid, ActivityHeading, ActivityIcon } from '../components/Activity';
import { activitiesAt, placeName, placeOf } from '../places';
import { changePlace } from '../session';
import { findSession, SessionHeader, useNow } from '../components/SessionHeader';
import { LiveDot } from '../components/SessionsList';

type Order = 'grade' | 'time';
const ORDERS: { key: Order; label: string }[] = [
  { key: 'grade', label: 'By grade' },
  { key: 'time', label: 'In order' },
];

export default function SessionScreen({ route: { params }, navigation }: ScreenProps<'Session'>) {
  const insets = useSafeAreaInsets();
  const views = useOurSessions();
  const v = findSession(views, params.id) as OurSessionView | null;
  const now = useNow(!!v?.open);
  const [order, setOrder] = useState<Order>('grade');

  // keep the param on the session's current id (it changes once a worked-out session is saved)
  useEffect(() => {
    if (v && v.id !== params.id) navigation.setParams({ id: v.id });
  }, [v, params.id, navigation]);

  const sum = useMemo(() => (v ? sessionSummary(v) : null), [v]);
  const points = useOurPoints();
  // gym sends and Font ticks score together (data.ts)
  const { level, count: scoring } = useMemo(() => (v ? sessionScore(v, points) : { level: null, count: 0 }), [v, points]);
  const prefVenue = usePrefs((p) => p.venueId);
  const setVenue = usePrefs((p) => p.setVenue);
  const draftRef = useRef(''); // the notes as typed, saved or not

  if (!v || !sum) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <SessionHeader title="Session" onBack={navigation.goBack} top={insets.top} />
        <Empty icon="time-outline" title="This session is gone" body="It may have been deleted, or its climbs regrouped." />
      </View>
    );
  }

  const away = !v.venueId;
  const day = prettyDay(ymd(new Date(v.start)));
  const span = v.open ? now - v.start : v.end - v.start;
  // MoonBoard and bleau.info give a day, not a time
  const dayOnly = !v.ascents.length && !v.training.length && v.end === v.start && (v.moon.length > 0 || v.bleau.length > 0 || v.topo.length > 0);
  const timeLabel = dayOnly ? 'Logged by the day' : v.open ? `Since ${clock(v.start)}` : v.end > v.start ? `${clock(v.start)} – ${clock(v.end)}` : clock(v.start);

  const end = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // nothing logged and no notes: there was no session, so don't keep an empty one
    if (v.session && !v.ascents.length && !v.training.length && !draftRef.current.trim() && !v.notes) {
      deleteSession(v.session.id);
      navigation.goBack();
      return;
    }
    saveSession(v, { end: Math.max(Date.now(), v.start) });
  };

  const place = placeOf(v);
  const movable = v.open && !!v.session && !v.ascents.length;

  /**
   * Pick an activity. Bouldering: climb at the gym. MoonBoard: open the app it's logged in;
   * Font: bleau.info, likewise; other outdoor climbing: The Topo.
   * Training: sets belong to a stored session, so a worked-out one is stored first.
   */
  const pick = (id: ActivityId) => {
    if (id === 'moonboard') return openMoonApp();
    if (id === 'font') return openBleau();
    if (id === 'outdoor') return openTopo();
    if (id === 'training') return navigation.navigate('Training', { sessionId: v.session?.id ?? saveSession(v, {}).id });
    if (id !== 'bouldering' || !v.venueId) return;
    if (prefVenue !== v.venueId) setVenue(v.venueId);
    navigation.navigate('SessionClimb', { id: v.id });
  };
  const active: ActivityId[] = [
    ...(v.ascents.length ? ['bouldering'] : []),
    ...(v.moon.length ? ['moonboard'] : []),
    ...(v.bleau.length ? ['font'] : []),
    ...(v.topo.length ? ['outdoor'] : []),
    ...(v.training.length ? ['training'] : []),
  ] as ActivityId[];
  const remove = () => {
    if (!v.session) return;
    const id = v.session.id;
    alert(
      'Delete this session?',
      [
        v.training.length ? 'Its notes and training sets go.' : 'Its notes go.',
        v.ascents.length ? 'Its climbs stay in your logbook and regroup by themselves.' : '',
      ]
        .filter(Boolean)
        .join(' '),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteSessionHangs(id);
            deleteSessionSets(id);
            deleteSession(id);
            navigation.goBack();
          },
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <SessionHeader title={day} onBack={navigation.goBack} top={insets.top} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }} keyboardShouldPersistTaps="handled">
          <Press onPress={movable ? () => changePlace(navigation, v) : undefined} disabled={!movable} style={s.title}>
            {away ? <MaterialCommunityIcons name={place.kind === 'home' ? 'home-outline' : 'map-marker-outline'} size={22} color={colors.ink} style={{ marginRight: 6 }} /> : null}
            <T v="h1" numberOfLines={2} style={{ flexShrink: 1 }}>
              {placeName(place)}
            </T>
            {movable ? <Ionicons name="chevron-down" size={20} color={colors.text3} style={{ marginLeft: 4 }} /> : null}
            {v.open ? <LiveDot /> : null}
          </Press>
          <T v="small" color={colors.text3} style={{ marginTop: -space.sm }}>
            {timeLabel}
            {span > 0 ? ` · ${duration(span)}` : ''}
            {v.session?.end != null ? ' · ended by hand' : ''}
          </T>

          {v.open ? (
            <>
              <T v="h3" style={{ marginTop: space.sm }}>
                Log an activity
              </T>
              <ActivityGrid onPick={pick} active={active} activities={activitiesAt(place)} />
            </>
          ) : null}

          {v.ascents.length ? <ActivityHeading id="bouldering" note={v.venueName} /> : null}

          {v.ascents.length ? (
            <Card style={{ gap: space.lg }}>
              <ScoreHero level={level} scoring={scoring} />
              <View style={{ flexDirection: 'row' }}>
                <Stat value={sum.successes_count} label="Sends" color={colors.send} />
                <Stat value={sum.flashes_count} label="Flashes" color="#C99500" />
                <Stat value={sum.best_grade_value ?? '—'} label="Best" />
                <Stat value={`${Math.round(sum.success_rate * 100)}%`} label="Success" />
              </View>
              <View style={{ flexDirection: 'row' }}>
                <Stat value={sum.attempts_count} label="Attempts" />
                <Stat value={sum.routes_count} label="Routes" />
                <Stat value={span > 0 ? duration(span) : '—'} label="Time" />
              </View>
            </Card>
          ) : null}

          {v.moon.length ? <MoonSection entries={v.moon} /> : null}

          {v.bleau.length ? <BleauSection entries={v.bleau} score={v.ascents.length ? null : { level, scoring }} /> : null}

          {v.topo.length ? <TopoSection entries={v.topo} score={v.ascents.length || v.bleau.length ? null : { level, scoring }} /> : null}

          {v.training.length ? <TrainingSection sets={v.training} onMore={v.open ? () => pick('training') : undefined} /> : null}

          <Notes view={v} draftRef={draftRef} />

          {v.ascents.length ? (
            <>
              <Segmented options={ORDERS} value={order} onChange={setOrder} />
              {order === 'grade' ? <ByGrade ascents={v.ascents} /> : <InOrder ascents={v.ascents} />}
            </>
          ) : v.moon.length || v.bleau.length || v.topo.length || v.training.length ? null : v.open ? (
            <T v="small" color={colors.text3}>
              {v.venueId ? `No climbs yet. Climbs you log at ${v.venueName ?? 'this gym'} join this session.` : 'Nothing here can be logged yet beyond notes.'}
            </T>
          ) : (
            <Card>
              <T v="small" color={colors.text3}>
                {away ? 'Nothing was logged in this session beyond its notes.' : 'No climbs in this session.'}
              </T>
            </Card>
          )}

          {v.open ? <Button label="End session" icon="stop-circle-outline" tone="dark" onPress={end} style={{ marginTop: space.sm }} /> : null}
          {v.session ? (
            <Press onPress={remove} style={s.delete}>
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
              <T v="bodyMed" color={colors.danger} style={{ marginLeft: space.sm }}>
                Delete session
              </T>
            </Press>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

/** Notes, saved when the field loses focus or the screen closes. */
function Notes({ view, draftRef }: { view: SessionView; draftRef?: React.MutableRefObject<string> }) {
  const [text, setText] = useState(view.notes ?? '');
  const latest = useRef({ view, text });
  useLayoutEffect(() => {
    latest.current = { view, text };
    if (draftRef) draftRef.current = text;
  });

  // the stored session these notes went to, once saved (the view catches up a render later)
  const saved = useRef<string | null>(null);
  const save = () => {
    const { view: v, text: t } = latest.current;
    const id = v.session?.id ?? saved.current;
    const cur = id ? sessions.get(id) : null;
    if (id && !cur) return; // deleted meanwhile
    const next = t.trim() || null;
    if (next === (cur ? cur.notes : v.notes)) return;
    saved.current = saveSession(cur ? { ...v, session: cur } : v, { notes: next }).id;
  };
  useEffect(() => save, []);

  return (
    <Card style={{ paddingVertical: space.md }}>
      <T v="caption" color={colors.text3}>
        NOTES
      </T>
      <TextInput
        value={text}
        onChangeText={setText}
        onBlur={save}
        multiline
        placeholder="How did it go? Warm-up, projects, skin, energy…"
        placeholderTextColor={colors.text3}
        style={s.notes}
        textAlignVertical="top"
      />
    </Card>
  );
}

function ClimbRow({ a, last, showTime }: { a: LocalAscent; last: boolean; showTime?: boolean }) {
  const flash = a.outcome === 'flash';
  const sent = a.outcome !== 'attempt';
  const where = [a.route.zone, a.route.circuit].filter(Boolean).join(' · ');
  return (
    <View style={[s.climb, last && { borderBottomWidth: 0 }]}>
      {showTime ? (
        <T v="small" color={colors.text3} style={{ width: 44 }}>
          {clock(a.ts)}
        </T>
      ) : null}
      <Swatch color={a.route.color} size={16} />
      <View style={{ flex: 1, marginLeft: space.md }}>
        <T v="body" numberOfLines={1}>
          {showTime ? <Text style={{ fontFamily: fonts.semibold }}>{a.route.grade}  </Text> : null}
          {a.route.name || a.route.circuit || a.route.zone || 'Route'}
        </T>
        {where && a.route.name ? (
          <T v="small" color={colors.text3} numberOfLines={1}>
            {where}
          </T>
        ) : null}
      </View>
      {a.tries > 1 ? (
        <T v="small" color={colors.text3} style={{ marginRight: space.sm }}>
          ×{a.tries}
        </T>
      ) : null}
      {flash ? (
        <MaterialCommunityIcons name="lightning-bolt" size={20} color="#C99500" />
      ) : sent ? (
        <Ionicons name="checkmark-circle" size={20} color={colors.send} />
      ) : (
        <Ionicons name="close-circle-outline" size={20} color={colors.text3} />
      )}
      <T v="smallMed" color={colors.text3} style={{ width: 40, textAlign: 'right' }}>
        {a.points ? `+${a.points}` : ''}
      </T>
    </View>
  );
}

/** Climbs grouped by grade, hardest first. */
function ByGrade({ ascents }: { ascents: LocalAscent[] }) {
  const groups = useMemo(() => {
    const m = new Map<string, { label: string; gi: number; items: LocalAscent[] }>();
    for (const a of ascents) {
      const label = a.route.grade || '?';
      const g = m.get(label) ?? { label, gi: a.route.gi, items: [] };
      g.items.push(a);
      m.set(label, g);
    }
    return [...m.values()].sort((a, b) => b.gi - a.gi);
  }, [ascents]);

  return (
    <>
      {groups.map((g) => (
        <Card key={g.label} style={{ paddingVertical: space.sm }}>
          <View style={s.groupHead}>
            <Text style={[type.grade, { color: colors.ink }]}>{g.label}</Text>
            <T v="small" color={colors.text3}>
              {g.items.filter((a) => a.outcome !== 'attempt').length}/{g.items.length} sent
            </T>
          </View>
          {g.items.map((a, i) => (
            <ClimbRow key={a.id} a={a} last={i === g.items.length - 1} />
          ))}
        </Card>
      ))}
    </>
  );
}

/** Climbs in the order they were logged. */
function InOrder({ ascents }: { ascents: LocalAscent[] }) {
  return (
    <Card style={{ paddingVertical: space.xs }}>
      {ascents.map((a, i) => (
        <ClimbRow key={a.id} a={a} last={i === ascents.length - 1} showTime />
      ))}
    </Card>
  );
}

/** A session's MoonBoard climbs, imported read-only from the MoonBoard app. */
function MoonSection({ entries }: { entries: MoonEntry[] }) {
  const sum = useMemo(() => summariseMoon(entries), [entries]);
  const e0 = entries[0];
  return (
    <>
      <ActivityHeading id="moonboard" note={`${e0.board} · ${e0.angle}°`} />
      <Card style={{ gap: space.sm, paddingVertical: space.sm }}>
        <View style={{ flexDirection: 'row' }}>
          <Stat value={sum.sends} label="Sends" color={colors.send} />
          <Stat value={sum.flashes} label="Flashes" color="#C99500" />
          <Stat value={sum.bestGrade ?? '—'} label="Best" />
          <Stat value={sum.count} label="Problems" />
        </View>
        <View>
          {entries.map((e, i) => (
            <MoonRow key={e.sourceId} e={e} last={i === entries.length - 1} />
          ))}
        </View>
        <Press onPress={openMoonApp} style={s.moonLink}>
          <ActivityIcon icon="custom:board" size={15} color={colors.text3} />
          <T v="small" color={colors.text3} style={{ marginLeft: space.xs }}>
            Logged in the MoonBoard app
          </T>
          <Ionicons name="open-outline" size={14} color={colors.text3} style={{ marginLeft: space.xs }} />
        </Press>
      </Card>
    </>
  );
}

const openBleau = () => void Linking.openURL('https://bleau.info/profile/ascents').catch(() => {});

/** The session score: gym sends and Font ticks together. */
function ScoreHero({ level, scoring }: { level: number | null; scoring: number }) {
  return (
    <View style={s.hero}>
      <View style={{ flex: 1 }}>
        <Text style={[type.display, { color: level != null ? colors.accent : colors.text3, fontSize: 44, lineHeight: 48 }]}>{level != null ? formatLevel(level) : '—'}</Text>
        <T v="caption" color={colors.text3}>
          SESSION SCORE
        </T>
      </View>
      <T v="small" color={colors.text3} style={{ textAlign: 'right', maxWidth: 150 }}>
        {scoring ? `from ${scoring} scoring ${scoring === 1 ? 'send' : 'sends'}` : 'no scoring sends'}
      </T>
    </View>
  );
}

/** A day's Fontainebleau ticks, read from bleau.info (they're logged there). */
function BleauSection({ entries, score }: { entries: BleauEntry[]; score: { level: number | null; scoring: number } | null }) {
  const sum = useMemo(() => summariseBleau(entries), [entries]);
  const list = useMemo(() => byGrade(entries), [entries]);
  return (
    <>
      <ActivityHeading id="font" note={sum.areas.join(' · ')} />
      <Card style={{ gap: space.sm, paddingVertical: space.sm }}>
        {score ? <ScoreHero level={score.level} scoring={score.scoring} /> : null}
        <View style={{ flexDirection: 'row' }}>
          <Stat value={sum.count} label="Sends" color={colors.send} />
          <Stat value={sum.flashes} label="Flashes" color="#C99500" />
          <Stat value={sum.bestGrade ?? '—'} label="Best" />
        </View>
        <View>
          {list.map((e, i) => (
            <BleauRow key={e.problemId} e={e} last={i === list.length - 1} areas={sum.areas.length} />
          ))}
        </View>
        <Press onPress={openBleau} style={s.moonLink}>
          <MaterialCommunityIcons name="pine-tree" size={15} color={colors.text3} />
          <T v="small" color={colors.text3} style={{ marginLeft: space.xs }}>
            Logged on bleau.info
          </T>
          <Ionicons name="open-outline" size={14} color={colors.text3} style={{ marginLeft: space.xs }} />
        </Press>
      </Card>
    </>
  );
}

function BleauRow({ e, last, areas }: { e: BleauEntry; last: boolean; areas: number }) {
  const flash = e.style === 'first attempt';
  const meta = [areas > 1 ? e.areaName : null, STYLE_LABEL[e.style], e.myGrade && e.myGrade !== e.grade ? `you ${e.myGrade}` : null, e.rating ? '★'.repeat(e.rating) : null];
  return (
    <Press onPress={() => void Linking.openURL(`https://bleau.info/${e.problemId}.html`).catch(() => {})} style={[s.climb, last && { borderBottomWidth: 0 }]}>
      <Text style={[type.grade, { color: colors.ink, width: 48 }]}>{e.grade}</Text>
      <View style={{ flex: 1, marginLeft: space.sm }}>
        <T v="body" numberOfLines={1}>
          {e.name}
        </T>
        <T v="small" color={colors.text3} numberOfLines={1}>
          {meta.filter(Boolean).join(' · ')}
        </T>
        {e.remark ? (
          <T v="small" color={colors.text2} numberOfLines={2}>
            {e.remark}
          </T>
        ) : null}
      </View>
      {flash ? <MaterialCommunityIcons name="lightning-bolt" size={20} color="#C99500" /> : <Ionicons name="checkmark-circle" size={20} color={colors.send} />}
    </Press>
  );
}

const openTopo = () => void Linking.openURL('https://thetopo.com').catch(() => {});

/** A day's outdoor ticks from The Topo (they're logged there). */
function TopoSection({ entries, score }: { entries: TopoEntry[]; score: { level: number | null; scoring: number } | null }) {
  const sum = useMemo(() => summariseTopo(entries), [entries]);
  const list = useMemo(() => topoByGrade(entries), [entries]);
  const crags = new Set(entries.map((e) => e.crag)).size;
  return (
    <>
      <ActivityHeading id="outdoor" note={sum.crags} />
      <Card style={{ gap: space.sm, paddingVertical: space.sm }}>
        {score ? <ScoreHero level={score.level} scoring={score.scoring} /> : null}
        <View style={{ flexDirection: 'row' }}>
          <Stat value={sum.count} label="Sends" color={colors.send} />
          <Stat value={sum.flashes} label="Flashes" color="#C99500" />
          <Stat value={sum.bestGrade ?? '—'} label="Best" />
        </View>
        <View>
          {list.map((e, i) => (
            <TopoRow key={e.id} e={e} last={i === list.length - 1} crags={crags} />
          ))}
        </View>
        {entries.some((e) => !e.source) ? (
          <Press onPress={openTopo} style={s.moonLink}>
            <MaterialCommunityIcons name="terrain" size={15} color={colors.text3} />
            <T v="small" color={colors.text3} style={{ marginLeft: space.xs }}>
              Logged on The Topo
            </T>
            <Ionicons name="open-outline" size={14} color={colors.text3} style={{ marginLeft: space.xs }} />
          </Press>
        ) : null}
        {entries.some((e) => e.source === '8a') ? (
          <Press onPress={() => void Linking.openURL(entries.find((e) => e.source === '8a')!.url!).catch(() => {})} style={s.moonLink}>
            <MaterialCommunityIcons name="numeric-8-box-outline" size={15} color={colors.text3} />
            <T v="small" color={colors.text3} style={{ marginLeft: space.xs }}>
              Logged on 8a.nu
            </T>
            <Ionicons name="open-outline" size={14} color={colors.text3} style={{ marginLeft: space.xs }} />
          </Press>
        ) : null}
      </Card>
    </>
  );
}

function TopoRow({ e, last, crags }: { e: TopoEntry; last: boolean; crags: number }) {
  const flash = firstGo(e);
  const meta = [crags > 1 ? cragPlace(e.crag) : null, e.genre !== 'Boulder' ? e.genre : null, e.styleLabel, e.myGrade ? `you ${e.myGrade}` : null];
  return (
    <Press onPress={() => void Linking.openURL(e.url ?? `https://thetopo.com${e.path}`).catch(() => {})} style={[s.climb, last && { borderBottomWidth: 0 }]}>
      <Text style={[type.grade, { color: colors.ink, width: 48 }]}>{e.grade}</Text>
      <View style={{ flex: 1, marginLeft: space.sm }}>
        <T v="body" numberOfLines={1}>
          {e.name}
        </T>
        <T v="small" color={colors.text3} numberOfLines={1}>
          {meta.filter(Boolean).join(' · ')}
        </T>
        {e.comment ? (
          <T v="small" color={colors.text2} numberOfLines={2}>
            {e.comment}
          </T>
        ) : null}
      </View>
      {flash ? <MaterialCommunityIcons name="lightning-bolt" size={20} color="#C99500" /> : <Ionicons name="checkmark-circle" size={20} color={colors.send} />}
    </Press>
  );
}

/** A session's training sets, by exercise and block. */
function TrainingSection({ sets, onMore }: { sets: TrainingSet[]; onMore?: () => void }) {
  const sum = useMemo(() => summarise(sets), [sets]);
  const groups = useMemo(() => groupSets(sets), [sets]);
  return (
    <>
      <ActivityHeading id="training" note={sum.workouts.join(' · ')} />
      <Card style={{ gap: space.sm, paddingVertical: space.sm }}>
        <View style={{ flexDirection: 'row' }}>
          <Stat value={sum.sets} label="Sets" />
          <Stat value={sum.short ? sum.short : '—'} label="Not finished" color={sum.short ? colors.danger : colors.text} />
          <Stat value={sum.time ? minutes(sum.time) : '—'} label="Time held" />
          <Stat value={sum.reps || '—'} label="Reps" />
        </View>
        <View>
          {groups.map((g, i) => (
            <View key={g.key + i} style={[s.climb, i === groups.length - 1 && { borderBottomWidth: 0 }, { alignItems: 'flex-start' }]}>
              <View style={{ flex: 1, marginRight: space.sm }}>
                <T v="bodyMed" numberOfLines={1}>
                  {g.block && g.block !== g.exercise ? `${g.exercise} · ${g.block}` : g.exercise}
                </T>
                <T v="small" color={colors.text3} numberOfLines={2}>
                  {[g.grip, g.position, g.equipment].filter(Boolean).join(' · ')}
                </T>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                {g.sets.map((t) => (
                  <T key={t.id} v="small" color={short(t) ? colors.danger : colors.text2}>
                    {setLine(t)}
                  </T>
                ))}
              </View>
            </View>
          ))}
        </View>
        {onMore ? (
          <Press onPress={onMore} style={s.moonLink}>
            <T v="smallMed" color={colors.accentText}>
              Another workout
            </T>
          </Press>
        ) : null}
      </Card>
    </>
  );
}

function MoonRow({ e, last }: { e: MoonEntry; last: boolean }) {
  const flash = e.outcome === 'flash';
  const sent = e.outcome !== 'attempt';
  return (
    <View style={[s.climb, last && { borderBottomWidth: 0 }]}>
      <Text style={[type.grade, { color: colors.ink, width: 48 }]}>{e.grade}</Text>
      <View style={{ flex: 1, marginLeft: space.sm }}>
        <T v="body" numberOfLines={1}>
          {e.name}
        </T>
        <T v="small" color={colors.text3} numberOfLines={1}>
          {e.font}
          {e.userFont && e.userFont !== e.font ? ` · you ${e.userFont}` : ''} · {e.label}
        </T>
      </View>
      {e.tries > 1 && !flash ? (
        <T v="small" color={colors.text3} style={{ marginRight: space.sm }}>
          ×{e.tries}
        </T>
      ) : null}
      {flash ? (
        <MaterialCommunityIcons name="lightning-bolt" size={20} color="#C99500" />
      ) : sent ? (
        <Ionicons name="checkmark-circle" size={20} color={colors.send} />
      ) : (
        <Ionicons name="close-circle-outline" size={20} color={colors.text3} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  title: { flexDirection: 'row', alignItems: 'center' },
  moonLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm },
  hero: { flexDirection: 'row', alignItems: 'flex-end', paddingBottom: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  notes: { ...type.body, color: colors.text, minHeight: 72, paddingTop: space.sm, paddingBottom: 0, paddingHorizontal: 0 },
  groupHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingVertical: space.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  climb: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, borderRadius: radius.sm },
  delete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: space.md, borderRadius: radius.md },
});
