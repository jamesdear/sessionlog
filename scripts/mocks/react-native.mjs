// Stand-in for the bits of react-native that the sync engine and ours modules touch.
export const AppState = { addEventListener: () => ({ remove() {} }) };
export const Linking = { openURL: () => Promise.resolve() };
