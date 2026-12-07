import { Platform } from 'react-native';
import { deviceInfo, lastScreen } from './context';
import { sendReport } from './api';

/**
 * Crashes report themselves: a screen that failed to draw (CrashScreen), and on the web any
 * error nothing caught. Each goes to the data server as a 'crash' report, with the same
 * screen trail and device details a typed one has, so it shows under Account → Reports.
 * The same error is sent once per page load, and at most MAX of them, so a loop can't flood it.
 */

const MAX = 5;
const sent = new Set<string>();

export function reportCrash(error: unknown, where: string, extra?: string) {
  const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error));
  const key = `${where}:${e.message}`;
  if (sent.has(key) || sent.size >= MAX) return;
  sent.add(key);
  const text = [`${e.name}: ${e.message}`, e.stack, extra].filter(Boolean).join('\n\n').slice(0, 5000);
  // not signed in, offline: nothing to do about it here
  sendReport({ kind: 'crash', text, screen: lastScreen(), params: { where }, device: deviceInfo() }).catch(() => {});
}

let watching = false;
/** Web: errors and rejected promises nothing caught. */
export function watchCrashes() {
  if (watching || Platform.OS !== 'web' || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('error', (ev) => {
    if (!ev.error && !ev.message) return; // a resource that didn't load
    reportCrash(ev.error ?? ev.message, 'window.onerror', ev.filename ? `${ev.filename}:${ev.lineno}:${ev.colno}` : undefined);
  });
  window.addEventListener('unhandledrejection', (ev) => reportCrash(ev.reason, 'unhandledrejection'));
}
