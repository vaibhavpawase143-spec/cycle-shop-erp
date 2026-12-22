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
import { pingServer, setApiBaseUrl } from '../src/api/client';
import { getPairingConfig, savePairingConfig } from '../src/storage/secure';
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

  const handleQrScanned = async ({ data }) => {
    setScanningQr(false);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    const raw = String(data || '').trim();
    try {
      if (raw.startsWith('{')) {
        const parsed = JSON.parse(raw);
        if (parsed.url) setLanUrl(parsed.url);
        if (parsed.vpsUrl) setVpsUrl(parsed.vpsUrl);
        if (parsed.token) setPairingToken(parsed.token);
        if (parsed.shopName) setShopName(parsed.shopName);
        setMode(parsed.mode === 'VPS' ? 'VPS' : 'LAN');
      } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const [base, query] = raw.split('?');
        if (raw.startsWith('https://')) {
          setMode('VPS');
          setVpsUrl(base);
        } else {
          setMode('LAN');
          setLanUrl(base);
        }
        if (query && query.includes('token=')) {
          const tokenParam = new URLSearchParams(query).get('token');
          if (tokenParam) setPairingToken(tokenParam);
        }
      } else {
        setLanUrl(`http://${raw}`);
      }
    } catch {
      Alert.alert('Invalid QR', 'Could not parse pairing QR. Please enter IP manually.');
    }
  };

  const handleSaveAndTest = async () => {
    const targetUrl = mode === 'VPS' ? vpsUrl.trim() : lanUrl.trim();
    if (!targetUrl || targetUrl === 'https://' || targetUrl === 'http://') {
      Alert.alert('Required', 'Please enter a valid server URL.');
      return;
    }

    setTesting(true);
    try {
      await pingServer(targetUrl);
      const saved = await savePairingConfig({
        mode,
        lanUrl: lanUrl.trim(),
        vpsUrl: vpsUrl.trim(),
        activeUrl: targetUrl,
        pairingToken: pairingToken.trim(),
        shopName: shopName.trim() || 'CyclePro Shop',
      });
      setApiBaseUrl(saved.activeUrl);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert('Paired Successfully', `Connected to ${saved.mode} server:\n${saved.activeUrl}`, [
        { text: 'Continue to Login', onPress: () => router.replace('/login') },
      ]);
    } catch {
      Alert.alert(
        'Connection Failed',
        `Could not reach ${targetUrl}/api/mobile/ping.\n\nEnsure PC & phone are on the same Shop Wi-Fi (Option A) or check VPS URL (Option B).`,
        [
          { text: 'Retry', style: 'cancel' },
          {
            text: 'Save Anyway (Offline)',
            onPress: async () => {
              const saved = await savePairingConfig({
                mode,
                lanUrl: lanUrl.trim(),
                vpsUrl: vpsUrl.trim(),
                activeUrl: targetUrl,
                pairingToken: pairingToken.trim(),
                shopName: shopName.trim() || 'CyclePro Shop',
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
