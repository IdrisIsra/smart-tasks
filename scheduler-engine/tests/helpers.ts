import type { EngineConfig, EngineState, Plan, Task } from '../src';

/** h(9, 30) -> 570 minutes since midnight. */
export const h = (hour: number, min = 0) => hour * 60 + min;

export function task(p: Partial<Task> & { id: string }): Task {
  return {
    title: p.id,
    category: 'personalDevelopment',
    kind: 'task',
    flexible: true,
    importance: 2,
    durationMin: 15,
    status: 'pending',
    ...p,
  };
}

export function meeting(id: string, start: number, durationMin = 30, p: Partial<Task> = {}): Task {
  return task({ id, kind: 'meeting', flexible: false, category: 'work', fixedStart: start, durationMin, importance: 3, ...p });
}

export const day: EngineConfig = { dayStart: h(8), dayEnd: h(22) };

export function at(plan: Plan | EngineState, id: string) {
  const p = 'plan' in plan ? plan.plan : plan;
  const item = p.items.find((i) => i.taskId === id);
  return item ? { start: item.start, end: item.end } : undefined;
}

export function order(plan: Plan | EngineState): string[] {
  const p = 'plan' in plan ? plan.plan : plan;
  return p.items.filter((i) => i.type !== 'done').map((i) => i.taskId);
}
