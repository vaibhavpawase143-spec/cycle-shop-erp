import React, { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAuthSession } from '../../src/storage/secure';
import { useI18n } from '../../src/i18n/labels';
import { COLORS, RADIUS, SHADOW_MD, SPACING } from '../../src/theme';

function TabIcon({ focused, name, activeName, color }) {
  return (
    <View
      style={{
        width: 52,
        height: 30,
        borderRadius: 15,
        flexShrink: 0,
        backgroundColor: focused ? COLORS.tealSoft : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Ionicons
        name={focused ? activeName : name}
        size={21}
        color={color}
        style={{ width: 24, height: 24, textAlign: 'center', lineHeight: 24 }}
      />
    </View>
  );
}

export default function EmployeeTabsLayout() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'android' ? 8 : 6);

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
        headerTintColor: COLORS.white,
        headerTitleStyle: { fontWeight: '700', fontSize: 17 },
        headerShadowVisible: false,
        tabBarActiveTintColor: COLORS.teal,
        tabBarInactiveTintColor: COLORS.textSecondary,
        tabBarAllowFontScaling: false,
        tabBarIconStyle: {
          width: 52,
          height: 30,
          marginBottom: 2,
        },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '700',
          marginTop: 1,
        },
        tabBarItemStyle: {
          flex: 1,
          minHeight: 50,
          alignItems: 'center',
          justifyContent: 'center',
        },
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.border,
          borderTopWidth: 1,
          height: 62 + bottomPad,
          paddingTop: 6,
          paddingBottom: bottomPad,
          ...SHADOW_MD,
        },
        tabBarHideOnKeyboard: true,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('hdr_quick_bill', 'Quick Bill'),
          tabBarLabel: t('tab_bill', 'Bill'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="receipt-outline" activeName="receipt" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stock-check"
        options={{
          title: t('hdr_stock_check', 'Stock Check'),
          tabBarLabel: t('tab_stock', 'Stock'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="search-outline" activeName="search" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="my-today"
        options={{
          title: t('hdr_my_today', 'My Today & Sync'),
          tabBarLabel: t('tab_today', 'Today'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="today-outline" activeName="today" color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
