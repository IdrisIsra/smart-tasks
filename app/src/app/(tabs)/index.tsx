import { router, useIsFocused } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CardBadge, TaskCard } from '../../components/TaskCard';
import { Button, Card, Screen, SectionTitle, T } from '../../components/ui';
import type { Warning } from '../../engine';
import { DayItem, promptKey, useDayPlan } from '../../schedule/DayPlanProvider';
import { formatClock, formatDuration, formatMin } from '../../schedule/time';
import { timerLeftSec } from '../../schedule/timer';
import { useTasks } from '../../store/TaskStore';
import { useSecondTicker } from '../../hooks/useSecondTicker';
import { useAppTheme } from '../../theme/ThemeProvider';

export default function TodayScreen() {
  const plan = useDayPlan();
  const store = useTasks();
  const { colors } = useAppTheme();
  const focused = useIsFocused();
  const [flash, setFlash] = useState<string | null>(null);

  // Focus flow: when a task's time comes, open its overview once and ask if the person is ready.
  useEffect(() => {
    if (!focused || !plan.ready || plan.running || !plan.due) return;
    const key = promptKey(plan.due);
    if (plan.prompted.current.has(key)) return;
    plan.prompted.current.add(key);
    router.push(`/focus/${plan.due.taskId}`);
  }, [focused, plan.ready, plan.running, plan.due, plan.prompted]);

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(id);
  }, [flash]);

  const open = (id: string) => router.push(`/focus/${id}`);
  const doneCount = plan.items.filter((i) => i.state === 'done').length;
  const total = plan.items.length + plan.overflow.length + plan.blocked.length;
  const leftMin = plan.items
    .filter((i) => i.state !== 'done' && i.state !== 'missed')
    .reduce((n, i) => n + Math.max(0, i.end - Math.max(i.start, plan.nowMin)), 0);
  const dayEnd = plan.items.filter((i) => i.state !== 'done').slice(-1)[0]?.end;
  const dateLabel = new Date(plan.day.midnight).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  });

  const toggle = (item: DayItem) => {
    if (item.state === 'done') return plan.reopen(item.taskId);
    const r = plan.complete(item.taskId);
    if (!r.ok) setFlash(r.message);
  };

  // Where the "now" line goes: before the first item that has not ended yet.
  const nowIndex = plan.items.findIndex((i) => i.state !== 'done' && i.state !== 'missed' && i.end > plan.nowMin);

  return (
    <Screen>
      <T muted size={13}>
        {dateLabel}
      </T>
      <T size={26} weight="700">
        {doneCount}/{total} done · {formatDuration(leftMin)} left
      </T>
      <T muted size={13} style={{ marginBottom: 12 }}>
        {dayEnd !== undefined ? `Planned until ${formatMin(dayEnd)}` : 'Nothing left on the plan'}
      </T>

      {plan.error ? (
        <Banner tone="danger" text={`The planner hit a problem: ${plan.error}`} />
      ) : null}
      {flash ? <Banner tone="primary" text={flash} /> : null}
      {store.lastRollover && store.lastRollover.carried + store.lastRollover.skipped > 0 ? (
        <Banner
          tone="primary"
          text={rolloverText(store.lastRollover)}
          action={{ label: 'OK', onPress: store.dismissRollover }}
        />
      ) : null}
      {plan.warnings.map((w, i) => (
        <Banner
          key={i}
          tone="warning"
          text={warningText(w, plan.item)}
          action={
            w.type === 'deadline_at_risk'
              ? {
                  label: 'Make room',
                  onPress: () => {
                    const moved = plan.bumpForDeadline(w.taskId);
                    setFlash(
                      moved
                        ? `Moved “${moved}” to tomorrow to make room.`
                        : 'Nothing less important comes before it. Try moving something yourself.',
                    );
                  },
                }
              : undefined
          }
        />
      ))}

      <FocusCard onOpen={open} onMessage={setFlash} />

      <View style={{ marginTop: 4 }}>
        {!plan.ready ? <T muted>Loading…</T> : null}
        {plan.ready && total === 0 ? <T muted>Nothing planned today. Tap + to add a task.</T> : null}
        {plan.items.map((item, idx) => (
          <React.Fragment key={item.taskId}>
            {idx === nowIndex ? <NowLine nowMin={plan.nowMin} /> : null}
            <TaskCard
              task={item.task}
              time={`${formatMin(item.start)}–${formatMin(item.end)}`}
              active={!item.waiting}
              badges={badgesFor(item)}
              note={item.waiting ? waitingNote(item, plan.item) : undefined}
              highlight={item.state === 'running' || item.state === 'due'}
              onPress={() => open(item.taskId)}
              onToggleDone={() => toggle(item)}
            />
          </React.Fragment>
        ))}
        {plan.ready && nowIndex === -1 && plan.items.length ? <NowLine nowMin={plan.nowMin} /> : null}
      </View>

      {plan.overflow.length ? (
        <>
          <SectionTitle>Doesn’t fit today</SectionTitle>
          <T muted size={12} style={{ marginBottom: 8 }}>
            No room left in today’s plan (or outside this category’s hours). Move them to tomorrow, or finish
            something early to make room.
          </T>
          {plan.overflow.map((o) => (
            <TaskCard
              key={o.task.id}
              task={o.task}
              badges={[{ label: overflowLabel(o.reason), tone: 'muted' }]}
              onPress={() => router.push(`/task/${o.task.id}`)}
            />
          ))}
          <Button
            label={`Move ${plan.overflow.length === 1 ? 'it' : `all ${plan.overflow.length}`} to tomorrow`}
            variant="ghost"
            icon="arrow-forward-circle-outline"
            onPress={() => plan.moveToTomorrow(plan.overflow.map((o) => o.task.id))}
          />
        </>
      ) : null}

      {plan.blocked.length ? (
        <>
          <SectionTitle>Waiting on another day</SectionTitle>
          {plan.blocked.map((b) => (
            <TaskCard
              key={b.task.id}
              task={b.task}
              active={false}
              note={`Unlocks when “${b.parent.headline}” is done`}
            />
          ))}
        </>
      ) : null}

      {plan.items.length ? (
        <View style={{ marginTop: 16 }}>
          <Button label="Re-plan the rest of today by priority" variant="ghost" icon="shuffle" onPress={plan.replan} />
        </View>
      ) : null}
    </Screen>
  );
}

/** The card at the top: what is running, what is due, or what is next. */
function FocusCard({ onOpen, onMessage }: { onOpen: (id: string) => void; onMessage: (m: string) => void }) {
  const plan = useDayPlan();
  const { colors } = useAppTheme();
  const now = useSecondTicker(!!plan.running);

  if (plan.running) {
    const item = plan.running;
    const leftSec = timerLeftSec(item.task, now);
    const over = leftSec < 0;
    const paused = !!item.task.pausedAt;
    return (
      <Card style={{ borderColor: over ? colors.warning : colors.primary, borderWidth: 1 }}>
        <T muted size={12} weight="600">
          {paused ? 'PAUSED' : 'IN PROGRESS'}
        </T>
        <T size={18} weight="700">
          {item.task.headline}
        </T>
        <T size={32} weight="700" style={{ color: over ? colors.warning : colors.primary, marginVertical: 4 }}>
          {over ? `+${formatClock(-leftSec)}` : formatClock(leftSec)}
        </T>
        <T muted size={13} style={{ marginBottom: 10 }}>
          {paused
            ? 'Paused. Everything after it moves later until you resume.'
            : over
              ? 'Over the planned time. Everything after it moves later as you go.'
              : 'left on the timer'}
        </T>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Button label="Open timer" variant="ghost" icon="timer-outline" onPress={() => onOpen(item.taskId)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="Done"
              icon="checkmark"
              onPress={() => {
                const r = plan.complete(item.taskId);
                if (!r.ok) onMessage(r.message);
              }}
            />
          </View>
        </View>
      </Card>
    );
  }

  const item = plan.due ?? plan.next;
  if (!item) return null;
  const due = item.state === 'due';
  return (
    <Card style={{ borderColor: colors.primary, borderWidth: due ? 1 : StyleSheet.hairlineWidth }}>
      <T muted size={12} weight="600">
        {due ? 'IT’S TIME' : `UP NEXT · ${formatMin(item.start)}`}
      </T>
      <T size={18} weight="700">
        {item.task.headline}
      </T>
      <T muted size={13} style={{ marginBottom: 10 }}>
        {item.task.durationMin} min{item.meeting ? ' · meeting' : ''}
        {item.waiting ? ' · waits for the task before it' : ''}
      </T>
      <View style={styles.row}>
        {!item.meeting ? (
          <View style={{ flex: 1 }}>
            <Button
              label="Not now"
              variant="ghost"
              icon="play-skip-forward-outline"
              onPress={() => {
                const r = plan.postpone(item.taskId);
                if (r.message) onMessage(r.message);
              }}
            />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Button
            label={due ? 'Ready? Start' : 'Start early'}
            icon="play"
            onPress={() => onOpen(item.taskId)}
          />
        </View>
      </View>
    </Card>
  );
}

function NowLine({ nowMin }: { nowMin: number }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.row, { marginVertical: 6, alignItems: 'center' }]}>
      <T size={12} weight="700" style={{ color: colors.danger }}>
        Now {formatMin(nowMin)}
      </T>
      <View style={{ flex: 1, height: 1, backgroundColor: colors.danger }} />
    </View>
  );
}

function Banner({
  text,
  tone,
  action,
}: {
  text: string;
  tone: 'warning' | 'danger' | 'primary';
  action?: { label: string; onPress: () => void };
}) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.banner, { borderColor: colors[tone], backgroundColor: colors[tone] + '18' }]}>
      <T size={13} style={{ color: colors.text, flex: 1 }}>
        {text}
      </T>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={8} style={{ paddingHorizontal: 6 }}>
          <T size={13} weight="700" style={{ color: colors[tone] }}>
            {action.label}
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

function rolloverText(r: { carried: number; skipped: number }) {
  const parts: string[] = [];
  if (r.carried) parts.push(`${r.carried} unfinished ${r.carried === 1 ? 'task' : 'tasks'} moved over to today`);
  if (r.skipped) parts.push(`${r.skipped} missed ${r.skipped === 1 ? 'repeat or meeting was' : 'repeats or meetings were'} let go`);
  return parts.join('. ') + '.';
}

function badgesFor(item: DayItem): CardBadge[] {
  const b: CardBadge[] = [];
  if (item.state === 'running')
    b.push(item.overrun ? { label: 'Running over', tone: 'warning', icon: 'timer' } : { label: 'Running', tone: 'primary', icon: 'timer' });
  if (item.state === 'due') b.push({ label: 'Time to start', tone: 'primary', icon: 'alarm-outline' });
  if (item.state === 'missed') b.push({ label: 'Missed', tone: 'muted' });
  if (item.meeting) b.push({ label: 'Fixed', tone: 'muted', icon: 'lock-closed' });
  if (item.waiting) b.push({ label: 'Locked', tone: 'muted', icon: 'lock-closed-outline' });
  if (item.state === 'done' && item.task.startedAt) {
    const took = item.end - item.start;
    // Pauses don't count as running over.
    const diff = took - item.task.durationMin - Math.round(item.task.pausedMin ?? 0);
    if (diff <= -1) b.push({ label: `${-diff} min early`, tone: 'success' });
    if (diff >= 1) b.push({ label: `${diff} min over`, tone: 'warning' });
  }
  if ((item.task.postponeCount ?? 0) > 0 && item.state !== 'done')
    b.push({ label: `Postponed ×${item.task.postponeCount}`, tone: 'muted' });
  return b;
}

function waitingNote(item: DayItem, find: (id: string) => DayItem | undefined) {
  const parentId = item.task.cascadeFromId;
  const parent = parentId ? find(parentId) : undefined;
  return `Unlocks when “${parent?.task.headline ?? 'the previous task'}” is done`;
}

function overflowLabel(reason: string) {
  switch (reason) {
    case 'bumped_by_higher_priority':
      return 'Made room for something more important';
    case 'blocked_by_predecessor':
      return 'Previous task didn’t fit';
    case 'predecessor_cancelled':
      return 'Previous task was dropped';
    default:
      return 'No room today';
  }
}

function warningText(w: Warning, find: (id: string) => DayItem | undefined): string {
  const name = (id: string) => `“${find(id)?.task.headline ?? 'a task'}”`;
  switch (w.type) {
    case 'deadline_at_risk':
      return `${name(w.taskId)} now ends at ${formatMin(w.end)}, after its deadline (${formatMin(w.deadline)}).`;
    case 'overrun_into_fixed':
      return `${name(w.taskId)} is running into ${name(w.fixedTaskId)}.`;
    case 'fixed_conflict':
      return `${name(w.taskIds[0])} and ${name(w.taskIds[1])} overlap.`;
  }
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  banner: { borderWidth: 1, borderRadius: 10, padding: 10, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8 },
});
