/* eslint-disable import/namespace -- the Android enums are re-exported with export * from a .types file, which the import plugin can't follow (tsc checks them) */
import * as Notifications from 'expo-notifications';
import type { Alert } from '../training/workouts';

/**
 * The timer's notifications. While the app is open the timer cues with its own sounds; when
 * you leave it, the timer keeps running and what's coming (alertsAhead) is scheduled as
 * notifications, which ring and vibrate on time; coming back cancels them.
 *
 * Exact times need the exact-alarm permission (USE_EXACT_ALARM in app.json, granted on
 * install); without it Android may deliver them late.
 */

const CHANNEL = 'hang-timer';
let ready: Promise<boolean> | null = null;
/** Bumped by clearAlerts, so a schedule still in flight stops and undoes itself. */
let gen = 0;

/** Make the channel and ask for permission (once; Android asks only after a channel exists). */
export function prepareAlerts(): Promise<boolean> {
  ready ??= (async () => {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Hangboard timer',
      description: 'Hang and rest alerts while the timer runs in the background',
      importance: Notifications.AndroidImportance.MAX,
      sound: 'default',
      enableVibrate: true,
      vibrationPattern: [0, 350, 150, 350],
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
    // in the app the timer cues for itself: don't show its notifications there too
    Notifications.setNotificationHandler({
      handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }),
    });
    const has = await Notifications.getPermissionsAsync();
    if (has.granted) return true;
    return (await Notifications.requestPermissionsAsync()).granted;
  })().catch(() => false);
  return ready;
}

/** Schedule what's coming (past times dropped). */
export async function scheduleAlerts(list: Alert[]) {
  const mine = ++gen;
  if (!(await prepareAlerts())) return;
  const now = Date.now();
  for (const a of list.filter((x) => x.at > now + 500).slice(0, 60)) {
    if (gen !== mine) break;
    await Notifications.scheduleNotificationAsync({
      content: { title: a.title, body: a.body, sound: 'default', data: { hangTimer: true } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: a.at, channelId: CHANNEL },
    }).catch(() => {});
  }
  if (gen !== mine) await clear();
}

async function clear() {
  await Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});
  await Notifications.dismissAllNotificationsAsync().catch(() => {});
}

/** Cancel what's scheduled and clear what's shown (back in the app, or the timer's done). */
export function clearAlerts() {
  gen++;
  void clear();
}
