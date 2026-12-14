import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  ChipRow,
  Input,
  Screen,
  SectionTitle,
  Stepper,
  T,
  ToggleRow,
} from '../../components/ui';
import {
  CATEGORIES,
  createCascadeTask,
  createTask,
  defaultDeadline,
  DURATION_PRESETS,
  IMPORTANCE_LABELS,
  Importance,
  newId,
  Repeat,
  Task,
  toDateKey,
  Weekday,
  WEEKDAY_SHORT,
} from '../../model/task';
import { describeRepeat } from '../../model/recurrence';
import { applyTagDefaults, TAG_DEFAULTS, TAG_IDS } from '../../model/tagDefaults';
import { formatMin, parseHHmm } from '../../schedule/time';
import { useTasks } from '../../store/TaskStore';
import { useAppTheme } from '../../theme/ThemeProvider';

/** A tag that makes the task fixed (e.g. Meeting) also needs a time, or the planner can't pin it. */
const withFixedTime = (t: Task): Task => (!t.flexible && !t.fixedStart ? { ...t, fixedStart: '09:00' } : t);

const DEFAULT_REPEAT: Repeat = { kind: 'times_per', count: 3, per: 'week', availableDays: [1, 2, 3, 4, 5] };

export default function TaskEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const store = useTasks();
  const existing = id && id !== 'new' ? store.get(id) : undefined;
  const [draft, setDraft] = useState<Task>(() => existing ?? createTask());
  const [makeCascade, setMakeCascade] = useState(false);
  const followUps = store.tasks.filter((t) => t.cascadeFromId === draft.id);
  const parent = draft.cascadeFromId ? store.get(draft.cascadeFromId) : undefined;
  const series = draft.seriesId ? store.get(draft.seriesId) : undefined;

  const set = <K extends keyof Task>(key: K, value: Task[K]) => setDraft((d) => ({ ...d, [key]: value }));

  if (id && id !== 'new' && !existing && store.loaded) {
    return (
      <Screen>
        <T>Task not found.</T>
      </Screen>
    );
  }

  const save = () => {
    const task = { ...draft, headline: draft.headline.trim() || 'Untitled task' };
    store.upsert(task);
    if (makeCascade) store.upsert(createCascadeTask(task));
    router.back();
  };

  const remove = () => {
    store.remove(draft.id);
    router.back();
  };

  const toggleTag = (tag: string) =>
    setDraft((d) =>
      d.tags.includes(tag) ? { ...d, tags: d.tags.filter((t) => t !== tag) } : withFixedTime(applyTagDefaults({ ...d, tags: [...d.tags, tag] }, tag)),
    );

  const deadline = draft.deadline ? new Date(draft.deadline) : null;
  const shiftDeadline = (minutes: number) => {
    if (!deadline) return;
    set('deadline', new Date(deadline.getTime() + minutes * 60000).toISOString());
  };

  const todayKey = toDateKey(new Date());
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowKey = toDateKey(tomorrow);

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: existing ? 'Edit task' : 'New task',
          headerLeft: () => <HeaderButton label="Cancel" onPress={() => router.back()} />,
          headerRight: () => <HeaderButton label="Save" bold onPress={save} />,
        }}
      />

      {series ? (
        <Card>
          <T size={13} muted style={{ marginBottom: 8 }}>
            This is {draft.plannedDate ? `the ${draft.plannedDate}` : 'one day’s'} copy of a repeating task ({describeRepeat(series.repeat!)}). Changes
            here only affect this one.
          </T>
          <Button
            label="Edit the repeating task"
            variant="ghost"
            icon="repeat"
            onPress={() => router.replace(`/task/${series.id}`)}
          />
        </Card>
      ) : null}
      <Input placeholder="Headline" value={draft.headline} onChangeText={(v) => set('headline', v)} autoFocus={!existing} />
      <Input placeholder="Description" value={draft.description} onChangeText={(v) => set('description', v)} multiline />

      <SectionTitle>Tags</SectionTitle>
      <T muted size={12} style={{ marginBottom: 8 }}>
        Tags fill in sensible defaults, like a meeting being fixed and 30 minutes.
      </T>
      <ChipRow>
        {TAG_IDS.map((tag) => (
          <Chip key={tag} label={TAG_DEFAULTS[tag].label} selected={draft.tags.includes(tag)} onPress={() => toggleTag(tag)} />
        ))}
      </ChipRow>

      <SectionTitle>Category</SectionTitle>
      <ChipRow>
        {CATEGORIES.map((c) => (
          <Chip
            key={c.id}
            label={c.label}
            icon={c.icon as never}
            color={c.color}
            selected={draft.category === c.id}
            onPress={() => set('category', c.id)}
          />
        ))}
      </ChipRow>
      <View style={{ height: 12 }} />
      <Input label="Subcategory or project" placeholder="e.g. Q1 planning" value={draft.project} onChangeText={(v) => set('project', v)} />

      <SectionTitle>When</SectionTitle>
      <Card>
        <T style={{ marginBottom: 8 }}>{draft.repeat && !draft.seriesId ? 'Starts' : 'Day'}</T>
        <ChipRow>
          <Chip label="Today" selected={draft.plannedDate === todayKey} onPress={() => set('plannedDate', todayKey)} />
          <Chip label="Tomorrow" selected={draft.plannedDate === tomorrowKey} onPress={() => set('plannedDate', tomorrowKey)} />
          <Chip label="Backlog" selected={draft.plannedDate === null} onPress={() => set('plannedDate', null)} />
        </ChipRow>

        <ToggleRow
          label="Flexible"
          hint="Flexible tasks move around when your day changes. Meetings are fixed."
          value={draft.flexible}
          onChange={(v) => setDraft((d) => ({ ...d, flexible: v, fixedStart: v ? d.fixedStart : d.fixedStart ?? '09:00' }))}
        />
        {!draft.flexible ? (
          <Row label="Starts at">
            <Stepper
              value={parseHHmm(draft.fixedStart ?? '09:00')}
              step={15}
              min={0}
              max={24 * 60 - 15}
              format={formatMin}
              onChange={(v) => set('fixedStart', formatMin(v))}
            />
          </Row>
        ) : null}

        <T style={{ marginTop: 8, marginBottom: 8 }}>Duration</T>
        <ChipRow>
          {DURATION_PRESETS.map((p) => (
            <Chip
              key={p.id}
              label={`${p.label} · ${p.minutes}m`}
              selected={draft.durationMin === p.minutes}
              onPress={() => set('durationMin', p.minutes)}
            />
          ))}
        </ChipRow>
        <Row label="Custom">
          <Stepper value={draft.durationMin} step={5} min={5} max={600} format={(v) => `${v} min`} onChange={(v) => set('durationMin', v)} />
        </Row>
      </Card>

      <SectionTitle>Importance</SectionTitle>
      <ChipRow>
        {([1, 2, 3, 4] as Importance[]).map((i) => (
          <Chip key={i} label={IMPORTANCE_LABELS[i]} selected={draft.importance === i} onPress={() => set('importance', i)} />
        ))}
      </ChipRow>

      <SectionTitle>Deadline</SectionTitle>
      <Card>
        <ToggleRow
          label="Has a deadline"
          hint="Defaults to 17:00 on the next workday."
          value={!!deadline}
          onChange={(v) => set('deadline', v ? defaultDeadline().toISOString() : null)}
        />
        {deadline ? (
          <>
            <Row label="Day">
              <Stepper
                value={0}
                format={() => deadline.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                min={-1}
                max={1}
                onChange={(delta) => shiftDeadline(delta * 24 * 60)}
              />
            </Row>
            <Row label="Time">
              <Stepper
                value={0}
                format={() => formatMin(deadline.getHours() * 60 + deadline.getMinutes())}
                min={-1}
                max={1}
                onChange={(delta) => shiftDeadline(delta * 15)}
              />
            </Row>
          </>
        ) : null}
      </Card>

      {!series ? (
        <>
          <SectionTitle>Repeat</SectionTitle>
          <Card>
            <ToggleRow
              label="Repeats"
              hint={
                draft.repeat
                  ? 'A copy goes on your plan on each day it is due. Edits here update the copies that haven’t started.'
                  : undefined
              }
              value={!!draft.repeat}
              onChange={(v) => set('repeat', v ? DEFAULT_REPEAT : null)}
            />
            {draft.repeat ? <RepeatEditor value={draft.repeat} onChange={(r) => set('repeat', r)} /> : null}
          </Card>
        </>
      ) : null}

      <SectionTitle>Cascading</SectionTitle>
      <Card>
        {parent ? (
          <T muted size={13} style={{ marginBottom: 6 }}>
            Follows “{parent.headline}”. It becomes active once that task is done.
          </T>
        ) : null}
        {followUps.length > 0 ? (
          <T muted size={13} style={{ marginBottom: 6 }}>
            Follow-ups: {followUps.map((f) => f.headline).join(', ')}
          </T>
        ) : null}
        <ToggleRow
          label="Add a follow-up task"
          hint="Created 1 hour after this one, shown on the timeline, and activated when this one is done."
          value={makeCascade}
          onChange={setMakeCascade}
        />
      </Card>

      <SectionTitle>Location</SectionTitle>
      <Input placeholder="Where does this happen?" value={draft.location} onChangeText={(v) => set('location', v)} />

      <SectionTitle>Reminder</SectionTitle>
      <Card>
        <ToggleRow
          label="Custom reminder"
          hint="Without one, you get the heads-up set in Settings and a notification when the task starts."
          value={!!draft.reminder}
          onChange={(v) => set('reminder', v ? { minutesBefore: 10, location: null, note: '' } : null)}
        />
        {draft.reminder ? (
          <>
            <Row label="Before start">
              <Stepper
                value={draft.reminder.minutesBefore ?? 0}
                step={5}
                min={0}
                max={24 * 60}
                format={(v) => `${v} min`}
                onChange={(v) => set('reminder', { ...draft.reminder!, minutesBefore: v })}
              />
            </Row>
            <Input
              label="Or when I arrive at"
              placeholder="Place"
              value={draft.reminder.location ?? ''}
              onChangeText={(v) => set('reminder', { ...draft.reminder!, location: v || null })}
            />
            <Input
              label="Reminder note"
              value={draft.reminder.note}
              onChangeText={(v) => set('reminder', { ...draft.reminder!, note: v })}
            />
          </>
        ) : null}
      </Card>

      <SectionTitle>Checklist</SectionTitle>
      <ListEditor
        items={draft.checklist.map((c) => ({ id: c.id, text: c.text, done: c.done }))}
        placeholder="Add checklist item"
        onChange={(items) => set('checklist', items)}
      />

      <SectionTitle>Subtasks</SectionTitle>
      <ListEditor
        items={draft.subtasks.map((s) => ({ id: s.id, text: s.title, done: s.done }))}
        placeholder="Add subtask"
        onChange={(items) =>
          set(
            'subtasks',
            items.map((i) => ({
              id: i.id,
              title: i.text,
              done: i.done,
              durationMin: draft.subtasks.find((s) => s.id === i.id)?.durationMin ?? 15,
            })),
          )
        }
      />

      <SectionTitle>Co-responsible people</SectionTitle>
      <T muted size={12} style={{ marginBottom: 8 }}>
        When they mark it done, it will be done here too (needs accounts, coming later).
      </T>
      <ListEditor
        items={draft.coResponsibles.map((p) => ({ id: p.id, text: p.name, done: p.done }))}
        placeholder="Add a name"
        onChange={(items) =>
          set(
            'coResponsibles',
            items.map((i) => ({
              id: i.id,
              name: i.text,
              done: i.done,
              email: draft.coResponsibles.find((p) => p.id === i.id)?.email ?? null,
            })),
          )
        }
      />

      <View style={{ gap: 10, marginTop: 24 }}>
        <Button label="Save task" icon="checkmark" onPress={save} />
        {existing ? (
          <Button
            label={draft.seriesId ? 'Skip this one' : draft.repeat ? 'Delete repeating task' : 'Delete task'}
            variant="danger"
            icon="trash-outline"
            onPress={remove}
          />
        ) : null}
      </View>
    </Screen>
  );
}

function HeaderButton({ label, onPress, bold }: { label: string; onPress: () => void; bold?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ paddingHorizontal: 12 }}>
      <T style={{ color: colors.primary }} weight={bold ? '700' : '400'}>
        {label}
      </T>
    </Pressable>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <T>{label}</T>
      {children}
    </View>
  );
}

function RepeatEditor({ value, onChange }: { value: Repeat; onChange: (r: Repeat) => void }) {
  const toggleDay = (d: Weekday) =>
    onChange({
      ...value,
      availableDays: value.availableDays.includes(d)
        ? value.availableDays.filter((x) => x !== d)
        : [...value.availableDays, d].sort(),
    });
  return (
    <View style={{ gap: 8 }}>
      <ChipRow>
        <Chip
          label="x times per…"
          selected={value.kind === 'times_per'}
          onPress={() => onChange({ kind: 'times_per', count: 3, per: 'week', availableDays: value.availableDays })}
        />
        <Chip
          label="Every x…"
          selected={value.kind === 'every'}
          onPress={() => onChange({ kind: 'every', interval: 1, unit: 'day', availableDays: value.availableDays })}
        />
      </ChipRow>
      {value.kind === 'times_per' ? (
        <Row label="Times">
          <Stepper value={value.count} min={1} max={31} onChange={(count) => onChange({ ...value, count })} />
          <ChipRow>
            <Chip label="week" selected={value.per === 'week'} onPress={() => onChange({ ...value, per: 'week' })} />
            <Chip label="month" selected={value.per === 'month'} onPress={() => onChange({ ...value, per: 'month' })} />
          </ChipRow>
        </Row>
      ) : (
        <Row label="Every">
          <Stepper value={value.interval} min={1} max={90} onChange={(interval) => onChange({ ...value, interval })} />
          <ChipRow>
            <Chip label="day" selected={value.unit === 'day'} onPress={() => onChange({ ...value, unit: 'day' })} />
            <Chip label="hour" selected={value.unit === 'hour'} onPress={() => onChange({ ...value, unit: 'hour' })} />
          </ChipRow>
        </Row>
      )}
      <T muted size={13}>
        Available days (none picked means any day)
      </T>
      <ChipRow>
        {WEEKDAY_SHORT.map((label, i) => (
          <Chip key={label} label={label} selected={value.availableDays.includes(i as Weekday)} onPress={() => toggleDay(i as Weekday)} />
        ))}
      </ChipRow>
    </View>
  );
}

interface ListItem {
  id: string;
  text: string;
  done: boolean;
}

function ListEditor({
  items,
  placeholder,
  onChange,
}: {
  items: ListItem[];
  placeholder: string;
  onChange: (items: ListItem[]) => void;
}) {
  const { colors } = useAppTheme();
  const [text, setText] = useState('');
  const add = () => {
    const t = text.trim();
    if (!t) return;
    onChange([...items, { id: newId(), text: t, done: false }]);
    setText('');
  };
  return (
    <Card>
      {items.map((item) => (
        <View key={item.id} style={styles.listRow}>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: item.done }}
            onPress={() => onChange(items.map((i) => (i.id === item.id ? { ...i, done: !i.done } : i)))}
          >
            <Ionicons name={item.done ? 'checkbox' : 'square-outline'} size={20} color={item.done ? colors.success : colors.textMuted} />
          </Pressable>
          <T style={[{ flex: 1 }, item.done && { textDecorationLine: 'line-through', opacity: 0.6 }]}>{item.text}</T>
          <Pressable accessibilityLabel="Remove" onPress={() => onChange(items.filter((i) => i.id !== item.id))}>
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </Pressable>
        </View>
      ))}
      <View style={styles.listRow}>
        <View style={{ flex: 1 }}>
          <Input placeholder={placeholder} value={text} onChangeText={setText} onSubmitEditing={add} returnKeyType="done" style={{ marginBottom: 0 }} />
        </View>
        <Pressable accessibilityLabel="Add" onPress={add} style={{ marginBottom: 12 }}>
          <Ionicons name="add-circle-outline" size={26} color={colors.primary} />
        </Pressable>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingVertical: 6 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
});
