import { describe, expect, it } from 'vitest';
import { fromBackup, toBackup } from '../src/store/backup';
import { createTask } from '../src/model/task';

describe('backup', () => {
  it('round-trips tasks', () => {
    const tasks = [createTask({ headline: 'A' }), createTask({ headline: 'B', repeat: { kind: 'every', interval: 1, unit: 'day', availableDays: [] } })];
    expect(fromBackup(toBackup(tasks))).toEqual(tasks);
  });
  it('fills in missing fields', () => {
    const [t] = fromBackup(JSON.stringify([{ id: 'x', headline: 'Old' }]));
    expect(t.durationMin).toBe(15);
    expect(t.id).toBe('x');
  });
  it('explains bad input', () => {
    expect(() => fromBackup('nope')).toThrow(/valid backup/);
    expect(() => fromBackup('{"tasks":[{"headline":1}]}')).toThrow(/Task 1/);
  });
});
