import type { Interval, Minute } from './types';

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/**
 * Earliest start >= minStart where [start, start + duration] sits fully inside one
 * window and touches no busy interval. The earliest feasible start is always
 * minStart, the end of a busy interval, or the start of a window, so only those
 * candidates are checked.
 */
export function findEarliestSlot(
  busy: Interval[],
  windows: Interval[],
  minStart: Minute,
  duration: number,
): Minute | null {
  const candidates = [minStart, ...busy.map((b) => b.end), ...windows.map((w) => w.start)]
    .filter((c) => c >= minStart)
    .sort((a, b) => a - b);
  for (const c of candidates) {
    const slot = { start: c, end: c + duration };
    const inWindow = windows.some((w) => slot.start >= w.start && slot.end <= w.end);
    if (inWindow && !busy.some((b) => overlaps(slot, b))) return c;
  }
  return null;
}

export function clipToDay(windows: Interval[], day: Interval): Interval[] {
  return windows
    .map((w) => ({ start: Math.max(w.start, day.start), end: Math.min(w.end, day.end) }))
    .filter((w) => w.end > w.start);
}
