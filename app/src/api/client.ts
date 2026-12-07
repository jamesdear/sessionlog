/**
 * Signing in on the phone. SessionLog's own accounts are on the web for now (client.web.ts and
 * session.web.ts); the phone app doesn't sign in yet. The same names as the web's, so shared
 * code can ask.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
  }
}

const NOT_YET = 'The phone app can’t sign in yet. Use SessionLog on the web.';

export const restoreSession = async (): Promise<boolean> => false;
export const hasGymApp = () => false;
export const gymAppLogin = async (): Promise<string | null> => null;
export const linkGymAppAccount = async (_email: string, _password: string): Promise<void> => {
  throw new ApiError(400, NOT_YET);
};
export const forgetGymApp = async () => {};
export const signedIn = () => {};
export const slAbout = (): { email: string | null; name: string | null; linked: boolean; listed?: boolean } | null => null;

export async function signIn(_email: string, _password: string): Promise<void> {
  throw new ApiError(400, NOT_YET);
}

const authListeners = new Set<(signedIn: boolean) => void>();
export async function signOut() {
  authListeners.forEach((l) => l(false));
}
export function onAuthChange(fn: (signedIn: boolean) => void) {
  authListeners.add(fn);
  return () => void authListeners.delete(fn);
}

export async function currentAccess(): Promise<string> {
  throw new ApiError(401, 'Not signed in');
}

const notLinked = () => Promise.reject(new ApiError(401, 'Not signed in'));
export const apiGet = <T>(_path: string, _signal?: AbortSignal): Promise<T> => notLinked();
export const apiSend = <T>(_method: 'POST' | 'DELETE', _path: string, _body: object): Promise<T> => notLinked();
