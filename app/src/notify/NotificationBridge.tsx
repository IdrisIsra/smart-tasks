/**
 * Keeps phone (or browser) notifications in step with today's plan, and opens
 * the focus card when one is tapped. Renders nothing.
 */
import { router } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { Platform } from 'react-native';
import { useDayPlan } from '../schedule/DayPlanProvider';
import { useSettings } from '../store/SettingsStore';
import { getPermission, initNotifications, replaceScheduled, requestPermission } from './notifier';
import { plannedNotifications } from './plan';

export function NotificationBridge() {
  const plan = useDayPlan();
  const { settings, loaded } = useSettings();
  const lastSignature = useRef<string | null>(null);
  const askedOnce = useRef(false);

  // Small delay so a tap that launched the app lands after the navigator is ready.
  useEffect(() => initNotifications((taskId) => setTimeout(() => router.push(`/focus/${taskId}`), 300)), []);

  const list = useMemo(
    () =>
      plan.ready
        ? plannedNotifications(plan.items, plan.day.midnight, Date.now(), {
            notifyAtStart: settings.notifyAtStart,
            headsUpMin: settings.headsUpMin,
          })
        : null,
    [plan.ready, plan.items, plan.day.midnight, settings.notifyAtStart, settings.headsUpMin],
  );

  useEffect(() => {
    if (!list || !loaded) return;
    let cancelled = false;
    (async () => {
      let perm = await getPermission();
      // On phones, ask once when there is something to notify about. Browsers
      // need a click, so on the web the ask lives in Settings.
      if (perm === 'undetermined' && list.length && Platform.OS !== 'web' && !askedOnce.current) {
        askedOnce.current = true;
        perm = await requestPermission();
      }
      if (cancelled || perm !== 'granted') return;
      const signature = JSON.stringify(list.map((n) => [n.key, n.at, n.title, n.body]));
      if (signature === lastSignature.current) return;
      lastSignature.current = signature;
      await replaceScheduled(list);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [list, loaded]);

  return null;
}
