/**
 * Start-of-day housekeeping, run whenever the app opens or the date changes
 * (and after every edit; it is idempotent).
 *
 * 1. Unfinished tasks from earlier days move to today (carry-over).
 * 2. Past occurrences of repeating tasks that were not done are marked
 *    skipped: the series will offer the next one, no pile-up.
 * 3. Past meetings that were not marked done are marked skipped.
 * 4. Repeating tasks get today's occurrences (src/model/recurrence.ts).
 *
 * GUESSES (see README): a carried task keeps its postpone count and its fixed
 * time (if that time has already passed today it shows as Missed and can be
 * given a new slot); a running timer from an earlier day is dropped.
 */
import { makeOccurrence, occurrenceTimes, type DayWindow } from './recurrence';
import { isSeries, Task, toDateKey } from './task';

export interface RolloverResult {
  tasks: Task[];
  /** Ids of tasks moved from an earlier day to today. */
  carried: string[];
  /** Ids of occurrences created for today. */
  created: string[];
  /** Ids of tasks marked skipped. */
  skipped: string[];
  changed: boolean;
}

const OPEN: Task['status'][] = ['todo', 'in_progress', 'postponed'];
const isMeetingTask = (t: Task) => t.tags.includes('meeting') && !!t.fixedStart;

export function rollover(tasks: Task[], now: Date, window: DayWindow): RolloverResult {
  const today = toDateKey(now);
  const carried: string[] = [];
  const skipped: string[] = [];

  let next = tasks.map((t) => {
    if (isSeries(t)) return t;
    if (!t.plannedDate || t.plannedDate >= today || !OPEN.includes(t.status)) return t;
    if (t.seriesId || isMeetingTask(t)) {
      skipped.push(t.id);
      return { ...t, status: 'skipped' as const, startedAt: null, pausedAt: null };
    }
    carried.push(t.id);
    return {
      ...t,
      plannedDate: today,
      status: 'todo' as const,
      startedAt: null,
      notBefore: null,
      pausedAt: null,
      pausedMin: 0,
      extendedMin: 0,
    };
  });

  const created: Task[] = [];
  for (const series of next) {
    if (!isSeries(series)) continue;
    const already = next.some((t) => t.seriesId === series.id && t.plannedDate === today);
    if (already) continue;
    for (const start of occurrenceTimes(series, today, next, window)) created.push(makeOccurrence(series, today, start, now));
  }
  if (created.length) next = [...next, ...created];

  return {
    tasks: next,
    carried,
    created: created.map((t) => t.id),
    skipped,
    changed: carried.length > 0 || skipped.length > 0 || created.length > 0,
  };
}
