import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { categoryInfo, IMPORTANCE_LABELS, Task } from '../model/task';
import { tagLabel } from '../model/tagDefaults';
import { useTasks } from '../store/TaskStore';
import { useAppTheme } from '../theme/ThemeProvider';
import { T } from './ui';

export function TaskCard({ task, time, active = true }: { task: Task; time?: string; active?: boolean }) {
  const { colors } = useAppTheme();
  const { setStatus } = useTasks();
  const cat = categoryInfo(task.category);
  const done = task.status === 'done';

  return (
    <Pressable
      onPress={() => router.push(`/task/${task.id}`)}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface,
          borderColor: colors.border,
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
        disabled={!active}
        onPress={() => setStatus(task.id, done ? 'todo' : 'done')}
        style={styles.check}
      >
        <Ionicons
          name={done ? 'checkmark-circle' : 'ellipse-outline'}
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
          {task.repeat ? <Ionicons name="repeat" size={13} color={colors.textMuted} /> : null}
          {task.cascadeFromId ? <Ionicons name="git-branch-outline" size={13} color={colors.textMuted} /> : null}
          {task.importance >= 3 ? (
            <T size={12} weight="600" style={{ color: colors.warning }}>
              {IMPORTANCE_LABELS[task.importance]}
            </T>
          ) : null}
        </View>
        <T size={16} weight="600" style={done ? { textDecorationLine: 'line-through', opacity: 0.6 } : undefined}>
          {task.headline || 'Untitled task'}
        </T>
        <T muted size={12}>
          {[cat.label, task.project, ...task.tags.map(tagLabel)].filter(Boolean).join(' · ')}
          {!active ? ' · waits for previous task' : ''}
        </T>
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
});
