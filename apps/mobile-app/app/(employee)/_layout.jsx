import React, { useEffect } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getAuthSession } from '../../src/storage/secure';
import { COLORS } from '../../src/theme';

export default function EmployeeTabsLayout() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const sess = await getAuthSession();
      if (!sess?.token) {
        router.replace('/login');
      }
    })();
  }, [router]);

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.navy },
        headerTintColor: '#ffffff',
        headerTitleStyle: { fontWeight: '700' },
        tabBarActiveTintColor: COLORS.teal,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarStyle: { backgroundColor: '#ffffff', borderTopColor: COLORS.border },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Quick Bill',
          tabBarLabel: 'Quick Bill',
          tabBarIcon: ({ color, size }) => <Ionicons name="receipt-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="stock-check"
        options={{
          title: 'Stock Check',
          tabBarLabel: 'Stock Check',
          tabBarIcon: ({ color, size }) => <Ionicons name="search-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="my-today"
        options={{
          title: 'My Today & Sync',
          tabBarLabel: 'My Today',
          tabBarIcon: ({ color, size }) => <Ionicons name="today-outline" size={size} color={color} />,
        }}
      />
    </Tabs>
  );
}
