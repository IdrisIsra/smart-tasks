import { describe, expect, it } from 'vitest';
import {
  EngineError,
  addTask,
  buildPlan,
  cancelTask,
  completeTask,
  createState,
  findEarliestSlot,
  postponeTask,
  startTask,
  tick,
} from '../src';
import { at, day, h, meeting, order, task } from './helpers';

describe('findEarliestSlot', () => {
  const win = [{ start: h(8), end: h(12) }];
  it('returns minStart when free', () => {
    expect(findEarliestSlot([], win, h(9), 30)).toBe(h(9));
  });
  it('skips busy blocks and gaps that are too small', () => {
    const busy = [
      { start: h(9), end: h(9, 20) },
      { start: h(9, 30), end: h(10) },
    ];
    expect(findEarliestSlot(busy, win, h(9), 15)).toBe(h(10));
    expect(findEarliestSlot(busy, win, h(9), 10)).toBe(h(9, 20));
  });
  it('jumps to the next window and returns null when nothing fits', () => {
    const two = [
      { start: h(8), end: h(9) },
      { start: h(13), end: h(14) },
    ];
    expect(findEarliestSlot([], two, h(8, 50), 30)).toBe(h(13));
    expect(findEarliestSlot([], two, h(8), 90)).toBeNull();
  });
});

describe('initial placement', () => {
  it('places more important tasks first', () => {
    const plan = buildPlan(
      [task({ id: 'low', importance: 1 }), task({ id: 'crit', importance: 4 }), task({ id: 'mid', importance: 2 })],
      day,
      h(9),
    );
    expect(order(plan)).toEqual(['crit', 'mid', 'low']);
    expect(at(plan, 'crit')).toEqual({ start: h(9), end: h(9, 15) });
  });

  it('keeps meetings fixed and flows other tasks around them', () => {
    const plan = buildPlan(
      [meeting('standup', h(9, 20), 30), task({ id: 'a', durationMin: 30 }), task({ id: 'b', durationMin: 15 })],
      day,
      h(9),
    );
    expect(at(plan, 'standup')).toEqual({ start: h(9, 20), end: h(9, 50) });
    // b (15m) fits before the meeting, a (30m) does not
    expect(at(plan, 'b')).toEqual({ start: h(9), end: h(9, 15) });
    expect(at(plan, 'a')).toEqual({ start: h(9, 50), end: h(10, 20) });
  });

  it('respects category windows', () => {
    const plan = buildPlan(
      [task({ id: 'gym', category: 'physicalHealth', durationMin: 60 }), task({ id: 'report', category: 'work' })],
      { ...day, categoryWindows: { work: [{ start: h(9), end: h(17) }], physicalHealth: [{ start: h(18), end: h(21) }] } },
      h(8),
    );
    expect(at(plan, 'report')!.start).toBe(h(9));
    expect(at(plan, 'gym')!.start).toBe(h(18));
  });

  it('never places anything before now or the day start', () => {
    const plan = buildPlan([task({ id: 'a' })], day, h(6));
    expect(at(plan, 'a')!.start).toBe(h(8));
    const later = buildPlan([task({ id: 'a' })], day, h(14, 7));
    expect(at(later, 'a')!.start).toBe(h(14, 7));
  });

  it('sends what does not fit to overflow (tomorrow)', () => {
    const plan = buildPlan(
      [task({ id: 'a', durationMin: 60 }), task({ id: 'b', durationMin: 60 })],
      { dayStart: h(8), dayEnd: h(9, 30) },
      h(8),
    );
    expect(order(plan)).toEqual(['a']);
    expect(plan.overflow).toEqual([{ taskId: 'b', reason: 'no_room' }]);
  });

  it('bumps a less important task to make room for a more important one', () => {
    // Small window: the low task grabs the only slot if placed first by order.
    const tasks = [
      task({ id: 'low', importance: 1, durationMin: 30, category: 'home' }),
      task({ id: 'high', importance: 4, durationMin: 60 }),
    ];
    const cfg = { dayStart: h(8), dayEnd: h(9), categoryWindows: { home: [{ start: h(8), end: h(9) }] } };
    const plan = buildPlan(tasks, cfg, h(8));
    expect(order(plan)).toEqual(['high']);
    expect(plan.overflow).toEqual([{ taskId: 'low', reason: 'no_room' }]);
  });

  it('warns when a deadline is at risk', () => {
    const plan = buildPlan(
      [meeting('m', h(9), 120), task({ id: 'a', deadline: h(10) })],
      day,
      h(9),
    );
    expect(plan.warnings).toContainEqual({ type: 'deadline_at_risk', taskId: 'a', end: h(11, 15), deadline: h(10) });
  });

  it('flags overlapping meetings', () => {
    const plan = buildPlan([meeting('m1', h(10), 60), meeting('m2', h(10, 30), 30)], day, h(9));
    expect(plan.warnings).toContainEqual({ type: 'fixed_conflict', taskIds: ['m1', 'm2'] });
  });

  it('rejects invalid input', () => {
    expect(() => buildPlan([task({ id: 'm', kind: 'meeting' })], day, h(9))).toThrow(EngineError);
    expect(() => buildPlan([task({ id: 'a', durationMin: 0 })], day, h(9))).toThrow(/duration/);
    expect(() =>
      buildPlan([task({ id: 'a', cascadeAfter: 'b' }), task({ id: 'b', cascadeAfter: 'a' })], day, h(9)),
    ).toThrow(/cycle/);
  });
});

describe('postponing', () => {
  const tasks = () => [
    task({ id: 'a', importance: 4 }),
    task({ id: 'b', importance: 3 }),
    task({ id: 'c', importance: 2 }),
  ];

  it('moves the task behind the next one and pulls the next one forward', () => {
    let s = createState(tasks(), day, h(9));
    expect(order(s)).toEqual(['a', 'b', 'c']);
    s = postponeTask(s, 'a', h(9));
    expect(order(s)).toEqual(['b', 'a', 'c']);
    expect(at(s, 'b')).toEqual({ start: h(9), end: h(9, 15) });
    expect(at(s, 'a')).toEqual({ start: h(9, 15), end: h(9, 30) });
    expect(s.tasks.find((t) => t.id === 'a')!.postponeCount).toBe(1);
  });

  it('goes behind a meeting if the meeting is next', () => {
    let s = createState([meeting('m', h(9), 30), task({ id: 'a' }), task({ id: 'b', importance: 1 })], day, h(8, 45));
    expect(order(s)).toEqual(['a', 'm', 'b']);
    s = postponeTask(s, 'a', h(8, 45));
    expect(at(s, 'a')!.start).toBe(h(9, 30));
    // b is short enough to fill the 15 minutes freed before the meeting
    expect(order(s)).toEqual(['b', 'm', 'a']);
  });

  it('moves the last task of the day 15 minutes later, or to tomorrow if no room', () => {
    let s = createState([task({ id: 'a' })], day, h(9));
    s = postponeTask(s, 'a', h(9));
    expect(at(s, 'a')!.start).toBe(h(9, 15));

    let late = createState([task({ id: 'a' })], day, h(21, 45));
    late = postponeTask(late, 'a', h(21, 45));
    expect(late.plan.overflow).toEqual([{ taskId: 'a', reason: 'no_room' }]);
  });

  it('refuses to postpone a meeting', () => {
    const s = createState([meeting('m', h(10))], day, h(9));
    expect(() => postponeTask(s, 'm', h(9))).toThrow(/meeting/);
  });

  it('can postpone a task that was already started', () => {
    let s = createState(tasks(), day, h(9));
    s = startTask(s, 'a', h(9));
    s = postponeTask(s, 'a', h(9, 5));
    expect(s.tasks.find((t) => t.id === 'a')!.status).toBe('pending');
    expect(order(s)).toEqual(['b', 'a', 'c']);
    expect(at(s, 'b')!.start).toBe(h(9, 5));
  });

  it('can postpone repeatedly', () => {
    let s = createState(tasks(), day, h(9));
    s = postponeTask(s, 'a', h(9));
    s = postponeTask(s, 'a', h(9));
    expect(order(s)).toEqual(['b', 'c', 'a']);
  });
});

describe('overruns and finishing early', () => {
  const tasks = () => [
    task({ id: 'a', importance: 4, durationMin: 30 }),
    task({ id: 'b', importance: 3, durationMin: 30 }),
    task({ id: 'c', importance: 2, durationMin: 30 }),
  ];

  it('pushes the following tasks when a task runs long', () => {
    let s = createState(tasks(), day, h(9));
    s = startTask(s, 'a', h(9));
    s = tick(s, h(9, 45)); // 15 min over
    expect(s.plan.items.find((i) => i.taskId === 'a')).toMatchObject({ type: 'active', overrun: true, end: h(9, 45) });
    expect(at(s, 'b')).toEqual({ start: h(9, 45), end: h(10, 15) });
    expect(at(s, 'c')).toEqual({ start: h(10, 15), end: h(10, 45) });
    s = completeTask(s, 'a', h(9, 50));
    expect(at(s, 'b')!.start).toBe(h(9, 50));
  });

  it('pulls following tasks earlier when a task finishes early', () => {
    let s = createState(tasks(), day, h(9));
    s = startTask(s, 'a', h(9));
    s = completeTask(s, 'a', h(9, 10));
    expect(at(s, 'b')).toEqual({ start: h(9, 10), end: h(9, 40) });
    expect(at(s, 'c')).toEqual({ start: h(9, 40), end: h(10, 10) });
    expect(s.plan.items.find((i) => i.taskId === 'a')).toMatchObject({ type: 'done', start: h(9), end: h(9, 10) });
  });

  it('keeps tasks around a meeting when overrunning, and warns if the overrun eats into it', () => {
    let s = createState([meeting('m', h(9, 30), 30), ...tasks()], day, h(9));
    s = startTask(s, 'a', h(9));
    expect(at(s, 'b')!.start).toBe(h(10)); // after meeting
    s = tick(s, h(9, 40));
    expect(at(s, 'm')).toEqual({ start: h(9, 30), end: h(10) });
    expect(s.plan.warnings).toContainEqual({ type: 'overrun_into_fixed', taskId: 'a', fixedTaskId: 'm' });
    expect(at(s, 'b')!.start).toBe(h(10));
  });

  it('keeps the order the person already sees when reflowing', () => {
    let s = createState(tasks(), day, h(9));
    // A new critical task added mid-day goes after the existing ones instead of reshuffling.
    s = addTask(s, task({ id: 'new', importance: 4 }), h(9));
    expect(order(s)).toEqual(['a', 'b', 'c', 'new']);
  });

  it('reschedules a task whose slot passed without being started', () => {
    let s = createState(tasks(), day, h(9));
    s = tick(s, h(9, 20));
    expect(at(s, 'a')!.start).toBe(h(9, 20));
  });

  it('frees the slot of a cancelled task', () => {
    let s = createState(tasks(), day, h(9));
    s = cancelTask(s, 'a', h(9));
    expect(at(s, 'b')!.start).toBe(h(9));
  });
});

describe('cascading tasks', () => {
  const tasks = () => [task({ id: 'cook', durationMin: 30 }), task({ id: 'dishes', cascadeAfter: 'cook' })];

  it('shows the follow-up one hour after the predecessor, locked', () => {
    const s = createState(tasks(), day, h(18));
    expect(s.plan.items.find((i) => i.taskId === 'dishes')).toMatchObject({ start: h(19, 30), waiting: true });
    expect(() => startTask(s, 'dishes', h(19, 30))).toThrow(/waits/);
  });

  it('is placed after its predecessor even if more important', () => {
    const s = createState(
      [task({ id: 'cook', durationMin: 30, importance: 1 }), task({ id: 'dishes', cascadeAfter: 'cook', importance: 4 })],
      day,
      h(18),
    );
    expect(at(s, 'dishes')!.start).toBe(h(19, 30));
  });

  it('unlocks and moves with the predecessor completion time', () => {
    let s = createState(tasks(), day, h(18));
    s = startTask(s, 'cook', h(18));
    s = completeTask(s, 'cook', h(18, 50)); // ran 20 min over
    expect(s.plan.items.find((i) => i.taskId === 'dishes')).toMatchObject({ start: h(19, 50), waiting: false });
    s = startTask(s, 'dishes', h(19, 50));
    expect(s.tasks.find((t) => t.id === 'dishes')!.status).toBe('active');
  });

  it('follows the predecessor when it is postponed', () => {
    let s = createState([...tasks(), task({ id: 'x', importance: 1 })], day, h(18));
    s = postponeTask(s, 'cook', h(18));
    const cook = at(s, 'cook')!;
    expect(at(s, 'dishes')!.start).toBe(cook.end + 60);
  });

  it('respects a custom gap', () => {
    const s = createState([task({ id: 'a' }), task({ id: 'b', cascadeAfter: 'a', cascadeGapMin: 0 })], day, h(9));
    expect(at(s, 'b')!.start).toBe(h(9, 15));
  });

  it('drops the follow-up when the predecessor is cancelled', () => {
    let s = createState(tasks(), day, h(18));
    s = cancelTask(s, 'cook', h(18));
    expect(s.plan.overflow).toContainEqual({ taskId: 'dishes', reason: 'predecessor_cancelled' });
  });

  it('moves the follow-up to tomorrow if the predecessor does not fit today', () => {
    const s = createState(tasks(), { dayStart: h(8), dayEnd: h(8, 20) }, h(8));
    expect(s.plan.overflow).toEqual([
      { taskId: 'cook', reason: 'no_room' },
      { taskId: 'dishes', reason: 'blocked_by_predecessor' },
    ]);
  });
});

describe('inflexible tasks', () => {
  it('a pinned inflexible task blocks time like a meeting', () => {
    const s = createState(
      [task({ id: 'meds', flexible: false, fixedStart: h(9), durationMin: 5 }), task({ id: 'a', durationMin: 15 })],
      day,
      h(8, 50),
    );
    expect(at(s, 'meds')).toEqual({ start: h(9), end: h(9, 5) });
    expect(at(s, 'a')!.start).toBe(h(9, 5));
  });

  it('can still be postponed by the person, and then floats', () => {
    let s = createState(
      [task({ id: 'meds', flexible: false, fixedStart: h(9), durationMin: 5 }), task({ id: 'a' })],
      day,
      h(9),
    );
    s = postponeTask(s, 'meds', h(9));
    expect(order(s)).toEqual(['a', 'meds']);
  });

  it('an unpinned inflexible task outranks a flexible one of the same importance', () => {
    const s = createState([task({ id: 'flex' }), task({ id: 'firm', flexible: false })], day, h(9));
    expect(order(s)).toEqual(['firm', 'flex']);
  });
});
