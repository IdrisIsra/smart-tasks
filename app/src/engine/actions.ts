import { buildPlan, floatingOrderFrom, placeInOrder, reflow } from './planner';
import { EngineError, type EngineConfig, type EngineState, type Minute, type Task } from './types';

/** Starts a new day: builds the plan from scratch by priority. */
export function createState(tasks: Task[], config: EngineConfig, now: Minute): EngineState {
  return { tasks, config, now, plan: buildPlan(tasks, config, now) };
}

function getTask(state: EngineState, id: string): Task {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) throw new EngineError('unknown_task', `Unknown task ${id}`);
  return t;
}

function withTask(state: EngineState, id: string, patch: Partial<Task>): Task[] {
  return state.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t));
}

function reflowed(state: EngineState, tasks: Task[], now: Minute): EngineState {
  return { ...state, tasks, now, plan: reflow(tasks, state.plan, state.config, now) };
}

/** Time passes. Re-packs the day: catches overruns and tasks whose slot was missed. */
export function tick(state: EngineState, now: Minute): EngineState {
  return reflowed(state, state.tasks, now);
}

/** "Ready to start?" -> yes. Opens the timer for the task's duration. */
export function startTask(state: EngineState, id: string, now: Minute): EngineState {
  const t = getTask(state, id);
  if (t.status !== 'pending') throw new EngineError('task_not_pending', `${id} is ${t.status}`);
  if (t.cascadeAfter && getTask(state, t.cascadeAfter).status !== 'done')
    throw new EngineError('cascade_locked', `${id} waits for ${t.cascadeAfter}`);
  // GUESS: starting a task while another is active pauses nothing; we simply allow it.
  return reflowed(state, withTask(state, id, { status: 'active', startedAt: now }), now);
}

/**
 * Marks a task done. If it finished early, everything after it moves earlier;
 * if it ran over, everything was already pushed by tick(). Cascading tasks unlock.
 */
export function completeTask(state: EngineState, id: string, now: Minute): EngineState {
  const t = getTask(state, id);
  if (t.status === 'done' || t.status === 'cancelled')
    throw new EngineError('task_not_pending', `${id} is ${t.status}`);
  const patch: Partial<Task> = { status: 'done', completedAt: now };
  // Done without using the timer: GUESS it took its planned duration, ending now.
  if (t.startedAt === undefined) patch.startedAt = Math.max(now - t.durationMin, 0);
  return reflowed(state, withTask(state, id, patch), now);
}

export function cancelTask(state: EngineState, id: string, now: Minute): EngineState {
  getTask(state, id);
  return reflowed(state, withTask(state, id, { status: 'cancelled' }), now);
}

export function addTask(state: EngineState, task: Task, now: Minute): EngineState {
  return reflowed(state, [...state.tasks, task], now);
}

/**
 * "Not now." Moves the task behind the next thing on the timeline (the next
 * task or meeting), then re-packs. If nothing follows, it moves
 * `postponeFallbackMin` (default 15) later. If it no longer fits today it ends
 * up in `plan.overflow`, i.e. tomorrow.
 */
export function postponeTask(state: EngineState, id: string, now: Minute): EngineState {
  const t = getTask(state, id);
  if (t.kind === 'meeting')
    throw new EngineError('meetings_cannot_be_postponed', `${id} is a meeting`);
  if (t.status !== 'pending' && t.status !== 'active')
    throw new EngineError('task_not_pending', `${id} is ${t.status}`);

  // An active task that is postponed goes back to pending. A pinned inflexible
  // task loses its pin (GUESS) and is placed like any other task from here on.
  const base: Task = {
    ...t,
    status: 'pending',
    startedAt: undefined,
    fixedStart: undefined,
    postponeCount: (t.postponeCount ?? 0) + 1,
  };
  const tasks0 = state.tasks.map((x) => (x.id === id ? base : x));

  // Pass 1: the day without this task, to see what comes next.
  const order1 = floatingOrderFrom(tasks0, state.plan, state.config).filter((x) => x.id !== id);
  const p1 = placeInOrder(tasks0, order1, state.config, now);
  // "Next" = the first thing at or after where this task currently sits.
  const ref = state.plan.items.find((i) => i.taskId === id)?.start ?? now;
  const next = p1.items.find((i) => i.type !== 'done' && i.end > now && i.start >= ref);
  const notBefore = next ? next.end : now + (state.config.postponeFallbackMin ?? 15);

  // Pass 2: put it right behind that item, keep everyone else's order.
  const postponed: Task = { ...base, notBefore: Math.max(notBefore, base.notBefore ?? -Infinity) };
  const tasks = tasks0.map((x) => (x.id === id ? postponed : x));
  const startOf = new Map(p1.items.map((i) => [i.taskId, i.start]));
  const cut = next ? next.start : now;
  const before = order1.filter((x) => (startOf.get(x.id) ?? Infinity) <= cut);
  const after = order1.filter((x) => (startOf.get(x.id) ?? Infinity) > cut);
  const plan = placeInOrder(tasks, [...before, postponed, ...after], state.config, now);
  return { ...state, tasks, now, plan };
}
