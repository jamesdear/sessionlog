import React, { useState } from 'react';
import { type LayoutChangeEvent, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, fonts } from '../../theme';

/** Charts for the stats page, drawn in SVG. Values on the y axis are V grades. */

const PAD = { l: 34, r: 8, t: 8, b: 22 };
const GRID = colors.line;
const AXIS_TEXT = colors.text3;

function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(0);
  return [w, (e) => setW(Math.round(e.nativeEvent.layout.width))];
}

/** Whole-grade ticks covering [lo, hi], at most ~5. */
function gradeTicks(lo: number, hi: number) {
  const step = Math.max(1, Math.ceil((hi - lo) / 5));
  const out: number[] = [];
  for (let v = Math.ceil(lo); v <= hi; v += step) out.push(v);
  return out;
}

export type TimePoint = { ts: number; value: number; lo?: number; hi?: number; breakBefore?: boolean; weight?: number };

/**
 * A value over time, with an optional shaded band (lo–hi). The line and band break where a
 * point has breakBefore. `gaps` (breaks in climbing) are greyed, whether or not the line
 * breaks there. Dots are drawn when points carry a weight (dot area grows with it). `until`
 * extends the time axis past the last point (e.g. to today), leaving the stretch empty.
 */
export function TimeChart({
  points,
  gaps = [],
  until,
  height = 180,
  color = colors.accent,
  dots = false,
}: {
  points: TimePoint[];
  gaps?: { from: number; to: number }[];
  until?: number;
  height?: number;
  color?: string;
  dots?: boolean;
}) {
  const [width, onLayout] = useWidth();
  if (!points.length) return <View style={{ height }} onLayout={onLayout} />;
  const t0 = points[0].ts;
  const t1 = Math.max(points[points.length - 1].ts, until ?? -Infinity);
  const vals = points.flatMap((p) => [p.lo ?? p.value, p.hi ?? p.value]);
  const yLo = Math.floor(Math.min(...vals) * 2) / 2 - 0.25;
  const yHi = Math.ceil(Math.max(...vals) * 2) / 2 + 0.25;
  const iw = Math.max(1, width - PAD.l - PAD.r);
  const ih = height - PAD.t - PAD.b;
  const x = (ts: number) => PAD.l + (t1 > t0 ? ((ts - t0) / (t1 - t0)) * iw : iw / 2);
  const y = (v: number) => PAD.t + ((yHi - v) / (yHi - yLo)) * ih;

  // split into runs at breaks
  const runs: TimePoint[][] = [];
  for (const p of points) {
    if (!runs.length || p.breakBefore) runs.push([]);
    runs[runs.length - 1].push(p);
  }
  const line = (run: TimePoint[]) => run.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)},${y(p.value).toFixed(1)}`).join('');
  const band = (run: TimePoint[]) =>
    run[0].lo == null
      ? null
      : run.map((p, i) => `${i ? 'L' : 'M'}${x(p.ts).toFixed(1)},${y(p.hi!).toFixed(1)}`).join('') +
        [...run].reverse().map((p) => `L${x(p.ts).toFixed(1)},${y(p.lo!).toFixed(1)}`).join('') +
        'Z';

  const years: number[] = [];
  for (let yr = new Date(t0).getFullYear() + 1; yr <= new Date(t1).getFullYear(); yr++) years.push(yr);
  const maxW = Math.max(1, ...points.map((p) => p.weight ?? 0));

  return (
    <View style={{ height }} onLayout={onLayout}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {gradeTicks(yLo, yHi).map((v) => (
            <G key={v}>
              <Line x1={PAD.l} x2={width - PAD.r} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth={1} />
              <SvgText x={PAD.l - 6} y={y(v) + 4} fontSize={11} fontFamily={fonts.medium} fill={AXIS_TEXT} textAnchor="end">
                {`V${v}`}
              </SvgText>
            </G>
          ))}
          {years.map((yr) => {
            const xx = x(new Date(yr, 0, 1).getTime());
            return (
              <G key={yr}>
                <Line x1={xx} x2={xx} y1={PAD.t} y2={height - PAD.b} stroke={GRID} strokeWidth={1} strokeDasharray="2,3" />
                <SvgText x={xx} y={height - 6} fontSize={11} fontFamily={fonts.medium} fill={AXIS_TEXT} textAnchor="middle">
                  {String(yr)}
                </SvgText>
              </G>
            );
          })}
          {gaps
            .filter((g) => g.to > t0 && g.from < t1)
            .map((g, i) => {
              const a = x(Math.max(g.from, t0));
              const b = x(Math.min(g.to, t1));
              return <Rect key={`gap${i}`} x={a} y={PAD.t} width={Math.max(0, b - a)} height={ih} fill={colors.bg} />;
            })}
          {runs.map((run, i) => {
            // a lone point between breaks has no band to fill: show its interval as a bar
            if (run.length === 1 && run[0].lo != null)
              return <Line key={`b${i}`} x1={x(run[0].ts)} x2={x(run[0].ts)} y1={y(run[0].hi!)} y2={y(run[0].lo!)} stroke={color} strokeOpacity={0.3} strokeWidth={6} strokeLinecap="round" />;
            const d = band(run);
            return d ? <Path key={`b${i}`} d={d} fill={color} opacity={0.15} /> : null;
          })}
          {runs.map((run, i) => (
            <Path key={`l${i}`} d={line(run)} stroke={color} strokeWidth={2} fill="none" strokeLinejoin="round" />
          ))}
          {dots
            ? points.map((p, i) => (
                <Circle key={i} cx={x(p.ts)} cy={y(p.value)} r={2 + 5 * Math.sqrt((p.weight ?? 0) / maxW)} fill={color} stroke="#fff" strokeWidth={1} />
              ))
            : null}
        </Svg>
      ) : null}
    </View>
  );
}

export type IntervalItem = { label: string; value: number; lo: number; hi: number; weight: number; tone?: 'up' | 'down' | null };

/** One point and interval per category, over a reference band (e.g. my overall level). */
export function IntervalChart({
  items,
  reference,
  height = 210,
}: {
  items: IntervalItem[];
  reference?: { value: number; lo: number; hi: number };
  height?: number;
}) {
  const [width, onLayout] = useWidth();
  const pb = 46; // room for rotated labels
  const vals = items.flatMap((d) => [d.lo, d.hi]).concat(reference ? [reference.lo, reference.hi] : []);
  if (!items.length) return <View style={{ height }} onLayout={onLayout} />;
  const yLo = Math.floor(Math.min(...vals) * 2) / 2 - 0.25;
  const yHi = Math.ceil(Math.max(...vals) * 2) / 2 + 0.25;
  const iw = Math.max(1, width - PAD.l - PAD.r);
  const ih = height - PAD.t - pb;
  const step = iw / items.length;
  const x = (i: number) => PAD.l + step * (i + 0.5);
  const y = (v: number) => PAD.t + ((yHi - v) / (yHi - yLo)) * ih;
  const maxW = Math.max(1, ...items.map((d) => d.weight));
  const toneColor = (t: IntervalItem['tone']) => (t === 'up' ? colors.send : t === 'down' ? colors.danger : colors.accent);

  return (
    <View style={{ height }} onLayout={onLayout}>
      {width > 0 ? (
        <Svg width={width} height={height}>
          {gradeTicks(yLo, yHi).map((v) => (
            <G key={v}>
              <Line x1={PAD.l} x2={width - PAD.r} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth={1} />
              <SvgText x={PAD.l - 6} y={y(v) + 4} fontSize={11} fontFamily={fonts.medium} fill={AXIS_TEXT} textAnchor="end">
                {`V${v}`}
              </SvgText>
            </G>
          ))}
          {reference ? (
            <G>
              <Rect x={PAD.l} width={iw} y={y(reference.hi)} height={Math.max(0, y(reference.lo) - y(reference.hi))} fill={colors.ink} opacity={0.07} />
              <Line x1={PAD.l} x2={width - PAD.r} y1={y(reference.value)} y2={y(reference.value)} stroke={colors.text3} strokeDasharray="4,3" />
            </G>
          ) : null}
          {items.map((d, i) => {
            const c = toneColor(d.tone);
            return (
              <G key={d.label}>
                <Line x1={x(i)} x2={x(i)} y1={y(d.hi)} y2={y(d.lo)} stroke={c} strokeWidth={3} strokeLinecap="round" />
                <Circle cx={x(i)} cy={y(d.value)} r={3 + 4 * Math.sqrt(d.weight / maxW)} fill={c} stroke="#fff" strokeWidth={1.5} />
                <SvgText
                  x={x(i)}
                  y={height - pb + 12}
                  fontSize={11}
                  fontFamily={fonts.medium}
                  fill={colors.text2}
                  textAnchor="end"
                  transform={`rotate(-40 ${x(i)} ${height - pb + 12})`}
                >
                  {d.label}
                </SvgText>
              </G>
            );
          })}
        </Svg>
      ) : null}
    </View>
  );
}

/** Small bars, one per week, oldest first; the last (this week) is drawn lighter, as it isn't over. */
export function WeekBars({ weeks, height = 44 }: { weeks: { from: number; count: number }[]; height?: number }) {
  const max = Math.max(1, ...weeks.map((w) => w.count));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: 4 }}>
      {weeks.map((w, i) => (
        <View
          key={w.from}
          style={{
            flex: 1,
            height: w.count ? Math.max(4, (w.count / max) * height) : 2,
            borderRadius: 3,
            backgroundColor: w.count ? colors.ink3 : colors.line2,
            opacity: i === weeks.length - 1 ? 0.45 : 1,
          }}
        />
      ))}
    </View>
  );
}

export type PyramidItem = { label: string; flashed: number; sent: number; mark?: boolean };

/** Horizontal bars per grade, hardest at the top: flashes then other sends. `mark` flags a row (e.g. my level). */
export function PyramidBars({ rows }: { rows: PyramidItem[] }) {
  const max = Math.max(1, ...rows.map((r) => r.flashed + r.sent));
  return (
    <View style={{ gap: 6 }}>
      {rows.map((r) => (
        <View key={r.label} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <GradeLabel text={r.label} mark={r.mark} />
          <View style={{ flex: 1, flexDirection: 'row', height: 16 }}>
            {r.flashed ? <View style={{ flex: r.flashed / max, backgroundColor: colors.flash, borderTopLeftRadius: 4, borderBottomLeftRadius: 4 }} /> : null}
            {r.sent ? (
              <View
                style={{
                  flex: r.sent / max,
                  backgroundColor: colors.send,
                  borderTopLeftRadius: r.flashed ? 0 : 4,
                  borderBottomLeftRadius: r.flashed ? 0 : 4,
                  borderTopRightRadius: 4,
                  borderBottomRightRadius: 4,
                }}
              />
            ) : null}
            <View style={{ flex: Math.max(0, 1 - (r.flashed + r.sent) / max) }} />
          </View>
          <Text style={{ width: 28, textAlign: 'right', fontFamily: fonts.medium, fontSize: 12, color: colors.text2 }}>{r.flashed + r.sent}</Text>
        </View>
      ))}
    </View>
  );
}

function GradeLabel({ text, mark }: { text: string; mark?: boolean }) {
  return (
    <Text style={{ width: 40, fontFamily: mark ? fonts.bold : fonts.medium, fontSize: 12, color: mark ? colors.accentText : colors.text2 }}>
      {text}
    </Text>
  );
}
