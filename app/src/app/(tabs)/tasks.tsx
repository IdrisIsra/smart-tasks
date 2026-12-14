import React, { useMemo, useState } from 'react';
import { TaskCard } from '../../components/TaskCard';
import { Chip, ChipRow, Input, Screen, SectionTitle, T } from '../../components/ui';
import { CATEGORIES, CategoryId, Task } from '../../model/task';
import { useTasks } from '../../store/TaskStore';

type Filter = 'open' | 'done' | 'all';

export default function TasksScreen() {
  const { tasks } = useTasks();
  const [category, setCategory] = useState<CategoryId | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks
      .filter((t) => (category ? t.category === category : true))
      .filter((t) => (filter === 'all' ? true : filter === 'done' ? t.status === 'done' : t.status !== 'done'))
      .filter((t) => !q || `${t.headline} ${t.description} ${t.project}`.toLowerCase().includes(q))
      .sort((a, b) => b.importance - a.importance);
  }, [tasks, category, filter, query]);

  const byProject = useMemo(() => {
    const groups = new Map<string, Task[]>();
    visible.forEach((t) => {
      const key = t.project || 'No project';
      groups.set(key, [...(groups.get(key) ?? []), t]);
    });
    return [...groups.entries()];
  }, [visible]);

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
      {byProject.length === 0 ? (
        <T muted style={{ marginTop: 24 }}>
          No tasks match.
        </T>
      ) : null}
      {byProject.map(([project, list]) => (
        <React.Fragment key={project}>
          <SectionTitle>{project}</SectionTitle>
          {list.map((t) => (
            <TaskCard key={t.id} task={t} time={t.fixedStart ?? undefined} />
          ))}
        </React.Fragment>
      ))}
    </Screen>
  );
}
