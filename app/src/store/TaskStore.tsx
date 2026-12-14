import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useDateKey } from '../hooks/useDateKey';
import { syncFromSeries } from '../model/recurrence';
import { rollover } from '../model/rollover';
import { createTask, isSeries, Task, toDateKey } from '../model/task';
import { applyRemoteRows, stampChanges, type RemoteTaskRow, type Tombstones } from '../sync/merge';
import { useSettings } from './SettingsStore';

type Action =
  /** Data read from storage or handed over by sync: taken as is, nothing is stamped. */
  | { type: 'hydrate'; tasks: Task[]; tombstones: Tombstones }
  /** Rows from the server: newest change wins. */
  | { type: 'applyRemote'; rows: RemoteTaskRow[] }
  /** The server has these deletes now. */
  | { type: 'clearTombstones'; entries: { id: string; at: string }[] }
  /** Replace all tasks as a local change (rollover, reset, import): stamped and synced. */
  | { type: 'load'; tasks: Task[] }
  | { type: 'upsert'; task: Task }
  | { type: 'remove'; id: string }
  | { type: 'setStatus'; id: string; status: Task['status'] }
  | { type: 'patchMany'; patches: { id: string; patch: Partial<Task> }[] };

interface State {
  loaded: boolean;
  tasks: Task[];
  /** Deleted task ids and when, kept until the server knows. */
  tombstones: Tombstones;
}

/**
 * Wraps the task reducer so every local change is stamped for sync: changed
 * tasks get a new `updatedAt`, removed ones leave a tombstone.
 */
function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'hydrate':
      return { loaded: true, tasks: action.tasks, tombstones: action.tombstones };
    case 'applyRemote': {
      const r = applyRemoteRows(state.tasks, state.tombstones, action.rows);
      return r.applied.length ? { ...state, tasks: r.tasks, tombstones: r.tombstones } : state;
    }
    case 'clearTombstones': {
      const tombstones = { ...state.tombstones };
      let changed = false;
      for (const e of action.entries)
        if (tombstones[e.id] === e.at) {
          delete tombstones[e.id];
          changed = true;
        }
      return changed ? { ...state, tombstones } : state;
    }
  }
  const next = localReducer(state, action);
  if (next === state) return state;
  const stamped = stampChanges(state.tasks, next.tasks, state.tombstones, new Date());
  return { ...next, loaded: true, tasks: stamped.tasks, tombstones: stamped.tombstones };
}

function localReducer(state: State, action: Exclude<Action, { type: 'hydrate' | 'applyRemote' | 'clearTombstones' }>): State {
  switch (action.type) {
    case 'load':
      return { ...state, loaded: true, tasks: action.tasks };
    case 'upsert': {
      const task = action.task;
      const exists = state.tasks.some((t) => t.id === task.id);
      let tasks = exists ? state.tasks.map((t) => (t.id === task.id ? task : t)) : [...state.tasks, task];
      // Editing a repeating task updates its occurrences that have not started yet.
      if (isSeries(task))
        tasks = tasks.map((t) =>
          t.seriesId === task.id && t.status === 'todo' && !t.startedAt ? syncFromSeries(task, t) : t,
        );
      return { ...state, tasks };
    }
    case 'remove': {
      const target = state.tasks.find((t) => t.id === action.id);
      // Deleting one day's occurrence of a repeating task skips it, so it is not created again.
      if (target?.seriesId)
        return {
          ...state,
          tasks: state.tasks.map((t) => (t.id === action.id ? { ...t, status: 'skipped' as const, startedAt: null } : t)),
        };
      return {
        ...state,
        // Removing a parent detaches its cascading follow-ups; removing a series keeps
        // its past occurrences as plain tasks and drops the ones not done yet.
        tasks: state.tasks
          .filter((t) => t.id !== action.id && !(t.seriesId === action.id && t.status !== 'done'))
          .map((t) =>
            t.cascadeFromId === action.id
              ? { ...t, cascadeFromId: null }
              : t.seriesId === action.id
                ? { ...t, seriesId: null }
                : t,
          ),
      };
    }
    case 'setStatus':
      return {
        ...state,
        tasks: state.tasks.map((t) =>
          t.id === action.id && t.status !== action.status
            ? {
                ...t,
                status: action.status,
                completedAt: action.status === 'done' ? new Date().toISOString() : null,
                // Reopening or resetting a task forgets its timer.
                startedAt: action.status === 'done' || action.status === 'in_progress' ? t.startedAt : null,
              }
            : t,
        ),
      };
    case 'patchMany': {
      const byId = new Map(action.patches.map((p) => [p.id, p.patch]));
      return {
        ...state,
        tasks: state.tasks.map((t) => {
          const patch = byId.get(t.id);
          if (!patch) return t;
          // Skip patches that change nothing, so they don't count as edits for sync.
          const same = Object.entries(patch).every(([k, v]) => (t as unknown as Record<string, unknown>)[k] === v);
          return same ? t : { ...t, ...patch };
        }),
      };
    }
  }
}

interface TaskStoreValue {
  loaded: boolean;
  tasks: Task[];
  get: (id: string) => Task | undefined;
  upsert: (task: Task) => void;
  remove: (id: string) => void;
  setStatus: (id: string, status: Task['status']) => void;
  patchMany: (patches: { id: string; patch: Partial<Task> }[]) => void;
  resetSample: () => void;
  /** Replace every task (import from a backup). */
  replaceAll: (tasks: Task[]) => void;
  /** What the last start-of-day housekeeping did today, for the notice on Today. */
  lastRollover: { dateKey: string; carried: number; created: number; skipped: number } | null;
  dismissRollover: () => void;

  // For sync (src/sync/SyncProvider.tsx).
  tombstones: Tombstones;
  applyRemote: (rows: RemoteTaskRow[]) => void;
  clearTombstones: (entries: { id: string; at: string }[]) => void;
  /** Set tasks without counting it as an edit (signing out, using the account's tasks). */
  hydrate: (tasks: Task[]) => void;
}

const STORAGE_KEY = 'focusday.tasks.v1';
const TOMBSTONES_KEY = 'focusday.tombstones.v1';
const Ctx = createContext<TaskStoreValue | null>(null);

export function TaskStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { loaded: false, tasks: [], tombstones: {} });
  const skipFirstSave = useRef(true);
  const { settings, loaded: settingsLoaded } = useSettings();
  const dateKey = useDateKey();
  const [lastRollover, setLastRollover] = useState<TaskStoreValue['lastRollover']>(null);

  useEffect(() => {
    AsyncStorage.multiGet([STORAGE_KEY, TOMBSTONES_KEY])
      .then(([[, raw], [, rawTombs]]) => {
        const tasks = raw ? (JSON.parse(raw) as Task[]) : sampleTasks();
        const tombstones = rawTombs ? (JSON.parse(rawTombs) as Tombstones) : {};
        dispatch({ type: 'hydrate', tasks, tombstones });
      })
      .catch(() => dispatch({ type: 'hydrate', tasks: sampleTasks(), tombstones: {} }));
  }, []);

  useEffect(() => {
    if (!state.loaded) return;
    if (skipFirstSave.current) {
      skipFirstSave.current = false;
      return;
    }
    AsyncStorage.multiSet([
      [STORAGE_KEY, JSON.stringify(state.tasks)],
      [TOMBSTONES_KEY, JSON.stringify(state.tombstones)],
    ]).catch(() => {});
  }, [state]);

  // Start-of-day housekeeping: carry-over and repeating tasks. Idempotent, so it
  // can run after every change (e.g. a new repeating task gets today's occurrence at once).
  useEffect(() => {
    if (!state.loaded || !settingsLoaded) return;
    const r = rollover(state.tasks, new Date(), { dayStart: settings.dayStart, dayEnd: settings.dayEnd });
    if (!r.changed) return;
    dispatch({ type: 'load', tasks: r.tasks });
    if (r.carried.length || r.skipped.length)
      setLastRollover((prev) => {
        const same = prev?.dateKey === dateKey;
        return {
          dateKey,
          carried: (same ? prev!.carried : 0) + r.carried.length,
          created: (same ? prev!.created : 0) + r.created.length,
          skipped: (same ? prev!.skipped : 0) + r.skipped.length,
        };
      });
  }, [state.loaded, state.tasks, settingsLoaded, settings.dayStart, settings.dayEnd, dateKey]);

  const value = useMemo<TaskStoreValue>(
    () => ({
      loaded: state.loaded,
      tasks: state.tasks,
      get: (id) => state.tasks.find((t) => t.id === id),
      upsert: (task) => dispatch({ type: 'upsert', task }),
      remove: (id) => dispatch({ type: 'remove', id }),
      setStatus: (id, status) => dispatch({ type: 'setStatus', id, status }),
      patchMany: (patches) => dispatch({ type: 'patchMany', patches }),
      resetSample: () => dispatch({ type: 'load', tasks: sampleTasks() }),
      replaceAll: (tasks) => dispatch({ type: 'load', tasks }),
      lastRollover: lastRollover?.dateKey === dateKey ? lastRollover : null,
      dismissRollover: () => setLastRollover(null),
      tombstones: state.tombstones,
      applyRemote: (rows) => dispatch({ type: 'applyRemote', rows }),
      clearTombstones: (entries) => dispatch({ type: 'clearTombstones', entries }),
      hydrate: (tasks) => dispatch({ type: 'hydrate', tasks, tombstones: {} }),
    }),
    [state, lastRollover, dateKey],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTasks(): TaskStoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTasks must be used inside TaskStoreProvider');
  return v;
}

/** "HH:mm" a number of minutes from now, rounded up to the next quarter hour. */
function soon(minutesFromNow: number): string {
  const d = new Date(Date.now() + minutesFromNow * 60000);
  const total = Math.min(Math.ceil((d.getHours() * 60 + d.getMinutes()) / 15) * 15, 21 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/**
 * Sample day so the first launch is not empty. The meeting and the lunch are
 * placed relative to now, so the day can be tried out at any hour.
 */
export function sampleTasks(): Task[] {
  const today = toDateKey(new Date());
  const standup = createTask({
    headline: 'Team stand-up',
    category: 'work',
    tags: ['meeting'],
    flexible: false,
    importance: 3,
    durationMin: 15,
    fixedStart: soon(45),
    plannedDate: today,
  });
  const report = createTask({
    headline: 'Write weekly report',
    description: 'Summarise progress and blockers for the team.',
    category: 'work',
    project: 'Q1 planning',
    tags: ['deep_work'],
    importance: 3,
    durationMin: 60,
    plannedDate: today,
    checklist: [
      { id: 'c1', text: 'Collect numbers', done: false },
      { id: 'c2', text: 'Draft summary', done: false },
    ],
  });
  const review = createTask({
    headline: 'Send report for review',
    category: 'work',
    project: 'Q1 planning',
    durationMin: 5,
    plannedDate: today,
    cascadeFromId: report.id,
  });
  const coffee = createTask({
    headline: 'Coffee with Sam',
    category: 'social',
    flexible: false,
    durationMin: 60,
    fixedStart: soon(180),
    location: 'Corner café',
    plannedDate: today,
  });
  const yoga = createTask({
    headline: 'Evening yoga',
    category: 'physical_health',
    tags: ['yoga'],
    durationMin: 60,
    importance: 2,
    plannedDate: today,
    repeat: { kind: 'times_per', count: 3, per: 'week', availableDays: [1, 3, 5] },
  });
  const read = createTask({
    headline: 'Read 20 pages',
    category: 'personal_development',
    tags: ['reading'],
    durationMin: 15,
    importance: 1,
    plannedDate: today,
  });
  const meditate = createTask({
    headline: 'Meditate',
    category: 'mental_health',
    tags: ['meditation'],
    durationMin: 5,
    importance: 2,
    plannedDate: today,
  });
  return [standup, report, review, coffee, yoga, read, meditate];
}
