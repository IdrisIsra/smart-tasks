import { describe, expect, it } from 'vitest';
import { addDays, occurrenceTimes, periodDays } from '../src/model/recurrence';
import { rollover } from '../src/model/rollover';
import { createTask, Task, toDateKey } from '../src/model/task';

const W = { dayStart: 8 * 60, dayEnd: 22 * 60 };
const at = (key: string, h = 9) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, h);
};
// 2026-12-14 is a Monday.
const MON = '2026-12-14';

/** Simulates a week: each day runs rollover, then marks today's occurrences done unless `miss` says so. */
function simulate(series: Task, days: number, miss: (key: string) => boolean = () => false) {
  let tasks: Task[] = [series];
  const due: string[] = [];
  for (let i = 0; i < days; i++) {
    const key = addDays(MON, i);
    tasks = rollover(tasks, at(key), W).tasks;
    const todays = tasks.filter((t) => t.seriesId === series.id && t.plannedDate === key);
    if (todays.length) due.push(key);
    if (!miss(key)) tasks = tasks.map((t) => (todays.includes(t) ? { ...t, status: 'done' as const } : t));
  }
  return { due, tasks };
}

describe('periodDays', () => {
  it('weeks start on Monday', () => {
    expect(periodDays('2026-12-17', 'week')[0]).toBe(MON);
    expect(periodDays('2026-12-20', 'week')[6]).toBe('2026-12-20');
  });
  it('months have all their days', () => {
    expect(periodDays('2026-02-10', 'month')).toHaveLength(28);
  });
});

describe('repeating tasks', () => {
  it('3 times a week on any day lands on Mon, Wed, Fri', () => {
    const s = createTask({ headline: 'Gym', plannedDate: MON, repeat: { kind: 'times_per', count: 3, per: 'week', availableDays: [] } });
    expect(simulate(s, 7).due).toEqual(['2026-12-14', '2026-12-16', '2026-12-18']);
  });

  it('catches up the day after a miss', () => {
    const s = createTask({ plannedDate: MON, repeat: { kind: 'times_per', count: 3, per: 'week', availableDays: [] } });
    const { due } = simulate(s, 7, (k) => k === MON);
    expect(due.slice(0, 2)).toEqual([MON, '2026-12-15']);
  });

  it('only uses the allowed days', () => {
    const s = createTask({ plannedDate: MON, repeat: { kind: 'times_per', count: 2, per: 'week', availableDays: [2, 4] } });
    expect(simulate(s, 7).due).toEqual(['2026-12-15', '2026-12-17']);
  });

  it('every 2 days counts from the start day', () => {
    const s = createTask({ plannedDate: MON, repeat: { kind: 'every', interval: 2, unit: 'day', availableDays: [] } });
    expect(simulate(s, 6).due).toEqual(['2026-12-14', '2026-12-16', '2026-12-18']);
  });

  it('every 3 hours makes several floating occurrences', () => {
    const s = createTask({ durationMin: 5, plannedDate: MON, fixedStart: '09:00', repeat: { kind: 'every', interval: 3, unit: 'hour', availableDays: [] } });
    expect(occurrenceTimes(s, MON, [s], W)).toEqual([540, 720, 900, 1080, 1260]);
    const r = rollover([s], at(MON), W);
    const occ = r.tasks.filter((t) => t.seriesId === s.id);
    expect(occ).toHaveLength(5);
    expect(occ.every((o) => o.flexible && o.fixedStart === null && o.notBefore)).toBe(true);
  });

  it('does not start before the series start day', () => {
    const s = createTask({ plannedDate: '2026-12-16', repeat: { kind: 'every', interval: 1, unit: 'day', availableDays: [] } });
    expect(rollover([s], at(MON), W).created).toHaveLength(0);
  });

  it('is idempotent and resets checklists', () => {
    const s = createTask({
      plannedDate: MON,
      checklist: [{ id: 'a', text: 'Warm up', done: true }],
      repeat: { kind: 'every', interval: 1, unit: 'day', availableDays: [] },
    });
    const once = rollover([s], at(MON), W);
    const twice = rollover(once.tasks, at(MON, 15), W);
    expect(twice.changed).toBe(false);
    const occ = once.tasks.find((t) => t.seriesId === s.id)!;
    expect(occ.repeat).toBeNull();
    expect(occ.checklist[0].done).toBe(false);
  });
});

describe('carry-over', () => {
  it('moves unfinished tasks to today and resets their timer', () => {
    const t = createTask({ plannedDate: '2026-12-12', status: 'in_progress', startedAt: '2026-12-12T10:00:00Z', pausedMin: 4 });
    const done = createTask({ plannedDate: '2026-12-12', status: 'done' });
    const later = createTask({ plannedDate: '2026-12-20' });
    const backlog = createTask({ plannedDate: null });
    const r = rollover([t, done, later, backlog], at(MON), W);
    expect(r.carried).toEqual([t.id]);
    const moved = r.tasks.find((x) => x.id === t.id)!;
    expect(moved).toMatchObject({ plannedDate: MON, status: 'todo', startedAt: null, pausedMin: 0 });
    expect(r.tasks.find((x) => x.id === done.id)!.plannedDate).toBe('2026-12-12');
  });

  it('skips missed meetings and missed occurrences instead of carrying them', () => {
    const meeting = createTask({ tags: ['meeting'], fixedStart: '10:00', flexible: false, plannedDate: '2026-12-13' });
    const occ = createTask({ seriesId: 'x', plannedDate: '2026-12-13' });
    const r = rollover([meeting, occ], at(MON), W);
    expect(r.skipped.sort()).toEqual([meeting.id, occ.id].sort());
    expect(r.carried).toEqual([]);
  });

  it('uses local dates', () => {
    expect(toDateKey(at(MON, 23))).toBe(MON);
  });
});
