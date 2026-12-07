import { Dimensions, Platform } from 'react-native';

/**
 * What goes with every report, typed or automatic (FeedbackButton, crash.ts): the last few
 * screens, the last errors the app logged, and what it's running on.
 */

const trail: { at: number; screen: string }[] = [];
const errors: string[] = [];

export function noteScreen(screen: string | undefined) {
  if (!screen || trail[trail.length - 1]?.screen === screen) return;
  trail.push({ at: Date.now(), screen });
  if (trail.length > 8) trail.shift();
}

/** The screen showing now, or the last one before a crash took it away. */
export const lastScreen = () => trail[trail.length - 1]?.screen ?? 'unknown';

let watching = false;
export function watchErrors() {
  if (watching) return;
  watching = true;
  const orig = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(
      args
        .map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : JSON.stringify(a)))
        .join(' ')
        .slice(0, 200),
    );
    if (errors.length > 8) errors.shift();
    orig(...args);
  };
}

export const BUILD = process.env.EXPO_PUBLIC_BUILD?.slice(0, 7) ?? 'dev';

export function deviceInfo(): Record<string, unknown> {
  const { width, height } = Dimensions.get('window');
  return {
    platform: Platform.OS,
    version: Platform.Version,
    window: `${Math.round(width)}×${Math.round(height)}`,
    build: BUILD,
    userAgent: Platform.OS === 'web' ? navigator.userAgent : undefined,
    trail: trail.map((t) => `${new Date(t.at).toISOString().slice(11, 19)} ${t.screen}`),
    errors: errors.length ? [...errors] : undefined,
  };
}
