/**
 * Translates between the app's Task (ISO dates, store statuses) and the
 * rescheduling engine's Task (minutes since midnight of the planned day).
 *
 * The app store stays the source of truth. The engine only ever sees today's
 * tasks, rebuilt from the store on every change.
 */
import type {
  Category as EngineCategory,
  EngineConfig,
  Interval,
  Task as EngineTask,
} from '../engine';
import { isSeries, occupiedMin, type CategoryId, type Task } from '../model/task';
import { DEFAULT_SETTINGS, type Settings } from '../store/SettingsStore';

/**
 * GUESS: the day runs 08:00 to 22:00, and work tasks only go between 09:00 and
 * 17:00 (17:00 matches the default deadline). Every other category may go
 * anywhere in the day. Meetings and pinned tasks ignore these windows.
 * All four times are editable in Settings.
 */
export function dayConfig(s: Pick<Settings, 'dayStart' | 'dayEnd' | 'workStart' | 'workEnd'> = DEFAULT_SETTINGS): EngineConfig {
  return {
    dayStart: s.dayStart,
    dayEnd: s.dayEnd,
    categoryWindows: { work: [{ start: s.workStart, end: s.workEnd }] },
  };
}

export const DAY_CONFIG: EngineConfig = dayConfig();

export const categoryWindow = (c: CategoryId, s: Settings = DEFAULT_SETTINGS): Interval | undefined =>
  c === 'work' ? { start: s.workStart, end: s.workEnd } : undefined;

/** Minutes the task takes on today's timeline, counting a pause that is still going on. */
export function engineDuration(t: Task, nowMs: number = Date.now()): number {
  const ongoingPause = t.pausedAt ? Math.max(0, Math.floor((nowMs - new Date(t.pausedAt).getTime()) / 60000)) : 0;
  return Math.max(1, Math.round(occupiedMin(t) + ongoingPause));
}

const CATEGORY_TO_ENGINE: Record<CategoryId, EngineCategory> = {
  work: 'work',
  home: 'home',
  personal_development: 'personalDevelopment',
  physical_health: 'physicalHealth',
  mental_health: 'mentalHealth',
  entertainment: 'entertainment',
  social: 'social',
};

export interface Day {
  dateKey: string;
  /** Local midnight in ms. */
  midnight: number;
}

/** ISO -> minutes since midnight of `day`, or undefined if not set. */
export const isoToMin = (iso: string | null | undefined, day: Day): number | undefined =>
  iso ? Math.floor((new Date(iso).getTime() - day.midnight) / 60000) : undefined;

const minToIso = (min: number, day: Day): string => new Date(day.midnight + min * 60000).toISOString();

const sameDay = (iso: string | null | undefined, day: Day): boolean => {
  const m = isoToMin(iso, day);
  return m !== undefined && m >= 0 && m < 24 * 60;
};

export const isMeeting = (t: Task) => t.tags.includes('meeting') && !!t.fixedStart;

/** A task "was postponed today" if its notBefore falls on this day. Pinned tasks then float. */
export const postponedToday = (t: Task, day: Day) => sameDay(t.notBefore, day);

export interface EngineInput {
  engineTasks: EngineTask[];
  /** Today's tasks whose cascade parent is planned on another day and not done yet. */
  blocked: { task: Task; parent: Task }[];
}

export function toEngine(all: Task[], day: Day, nowMs: number = Date.now()): EngineInput {
  const byId = new Map(all.map((t) => [t.id, t]));
  const candidates = all.filter((t) => {
    if (t.plannedDate !== day.dateKey) return false;
    if (isSeries(t)) return false; // the rule itself; its occurrences are planned
    if (t.status === 'postponed' || t.status === 'skipped') return false; // moved off the day
    if (t.status === 'done') return sameDay(t.completedAt, day);
    return true;
  });
  const included = new Set(candidates.map((t) => t.id));
  const blocked: EngineInput['blocked'] = [];
  const engineTasks: EngineTask[] = [];

  for (const t of candidates) {
    let cascadeAfter: string | undefined;
    if (t.cascadeFromId) {
      const parent = byId.get(t.cascadeFromId);
      if (parent && included.has(parent.id)) cascadeAfter = parent.id;
      else if (parent && parent.status !== 'done' && parent.status !== 'skipped') {
        blocked.push({ task: t, parent });
        continue;
      }
    }

    const meeting = isMeeting(t);
    const pinned = !!t.fixedStart && (meeting || !t.flexible) && !(postponedToday(t, day) && !meeting);
    const deadline = isoToMin(t.deadline, day);
    const startedToday = sameDay(t.startedAt, day);

    const e: EngineTask = {
      id: t.id,
      title: t.headline,
      category: CATEGORY_TO_ENGINE[t.category] ?? 'personalDevelopment',
      kind: meeting ? 'meeting' : 'task',
      flexible: meeting ? false : t.flexible,
      importance: t.importance,
      durationMin: engineDuration(t, nowMs),
      status: 'pending',
      postponeCount: t.postponeCount ?? 0,
    };
    if (pinned) e.fixedStart = parseFixed(t.fixedStart!);
    // A deadline on a later day does not matter today.
    if (deadline !== undefined && deadline < 24 * 60) e.deadline = deadline;
    if (postponedToday(t, day)) e.notBefore = isoToMin(t.notBefore, day);
    if (cascadeAfter) {
      e.cascadeAfter = cascadeAfter;
      e.cascadeGapMin = t.cascadeOffsetMin;
    }

    if (t.status === 'done') {
      e.status = 'done';
      e.completedAt = isoToMin(t.completedAt, day);
      // Done without the timer: GUESS it took its planned duration (same rule as the engine).
      e.startedAt = startedToday ? isoToMin(t.startedAt, day) : Math.max(0, e.completedAt! - e.durationMin);
    } else if (t.status === 'in_progress' && startedToday) {
      e.status = 'active';
      e.startedAt = isoToMin(t.startedAt, day);
    }
    engineTasks.push(e);
  }
  return { engineTasks, blocked };
}

const parseFixed = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
};

/**
 * Turns the engine's view of a task back into a patch for the store. Only the
 * fields the engine changes. `nowMin` and `nowIso` let us keep seconds for
 * timestamps that the engine set to "now", so the focus timer stays exact.
 */
export function fromEngine(before: EngineTask, after: EngineTask, day: Day, nowMin: number, nowIso: string): Partial<Task> | null {
  const patch: Partial<Task> = {};
  const iso = (m: number) => (m === nowMin ? nowIso : minToIso(m, day));
  if (after.status !== before.status) {
    patch.status = after.status === 'active' ? 'in_progress' : after.status === 'done' ? 'done' : after.status === 'cancelled' ? 'postponed' : 'todo';
  }
  if (after.startedAt !== before.startedAt) patch.startedAt = after.startedAt === undefined ? null : iso(after.startedAt);
  if (after.completedAt !== before.completedAt)
    patch.completedAt = after.completedAt === undefined ? null : iso(after.completedAt);
  if (after.notBefore !== before.notBefore) patch.notBefore = after.notBefore === undefined ? null : minToIso(after.notBefore, day);
  if ((after.postponeCount ?? 0) !== (before.postponeCount ?? 0)) patch.postponeCount = after.postponeCount ?? 0;
  return Object.keys(patch).length ? patch : null;
}
