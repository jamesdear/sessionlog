import type { PasswordSignIn, Source } from './types';

export type { PasswordSignIn, Source };

/** Where climbs come in from besides logging them here (none yet beyond the importers). */
export const SOURCES: Source[] = [];

/** No other service's login is a way in: SessionLog's own accounts only. */
export const PASSWORD_SIGN_IN: PasswordSignIn | null = null;
