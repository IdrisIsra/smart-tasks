import React from 'react';
import { Platform } from 'react-native';
import { Button, Card, Chip, ChipRow, Screen, SectionTitle, T } from '../../components/ui';
import { useTasks } from '../../store/TaskStore';
import { ThemePreference, useAppTheme } from '../../theme/ThemeProvider';

const OPTIONS: { id: ThemePreference; label: string; icon: 'phone-portrait-outline' | 'sunny-outline' | 'moon-outline' }[] = [
  { id: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { id: 'light', label: 'Light', icon: 'sunny-outline' },
  { id: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export default function SettingsScreen() {
  const { preference, setPreference, scheme } = useAppTheme();
  const { resetSample, tasks } = useTasks();

  return (
    <Screen>
      <SectionTitle>Appearance</SectionTitle>
      <Card>
        <T style={{ marginBottom: 10 }}>Theme</T>
        <ChipRow>
          {OPTIONS.map((o) => (
            <Chip
              key={o.id}
              label={o.label}
              icon={o.icon}
              selected={preference === o.id}
              onPress={() => setPreference(o.id)}
            />
          ))}
        </ChipRow>
        <T muted size={12} style={{ marginTop: 10 }}>
          Showing {scheme} mode{preference === 'system' ? ', following your device' : ''}.
        </T>
      </Card>

      <SectionTitle>Coming later</SectionTitle>
      <Card>
        <T muted>
          Working hours, Google Calendar, Trello, Asana and Apple Reminders sync, and your subscription will live here.
        </T>
      </Card>

      <SectionTitle>Data</SectionTitle>
      <Card>
        <T muted size={13} style={{ marginBottom: 10 }}>
          {tasks.length} tasks stored on this device.
        </T>
        <Button label="Reset to sample day" variant="danger" icon="refresh" onPress={resetSample} />
      </Card>

      <T muted size={12} style={{ textAlign: 'center', marginTop: 16 }}>
        Focusday · {Platform.OS}
      </T>
    </Screen>
  );
}
