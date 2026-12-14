/**
 * Which notifications today's plan needs. Pure, so it is easy to test.
 *
 * - At each task's planned start: "Time for …", which opens the focus card.
 * - A heads-up before it: the task's own reminder if it has a time reminder,
 *   otherwise the default from Settings (GUESS: 5 minutes, per the spec).
 * Only items that have not started yet and are not locked behind a cascade.
 */
import type { Task } from '../model/task';
import type { PlannedNotification } from './types';

export interface NotifyItem {
  taskId: string;
  /** Minutes since midnight. */
  start: number;
  waiting: boolean;
  state: 'done' | 'running' | 'due' | 'missed' | 'upcoming';
  meeting: boolean;
  task: Task;
}

export interface NotifyOptions {
  notifyAtStart: boolean;
  headsUpMin: number;
}

/** iOS keeps at most 64 pending notifications per app. */
export const MAX_SCHEDULED = 40;

const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

export function plannedNotifications(items: NotifyItem[], midnight: number, nowMs: number, opts: NotifyOptions): PlannedNotification[] {
  const out: PlannedNotification[] = [];
  for (const i of items) {
    if (i.state !== 'upcoming' || i.waiting) continue;
    const at = midnight + i.start * 60000;
    const name = i.task.headline || 'Untitled task';
    if (opts.notifyAtStart)
      out.push({
        key: `${i.taskId}:start`,
        taskId: i.taskId,
        at,
        title: i.meeting ? `Meeting now: ${name}` : `Time for: ${name}`,
        body: i.meeting ? `${i.task.durationMin} min` : `${i.task.durationMin} min · Ready to start?`,
      });
    const r = i.task.reminder;
    const before = r ? (r.minutesBefore ?? 0) : opts.headsUpMin;
    if (before > 0)
      out.push({
        key: `${i.taskId}:before`,
        taskId: i.taskId,
        at: at - before * 60000,
        title: `In ${before} min: ${name}`,
        body: r?.note?.trim() || `Starts at ${hhmm(i.start)}${i.task.location ? ` · ${i.task.location}` : ''}`,
      });
  }
  return out
    .filter((n) => n.at > nowMs)
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_SCHEDULED);
}
