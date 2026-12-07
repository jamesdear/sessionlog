/**
 * SessionLog's own sign-in on the web (server/accounts.py): Google, or a code sent by email.
 * It gives a SessionLog token ("sl_…"), kept in localStorage and sent to our own server
 * (dataAuth). A gym app linked as well keeps its own login alongside (client.web.ts).
 */

const STORE = 'sl.session';

/** listed: on the server's list, so offered other services (server/access.py, listed). */
export type About = { email: string | null; name: string | null; linked: boolean; listed?: boolean };
type Saved = About & { token: string };

let saved: Saved | null = null;

export class SessionError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function keep(s: Saved | null) {
  saved = s;
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
  } catch {
    // storage off: signed in until the tab closes
  }
}

export function restoreSl(): boolean {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Saved | null;
    if (s?.token?.startsWith('sl_')) saved = s;
  } catch {
    saved = null;
  }
  return !!saved;
}

/** The SessionLog token, if signed in that way. */
export const slToken = () => saved?.token ?? null;
export const slAbout = (): About | null => (saved ? { email: saved.email, name: saved.name, linked: saved.linked, listed: saved.listed } : null);

async function call<T>(path: string, body?: object, auth = false): Promise<T> {
  const res = await fetch(`/session${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(auth && saved ? { Authorization: `Bearer ${saved.token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new SessionError(res.status, (json as any)?.detail ?? `Sign-in failed (${res.status})`);
  return json as T;
}

/** Sign in with the ID token "Sign in with Google" gives. */
export async function signInGoogle(credential: string) {
  keep(await call<Saved>('/google', { credential }));
}

/** Ask for a code by email. */
export async function sendCode(email: string): Promise<string> {
  return (await call<{ message: string }>('/email', { email })).message;
}

export async function signInCode(email: string, code: string) {
  keep(await call<Saved>('/code', { email, code }));
}

/** Link a gym app's account (its login) to this person, where the server offers it. */
export async function linkGymApp(access: string) {
  const about = await call<About>('/gym-app', { login: `Bearer ${access}` }, true);
  if (saved) keep({ ...saved, ...about });
}

/** Ask the server who this is again (an account linked since, say). False if the token's no good. */
export async function refreshAbout(): Promise<boolean> {
  if (!saved) return false;
  try {
    const about = await call<About>('/me', undefined, true);
    keep({ ...saved, ...about });
    return true;
  } catch (e) {
    if (e instanceof SessionError && e.status === 401) {
      keep(null);
      return false;
    }
    return true; // offline or the server's down: still signed in
  }
}

export async function signOutSl() {
  if (!saved) return;
  const t = saved.token;
  keep(null);
  await fetch('/session/out', { method: 'POST', headers: { Authorization: `Bearer ${t}` } }).catch(() => {});
}
