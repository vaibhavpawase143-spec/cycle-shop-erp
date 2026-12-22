import React, { useEffect } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { getAuthSession } from '../../src/storage/secure';
import { COLORS } from '../../src/theme';

export default function OwnerTabsLayout() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const sess = await getAuthSession();
      if (!sess?.token) {
        router.replace('/login');
        return;
      }
      if (String(sess.role || '').toUpperCase() !== 'OWNER') {
        router.replace('/(employee)');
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
          title: 'Owner Home',
          tabBarLabel: 'Home',
          tabBarIcon: ({ color, size }) => <Ionicons name="home-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="stock"
        options={{
          title: 'Stock & Scan',
          tabBarLabel: 'Stock',
          tabBarIcon: ({ color, size }) => <Ionicons name="bicycle-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="udhaari"
        options={{
          title: 'Udhaari Dues',
          tabBarLabel: 'Udhaari',
          tabBarIcon: ({ color, size }) => <Ionicons name="wallet-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'Reports & Admin',
          tabBarLabel: 'More',
          tabBarIcon: ({ color, size }) => <Ionicons name="grid-outline" size={size} color={color} />,
        }}
      />
      <Tabs.Screen
        name="purchase-entry"
        options={{
          href: null,
          title: 'Purchase / Stock Inward',
        }}
      />
    </Tabs>
  );
}
