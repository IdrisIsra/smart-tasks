/**
 * Web notifications with the browser's Notification API. They only fire while
 * the page is open (in any tab); a closed page can't be woken without a push
 * server, which comes later with accounts.
 */
import type { PermissionState, PlannedNotification } from './types';

export type { PermissionState, PlannedNotification } from './types';

const supported = () => typeof window !== 'undefined' && 'Notification' in window;
let timers: ReturnType<typeof setTimeout>[] = [];
let onOpenRef: ((taskId: string) => void) | null = null;

export function initNotifications(onOpen: (taskId: string) => void): () => void {
  onOpenRef = onOpen;
  return () => {
    onOpenRef = null;
  };
}

const state = (p: NotificationPermission): PermissionState =>
  p === 'granted' ? 'granted' : p === 'denied' ? 'denied' : 'undetermined';

export async function getPermission(): Promise<PermissionState> {
  return supported() ? state(Notification.permission) : 'unsupported';
}

/** Must be called from a click: browsers ignore permission requests made without one. */
export async function requestPermission(): Promise<PermissionState> {
  if (!supported()) return 'unsupported';
  return state(await Notification.requestPermission());
}

export async function replaceScheduled(list: PlannedNotification[]): Promise<void> {
  timers.forEach(clearTimeout);
  timers = [];
  if (!supported() || Notification.permission !== 'granted') return;
  const now = Date.now();
  for (const n of list) {
    const wait = n.at - now;
    // setTimeout can't wait longer than ~24.8 days; we only schedule today anyway.
    if (wait <= 1000 || wait > 2 ** 31 - 1) continue;
    timers.push(
      setTimeout(() => {
        try {
          const shown = new Notification(n.title, { body: n.body, tag: n.key });
          shown.onclick = () => {
            window.focus();
            onOpenRef?.(n.taskId);
            shown.close();
          };
        } catch {
          // Some mobile browsers only allow notifications from a service worker.
        }
      }, wait),
    );
  }
}
