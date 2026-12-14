/**
 * Planner and notification settings, saved on the device.
 *
 * GUESSES (see README): the day runs 08:00 to 22:00, work tasks go between
 * 09:00 and 17:00, a phone notification fires when each task's time comes,
 * and a heads-up 5 minutes before (the spec's default reminder).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { nextStamp } from '../sync/merge';
import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export interface Settings {
  /** Minutes since midnight. */
  dayStart: number;
  dayEnd: number;
  workStart: number;
  workEnd: number;
  /** Notify when a task's planned start comes. */
  notifyAtStart: boolean;
  /** Heads-up before each task, in minutes. 0 = off. A task's own reminder overrides it. */
  headsUpMin: number;
  /** When these settings last changed on any device (ISO), for sync. */
  updatedAt?: string;
}

export const DEFAULT_SETTINGS: Settings = {
  dayStart: 8 * 60,
  dayEnd: 22 * 60,
  workStart: 9 * 60,
  workEnd: 17 * 60,
  notifyAtStart: true,
  headsUpMin: 5,
};

interface SettingsValue {
  loaded: boolean;
  settings: Settings;
  update: (patch: Partial<Settings>) => void;
  /** Settings from the account. Kept only if they changed later than this device's. */
  applyRemote: (settings: Settings, updatedAt: string) => void;
}

const STORAGE_KEY = 'focusday.settings.v1';
const Ctx = createContext<SettingsValue | null>(null);

/** Keeps the times consistent: day start < day end, work hours inside the day. */
export function normalizeSettings(s: Settings): Settings {
  const dayStart = Math.max(0, Math.min(s.dayStart, 23 * 60));
  const dayEnd = Math.max(dayStart + 60, Math.min(s.dayEnd, 24 * 60));
  const workStart = Math.max(dayStart, Math.min(s.workStart, dayEnd - 15));
  const workEnd = Math.max(workStart + 15, Math.min(s.workEnd, dayEnd));
  return { ...s, dayStart, dayEnd, workStart, workEnd, headsUpMin: Math.max(0, s.headsUpMin) };
}

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ loaded: boolean; settings: Settings }>({ loaded: false, settings: DEFAULT_SETTINGS });

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((raw) => {
        const saved = raw ? (JSON.parse(raw) as Partial<Settings>) : {};
        setState({ loaded: true, settings: normalizeSettings({ ...DEFAULT_SETTINGS, ...saved }) });
      })
      .catch(() => setState({ loaded: true, settings: DEFAULT_SETTINGS }));
  }, []);

  const value = useMemo<SettingsValue>(
    () => ({
      loaded: state.loaded,
      settings: state.settings,
      update: (patch) =>
        setState((s) => {
          const settings = normalizeSettings({ ...s.settings, ...patch, updatedAt: nextStamp(new Date(), s.settings.updatedAt) });
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(() => {});
          return { ...s, settings };
        }),
      applyRemote: (remote, updatedAt) =>
        setState((s) => {
          if (s.settings.updatedAt && Date.parse(s.settings.updatedAt) >= Date.parse(updatedAt)) return s;
          const settings = normalizeSettings({ ...DEFAULT_SETTINGS, ...remote, updatedAt });
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings)).catch(() => {});
          return { ...s, settings };
        }),
    }),
    [state],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSettings(): SettingsValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSettings must be used inside SettingsProvider');
  return v;
}
