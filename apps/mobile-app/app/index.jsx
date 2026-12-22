import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';
import { getAuthSession, getPairingConfig } from '../src/storage/secure';
import { setApiBaseUrl } from '../src/api/client';
import { COLORS } from '../src/theme';

export default function IndexGate() {
  const router = useRouter();

  useEffect(() => {
    (async () => {
      const pairing = await getPairingConfig();
      if (!pairing?.activeUrl) {
        router.replace('/pairing');
        return;
      }
      setApiBaseUrl(pairing.activeUrl);
      const session = await getAuthSession();
      if (!session?.token) {
        router.replace('/login');
        return;
      }
      const role = String(session.role || '').toUpperCase();
      router.replace(role === 'OWNER' ? '/(owner)' : '/(employee)');
    })();
  }, [router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.navy }}>
      <ActivityIndicator size="large" color={COLORS.teal} />
    </View>
  );
}
