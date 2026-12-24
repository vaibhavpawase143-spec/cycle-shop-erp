import React, { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getAuthSession } from '../../src/storage/secure';
import { useI18n } from '../../src/i18n/labels';
import { COLORS, MAX_TAB_FONT_SCALE, RADIUS, SHADOW_MD, SPACING } from '../../src/theme';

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

export default function OwnerTabsLayout() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const bottomPad = Math.max(insets.bottom, Platform.OS === 'android' ? 8 : 6);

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
          title: t('hdr_owner_home', 'Owner Home'),
          tabBarLabel: t('tab_home', 'Home'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="home-outline" activeName="home" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="stock"
        options={{
          title: t('hdr_stock', 'Stock & Scan'),
          tabBarLabel: t('tab_stock', 'Stock'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="bicycle-outline" activeName="bicycle" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="udhaari"
        options={{
          title: t('hdr_udhaari', 'Udhaari Dues'),
          tabBarLabel: t('tab_udhaari', 'Udhaari'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="wallet-outline" activeName="wallet" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: t('hdr_more', 'Reports & Admin'),
          tabBarLabel: t('tab_more', 'More'),
          tabBarIcon: ({ focused, color }) => (
            <TabIcon focused={focused} name="grid-outline" activeName="grid" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="purchase-entry"
        options={{
          href: null,
          title: t('hdr_purchase', 'Purchase / Stock Inward'),
          headerTitleAllowFontScaling: MAX_TAB_FONT_SCALE > 0,
        }}
      />
      <Tabs.Screen
        name="bills-reports"
        options={{
          href: null,
          title: t('hdr_bills_reports', 'Bills & Reports'),
          headerTitleAllowFontScaling: MAX_TAB_FONT_SCALE > 0,
        }}
      />
      <Tabs.Screen
        name="ledger"
        options={{
          href: null,
          title: t('hdr_ledger', 'Ledger & Balances'),
          headerTitleAllowFontScaling: MAX_TAB_FONT_SCALE > 0,
        }}
      />
    </Tabs>
  );
}
