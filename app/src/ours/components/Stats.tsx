import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Card, Empty, Swatch, T, titleCase } from '../../components/ui';
import { useMyAscents } from '../../data/hooks';
import { monthName, prettyDay, ymd } from '../../lib/dates';
import { byAngle, fitFlash, flashRows, levelAt, levelSeries, sessionGaps } from '../../lib/flash';
import { formatLevel } from '../../lib/level';
import { currentScore, scoreSeries } from '../../lib/scoreTrend';
import { syncRouteTraits, useRouteTraits, useRouteTraitsProgress } from '../../personal/routeTraits';
import { colors, radius, space, type } from '../../theme';
import { ActivityHeading } from './Activity';
import { useOurPoints, useOutdoorScored } from '../data';
import { IntervalChart, PyramidBars, TimeChart } from './Charts';
import { boulderWindow, DAY, hardest, pyramid, vLabel, type Hardest } from '../lib/dashboard';

/**
 * The Log's Stats view: how my climbing has gone, in detail. Bouldering for now; more
 * activities add their own sections.
 *
 *   Recent         flash level and score now, hardest sends, the last 30 days, the grade pyramid
 *   Flash level    the flash model's L(t): the V grade I flash half the time (lib/flash)
 *   By climb type  that grade per wall angle, from climbers' votes (lib/flash, personal/routeTraits)
 *   Performance    the time-discounted score, a score not a prediction (lib/scoreTrend)
 */
export function StatsView() {
  const insets = useSafeAreaInsets();
  const ascents = useMyAscents();
  const points = useOurPoints(); // gym sends and outdoor ticks
  const outdoor = useOutdoorScored();
  const traits = useRouteTraits();
  const progress = useRouteTraitsProgress();
  const [now] = useState(() => Date.now()); // fixed while the page is open

  const boulderIds = useMemo(
    () => [...new Set(ascents.filter((a) => a.route.type === 'BOULDER' && a.route.system === 'HUECO').map((a) => a.route.id))],
    [ascents],
  );
  useEffect(() => {
    if (boulderIds.length) syncRouteTraits(boulderIds);
  }, [boulderIds]);

  // the time charts run to today; breaks in climbing (over 60 days with no session) are greyed
  const gaps = useMemo(() => sessionGaps(ascents, now), [ascents, now]);
  // the level over time doesn't depend on traits, so it doesn't refit as they arrive
  const base = useMemo(() => {
    const { rows, t0 } = flashRows(ascents, new Map());
    const fit = fitFlash(rows, t0);
    if (!fit) return null;
    const series = levelSeries(fit, gaps);
    const end = series[series.length - 1];
    return { fit, series, before: end ? levelAt(fit, end.ts - 91 * DAY) : null };
  }, [ascents, gaps]);
  const angles = useMemo(() => {
    const { rows, t0 } = flashRows(ascents, traits);
    const fit = fitFlash(rows, t0, true);
    return fit && fit.angles.length ? byAngle(fit) : null;
  }, [ascents, traits]);
  // the performance score counts outdoor ticks (bleau.info, The Topo) with gym sends
  const scored = useMemo(() => [...ascents, ...outdoor], [ascents, outdoor]);
  const boulder = useMemo(() => {
    const since = now - 90 * DAY;
    return {
      score: currentScore(scored, points, now),
      scoreBefore: currentScore(scored, points, now - 30 * DAY),
      series: scoreSeries(scored, points, now),
      hardest: hardest(ascents, since),
      hardestFlash: hardest(ascents, since, true),
      cur: boulderWindow(ascents, now - 30 * DAY, now + 1),
      prev: boulderWindow(ascents, now - 60 * DAY, now - 30 * DAY),
      pyramid: pyramid(ascents, since),
    };
  }, [ascents, scored, points, now]);

  const last = base?.series[base.series.length - 1];
  const levelGrade = last ? Math.round(last.value) : null;
  const lastDate = last ? new Date(last.ts) : null;
  const asOf = lastDate
    ? `${monthName(lastDate.getMonth() + 1).slice(0, 3)}${lastDate.getFullYear() !== new Date(now).getFullYear() ? ' ' + lastDate.getFullYear() : ''}`
    : '';

  const pad = { padding: space.lg, gap: space.md, paddingBottom: insets.bottom + space.xxl };
  if (!ascents.some((a) => a.route.type === 'BOULDER')) {
    return (
      <ScrollView contentContainerStyle={pad}>
        <Empty icon="analytics-outline" title="No stats yet" body="Log some climbs in a session and your numbers show up here." />
      </ScrollView>
    );
  }

  return (
    <ScrollView contentContainerStyle={pad}>
      <ActivityHeading id="bouldering" />
      <View style={s.tiles}>
        <Tile
          label="Flash level"
          value={last ? formatLevel(last.value) : '—'}
          color={colors.accentText}
          delta={last && base?.before ? last.value - base.before.value : null}
          deltaLabel="3 mo"
        />
        <Tile
          label="Performance score"
          value={boulder.score != null ? formatLevel(boulder.score) : '—'}
          color={colors.ink}
          delta={boulder.score != null && boulder.scoreBefore != null ? boulder.score - boulder.scoreBefore : null}
          deltaLabel="30 days"
        />
        <HardestTile label="Hardest send, 90d" h={boulder.hardest} />
        <HardestTile label="Hardest flash, 90d" h={boulder.hardestFlash} />
      </View>

      <Card style={s.card}>
        <View style={s.titleRow}>
          <T v="h3">Last 30 days</T>
          <T v="small" color={colors.text3}>
            the 30 before in grey
          </T>
        </View>
        <View style={s.stats}>
          <Figure value={boulder.cur.sent} prev={boulder.prev.sent} label="Routes sent" />
          <Figure value={pct(boulder.cur.flashed, boulder.cur.sent)} prev={pct(boulder.prev.flashed, boulder.prev.sent)} label="Flashed" />
          <Figure value={boulder.cur.unsent} prev={boulder.prev.unsent} label="Tried, unsent" />
        </View>
      </Card>

      <Card style={s.card}>
        <View style={s.titleRow}>
          <T v="h3">Grade pyramid</T>
          <T v="small" color={colors.text3}>
            routes sent, 90 days
          </T>
        </View>
        {boulder.pyramid.length ? (
          <>
            <PyramidBars rows={boulder.pyramid.map((r) => ({ label: vLabel(r.v), flashed: r.flashed, sent: r.sent, mark: r.v === levelGrade }))} />
            <T v="caption" color={colors.text3}>
              {`YELLOW: FLASHED · GREEN: SENT${levelGrade != null ? ' · BLUE: YOUR FLASH LEVEL' : ''}`}
            </T>
          </>
        ) : (
          <T v="small" color={colors.text3}>
            No V-graded sends in the last 90 days.
          </T>
        )}
      </Card>

      {!base ? (
        <Empty icon="analytics-outline" title="Not enough climbing yet" body="The flash level needs at least 30 sent boulders to fit." />
      ) : (
        <>
          <Card style={s.card}>
            <View style={s.titleRow}>
              <T v="h3">Flash level</T>
              {last ? (
                <View style={s.headline}>
                  <T v="small" color={colors.text3}>
                    {asOf}
                  </T>
                  <T v="grade" color={colors.accentText}>
                    {formatLevel(last.value)}
                  </T>
                </View>
              ) : null}
            </View>
            <T v="small" color={colors.text2}>
              The grade you flash half the time, with its 90% band. Fitted to every boulder you sent: harder grades are 4× less likely to flash per V
              grade.
            </T>
            <TimeChart
              points={base.series.map((p) => ({ ts: p.ts, value: p.value, lo: p.lo, hi: p.hi, breakBefore: p.breakBefore, weight: p.routes }))}
              gaps={gaps}
              until={now}
              dots
            />
            {last ? (
              <T v="caption" color={colors.text3}>
                {`${asOf.toUpperCase()} ${formatLevel(last.lo)}–${formatLevel(last.hi)} · DOTS: ROUTES SENT THAT MONTH · GREY: OVER 60 DAYS WITHOUT A SESSION`}
              </T>
            ) : null}
          </Card>

          <Card style={s.card}>
            <View style={s.titleRow}>
              <T v="h3">By climb type</T>
              {angles ? <T v="small" color={colors.text3}>{`average ${formatLevel(angles.reference.value)}`}</T> : null}
            </View>
            <T v="small" color={colors.text2}>
              Your flash grade on each wall angle over the last 12 months of climbing, from other climbers’ votes. The dashed line is your average
              across them; green or red means an angle differs from it by more than the noise.
            </T>
            {progress.running ? <T v="caption" color={colors.text3}>{`FETCHING ROUTE DATA ${progress.done}/${progress.total}`}</T> : null}
            {angles ? (
              <IntervalChart
                reference={angles.reference}
                items={angles.angles.map((a) => ({
                  label: titleCase(a.angle),
                  value: a.value,
                  lo: a.lo,
                  hi: a.hi,
                  weight: a.routes,
                  tone: a.offset.lo > 0 ? 'up' : a.offset.hi < 0 ? 'down' : null,
                }))}
              />
            ) : (
              <T v="small" color={colors.text3}>
                {progress.running ? 'Waiting for route data…' : 'No wall angle has 8 or more of your sent routes with votes yet.'}
              </T>
            )}
            {progress.error ? <T v="caption" color={colors.danger}>{progress.error.toUpperCase()}</T> : null}
          </Card>
        </>
      )}

      <Card style={s.card}>
        <View style={s.titleRow}>
          <T v="h3">Performance score</T>
          {boulder.score != null ? (
            <T v="grade" color={colors.ink}>
              {formatLevel(boulder.score)}
            </T>
          ) : null}
        </View>
        <T v="small" color={colors.text2}>
          Every send’s points (4× per V grade, more for a flash) added up, each halving every 4.2 months. A score, not a prediction: more climbing
          raises it.
        </T>
        {boulder.series.length ? (
          <TimeChart points={boulder.series.map((p) => ({ ts: p.ts, value: p.level }))} gaps={gaps} until={now} color={colors.ink3} />
        ) : null}
      </Card>
    </ScrollView>
  );
}

const pct = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : '—');

/** A figure with, optionally, the previous period's in grey beneath. */
export function Figure({ value, prev, label }: { value: string | number; prev?: string | number; label: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[type.stat, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {prev != null ? (
        <T v="smallMed" color={colors.text3}>
          {String(prev)}
        </T>
      ) : null}
      <T v="caption" color={colors.text3}>
        {label.toUpperCase()}
      </T>
    </View>
  );
}

function Tile({ label, value, color, delta, deltaLabel }: { label: string; value: string; color: string; delta: number | null; deltaLabel: string }) {
  const up = delta != null && delta >= 0.005;
  const down = delta != null && delta <= -0.005;
  return (
    <View style={s.tile}>
      <T v="caption" color={colors.text3}>
        {label.toUpperCase()}
      </T>
      <Text style={[type.stat, { color }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {delta != null ? (
        <T v="smallMed" color={up ? colors.send : down ? colors.danger : colors.text3}>
          {`${up ? '▲' : down ? '▼' : '='} ${Math.abs(delta).toFixed(2)} · ${deltaLabel}`}
        </T>
      ) : null}
    </View>
  );
}

function HardestTile({ label, h }: { label: string; h: Hardest | null }) {
  const a = h?.ascent;
  return (
    <View style={s.tile}>
      <T v="caption" color={colors.text3}>
        {label.toUpperCase()}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={[type.stat, { color: colors.send }]}>{a?.route.grade ?? '—'}</Text>
        {a ? <Swatch color={a.route.color} size={14} /> : null}
        {a?.outcome === 'flash' ? <MaterialCommunityIcons name="lightning-bolt" size={18} color="#C99500" /> : null}
      </View>
      {a ? (
        <T v="small" color={colors.text3} numberOfLines={1}>
          {prettyDay(ymd(new Date(a.ts)))}
        </T>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { gap: space.sm },
  headline: { flexDirection: 'row', alignItems: 'baseline', gap: space.xs },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  stats: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { width: '48.5%', backgroundColor: colors.card, borderRadius: radius.lg, padding: space.md, gap: 2, overflow: 'hidden' },
});
