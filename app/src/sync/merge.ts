/**
 * The pure part of sync: change stamps, delete markers and "newest change
 * wins" merging. No network or storage here, so it is unit tested
 * (tests/sync.test.ts).
 *
 * Every task carries `updatedAt`, the time it last changed on any device. A
 * deleted task leaves a tombstone (id -> time of the delete) until the server
 * has it. When a device hears about a change from the server it keeps whichever
 * side changed last. GUESS: device clocks are trusted; a phone with its clock
 * far off could win or lose a conflict it shouldn't.
 */
import type { Task } from '../model/task';

export type Tombstones = Record<string, string>;

/** One row of the `tasks` table as the app reads and writes it. */
export interface RemoteTaskRow {
  id: string;
  data: Task;
  deleted: boolean;
  client_updated_at: string;
  updated_at?: string;
}

/** A stamp strictly later than `prev`, so two changes within one millisecond still order. */
export function nextStamp(now: Date, prev?: string | null): string {
  let ms = now.getTime();
  if (prev) {
    const p = Date.parse(prev);
    if (!Number.isNaN(p) && p >= ms) ms = p + 1;
  }
  return new Date(ms).toISOString();
}

const ts = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

/**
 * After a local change: stamps every task that is new or different (compared
 * by object identity, which the reducer keeps for untouched tasks) and records
 * a tombstone for every task that disappeared.
 */
export function stampChanges(
  prev: Task[],
  next: Task[],
  tombstones: Tombstones,
  now: Date,
): { tasks: Task[]; tombstones: Tombstones } {
  const before = new Map(prev.map((t) => [t.id, t]));
  let tombs = tombstones;
  const tasks = next.map((t) => {
    const old = before.get(t.id);
    if (old === t) return t;
    if (tombs[t.id]) {
      tombs = { ...tombs };
      delete tombs[t.id];
    }
    return { ...t, updatedAt: nextStamp(now, old?.updatedAt ?? t.updatedAt) };
  });
  const ids = new Set(next.map((t) => t.id));
  for (const t of prev)
    if (!ids.has(t.id)) {
      if (tombs === tombstones) tombs = { ...tombs };
      tombs[t.id] = nextStamp(now, t.updatedAt);
    }
  return { tasks, tombstones: tombs };
}

/**
 * Applies rows from the server. A row only replaces what the device has when
 * it changed later than the device's copy (or the device's delete).
 */
export function applyRemoteRows(
  tasks: Task[],
  tombstones: Tombstones,
  rows: RemoteTaskRow[],
): { tasks: Task[]; tombstones: Tombstones; applied: string[] } {
  if (!rows.length) return { tasks, tombstones, applied: [] };
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const order = tasks.map((t) => t.id);
  let tombs = tombstones;
  const applied: string[] = [];
  for (const row of rows) {
    const local = byId.get(row.id);
    const localStamp = Math.max(ts(local?.updatedAt), ts(tombs[row.id]));
    const remoteStamp = ts(row.client_updated_at);
    if ((local || tombs[row.id]) && remoteStamp <= localStamp) continue;
    applied.push(row.id);
    if (tombs[row.id]) {
      if (tombs === tombstones) tombs = { ...tombs };
      delete tombs[row.id];
    }
    if (row.deleted) {
      byId.delete(row.id);
    } else {
      if (!local) order.push(row.id);
      byId.set(row.id, { ...row.data, id: row.id, updatedAt: row.client_updated_at });
    }
  }
  return {
    tasks: order.filter((id) => byId.has(id)).map((id) => byId.get(id)!),
    tombstones: tombs,
    applied,
  };
}

/** What the device has that the server does not know yet. `acked` maps id -> stamp the server has. */
export function pendingChanges(
  tasks: Task[],
  tombstones: Tombstones,
  acked: Record<string, string>,
): RemoteTaskRow[] {
  const rows: RemoteTaskRow[] = [];
  for (const t of tasks) {
    const stamp = t.updatedAt ?? t.createdAt;
    if (acked[t.id] !== stamp) rows.push({ id: t.id, data: t, deleted: false, client_updated_at: stamp });
  }
  for (const [id, at] of Object.entries(tombstones))
    if (acked[id] !== at) rows.push({ id, data: { id } as Task, deleted: true, client_updated_at: at });
  return rows;
}
