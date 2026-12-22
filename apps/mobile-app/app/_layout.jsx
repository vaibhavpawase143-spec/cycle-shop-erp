import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initDatabase } from '../src/db/sqlite';
import { getPairingConfig } from '../src/storage/secure';
import { setApiBaseUrl } from '../src/api/client';
import { COLORS } from '../src/theme';

export default function RootLayout() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        await initDatabase();
        const pairing = await getPairingConfig();
        if (pairing?.activeUrl) {
          setApiBaseUrl(pairing.activeUrl);
        }
      } finally {
        setReady(true);
      }
    })();
  }, []);

  if (!ready) {
    return (
      <SafeAreaProvider>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.navy }}>
          <ActivityIndicator size="large" color={COLORS.teal} />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: COLORS.navy },
          headerTintColor: '#ffffff',
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: COLORS.surface },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="pairing" options={{ title: 'Pair with CyclePro Desktop' }} />
        <Stack.Screen name="login" options={{ title: 'CyclePro Login', headerShown: false }} />
        <Stack.Screen name="(owner)" options={{ headerShown: false }} />
        <Stack.Screen name="(employee)" options={{ headerShown: false }} />
        <Stack.Screen name="scanner" options={{ title: 'Scan Cycle QR / Barcode' }} />
        <Stack.Screen name="sales-entry" options={{ title: 'Sales Bill Entry' }} />
        <Stack.Screen name="return-exchange" options={{ title: 'Return / Exchange' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
