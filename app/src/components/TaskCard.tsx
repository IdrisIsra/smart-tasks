import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { categoryInfo, IMPORTANCE_LABELS, isSeries, Task } from '../model/task';
import { tagLabel } from '../model/tagDefaults';
import { useTasks } from '../store/TaskStore';
import { useAppTheme } from '../theme/ThemeProvider';
import { T } from './ui';

export interface CardBadge {
  label: string;
  tone: 'primary' | 'warning' | 'danger' | 'muted' | 'success';
  icon?: keyof typeof Ionicons.glyphMap;
}

export function TaskCard({
  task,
  time,
  active = true,
  badges = [],
  note,
  onPress,
  onToggleDone,
  highlight,
}: {
  task: Task;
  time?: string;
  /** False greys the card out and disables the checkbox (e.g. a cascading task waiting for its parent). */
  active?: boolean;
  badges?: CardBadge[];
  /** Extra line under the meta line. */
  note?: string;
  onPress?: () => void;
  onToggleDone?: () => void;
  highlight?: boolean;
}) {
  const { colors } = useAppTheme();
  const { setStatus } = useTasks();
  const cat = categoryInfo(task.category);
  const done = task.status === 'done';
  const skipped = task.status === 'skipped';
  const series = isSeries(task);
  const toneColor = (tone: CardBadge['tone']) =>
    tone === 'muted' ? colors.textMuted : colors[tone];

  return (
    <Pressable
      onPress={onPress ?? (() => router.push(`/task/${task.id}`))}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: highlight ? colors.primary : colors.border,
          borderLeftColor: cat.color,
          opacity: pressed ? 0.8 : active ? 1 : 0.5,
        },
      ]}
    >
      <Pressable
        hitSlop={8}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: done, disabled: !active }}
        accessibilityLabel={`Mark ${task.headline} done`}
        disabled={!active || series || skipped}
        onPress={onToggleDone ?? (() => setStatus(task.id, done ? 'todo' : 'done'))}
        style={styles.check}
      >
        <Ionicons
          name={series ? 'repeat' : done ? 'checkmark-circle' : skipped ? 'remove-circle-outline' : 'ellipse-outline'}
          size={24}
          color={done ? colors.success : colors.textMuted}
        />
      </Pressable>
      <View style={{ flex: 1 }}>
        <View style={styles.row}>
          {time ? (
            <T size={13} weight="600" style={{ color: cat.color }}>
              {time}
            </T>
          ) : null}
          <T muted size={12}>
            {task.durationMin} min
          </T>
          {!task.flexible ? <Ionicons name="lock-closed" size={12} color={colors.textMuted} /> : null}
          {task.repeat || task.seriesId ? <Ionicons name="repeat" size={13} color={colors.textMuted} /> : null}
          {task.cascadeFromId ? <Ionicons name="git-branch-outline" size={13} color={colors.textMuted} /> : null}
          {task.importance >= 3 ? (
            <T size={12} weight="600" style={{ color: colors.warning }}>
              {IMPORTANCE_LABELS[task.importance]}
            </T>
          ) : null}
        </View>
        <T size={16} weight="600" style={done || skipped ? { textDecorationLine: 'line-through', opacity: 0.6 } : undefined}>
          {task.headline || 'Untitled task'}
        </T>
        <T muted size={12}>
          {[cat.label, task.project, ...task.tags.map(tagLabel)].filter(Boolean).join(' · ')}
        </T>
        {note ? (
          <T muted size={12} style={{ marginTop: 2 }}>
            {note}
          </T>
        ) : null}
        {badges.length ? (
          <View style={[styles.row, { marginTop: 6, flexWrap: 'wrap' }]}>
            {badges.map((b) => (
              <View key={b.label} style={[styles.badge, { borderColor: toneColor(b.tone) }]}>
                {b.icon ? <Ionicons name={b.icon} size={11} color={toneColor(b.tone)} /> : null}
                <T size={11} weight="600" style={{ color: toneColor(b.tone) }}>
                  {b.label}
                </T>
              </View>
            ))}
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: 4,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  check: { padding: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
});
