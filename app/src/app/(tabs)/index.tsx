import React, { useMemo } from 'react';
import { View } from 'react-native';
import { TaskCard } from '../../components/TaskCard';
import { Card, Screen, T } from '../../components/ui';
import { toDateKey } from '../../model/task';
import { formatMin, planDay } from '../../schedule/planDay';
import { useTasks } from '../../store/TaskStore';
import { useAppTheme } from '../../theme/ThemeProvider';

export default function TodayScreen() {
  const { tasks, loaded } = useTasks();
  const { colors } = useAppTheme();
  const today = toDateKey(new Date());
  const slots = useMemo(() => planDay(tasks, today), [tasks, today]);
  const done = slots.filter((s) => s.task.status === 'done').length;
  const focusMin = slots.filter((s) => s.task.status !== 'done').reduce((n, s) => n + s.task.durationMin, 0);
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const next = slots.find((s) => s.task.status !== 'done' && s.active && s.end > nowMin);

  const dateLabel = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <Screen>
      <T muted size={13}>
        {dateLabel}
      </T>
      <T size={26} weight="700" style={{ marginBottom: 12 }}>
        {done}/{slots.length} done · {Math.round(focusMin / 6) / 10} h left
      </T>

      {next ? (
        <Card style={{ borderColor: colors.primary }}>
          <T muted size={12} weight="600">
            UP NEXT · {formatMin(next.start)}
          </T>
          <T size={18} weight="700">
            {next.task.headline}
          </T>
          {/* Focus timer flow ("Ready to start?") comes in a later step. */}
          <T muted size={13}>
            {next.task.durationMin} min · focus timer coming soon
          </T>
        </Card>
      ) : null}

      <View style={{ marginTop: 8 }}>
        {!loaded ? <T muted>Loading…</T> : null}
        {loaded && slots.length === 0 ? <T muted>Nothing planned today. Tap + to add a task.</T> : null}
        {slots.map((s) => (
          <TaskCard key={s.task.id} task={s.task} time={formatMin(s.start)} active={s.active} />
        ))}
      </View>
    </Screen>
  );
}
