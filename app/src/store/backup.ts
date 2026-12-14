/**
 * Backup and restore of all tasks as JSON. A stop-gap until accounts and cloud
 * sync exist: lets a person move their data between phone and web by hand.
 */
import { createTask, type Task } from '../model/task';

export const BACKUP_VERSION = 1;

export function toBackup(tasks: Task[]): string {
  return JSON.stringify({ app: 'focusday', version: BACKUP_VERSION, exportedAt: new Date().toISOString(), tasks }, null, 2);
}

/** Parses a backup (or a bare task array). Throws with a readable message when it isn't one. */
export function fromBackup(text: string): Task[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('That isn’t valid backup text. Paste the whole export, from the first { to the last }.');
  }
  const list = Array.isArray(data) ? data : (data as { tasks?: unknown })?.tasks;
  if (!Array.isArray(list)) throw new Error('No tasks found in that text.');
  return list.map((raw, i) => {
    const t = raw as Partial<Task>;
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || typeof t.headline !== 'string')
      throw new Error(`Task ${i + 1} is missing its id or headline.`);
    // Fill fields added in later versions with their defaults.
    return createTask({ ...t, id: t.id, createdAt: t.createdAt ?? new Date().toISOString() });
  });
}
