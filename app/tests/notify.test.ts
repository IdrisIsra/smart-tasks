import { describe, expect, it } from 'vitest';
import { plannedNotifications, type NotifyItem } from '../src/notify/plan';
import { createTask } from '../src/model/task';

const midnight = new Date(2026, 11, 14).getTime();
const now = midnight + 9 * 60 * 60000; // 09:00
const item = (start: number, extra: Partial<NotifyItem> = {}, task = createTask({ headline: 'Write', durationMin: 30 })): NotifyItem => ({
  taskId: task.id,
  start,
  waiting: false,
  state: 'upcoming',
  meeting: false,
  task,
  ...extra,
});

describe('plannedNotifications', () => {
  it('adds a start notification and a default heads-up', () => {
    const list = plannedNotifications([item(600)], midnight, now, { notifyAtStart: true, headsUpMin: 5 });
    expect(list.map((n) => (n.at - midnight) / 60000)).toEqual([595, 600]);
    expect(list[1].title).toBe('Time for: Write');
  });

  it("uses the task's own reminder over the default", () => {
    const t = createTask({ headline: 'Call', reminder: { minutesBefore: 30, location: null, note: 'Bring notes' } });
    const list = plannedNotifications([item(600, {}, t)], midnight, now, { notifyAtStart: false, headsUpMin: 5 });
    expect(list).toHaveLength(1);
    expect((list[0].at - midnight) / 60000).toBe(570);
    expect(list[0].body).toBe('Bring notes');
  });

  it('skips started, locked and past items', () => {
    const list = plannedNotifications(
      [item(600, { state: 'running' }), item(620, { waiting: true }), item(500), item(541)],
      midnight,
      now,
      { notifyAtStart: true, headsUpMin: 5 },
    );
    // 09:01 start only; its 08:56 heads-up is in the past.
    expect(list.map((n) => (n.at - midnight) / 60000)).toEqual([541]);
  });
});
