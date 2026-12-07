import { useMemo } from 'react';
import { useLevelPoints, useSessions } from '../data/hooks';
import { levelOf } from '../lib/level';
import { useTrainingSets, type TrainingSet } from '../store/training';
import { attachBleau } from './bleau/join';
import { bleauKey, scoreBleau } from './bleau/score';
import { useBleau } from './bleau/store';
import { useMoon } from './moonboard/store';
import { attachMoon } from './moonboard/join';
import { attachTopo, type TopoView } from './topo/join';
import { scoreTopo, topoKey } from './topo/score';
import { useTopo } from './topo/store';
import { outdoorTicks } from './eighta/model';
import { useEighta } from './eighta/store';
import type { TopoEntry } from './topo/store';
import type { BleauEntry } from './bleau/store';
import { attachTraining } from './training/join';

/** The Topo's ticks with 8a.nu's alongside (each climb once: eighta/parse.ts). */
function useOutdoor(ticks: BleauEntry[]): TopoEntry[] {
  const topo = useTopo((s) => s.entries);
  const eighta = useEighta((s) => s.entries);
  const user = useEighta((s) => s.username);
  return useMemo(() => outdoorTicks(topo, eighta, user, ticks), [topo, eighta, user, ticks]);
}

/**
 * Our own session list: the shared one (climbs grouped into sessions) with each
 * session's MoonBoard climbs (see moonboard/join.ts), Fontainebleau ticks from bleau.info
 * (bleau/join.ts), other outdoor ticks from The Topo (topo/join.ts) and training sets (training/join.ts) attached. Ours screens read this in place of useSessions.
 */
export type OurSessionView = TopoView & { training: TrainingSet[] };

export function useOurSessions(): OurSessionView[] {
  const views = useSessions();
  const sets = useTrainingSets((s) => s.items);
  const ticks = useBleau((s) => s.entries);
  const topo = useOutdoor(ticks);
  const moon = useMoon((s) => s.entries);
  const board = useMoon((s) => s.place);
  return useMemo(
    () => attachTraining(attachTopo(attachBleau(attachMoon(views, moon, board), ticks), topo), sets),
    [views, moon, board, ticks, topo, sets],
  );
}

/**
 * Score points for everything that scores: gym sends by ascent id (lib/level.ts), Font ticks
 * by bleauKey (bleau/score.ts) and The Topo's boulders by topoKey (topo/score.ts), so they
 * all add up together.
 */
export function useOurPoints(): Map<string, number> {
  const gym = useLevelPoints();
  const ticks = useBleau((s) => s.entries);
  const topo = useOutdoor(ticks);
  return useMemo(() => new Map([...gym, ...scoreBleau(ticks), ...scoreTopo(topo)]), [gym, ticks, topo]);
}

/** Every scored thing outside the gym, as (key, time), for the performance score over time. */
export function useOutdoorScored(): { id: string; ts: number }[] {
  const ticks = useBleau((s) => s.entries);
  const topo = useOutdoor(ticks);
  return useMemo(
    () => [...ticks.map((e) => ({ id: bleauKey(e), ts: e.dateMs })), ...topo.map((e) => ({ id: topoKey(e), ts: e.dateMs }))],
    [ticks, topo],
  );
}

/** A session's score from all its scoring climbs, gym and outdoor, and how many there are. */
export function sessionScore(v: Pick<OurSessionView, 'ascents' | 'bleau' | 'topo'>, points: Map<string, number>) {
  let sum = 0;
  let count = 0;
  for (const k of [...v.ascents.map((a) => a.id), ...v.bleau.map(bleauKey), ...v.topo.map(topoKey)]) {
    const p = points.get(k);
    if (p) {
      sum += p;
      count++;
    }
  }
  return { level: levelOf(sum), count };
}
