import React, { useMemo, useState } from 'react';
import { TaskCard } from '../../components/TaskCard';
import { Chip, ChipRow, Input, Screen, SectionTitle, T } from '../../components/ui';
import { useDateKey } from '../../hooks/useDateKey';
import { addDays, describeRepeat, parseDateKey } from '../../model/recurrence';
import { CATEGORIES, CategoryId, isSeries, Task } from '../../model/task';
import { useTasks } from '../../store/TaskStore';

type Filter = 'open' | 'done' | 'all';
const OPEN: Task['status'][] = ['todo', 'in_progress', 'postponed'];

export default function TasksScreen() {
  const { tasks } = useTasks();
  const today = useDateKey();
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');

  const { repeating, groups } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matches = (t: Task) =>
      (!category || t.category === category) && (!q || `${t.headline} ${t.description} ${t.project}`.toLowerCase().includes(q));
    const repeating = filter === 'done' ? [] : tasks.filter((t) => isSeries(t) && matches(t));
    const visible = tasks
      .filter((t) => !isSeries(t) && matches(t))
      // One day's copy of a repeating task only shows here once it is done, or while it is today's.
      .filter((t) => !t.seriesId || t.status === 'done' || (t.plannedDate === today && OPEN.includes(t.status)))
      .filter((t) => (filter === 'all' ? true : filter === 'done' ? t.status === 'done' : OPEN.includes(t.status)));

    const groupOf = (t: Task): string => {
      if (filter === 'done') return t.completedAt ? dayLabel(t.completedAt.slice(0, 10), today) : 'Done';
      if (!t.plannedDate) return 'Backlog';
      if (t.plannedDate < today) return 'Earlier';
      return dayLabel(t.plannedDate, today);
    };
    const order = (t: Task) => (filter === 'done' ? -(new Date(t.completedAt ?? 0).getTime()) : t.plannedDate ? Number(t.plannedDate.replace(/-/g, '')) : 9e8);
    const sorted = [...visible].sort((a, b) => order(a) - order(b) || b.importance - a.importance);
    const groups = new Map<string, Task[]>();
    sorted.forEach((t) => groups.set(groupOf(t), [...(groups.get(groupOf(t)) ?? []), t]));
    return { repeating, groups: [...groups.entries()] };
  }, [tasks, category, filter, query, today]);

  return (
    <Screen>
      <Input placeholder="Search tasks" value={query} onChangeText={setQuery} />
      <ChipRow>
        {(['open', 'done', 'all'] as Filter[]).map((f) => (
          <Chip key={f} label={f[0].toUpperCase() + f.slice(1)} selected={filter === f} onPress={() => setFilter(f)} />
        ))}
      </ChipRow>
      <SectionTitle>Category</SectionTitle>
      <ChipRow>
        <Chip label="All" selected={!category} onPress={() => setCategory(null)} />
        {CATEGORIES.map((c) => (
          <Chip
            key={c.id}
            label={c.label}
            icon={c.icon as never}
            color={c.color}
            selected={category === c.id}
            onPress={() => setCategory(category === c.id ? null : c.id)}
          />
        ))}
      </ChipRow>
      {groups.length === 0 && repeating.length === 0 ? (
        <T muted style={{ marginTop: 24 }}>
          No tasks match.
        </T>
      ) : null}
      {repeating.length ? (
        <>
          <SectionTitle>Repeating</SectionTitle>
          {repeating.map((t) => (
            <TaskCard key={t.id} task={t} note={describeRepeat(t.repeat!)} time={t.fixedStart ?? undefined} />
          ))}
        </>
      ) : null}
      {groups.map(([label, list]) => (
        <React.Fragment key={label}>
          <SectionTitle>{label}</SectionTitle>
          {list.map((t) => (
            <TaskCard key={t.id} task={t} time={t.fixedStart ?? undefined} />
          ))}
        </React.Fragment>
      ))}
    </Screen>
  );
}

function dayLabel(key: string, today: string): string {
  if (key === today) return 'Today';
  if (key === addDays(today, 1)) return 'Tomorrow';
  if (key === addDays(today, -1)) return 'Yesterday';
  return parseDateKey(key).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}
