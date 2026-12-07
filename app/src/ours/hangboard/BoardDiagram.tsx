import React, { memo } from 'react';
import { View } from 'react-native';
import Svg, { G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { board as boardOf, type Board, type BoardId, type Hold } from './boards';

/**
 * A board drawn front-on from its outline and hold shapes (boards.ts, catalogue.ts), its
 * holds tappable and the chosen one lit. The Edge board is drawn as one ledge of the
 * chosen depth; a board with no outline (hanging holds) isn't drawn.
 */

export const hasDiagram = (b: BoardId) => b === 'edges' || !!boardOf(b).outline;

type Props = {
  board: BoardId;
  /** The lit hold. */
  selected?: string | null;
  onPick?: (holdId: string) => void;
  /** On a dark background (the running timer). */
  dark?: boolean;
  width: number;
  /** For the Edge board: the depth to show. */
  mm?: number | null;
  /** The lit hold's colour (default: send green). */
  lit?: string;
};

const W = 1000;

/** The outline as a path on a W × h canvas. */
function outlinePath(b: Board, h: number): string[] {
  const o = b.outline!;
  if (o.shape === 'split' && o.gap) {
    const [g0, g1] = o.gap;
    const r = Math.min(h * (o.radius ?? 0.12), 60);
    return [roundRect(0, 0, g0 * W, h, r), roundRect(g1 * W, 0, W - g1 * W, h, r)];
  }
  const r = o.shape === 'stadium' ? h * Math.min(0.5, o.radius ?? 0.4) : Math.min(h * (o.radius ?? 0.12), 80);
  return [roundRect(0, 0, W, h, r)];
}

function roundRect(x: number, y: number, w: number, h: number, r: number) {
  return `M ${x + r} ${y} H ${x + w - r} A ${r} ${r} 0 0 1 ${x + w} ${y + r} V ${y + h - r} A ${r} ${r} 0 0 1 ${x + w - r} ${y + h} H ${x + r} A ${r} ${r} 0 0 1 ${x} ${y + h - r} V ${y + r} A ${r} ${r} 0 0 1 ${x + r} ${y} Z`;
}

export const BoardDiagram = memo(function BoardDiagram({ board, selected, onPick, dark, width, mm, lit = colors.send }: Props) {
  const wood = dark ? 'rgba(255,255,255,0.14)' : '#E9D7BC';
  const rim = dark ? 'rgba(255,255,255,0.35)' : '#C9AE88';
  const hole = dark ? 'rgba(1,0,36,0.5)' : '#B48E5E';
  const face = dark ? 'rgba(255,255,255,0.08)' : '#F3E6D2';
  if (board === 'edges') {
    // one edge, side-on: its depth as a ledge
    const d = Math.max(4, Math.min(40, mm ?? 20));
    return (
      <View style={{ alignSelf: 'center' }}>
        <Svg width={width} height={width * 0.22} viewBox="0 0 200 44">
          <Rect x={10} y={4} width={180} height={36} rx={6} fill={wood} stroke={rim} strokeWidth={1.5} />
          <Rect x={10} y={4} width={180} height={4 + d * 0.5} rx={3} fill={lit} opacity={0.9} />
          <SvgText x={100} y={36} fontSize={11} fontFamily={fonts.semibold} fill={dark ? '#fff' : colors.navy} textAnchor="middle">
            {mm != null ? `${mm} mm edge` : 'Edge'}
          </SvgText>
        </Svg>
      </View>
    );
  }
  const b = boardOf(board);
  if (!b.outline) return null;
  const h = (W * b.outline.hMm) / b.outline.wMm;
  const pad = 6;
  return (
    <View style={{ alignSelf: 'center' }}>
      <Svg width={width} height={(width * (h + 2 * pad)) / (W + 2 * pad)} viewBox={`${-pad} ${-pad} ${W + 2 * pad} ${h + 2 * pad}`}>
        {outlinePath(b, h).map((d, i) => (
          <Path key={i} d={d} fill={wood} stroke={rim} strokeWidth={4} />
        ))}
        {b.holds.map((hold) => (
          <HoldShapes key={hold.id} hold={hold} h={h} on={hold.id === selected} onPick={onPick} colors={{ lit, hole, face, rim, dark: !!dark }} />
        ))}
      </Svg>
    </View>
  );
});

function HoldShapes({
  hold,
  h,
  on,
  onPick,
  colors: c,
}: {
  hold: Hold;
  h: number;
  on: boolean;
  onPick?: (id: string) => void;
  colors: { lit: string; hole: string; face: string; rim: string; dark: boolean };
}) {
  if (!hold.shapes?.length) return null;
  // pockets and edges are cut in (dark); jugs, slopers and pinches stand out (light)
  const cut = hold.kind === 'pocket' || hold.kind === 'edge' || hold.kind == null;
  return (
    <G onPress={onPick ? () => onPick(hold.id) : undefined}>
      {hold.shapes.map(([x0, x1, y0, y1], k) => {
        const w = (x1 - x0) * W - 4;
        const ht = (y1 - y0) * h - 4;
        const r = hold.kind === 'pocket' ? Math.min(w, ht) / 2 : Math.min(14, ht / 2);
        return (
          <Rect
            key={k}
            x={x0 * W + 2}
            y={y0 * h + 2}
            width={Math.max(2, w)}
            height={Math.max(2, ht)}
            rx={r}
            fill={on ? c.lit : cut ? c.hole : c.face}
            stroke={on ? (c.dark ? '#fff' : colors.navy) : cut ? 'none' : c.rim}
            strokeWidth={on ? 6 : 2}
          />
        );
      })}
    </G>
  );
}
