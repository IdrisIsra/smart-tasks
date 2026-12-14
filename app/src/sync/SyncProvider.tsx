/**
 * Keeps this device's tasks and settings in step with the signed-in account.
 *
 * The app always works from the copy on the device, signed in or not, online
 * or not. While signed in, a sync round sends what changed here (see
 * pendingChanges in merge.ts) and then fetches what changed elsewhere since the
 * last round. Rounds run shortly after each edit, every minute, when the app
 * comes back to the foreground or the browser comes back online, and when the
 * server announces a change made on another device.
 *
 * The first time an account is used on a device, the device's tasks are moved
 * into the account. If the account already has tasks too, the person chooses:
 * add this device's tasks to the account, or replace them with the account's.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { RealtimeChannel } from '@supabase/supabase-js';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { DEFAULT_SETTINGS, useSettings, type Settings } from '../store/SettingsStore';
import { useTasks } from '../store/TaskStore';
import { useAuth } from './AuthProvider';
import { pendingChanges, type RemoteTaskRow } from './merge';
import { supabase } from './supabase';

const SYNC_KEY = 'focusday.sync.v1';
const PUSH_BATCH = 200;
const PULL_PAGE = 500;
/** Re-read this far behind the last change seen, in case a slower write landed with an earlier time. */
const PULL_OVERLAP_MS = 60_000;
const EDIT_DELAY_MS = 1500;
const INTERVAL_MS = 60_000;

interface SyncState {
  /** The account this device is linked to. */
  userId: string;
  /** Server time of the newest change already fetched. */
  cursor: string | null;
  /** Task id -> change stamp the server has. */
  acked: Record<string, string>;
  /** Change stamp of the settings the server has. */
  settingsAcked: string | null;
}

export type SyncStatus = 'signed_out' | 'linking' | 'choose' | 'syncing' | 'synced' | 'offline' | 'error';

interface SyncValue {
  status: SyncStatus;
  lastSyncedAt: Date | null;
  error: string | null;
  /** Changes on this device the account doesn't have yet. */
  pending: number;
  /** Set while waiting for the person to choose how to combine device and account. */
  choice: { deviceTasks: number; accountTasks: number } | null;
  resolveChoice: (keep: 'merge' | 'account') => void;
  syncNow: () => void;
  /** Sends what it can, then signs out and clears this device's tasks. */
  signOut: () => Promise<void>;
}

const Ctx = createContext<SyncValue | null>(null);

const isNetworkError = (e: unknown) =>
  /failed to fetch|network request failed|networkerror|load failed|fetch failed/i.test(e instanceof Error ? e.message : String(e));

function settingsPayload(s: Settings): Omit<Settings, 'updatedAt'> {
  const { updatedAt: _ignored, ...rest } = s;
  return rest;
}

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user, signOut: authSignOut } = useAuth();
  const store = useTasks();
  const { settings, loaded: settingsLoaded, applyRemote: applyRemoteSettings } = useSettings();

  const [status, setStatus] = useState<SyncStatus>('signed_out');
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<SyncValue['choice']>(null);
  const [syncState, setSyncState] = useState<SyncState | null>(null);
  /** Bumped to retry linking after it failed (offline at sign-in). */
  const [retryTick, setRetryTick] = useState(0);

  // Latest values for the async sync round, which outlives renders.
  const live = useRef({ store, settings, syncState, userId: user?.id ?? null });
  live.current = { store, settings, syncState, userId: user?.id ?? null };

  const running = useRef(false);
  const again = useRef(false);
  const editTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveSyncState = useCallback((s: SyncState | null) => {
    live.current.syncState = s;
    setSyncState(s);
    if (s) AsyncStorage.setItem(SYNC_KEY, JSON.stringify(s)).catch(() => {});
    else AsyncStorage.removeItem(SYNC_KEY).catch(() => {});
  }, []);

  // ---------------------------------------------------------------- one sync round

  const runRound = useCallback(async () => {
    if (running.current) {
      again.current = true;
      return;
    }
    running.current = true;
    try {
      do {
        again.current = false;
        const start = live.current;
        const userId = start.userId;
        if (!userId || !start.syncState || start.syncState.userId !== userId) return;
        setStatus('syncing');
        const state: SyncState = { ...start.syncState, acked: { ...start.syncState.acked } };

        // 1. Send this device's changes.
        const rows = pendingChanges(start.store.tasks, start.store.tombstones, state.acked);
        for (let i = 0; i < rows.length; i += PUSH_BATCH) {
          const batch = rows.slice(i, i + PUSH_BATCH);
          const { error: err } = await supabase.from('tasks').upsert(
            batch.map((r) => ({ id: r.id, data: r.data, deleted: r.deleted, client_updated_at: r.client_updated_at })),
            { onConflict: 'id' },
          );
          if (err) throw err;
          for (const r of batch) state.acked[r.id] = r.client_updated_at;
          live.current.store.clearTombstones(batch.filter((r) => r.deleted).map((r) => ({ id: r.id, at: r.client_updated_at })));
        }

        const s = start.settings;
        if (s.updatedAt && state.settingsAcked !== s.updatedAt) {
          const { error: err } = await supabase
            .from('user_settings')
            .upsert({ data: settingsPayload(s), client_updated_at: s.updatedAt }, { onConflict: 'user_id' });
          if (err) throw err;
          state.settingsAcked = s.updatedAt;
        }

        // 2. Fetch changes made elsewhere.
        let since = state.cursor ? new Date(Date.parse(state.cursor) - PULL_OVERLAP_MS).toISOString() : null;
        let newest = state.cursor;
        for (;;) {
          let q = supabase
            .from('tasks')
            .select('id, data, deleted, client_updated_at, updated_at')
            .eq('owner_id', userId)
            .order('updated_at', { ascending: true })
            .limit(PULL_PAGE);
          if (since) q = q.gt('updated_at', since);
          const { data, error: err } = await q;
          if (err) throw err;
          const page = (data ?? []) as RemoteTaskRow[];
          if (page.length) {
            live.current.store.applyRemote(page);
            for (const r of page) state.acked[r.id] = r.client_updated_at;
            since = page[page.length - 1].updated_at!;
            if (!newest || since > newest) newest = since;
          }
          if (page.length < PULL_PAGE) break;
        }
        state.cursor = newest;

        const { data: settingsRow, error: settingsErr } = await supabase
          .from('user_settings')
          .select('data, client_updated_at')
          .eq('user_id', userId)
          .maybeSingle();
        if (settingsErr) throw settingsErr;
        if (settingsRow) {
          applyRemoteSettings({ ...DEFAULT_SETTINGS, ...(settingsRow.data as Partial<Settings>) }, settingsRow.client_updated_at);
          state.settingsAcked = settingsRow.client_updated_at;
        }

        // Forget acks for tasks that no longer exist anywhere on this device.
        const known = new Set([...live.current.store.tasks.map((t) => t.id), ...Object.keys(live.current.store.tombstones)]);
        for (const id of Object.keys(state.acked)) if (!known.has(id)) delete state.acked[id];

        if (live.current.userId !== userId) return;
        saveSyncState(state);
        setError(null);
        setLastSyncedAt(new Date());
        setStatus('synced');
      } while (again.current);
    } catch (e) {
      if (isNetworkError(e)) {
        setStatus('offline');
        setError(null);
      } else {
        setStatus('error');
        setError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
      }
    } finally {
      running.current = false;
    }
  }, [applyRemoteSettings, saveSyncState]);

  // ---------------------------------------------------------------- linking a device to an account

  useEffect(() => {
    if (!user) {
      setStatus('signed_out');
      setChoice(null);
      return;
    }
    if (!store.loaded || !settingsLoaded) return;
    let cancelled = false;
    (async () => {
      const raw = await AsyncStorage.getItem(SYNC_KEY).catch(() => null);
      const saved = raw ? (JSON.parse(raw) as SyncState) : null;
      if (cancelled) return;
      if (saved?.userId === user.id) {
        saveSyncState(saved);
        runRound();
        return;
      }
      // First time this account is used on this device.
      setStatus('linking');
      try {
        const { count, error: err } = await supabase
          .from('tasks')
          .select('id', { count: 'exact', head: true })
          .eq('owner_id', user.id)
          .eq('deleted', false);
        if (err) throw err;
        if (cancelled) return;
        const deviceTasks = live.current.store.tasks.length;
        if ((count ?? 0) > 0 && deviceTasks > 0) {
          setChoice({ deviceTasks, accountTasks: count ?? 0 });
          setStatus('choose');
          return;
        }
        // One side is empty: nothing to choose. Everything on the device goes up.
        saveSyncState({ userId: user.id, cursor: null, acked: {}, settingsAcked: null });
        runRound();
      } catch (e) {
        if (cancelled) return;
        setStatus(isNetworkError(e) ? 'offline' : 'error');
        setError(isNetworkError(e) ? null : e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Re-run on sign-in/out only; retries after an offline start come from the triggers below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, store.loaded, settingsLoaded, retryTick]);

  const resolveChoice = useCallback(
    (keep: 'merge' | 'account') => {
      const userId = live.current.userId;
      if (!userId) return;
      if (keep === 'account') live.current.store.hydrate([]);
      setChoice(null);
      saveSyncState({ userId, cursor: null, acked: {}, settingsAcked: null });
      // Let the store take the change before the first round reads it.
      setTimeout(runRound, 0);
    },
    [runRound, saveSyncState],
  );

  // ---------------------------------------------------------------- when to sync

  const linked = !!user && syncState?.userId === user.id;

  // Shortly after each local change.
  useEffect(() => {
    if (!linked) return;
    if (editTimer.current) clearTimeout(editTimer.current);
    editTimer.current = setTimeout(runRound, EDIT_DELAY_MS);
    return () => {
      if (editTimer.current) clearTimeout(editTimer.current);
    };
  }, [linked, store.tasks, store.tombstones, settings.updatedAt, runRound]);

  // Every minute, on returning to the app, and when the browser is back online.
  useEffect(() => {
    if (!user) return;
    const retry = () => {
      if (live.current.syncState?.userId === live.current.userId) runRound();
      else if (status === 'offline' || status === 'error') setRetryTick((n) => n + 1);
    };
    const timer = setInterval(retry, INTERVAL_MS);
    const sub = AppState.addEventListener('change', (s) => s === 'active' && retry());
    const onOnline = () => retry();
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.addEventListener('online', onOnline);
    return () => {
      clearInterval(timer);
      sub.remove();
      if (Platform.OS === 'web' && typeof window !== 'undefined') window.removeEventListener('online', onOnline);
    };
  }, [user, status, runRound]);

  // Right away when another device changes something.
  useEffect(() => {
    if (!linked || !user) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const soon = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(runRound, 300);
    };
    const channel: RealtimeChannel = supabase
      .channel(`sync-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tasks', filter: `owner_id=eq.${user.id}` }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_settings', filter: `user_id=eq.${user.id}` }, soon)
      .subscribe();
    return () => {
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [linked, user, runRound]);

  // ---------------------------------------------------------------- signing out

  const signOut = useCallback(async () => {
    if (live.current.syncState?.userId === live.current.userId) await runRound();
    await authSignOut();
    saveSyncState(null);
    live.current.store.hydrate([]);
    setLastSyncedAt(null);
    setError(null);
    setChoice(null);
  }, [authSignOut, runRound, saveSyncState]);

  const pending = useMemo(
    () => (linked && syncState ? pendingChanges(store.tasks, store.tombstones, syncState.acked).length : 0),
    [linked, syncState, store.tasks, store.tombstones],
  );

  const value = useMemo<SyncValue>(
    () => ({
      status,
      lastSyncedAt,
      error,
      pending,
      choice,
      resolveChoice,
      syncNow: () => {
        if (live.current.syncState?.userId === live.current.userId) runRound();
        else setRetryTick((n) => n + 1);
      },
      signOut,
    }),
    [status, lastSyncedAt, error, pending, choice, resolveChoice, runRound, signOut],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSync(): SyncValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSync must be used inside SyncProvider');
  return v;
}

