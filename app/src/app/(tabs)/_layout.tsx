import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import React from 'react';
import { Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeProvider';

export default function TabsLayout() {
  const { colors } = useAppTheme();
  const addButton = () => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="New task"
      onPress={() => router.push('/task/new')}
      style={{ paddingHorizontal: 16 }}
    >
      <Ionicons name="add-circle" size={28} color={colors.primary} />
    </Pressable>
  );
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Today',
          headerRight: addButton,
          tabBarIcon: ({ color, size }) => <Ionicons name="today-outline" color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="tasks"
        options={{
          title: 'Tasks',
          headerRight: addButton,
          tabBarIcon: ({ color, size }) => <Ionicons name="list-outline" color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color, size }) => <Ionicons name="settings-outline" color={color as string} size={size} />,
        }}
      />
    </Tabs>
  );
}
