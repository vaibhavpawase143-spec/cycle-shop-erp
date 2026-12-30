import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { apiClient, pingWithFallback, setApiBaseUrl } from '../src/api/client';
import {
  clearAuthSession,
  clearOfflinePin,
  getAuthSession,
  getOfflinePin,
  getOrCreateDeviceId,
  getPairingConfig,
  saveAuthSession,
  saveOfflinePin,
  savePairingConfig,
} from '../src/storage/secure';
import { runFullSync } from '../src/sync/syncEngine';
import BrandLogo from '../src/components/BrandLogo';
import PinPad from '../src/components/PinPad';
import { AnimatedPressable, FadeInView, LogoHalo } from '../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW_LG, SHADOW_MD, SPACING } from '../src/theme';

export default function LoginScreen() {
  const router = useRouter();
  const [roleTab, setRoleTab] = useState('OWNER');
  const [toggleWidth, setToggleWidth] = useState(0);
  const pillX = useRef(new Animated.Value(0)).current;

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [pinShakeKey, setPinShakeKey] = useState(0);
  const [pinError, setPinError] = useState(false);
  const [showPinUnlock, setShowPinUnlock] = useState(false);
  const [savedPinData, setSavedPinData] = useState(null);
  const [savedSession, setSavedSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pairingLabel, setPairingLabel] = useState('');
  const [pairedRole, setPairedRole] = useState(''); // '' | 'OWNER' | 'EMPLOYEE'
  const [pendingApproval, setPendingApproval] = useState(null);
  const [checkingApproval, setCheckingApproval] = useState(false);

  useEffect(() => {
    if (!toggleWidth) return;
    const half = (toggleWidth - 8) / 2;
    Animated.spring(pillX, {
      toValue: roleTab === 'OWNER' ? 0 : half,
      useNativeDriver: true,
      speed: 24,
      bounciness: 6,
    }).start();
  }, [pillX, roleTab, toggleWidth]);

  useEffect(() => {
    (async () => {
      const [pinData, sess, pairing] = await Promise.all([
        getOfflinePin(),
        getAuthSession(),
        getPairingConfig(),
      ]);
      if (pairing) {
        setPairingLabel(`${pairing.mode}: ${pairing.activeUrl}`);
        const lockedRole = ['OWNER', 'EMPLOYEE'].includes(String(pairing.pairedRole || '').toUpperCase())
          ? String(pairing.pairedRole).toUpperCase()
          : '';
        if (lockedRole) {
          setPairedRole(lockedRole);
          setRoleTab(lockedRole);
        }
      }
      if (pinData?.pin && sess?.token && (!pinData.userId || pinData.userId === sess.user?.id)) {
        setSavedPinData(pinData);
        setSavedSession(sess);
        setShowPinUnlock(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (showPinUnlock && pinInput.length === 4 && savedPinData) {
      if (pinInput === savedPinData.pin) {
        setPinError(false);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        runFullSync().catch(() => {});
        const trueRole = String(savedSession?.role || '').toUpperCase();
        router.replace(trueRole === 'OWNER' ? '/(owner)' : '/(employee)');
      } else {
        setPinError(true);
        setPinShakeKey((k) => k + 1);
        setTimeout(() => {
          setPinInput('');
          setPinError(false);
        }, 420);
      }
    }
  }, [pinInput, showPinUnlock, savedPinData, savedSession, router]);

  const completeLoginSession = async (data, fallbackDeviceId) => {
    const trueRole = String(data.user?.role || data.role || 'EMPLOYEE').toUpperCase();

    if (trueRole === 'SUPER_ADMIN') {
      Alert.alert('Desktop Only', 'Super Admin panel is available on CyclePro Desktop only.');
      return;
    }

    if (roleTab === 'OWNER' && trueRole !== 'OWNER') {
      Alert.alert(
        'Role Notice',
        `Server authenticated this account as ${trueRole}. Routing to Employee mode.`
      );
    }

    const session = {
      token: data.token,
      user: data.user,
      shop: data.shop,
      firm: data.firm,
      role: trueRole,
      deviceId: data.device_id || fallbackDeviceId,
    };
    await saveAuthSession(session);
    if (/^\d{4}$/.test(newPin)) {
      await saveOfflinePin(newPin, data.user?.id);
    }

    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    runFullSync().catch(() => {});
    router.replace(trueRole === 'OWNER' ? '/(owner)' : '/(employee)');
  };

  const pollApprovalOnce = async (pendingObj) => {
    const target = pendingObj || pendingApproval;
    if (!target?.pendingToken) return;
    setCheckingApproval(true);
    try {
      const res = await apiClient.post('/api/mobile/approval-status', {
        pending_token: target.pendingToken,
      });
      const st = res.data?.approval_status;
      if (st === 'APPROVED' && res.data?.token) {
        setPendingApproval(null);
        await completeLoginSession(res.data, target.deviceId);
      } else if (st === 'REJECTED') {
        setPendingApproval(null);
        Alert.alert('Request Rejected', res.data?.message || 'Shop Owner rejected this login request.');
      }
    } catch {
      // keep polling quietly while waiting
    } finally {
      setCheckingApproval(false);
    }
  };

  useEffect(() => {
    if (!pendingApproval?.pendingToken) return undefined;
    const timer = setInterval(() => {
      pollApprovalOnce(pendingApproval);
    }, 3000);
    return () => clearInterval(timer);
  }, [pendingApproval]);

  const handleOnlineLogin = async () => {
    if (!identifier.trim() || !password) {
      Alert.alert('Required', 'Enter mobile/username and password.');
      return;
    }
    setLoading(true);
    try {
      const pairing = await getPairingConfig();
      if (pairing?.lanUrl || pairing?.vpsUrl || pairing?.activeUrl) {
        try {
          const primary = pairing.mode === 'VPS' ? pairing.vpsUrl || pairing.activeUrl : pairing.lanUrl || pairing.activeUrl;
          const fallback = pairing.mode === 'VPS' ? pairing.lanUrl : pairing.vpsUrl;
          const resPing = await pingWithFallback(primary, fallback);
          setApiBaseUrl(resPing.activeUrl);
          if (resPing.activeUrl !== pairing.activeUrl) {
            await savePairingConfig({ ...pairing, activeUrl: resPing.activeUrl, mode: resPing.mode });
          }
        } catch {
          // Proceed with stored base URL; interceptor will report offline cleanly
        }
      }
      const deviceId = await getOrCreateDeviceId();
      const deviceName = `CyclePro Mobile (${Platform.OS}) - ${deviceId.slice(-6)}`;
      const res = await apiClient.post('/api/auth/login', {
        mobile: identifier.trim(),
        password,
        isMobile: true,
        deviceName,
      });
      const data = res.data;
      if (data?.pending_approval || data?.approval_status === 'PENDING') {
        setPendingApproval({
          pendingToken: data.pending_token,
          deviceId: data.device_id || deviceId,
          deviceName: data.device_name || deviceName,
          message:
            data.message ||
            'Ask Shop Owner to approve this device on CyclePro Desktop (Settings → Mobile App Pairing & Sync).',
        });
        return;
      }

      await completeLoginSession(data, deviceId);
    } catch (err) {
      Alert.alert('Login Failed', err.friendlyMessage || 'Could not log in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <StatusBar style="light" />
      <View style={styles.bgOrbTop} pointerEvents="none" />
      <View style={styles.bgOrbBottom} pointerEvents="none" />

      {pendingApproval ? (
        <View style={styles.pinModeContainer}>
          <FadeInView duration={240} distance={10} style={[styles.pinCard, SHADOW_LG]}>
            <ActivityIndicator size="large" color={COLORS.primary} />
            <Text style={[styles.welcomeBack, { marginTop: 14, textAlign: 'center' }]}>
              Waiting for Owner Approval
            </Text>
            <Text style={{ fontSize: 13, color: COLORS.textSecondary, textAlign: 'center', marginTop: 6 }}>
              {pendingApproval.deviceName}
            </Text>
            <Text style={{ fontSize: 13, color: COLORS.textSecondary, textAlign: 'center', marginTop: 10, lineHeight: 19 }}>
              {pendingApproval.message}
            </Text>
            <TouchableOpacity
              style={[styles.primaryBtn, { marginTop: 20, width: '100%' }]}
              disabled={checkingApproval}
              onPress={() => pollApprovalOnce(pendingApproval)}
            >
              <Text style={styles.primaryBtnText}>
                {checkingApproval ? 'Checking...' : 'Check Approval Status'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={{ marginTop: 14, padding: 8 }}
              onPress={() => setPendingApproval(null)}
            >
              <Text style={{ color: COLORS.danger || '#dc2626', fontWeight: '600', fontSize: 13 }}>
                Cancel &amp; Back to Login
              </Text>
            </TouchableOpacity>
          </FadeInView>
        </View>
      ) : showPinUnlock ? (
        <View style={styles.pinModeContainer}>
          <FadeInView duration={240} distance={8} style={styles.pinHeader}>
            <BrandLogo size={54} />
            <Text style={styles.pinBrandTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              CyclePro ERP
            </Text>
          </FadeInView>

          <FadeInView delay={60} duration={260} distance={12} style={[styles.pinCard, SHADOW_LG]}>
            <View style={styles.roleBadgePill}>
              <Ionicons name="shield-checkmark-outline" size={14} color={COLORS.teal} />
              <Text
                style={styles.roleBadgeText}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {String(savedSession?.role || 'USER').toUpperCase()} • {savedSession?.shop?.name || 'CyclePro'}
              </Text>
            </View>
            <Text
              style={styles.welcomeBack}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              Welcome back, {savedSession?.user?.full_name || 'User'}
            </Text>
            <PinPad
              value={pinInput}
              onChange={(v) => {
                setPinError(false);
                setPinInput(v);
              }}
              shakeKey={pinShakeKey}
              error={pinError}
              title={pinError ? 'Incorrect PIN — Try Again' : 'Enter 4-Digit Offline PIN'}
            />
            <TouchableOpacity
              style={styles.switchLink}
              onPress={() => {
                Alert.alert('Switch Account / Re-pair', 'Choose how you want to continue:', [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: 'Login with Password',
                    onPress: () => setShowPinUnlock(false),
                  },
                  {
                    text: 'Scan New QR / Re-pair',
                    style: 'destructive',
                    onPress: async () => {
                      await clearAuthSession();
                      await clearOfflinePin();
                      router.replace('/pairing');
                    },
                  },
                ]);
              }}
            >
              <Ionicons name="swap-horizontal-outline" size={16} color={COLORS.teal} />
              <Text style={styles.switchLinkText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Switch Account / Re-pair
              </Text>
            </TouchableOpacity>
          </FadeInView>
        </View>
      ) : (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <FadeInView duration={260} distance={10} style={styles.brandHeader}>
              <LogoHalo size={74}>
                <BrandLogo size={70} />
              </LogoHalo>
              <Text style={styles.brandTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                CyclePro ERP
              </Text>
              <Text style={styles.brandSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Companion Mobile • Tech Vision
              </Text>
              {pairingLabel ? (
                <View style={styles.pairingPill}>
                  <Ionicons name="link-outline" size={13} color={COLORS.tealLight} />
                  <Text
                    style={styles.pairingBadge}
                    numberOfLines={1}
                    ellipsizeMode="middle"
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {pairingLabel}
                  </Text>
                </View>
              ) : null}
            </FadeInView>

            <FadeInView delay={70} duration={280} distance={14} style={[styles.card, SHADOW_LG]}>
              {pairedRole ? (
                <View
                  style={[
                    styles.lockedRoleBanner,
                    pairedRole === 'EMPLOYEE'
                      ? { backgroundColor: COLORS.successBg, borderColor: COLORS.successBorder }
                      : { backgroundColor: COLORS.tealSoft, borderColor: COLORS.tealBorder },
                  ]}
                >
                  <Ionicons
                    name={pairedRole === 'EMPLOYEE' ? 'person-circle-outline' : 'briefcase-outline'}
                    size={18}
                    color={pairedRole === 'EMPLOYEE' ? COLORS.successText : COLORS.tealDark}
                  />
                  <Text
                    style={[
                      styles.lockedRoleText,
                      { color: pairedRole === 'EMPLOYEE' ? COLORS.successText : COLORS.tealDark },
                    ]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {pairedRole === 'EMPLOYEE'
                      ? 'Employee Paired Device — Staff Login Only'
                      : 'Owner Paired Device — Owner Login Only'}
                  </Text>
                </View>
              ) : (
                <View
                  style={styles.roleRow}
                  onLayout={(e) => setToggleWidth(e.nativeEvent.layout.width)}
                >
                  {toggleWidth > 0 ? (
                    <Animated.View
                      pointerEvents="none"
                      style={[
                        styles.roleSlider,
                        SHADOW_MD,
                        {
                          width: (toggleWidth - 8) / 2,
                          transform: [{ translateX: pillX }],
                        },
                      ]}
                    />
                  ) : null}
                  {[
                    { key: 'OWNER', label: 'OWNER', icon: 'briefcase' },
                    { key: 'EMPLOYEE', label: 'EMPLOYEE', icon: 'person' },
                  ].map((item) => {
                    const active = roleTab === item.key;
                    return (
                      <TouchableOpacity
                        key={item.key}
                        style={styles.roleTab}
                        onPress={() => {
                          Haptics.selectionAsync().catch(() => {});
                          setRoleTab(item.key);
                        }}
                        activeOpacity={0.85}
                      >
                        <Ionicons
                          name={active ? item.icon : `${item.icon}-outline`}
                          size={16}
                          color={active ? COLORS.white : COLORS.textSecondary}
                        />
                        <Text
                          style={[styles.roleText, active && styles.roleTextActive]}
                          allowFontScaling={false}
                        >
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Mobile / Username / Email
              </Text>
              <View style={styles.inputWrap}>
                <Ionicons name="person-outline" size={18} color={COLORS.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  placeholder="e.g. 9876543210"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Password
              </Text>
              <View style={styles.inputWrap}>
                <Ionicons name="lock-closed-outline" size={18} color={COLORS.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  placeholder="Enter password"
                  placeholderTextColor={COLORS.textMuted}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  style={styles.eyeBtn}
                >
                  <Ionicons
                    name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                    size={19}
                    color={COLORS.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Set 4-Digit Offline PIN (Optional)
              </Text>
              <View style={styles.inputWrap}>
                <Ionicons name="keypad-outline" size={18} color={COLORS.textSecondary} style={styles.inputIcon} />
                <TextInput
                  style={styles.input}
                  value={newPin}
                  onChangeText={(v) => setNewPin(v.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  placeholder="4 digits for offline unlock"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              <AnimatedPressable
                onPress={handleOnlineLogin}
                disabled={loading}
                style={[styles.loginBtn, loading && { opacity: 0.7 }]}
              >
                {loading ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <View style={styles.btnInner}>
                    <Text style={styles.loginBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      Login as {roleTab}
                    </Text>
                    <Ionicons name="arrow-forward-outline" size={18} color={COLORS.white} />
                  </View>
                )}
              </AnimatedPressable>

              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  OR FAST ACCESS
                </Text>
                <View style={styles.dividerLine} />
              </View>

              <AnimatedPressable
                onPress={() => router.push('/pairing')}
                style={styles.qrPairBtn}
              >
                <Ionicons name="qr-code-outline" size={18} color={COLORS.navy} />
                <Text style={styles.qrPairBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Pair via Desktop QR (No Password)
                </Text>
              </AnimatedPressable>
            </FadeInView>

            <FadeInView delay={150} duration={240}>
              <Text style={styles.footerNote} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Secure LAN • Cloud VPS • Offline Ready
              </Text>
            </FadeInView>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.navy },
  bgOrbTop: {
    position: 'absolute',
    top: -80,
    right: -70,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: 'rgba(13, 148, 136, 0.16)',
  },
  bgOrbBottom: {
    position: 'absolute',
    bottom: -90,
    left: -70,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: 'rgba(37, 99, 235, 0.12)',
  },
  pinModeContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.screenH,
    paddingVertical: SPACING.md,
  },
  pinHeader: {
    alignItems: 'center',
    marginBottom: SPACING.md,
    gap: SPACING.xs,
  },
  pinBrandTitle: { fontSize: 20, fontWeight: '800', color: COLORS.white },
  pinCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    paddingVertical: SPACING.xl,
    paddingHorizontal: SPACING.lg,
    alignItems: 'center',
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: SPACING.screenH,
    paddingVertical: SPACING.lg,
  },
  brandHeader: { alignItems: 'center', marginBottom: SPACING.lg },
  brandTitle: { fontSize: 26, fontWeight: '800', color: COLORS.white, letterSpacing: -0.3, marginTop: SPACING.xs },
  brandSub: { fontSize: 12.5, color: COLORS.textMuted, marginTop: 2, fontWeight: '500' },
  pairingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.sm,
    backgroundColor: 'rgba(13, 148, 136, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.35)',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 1,
    borderRadius: RADIUS.pill,
    maxWidth: '92%',
  },
  pairingBadge: { color: COLORS.tealLight, fontSize: 11, fontWeight: '700' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  roleBadgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs + 1,
    borderRadius: RADIUS.pill,
    marginBottom: SPACING.sm,
    maxWidth: '100%',
  },
  roleBadgeText: { fontSize: 11, fontWeight: '800', color: COLORS.tealDark },
  lockedRoleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    marginBottom: SPACING.lg,
  },
  lockedRoleText: { fontSize: 12, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
  roleRow: {
    flexDirection: 'row',
    position: 'relative',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    padding: 4,
    marginBottom: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  roleSlider: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.teal,
  },
  roleTab: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
    zIndex: 1,
  },
  roleText: { fontSize: 12.5, fontWeight: '800', color: COLORS.textSecondary, letterSpacing: 0.4 },
  roleTextActive: { color: COLORS.white },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
  },
  inputIcon: { marginRight: SPACING.sm },
  input: {
    flex: 1,
    minWidth: 0,
    paddingVertical: SPACING.sm,
    fontSize: 14.5,
    color: COLORS.textPrimary,
  },
  eyeBtn: { paddingLeft: SPACING.sm, minHeight: SPACING.touchMin, justifyContent: 'center' },
  loginBtn: {
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.xs,
  },
  btnInner: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  loginBtnText: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginVertical: SPACING.md + 2,
  },
  dividerLine: { flex: 1, height: 1, backgroundColor: COLORS.border },
  dividerText: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, letterSpacing: 0.6 },
  qrPairBtn: {
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: SPACING.touchMin,
    paddingHorizontal: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    backgroundColor: COLORS.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qrPairBtnText: { color: COLORS.navy, fontSize: 13, fontWeight: '700' },
  demoRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm + 2 },
  demoBtn: {
    flexDirection: 'row',
    gap: 6,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  demoBtnText: { color: COLORS.white, fontSize: 12.5, fontWeight: '700' },
  welcomeBack: { fontSize: 16.5, fontWeight: '800', color: COLORS.navy, marginBottom: SPACING.md, textAlign: 'center' },
  switchLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.md,
    paddingHorizontal: SPACING.lg,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.tealSoft,
    justifyContent: 'center',
  },
  switchLinkText: { color: COLORS.tealDark, fontSize: 12.5, fontWeight: '700' },
  footerNote: {
    textAlign: 'center',
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '600',
    marginTop: SPACING.lg,
    letterSpacing: 0.3,
  },
});
