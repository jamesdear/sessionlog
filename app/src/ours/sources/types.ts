import type { ComponentType } from 'react';

/**
 * Something that brings climbs in from elsewhere: a linked account, an importer. Each adds its
 * own rows to the Account screen and, if it keeps itself fresh, a hook that runs while the app
 * is open. What it reads goes into the stores the rest of the app shows (bleau/store.ts,
 * topo/store.ts, eighta/store.ts, moonboard/store.ts, and the climbs themselves).
 */
export type Source = {
  key: string;
  /** Its rows under Linked accounts. */
  Account?: ComponentType;
  /** Keeps it fresh while the app is open (called once, in the tab navigator). */
  useAutoSync?: () => void;
};

/** Signing in with another service's email and password, where that's a way in. */
export type PasswordSignIn = {
  /** The service, as the sign-in screen names it. */
  name: string;
  /** Said under the form. */
  note: string;
  signIn: (email: string, password: string) => Promise<void>;
};
