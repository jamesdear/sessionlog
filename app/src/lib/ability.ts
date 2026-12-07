// Ability categories, leaderboard filter options and number formatting shared by
// the profile, rankings and leaderboard screens.

export const CATEGORIES = ['BEGINNER', 'NOVICE', 'INTERMEDIATE', 'ADVANCED', 'ELITE'];

export const CATEGORY_COLORS: Record<string, string> = {
  BEGINNER: '#45D27E',
  NOVICE: '#2C8DFF',
  INTERMEDIATE: '#FFA41B',
  ADVANCED: '#EB5757',
  ELITE: '#BB6BD9',
  PROFESSIONAL: '#E8B400',
};

export type Option = { key: string | null; label: string; short: string };

// Values observed in the API: age_category ADULT | YOUTH | VET, gender MALE | FEMALE | OTHER.
export const AGES: Option[] = [
  { key: null, label: 'All ages', short: 'All ages' },
  { key: 'YOUTH', label: 'Youth (16 or under)', short: 'Youth' },
  { key: 'ADULT', label: 'Adult (17 to 49)', short: 'Adult (17 to 49)' },
  { key: 'VET', label: 'Veteran (50+)', short: 'Veteran' },
];

export const GENDERS: Option[] = [
  { key: null, label: 'All genders', short: 'All genders' },
  { key: 'MALE', label: 'Male', short: 'Male' },
  { key: 'FEMALE', label: 'Female', short: 'Female' },
  { key: 'OTHER', label: 'Other', short: 'Other' },
];

export const ABILITIES: Option[] = [
  { key: null, label: 'All abilities', short: 'All abilities' },
  ...[...CATEGORIES, 'PROFESSIONAL'].map((c) => ({ key: c, label: titleOf(c), short: titleOf(c) })),
];

function titleOf(c: string) {
  return c.charAt(0) + c.slice(1).toLowerCase();
}

/** 1 → "1st", 12 → "12th", 5638 → "5,638th" */
export function ordinal(n: number) {
  const v = n % 100;
  const suffix = v >= 11 && v <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return fmt(n) + suffix;
}

/** 83625 → "83,625" (no Intl dependency) */
export function fmt(n: number) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Days left until the 1st of next month (monthly boards reset then). */
export function daysToMonthEnd(now = new Date()) {
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  // whole days, as the reference app shows it (27 Nov evening → "3 days")
  return Math.max(1, Math.floor((next.getTime() - now.getTime()) / 86_400_000));
}
