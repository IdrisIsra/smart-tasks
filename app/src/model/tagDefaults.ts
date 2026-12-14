import { CategoryId, Importance, Task } from './task';

/**
 * Tags set default features of a task (brief: "The tags determine the default
 * features of the Task"). Picking a tag fills these fields if the user has not
 * changed them yet.
 *
 * GUESS: the tag list and every default below are first guesses.
 */
export interface TagDefaults {
  label: string;
  category?: CategoryId;
  flexible?: boolean;
  durationMin?: number;
  importance?: Importance;
}

export const TAG_DEFAULTS: Record<string, TagDefaults> = {
  meeting: { label: 'Meeting', category: 'work', flexible: false, durationMin: 30, importance: 3 },
  workout: { label: 'Work out', category: 'physical_health', durationMin: 60 },
  yoga: { label: 'Yoga', category: 'physical_health', durationMin: 60 },
  meditation: { label: 'Meditation', category: 'mental_health', durationMin: 15 },
  reading: { label: 'Reading', category: 'personal_development', durationMin: 30 },
  chores: { label: 'Chores', category: 'home', durationMin: 15 },
  call: { label: 'Call', category: 'social', durationMin: 15 },
  deep_work: { label: 'Deep work', category: 'work', durationMin: 60, importance: 3 },
};

export const TAG_IDS = Object.keys(TAG_DEFAULTS);

export const tagLabel = (id: string) => TAG_DEFAULTS[id]?.label ?? id;

/** Apply a newly added tag's defaults onto a task draft. */
export function applyTagDefaults(task: Task, tagId: string): Task {
  const d = TAG_DEFAULTS[tagId];
  if (!d) return task;
  return {
    ...task,
    category: d.category ?? task.category,
    flexible: d.flexible ?? task.flexible,
    durationMin: d.durationMin ?? task.durationMin,
    importance: d.importance ?? task.importance,
  };
}
