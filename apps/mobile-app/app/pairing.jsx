import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { apiClient, pingWithFallback, setApiBaseUrl } from '../src/api/client';
import {
  getOrCreateDeviceId,
  getPairingConfig,
  saveAuthSession,
  saveOfflinePin,
  savePairingConfig,
} from '../src/storage/secure';
import { runFullSync } from '../src/sync/syncEngine';
import BrandLogo from '../src/components/BrandLogo';
import { COLORS, SHADOW } from '../src/theme';

export default function PairingScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanningQr, setScanningQr] = useState(false);
  const [mode, setMode] = useState('LAN');
  const [lanUrl, setLanUrl] = useState('http://192.168.1.100:5000');
  const [vpsUrl, setVpsUrl] = useState('https://');
  const [pairingToken, setPairingToken] = useState('');
  const [shopName, setShopName] = useState('');
  const [testing, setTesting] = useState(false);
  const [pairedSession, setPairedSession] = useState(null);
  const [offlinePinInput, setOfflinePinInput] = useState('');

  useEffect(() => {
    (async () => {
      const existing = await getPairingConfig();
      if (existing) {
        setMode(existing.mode || 'LAN');
        if (existing.lanUrl) setLanUrl(existing.lanUrl);
        if (existing.vpsUrl) setVpsUrl(existing.vpsUrl);
        if (existing.pairingToken) setPairingToken(existing.pairingToken);
        if (existing.shopName) setShopName(existing.shopName);
      }
    })();
  }, []);

  const connectAndPair = async ({
    nextMode = mode,
    nextLanUrl = lanUrl,
    nextVpsUrl = vpsUrl,
    nextToken = pairingToken,
    nextShopName = shopName,
  } = {}) => {
    const cleanLan = String(nextLanUrl || '').trim();
    const cleanVps = String(nextVpsUrl || '').trim();
    const primaryUrl = nextMode === 'VPS' ? cleanVps : cleanLan;
    const fallbackUrl = nextMode === 'VPS' ? cleanLan : cleanVps;

    if (!primaryUrl || primaryUrl === 'https://' || primaryUrl === 'http://') {
      Alert.alert('Required', 'Please enter a valid server URL.');
      return;
    }

    setTesting(true);
    try {
      const pingRes = await pingWithFallback(primaryUrl, fallbackUrl);
      const saved = await savePairingConfig({
        mode: pingRes.mode,
        lanUrl: cleanLan,
        vpsUrl: cleanVps,
        activeUrl: pingRes.activeUrl,
        pairingToken: String(nextToken || '').trim(),
        shopName: String(nextShopName || '').trim() || 'CyclePro Shop',
      });
      setApiBaseUrl(saved.activeUrl);

      const tok = String(nextToken || '').trim();
      if (tok && tok.split('.').length === 3) {
        const deviceId = await getOrCreateDeviceId();
        const authRes = await apiClient.post('/api/mobile/pairing-login', {
          pairing_token: tok,
          deviceName: `CyclePro Mobile (${Platform.OS}) - ${deviceId.slice(-6)}`,
        });
        const data = authRes.data;
        const trueRole = String(data.role || data.user?.role || 'EMPLOYEE').toUpperCase();
        await saveAuthSession({
          token: data.token,
          user: data.user,
          shop: data.shop,
          firm: data.firm,
          role: trueRole,
          deviceId,
        });
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        runFullSync().catch(() => {});
        setPairedSession({
          role: trueRole,
          user: data.user,
          shop: data.shop || { name: saved.shopName },
        });
        return;
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Paired Successfully', `Connected to ${saved.mode} server:\n${saved.activeUrl}`, [
        { text: 'Continue to Login', onPress: () => router.replace('/login') },
      ]);
    } catch (err) {
      const apiErr = err?.response?.data?.error;
      if (apiErr) {
        Alert.alert('Pairing Failed', apiErr);
        return;
      }
      Alert.alert(
        'Connection Failed',
        `Could not reach ${primaryUrl}/api/mobile/ping.\n\nEnsure PC & phone are on the same Wi-Fi/hotspot or check Cloud VPS URL.`,
        [
          { text: 'Retry', style: 'cancel' },
          {
            text: 'Save Anyway (Offline)',
            onPress: async () => {
              const saved = await savePairingConfig({
                mode: nextMode,
                lanUrl: cleanLan,
                vpsUrl: cleanVps,
                activeUrl: primaryUrl,
                pairingToken: String(nextToken || '').trim(),
                shopName: String(nextShopName || '').trim() || 'CyclePro Shop',
              });
              setApiBaseUrl(saved.activeUrl);
              router.replace('/login');
            },
          },
        ]
      );
    } finally {
      setTesting(false);
    }
  };

  const handleQrScanned = async ({ data }) => {
    setScanningQr(false);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const raw = String(data || '').trim();
    try {
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        const nextLan = parsed.url || lanUrl;
        const nextVps = parsed.vpsUrl || vpsUrl;
        const nextTok = parsed.token || '';
        const nextShop = parsed.shopName || shopName;
        const nextMode = parsed.mode === 'VPS' ? 'VPS' : 'LAN';
        setLanUrl(nextLan);
        setVpsUrl(nextVps);
        setPairingToken(nextTok);
        setShopName(nextShop);
        setMode(nextMode);
        await connectAndPair({
          nextMode,
          nextLanUrl: nextLan,
          nextVpsUrl: nextVps,
          nextToken: nextTok,
          nextShopName: nextShop,
        });
      } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const [base, query] = raw.split('?');
        const nextMode = raw.startsWith('https://') ? 'VPS' : 'LAN';
        const nextTok = query && query.includes('token=') ? new URLSearchParams(query).get('token') || '' : '';
        setMode(nextMode);
        if (nextMode === 'VPS') setVpsUrl(base);
        else setLanUrl(base);
        if (nextTok) setPairingToken(nextTok);
        await connectAndPair({
          nextMode,
          nextLanUrl: nextMode === 'LAN' ? base : lanUrl,
          nextVpsUrl: nextMode === 'VPS' ? base : vpsUrl,
          nextToken: nextTok,
          nextShopName: shopName,
        });
      } else {
        setLanUrl(`http://${raw}`);
      }
    } catch {
      Alert.alert('Invalid QR', 'Could not parse pairing QR. Please enter IP manually.');
    }
  };

  const handleSaveAndTest = async () => {
    await connectAndPair();
  };

  const startQrScan = async () => {
    if (!permission?.granted) {
      const res = await requestPermission();
      if (!res.granted) {
        Alert.alert('Camera Permission', 'Camera access is needed to scan Desktop ERP QR code.');
        return;
      }
    }
    setScanningQr(true);
  };

  if (scanningQr) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleQrScanned}
        />
        <View style={styles.reticleOverlay} pointerEvents="none">
          <View style={styles.reticleBox} />
          <Text style={styles.reticleHint}>Align Desktop Settings → Mobile Pairing QR</Text>
        </View>
        <TouchableOpacity style={styles.cancelScanBtn} onPress={() => setScanningQr(false)}>
          <Text style={styles.cancelScanText}>Cancel QR Scan</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (pairedSession) {
    const targetRoute = pairedSession.role === 'OWNER' ? '/(owner)' : '/(employee)';
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: COLORS.surface }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={[styles.card, SHADOW]}>
            <Text style={styles.heading}>Paired &amp; Signed In!</Text>
            <Text style={styles.sub}>
              {pairedSession.shop?.name || 'CyclePro Shop'} • {pairedSession.role} mode
            </Text>
            <View style={[styles.field, { marginTop: 16 }]}>
              <Text style={styles.label}>Set 4-Digit Offline PIN (Recommended)</Text>
              <TextInput
                style={styles.input}
                value={offlinePinInput}
                onChangeText={(v) => setOfflinePinInput(v.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad"
                maxLength={4}
                secureTextEntry
                placeholder="Enter 4-digit PIN (e.g. 1234)"
                placeholderTextColor="#94a3b8"
              />
            </View>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={async () => {
                if (!/^\d{4}$/.test(offlinePinInput)) {
                  Alert.alert('Invalid PIN', 'Please enter a 4-digit numeric PIN or tap Skip.');
                  return;
                }
                await saveOfflinePin(offlinePinInput, pairedSession.user?.id);
                await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                router.replace(targetRoute);
              }}
            >
              <Text style={styles.primaryBtnText}>Save 4-Digit PIN &amp; Open App</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ marginTop: 12, alignItems: 'center', paddingVertical: 8 }}
              onPress={() => router.replace(targetRoute)}
            >
              <Text style={{ color: COLORS.textMuted, fontWeight: '700', fontSize: 13 }}>
                Skip PIN &amp; Open App
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={[styles.card, SHADOW]}>
          <View style={styles.logoRow}>
            <BrandLogo size={56} />
            <View style={{ flex: 1 }}>
              <Text style={styles.heading}>Connect to CyclePro Desktop</Text>
              <Text style={styles.sub}>
                Option A: Shop Wi-Fi LAN (₹0) or Option B: Cloud VPS HTTPS.
              </Text>
            </View>
          </View>

          <TouchableOpacity style={styles.qrBtn} onPress={startQrScan}>
            <Text style={styles.qrBtnText}>📷 Scan Desktop Pairing QR</Text>
          </TouchableOpacity>

          <View style={styles.toggleRow}>
            <TouchableOpacity
              style={[styles.toggleTab, mode === 'LAN' && styles.toggleTabActive]}
              onPress={() => setMode('LAN')}
            >
              <Text style={[styles.toggleText, mode === 'LAN' && styles.toggleTextActive]}>
                Option A: Shop Wi-Fi LAN
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleTab, mode === 'VPS' && styles.toggleTabActive]}
              onPress={() => setMode('VPS')}
            >
              <Text style={[styles.toggleText, mode === 'VPS' && styles.toggleTextActive]}>
                Option B: Cloud VPS
              </Text>
            </TouchableOpacity>
          </View>

          {mode === 'LAN' ? (
            <View style={styles.field}>
              <Text style={styles.label}>Desktop Local API URL (Manual IP Fallback)</Text>
              <TextInput
                style={styles.input}
                value={lanUrl}
                onChangeText={setLanUrl}
                autoCapitalize="none"
                keyboardType="url"
                placeholder="http://192.168.1.100:5000"
                placeholderTextColor="#94a3b8"
              />
            </View>
          ) : (
            <View style={styles.field}>
              <Text style={styles.label}>Cloud VPS HTTPS URL</Text>
              <TextInput
                style={styles.input}
                value={vpsUrl}
                onChangeText={setVpsUrl}
                autoCapitalize="none"
                keyboardType="url"
                placeholder="https://erp.yourshop.in"
                placeholderTextColor="#94a3b8"
              />
            </View>
          )}

          <View style={styles.field}>
            <Text style={styles.label}>Pairing Token (Optional)</Text>
            <TextInput
              style={styles.input}
              value={pairingToken}
              onChangeText={setPairingToken}
              autoCapitalize="none"
              placeholder="Auto-filled from QR or leave blank"
              placeholderTextColor="#94a3b8"
            />
          </View>

          <TouchableOpacity
            style={[styles.primaryBtn, testing && { opacity: 0.7 }]}
            onPress={handleSaveAndTest}
            disabled={testing}
          >
            {testing ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>Verify & Save Connection</Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, flexGrow: 1, justifyContent: 'center' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  heading: { fontSize: 18, fontWeight: '800', color: COLORS.navy },
  sub: { fontSize: 12, color: COLORS.textMuted, marginTop: 3, lineHeight: 17 },
  qrBtn: {
    backgroundColor: COLORS.navy,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 16,
  },
  qrBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  toggleTab: { flex: 1, paddingVertical: 9, alignItems: 'center', borderRadius: 8 },
  toggleTabActive: { backgroundColor: COLORS.teal },
  toggleText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  toggleTextActive: { color: '#fff' },
  field: { marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
    backgroundColor: '#fff',
  },
  primaryBtn: {
    backgroundColor: COLORS.teal,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  reticleOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleBox: {
    width: 220,
    height: 220,
    borderWidth: 3,
    borderColor: '#5eead4',
    borderRadius: 18,
    backgroundColor: 'rgba(13, 148, 136, 0.08)',
  },
  reticleHint: {
    color: '#fff',
    marginTop: 14,
    fontSize: 13,
    fontWeight: '700',
    backgroundColor: 'rgba(15, 43, 70, 0.8)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  cancelScanBtn: {
    position: 'absolute',
    bottom: 40,
    alignSelf: 'center',
    backgroundColor: COLORS.danger,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
  },
  cancelScanText: { color: '#fff', fontWeight: '700' },
});
