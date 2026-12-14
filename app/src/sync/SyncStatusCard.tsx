import React, { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, T } from '../components/ui';
import { useAppTheme } from '../theme/ThemeProvider';
import { useAuth } from './AuthProvider';
import { useSync, type SyncStatus } from './SyncProvider';

const STATUS_TEXT: Record<SyncStatus, string> = {
  signed_out: 'Not signed in.',
  linking: 'Connecting this device to your account…',
  choose: 'Choose what to keep below.',
  syncing: 'Syncing…',
  synced: 'Up to date.',
  offline: 'Offline. Changes are kept on this device and sync when you’re back online.',
  error: 'Sync hit a problem.',
};

export function syncLine(status: SyncStatus, lastSyncedAt: Date | null, pending: number): string {
  if (status === 'synced' && lastSyncedAt)
    return `Up to date · synced ${lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  if (status === 'offline' && pending) return `Offline · ${pending} ${pending === 1 ? 'change' : 'changes'} waiting to sync`;
  return STATUS_TEXT[status];
}

/** Account status, the first-sync choice, and Sync now / Sign out. */
export function SyncStatusCard() {
  const { user } = useAuth();
  const { status, lastSyncedAt, error, pending, choice, resolveChoice, syncNow, signOut } = useSync();
  const { colors } = useAppTheme();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  return (
    <>
      <Card>
        <T weight="600">{user.email}</T>
        <T muted size={13} style={{ marginTop: 4 }}>
          {syncLine(status, lastSyncedAt, pending)}
        </T>
        {error ? (
          <T size={13} style={{ marginTop: 6, color: colors.danger }}>
            {error}
          </T>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
          <Button label="Sync now" variant="ghost" icon="sync-outline" onPress={syncNow} disabled={status === 'choose'} />
          <Button
            label={confirmSignOut ? (pending ? `Sign out, losing ${pending} unsynced` : 'Tap again to sign out') : 'Sign out'}
            variant="danger"
            icon="log-out-outline"
            disabled={busy}
            onPress={async () => {
              if (!confirmSignOut) return setConfirmSignOut(true);
              setBusy(true);
              try {
                await signOut();
              } finally {
                setBusy(false);
                setConfirmSignOut(false);
              }
            }}
          />
        </View>
        {confirmSignOut ? (
          <T muted size={12} style={{ marginTop: 8 }}>
            Signing out removes your tasks from this device. They stay in your account.
          </T>
        ) : null}
      </Card>

      {choice ? (
        <Card style={{ borderColor: colors.primary }}>
          <T weight="600">Your account already has tasks</T>
          <T muted size={13} style={{ marginTop: 6, marginBottom: 12 }}>
            This device has {choice.deviceTasks} {choice.deviceTasks === 1 ? 'task' : 'tasks'} and your account has{' '}
            {choice.accountTasks}. If you haven’t used the app on this device yet, the ones here are the sample day.
          </T>
          <Button label="Use my account’s tasks" icon="cloud-download-outline" onPress={() => resolveChoice('account')} />
          <View style={{ height: 10 }} />
          <Button
            label={`Add this device’s ${choice.deviceTasks} to my account`}
            variant="ghost"
            icon="git-merge-outline"
            onPress={() => resolveChoice('merge')}
          />
        </Card>
      ) : null}
    </>
  );
}
