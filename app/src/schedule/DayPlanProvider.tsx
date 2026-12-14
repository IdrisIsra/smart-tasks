/**
 * Runs the rescheduling engine for today and exposes the plan plus the actions
 * of the focus flow (start, done, postpone). The task store stays the source of
 * truth; the engine's previous plan is kept so the order the person sees stays
 * stable between changes (the engine's `reflow`).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildPlan,
  completeTask,
  EngineError,
  postponeTask,
  reflow,
  startTask,
  tick,
  type EngineState,
  type OverflowReason,
  type Plan,
  type ScheduledItem,
  type Warning,
} from '../engine';
import { createTask, newId, occupiedMin, Task, toDateKey } from '../model/task';
import { useSettings } from '../store/SettingsStore';
import { useTasks } from '../store/TaskStore';
import { Day, dayConfig, fromEngine, isMeeting, toEngine } from './adapter';
import { midnightOf } from './time';

export type ItemState =
  | 'done'
  | 'running'
  | 'due' // its time has come, not started yet
  | 'missed' // a fixed item whose time passed without being started
  | 'upcoming';

export interface DayItem extends ScheduledItem {
  task: Task;
  state: ItemState;
  meeting: boolean;
}

export interface DayPlan {
  ready: boolean;
  day: Day;
  /** Minutes since midnight, refreshed every 15 seconds. */
  nowMin: number;
  items: DayItem[];
  overflow: { task: Task; reason: OverflowReason }[];
  blocked: { task: Task; parent: Task }[];
  warnings: Warning[];
  /** The running task, if any. */
  running?: DayItem;
  /** The first item whose time has come and that can be started. */
  due?: DayItem;
  /** The next item that has not started yet. */
  next?: DayItem;
  error?: string;
  item: (taskId: string) => DayItem | undefined;
  start: (taskId: string) => ActionResult;
  complete: (taskId: string) => ActionResult;
  postpone: (taskId: string) => ActionResult;
  reopen: (taskId: string) => void;
  moveToTomorrow: (taskIds: string[]) => void;
  /** "Skip today": to tomorrow's plan, or for a repeating task's occurrence, skipped. */
  skipToday: (taskId: string) => void;
  /** Let the task go for good (marked skipped). */
  drop: (taskId: string) => void;
  /** Halve the planned duration (at least 5 min). */
  shrink: (taskId: string) => void;
  /** "+5 min" / "+15 min" when time is up. */
  extend: (taskId: string, minutes: number) => void;
  pause: (taskId: string) => void;
  resume: (taskId: string) => void;
  /** Done for now; creates a follow-up for the time that is left. Returns the follow-up's minutes. */
  partlyDone: (taskId: string) => ActionResult & { restMin?: number };
  /** Moves the least important flexible task before `taskId` to tomorrow, to rescue its deadline. */
  bumpForDeadline: (taskId: string) => string | null;
  /** Throw away the current order and plan again by priority. */
  replan: () => void;
  /** Focus prompts already shown (see promptKey), so each one opens by itself only once. */
  prompted: React.MutableRefObject<Set<string>>;
}

/** A task is prompted again after each postpone. */
export const promptKey = (i: DayItem) => `${i.taskId}#${i.task.postponeCount ?? 0}`;

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string };

const PLAN_KEY = 'focusday.plan.v1';
const Ctx = createContext<DayPlan | null>(null);

const currentDay = (d = new Date()): Day => ({ dateKey: toDateKey(d), midnight: midnightOf(d) });
const minutesNow = (day: Day) => Math.floor((Date.now() - day.midnight) / 60000);

const ERROR_TEXT: Record<EngineError['code'], string> = {
  unknown_task: 'That task is not on today’s plan.',
  invalid_task: 'This task has a problem that stops it from being planned.',
  meetings_cannot_be_postponed: 'Meetings can’t be postponed.',
  task_not_pending: 'This task has already started or finished.',
  task_not_active: 'This task is not running.',
  cascade_locked: 'This one unlocks when the task before it is done.',
};

export function DayPlanProvider({ children }: { children: React.ReactNode }) {
  const store = useTasks();
  const { settings } = useSettings();
  const config = useMemo(
    () => dayConfig(settings),
    [settings.dayStart, settings.dayEnd, settings.workStart, settings.workEnd],
  );
  const [clock, setClock] = useState(() => {
    const day = currentDay();
    return { day, nowMin: minutesNow(day) };
  });
  const [planLoaded, setPlanLoaded] = useState(false);
  const [replanNonce, setReplanNonce] = useState(0);
  const prevPlan = useRef<{ dateKey: string; plan: Plan } | null>(null);
  const prompted = useRef(new Set<string>());

  // The engine works in whole minutes, so a 15 second refresh is plenty.
  useEffect(() => {
    const id = setInterval(() => {
      const day = currentDay();
      const nowMin = minutesNow(day);
      setClock((c) => (c.day.dateKey === day.dateKey && c.nowMin === nowMin ? c : { day, nowMin }));
    }, 15000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(PLAN_KEY)
      .then((raw) => {
        if (raw) prevPlan.current = JSON.parse(raw);
      })
      .catch(() => {})
      .finally(() => setPlanLoaded(true));
  }, []);

  const { day, nowMin } = clock;

  const computed = useMemo(() => {
    const input = toEngine(store.tasks, day);
    const prev = prevPlan.current?.dateKey === day.dateKey ? prevPlan.current.plan : null;
    let plan: Plan = { items: [], overflow: [], warnings: [] };
    let error: string | undefined;
    try {
      plan = prev ? reflow(input.engineTasks, prev, config, nowMin) : buildPlan(input.engineTasks, config, nowMin);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    return { input, plan, error };
    // replanNonce forces a recompute after replan().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.tasks, day, nowMin, planLoaded, replanNonce, config]);

  // Remember this plan as "what the person sees", for the next reflow and across restarts.
  useEffect(() => {
    if (!store.loaded || !planLoaded || computed.error) return;
    prevPlan.current = { dateKey: day.dateKey, plan: computed.plan };
    AsyncStorage.setItem(PLAN_KEY, JSON.stringify(prevPlan.current)).catch(() => {});
  }, [computed, store.loaded, planLoaded, day.dateKey]);

  const byId = useMemo(() => new Map(store.tasks.map((t) => [t.id, t])), [store.tasks]);

  const items: DayItem[] = useMemo(
    () =>
      computed.plan.items
        .filter((i) => byId.has(i.taskId))
        .map((i) => {
          const task = byId.get(i.taskId)!;
          let state: ItemState = 'upcoming';
          if (i.type === 'done') state = 'done';
          else if (i.type === 'active') state = 'running';
          else if (i.type === 'fixed' && i.end <= nowMin) state = 'missed';
          else if (i.start <= nowMin && !i.waiting) state = 'due';
          return { ...i, task, state, meeting: isMeeting(task) };
        }),
    [computed.plan.items, byId, nowMin],
  );

  /** Runs one engine action on today's tasks and writes the result back to the store. */
  const run = useCallback(
    (fn: (s: EngineState, now: number) => EngineState, okMessage?: (s: EngineState) => string | undefined): ActionResult => {
      const today = currentDay();
      const now = minutesNow(today);
      const nowIso = new Date().toISOString();
      const input = toEngine(store.tasks, today);
      const prev = prevPlan.current?.dateKey === today.dateKey ? prevPlan.current.plan : computed.plan;
      try {
        const state: EngineState = { tasks: input.engineTasks, config, now, plan: prev };
        const next = fn(tick(state, now), now);
        const before = new Map(input.engineTasks.map((t) => [t.id, t]));
        const patches = next.tasks
          .map((t) => ({ id: t.id, patch: fromEngine(before.get(t.id)!, t, today, now, nowIso) }))
          .filter((p): p is { id: string; patch: Partial<Task> } => !!p.patch);
        prevPlan.current = { dateKey: today.dateKey, plan: next.plan };
        store.patchMany(patches);
        setClock({ day: today, nowMin: now });
        return { ok: true, message: okMessage?.(next) };
      } catch (e) {
        if (e instanceof EngineError) return { ok: false, message: ERROR_TEXT[e.code] ?? e.message };
        return { ok: false, message: e instanceof Error ? e.message : String(e) };
      }
    },
    [store, computed.plan, config],
  );

  const tomorrowKey = () => {
    const t = new Date(day.midnight);
    t.setDate(t.getDate() + 1);
    return toDateKey(t);
  };
  const toTomorrow = (ids: string[]) => {
    const tomorrow = tomorrowKey();
    store.patchMany(
      ids.map((id) => {
        const t = store.get(id);
        // A repeating task's occurrence is skipped instead: the series brings the next one.
        if (t?.seriesId) return { id, patch: { status: 'skipped' as const, startedAt: null, pausedAt: null } };
        return {
          id,
          patch: { plannedDate: tomorrow, notBefore: null, startedAt: null, status: 'todo' as const, pausedAt: null, pausedMin: 0, extendedMin: 0 },
        };
      }),
    );
  };
  /** Folds a running pause into pausedMin. */
  const pausePatch = (t: Task): Partial<Task> =>
    t.pausedAt ? { pausedAt: null, pausedMin: (t.pausedMin ?? 0) + (Date.now() - new Date(t.pausedAt).getTime()) / 60000 } : {};

  const value = useMemo<DayPlan>(() => {
    const running = items.find((i) => i.state === 'running');
    const due = items.find((i) => i.state === 'due');
    const next = items.find((i) => i.state === 'upcoming' || i.state === 'due');
    return {
      ready: store.loaded && planLoaded,
      day,
      nowMin,
      items,
      overflow: computed.plan.overflow
        .filter((o) => byId.has(o.taskId))
        .map((o) => ({ task: byId.get(o.taskId)!, reason: o.reason })),
      blocked: computed.input.blocked,
      warnings: computed.plan.warnings,
      running,
      due,
      next,
      error: computed.error,
      item: (id) => items.find((i) => i.taskId === id),
      start: (id) => run((s, now) => startTask(s, id, now)),
      complete: (id) => {
        const t = store.get(id);
        if (t?.pausedAt) store.patchMany([{ id, patch: pausePatch(t) }]);
        return run((s, now) => completeTask(s, id, now));
      },
      postpone: (id) =>
        run(
          (s, now) => postponeTask(s, id, now),
          (s) => {
            const moved = s.plan.items.find((i) => i.taskId === id);
            if (!moved) return 'No room left today. It is in “Doesn’t fit today”.';
            const h = Math.floor(moved.start / 60);
            const m = String(moved.start % 60).padStart(2, '0');
            return `Moved to ${String(h).padStart(2, '0')}:${m}.`;
          },
        ),
      reopen: (id) => {
        store.patchMany([{ id, patch: { status: 'todo', completedAt: null, startedAt: null } }]);
      },
      moveToTomorrow: toTomorrow,
      skipToday: (id) => toTomorrow([id]),
      drop: (id) => store.patchMany([{ id, patch: { status: 'skipped', startedAt: null, pausedAt: null } }]),
      shrink: (id) => {
        const t = store.get(id);
        if (!t) return;
        store.patchMany([{ id, patch: { durationMin: Math.max(5, Math.round(t.durationMin / 2 / 5) * 5) } }]);
      },
      extend: (id, minutes) => {
        const t = store.get(id);
        if (!t) return;
        store.patchMany([{ id, patch: { extendedMin: (t.extendedMin ?? 0) + minutes } }]);
      },
      pause: (id) => {
        const t = store.get(id);
        if (!t || t.pausedAt || t.status !== 'in_progress') return;
        store.patchMany([{ id, patch: { pausedAt: new Date().toISOString() } }]);
      },
      resume: (id) => {
        const t = store.get(id);
        if (t?.pausedAt) store.patchMany([{ id, patch: pausePatch(t) }]);
      },
      partlyDone: (id) => {
        const t = store.get(id);
        if (!t) return { ok: false, message: 'Task not found.' };
        const fold = pausePatch(t);
        const pausedMin = (fold.pausedMin as number | undefined) ?? t.pausedMin ?? 0;
        const startedMs = t.startedAt ? new Date(t.startedAt).getTime() : Date.now();
        const workedMin = (Date.now() - startedMs) / 60000 - pausedMin;
        const left = t.durationMin + (t.extendedMin ?? 0) - workedMin;
        // GUESS: the rest is rounded to 5 minutes (at least 5); if the planned time is used up, 15 more.
        const restMin = left > 0 ? Math.max(5, Math.round(left / 5) * 5) : 15;
        if (t.pausedAt) store.patchMany([{ id, patch: fold }]);
        const r = run((s, now) => completeTask(s, id, now));
        if (!r.ok) return r;
        store.upsert(
          createTask({
            ...t,
            id: newId(),
            headline: `${t.headline} (rest)`,
            durationMin: restMin,
            status: 'todo',
            plannedDate: day.dateKey,
            createdAt: new Date().toISOString(),
            completedAt: null,
            startedAt: null,
            notBefore: null,
            postponeCount: 0,
            pausedAt: null,
            pausedMin: 0,
            extendedMin: 0,
            fixedStart: null,
            flexible: true,
            cascadeFromId: null,
            repeat: null,
            seriesId: null,
            checklist: t.checklist.filter((c) => !c.done).map((c) => ({ ...c, id: newId() })),
            subtasks: t.subtasks.filter((x) => !x.done).map((x) => ({ ...x, id: newId() })),
          }),
        );
        return { ok: true, restMin, message: `${restMin} min left. Added “${t.headline} (rest)” to today.` };
      },
      bumpForDeadline: (id) => {
        const target = items.find((i) => i.taskId === id);
        if (!target) return null;
        const candidates = items.filter(
          (i) =>
            i.state === 'upcoming' &&
            i.type === 'flexible' &&
            i.taskId !== id &&
            i.start < target.start &&
            !i.task.deadline &&
            i.task.importance < target.task.importance,
        );
        if (!candidates.length) return null;
        const pick = candidates.sort((a, b) => a.task.importance - b.task.importance || occupiedMin(b.task) - occupiedMin(a.task))[0];
        toTomorrow([pick.taskId]);
        return pick.task.headline;
      },
      replan: () => {
        prevPlan.current = null;
        setReplanNonce((n) => n + 1);
      },
      prompted,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, computed, byId, store, planLoaded, day, nowMin, run]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useDayPlan(): DayPlan {
  const v = useContext(Ctx);
  if (!v) throw new Error('useDayPlan must be used inside DayPlanProvider');
  return v;
}
