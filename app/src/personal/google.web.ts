/**
 * Google sign-in for the Sheets backend, web build (Metro picks it over google.ts on web).
 *
 * A page on its own only gets an hour of Google access, and renewing it opens a pop-up that
 * browsers block unless you've just clicked: the sheet would stop every hour. So connecting
 * uses Google's code flow instead (a pop-up, from the click): the one-time code goes to our
 * data server (server/google_auth.py), which keeps the lasting grant and hands the page a fresh
 * hour's access when it asks. The grant is drive.file only, the same single-file scope as the
 * phone's.
 *
 * Google Cloud setup (once): Clients → Create client → Web application, with
 * https://sessionlog.io under "Authorised JavaScript origins". Its id is built in as
 * EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (the GOOGLE_WEB_CLIENT_ID Actions variable); its id and
 * secret are also Fly secrets on the data server.
 */

import { dataAuth } from '../api/dataAuth';

export const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = `${DRIVE_FILE} openid email`;
const CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? '';
const STORE = 'google.token';

type Saved = { token: string; expiresAt: number; email: string | null };

let gis: Promise<any> | null = null;
/** Load Google's script once. */
function loadGis(): Promise<any> {
  gis ??= new Promise((resolve, reject) => {
    const w = window as any;
    if (w.google?.accounts?.oauth2) return resolve(w.google.accounts.oauth2);
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve(w.google.accounts.oauth2);
    s.onerror = () => {
      gis = null;
      reject(new Error("Couldn't reach Google. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return gis;
}

function saved(): Saved | null {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? 'null');
  } catch {
    return null;
  }
}
function save(s: Saved | null) {
  try {
    if (s) localStorage.setItem(STORE, JSON.stringify(s));
    else localStorage.removeItem(STORE);
  } catch {
    // storage off: the token lasts until the tab closes
  }
}

/** Our data server's Google calls (server/google_auth.py), as the signed-in person. */
async function server(path: 'connect' | 'token' | 'disconnect', body?: object): Promise<Response> {
  try {
    return await fetch(`/data/google/${path}`, {
      method: 'POST',
      headers: { Authorization: await dataAuth(), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Couldn't reach SessionLog. Check your connection.");
  }
}

type Granted = { access_token: string; expires_in: number; email: string | null };

function keep(g: Granted): string {
  save({ token: g.access_token, expiresAt: Date.now() + Number(g.expires_in ?? 3600) * 1000, email: g.email });
  return g.access_token;
}

/** Google's code pop-up: the one-time code, or null if the user backed out. */
async function askForCode(): Promise<string | null> {
  if (!CLIENT_ID) throw new Error('Google sign-in isn’t set up for this site yet.');
  const oauth2 = await loadGis();
  return new Promise((resolve, reject) => {
    const client = oauth2.initCodeClient({
      client_id: CLIENT_ID,
      scope: SCOPES,
      ux_mode: 'popup',
      // consent every time: it's the only way Google hands over lasting access
      prompt: 'select_account consent',
      callback: (r: { code?: string; error?: string; error_description?: string }) => {
        if (r.code) resolve(r.code);
        else if (r.error === 'access_denied') resolve(null);
        else reject(new Error(r.error_description || 'Google sign-in failed.'));
      },
      error_callback: (e: { type?: string }) =>
        e?.type === 'popup_closed'
          ? resolve(null)
          : reject(
              new Error(
                e?.type === 'popup_failed_to_open' ? 'Your browser blocked Google’s sign-in window. Allow pop-ups for this site and try again.' : 'Google sign-in failed.',
              ),
            ),
    });
    client.requestCode();
  });
}

/** Interactive sign-in. Returns the account's email, or null if the user backed out. */
export async function signIn(): Promise<string | null> {
  const code = await askForCode();
  if (!code) return null;
  const r = await server('connect', { code });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Google sign-in failed.');
  keep(j as Granted);
  return (j as Granted).email;
}

export async function signOut() {
  save(null);
  try {
    await server('disconnect');
  } catch {
    // offline: the grant stays until it's revoked in the Google account
  }
}

/**
 * An access token for API calls. `stale` is a token the API just refused: it's dropped first.
 * Past its hour, our data server renews it with the lasting grant; no pop-up.
 */
export async function accessToken(stale?: string): Promise<string> {
  const s = saved();
  if (s && s.token !== stale && s.expiresAt - Date.now() > 60_000) return s.token;
  const r = await server('token');
  if (r.status === 404) {
    save(null);
    throw new Error('Connect the Google Sheet again (switch it off and on) so it can keep syncing.');
  }
  if (!r.ok) throw new Error('Couldn’t renew Google access just now. It will try again.');
  return keep((await r.json()) as Granted);
}
