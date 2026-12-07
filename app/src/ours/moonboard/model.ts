import { Linking } from 'react-native';

/**
 * MoonBoard climbs, as SessionLog keeps them. MoonBoard stays where they're logged (its own app);
 * SessionLog only keeps a copy, so they show in the matching session and are never logged twice.
 * A logbook gives a date but no time of day, so a climb joins a session by place and day.
 */

export type MoonOutcome = 'flash' | 'top' | 'attempt';

export type MoonEntry = {
  /** Stable key (date|name|angle), so a re-import updates a climb instead of adding one. */
  sourceId: string;
  name: string;
  setter: string;
  /** Local midnight of the climb's date, and its YYYY-MM-DD, for joining to a session. */
  dateMs: number;
  ymd: string;
  /** The problem's grade: Font (7A+) and V (V7), as MoonBoard shows both. */
  font: string;
  grade: string;
  /** My own grade for it, when I gave one (Font), else null. */
  userFont: string | null;
  outcome: MoonOutcome;
  /** Attempts in the entry, including the send. */
  tries: number;
  /** MoonBoard's own words ("Flashed", "> 3 tries", "Project"…), kept for display. */
  label: string;
  angle: number;
  /** The hold set, e.g. "MoonBoard Masters 2019". */
  board: string;
};

export type RawEntry = {
  sourceId: string;
  name: string;
  date: string;
  setter: string;
  grade: string;
  userGrade: string | null;
  label: string;
  tries: number | null;
  angle: number;
  board: string;
};

/** How a MoonBoard try-label maps to an outcome and a tries count. Pure, so it's unit-tested. */
export function readLabel(label: string, tries: number | null): { outcome: MoonOutcome; tries: number } {
  switch (label) {
    case 'Flashed':
    case 'Session Flash':
      return { outcome: 'flash', tries: 1 };
    case '2nd try':
      return { outcome: 'top', tries: tries ?? 2 };
    case '3rd try':
      return { outcome: 'top', tries: tries ?? 3 };
    case '> 3 tries':
      return { outcome: 'top', tries: tries ?? 4 };
    case 'Project':
    case 'Fail':
      return { outcome: 'attempt', tries: tries ?? 1 };
    default:
      return { outcome: 'attempt', tries: tries ?? 1 };
  }
}

/** Split MoonBoard's "7A+/V7" into its Font and V parts; V is what we show as the grade. */
const vOf = (g: string | null) => (g ? (g.split('/')[1] ?? g) : null);
const fontOf = (g: string | null) => (g ? (g.split('/')[0] ?? g) : '?');

export function normalise(r: RawEntry): MoonEntry {
  const [y, m, d] = r.date.split('-').map(Number);
  const { outcome, tries } = readLabel(r.label, r.tries);
  return {
    sourceId: r.sourceId,
    name: r.name,
    setter: r.setter,
    dateMs: new Date(y, m - 1, d).getTime(),
    ymd: r.date,
    font: fontOf(r.grade),
    grade: vOf(r.grade) ?? '?',
    userFont: r.userGrade ? fontOf(r.userGrade) : null,
    outcome,
    tries,
    label: r.label,
    angle: r.angle,
    board: r.board,
  };
}

/** The number in a V-grade ("V7" → 7, "V?" → -1), for ordering. */
const vNum = (g: string) => (/^V\d+$/.test(g) ? Number(g.slice(1)) : -1);

/** A day's MoonBoard climbs at a glance, kept apart from the bouldering numbers. */
export function summariseMoon(entries: MoonEntry[]) {
  const sends = entries.filter((e) => e.outcome !== 'attempt');
  const best = sends.reduce<MoonEntry | null>((b, e) => (!b || vNum(e.grade) > vNum(b.grade) ? e : b), null);
  return {
    count: entries.length,
    sends: sends.length,
    flashes: entries.filter((e) => e.outcome === 'flash').length,
    bestGrade: best?.grade ?? null,
  };
}

/** Open the official MoonBoard app, where climbs are logged (falls back to its store page). */
export function openMoonApp() {
  const pkg = 'com.trainingboard.moon';
  // android-app:// launches the installed app via ACTION_VIEW, which is what openURL does.
  Linking.openURL(`android-app://${pkg}`).catch(() => Linking.openURL(`market://details?id=${pkg}`).catch(() => {}));
}
