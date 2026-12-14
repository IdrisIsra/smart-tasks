/** Time helpers shared by the editor and the day planner. */

export const parseHHmm = (s: string): number => {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
};

/** 570 -> "09:30". */
export const formatMin = (min: number): string => {
  const total = Math.max(0, Math.floor(min));
  const h = Math.floor(total / 60) % 24;
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

/** Seconds -> "12:05" or "1:02:05". */
export const formatClock = (sec: number): string => {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(r).padStart(2, '0')}`;
};

/** 95 -> "1 h 35 min". */
export const formatDuration = (min: number): string => {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
};

/** Local midnight of the given moment, in ms. */
export const midnightOf = (d: Date): number => {
  const m = new Date(d);
  m.setHours(0, 0, 0, 0);
  return m.getTime();
};
