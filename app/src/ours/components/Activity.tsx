import { MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, G, Mask, Path, Polyline, Rect } from 'react-native-svg';
import { Press, T } from '../../components/ui';
import { colors, radius, space } from '../../theme';
import { ACTIVITIES, activity, type Activity, type ActivityId } from '../activities';

/** An activity's icon: a MaterialCommunityIcons glyph, or one of our own outline drawings. */
export function ActivityIcon({ icon, size, color }: { icon: Activity['icon']; size: number; color: string }) {
  // drawn a size up: the board is wide and short, so at the same box it reads small
  if (icon === 'custom:hangboard') return <HangboardIcon size={Math.round(size * 1.3)} color={color} />;
  if (icon === 'custom:board') return <BoardIcon size={Math.round(size * 1.1)} color={color} />;
  if (icon === 'custom:bouldering') return <BoulderingIcon size={Math.round(size * 1.15)} color={color} />;
  return <MaterialCommunityIcons name={icon} size={size} color={color} />;
}

/**
 * A wooden hangboard in outline: the rounded board with its central hump, sloper corners,
 * a row of pockets either side of the middle and the two long edges along the bottom.
 */
function HangboardIcon({ size, color }: { size: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4.5 6.5 H8.5 Q12 4.4 15.5 6.5 H19.5 A3 3 0 0 1 22.5 9.5 V15.5 A3 3 0 0 1 19.5 18.5 H4.5 A3 3 0 0 1 1.5 15.5 V9.5 A3 3 0 0 1 4.5 6.5 Z" />
      <Path d="M3.8 9.7 Q5 8.7 6.2 9.7" />
      <Path d="M17.8 9.7 Q19 8.7 20.2 9.7" />
      <Path d="M5.6 12.2 H7.4" />
      <Path d="M9.2 12.2 H10.6" />
      <Path d="M13.4 12.2 H14.8" />
      <Path d="M16.6 12.2 H18.4" />
      <Path d="M4.2 15.4 H10.4" />
      <Path d="M13.6 15.4 H19.8" />
    </Svg>
  );
}

/**
 * Board climbing (MoonBoard, and later Kilter and the like): the board face-on, a framed panel
 * with a regular grid of holds, a few lit as a problem is, and the kickboard under it. A grid is
 * what every board shares and no gym wall has.
 */
const BOARD_LIT = new Set(['0,2', '1,1', '2,2', '3,0']);

function BoardIcon({ size, color }: { size: number; color: string }) {
  const holds = [];
  for (let r = 0; r < 4; r++)
    for (let c = 0; c < 4; c++) {
      const x = 6.4 + c * 3.73;
      const y = 5.6 + r * 3.4;
      holds.push(
        BOARD_LIT.has(`${r},${c}`) ? (
          <Circle key={`${r},${c}`} cx={x} cy={y} r={1.25} fill="none" stroke={color} strokeWidth={1.3} />
        ) : (
          <Circle key={`${r},${c}`} cx={x} cy={y} r={0.65} fill={color} />
        ),
      );
    }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={2.5} width={18} height={16.5} rx={1.5} fill="none" stroke={color} strokeWidth={1.5} />
      {holds}
      <Path d="M3 21.5 H21" stroke={color} strokeWidth={2} strokeLinecap="round" />
    </Svg>
  );
}

/**
 * Gym bouldering: a climber with a heel hooked on a volume, reaching up and away for the next
 * hold, in front of a pale wall. Traced from a competition photo (Wikimedia Commons, "2020-11-28 -
 * IFSC Euros - Combined W-L - Photo 245", CC0), then simplified to a pictogram. Volumes only exist
 * in gyms, so it can't be mistaken for a board, and nothing in it tops out. The wall's top slopes
 * so it isn't the board's square.
 *
 * Drawn in the photo's own coordinates. Each part is cut away (masked) around the parts in front
 * of it, so overlapping limbs stay apart on any background.
 */
type Part = { kind: 'path' | 'line' | 'head'; d?: string; pts?: string; w?: number; c?: [number, number, number]; opacity?: number };
const BOULDER_PARTS: Part[] = [
  { kind: 'path', d: 'M20 230 L745 40 L745 745 L20 745 Z', opacity: 0.28 }, // the wall
  { kind: 'path', d: 'M35 450 C25 400 80 330 180 290 C230 270 290 290 300 320 C305 350 270 380 220 400 C160 425 90 480 60 485 C40 487 37 470 35 450 Z' }, // the volume under the heel
  { kind: 'line', pts: '412,508 258,566 244,690', w: 88 }, // trailing leg
  { kind: 'line', pts: '565,395 445,498', w: 156 }, // body
  { kind: 'line', pts: '442,490 446,332 262,302 208,268', w: 88 }, // hooked leg: hip, knee, ankle, toe on the volume
  { kind: 'line', pts: '566,368 526,228 488,98', w: 78 }, // the arm reaching up
  { kind: 'head', c: [652, 338, 88] },
];
const BOULDER_GAP = 34;

function BoulderingIcon({ size, color }: { size: number; color: string }) {
  const uid = useId().replace(/:/g, '');
  const shape = (p: Part, fill: string, grow: number, key?: string | number) =>
    p.kind === 'path' ? (
      <Path key={key} d={p.d!} fill={fill} stroke={grow ? fill : 'none'} strokeWidth={grow} strokeLinejoin="round" />
    ) : p.kind === 'line' ? (
      <Polyline key={key} points={p.pts!} fill="none" stroke={fill} strokeWidth={p.w! + grow} strokeLinecap="round" strokeLinejoin="round" />
    ) : (
      <Circle key={key} cx={p.c![0]} cy={p.c![1]} r={p.c![2] + grow / 2} fill={fill} />
    );
  return (
    <Svg width={size} height={size} viewBox="20 35 730 730">
      <Defs>
        {BOULDER_PARTS.map((_, i) => (
          <Mask key={i} id={`${uid}m${i}`} maskUnits="userSpaceOnUse" x="-100" y="-100" width="1000" height="1000">
            <Rect x="-100" y="-100" width="1000" height="1000" fill="#fff" />
            {BOULDER_PARTS.slice(i + 1).map((q, j) => shape(q, '#000', BOULDER_GAP, j))}
          </Mask>
        ))}
      </Defs>
      {BOULDER_PARTS.map((p, i) => (
        <G key={i} mask={`url(#${uid}m${i})`} opacity={p.opacity ?? 1}>
          {shape(p, color, 0)}
        </G>
      ))}
    </Svg>
  );
}

/** Every kind of activity, as tiles to tap; the ones not loggable yet are greyed. */
export function ActivityGrid({
  onPick,
  active = [],
  activities = ACTIVITIES,
}: {
  onPick: (id: ActivityId) => void;
  active?: ActivityId[];
  activities?: Activity[];
}) {
  return (
    <View style={s.grid}>
      {activities.map((a) => {
        const on = active.includes(a.id);
        return (
          <Press
            key={a.id}
            onPress={a.available ? () => onPick(a.id) : undefined}
            disabled={!a.available}
            style={[s.tile, on && s.tileOn, !a.available && s.tileOff]}
          >
            <ActivityIcon icon={a.icon} size={26} color={a.available ? colors.navy : colors.text3} />
            <T v="smallMed" color={a.available ? colors.text : colors.text3} numberOfLines={2} style={{ textAlign: 'center', marginTop: space.xs }}>
              {a.label}
            </T>
            {!a.available ? (
              <T v="caption" color={colors.text3}>
                SOON
              </T>
            ) : null}
          </Press>
        );
      })}
    </View>
  );
}

/** A heading for one activity's part of a page: its icon, its name and an optional note. */
export function ActivityHeading({ id, note }: { id: ActivityId; note?: string | null }) {
  const a = activity(id);
  return (
    <View style={s.heading}>
      <ActivityIcon icon={a.icon} size={18} color={colors.navy3} />
      <T v="caption" color={colors.navy3} style={{ marginLeft: space.xs }}>
        {a.label.toUpperCase()}
      </T>
      {note ? (
        <T v="caption" color={colors.text3} numberOfLines={1} style={{ marginLeft: space.sm, flexShrink: 1 }}>
          {note.toUpperCase()}
        </T>
      ) : null}
    </View>
  );
}

/** One line in a session summary: what an activity came to. */
export function ActivityRow({ id, children }: { id: ActivityId; children: React.ReactNode }) {
  const a = activity(id);
  return (
    <View style={s.row}>
      <ActivityIcon icon={a.icon} size={20} color={colors.navy3} />
      <T v="bodyMed" style={{ marginLeft: space.sm, flex: 1 }} numberOfLines={1}>
        {a.label}
      </T>
      {children}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    width: '31.5%',
    aspectRatio: 1.05,
    borderRadius: radius.md,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    padding: space.xs,
    overflow: 'hidden',
  },
  tileOn: { backgroundColor: colors.sendSoft },
  tileOff: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line2, borderStyle: 'dashed' },
  heading: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.xs },
});
