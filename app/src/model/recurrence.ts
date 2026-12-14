/**
 * Repeating tasks.
 *
 * A task with a `repeat` rule is a "series". It is never planned itself.
 * Instead, on each day the rule says it is due, the app creates an ordinary
 * task for that day (an "occurrence") with `seriesId` pointing at the series.
 * Occurrences are planned, started, postponed and completed like any task.
 *
 * Rules (all GUESSES, see README):
 * - "x times a week/month": paced across the allowed days of the period
 *   (week starts Monday). A day gets an occurrence when fewer occurrences were
 *   done before it than the even pace expects by the end of that day. So 3 a
 *   week on any day gives Mon, Wed, Fri, and a missed Monday is caught up on
 *   Tuesday.
 * - "every x days": counted from the series' start day; days not in
 *   `availableDays` are skipped (the count is not shifted).
 * - "every x hours": several occurrences on each allowed day, the first at the
 *   series' fixed time or at the start of the day, then every x hours while
 *   they still fit before the end of the day. Each one may not start before its
 *   time but stays flexible after that.
 * - An empty `availableDays` list means every day.
 */
import { createTask, newId, Repeat, Task, toDateKey, Weekday, WEEKDAY_SHORT } from './task';

const DAY_MS = 24 * 60 * 60 * 1000;

export const parseDateKey = (key: string): Date => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (key: string, n: number): string => {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + n);
  return toDateKey(d);
};

/** Whole days from a to b (b - a), robust to daylight saving changes. */
export const daysBetween = (a: string, b: string): number =>
  Math.round((parseDateKey(b).getTime() - parseDateKey(a).getTime()) / DAY_MS);

const allowed = (key: string, days: Weekday[]) => days.length === 0 || days.includes(parseDateKey(key).getDay() as Weekday);

/** All date keys of the week (Monday start) or month that contains `key`. */
export function periodDays(key: string, per: 'week' | 'month'): string[] {
  const d = parseDateKey(key);
  if (per === 'week') {
    const offset = (d.getDay() + 6) % 7; // Monday = 0
    const monday = addDays(key, -offset);
    return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  }
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const out: string[] = [];
  for (let x = first; x.getMonth() === d.getMonth(); x = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1))
    out.push(toDateKey(x));
  return out;
}

/** The day a series starts counting from. */
export const seriesAnchor = (series: Task): string => series.plannedDate ?? toDateKey(new Date(series.createdAt));

export interface DayWindow {
  /** Minutes since midnight. */
  dayStart: number;
  dayEnd: number;
}

/**
 * Start times (minutes since midnight, or null for "any time") of the
 * occurrences due on `dateKey`. Empty when the series is not due that day.
 */
export function occurrenceTimes(series: Task, dateKey: string, all: Task[], window: DayWindow): (number | null)[] {
  const r = series.repeat;
  if (!r) return [];
  const anchor = seriesAnchor(series);
  if (dateKey < anchor) return [];
  if (!allowed(dateKey, r.availableDays)) return [];

  if (r.kind === 'every') {
    const interval = Math.max(1, Math.round(r.interval));
    if (r.unit === 'day') return daysBetween(anchor, dateKey) % interval === 0 ? [null] : [];
    // Hours.
    const first = series.fixedStart ? parseTime(series.fixedStart) : window.dayStart;
    const times: number[] = [];
    for (let t = first; t + series.durationMin <= window.dayEnd && times.length < 24; t += interval * 60) times.push(t);
    return times;
  }

  // times_per week / month, paced.
  const days = periodDays(dateKey, r.per).filter((k) => k >= anchor && allowed(k, r.availableDays));
  const idx = days.indexOf(dateKey);
  if (idx < 0 || r.count <= 0) return [];
  const expectedByToday = Math.ceil((r.count * (idx + 1)) / days.length);
  const doneBefore = all.filter(
    (t) => t.seriesId === series.id && t.status === 'done' && t.plannedDate !== null && days.includes(t.plannedDate) && t.plannedDate < dateKey,
  ).length;
  return doneBefore < Math.min(expectedByToday, r.count) ? [null] : [];
}

const parseTime = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** Stable id of one occurrence: the series id, the day and, for hourly series, the start time. */
export const occurrenceId = (seriesId: string, dateKey: string, startMin: number | null): string =>
  `${seriesId}@${dateKey}${startMin === null ? '' : `T${String(startMin).padStart(4, '0')}`}`;

/** Builds one occurrence of `series` for `dateKey`. `startMin` only for hourly series. */
export function makeOccurrence(series: Task, dateKey: string, startMin: number | null, now: Date): Task {
  const midnight = parseDateKey(dateKey).getTime();
  const hourly = series.repeat?.kind === 'every' && series.repeat.unit === 'hour';
  return createTask({
    ...series,
    // Same id on every device, so two devices that both create today's
    // occurrence end up with one task once they sync.
    id: occurrenceId(series.id, dateKey, startMin),
    repeat: null,
    seriesId: series.id,
    plannedDate: dateKey,
    status: 'todo',
    createdAt: now.toISOString(),
    completedAt: null,
    startedAt: null,
    notBefore: hourly && startMin !== null ? new Date(midnight + startMin * 60000).toISOString() : null,
    // Hourly occurrences float after their time; others keep the series' pin, if any.
    fixedStart: hourly ? null : series.fixedStart,
    flexible: hourly ? true : series.flexible,
    postponeCount: 0,
    pausedAt: null,
    pausedMin: 0,
    extendedMin: 0,
    // GUESS: a deadline on the series doesn't carry to each occurrence.
    deadline: null,
    cascadeFromId: null,
    checklist: series.checklist.map((c) => ({ ...c, id: newId(), done: false })),
    subtasks: series.subtasks.map((s) => ({ ...s, id: newId(), done: false })),
    coResponsibles: series.coResponsibles.map((p) => ({ ...p, done: false })),
  });
}

/** Fields of a series that are copied onto its not-yet-started occurrences when the series is edited. */
export function syncFromSeries(series: Task, occ: Task): Task {
  const hourly = series.repeat?.kind === 'every' && series.repeat.unit === 'hour';
  return {
    ...occ,
    headline: series.headline,
    description: series.description,
    category: series.category,
    project: series.project,
    tags: [...series.tags],
    importance: series.importance,
    durationMin: series.durationMin,
    location: series.location,
    reminder: series.reminder,
    flexible: hourly ? true : series.flexible,
    fixedStart: hourly ? occ.fixedStart : series.fixedStart,
  };
}

/** "3 times a week · Mon, Wed, Fri", "Every 2 days", "Every 3 hours". */
export function describeRepeat(r: Repeat): string {
  const days =
    r.availableDays.length && r.availableDays.length < 7
      ? ` · ${[...r.availableDays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAY_SHORT[d]).join(', ')}`
      : '';
  if (r.kind === 'times_per') return `${r.count} ${r.count === 1 ? 'time' : 'times'} a ${r.per}${days}`;
  const unit = r.unit === 'day' ? 'day' : 'hour';
  return `${r.interval === 1 ? `Every ${unit}` : `Every ${r.interval} ${unit}s`}${days}`;
}
