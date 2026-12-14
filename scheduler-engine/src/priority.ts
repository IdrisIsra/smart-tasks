import type { EngineConfig, Task } from './types';

/**
 * GUESS: a simple additive score. Importance dominates; inflexible tasks and
 * tasks due today get a bump. Postponing does not lower priority, so a postponed
 * task is not quietly starved.
 */
export function priorityScore(task: Task, config: EngineConfig): number {
  let score = task.importance * 100;
  if (!task.flexible) score += 50;
  if (task.deadline !== undefined && task.deadline <= config.dayEnd) score += 60;
  return score;
}

/** Highest priority first; ties: earlier deadline, then shorter task, then input order. */
export function byPriority(tasks: Task[], config: EngineConfig): Task[] {
  return tasks
    .map((t, i) => ({ t, i }))
    .sort((a, b) => {
      const d = priorityScore(b.t, config) - priorityScore(a.t, config);
      if (d !== 0) return d;
      const da = a.t.deadline ?? Infinity;
      const db = b.t.deadline ?? Infinity;
      if (da !== db) return da - db;
      if (a.t.durationMin !== b.t.durationMin) return a.t.durationMin - b.t.durationMin;
      return a.i - b.i;
    })
    .map((x) => x.t);
}
