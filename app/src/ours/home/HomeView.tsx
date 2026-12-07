import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Press, T } from '../../components/ui';
import { duration, prettyDay, relative, ymd } from '../../lib/dates';
import { formatLevel, vStep } from '../../lib/level';
import { currentScore } from '../../lib/scoreTrend';
import { gradeRank } from '../bleau/model';
import type { LocalAscent } from '../../store/records';
import { colors, radius, space, type } from '../../theme';
import { activity } from '../activities';
import { bleauKey } from '../bleau/score';
import { topoKey } from '../topo/score';
import { ActivityIcon } from '../components/Activity';
import { WeekBars } from '../components/Charts';
import type { OurSessionView } from '../data';
import { boulderWindow, DAY, hasContent, lastSession, sessionWindow, weeklySessions } from '../lib/dashboard';
import { summarise as summariseTraining } from '../training/join';
import { summariseMoon, type MoonEntry } from '../moonboard/model';
import { activityUse, holds, type HomeActivity, type Link, type Links, type Use } from './usage';

/**
 * Home, drawn from what it's given: the real Home (screens/HomeScreen) passes the stores, the
 * Home lab (screens/HomeLabScreen) passes made-up people. It shows the same frame to everyone
 * (start, the last 7 days, the last session) and then a card for each activity the person
 * uses (home/usage.ts), most recent first. Every figure is a count or a maximum over a
 * window, or the performance score, so each can be checked against the log by hand.
 */

export type HomeActions = {
  start: () => void;
  openSession: (id: string) => void;
  /** Start a session at this gym straight away. */
  startAt: (venueId: string, venueName: string) => void;
  /** Account → linked accounts. */
  openLinks: () => void;
};

export type HomeProps = {
  name: string | null;
  views: OurSessionView[];
  points: Map<string, number>;
  links: Links;
  now: number;
  actions: HomeActions;
  /** Shown above the header (the lab's person switcher); it then owns the top inset. */
  top?: React.ReactNode;
  /** Beside the greeting. */
  headerRight?: React.ReactNode;
};

const ACTIVITY_LABEL: Record<HomeActivity, string> = {
  bouldering: 'Gym',
  training: 'Training',
  moonboard: 'MoonBoard',
  font: 'Font',
  outdoor: 'Outdoors',
};

export default function HomeView({ name, views, points, links, now, actions, top, headerRight }: HomeProps) {
  const insets = useSafeAreaInsets();
  const open = views.find((v) => v.open) ?? null;
  const last = lastSession(views);
  const use = useMemo(() => activityUse(views, links, now), [views, links, now]);
  const isNew = !views.some(hasContent) && !use.inUse.length;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {top}
      <View style={[s.header, { paddingTop: top ? space.md : insets.top + space.lg }]}>
        <T v="h1" color={colors.text} numberOfLines={1} style={{ flex: 1 }}>
          {name ? `Hi ${name}` : 'Home'}
        </T>
        {headerRight}
      </View>

      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl }}>
        <StartButton open={open} now={now} uses={use.inUse} onPress={actions.start} />

        {isNew ? (
          <GetStarted actions={actions} />
        ) : (
          <>
            <Rhythm views={views} uses={use.inUse} now={now} />
            {last ? <LastSession view={last} onPress={() => actions.openSession(last.id)} /> : null}
            {use.inUse.map((u) => (
              <ActivityCard key={u.id} use={u} views={views} points={points} now={now} actions={actions} />
            ))}
            {use.fading.length ? <Fading uses={use.fading} /> : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ── The frame everyone sees ────────────────────────────────────────────────

/** Whole calendar days from `a` to `b` (yesterday evening to this morning is 1). */
function calendarDays(a: number, b: number) {
  const noon = (t: number) => new Date(t).setHours(12, 0, 0, 0);
  return Math.round((noon(b) - noon(a)) / DAY);
}

function StartButton({ open, now, uses, onPress }: { open: OurSessionView | null; now: number; uses: Use[]; onPress: () => void }) {
  const onlyTraining = uses.length === 1 && uses[0].id === 'training';
  const what = uses.map((u) => ACTIVITY_LABEL[u.id]).join(' · ');
  return (
    <Press onPress={onPress} style={[s.start, open && { backgroundColor: colors.ink }]} ripple="rgba(255,255,255,0.25)">
      <Ionicons name={open ? 'play-forward' : 'play'} size={26} color="#fff" />
      <View style={{ marginLeft: space.md, flex: 1 }}>
        <Text style={[type.h2, { color: '#fff' }]}>{open ? 'Resume session' : onlyTraining ? 'Start training' : 'Start session'}</Text>
        <T v="small" color="rgba(255,255,255,0.8)" numberOfLines={1}>
          {open ? `${open.venueName ?? 'Running'} · ${duration(now - open.start)} so far` : what || 'Log what you do as you go'}
        </T>
      </View>
      <Ionicons name="chevron-forward" size={22} color="#fff" />
    </Press>
  );
}

/** The last 7 days as a strip of days with what was done on each, then sessions a week. */
function Rhythm({ views, uses, now }: { views: OurSessionView[]; uses: Use[]; now: number }) {
  const days = useMemo(() => {
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() - (6 - i));
      const from = d.getTime();
      const to = from + DAY;
      const did = new Set<HomeActivity>();
      for (const v of views) if (v.start >= from && v.start < to) for (const u of ['bouldering', 'training', 'moonboard', 'font', 'outdoor'] as const) if (holds(v, u)) did.add(u);
      return { from, letter: 'SMTWTFS'[d.getDay()], did: [...did], today: i === 6 };
    });
  }, [views, now]);
  const weeks = useMemo(() => weeklySessions(views, 12, now), [views, now]);
  const cur = sessionWindow(views, now - 30 * DAY, now + 1);
  const prev = sessionWindow(views, now - 60 * DAY, now - 30 * DAY);
  const last = lastSession(views);
  const since = last ? calendarDays(last.end, now) : null;
  const order = uses.map((u) => u.id);

  return (
    <Card style={s.card}>
      <View style={s.titleRow}>
        <T v="h3">Last 7 days</T>
        <T v="small" color={colors.text3}>
          {since == null ? '' : since === 0 ? 'active today' : since === 1 ? 'active yesterday' : `${since} days since last`}
        </T>
      </View>
      <View style={s.days}>
        {days.map((d) => (
          <View key={d.from} style={s.day}>
            <T v="caption" color={d.today ? colors.accentText : colors.text3}>
              {d.letter}
            </T>
            <View style={[s.dayCell, d.did.length ? s.dayOn : null, d.today && s.dayToday]}>
              {d.did
                .sort((a, b) => order.indexOf(a) - order.indexOf(b))
                .slice(0, 3)
                .map((id) => (
                  <ActivityIcon key={id} icon={activity(id).icon} size={14} color={colors.ink} />
                ))}
            </View>
          </View>
        ))}
      </View>
      <View style={[s.titleRow, { marginTop: space.sm }]}>
        <T v="small" color={colors.text3}>
          Sessions a week, last 12
        </T>
      </View>
      <WeekBars weeks={weeks} height={32} />
      <View style={s.stats}>
        <Num value={cur.sessions} label={cur.sessions === 1 ? 'session in the last 30 days' : 'sessions in the last 30 days'} compare={vsBefore(cur.sessions, prev.sessions)} />
        <Num value={hm(cur.time)} label="spent in them" compare={cur.time || prev.time ? `${hm(prev.time)} the 30 days before` : null} />
      </View>
    </Card>
  );
}

function LastSession({ view: v, onPress }: { view: OurSessionView; onPress: () => void }) {
  const kinds = (['bouldering', 'training', 'moonboard', 'font', 'outdoor'] as const).filter((id) => holds(v, id));
  const place = v.venueName ?? v.bleau[0]?.areaName ?? v.topo[0]?.crag ?? null;
  return (
    <Press onPress={onPress} style={s.lastCard}>
      <View style={s.titleRow}>
        <T v="caption" color={colors.text3}>
          LAST SESSION
        </T>
        <T v="caption" color={colors.text3}>
          {relative(v.end).toUpperCase()}
        </T>
      </View>
      <T v="h2" numberOfLines={1}>
        {prettyDay(ymd(new Date(v.start)))}
        {place ? ` · ${place}` : ''}
      </T>
      <View style={[s.row, { gap: space.sm, marginTop: 2 }]}>
        {kinds.map((id) => (
          <View key={id} style={s.kind}>
            <ActivityIcon icon={activity(id).icon} size={13} color={colors.ink3} />
            <T v="small" color={colors.text2} style={{ marginLeft: 4 }}>
              {ACTIVITY_LABEL[id]}
            </T>
          </View>
        ))}
        {v.end > v.start ? (
          <T v="small" color={colors.text3}>
            {duration(v.end - v.start)}
          </T>
        ) : null}
      </View>
    </Press>
  );
}

function GetStarted({ actions }: { actions: HomeActions }) {
  const rows: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string; onPress: () => void }[] = [
    { icon: 'play-circle-outline', title: 'Start a session at the wall', body: 'Tick climbs on the gym’s map as you go', onPress: actions.start },
    { icon: 'link-outline', title: 'Link bleau.info or The Topo', body: 'Your outdoor ticks join your sessions', onPress: actions.openLinks },
    { icon: 'barbell-outline', title: 'Train on a board', body: 'Hangs, pick-ups and pull-ups, timed', onPress: actions.start },
  ];
  return (
    <Card style={s.card}>
      <T v="h3">Get started</T>
      <T v="small" color={colors.text3}>
        Home fills in with whatever you do: climbing, boards, training, outdoors.
      </T>
      {rows.map((r) => (
        <Press key={r.title} onPress={r.onPress} style={s.startRow}>
          <Ionicons name={r.icon} size={22} color={colors.accentText} />
          <View style={{ flex: 1, marginLeft: space.md }}>
            <T v="bodyMed">{r.title}</T>
            <T v="small" color={colors.text3}>
              {r.body}
            </T>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.text3} />
        </Press>
      ))}
    </Card>
  );
}

function Fading({ uses }: { uses: Use[] }) {
  return (
    <T v="small" color={colors.text3} style={{ paddingHorizontal: space.xs }}>
      {'Also used: ' + uses.map((u) => `${ACTIVITY_LABEL[u.id]} ${relative(u.last)}`).join(' · ')}
    </T>
  );
}

// ── A card per activity in use ─────────────────────────────────────────────

type CardProps = { use: Use; views: OurSessionView[]; points: Map<string, number>; now: number; actions: HomeActions };

function ActivityCard(p: CardProps) {
  switch (p.use.id) {
    case 'bouldering':
      return <GymCard {...p} />;
    case 'training':
      return <TrainingCard {...p} />;
    case 'moonboard':
      return <MoonCard {...p} />;
    case 'font':
      return <OutdoorCard {...p} source="font" />;
    case 'outdoor':
      return <OutdoorCard {...p} source="outdoor" />;
  }
}

function CardHead({ id, note }: { id: HomeActivity; note?: string | null }) {
  const a = activity(id);
  return (
    <View style={s.titleRow}>
      <View style={s.row}>
        <ActivityIcon icon={a.icon} size={18} color={colors.ink3} />
        <T v="h3" style={{ marginLeft: space.sm }}>
          {id === 'bouldering' ? 'Gym bouldering' : id === 'font' ? 'Fontainebleau' : id === 'outdoor' ? 'Outdoors' : a.label}
        </T>
      </View>
      {note ? (
        <T v="small" color={colors.text3}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

function ReadLine({ link, source }: { link: Link | null; source: string }) {
  if (!link) return null;
  return (
    <View style={[s.row, { marginTop: space.xs }]}>
      <Ionicons name="sync-outline" size={13} color={colors.text3} />
      <T v="small" color={colors.text3} style={{ marginLeft: 4 }}>
        {link.lastRead ? `${source} read ${relative(link.lastRead)}` : `${source} linked · not read yet`}
      </T>
    </View>
  );
}

function Action({ label, icon, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={s.action}>
      <Ionicons name={icon} size={16} color={colors.accentText} />
      <T v="smallMed" color={colors.accentText} style={{ marginLeft: 6 }}>
        {label}
      </T>
    </Press>
  );
}

/**
 * One number on a card: the value, what it is in words, and (when there's one) what it compares
 * with, said in full. No unlabelled grey numbers.
 */
function Num({ value, label, compare, color = colors.text, tone }: { value: string | number; label: string; compare?: string | null; color?: string; tone?: 'up' | 'down' | null }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[type.stat, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <T v="small" color={colors.text2}>
        {label}
      </T>
      {compare ? (
        <T v="small" color={tone === 'up' ? colors.send : tone === 'down' ? colors.danger : colors.text3} style={{ marginTop: 2 }}>
          {compare}
        </T>
      ) : null}
    </View>
  );
}

/** "10 the 30 days before", or "same as the 30 days before". */
const vsBefore = (cur: number, prev: number) => (cur === prev ? (cur ? 'same as the 30 days before' : null) : `${prev} the 30 days before`);

const hm = (ms: number) => (ms > 0 ? duration(ms) : '0h');

type Project = { route: LocalAscent['route']; venueName: string; sessions: number; tries: number; last: number };

/** Gym boulders tried in the last 60 days and never sent: the most-worked first. */
function projects(ascents: LocalAscent[], now: number): Project[] {
  const sent = new Set(ascents.filter((a) => a.outcome !== 'attempt').map((a) => a.route.id));
  const by = new Map<string, Project & { days: Set<string> }>();
  for (const a of ascents) {
    if (sent.has(a.route.id) || a.route.type !== 'BOULDER') continue;
    const p = by.get(a.route.id) ?? { route: a.route, venueName: a.venueName, sessions: 0, tries: 0, last: 0, days: new Set<string>() };
    p.days.add(ymd(new Date(a.ts)));
    p.sessions = p.days.size;
    p.tries += Math.max(1, a.tries);
    p.last = Math.max(p.last, a.ts);
    by.set(a.route.id, p);
  }
  return [...by.values()]
    .filter((p) => now - p.last <= 60 * DAY)
    .sort((a, b) => b.sessions - a.sessions || (vStep(b.route.grade) ?? 0) - (vStep(a.route.grade) ?? 0))
    .slice(0, 3);
}

function GymCard({ use, views, points, now, actions }: CardProps) {
  const d = useMemo(() => {
    const ascents = views.flatMap((v) => v.ascents);
    const outdoor = views.flatMap((v) => [...v.bleau.map((e) => ({ id: bleauKey(e), ts: e.dateMs })), ...v.topo.map((e) => ({ id: topoKey(e), ts: e.dateMs }))]);
    const scored = [...ascents, ...outdoor];
    const score = currentScore(scored, points, now);
    const before = currentScore(scored, points, now - 30 * DAY);
    const gym = views.find((v) => v.ascents.length && v.venueId);
    return {
      score,
      delta: score != null && before != null ? score - before : null,
      cur: boulderWindow(ascents, now - 30 * DAY, now + 1),
      prev: boulderWindow(ascents, now - 60 * DAY, now - 30 * DAY),
      projects: projects(ascents, now),
      gym: gym ? { id: gym.venueId!, name: gym.venueName ?? 'the gym' } : null,
    };
  }, [views, points, now]);

  return (
    <Card style={s.card}>
      <CardHead id="bouldering" note={use.last ? relative(use.last) : null} />
      <View style={s.stats}>
        <Num
          value={d.score != null ? formatLevel(d.score) : '—'}
          color={colors.accentText}
          label="performance score"
          compare={d.delta == null || Math.abs(d.delta) < 0.005 ? null : `${d.delta > 0 ? 'up' : 'down'} ${Math.abs(d.delta).toFixed(2)} in 30 days`}
          tone={d.delta == null ? null : d.delta > 0 ? 'up' : 'down'}
        />
        <Num value={d.cur.sent} label="boulders sent in the last 30 days" compare={vsBefore(d.cur.sent, d.prev.sent)} />
        <Num value={d.cur.flashed} label={`of them flashed`} compare={d.cur.sent ? `${Math.round((100 * d.cur.flashed) / d.cur.sent)}%` : null} />
      </View>
      {d.projects.length ? (
        <View style={s.list}>
          <T v="caption" color={colors.text3}>
            PROJECTS
          </T>
          {d.projects.map((p) => (
            <View key={p.route.id} style={s.listRow}>
              <View style={[s.dot, { backgroundColor: p.route.color || colors.line2 }]} />
              <T v="bodyMed" style={{ width: 40 }}>
                {p.route.grade}
              </T>
              <T v="small" color={colors.text2} style={{ flex: 1 }} numberOfLines={1}>
                {p.route.name ?? p.route.zone ?? 'Boulder'}
              </T>
              <T v="small" color={colors.text3}>
                {`${p.sessions} ${p.sessions === 1 ? 'session' : 'sessions'} · ${p.tries} tries`}
              </T>
            </View>
          ))}
        </View>
      ) : null}
      {d.gym ? <Action label={`Start at ${d.gym.name}`} icon="play" onPress={() => actions.startAt(d.gym!.id, d.gym!.name)} /> : null}
    </Card>
  );
}

function TrainingCard({ use, views, now, actions }: CardProps) {
  const d = useMemo(() => {
    const trained = views.filter((v) => v.training.length);
    const week = trained.filter((v) => v.start > now - 7 * DAY);
    const before = trained.filter((v) => v.start <= now - 7 * DAY && v.start > now - 63 * DAY).length / 8;
    const last = trained[0] ?? null;
    const sum = last ? summariseTraining(last.training) : null;
    const loads = last ? last.training.filter((t) => t.loadKg !== 0) : [];
    const top = loads.reduce<(typeof loads)[number] | null>((b, t) => (!b || t.loadKg > b.loadKg ? t : b), null);
    return { week: week.length, sets: week.reduce((n, v) => n + v.training.length, 0), usual: before, last, sum, top };
  }, [views, now]);
  return (
    <Card style={s.card}>
      <CardHead id="training" note={use.last ? relative(use.last) : null} />
      <View style={s.stats}>
        <Num value={d.week} label={d.week === 1 ? 'session in the last 7 days' : 'sessions in the last 7 days'} compare={d.usual ? `usually ${d.usual.toFixed(1)} a week` : null} />
        <Num value={d.sets} label="sets in them" />
      </View>
      {d.last && d.sum ? (
        <View style={s.list}>
          <T v="caption" color={colors.text3}>
            LAST TIME
          </T>
          <T v="bodyMed" numberOfLines={1}>
            {d.sum.workouts[0] ?? d.sum.exercises.slice(0, 2).join(', ')}
          </T>
          <T v="small" color={colors.text2} numberOfLines={1}>
            {`${d.sum.sets} sets${d.top ? ` · ${d.top.exerciseName} ${d.top.loadKg > 0 ? '+' : ''}${d.top.loadKg} kg` : ''}${d.top?.positionName ? ` on ${d.top.positionName}` : ''}`}
          </T>
        </View>
      ) : null}
      <Action label={d.sum?.workouts[0] ? `Again: ${d.sum.workouts[0]}` : 'Train'} icon="barbell-outline" onPress={actions.start} />
    </Card>
  );
}

function MoonCard({ use, views, now }: CardProps) {
  const d = useMemo(() => {
    const all = views.flatMap((v) => v.moon);
    const cur = summariseMoon(all.filter((e) => e.dateMs > now - 30 * DAY));
    const prev = summariseMoon(all.filter((e) => e.dateMs <= now - 30 * DAY && e.dateMs > now - 60 * DAY));
    const year = summariseMoon(all.filter((e) => e.dateMs > now - 365 * DAY));
    const recent: MoonEntry[] = all.filter((e) => e.outcome !== 'attempt').slice(0, 2);
    return { cur, prev, year, recent };
  }, [views, now]);
  return (
    <Card style={s.card}>
      <CardHead id="moonboard" note={use.last ? relative(use.last) : null} />
      <View style={s.stats}>
        <Num value={d.cur.sends} label="problems sent in the last 30 days" compare={vsBefore(d.cur.sends, d.prev.sends)} />
        <Num value={d.cur.bestGrade ?? '—'} label="hardest of them" compare={d.prev.bestGrade ? `${d.prev.bestGrade} the 30 days before` : null} />
        <Num value={d.year.bestGrade ?? '—'} label="hardest in 12 months" />
      </View>
      <ReadLine link={use.link} source="MoonBoard" />
    </Card>
  );
}

function OutdoorCard({ use, views, now, source }: CardProps & { source: 'font' | 'outdoor' }) {
  const d = useMemo(() => {
    const ticks =
      source === 'font'
        ? views.flatMap((v) => v.bleau.map((e) => ({ grade: e.grade, ts: e.dateMs, where: e.areaName, flash: e.style === 'first attempt' })))
        : views.flatMap((v) => v.topo.map((e) => ({ grade: e.grade, ts: e.dateMs, where: e.crag, flash: e.style === 'flash' || e.style === 'onsight' })));
    const year = ticks.filter((t) => t.ts > now - 365 * DAY);
    const best = year.reduce<(typeof year)[number] | null>((b, t) => (!b || gradeRank(t.grade) > gradeRank(b.grade) ? t : b), null);
    const lastDay = ticks[0] ?? null;
    const lastTrip = lastDay ? ticks.filter((t) => t.ts === lastDay.ts) : [];
    const days = new Set(year.map((t) => ymd(new Date(t.ts)))).size;
    return { year: year.length, best, days, flashes: year.filter((t) => t.flash).length, lastTrip, lastDay };
  }, [views, now, source]);
  const name = source === 'font' ? 'bleau.info' : 'The Topo';
  return (
    <Card style={s.card}>
      <CardHead id={source} note={use.last ? relative(use.last) : null} />
      {d.lastDay ? (
        <>
          <View style={s.stats}>
            <Num value={d.year} label="problems ticked in 12 months" />
            <Num value={d.days} label={d.days === 1 ? 'day out' : 'days out'} />
            <Num value={d.best?.grade ?? '—'} label="hardest of them" />
          </View>
          <View style={s.list}>
            <T v="caption" color={colors.text3}>
              LAST DAY OUT
            </T>
            <T v="small" color={colors.text2} numberOfLines={1}>
              {`${prettyDay(ymd(new Date(d.lastDay.ts)))} · ${d.lastDay.where} · ${d.lastTrip.length} ticks, best ${d.lastTrip.reduce((b, t) => (gradeRank(t.grade) > gradeRank(b) ? t.grade : b), d.lastTrip[0].grade)}`}
            </T>
          </View>
        </>
      ) : (
        <T v="small" color={colors.text3}>
          Nothing ticked yet. Your ticks on {name} show up here once read.
        </T>
      )}
      <ReadLine link={use.link} source={name} />
    </Card>
  );
}

const s = StyleSheet.create({
  header: { backgroundColor: colors.card, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, paddingHorizontal: space.lg, paddingBottom: space.lg, flexDirection: 'row', alignItems: 'center' },
  start: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.accent, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.lg, overflow: 'hidden' },
  card: { gap: space.sm },
  lastCard: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, gap: 2, overflow: 'hidden' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center' },
  stats: { flexDirection: 'row', gap: space.md, marginTop: space.xs, alignItems: 'flex-start' },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 4 },
  dayCell: { width: '100%', height: 44, borderRadius: radius.sm, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', gap: 1 },
  dayOn: { backgroundColor: colors.accentSoft },
  dayToday: { borderWidth: 1.5, borderColor: colors.accent },
  kind: { flexDirection: 'row', alignItems: 'center' },
  list: { marginTop: space.xs, paddingTop: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line, gap: 4 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  dot: { width: 10, height: 10, borderRadius: 5 },
  action: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: space.xs, paddingVertical: 6 },
  startRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
});
