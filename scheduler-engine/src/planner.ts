import { byPriority, priorityScore } from './priority';
import { clipToDay, findEarliestSlot, overlaps } from './slots';
import {
  EngineError,
  type EngineConfig,
  type Interval,
  type Minute,
  type OverflowEntry,
  type Plan,
  type ScheduledItem,
  type Task,
  type Warning,
} from './types';

const DEFAULT_CASCADE_GAP = 60;

export function validateTasks(tasks: Task[]): void {
  const ids = new Map(tasks.map((t) => [t.id, t]));
  if (ids.size !== tasks.length) throw new EngineError('invalid_task', 'Duplicate task ids');
  for (const t of tasks) {
    if (!(t.durationMin > 0)) throw new EngineError('invalid_task', `${t.id}: duration must be > 0`);
    if (t.kind === 'meeting' && t.fixedStart === undefined)
      throw new EngineError('invalid_task', `${t.id}: a meeting needs a fixedStart`);
    if (t.cascadeAfter !== undefined) {
      if (!ids.has(t.cascadeAfter))
        throw new EngineError('invalid_task', `${t.id}: unknown predecessor ${t.cascadeAfter}`);
      // cycle check
      const seen = new Set<string>([t.id]);
      let cur = ids.get(t.cascadeAfter);
      while (cur) {
        if (seen.has(cur.id)) throw new EngineError('invalid_task', `${t.id}: cascade cycle`);
        seen.add(cur.id);
        cur = cur.cascadeAfter ? ids.get(cur.cascadeAfter) : undefined;
      }
    }
  }
}

/** Pinned = has a fixed time on the timeline (all meetings, plus inflexible tasks with a time). */
export function isPinned(t: Task): boolean {
  return t.fixedStart !== undefined;
}

interface Blockers {
  busy: (Interval & { taskId: string; type: 'fixed' | 'active' })[];
  items: ScheduledItem[];
  warnings: Warning[];
}

function collectBlockers(tasks: Task[], byId: Map<string, Task>, now: Minute): Blockers {
  const busy: Blockers['busy'] = [];
  const items: ScheduledItem[] = [];
  for (const t of tasks) {
    if (t.status === 'cancelled') continue;
    if (t.status === 'done') {
      if (t.startedAt !== undefined && t.completedAt !== undefined)
        items.push({ taskId: t.id, start: t.startedAt, end: t.completedAt, type: 'done', waiting: false });
      continue;
    }
    if (t.status === 'active') {
      const start = t.startedAt ?? now;
      const plannedEnd = start + t.durationMin;
      const end = Math.max(plannedEnd, now);
      busy.push({ taskId: t.id, start, end, type: 'active' });
      items.push({ taskId: t.id, start, end, type: 'active', waiting: false, overrun: now > plannedEnd });
      continue;
    }
    if (isPinned(t)) {
      const start = t.fixedStart!;
      const end = start + t.durationMin;
      const pred = t.cascadeAfter ? byId.get(t.cascadeAfter) : undefined;
      busy.push({ taskId: t.id, start, end, type: 'fixed' });
      items.push({ taskId: t.id, start, end, type: 'fixed', waiting: !!pred && pred.status !== 'done' });
    }
  }
  const warnings: Warning[] = [];
  for (let i = 0; i < busy.length; i++) {
    for (let j = i + 1; j < busy.length; j++) {
      const a = busy[i]!;
      const b = busy[j]!;
      if (!overlaps(a, b)) continue;
      if (a.type === 'active' || b.type === 'active') {
        const [act, fix] = a.type === 'active' ? [a, b] : [b, a];
        warnings.push({ type: 'overrun_into_fixed', taskId: act.taskId, fixedTaskId: fix.taskId });
      } else {
        warnings.push({ type: 'fixed_conflict', taskIds: [a.taskId, b.taskId] });
      }
    }
  }
  return { busy, items, warnings };
}

function windowsFor(t: Task, config: EngineConfig): Interval[] {
  const day = { start: config.dayStart, end: config.dayEnd };
  return clipToDay(config.categoryWindows?.[t.category] ?? [day], day);
}

/** Moves each cascading task right after its predecessor if the predecessor comes later in the list. */
function respectCascades(order: Task[]): Task[] {
  const inOrder = new Map(order.map((t) => [t.id, t]));
  const out: Task[] = [];
  const visited = new Set<string>();
  const visit = (t: Task) => {
    if (visited.has(t.id)) return;
    visited.add(t.id);
    const pred = t.cascadeAfter ? inOrder.get(t.cascadeAfter) : undefined;
    if (pred) visit(pred);
    out.push(t);
  };
  order.forEach(visit);
  return out;
}

interface Attempt {
  items: ScheduledItem[];
  overflow: OverflowEntry[];
}

function attempt(
  order: Task[],
  excluded: Set<string>,
  blockers: Blockers,
  byId: Map<string, Task>,
  config: EngineConfig,
  now: Minute,
): Attempt {
  const busy: Interval[] = blockers.busy.map((b) => ({ start: b.start, end: b.end }));
  const ends = new Map<string, Minute>(blockers.busy.map((b) => [b.taskId, b.end]));
  const items: ScheduledItem[] = [];
  const overflow: OverflowEntry[] = [];

  for (const t of order) {
    if (excluded.has(t.id)) {
      overflow.push({ taskId: t.id, reason: 'bumped_by_higher_priority' });
      continue;
    }
    let minStart = Math.max(now, config.dayStart, t.notBefore ?? -Infinity);
    let waiting = false;
    if (t.cascadeAfter) {
      const pred = byId.get(t.cascadeAfter)!;
      const gap = t.cascadeGapMin ?? DEFAULT_CASCADE_GAP;
      if (pred.status === 'cancelled') {
        overflow.push({ taskId: t.id, reason: 'predecessor_cancelled' });
        continue;
      }
      if (pred.status === 'done') {
        minStart = Math.max(minStart, (pred.completedAt ?? now) + gap);
      } else {
        const predEnd = ends.get(pred.id);
        if (predEnd === undefined) {
          overflow.push({ taskId: t.id, reason: 'blocked_by_predecessor' });
          continue;
        }
        minStart = Math.max(minStart, predEnd + gap);
        waiting = true;
      }
    }
    const start = findEarliestSlot(busy, windowsFor(t, config), minStart, t.durationMin);
    if (start === null) {
      overflow.push({ taskId: t.id, reason: 'no_room' });
      continue;
    }
    const end = start + t.durationMin;
    busy.push({ start, end });
    ends.set(t.id, end);
    items.push({ taskId: t.id, start, end, type: 'flexible', waiting });
  }
  return { items, overflow };
}

/** Every task (directly or transitively) that cascades from `id`. */
function cascadeChain(id: string, tasks: Task[]): Set<string> {
  const out = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of tasks) {
      if (t.cascadeAfter && (t.cascadeAfter === id || out.has(t.cascadeAfter)) && !out.has(t.id)) {
        out.add(t.id);
        grew = true;
      }
    }
  }
  return out;
}

/**
 * Places the given pending, unpinned tasks in the given order around fixed and
 * active blocks. When a task does not fit, lower priority tasks are bumped to
 * make room for it, but only if that actually lets it fit.
 */
export function placeInOrder(tasks: Task[], order: Task[], config: EngineConfig, now: Minute): Plan {
  validateTasks(tasks);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const blockers = collectBlockers(tasks, byId, now);
  const ordered = respectCascades(order);

  const excluded = new Set<string>();
  const givenUp = new Set<string>();
  let result = attempt(ordered, excluded, blockers, byId, config, now);

  for (let guard = 0; guard < ordered.length * 2; guard++) {
    const stuck = ordered
      .filter((t) => !givenUp.has(t.id))
      .filter((t) => result.overflow.some((o) => o.taskId === t.id && o.reason === 'no_room'));
    const target = byPriority(stuck, config)[0];
    if (!target) break;

    const targetScore = priorityScore(target, config);
    const protectedIds = new Set<string>([target.id]);
    // Never bump the target's own predecessors.
    for (let p = target.cascadeAfter; p; p = byId.get(p)?.cascadeAfter) protectedIds.add(p);
    const candidates = result.items
      .map((i) => byId.get(i.taskId)!)
      .filter((t) => !protectedIds.has(t.id) && priorityScore(t, config) < targetScore);
    // Lowest priority first; among equals, the one placed latest.
    const evictOrder = byPriority(candidates, config).reverse();

    const trial = new Set(excluded);
    let fixed: Attempt | null = null;
    for (const victim of evictOrder) {
      trial.add(victim.id);
      cascadeChain(victim.id, tasks).forEach((id) => trial.add(id));
      const r = attempt(ordered, trial, blockers, byId, config, now);
      if (r.items.some((i) => i.taskId === target.id)) {
        fixed = r;
        break;
      }
    }
    if (fixed) {
      trial.forEach((id) => excluded.add(id));
      result = fixed;
    } else {
      givenUp.add(target.id);
    }
  }

  const items = [...blockers.items, ...result.items].sort((a, b) => a.start - b.start || a.end - b.end);
  const warnings: Warning[] = [...blockers.warnings];
  for (const item of items) {
    const t = byId.get(item.taskId)!;
    if (item.type !== 'done' && t.deadline !== undefined && item.end > t.deadline)
      warnings.push({ type: 'deadline_at_risk', taskId: t.id, end: item.end, deadline: t.deadline });
  }
  return { items, overflow: result.overflow, warnings };
}

function floatingTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => t.status === 'pending' && !isPinned(t));
}

/** Fresh plan for the day: fixed items first, everything else by priority. */
export function buildPlan(tasks: Task[], config: EngineConfig, now: Minute): Plan {
  return placeInOrder(tasks, byPriority(floatingTasks(tasks), config), config, now);
}

/**
 * Re-plan after something changed, keeping the order the person already sees:
 * tasks keep their previous sequence and are packed as early as possible from
 * `now`. New or previously overflowed tasks are added after them by priority.
 */
export function reflow(tasks: Task[], previous: Plan, config: EngineConfig, now: Minute): Plan {
  return placeInOrder(tasks, floatingOrderFrom(tasks, previous, config), config, now);
}

export function floatingOrderFrom(tasks: Task[], previous: Plan, config: EngineConfig): Task[] {
  const floating = floatingTasks(tasks);
  const prevPos = new Map(previous.items.map((i, idx) => [i.taskId, idx]));
  const known = floating
    .filter((t) => prevPos.has(t.id))
    .sort((a, b) => prevPos.get(a.id)! - prevPos.get(b.id)!);
  return [...known, ...byPriority(floating.filter((t) => !prevPos.has(t.id)), config)];
}
