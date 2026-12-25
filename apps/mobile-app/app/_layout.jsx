import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Platform, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { initDatabase } from '../src/db/sqlite';
import { getPendingSyncCount } from '../src/db/syncQueue';
import {
  clearAuthSession,
  clearOfflinePin,
  getAuthSession,
  getPairingConfig,
} from '../src/storage/secure';
import { setApiBaseUrl, setOnDeviceRevokedHandler } from '../src/api/client';
import { runFullSync } from '../src/sync/syncEngine';
import { I18nProvider } from '../src/i18n/labels';
import { ToastHost } from '../src/components/Toast';
import { COLORS } from '../src/theme';

export default function RootLayout() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
  });

  useEffect(() => {
    (async () => {
      try {
        await initDatabase();
        const pairing = await getPairingConfig();
        if (pairing?.activeUrl || pairing?.lanUrl || pairing?.vpsUrl) {
          setApiBaseUrl(pairing.activeUrl || pairing.lanUrl || pairing.vpsUrl);
        }
      } finally {
        setReady(true);
      }
    })();

    setOnDeviceRevokedHandler(async (message) => {
      const pending = await getPendingSyncCount().catch(() => 0);
      await clearAuthSession();
      await clearOfflinePin();
      const pendingNote =
        pending > 0
          ? `\n\nYour ${pending} unsynced item(s) remain safely preserved in local storage until you re-pair.`
          : '';
      Alert.alert(
        'Device Revoked',
        `${message || 'This device was revoked by the Shop Owner.'}${pendingNote}`,
        [{ text: 'Re-pair Device', onPress: () => router.replace('/pairing') }]
      );
      router.replace('/pairing');
    });

    const sub = AppState.addEventListener('change', async (nextState) => {
      if (nextState === 'active') {
        const sess = await getAuthSession();
        if (sess?.token) {
          runFullSync().catch(() => {});
        }
      }
    });

    return () => {
      setOnDeviceRevokedHandler(null);
      sub.remove();
    };
  }, [router]);

  if (!ready || (!fontsLoaded && !fontError)) {
    return (
      <SafeAreaProvider>
        <StatusBar style="light" />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.navy }}>
          <ActivityIndicator size="large" color={COLORS.tealBright} />
        </View>
      </SafeAreaProvider>
    );
  }

  const content = (
    <SafeAreaProvider>
      <I18nProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: COLORS.navy },
            headerTintColor: COLORS.white,
            headerTitleStyle: { fontWeight: '700', fontSize: 17 },
            headerShadowVisible: false,
            headerBackTitleVisible: false,
            animation: 'slide_from_right',
            contentStyle: { backgroundColor: COLORS.canvas },
          }}
        >
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="pairing" options={{ title: 'Pair with CyclePro Desktop' }} />
          <Stack.Screen name="login" options={{ title: 'CyclePro Login', headerShown: false }} />
          <Stack.Screen name="(owner)" options={{ headerShown: false }} />
          <Stack.Screen name="(employee)" options={{ headerShown: false }} />
          <Stack.Screen name="scanner" options={{ title: 'Scan Cycle QR / Barcode' }} />
          <Stack.Screen name="sales-entry" options={{ title: 'POS Billing', headerShown: false }} />
          <Stack.Screen name="return-exchange" options={{ title: 'Return / Exchange' }} />
        </Stack>
        <ToastHost />
      </I18nProvider>
    </SafeAreaProvider>
  );

  if (Platform.OS === 'web') {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: '#e2e8f0',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            flex: 1,
            width: '100%',
            maxWidth: 430,
            backgroundColor: COLORS.canvas,
            boxShadow: '0 8px 30px rgba(15, 43, 70, 0.16)',
            overflow: 'hidden',
          }}
        >
          {content}
        </View>
      </View>
    );
  }

  return content;
}
