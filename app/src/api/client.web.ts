/**
 * Signing in on the web: SessionLog's own accounts only (session.web.ts: Google, or a code sent
 * by email). The token goes to our own server wherever a call needs to say who it's for
 * (dataAuth). No other service is called from here.
 *
 * The names below are the ones the app's shared code asks (it also runs where another
 * service's account can be linked): here nothing else is ever linked.
 */
import { refreshAbout, restoreSl, signOutSl, slAbout, slToken } from './session';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

const authListeners = new Set<(signedIn: boolean) => void>();

/** Restore a saved session. Returns true when signed in. */
export async function restoreSession(): Promise<boolean> {
  if (!restoreSl()) return false;
  // still good? (a token signed out elsewhere, or run out); offline counts as yes
  return refreshAbout();
}

/** No other account is linked here. */
export const hasGymApp = () => false;
export const gymAppLogin = async (): Promise<string | null> => null;
export const linkGymAppAccount = async (_email: string, _password: string): Promise<void> => {
  throw new ApiError(400, 'Linking that account isn’t available here.');
};
export const forgetGymApp = async () => {};

/** Tell the app it's signed in (after a sign-in, session.web.ts). */
export function signedIn() {
  authListeners.forEach((l) => l(true));
}

export { slAbout };

export async function signIn(_email: string, _password: string): Promise<void> {
  throw new ApiError(400, 'Sign in with Google or an emailed code.');
}

export async function signOut() {
  await signOutSl();
  authListeners.forEach((l) => l(false));
}

export function onAuthChange(fn: (signedIn: boolean) => void) {
  authListeners.add(fn);
  return () => void authListeners.delete(fn);
}

/** The login for our own server: the SessionLog token. */
export async function currentAccess(): Promise<string> {
  const sl = slToken();
  if (!sl) throw new ApiError(401, 'Not signed in');
  return sl;
}

const notLinked = () => Promise.reject(new ApiError(401, 'No other account linked'));
export const apiGet = <T>(_path: string, _signal?: AbortSignal): Promise<T> => notLinked();
export const apiSend = <T>(_method: 'POST' | 'DELETE', _path: string, _body: object): Promise<T> => notLinked();
