import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button, Card, Screen, SectionTitle, T } from '../../components/ui';
import { useSecondTicker } from '../../hooks/useSecondTicker';
import { categoryInfo, IMPORTANCE_LABELS, Task } from '../../model/task';
import { tagLabel } from '../../model/tagDefaults';
import { useDayPlan } from '../../schedule/DayPlanProvider';
import { formatClock, formatMin } from '../../schedule/time';
import { useTasks } from '../../store/TaskStore';
import { useAppTheme } from '../../theme/ThemeProvider';

/**
 * Focus flow from the brief: when a task's time comes, show its overview and ask
 * if the person is ready. Yes starts a timer equal to the task's duration. Not
 * now postpones it. Running long pushes the rest of the day, finishing early
 * pulls it in (the engine handles both).
 */
export default function FocusScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useTasks();
  const plan = useDayPlan();
  const { colors } = useAppTheme();
  const task = id ? store.get(id) : undefined;
  const item = id ? plan.item(id) : undefined;
  const running = task?.status === 'in_progress' && item?.state === 'running';
  const now = useSecondTicker(running);
  const [message, setMessage] = useState<string | null>(null);
  const [finished, setFinished] = useState<{ diffMin: number } | null>(null);

  const header = (
    <Stack.Screen
      options={{
        title: running ? 'Focus' : finished || task?.status === 'done' ? 'Done' : 'Ready?',
        headerRight: () =>
          task ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Edit task"
              onPress={() => router.push(`/task/${task.id}`)}
              style={{ paddingHorizontal: 12 }}
            >
              <T style={{ color: colors.primary }} weight="600">
                Edit
              </T>
            </Pressable>
          ) : null,
      }}
    />
  );

  if (!task) {
    return (
      <Screen>
        {header}
        <T muted>{store.loaded ? 'Task not found.' : 'Loading…'}</T>
      </Screen>
    );
  }

  const cat = categoryInfo(task.category);
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (finished || (task.status === 'done' && !running)) {
    const diff = finished?.diffMin ?? 0;
    return (
      <Screen>
        {header}
        <View style={styles.center}>
          <Ionicons name="checkmark-circle" size={72} color={colors.success} />
          <T size={22} weight="700" style={{ textAlign: 'center', marginTop: 8 }}>
            {task.headline} is done
          </T>
          <T muted style={{ textAlign: 'center', marginTop: 6, marginBottom: 20 }}>
            {finished
              ? diff < 0
                ? `${-diff} min earlier than planned. The rest of your day moved up.`
                : diff > 0
                  ? `${diff} min over the plan. The rest of your day already moved to make room.`
                  : 'Right on time.'
              : 'Already marked done.'}
          </T>
          <Button label="Back to today" onPress={close} />
        </View>
      </Screen>
    );
  }

  const toggleChecklist = (cid: string) =>
    store.upsert({ ...task, checklist: task.checklist.map((c) => (c.id === cid ? { ...c, done: !c.done } : c)) });
  const toggleSubtask = (sid: string) =>
    store.upsert({ ...task, subtasks: task.subtasks.map((s) => (s.id === sid ? { ...s, done: !s.done } : s)) });

  const complete = () => {
    const startedAt = task.startedAt ? new Date(task.startedAt).getTime() : Date.now();
    const tookMin = Math.round((Date.now() - startedAt) / 60000);
    const r = plan.complete(task.id);
    if (!r.ok) return setMessage(r.message);
    setFinished({ diffMin: task.status === 'in_progress' ? tookMin - task.durationMin : 0 });
  };
  const postpone = () => {
    const r = plan.postpone(task.id);
    if (!r.ok) return setMessage(r.message);
    setMessage(r.message ?? 'Postponed.');
    setTimeout(close, 1200);
  };
  const start = () => {
    const r = plan.start(task.id);
    if (!r.ok) setMessage(r.message);
  };

  // Timer
  let timer: React.ReactNode = null;
  if (running) {
    const startedAt = task.startedAt ? new Date(task.startedAt).getTime() : now;
    const totalSec = task.durationMin * 60;
    const elapsed = Math.max(0, (now - startedAt) / 1000);
    const left = totalSec - elapsed;
    const over = left < 0;
    const progress = Math.min(1, elapsed / totalSec);
    timer = (
      <Card style={{ alignItems: 'center', paddingVertical: 24 }}>
        <T muted size={13} weight="600">
          {over ? 'TIME’S UP' : 'TIME LEFT'}
        </T>
        <T size={56} weight="700" style={{ color: over ? colors.warning : colors.text, fontVariant: ['tabular-nums'] }}>
          {over ? `+${formatClock(-left)}` : formatClock(left)}
        </T>
        <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
          <View
            style={{
              width: `${progress * 100}%`,
              height: '100%',
              borderRadius: 999,
              backgroundColor: over ? colors.warning : colors.primary,
            }}
          />
        </View>
        <T muted size={13} style={{ textAlign: 'center', marginTop: 10 }}>
          {over
            ? 'Done, or keep going? Everything after this moves later while you work.'
            : `Started ${formatMin(item!.start)} · planned to end ${formatMin(item!.start + task.durationMin)}`}
        </T>
      </Card>
    );
  }

  return (
    <Screen>
      {header}
      {message ? (
        <View style={[styles.banner, { borderColor: colors.primary, backgroundColor: colors.primary + '18' }]}>
          <T size={13}>{message}</T>
        </View>
      ) : null}

      <View style={styles.row}>
        <Ionicons name={cat.icon as never} size={16} color={cat.color} />
        <T size={13} weight="600" style={{ color: cat.color }}>
          {[cat.label, task.project].filter(Boolean).join(' · ')}
        </T>
      </View>
      <T size={26} weight="700" style={{ marginTop: 4 }}>
        {task.headline || 'Untitled task'}
      </T>
      <T muted style={{ marginBottom: 12 }}>
        {item ? `${formatMin(item.start)}–${formatMin(item.end)} · ` : ''}
        {task.durationMin} min · {IMPORTANCE_LABELS[task.importance]}
        {item?.meeting ? ' · meeting, fixed time' : !task.flexible ? ' · fixed' : ''}
        {task.tags.length ? ` · ${task.tags.map(tagLabel).join(', ')}` : ''}
      </T>

      {timer}

      {!item && task.status !== 'done' ? (
        <Card>
          <T muted>This task isn’t on today’s plan{task.plannedDate ? ` (planned for ${task.plannedDate})` : ''}.</T>
        </Card>
      ) : null}

      {item?.waiting ? (
        <Card>
          <T muted>This is a follow-up. It unlocks when the task before it is done.</T>
        </Card>
      ) : null}

      <Overview task={task} onChecklist={toggleChecklist} onSubtask={toggleSubtask} />

      <View style={{ gap: 10, marginTop: 16 }}>
        {running ? (
          <>
            <Button label="Done" icon="checkmark" onPress={complete} />
            {!item?.meeting ? (
              <Button label="Stop and postpone" variant="ghost" icon="play-skip-forward-outline" onPress={postpone} />
            ) : null}
          </>
        ) : item?.state === 'missed' ? (
          <>
            <T muted size={13} style={{ textAlign: 'center' }}>
              {item.meeting ? 'This meeting’s time has passed.' : 'This task’s time has passed.'}
            </T>
            <Button label={item.meeting ? 'I attended, mark done' : 'Already done'} icon="checkmark-done-outline" onPress={complete} />
            {!item.meeting ? (
              <Button label="Find it a new slot" variant="ghost" icon="play-skip-forward-outline" onPress={postpone} />
            ) : null}
          </>
        ) : item && !item.waiting ? (
          <>
            <Button label={`I’m ready, start ${task.durationMin} min timer`} icon="play" onPress={start} />
            {!item.meeting ? (
              <Button label="Not now, postpone" variant="ghost" icon="play-skip-forward-outline" onPress={postpone} />
            ) : (
              <T muted size={12} style={{ textAlign: 'center' }}>
                Meetings can’t be postponed. Other tasks move around them.
              </T>
            )}
            <Button label="Already done" variant="ghost" icon="checkmark-done-outline" onPress={complete} />
          </>
        ) : null}
      </View>
    </Screen>
  );
}

function Overview({
  task,
  onChecklist,
  onSubtask,
}: {
  task: Task;
  onChecklist: (id: string) => void;
  onSubtask: (id: string) => void;
}) {
  const { colors } = useAppTheme();
  const check = (done: boolean) => (
    <Ionicons name={done ? 'checkbox' : 'square-outline'} size={20} color={done ? colors.success : colors.textMuted} />
  );
  return (
    <>
      {task.description ? (
        <>
          <SectionTitle>About</SectionTitle>
          <T>{task.description}</T>
        </>
      ) : null}
      {task.location || task.reminder?.note ? (
        <>
          <SectionTitle>Details</SectionTitle>
          {task.location ? <T>📍 {task.location}</T> : null}
          {task.reminder?.note ? <T muted>{task.reminder.note}</T> : null}
        </>
      ) : null}
      {task.checklist.length ? (
        <>
          <SectionTitle>Checklist</SectionTitle>
          {task.checklist.map((c) => (
            <Pressable key={c.id} onPress={() => onChecklist(c.id)} style={styles.checkRow} accessibilityRole="checkbox" accessibilityState={{ checked: c.done }}>
              {check(c.done)}
              <T style={c.done ? { textDecorationLine: 'line-through', opacity: 0.6 } : undefined}>{c.text}</T>
            </Pressable>
          ))}
        </>
      ) : null}
      {task.subtasks.length ? (
        <>
          <SectionTitle>Subtasks</SectionTitle>
          {task.subtasks.map((s) => (
            <Pressable key={s.id} onPress={() => onSubtask(s.id)} style={styles.checkRow} accessibilityRole="checkbox" accessibilityState={{ checked: s.done }}>
              {check(s.done)}
              <T style={s.done ? { textDecorationLine: 'line-through', opacity: 0.6 } : undefined}>
                {s.title} · {s.durationMin} min
              </T>
            </Pressable>
          ))}
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  center: { alignItems: 'center', paddingTop: 40 },
  track: { width: '100%', height: 8, borderRadius: 999, marginTop: 12, overflow: 'hidden' },
  banner: { borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 12 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
});
