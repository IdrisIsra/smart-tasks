import type { Task } from '../model/task';

/**
 * Seconds of planned work left on a running task (negative once over),
 * counting "+5 min" extensions and standing still while paused.
 */
export function timerLeftSec(task: Task, nowMs: number): number {
  const startedAt = task.startedAt ? new Date(task.startedAt).getTime() : nowMs;
  const clock = task.pausedAt ? new Date(task.pausedAt).getTime() : nowMs;
  const workSec = (task.durationMin + (task.extendedMin ?? 0)) * 60;
  const elapsed = Math.max(0, (clock - startedAt) / 1000 - (task.pausedMin ?? 0) * 60);
  return workSec - elapsed;
}
