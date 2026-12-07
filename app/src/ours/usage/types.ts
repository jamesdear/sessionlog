/** server/usage.py's summary. Times are seconds since the epoch; days are UTC dates. */
export type Usage = {
  now: number;
  days: number;
  people: { email: string; lastSeen: number; day: number; week: number; month: number }[];
  daily: { day: string; requests: number; people: number }[];
  areas: { area: string; requests: number }[];
  refused: { email: string; lastAt: number; count: number }[];
  /** Password sign-ins on the site, newest first; reason is the other service's (invalid_grant: wrong email or password). */
  signins?: { at: number; username: string; ok: boolean; reason: string | null }[];
};
