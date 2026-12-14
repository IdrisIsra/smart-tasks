import { describe, expect, it } from 'vitest';
import { createTask, type Task } from '../src/model/task';
import { occurrenceId } from '../src/model/recurrence';
import { applyRemoteRows, nextStamp, pendingChanges, stampChanges, type RemoteTaskRow } from '../src/sync/merge';

const T0 = new Date('2026-12-14T10:00:00.000Z');
const at = (min: number) => new Date(T0.getTime() + min * 60000);
const iso = (min: number) => at(min).toISOString();
const task = (id: string, headline: string, updatedMin?: number): Task =>
  createTask({ id, headline, updatedAt: updatedMin === undefined ? undefined : iso(updatedMin) });
const row = (id: string, headline: string, min: number, deleted = false): RemoteTaskRow => ({
  id,
  data: task(id, headline),
  deleted,
  client_updated_at: iso(min),
});

describe('nextStamp', () => {
  it('is always later than the previous stamp', () => {
    expect(nextStamp(at(0), iso(5))).toBe(new Date(at(5).getTime() + 1).toISOString());
    expect(nextStamp(at(10), iso(5))).toBe(iso(10));
  });
});

describe('stampChanges', () => {
  it('stamps changed and new tasks, leaves untouched ones, tombstones removed ones', () => {
    const a = task('a', 'A', 0);
    const b = task('b', 'B', 0);
    const c = task('c', 'C', 0);
    const next = [a, { ...b, headline: 'B2' }, task('d', 'D')];
    const r = stampChanges([a, b, c], next, {}, at(3));
    expect(r.tasks[0]).toBe(a);
    expect(r.tasks[1].updatedAt).toBe(iso(3));
    expect(r.tasks[2].updatedAt).toBe(iso(3));
    expect(r.tombstones).toEqual({ c: iso(3) });
  });

  it('drops the tombstone when a task comes back', () => {
    const r = stampChanges([], [task('c', 'C')], { c: iso(1) }, at(2));
    expect(r.tombstones).toEqual({});
  });
});

describe('applyRemoteRows', () => {
  it('takes newer remote changes and keeps newer local ones', () => {
    const local = [task('a', 'local A', 5), task('b', 'local B', 5)];
    const r = applyRemoteRows(local, {}, [row('a', 'remote A', 6), row('b', 'remote B', 4)]);
    expect(r.tasks.map((t) => t.headline)).toEqual(['remote A', 'local B']);
    expect(r.tasks[0].updatedAt).toBe(iso(6));
    expect(r.applied).toEqual(['a']);
  });

  it('adds tasks it has never seen and applies remote deletes', () => {
    const r = applyRemoteRows([task('a', 'A', 1)], {}, [row('n', 'New', 2), row('a', '', 3, true)]);
    expect(r.tasks.map((t) => t.id)).toEqual(['n']);
  });

  it('ignores an older remote copy of a task deleted here, and revives a newer one', () => {
    const older = applyRemoteRows([], { a: iso(5) }, [row('a', 'A', 4)]);
    expect(older.tasks).toEqual([]);
    expect(older.tombstones).toEqual({ a: iso(5) });
    const newer = applyRemoteRows([], { a: iso(5) }, [row('a', 'A', 6)]);
    expect(newer.tasks.map((t) => t.id)).toEqual(['a']);
    expect(newer.tombstones).toEqual({});
  });

  it('does not add a task that was deleted remotely and never seen here', () => {
    const r = applyRemoteRows([], {}, [row('x', '', 1, true)]);
    expect(r.tasks).toEqual([]);
  });
});

describe('pendingChanges', () => {
  it('lists tasks and deletes the server has not acknowledged', () => {
    const a = task('a', 'A', 1);
    const b = task('b', 'B', 2);
    const rows = pendingChanges([a, b], { gone: iso(3) }, { a: iso(1) });
    expect(rows.map((r) => [r.id, r.deleted])).toEqual([
      ['b', false],
      ['gone', true],
    ]);
  });

  it('treats tasks from before sync existed (no stamp) as pending, stamped with createdAt', () => {
    const t = createTask({ id: 'old', createdAt: iso(0) });
    delete t.updatedAt;
    expect(pendingChanges([t], {}, {})[0].client_updated_at).toBe(iso(0));
  });
});

describe('two devices', () => {
  it('converge when both edit and sync in turn', () => {
    // Device 1 and 2 start with the same task.
    let d1 = [task('a', 'A', 0)];
    let d2 = [task('a', 'A', 0)];
    const server = new Map<string, RemoteTaskRow>();
    const push = (tasks: Task[], acked: Record<string, string>) => {
      for (const r of pendingChanges(tasks, {}, acked)) {
        const cur = server.get(r.id);
        if (!cur || cur.client_updated_at <= r.client_updated_at) server.set(r.id, r);
        acked[r.id] = r.client_updated_at;
      }
    };
    const ack1: Record<string, string> = {};
    const ack2: Record<string, string> = {};
    d1 = stampChanges(d1, [{ ...d1[0], headline: 'from 1' }], {}, at(1)).tasks;
    d2 = stampChanges(d2, [{ ...d2[0], headline: 'from 2' }], {}, at(2)).tasks;
    push(d1, ack1);
    push(d2, ack2);
    d1 = applyRemoteRows(d1, {}, [...server.values()]).tasks;
    d2 = applyRemoteRows(d2, {}, [...server.values()]).tasks;
    expect(d1[0].headline).toBe('from 2');
    expect(d2[0].headline).toBe('from 2');
  });
});

describe('occurrence ids', () => {
  it('are the same on every device', () => {
    expect(occurrenceId('s1', '2026-12-14', null)).toBe('s1@2026-12-14');
    expect(occurrenceId('s1', '2026-12-14', 540)).toBe('s1@2026-12-14T0540');
  });
});
