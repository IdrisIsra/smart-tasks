/**
 * Times are plain numbers: minutes since midnight of the day being planned
 * (e.g. 9:30 = 570). The app layer converts to and from real dates. This keeps
 * the engine free of time zones and Date objects, and makes it trivially testable.
 */
export type Minute = number;

export const CATEGORIES = [
  'work',
  'home',
  'personalDevelopment',
  'physicalHealth',
  'mentalHealth',
  'entertainment',
  'social',
] as const;
export type Category = (typeof CATEGORIES)[number];

/** 1 = low, 2 = normal, 3 = high, 4 = critical. */
export type Importance = 1 | 2 | 3 | 4;

export type TaskStatus = 'pending' | 'active' | 'done' | 'cancelled';

export interface Task {
  id: string;
  title: string;
  category: Category;
  /** Meetings always have a fixed start and can never be moved by the engine or postponed. */
  kind: 'task' | 'meeting';
  /** Flexible tasks may be moved anywhere in their category window, or pushed to tomorrow. */
  flexible: boolean;
  importance: Importance;
  durationMin: number;
  /** Pins the task to a time. Required for meetings; optional for inflexible tasks. */
  fixedStart?: Minute;
  /** Soft deadline (end time). The engine warns when a task would end after it. */
  deadline?: Minute;
  /** Earliest allowed start. Set by postponing, or by the user. */
  notBefore?: Minute;
  /** Cascading task: becomes available only after this task is done. */
  cascadeAfter?: string;
  /** Gap after the predecessor ends. Default 60 minutes. */
  cascadeGapMin?: number;
  status: TaskStatus;
  startedAt?: Minute;
  completedAt?: Minute;
  postponeCount?: number;
}

export interface Interval {
  start: Minute;
  end: Minute;
}

export interface EngineConfig {
  dayStart: Minute;
  dayEnd: Minute;
  /** Where in the day each category may be placed. Missing category = whole day. */
  categoryWindows?: Partial<Record<Category, Interval[]>>;
  /** Used when a postponed task has nothing after it to go behind. Default 15. */
  postponeFallbackMin?: number;
}

export type ItemType = 'fixed' | 'flexible' | 'active' | 'done';

export interface ScheduledItem {
  taskId: string;
  start: Minute;
  end: Minute;
  type: ItemType;
  /** Cascading task shown on the timeline but locked until its predecessor is done. */
  waiting: boolean;
  /** Active task running past its planned duration. */
  overrun?: boolean;
}

export type OverflowReason =
  | 'no_room'
  | 'bumped_by_higher_priority'
  | 'blocked_by_predecessor'
  | 'predecessor_cancelled';

export interface OverflowEntry {
  taskId: string;
  reason: OverflowReason;
}

export type Warning =
  | { type: 'deadline_at_risk'; taskId: string; end: Minute; deadline: Minute }
  | { type: 'fixed_conflict'; taskIds: [string, string] }
  | { type: 'overrun_into_fixed'; taskId: string; fixedTaskId: string };

export interface Plan {
  /** Sorted by start time. */
  items: ScheduledItem[];
  /** Tasks that did not fit today: the app offers them for tomorrow. */
  overflow: OverflowEntry[];
  warnings: Warning[];
}

export interface EngineState {
  tasks: Task[];
  config: EngineConfig;
  now: Minute;
  plan: Plan;
}

export class EngineError extends Error {
  constructor(
    public code:
      | 'unknown_task'
      | 'invalid_task'
      | 'meetings_cannot_be_postponed'
      | 'task_not_pending'
      | 'task_not_active'
      | 'cascade_locked',
    message: string,
  ) {
    super(message);
    this.name = 'EngineError';
  }
}
