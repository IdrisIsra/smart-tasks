import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { Button, Card, Chip, ChipRow, Input, Screen, SectionTitle, Stepper, T, ToggleRow } from '../../components/ui';
import { getPermission, requestPermission, type PermissionState } from '../../notify/notifier';
import { formatMin } from '../../schedule/time';
import { fromBackup, toBackup } from '../../store/backup';
import { useSettings } from '../../store/SettingsStore';
import { useTasks } from '../../store/TaskStore';
import { useAuth } from '../../sync/AuthProvider';
import { syncLine } from '../../sync/SyncStatusCard';
import { useSync } from '../../sync/SyncProvider';
import { ThemePreference, useAppTheme } from '../../theme/ThemeProvider';

const OPTIONS: { id: ThemePreference; label: string; icon: 'phone-portrait-outline' | 'sunny-outline' | 'moon-outline' }[] = [
  { id: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { id: 'light', label: 'Light', icon: 'sunny-outline' },
  { id: 'dark', label: 'Dark', icon: 'moon-outline' },
];
const HEADS_UP = [0, 5, 10, 15, 30];

export default function SettingsScreen() {
  const { preference, setPreference, scheme } = useAppTheme();
  const { resetSample, tasks, replaceAll } = useTasks();
  const { settings, update } = useSettings();
  const [perm, setPerm] = useState<PermissionState | null>(null);
  const [importText, setImportText] = useState('');
  const [importState, setImportState] = useState<{ tone: 'ok' | 'error' | 'confirm'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const { colors } = useAppTheme();
  const { user } = useAuth();
  const sync = useSync();

  useEffect(() => {
    getPermission().then(setPerm);
  }, []);

  const exportData = async () => {
    const text = toBackup(tasks);
    if (Platform.OS === 'web') {
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `focusday-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else {
      await Share.share({ message: text, title: 'Focusday backup' });
    }
  };

  const importData = () => {
    try {
      const list = fromBackup(importText);
      if (importState?.tone !== 'confirm') {
        setImportState({ tone: 'confirm', text: `Found ${list.length} tasks. This replaces the ${tasks.length} on this device${user ? " and in your account" : ""}. Tap Import again to go ahead.` });
        return;
      }
      replaceAll(list);
      setImportText('');
      setImportState({ tone: 'ok', text: `Imported ${list.length} tasks.` });
    } catch (e) {
      setImportState({ tone: 'error', text: e instanceof Error ? e.message : String(e) });
    }
  };

  const permText: Record<PermissionState, string> = {
    granted: 'Notifications are allowed.',
    denied: 'Notifications are blocked. Turn them on for Focusday in your device or browser settings.',
    undetermined: 'Notifications are not allowed yet.',
    unsupported: 'This device or browser can’t show notifications.',
  };

  return (
    <Screen>
      <SectionTitle>Account</SectionTitle>
      <Card>
        {user ? (
          <>
            <T weight="600">{user.email}</T>
            <T muted size={13} style={{ marginTop: 4, marginBottom: 10, color: sync.choice ? colors.warning : undefined }}>
              {sync.choice ? 'Your account already has tasks. Open Account to choose what to keep.' : syncLine(sync.status, sync.lastSyncedAt, sync.pending)}
            </T>
            <Button label="Account and sync" variant="ghost" icon="person-circle-outline" onPress={() => router.push('/account')} />
          </>
        ) : (
          <>
            <T muted size={13} style={{ marginBottom: 10 }}>
              Sign in to sync your tasks between your phone and the web, and to keep them safe if you lose a device.
            </T>
            <Button label="Sign in or create account" icon="log-in-outline" onPress={() => router.push('/account')} />
          </>
        )}
      </Card>

      <SectionTitle>Appearance</SectionTitle>
      <Card>
        <T style={{ marginBottom: 10 }}>Theme</T>
        <ChipRow>
          {OPTIONS.map((o) => (
            <Chip key={o.id} label={o.label} icon={o.icon} selected={preference === o.id} onPress={() => setPreference(o.id)} />
          ))}
        </ChipRow>
        <T muted size={12} style={{ marginTop: 10 }}>
          Showing {scheme} mode{preference === 'system' ? ', following your device' : ''}.
        </T>
      </Card>

      <SectionTitle>Your day</SectionTitle>
      <Card>
        <TimeRow label="Day starts" value={settings.dayStart} onChange={(v) => update({ dayStart: v })} />
        <TimeRow label="Day ends" value={settings.dayEnd} onChange={(v) => update({ dayEnd: v })} />
        <TimeRow label="Work starts" value={settings.workStart} onChange={(v) => update({ workStart: v })} />
        <TimeRow label="Work ends" value={settings.workEnd} onChange={(v) => update({ workEnd: v })} />
        <T muted size={12} style={{ marginTop: 6 }}>
          Nothing is planned outside your day. Work tasks are only planned in work hours. Meetings and fixed tasks keep
          their times.
        </T>
      </Card>

      <SectionTitle>Notifications</SectionTitle>
      <Card>
        <ToggleRow
          label="When a task starts"
          hint="Shows the task and asks if you’re ready."
          value={settings.notifyAtStart}
          onChange={(v) => update({ notifyAtStart: v })}
        />
        <T style={{ marginTop: 6, marginBottom: 8 }}>Heads-up before each task</T>
        <ChipRow>
          {HEADS_UP.map((m) => (
            <Chip key={m} label={m ? `${m} min` : 'Off'} selected={settings.headsUpMin === m} onPress={() => update({ headsUpMin: m })} />
          ))}
        </ChipRow>
        <T muted size={12} style={{ marginTop: 10 }}>
          {perm ? permText[perm] : 'Checking…'}
          {Platform.OS === 'web' && perm === 'granted' ? ' On the web they only arrive while this page is open.' : ''}
        </T>
        {perm === 'undetermined' ? (
          <View style={{ marginTop: 10 }}>
            <Button label="Allow notifications" icon="notifications-outline" onPress={() => requestPermission().then(setPerm)} />
          </View>
        ) : null}
      </Card>

      <SectionTitle>Backup</SectionTitle>
      <Card>
        <T muted size={13} style={{ marginBottom: 10 }}>
          {tasks.length} tasks on this device.{' '}
          {user ? 'They sync to your account; a backup file is an extra copy.' : 'Sign in to sync them, or export a backup to keep a copy.'}
        </T>
        <Button label="Export backup" variant="ghost" icon="download-outline" onPress={exportData} />
        <View style={{ height: 12 }} />
        <Input
          label="Import: paste a backup here"
          placeholder='{"app":"focusday", …}'
          value={importText}
          onChangeText={(v) => {
            setImportText(v);
            setImportState(null);
          }}
          multiline
        />
        {importState ? (
          <T size={13} style={{ marginBottom: 8, color: importState.tone === 'error' ? colors.danger : importState.tone === 'ok' ? colors.success : colors.text }}>
            {importState.text}
          </T>
        ) : null}
        <Button label="Import" variant="ghost" icon="cloud-upload-outline" onPress={importData} />
      </Card>

      <SectionTitle>Coming later</SectionTitle>
      <Card>
        <T muted>
          Google Calendar, Trello, Asana and Apple Reminders, sign in with Apple and Google, and your subscription will
          live here.
        </T>
      </Card>

      <SectionTitle>Reset</SectionTitle>
      <Card>
        <Button
          label={confirmReset ? 'Tap again to replace all tasks' : 'Reset to sample day'}
          variant="danger"
          icon="refresh"
          onPress={() => {
            if (!confirmReset) return setConfirmReset(true);
            resetSample();
            setConfirmReset(false);
          }}
        />
      </Card>

      <T muted size={12} style={{ textAlign: 'center', marginTop: 16 }}>
        Focusday · {Platform.OS}
      </T>
    </Screen>
  );
}

function TimeRow({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
      <T>{label}</T>
      <Stepper value={value} step={30} min={0} max={24 * 60} format={(v) => (v >= 24 * 60 ? '24:00' : formatMin(v))} onChange={onChange} />
    </View>
  );
}
