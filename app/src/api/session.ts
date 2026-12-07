/**
 * SessionLog's own sign-in is on the web for now (session.web.ts); the phone app doesn't sign
 * in yet. The same names here, doing nothing, so shared code can ask.
 */
export type About = { email: string | null; name: string | null; linked: boolean; listed?: boolean };

export class SessionError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const notHere = () => Promise.reject(new SessionError(400, 'The phone app can’t sign in yet. Use SessionLog on the web.'));
export const restoreSl = () => false;
export const slToken = (): string | null => null;
export const slAbout = (): About | null => null;
export const signInGoogle = (_credential: string) => notHere();
export const sendCode = (_email: string): Promise<string> => notHere();
export const signInCode = (_email: string, _code: string) => notHere();
export const linkGymApp = (_access: string) => notHere();
export const refreshAbout = async () => false;
export const signOutSl = async () => {};
