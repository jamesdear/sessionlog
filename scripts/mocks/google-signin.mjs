// Stand-in for @react-native-google-signin/google-signin: always signed in, handing out
// whatever token the fake Google API currently accepts (globalThis.__googleToken).
export const statusCodes = { SIGN_IN_CANCELLED: '12501', IN_PROGRESS: 'IN_PROGRESS', PLAY_SERVICES_NOT_AVAILABLE: '2', SIGN_IN_REQUIRED: '4' };
const user = { user: { id: '1', email: 'climber@example.com', name: null, photo: null, familyName: null, givenName: null }, scopes: ['https://www.googleapis.com/auth/drive.file'], idToken: null, serverAuthCode: null };
export const GoogleSignin = {
  configure() {},
  hasPlayServices: async () => true,
  signIn: async () => ({ type: 'success', data: user }),
  addScopes: async () => ({ type: 'success', data: user }),
  signInSilently: async () => ({ type: 'success', data: user }),
  signOut: async () => null,
  getCurrentUser: () => user,
  clearCachedAccessToken: async () => null,
  getTokens: async () => ({ idToken: '', accessToken: globalThis.__googleToken }),
};
