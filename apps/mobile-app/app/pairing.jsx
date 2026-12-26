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
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { apiClient, pingWithFallback, setApiBaseUrl } from '../src/api/client';
import { clearShopCache } from '../src/db/sqlite';
import {
  getAuthSession,
  getOrCreateDeviceId,
  getPairingConfig,
  saveAuthSession,
  saveOfflinePin,
  savePairingConfig,
} from '../src/storage/secure';
import { runFullSync } from '../src/sync/syncEngine';
import BrandLogo from '../src/components/BrandLogo';
import PinPad from '../src/components/PinPad';
import { AnimatedPressable, FadeInView, LogoHalo, ScanLaser } from '../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SHADOW_MD, SPACING } from '../src/theme';

function CornerReticle({ size = 232 }) {
  return (
    <View style={{ width: size, height: size, position: 'relative' }}>
      <View style={[styles.corner, styles.cornerTL]} />
      <View style={[styles.corner, styles.cornerTR]} />
      <View style={[styles.corner, styles.cornerBL]} />
      <View style={[styles.corner, styles.cornerBR]} />
      <ScanLaser height={size - 16} color={COLORS.tealBright} />
    </View>
  );
}

export default function PairingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const [scanningQr, setScanningQr] = useState(false);
  const [mode, setMode] = useState('LAN');
  const [lanUrl, setLanUrl] = useState('http://192.168.1.100:5000');
  const [vpsUrl, setVpsUrl] = useState('');
  const [relayUrl, setRelayUrl] = useState('');
  const [pairingToken, setPairingToken] = useState('');
  const [shopName, setShopName] = useState('');
  const [testing, setTesting] = useState(false);
  const [pingStatus, setPingStatus] = useState(null); // { ok, label, url }
  const [pairedSession, setPairedSession] = useState(null);
  const [pinDraft, setPinDraft] = useState('');

  useEffect(() => {
    (async () => {
      const existing = await getPairingConfig();
      if (existing) {
        setMode(existing.mode === 'VPS' ? 'VPS' : 'LAN');
        if (existing.lanUrl) setLanUrl(existing.lanUrl);
        if (existing.vpsUrl) setVpsUrl(existing.vpsUrl);
        if (existing.relayUrl) setRelayUrl(existing.relayUrl);
        if (existing.pairingToken) setPairingToken(existing.pairingToken);
        if (existing.shopName) setShopName(existing.shopName);
      }
    })();
  }, []);

  useEffect(() => {
    if (pairedSession && pinDraft.length === 4) {
      (async () => {
        await saveOfflinePin(pinDraft, pairedSession.user?.id);
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        runFullSync().catch(() => {});
        const trueRole = String(pairedSession.role || '').toUpperCase();
        router.replace(trueRole === 'OWNER' ? '/(owner)' : '/(employee)');
      })();
    }
  }, [pairedSession, pinDraft, router]);

  const completeQrPairLogin = async ({ parsedLan, parsedVps, parsedRelay, token, parsedShopName, qrRole }) => {
    setTesting(true);
    try {
      const primary = parsedLan || parsedVps;
      const fallback = parsedLan ? parsedVps : '';
      let activeUrl = primary;
      let activeMode = primary.startsWith('https://') ? 'VPS' : 'LAN';
      try {
        const resPing = await pingWithFallback(primary, fallback);
        activeUrl = resPing.activeUrl;
        activeMode = resPing.mode;
      } catch {
        setPingStatus({ ok: false, label: 'Server unreachable on LAN & VPS' });
        Alert.alert(
          'Server Unreachable',
          'Neither Shop Wi-Fi LAN nor Cloud VPS responded. Ensure PC & Phone are on the same Wi-Fi/Hotspot.'
        );
        return;
      }

      const normalizedRole = ['OWNER', 'EMPLOYEE'].includes(String(qrRole || '').toUpperCase())
        ? String(qrRole).toUpperCase()
        : '';

      await savePairingConfig({
        mode: activeMode,
        lanUrl: parsedLan,
        vpsUrl: parsedVps,
        activeUrl,
        pairingToken: token,
        shopName: parsedShopName || 'CyclePro Shop',
        pairedRole: normalizedRole,
      });
      setApiBaseUrl(activeUrl);
      setPingStatus({ ok: true, label: `Connected via ${activeMode}`, url: activeUrl });

      if (token && token.split('.').length === 3) {
        const [localDevId, prevSession] = await Promise.all([
          getOrCreateDeviceId(),
          getAuthSession(),
        ]);
        const res = await apiClient.post('/api/mobile/pairing-login', {
          pairing_token: token,
          deviceName: `CyclePro Mobile (${Platform.OS}) - ${localDevId.slice(-6)}`,
          device_key: localDevId,
        });
        const data = res.data;
        const trueRole = String(data.role || data.user?.role || 'EMPLOYEE').toUpperCase();
        if (prevSession?.shop?.id && data.shop?.id && prevSession.shop.id !== data.shop.id) {
          await clearShopCache();
        }
        await savePairingConfig({
          mode: activeMode,
          lanUrl: parsedLan,
          vpsUrl: parsedVps,
          activeUrl,
          pairingToken: token,
          shopName: data.shop?.name || parsedShopName || 'CyclePro Shop',
          pairedRole: trueRole === 'OWNER' ? 'OWNER' : 'EMPLOYEE',
        });
        const session = {
          token: data.token,
          user: data.user,
          shop: data.shop,
          firm: data.firm,
          role: trueRole,
          qrRole: normalizedRole || trueRole,
          deviceId: data.device_id || localDevId,
        };
        await saveAuthSession(session);
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setPinDraft('');
        setPairedSession(session);
        return;
      }

      setApiBaseUrl(activeUrl);
      Alert.alert('Paired Successfully', `Connected via ${activeMode}:\n${activeUrl}`, [
        { text: 'Continue to Login', onPress: () => router.replace('/login') },
      ]);
    } catch (err) {
      setPingStatus({ ok: false, label: err.friendlyMessage || 'Pairing failed' });
      Alert.alert('Pairing Failed', err.friendlyMessage || err.message || 'Could not pair device.');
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
        const parsedLan = String(parsed.lanUrl || parsed.url || '').trim();
        const parsedVps = String(parsed.vpsUrl || '').trim();
        const parsedRelay = String(parsed.relayUrl || '').trim();
        const token = String(parsed.token || '').trim();
        const parsedShopName = String(parsed.shopName || '').trim();
        const qrRole = String(parsed.pairedRole || parsed.roleScope || parsed.qrRole || '').trim().toUpperCase();

        if (parsedLan) setLanUrl(parsedLan);
        if (parsedVps) setVpsUrl(parsedVps);
        if (parsedRelay) setRelayUrl(parsedRelay);
        if (token) setPairingToken(token);
        if (parsedShopName) setShopName(parsedShopName);

        await completeQrPairLogin({ parsedLan, parsedVps, parsedRelay, token, parsedShopName, qrRole });
      } else if (raw.startsWith('http://') || raw.startsWith('https://')) {
        const [base, query] = raw.split('?');
        const tokenParam = query && query.includes('token=') ? new URLSearchParams(query).get('token') || '' : '';
        if (raw.startsWith('https://')) {
          setMode('VPS');
          setVpsUrl(base);
          await completeQrPairLogin({ parsedLan: lanUrl, parsedVps: base, parsedRelay: '', token: tokenParam });
        } else {
          setMode('LAN');
          setLanUrl(base);
          await completeQrPairLogin({ parsedLan: base, parsedVps: vpsUrl, parsedRelay: '', token: tokenParam });
        }
      } else {
        setLanUrl(`http://${raw}`);
      }
    } catch {
      Alert.alert('Invalid QR', 'Could not parse pairing QR. Please enter IP manually.');
    }
  };

  const handleSaveAndTest = async () => {
    const cleanLan = lanUrl.trim();
    const cleanVps = vpsUrl.trim();
    const targetUrl = mode === 'VPS' ? cleanVps : cleanLan;
    if (!targetUrl || targetUrl === 'https://' || targetUrl === 'http://') {
      Alert.alert('Required', 'Please enter a valid server URL.');
      return;
    }

    setTesting(true);
    setPingStatus(null);
    try {
      const fallbackUrl = mode === 'VPS' ? cleanLan : cleanVps;
      let resPing = null;
      let pingErr = null;
      try {
        resPing = await pingWithFallback(targetUrl, fallbackUrl);
      } catch (err) {
        pingErr = err;
      }

      if (resPing) {
        await savePairingConfig({
          mode: resPing.mode,
          lanUrl: cleanLan,
          vpsUrl: cleanVps,
          activeUrl: resPing.activeUrl,
          pairingToken: pairingToken.trim(),
          shopName: shopName.trim() || 'CyclePro Shop',
        });
        setApiBaseUrl(resPing.activeUrl);
        setPingStatus({ ok: true, label: `Reachable via ${resPing.mode}`, url: resPing.activeUrl });
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        if (Platform.OS === 'web') {
          router.replace('/login');
        } else {
          Alert.alert('Connected', `Verified via ${resPing.mode}:\n${resPing.activeUrl}`, [
            { text: 'Continue to Login', onPress: () => router.replace('/login') },
          ]);
        }
      } else {
        await savePairingConfig({
          mode,
          lanUrl: cleanLan,
          vpsUrl: cleanVps,
          activeUrl: targetUrl,
          pairingToken: pairingToken.trim(),
          shopName: shopName.trim() || 'CyclePro Shop',
        });
        setApiBaseUrl(targetUrl);
        const msg =
          pingErr?.message && pingErr.message.includes('not a CyclePro API')
            ? pingErr.message
            : 'Offline — Neither LAN nor VPS responded';
        setPingStatus({ ok: false, label: msg });
        if (Platform.OS !== 'web') {
          Alert.alert(
            'Server Offline',
            `${msg}\nSave anyway for Offline mode?`,
            [
              { text: 'Retry', style: 'cancel' },
              { text: 'Save Offline', onPress: () => router.replace('/login') },
            ]
          );
        }
      }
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

  if (pairedSession) {
    return (
      <View style={[styles.pinSetupWrap, { paddingBottom: Math.max(insets.bottom + 16, 20) }]}>
        <StatusBar style="light" />
        <FadeInView duration={260} distance={14} style={[styles.pinCard, SHADOW_LG]}>
          <LogoHalo size={64}>
            <BrandLogo size={60} />
          </LogoHalo>
          <View style={styles.roleBadgePill}>
            <Ionicons name="checkmark-circle-outline" size={14} color={COLORS.tealDark} />
            <Text style={styles.roleBadgeText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {pairedSession.role === 'OWNER' ? 'OWNER FULL ACCESS' : 'STAFF RESTRICTED ACCESS'}
            </Text>
          </View>
          <Text style={styles.pinHeading} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Device Paired!
          </Text>
          <Text style={styles.pinSub} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {pairedSession.shop?.name || 'CyclePro Shop'} • {pairedSession.user?.full_name}
          </Text>
          <PinPad
            value={pinDraft}
            onChange={setPinDraft}
            title="Set Your 4-Digit Offline PIN"
          />
        </FadeInView>
      </View>
    );
  }

  if (scanningQr) {
    const reticleSize = Math.min(width - 72, 240);
    return (
      <View style={{ flex: 1, backgroundColor: COLORS.navyDeep }}>
        <StatusBar style="light" />
        <CameraView
          style={{ flex: 1 }}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={handleQrScanned}
        />
        <View style={styles.reticleOverlay} pointerEvents="none">
          <CornerReticle size={reticleSize} />
          <View style={styles.reticleHintPill}>
            <Ionicons name="scan-outline" size={15} color={COLORS.tealLight} />
            <Text style={styles.reticleHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Align Desktop Owner / Staff QR inside frame
            </Text>
          </View>
        </View>
        <AnimatedPressable
          style={[styles.cancelScanBtn, { bottom: Math.max(insets.bottom + 20, 32) }]}
          onPress={() => setScanningQr(false)}
        >
          <Ionicons name="close-outline" size={20} color={COLORS.white} />
          <Text style={styles.cancelScanText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Cancel Scan
          </Text>
        </AnimatedPressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.canvas }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom + 20, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={240} distance={10} style={[styles.heroCard, SHADOW_MD]}>
          <BrandLogo size={54} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.heroHeading} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Connect CyclePro Desktop
            </Text>
            <Text style={styles.heroSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Instant QR login (no typing) with 3-mode auto connect: LAN, Cloud VPS, or Offline.
            </Text>
          </View>
        </FadeInView>

        <FadeInView delay={60} duration={260} distance={12} style={[styles.card, SHADOW]}>
          <AnimatedPressable onPress={startQrScan} disabled={testing} style={styles.qrBtn}>
            {testing ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <View style={styles.btnInner}>
                <Ionicons name="qr-code-outline" size={20} color={COLORS.tealLight} />
                <Text style={styles.qrBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Scan Desktop Pairing QR
                </Text>
              </View>
            )}
          </AnimatedPressable>

          <View style={styles.modeChipsRow}>
            {[
              { key: 'LAN', label: 'Wi-Fi LAN', icon: 'wifi-outline' },
              { key: 'VPS', label: 'Cloud VPS', icon: 'cloud-outline' },
            ].map((item) => {
              const active = mode === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.toggleTab, active && styles.toggleTabActive]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setMode(item.key);
                  }}
                >
                  <Ionicons
                    name={item.icon}
                    size={16}
                    color={active ? COLORS.white : COLORS.textSecondary}
                  />
                  <Text
                    style={[styles.toggleText, active && styles.toggleTextActive]}
                    allowFontScaling={false}
                  >
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {mode === 'LAN' ? (
            <View style={styles.field}>
              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Shop Wi-Fi LAN URL (Manual IP Fallback)
              </Text>
              <View style={styles.inputWrap}>
                <Ionicons name="globe-outline" size={18} color={COLORS.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={lanUrl}
                  onChangeText={setLanUrl}
                  autoCapitalize="none"
                  keyboardType="url"
                  placeholder="http://192.168.1.100:5000"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>
            </View>
          ) : (
            <View style={styles.field}>
              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Cloud VPS HTTPS URL (Optional)
              </Text>
              <View style={styles.inputWrap}>
                <Ionicons name="shield-checkmark-outline" size={18} color={COLORS.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={vpsUrl}
                  onChangeText={setVpsUrl}
                  autoCapitalize="none"
                  keyboardType="url"
                  placeholder="https://erp.yourshop.in"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>
            </View>
          )}

          {pingStatus ? (
            <View
              style={[
                styles.pingBox,
                {
                  backgroundColor: pingStatus.ok ? COLORS.successBg : COLORS.warningBg,
                  borderColor: pingStatus.ok ? COLORS.successBorder : COLORS.warningBorder,
                },
              ]}
            >
              <Ionicons
                name={pingStatus.ok ? 'checkmark-circle-outline' : 'alert-circle-outline'}
                size={18}
                color={pingStatus.ok ? COLORS.successText : COLORS.warningText}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={[
                    styles.pingLabel,
                    { color: pingStatus.ok ? COLORS.successText : COLORS.warningText },
                  ]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {pingStatus.label}
                </Text>
                {pingStatus.url ? (
                  <Text style={styles.pingUrl} numberOfLines={1} ellipsizeMode="middle">
                    {pingStatus.url}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          <AnimatedPressable
            style={[styles.primaryBtn, testing && { opacity: 0.7 }]}
            onPress={handleSaveAndTest}
            disabled={testing}
          >
            {testing ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <View style={styles.btnInner}>
                <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.white} />
                <Text style={styles.primaryBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Verify Auto-Connect &amp; Save
                </Text>
              </View>
            )}
          </AnimatedPressable>
        </FadeInView>

        <FadeInView delay={120} duration={260} distance={12} style={[styles.demoCard, SHADOW]}>
          <View style={styles.demoHead}>
            <View style={[styles.demoIconBadge, { backgroundColor: COLORS.tealSoft }]}>
              <Ionicons name="information-circle-outline" size={18} color={COLORS.teal} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.demoTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Connection Modes
              </Text>
              <Text style={styles.demoSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Same Wi-Fi LAN works offline with zero internet. Add your HTTPS Cloud VPS URL for remote 4G/5G access.
              </Text>
            </View>
          </View>
        </FadeInView>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  pinSetupWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.screenH,
    backgroundColor: COLORS.navy,
  },
  pinCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.xl,
    alignItems: 'center',
  },
  pinHeading: { fontSize: 20, fontWeight: '800', color: COLORS.navy, marginTop: SPACING.xs },
  pinSub: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: SPACING.xs,
    marginBottom: SPACING.md,
  },
  container: {
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.lg,
    flexGrow: 1,
    gap: SPACING.md,
  },
  heroCard: {
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  heroHeading: { fontSize: 16.5, fontWeight: '800', color: COLORS.white },
  heroSub: { fontSize: 12, color: COLORS.textMuted, marginTop: SPACING.xs, lineHeight: 17 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  roleBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 1,
    borderRadius: RADIUS.pill,
    marginTop: SPACING.xs,
  },
  roleBadgeText: { fontSize: 11, fontWeight: '800', color: COLORS.tealDark },
  qrBtn: {
    backgroundColor: COLORS.navy,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  qrBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 14.5 },
  modeChipsRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    padding: 4,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  toggleTab: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
  },
  toggleTabActive: { backgroundColor: COLORS.teal },
  toggleText: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSecondary },
  toggleTextActive: { color: COLORS.white },
  field: { marginBottom: SPACING.md },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
    backgroundColor: COLORS.surfaceAlt,
  },
  inputIcon: { marginRight: SPACING.sm },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: SPACING.sm,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  pingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    marginBottom: SPACING.md,
  },
  pingLabel: { fontSize: 12.5, fontWeight: '700' },
  pingUrl: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  primaryBtn: {
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 14.5 },
  demoCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.indigoBorder,
  },
  demoHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm + 2, marginBottom: SPACING.md },
  demoIconBadge: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.indigoBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  demoTitle: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  demoSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2, lineHeight: 16 },
  demoBtnRow: { flexDirection: 'row', gap: SPACING.sm },
  demoBtn: {
    flexDirection: 'row',
    gap: 6,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoBtnText: { color: COLORS.white, fontSize: 13, fontWeight: '700' },
  reticleOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(9, 28, 47, 0.25)',
    paddingHorizontal: SPACING.lg,
  },
  corner: { position: 'absolute', width: 28, height: 28, borderColor: COLORS.tealLight },
  cornerTL: { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 },
  cornerTR: { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 },
  cornerBL: { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 },
  cornerBR: { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 },
  reticleHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.lg,
    backgroundColor: 'rgba(15, 43, 70, 0.88)',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.pill,
  },
  reticleHint: { color: COLORS.white, fontSize: 12, fontWeight: '700' },
  cancelScanBtn: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'center',
    backgroundColor: COLORS.danger,
    paddingHorizontal: SPACING.xl,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.pill,
    justifyContent: 'center',
  },
  cancelScanText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
});
