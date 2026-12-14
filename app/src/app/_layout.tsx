import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';
import { NotificationBridge } from '../notify/NotificationBridge';
import { DayPlanProvider } from '../schedule/DayPlanProvider';
import { SettingsProvider } from '../store/SettingsStore';
import { TaskStoreProvider } from '../store/TaskStore';
import { AuthProvider } from '../sync/AuthProvider';
import { SyncProvider } from '../sync/SyncProvider';
import { AppThemeProvider, useAppTheme } from '../theme/ThemeProvider';

function Navigator() {
  const { scheme, colors } = useAppTheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
    },
  };
  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <NotificationBridge />
      {/*
        On iOS 26 the native header defaults to a see-through Liquid Glass bar that
        content slides under, which clipped the top of every sheet. A solid header
        (same colour as the tab headers) makes the system lay content out below it
        on every platform, notch or not.
      */}
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="task/[id]" options={{ presentation: 'modal', title: 'Task' }} />
        <Stack.Screen name="focus/[id]" options={{ presentation: 'modal', title: 'Focus' }} />
        <Stack.Screen name="account" options={{ presentation: 'modal', title: 'Account' }} />
      </Stack>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <AppThemeProvider>
      <AuthProvider>
        <SettingsProvider>
          <TaskStoreProvider>
            <SyncProvider>
              <DayPlanProvider>
                <Navigator />
              </DayPlanProvider>
            </SyncProvider>
          </TaskStoreProvider>
        </SettingsProvider>
      </AuthProvider>
    </AppThemeProvider>
  );
}
