/**
 * Task model for Focusday.
 *
 * Fields follow the product brief. Anything marked GUESS is a choice made
 * without explicit direction and is easy to change.
 */

export type CategoryId =
  | 'work'
  | 'home'
  | 'personal_development'
  | 'physical_health'
  | 'mental_health'
  | 'entertainment'
  | 'social';

export interface CategoryInfo {
  id: CategoryId;
  label: string;
  /** Ionicons glyph name. */
  icon: string;
  /** Accent colour used on cards and chips. Readable on both themes. */
  color: string;
}

export const CATEGORIES: CategoryInfo[] = [
  { id: 'work', label: 'Work', icon: 'briefcase-outline', color: '#4C7BF4' },
  { id: 'home', label: 'Home', icon: 'home-outline', color: '#E0913A' },
  { id: 'personal_development', label: 'Personal Development', icon: 'school-outline', color: '#8B5CF6' },
  { id: 'physical_health', label: 'Physical Health', icon: 'barbell-outline', color: '#22A06B' },
  { id: 'mental_health', label: 'Mental Health', icon: 'leaf-outline', color: '#14A3B8' },
  { id: 'entertainment', label: 'Entertainment', icon: 'game-controller-outline', color: '#E5487A' },
  { id: 'social', label: 'Social', icon: 'people-outline', color: '#D9A400' },
];

export const categoryInfo = (id: CategoryId): CategoryInfo =>
  CATEGORIES.find((c) => c.id === id) ?? CATEGORIES[0];

/** GUESS: four levels. The brief says "Importance" without a scale. */
export type Importance = 1 | 2 | 3 | 4;
export const IMPORTANCE_LABELS: Record<Importance, string> = {
  1: 'Low',
  2: 'Medium',
  3: 'High',
  4: 'Critical',
};

/** Duration presets from the brief. Any other number of minutes is allowed too. */
export const DURATION_PRESETS = [
  { id: 'small', label: 'Small', minutes: 5 },
  { id: 'medium', label: 'Medium', minutes: 15 },
  { id: 'large', label: 'Large', minutes: 60 },
] as const;
export const DEFAULT_DURATION_MIN = 15;

/** 0 = Sunday … 6 = Saturday, same as Date.getDay(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** GUESS: workdays are Monday to Friday until the user can configure it. */
export const DEFAULT_WORKDAYS: Weekday[] = [1, 2, 3, 4, 5];

export type Repeat =
  | {
      /** "x times a week/month" */
      kind: 'times_per';
      count: number;
      per: 'week' | 'month';
      availableDays: Weekday[];
    }
  | {
      /** "every x day/hour" */
      kind: 'every';
      interval: number;
      unit: 'day' | 'hour';
      availableDays: Weekday[];
    };

export interface Reminder {
  /** Fire this many minutes before the scheduled start. GUESS: relative, not absolute. */
  minutesBefore: number | null;
  /** Fire on arriving at a place (free text until maps are wired up). */
  location: string | null;
  note: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

/** GUESS: subtasks are light-weight (title, duration, done) rather than full tasks. */
export interface Subtask {
  id: string;
  title: string;
  durationMin: number;
  done: boolean;
}

/** GUESS: plain name plus optional email until accounts and sharing exist. */
export interface CoResponsible {
  id: string;
  name: string;
  email: string | null;
  done: boolean;
}

/**
 * 'skipped' = let go without doing it: a missed occurrence of a repeating task,
 * a past meeting nobody marked done, or "drop it" after repeated postponing.
 */
export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'postponed' | 'skipped';

export interface Task {
  id: string;
  headline: string;
  description: string;
  category: CategoryId;
  /** Subcategory or project, free text. */
  project: string;
  tags: string[];
  /** Flexible tasks can be moved by the scheduler. Meetings are not flexible. */
  flexible: boolean;
  importance: Importance;
  durationMin: number;
  /** ISO date-time, or null when no deadline is set. */
  deadline: string | null;
  repeat: Repeat | null;
  /**
   * Cascading: this task follows another one and only activates once that
   * one is completed. Set on the follow-up task.
   */
  cascadeFromId: string | null;
  /** Gap after the parent task, 60 minutes by default (brief: "1 hour later"). */
  cascadeOffsetMin: number;
  location: string;
  reminder: Reminder | null;
  checklist: ChecklistItem[];
  subtasks: Subtask[];
  coResponsibles: CoResponsible[];

  status: TaskStatus;
  /** Day the task is planned for, YYYY-MM-DD. Null means backlog. */
  plannedDate: string | null;
  /** Fixed start time for non-flexible tasks, "HH:mm". Flexible tasks may leave it null. */
  fixedStart: string | null;
  createdAt: string;
  completedAt: string | null;

  // Runtime fields written by the rescheduling engine. Optional so tasks saved
  // by older versions still load.
  /** When the focus timer was started (ISO). Set while in progress and kept once done. */
  startedAt?: string | null;
  /** Earliest start after a postpone (ISO). Only counts on the day it was set. */
  notBefore?: string | null;
  /** How many times the task was postponed. */
  postponeCount?: number;
  /** While the focus timer is paused: when the pause began (ISO). */
  pausedAt?: string | null;
  /** Minutes the focus timer has been paused in total. The task occupies this much extra time today. */
  pausedMin?: number;
  /** Minutes added with "+5 min" / "+15 min" when time was up. */
  extendedMin?: number;
  /**
   * Set on a single day's occurrence of a repeating task: the id of the task
   * that holds the repeat rule (the "series"). The series itself is never
   * planned; the app creates one occurrence per due day (src/model/recurrence.ts).
   */
  seriesId?: string | null;
  /**
   * When this task last changed on any device (ISO). Set by the task store on
   * every change and used by sync: the newest change wins.
   */
  updatedAt?: string;
}

/** A task that holds a repeat rule and spawns daily occurrences. */
export const isSeries = (t: Task) => !!t.repeat && !t.seriesId;

/** Planned minutes including extensions and pauses: what the task occupies on today's timeline. */
export const occupiedMin = (t: Task) => t.durationMin + (t.extendedMin ?? 0) + (t.pausedMin ?? 0);

let counter = 0;
export const newId = (): string =>
  `${Date.now().toString(36)}${(counter++).toString(36)}${randomPart()}${randomPart()}`;

/** Ids are shared across all accounts once synced, so they carry 16 random characters. */
const randomPart = () => Math.random().toString(36).slice(2, 10).padEnd(8, '0');

export const toDateKey = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const isWorkday = (d: Date, workdays: Weekday[] = DEFAULT_WORKDAYS) =>
  workdays.includes(d.getDay() as Weekday);

/**
 * Default deadline from the brief: 17:00 on a workday.
 * GUESS: "a workday" means today if today is a workday and it is before 17:00,
 * otherwise the next workday.
 */
export function defaultDeadline(now: Date = new Date(), workdays: Weekday[] = DEFAULT_WORKDAYS): Date {
  const d = new Date(now);
  d.setHours(17, 0, 0, 0);
  if (isWorkday(d, workdays) && d.getTime() > now.getTime()) return d;
  for (let i = 1; i <= 7; i++) {
    const next = new Date(d);
    next.setDate(d.getDate() + i);
    if (isWorkday(next, workdays)) return next;
  }
  return d;
}

export function createTask(partial: Partial<Task> = {}): Task {
  return {
    id: newId(),
    headline: '',
    description: '',
    category: 'personal_development',
    project: '',
    tags: [],
    flexible: true,
    importance: 2,
    durationMin: DEFAULT_DURATION_MIN,
    deadline: null,
    repeat: null,
    cascadeFromId: null,
    cascadeOffsetMin: 60,
    location: '',
    reminder: null,
    checklist: [],
    subtasks: [],
    coResponsibles: [],
    status: 'todo',
    plannedDate: toDateKey(new Date()),
    fixedStart: null,
    createdAt: new Date().toISOString(),
    completedAt: null,
    startedAt: null,
    notBefore: null,
    postponeCount: 0,
    pausedAt: null,
    pausedMin: 0,
    extendedMin: 0,
    seriesId: null,
    ...partial,
  };
}

/** Follow-up task for the "cascading" option. */
export function createCascadeTask(parent: Task): Task {
  return createTask({
    headline: `Follow-up: ${parent.headline}`.trim(),
    category: parent.category,
    project: parent.project,
    tags: [...parent.tags],
    importance: parent.importance,
    plannedDate: parent.plannedDate,
    cascadeFromId: parent.id,
    cascadeOffsetMin: 60,
  });
}
