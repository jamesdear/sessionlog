import { GoogleSignin, statusCodes } from '@react-native-google-signin/google-signin';

/**
 * Google sign-in for the Sheets backend. The only data scope is drive.file: the app can
 * see and edit the files it created (its own spreadsheet) and nothing else in your Drive.
 *
 * Google Cloud setup (once, in console.cloud.google.com; there's no client id in the code,
 * Google matches the app by package name + signing key):
 *   1. A project with the Google Sheets API and Google Drive API enabled.
 *   2. Google Auth Platform → Branding/Audience: External. While "Testing", only listed
 *      test users can sign in and grants may lapse after 7 days. "Publish app" needs a
 *      home page and privacy policy URL on Branding; drive.file is non-sensitive, so no
 *      verification after that.
 *   3. Clients → Create client → Android: the package in app.json, and the SHA-1 of the
 *      key release builds are signed with (keytool -list -v -keystore <yours>).
 *      A Play Store build is re-signed by Google and needs a second client with Play's SHA-1.
 * A mismatch shows up as DEVELOPER_ERROR (code 10) when signing in.
 */

export const DRIVE_FILE = 'https://www.googleapis.com/auth/drive.file';

let configured = false;
function setup() {
  if (configured) return;
  GoogleSignin.configure({ scopes: [DRIVE_FILE] });
  configured = true;
}

function explain(e: any): Error {
  const code = String(e?.code ?? '');
  if (code === statusCodes.SIGN_IN_CANCELLED) return new Error('Sign-in cancelled.');
  if (code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) return new Error('Google Play services is needed to sign in.');
  // DEVELOPER_ERROR: no Android OAuth client matches this package + signing key
  if (code === '10' || /DEVELOPER_ERROR/.test(String(e?.message))) {
    return new Error("Google didn't recognise this build of the app. Its OAuth client needs the package in app.json and this build's SHA-1.");
  }
  return new Error(e?.message || 'Google sign-in failed.');
}

/** Interactive sign-in. Returns the account's email, or null if the user backed out. */
export async function signIn(): Promise<string | null> {
  setup();
  try {
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const r = await GoogleSignin.signIn();
    if (r.type !== 'success') return null;
    if (!r.data.scopes.includes(DRIVE_FILE)) {
      const more = await GoogleSignin.addScopes({ scopes: [DRIVE_FILE] });
      if (!more || more.type !== 'success') throw new Error('SessionLog needs permission to create its sheet in your Drive.');
    }
    return r.data.user.email;
  } catch (e) {
    if (String((e as any)?.code) === statusCodes.SIGN_IN_CANCELLED) return null;
    throw e instanceof Error && !(e as any).code ? e : explain(e);
  }
}

export async function signOut() {
  setup();
  try {
    await GoogleSignin.signOut();
  } catch {
    // already signed out
  }
}

/**
 * An access token for API calls, signing in silently after an app restart.
 * `stale` is a token the API just refused: it's dropped from the cache first.
 */
export async function accessToken(stale?: string): Promise<string> {
  setup();
  try {
    if (stale) await GoogleSignin.clearCachedAccessToken(stale);
    if (!GoogleSignin.getCurrentUser()) {
      const r = await GoogleSignin.signInSilently();
      if (r.type !== 'success') throw new Error('Signed out of Google: connect the sheet again.');
    }
    return (await GoogleSignin.getTokens()).accessToken;
  } catch (e) {
    if (String((e as any)?.code) === statusCodes.SIGN_IN_REQUIRED) throw new Error('Signed out of Google: connect the sheet again.');
    throw e instanceof Error && !(e as any).code ? e : explain(e);
  }
}
