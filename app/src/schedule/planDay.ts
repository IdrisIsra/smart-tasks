import { isActive, Task } from '../model/task';

/**
 * PLACEHOLDER day planner. The real rescheduling engine (postpone, overrun,
 * finish early, meetings as hard blocks) is built separately and should replace
 * this function behind the same signature.
 *
 * Current behaviour:
 * - Fixed (non-flexible) tasks sit at their fixedStart.
 * - Flexible tasks fill the gaps from the start of the day, highest importance first.
 * - Cascading tasks are placed right after their parent's slot plus the offset.
 */
export interface PlannedSlot {
  task: Task;
  start: number; // minutes since midnight
  end: number;
  active: boolean;
}

export interface PlanOptions {
  dayStartMin?: number; // GUESS: 08:00
  dayEndMin?: number; // GUESS: 22:00
}

export const parseHHmm = (s: string): number => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
};

export const formatMin = (min: number): string => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

export function planDay(tasks: Task[], dateKey: string, opts: PlanOptions = {}): PlannedSlot[] {
  const dayStart = opts.dayStartMin ?? 8 * 60;
  const day = tasks.filter((t) => t.plannedDate === dateKey && t.status !== 'postponed');

  const slots: PlannedSlot[] = [];
  const busy: [number, number][] = [];
  const overlaps = (s: number, e: number) => busy.some(([bs, be]) => s < be && e > bs);
  const findGap = (from: number, len: number) => {
    let s = from;
    // Step in 5-minute increments; fine for a placeholder.
    while (overlaps(s, s + len)) s += 5;
    return s;
  };
  const place = (task: Task, start: number) => {
    const end = start + task.durationMin;
    busy.push([start, end]);
    slots.push({ task, start, end, active: isActive(task, tasks) });
  };

  day.filter((t) => !t.flexible && t.fixedStart).forEach((t) => place(t, parseHHmm(t.fixedStart!)));

  const flexible = day
    .filter((t) => (t.flexible || !t.fixedStart) && !t.cascadeFromId)
    .sort((a, b) => b.importance - a.importance);
  const followUps = day.filter((t) => t.cascadeFromId && (t.flexible || !t.fixedStart));

  const placeWithFollowUps = (t: Task) => {
    place(t, findGap(dayStart, t.durationMin));
    const parentSlot = slots[slots.length - 1];
    followUps
      .filter((f) => f.cascadeFromId === t.id)
      .forEach((f) => place(f, findGap(parentSlot.end + f.cascadeOffsetMin, f.durationMin)));
  };
  flexible.forEach(placeWithFollowUps);
  // Follow-ups whose parent is on another day.
  followUps
    .filter((f) => !slots.some((s) => s.task.id === f.id))
    .forEach((f) => place(f, findGap(dayStart, f.durationMin)));

  return slots.sort((a, b) => a.start - b.start);
}
