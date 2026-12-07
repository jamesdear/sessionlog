import { ymd } from '../../lib/dates';
import { scoreAscents } from '../../lib/level';
import type { LocalAscent, Outcome } from '../../store/records';
import type { TrainingSet } from '../../store/training';
import type { BleauEntry } from '../bleau/store';
import { scoreBleau } from '../bleau/score';
import type { OurSessionView } from '../data';
import type { MoonEntry } from '../moonboard/model';
import type { TopoEntry } from '../topo/store';
import { scoreTopo } from '../topo/score';
import { DAY } from '../lib/dashboard';
import type { Links } from './usage';

/**
 * Made-up people for the Home lab (dev only): each a different mix of what the app does, so
 * Home can be seen as each would see it. Generated from a fixed seed relative to today, so a
 * person looks the same every time and their last session is always recent (or not, on purpose).
 * Gyms, crags and people are invented.
 */

export type MockPerson = {
  id: string;
  name: string;
  /** One line on who they are, shown under the switcher. */
  about: string;
  views: OurSessionView[];
  points: Map<string, number>;
  links: Links;
};

// ── Randomness and time ────────────────────────────────────────────────────

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type R = () => number;
const pick = <T>(r: R, xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
const int = (r: R, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

/** Local midnight `daysAgo` days before today. */
function midnight(now: number, daysAgo: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - daysAgo);
  return d.getTime();
}
const dow = (ts: number) => new Date(ts).getDay(); // 0 Sunday
const month = (ts: number) => new Date(ts).getMonth() + 1;

// ── Gyms and their boulders ────────────────────────────────────────────────

type Gym = { id: string; name: string; routes: LocalAscent['route'][] };
const COLORS = ['#E5484D', '#0075FF', '#45D27E', '#FEC61A', '#BB6BD9', '#111111', '#FF8A3D', '#F4F4F4'];
const ZONES = ['The Cave', 'Slab', 'Prow', 'Overhang', 'Comp wall', 'Arete'];

function gym(id: string, name: string, seed: number): Gym {
  const r = rng(seed);
  const routes = Array.from({ length: 90 }, (_, i) => {
    const v = Math.min(9, Math.floor(r() * r() * 10 + r() * 2)); // more easy than hard
    const zone = pick(r, ZONES);
    return {
      id: `${id}-r${i}`,
      name: `${zone} ${i + 1}`,
      color: pick(r, COLORS),
      zone,
      circuit: null,
      type: 'BOULDER',
      gi: v,
      grade: `V${v}`,
      system: 'HUECO',
    } as LocalAscent['route'];
  });
  return { id, name, routes };
}

const NORTHSIDE = gym('northside', 'Northside Boulders', 11);
const ARCHES = gym('arches', 'Railway Arches', 22);

/**
 * A gym session's climbs: around `level` (a V grade), easy ones sent, hard ones tried, and the
 * person's projects (routes above their level) tried each time until they go.
 */
function climbAt(r: R, g: Gym, start: number, level: number, projects: Map<string, LocalAscent['route']>, sentEver: Set<string>): LocalAscent[] {
  const out: LocalAscent[] = [];
  let t = start + 10 * 60_000;
  // the gym resets each zone every six weeks, a week apart: a route is new when its zone's set is
  const set = (x: LocalAscent['route']) => {
    const z = ZONES.indexOf(x.zone ?? '');
    return { ...x, id: `${x.id}-s${Math.floor((start / DAY + z * 7) / 42)}` };
  };
  for (const [id] of projects) if (!g.routes.some((x) => set(x).id === id)) projects.delete(id); // reset away
  const pool = g.routes.filter((x) => x.gi >= level - 3 && x.gi <= level + 1).map(set);
  const n = int(r, 7, 14);
  const today = new Set<string>();
  const projectList = [...projects.values()];
  const route = (i: number) => (i < projectList.length && r() < 0.8 ? projectList[i] : pick(r, pool));
  for (let i = 0; i < n; i++) {
    const rt = route(i);
    if (today.has(rt.id)) continue;
    today.add(rt.id);
    const gap = rt.gi - level;
    const pSend = gap <= -2 ? 0.97 : gap === -1 ? 0.85 : gap === 0 ? 0.55 : 0.18;
    const sent = r() < pSend;
    const fresh = !sentEver.has(rt.id) && !projects.has(rt.id);
    let outcome: Outcome = 'attempt';
    let tries = int(r, 2, 6);
    if (sentEver.has(rt.id) && !sent) continue; // nobody falls off their warm-ups
    if (sent) {
      outcome = fresh && r() < (gap < 0 ? 0.75 : 0.35) ? 'flash' : 'top';
      tries = outcome === 'flash' ? 1 : int(r, 2, 5);
      sentEver.add(rt.id);
      projects.delete(rt.id);
    } else if (gap >= 0 && projects.size < 3) projects.set(rt.id, rt);
    out.push({ id: `a-${rt.id}-${t}`, ts: t, outcome, tries, venueId: g.id, venueName: g.name, route: rt });
    t += int(r, 4, 11) * 60_000;
  }
  return out;
}

// ── Training, boards and outdoors ─────────────────────────────────────────

type Workout = { name: string; sets: { exercise: string; grip: string | null; kit: string; position: string | null; reps: number; onS: number | null; loadKg: number; mode: TrainingSet['loadMode'] }[] };

const MAX_HANGS: Workout = {
  name: 'Max hangs',
  sets: Array.from({ length: 6 }, () => ({ exercise: 'Hang', grip: 'Half crimp', kit: 'Beastmaker 1000', position: '20 mm edge', reps: 1, onS: 10, loadKg: 15, mode: 'body±' as const })),
};
const REPEATERS: Workout = {
  name: 'Repeaters',
  sets: Array.from({ length: 4 }, () => ({ exercise: 'Hang', grip: 'Open hand', kit: 'Beastmaker 1000', position: '20 mm edge', reps: 6, onS: 7, loadKg: 0, mode: 'body' as const })),
};
const PULL: Workout = {
  name: 'Pull day',
  sets: [
    ...Array.from({ length: 4 }, () => ({ exercise: 'Weighted pull-up', grip: null, kit: 'Pull-up bar', position: null, reps: 5, onS: null, loadKg: 20, mode: 'body±' as const })),
    ...Array.from({ length: 3 }, () => ({ exercise: 'Leg raise', grip: null, kit: 'Pull-up bar', position: null, reps: 10, onS: null, loadKg: 0, mode: 'body' as const })),
  ],
};

function train(r: R, sessionId: string, start: number, w: Workout, progress: number): TrainingSet[] {
  let t = start + 5 * 60_000;
  return w.sets.map((x, i) => {
    const loadKg = x.loadKg ? Math.round((x.loadKg + progress) * 2) / 2 : 0;
    const done = r() < 0.85 ? x.reps : Math.max(0, x.reps - int(r, 1, 2));
    const set: TrainingSet = {
      id: `${sessionId}-t${i}`,
      sessionId,
      ts: t,
      workoutId: w.name.toLowerCase().replace(/\s/g, '-'),
      workoutName: w.name,
      blockId: null,
      blockName: null,
      exerciseId: x.exercise.toLowerCase(),
      exerciseName: x.exercise,
      grip: x.grip,
      equipmentId: x.kit.toLowerCase(),
      equipmentName: x.kit,
      equipmentTypeId: x.onS ? 'hangboard' : 'bar',
      positionId: x.position,
      positionName: x.position,
      depthMm: x.position ? 20 : null,
      hand: 'both',
      loadKg,
      loadMode: x.mode,
      bodyweightKg: 68,
      reps: x.reps,
      onS: x.onS,
      offS: x.onS ? 3 : null,
      done,
      failedAtS: x.onS && done < x.reps ? int(r, 2, x.onS - 1) : null,
      notes: null,
      updatedAt: t,
    };
    t += (x.onS ? 3 : 2) * 60_000;
    return set;
  });
}

const MOON_V = ['V3', 'V4', 'V5', 'V6', 'V7', 'V8', 'V9'];
const MOON_FONT: Record<string, string> = { V3: '6A+', V4: '6B+', V5: '6C+', V6: '7A', V7: '7A+', V8: '7B', V9: '7B+' };
const MOON_NAMES = ['Lost in Space', 'Grey Matter', 'The Long Reach', 'Crimpy McCrimpface', 'Moonwalker', 'Dark Side', 'Tidal Lock', 'Low Orbit', 'Gravity Well', 'Regolith'];

function moon(r: R, day: number, level: number): MoonEntry[] {
  const n = int(r, 4, 9);
  return Array.from({ length: n }, (_, i) => {
    const vi = Math.max(0, Math.min(MOON_V.length - 1, level - 3 + int(r, -1, 2)));
    const grade = MOON_V[vi];
    const gap = vi - (level - 3);
    const outcome = r() < (gap <= 0 ? 0.85 : 0.35) ? (r() < 0.4 ? 'flash' : 'top') : 'attempt';
    const name = `${pick(r, MOON_NAMES)} ${int(r, 1, 40)}`;
    return {
      sourceId: `${ymd(new Date(day))}|${name}|40|${i}`,
      name,
      setter: 'Someone',
      dateMs: day,
      ymd: ymd(new Date(day)),
      font: MOON_FONT[grade],
      grade,
      userFont: null,
      outcome,
      tries: outcome === 'flash' ? 1 : int(r, 2, 8),
      label: outcome === 'flash' ? 'Flashed' : outcome === 'top' ? '> 3 tries' : 'Project',
      angle: 40,
      board: 'MoonBoard Masters 2019',
    } as MoonEntry;
  });
}

const FONT = ['5', '5+', '6a', '6a+', '6b', '6b+', '6c', '6c+', '7a', '7a+', '7b'];
const AREAS = ['Bas Cuvier', 'Franchard Isatis', 'Roche aux Sabots', 'Apremont', 'Cul de Chien', '95.2'];
const PROBLEMS = ['La Marie-Rose', 'Le Toit', "L'Arête", 'La Dalle', 'Le Surplomb', 'La Fissure', 'Le Bloc Rond', 'La Traversée', 'Le Dévers', "L'Angle"];
const STYLES: BleauEntry['style'][] = ['first attempt', 'second attempt', 'first day', 'after days'];

function fontDay(r: R, day: number, top: number): BleauEntry[] {
  const area = pick(r, AREAS);
  const n = int(r, 3, 8);
  return Array.from({ length: n }, (_, i) => {
    const gi = Math.max(0, Math.min(FONT.length - 1, top - int(r, 0, 4)));
    const id = `${area.toLowerCase().replace(/\W/g, '')}/${Math.floor(day / DAY)}${i}`;
    return {
      problemId: id,
      name: `${pick(r, PROBLEMS)} ${int(r, 1, 60)}`,
      grade: FONT[gi],
      areaId: area,
      areaName: area,
      ymd: ymd(new Date(day)),
      style: pick(r, STYLES),
      myGrade: null,
      rating: null,
      remark: null,
      dateMs: day,
    } as BleauEntry;
  });
}

const CRAGS = ['Stanage Plantation', 'Burbage North', 'Curbar', 'Caley', 'Almscliff'];

function topoDay(r: R, day: number, top: number): TopoEntry[] {
  const crag = pick(r, CRAGS);
  const n = int(r, 3, 7);
  return Array.from({ length: n }, (_, i) => {
    const gi = Math.max(0, Math.min(FONT.length - 1, top - int(r, 0, 3)));
    const style = pick(r, ['flash', 'redpoint', 'onsight', 'redpoint']);
    const name = `${pick(r, ['Crescent', 'Deliverance', 'Brad Pit', 'Ben’s Groove', 'Jasmine', 'Help the Aged'])} ${i + 1}`;
    const path = `${crag.toLowerCase().replace(/\W/g, '-')}/${name.toLowerCase().replace(/\W/g, '-')}`;
    return {
      id: `${path}@${ymd(new Date(day))}`,
      path,
      name,
      grade: FONT[gi].toUpperCase(),
      myGrade: null,
      crag,
      genre: 'Boulder',
      style,
      styleLabel: style === 'redpoint' ? 'Red point' : style[0].toUpperCase() + style.slice(1),
      comment: null,
      ymd: ymd(new Date(day)),
      dateMs: day,
    } as TopoEntry;
  });
}

// ── Building a person ──────────────────────────────────────────────────────

type DayPlan = {
  gym?: { g: Gym; level: number };
  train?: { w: Workout; progress: number };
  moon?: number;
  font?: number;
  topo?: number;
  /** Hour the session starts. */
  hour?: number;
};

/**
 * A person from a plan for each day (`daysAgo` from 0, today, back to `span`): what they did
 * that day, if anything. `openToday`: today's session is still going.
 */
function person(id: string, name: string, about: string, seed: number, span: number, plan: (daysAgo: number, day: number, r: R) => DayPlan | null, links: Links, now: number, openToday = false): MockPerson {
  const r = rng(seed);
  const projects = new Map<string, Map<string, LocalAscent['route']>>();
  const sentEver = new Set<string>();
  const views: OurSessionView[] = [];
  for (let ago = span; ago >= 0; ago--) {
    const day = midnight(now, ago);
    const p = plan(ago, day, r);
    if (!p) continue;
    const start = day + (p.hour ?? (dow(day) === 0 || dow(day) === 6 ? 10 : 18)) * 3600_000 + int(r, 0, 50) * 60_000;
    if (ago === 0 && start > now && !openToday) continue; // not yet
    const sid = `mock-${id}-${ago}`;
    const ascents = p.gym ? climbAt(r, p.gym.g, start, p.gym.level, projects.get(p.gym.g.id) ?? projects.set(p.gym.g.id, new Map()).get(p.gym.g.id)!, sentEver) : [];
    const training = p.train ? train(r, sid, ascents.length ? ascents[ascents.length - 1].ts + 10 * 60_000 : start, p.train.w, p.train.progress) : [];
    const moonE = p.moon != null ? moon(r, day, p.moon) : [];
    const bleau = p.font != null ? fontDay(r, day, p.font) : [];
    const topo = p.topo != null ? topoDay(r, day, p.topo) : [];
    const times = [start, ...ascents.map((a) => a.ts), ...training.map((t) => t.ts)];
    let end = Math.max(...times) + 15 * 60_000;
    if (moonE.length) end = Math.max(end, start + 90 * 60_000);
    if (bleau.length || topo.length) end = Math.max(end, start + 5 * 3600_000);
    const open = openToday && ago === 0;
    const realStart = open ? now - 50 * 60_000 : start;
    if (open) ascents.forEach((a, i) => (a.ts = realStart + (i + 1) * 5 * 60_000));
    const venue = p.gym?.g ?? (moonE.length ? NORTHSIDE : null);
    views.push({
      id: sid,
      session: null,
      start: realStart,
      end: open ? now : end,
      open,
      venueId: venue?.id ?? null,
      venueName: venue?.name ?? (p.train && !p.gym ? 'Home' : null),
      notes: null,
      ascents: open ? ascents.filter((a) => a.ts <= now) : ascents,
      moon: moonE,
      bleau,
      topo,
      training,
    } as OurSessionView);
  }
  views.reverse(); // newest first, as the app keeps them
  const ascents = views.flatMap((v) => v.ascents);
  const points = new Map([...scoreAscents(ascents), ...scoreBleau(views.flatMap((v) => v.bleau)), ...scoreTopo(views.flatMap((v) => v.topo))]);
  return { id, name, about, views, points, links };
}

/** Every made-up person, as of `now`. */
export function mockPeople(now: number): MockPerson[] {
  const hour = 3600_000;
  return [
    person(
      'gym',
      'Priya',
      'Gym only. Bouldering twice a week at one gym for 9 months, slowly getting stronger. No linked accounts.',
      1,
      270,
      (ago, day, r) => {
        const d = dow(day);
        if (!((d === 2 || d === 4) && r() < 0.85) && !(d === 6 && r() < 0.2)) return null;
        return { gym: { g: NORTHSIDE, level: 4 + Math.round((270 - ago) / 160) } };
      },
      {},
      now,
    ),
    person(
      'open',
      'Priya (mid-session)',
      'The same gym regular, 50 minutes into a session now.',
      1,
      270,
      (ago, day, r) => {
        if (ago === 0) return { gym: { g: NORTHSIDE, level: 5 } };
        const d = dow(day);
        if (!((d === 2 || d === 4) && r() < 0.85)) return null;
        return { gym: { g: NORTHSIDE, level: 4 + Math.round((270 - ago) / 160) } };
      },
      {},
      now,
      true,
    ),
    person(
      'all',
      'Tom',
      'Does everything: gym twice a week with a hangboard session after, MoonBoard on Fridays, Font in autumn and spring, the Peak in summer. Links bleau.info, The Topo and MoonBoard.',
      2,
      400,
      (ago, day, r) => {
        const d = dow(day);
        const m = month(day);
        const weekend = d === 0 || d === 6;
        if (weekend && (m === 10 || m === 11 || m === 3 || m === 4) && r() < 0.35) return { font: 7 + (r() < 0.2 ? 1 : 0), hour: 9 };
        if (weekend && m >= 5 && m <= 8 && r() < 0.3) return { topo: 6, hour: 10 };
        if ((d === 1 || d === 3) && r() < 0.8) return { gym: { g: ARCHES, level: 6 }, train: r() < 0.6 ? { w: pick(r, [MAX_HANGS, PULL]), progress: (400 - ago) / 80 } : undefined };
        if (d === 5 && r() < 0.7) return { moon: 7, hour: 19 };
        return null;
      },
      { font: { lastRead: now - 2 * DAY }, outdoor: { lastRead: now - 5 * hour }, moonboard: { lastRead: now - 9 * DAY } },
      now,
    ),
    person(
      'board',
      'Mei',
      'Boards and fingers: hangboard at home three times a week, MoonBoard twice, the gym about once a month.',
      3,
      200,
      (ago, day, r) => {
        const d = dow(day);
        if ((d === 1 || d === 3 || d === 5) && r() < 0.85) return { train: { w: pick(r, [MAX_HANGS, REPEATERS]), progress: (200 - ago) / 60 }, hour: 7 };
        if ((d === 2 || d === 6) && r() < 0.8) return { moon: 6 };
        if (d === 0 && r() < 0.25) return { gym: { g: ARCHES, level: 5 } };
        return null;
      },
      { moonboard: { lastRead: now - 1 * DAY } },
      now,
    ),
    person(
      'train',
      'Dan',
      'Only trains: hangboard and pull-ups at home, logged in the app. Never logs climbs.',
      4,
      120,
      (_ago, day, r) => {
        const d = dow(day);
        if ((d === 1 || d === 4) && r() < 0.9) return { train: { w: MAX_HANGS, progress: 0 }, hour: 7 };
        if (d === 6 && r() < 0.7) return { train: { w: PULL, progress: 0 }, hour: 9 };
        return null;
      },
      {},
      now,
    ),
    person(
      'font',
      'Sam',
      'Font weekender: lives near the forest, out most autumn and spring weekends. Used the gym last winter and stopped in June.',
      5,
      420,
      (ago, day, r) => {
        const d = dow(day);
        const m = month(day);
        const weekend = d === 0 || d === 6;
        if (weekend && m !== 7 && m !== 8 && r() < 0.6) return { font: 6, hour: 9 };
        if (ago > 180 && (d === 2 || d === 4) && r() < 0.6 && (m <= 5 || m >= 11)) return { gym: { g: NORTHSIDE, level: 4 } };
        return null;
      },
      { font: { lastRead: now - 3 * hour } },
      now,
    ),
    person(
      'lapsed',
      'Alex',
      'Lapsed: climbed twice a week for half a year, then nothing for the last 75 days.',
      6,
      260,
      (ago, day, r) => {
        const d = dow(day);
        if (ago < 75) return null;
        if ((d === 1 || d === 4) && r() < 0.85) return { gym: { g: ARCHES, level: 3 } };
        return null;
      },
      {},
      now,
    ),
    person(
      'linked',
      'Chris',
      'Just joined: two gym sessions this week, and linked bleau.info and The Topo, which haven’t been read yet.',
      7,
      6,
      (ago) => (ago === 5 || ago === 2 ? { gym: { g: NORTHSIDE, level: 3 } } : null),
      { font: { lastRead: null }, outdoor: { lastRead: null } },
      now,
    ),
    person('new', 'Jo', 'Brand new: signed up a minute ago, nothing logged, nothing linked.', 8, 0, () => null, {}, now),
  ];
}
