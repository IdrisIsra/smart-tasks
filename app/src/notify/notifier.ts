/**
 * Phone notifications (iOS and Android) through expo-notifications. Local
 * notifications work in Expo Go; only remote push needs a development build.
 * The web version is notifier.web.ts.
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { PermissionState, PlannedNotification } from './types';

export type { PermissionState, PlannedNotification } from './types';

const CHANNEL = 'tasks';
let channelReady: Promise<unknown> | null = null;

function ensureChannel() {
  if (Platform.OS !== 'android') return Promise.resolve();
  channelReady ??= Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Task start and reminders',
    importance: Notifications.AndroidImportance.HIGH,
  }).catch(() => {});
  return channelReady;
}

/** Shows notifications while the app is open too, and routes taps. Returns a cleanup function. */
export function initNotifications(onOpen: (taskId: string) => void): () => void {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  ensureChannel();
  const open = (r: Notifications.NotificationResponse | null) => {
    const id = r?.notification.request.content.data?.taskId;
    if (typeof id === 'string') onOpen(id);
  };
  // Opened from a notification while the app was closed.
  Notifications.getLastNotificationResponseAsync()
    .then((r) => {
      open(r);
      return Notifications.clearLastNotificationResponseAsync();
    })
    .catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(open);
  return () => sub.remove();
}

export async function getPermission(): Promise<PermissionState> {
  try {
    const p = await Notifications.getPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

export async function requestPermission(): Promise<PermissionState> {
  try {
    await ensureChannel(); // Android 13+ only shows the prompt once a channel exists.
    const p = await Notifications.requestPermissionsAsync();
    return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
  } catch {
    return 'unsupported';
  }
}

/** Replaces every scheduled notification with `list`. */
export async function replaceScheduled(list: PlannedNotification[]): Promise<void> {
  await ensureChannel();
  await Notifications.cancelAllScheduledNotificationsAsync();
  const now = Date.now();
  for (const n of list) {
    if (n.at <= now + 1000) continue;
    await Notifications.scheduleNotificationAsync({
      content: { title: n.title, body: n.body, data: { taskId: n.taskId, key: n.key } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at, channelId: CHANNEL },
    });
  }
}
