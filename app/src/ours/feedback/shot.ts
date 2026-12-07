/**
 * On the phone there's no screenshot yet (it needs a native module, react-native-view-shot,
 * and so a new build): a report says which screen it came from instead. The web takes one
 * (shot.web.ts).
 */
export async function captureScreen(): Promise<string | null> {
  return null;
}
