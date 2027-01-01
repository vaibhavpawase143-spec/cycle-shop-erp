import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useRouter } from 'expo-router';
import { getAuthSession, getOfflinePin, getPairingConfig } from '../src/storage/secure';
import { setApiBaseUrl } from '../src/api/client';
import { COLORS } from '../src/theme';

export default function IndexGate() {
  const router = useRouter();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pairing = await getPairingConfig();
        if (cancelled) return;
        if (!pairing?.activeUrl) {
          router.replace('/pairing');
          return;
        }
        setApiBaseUrl(pairing.activeUrl);
        const [session, pinData] = await Promise.all([getAuthSession(), getOfflinePin()]);
        if (cancelled) return;
        if (!session?.token) {
          router.replace('/login');
          return;
        }
        // Returning user with 4-digit PIN set must always unlock via PIN-only screen
        if (pinData?.pin && (!pinData.userId || pinData.userId === session.user?.id)) {
          router.replace('/login');
          return;
        }
        const role = String(session.role || '').toUpperCase();
        router.replace(role === 'OWNER' ? '/(owner)' : '/(employee)');
      } catch {
        if (!cancelled) {
          router.replace('/pairing');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.navy }}>
      <ActivityIndicator size="large" color={COLORS.teal} />
    </View>
  );
}
