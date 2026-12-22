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
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { apiClient } from '../src/api/client';
import {
  getAuthSession,
  getOfflinePin,
  getOrCreateDeviceId,
  getPairingConfig,
  saveAuthSession,
  saveOfflinePin,
} from '../src/storage/secure';
import { runFullSync } from '../src/sync/syncEngine';
import BrandLogo from '../src/components/BrandLogo';
import PinPad from '../src/components/PinPad';
import { COLORS, SHADOW } from '../src/theme';

export default function LoginScreen() {
  const router = useRouter();
  const [roleTab, setRoleTab] = useState('OWNER');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinInput, setPinInput] = useState('');
  const [showPinUnlock, setShowPinUnlock] = useState(false);
  const [savedPinData, setSavedPinData] = useState(null);
  const [savedSession, setSavedSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [pairingLabel, setPairingLabel] = useState('');

  useEffect(() => {
    (async () => {
      const [pinData, sess, pairing] = await Promise.all([
        getOfflinePin(),
        getAuthSession(),
        getPairingConfig(),
      ]);
      if (pairing) {
        setPairingLabel(`${pairing.mode}: ${pairing.activeUrl}`);
      }
      if (pinData?.pin && sess?.token) {
        setSavedPinData(pinData);
        setSavedSession(sess);
        setShowPinUnlock(true);
      }
    })();
  }, []);

  useEffect(() => {
    if (showPinUnlock && pinInput.length === 4 && savedPinData) {
      if (pinInput === savedPinData.pin) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        const trueRole = String(savedSession?.role || '').toUpperCase();
        router.replace(trueRole === 'OWNER' ? '/(owner)' : '/(employee)');
      } else {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert('Wrong PIN', 'Incorrect 4-digit offline PIN.');
        setPinInput('');
      }
    }
  }, [pinInput, showPinUnlock, savedPinData, savedSession, router]);

  const handleOnlineLogin = async () => {
    if (!identifier.trim() || !password) {
      Alert.alert('Required', 'Enter mobile/username and password.');
      return;
    }
    setLoading(true);
    try {
      const pairing = await getPairingConfig();
      if (!pairing?.activeUrl) {
        Alert.alert('Server Not Paired', 'Please connect to Desktop LAN or Cloud VPS first.', [
          { text: 'Go to Pairing', onPress: () => router.replace('/pairing') },
        ]);
        return;
      }
      const deviceId = await getOrCreateDeviceId();
      const trimmedId = identifier.trim();
      const res = await apiClient.post('/api/auth/login', {
        identifier: trimmedId,
        mobile: trimmedId,
        email: trimmedId.includes('@') ? trimmedId.toLowerCase() : undefined,
        password,
        deviceName: `CyclePro Mobile (${Platform.OS}) - ${deviceId.slice(-6)}`,
      });
      const data = res.data;
      const trueRole = String(data.user?.role || data.role || 'EMPLOYEE').toUpperCase();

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
        deviceId,
      };
      await saveAuthSession(session);
      if (/^\d{4}$/.test(newPin)) {
        await saveOfflinePin(newPin, data.user?.id);
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      runFullSync().catch(() => {});
      router.replace(trueRole === 'OWNER' ? '/(owner)' : '/(employee)');
    } catch (err) {
      Alert.alert('Login Failed', err.friendlyMessage || 'Could not log in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.navy }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.brandHeader}>
            <BrandLogo size={82} style={{ marginBottom: 12 }} />
            <Text style={styles.brandTitle}>CyclePro ERP</Text>
            <Text style={styles.brandSub}>Companion Mobile • Tech Vision</Text>
            {pairingLabel ? (
              <View style={styles.pairingPill}>
                <Text style={styles.pairingBadge} numberOfLines={1}>{pairingLabel}</Text>
              </View>
            ) : null}
          </View>

          <View style={[styles.card, SHADOW]}>
            {showPinUnlock ? (
              <View style={{ alignItems: 'center' }}>
                <View style={styles.roleBadgePill}>
                  <Text style={styles.roleBadgeText}>
                    {String(savedSession?.role || 'USER').toUpperCase()} • {savedSession?.shop?.name || 'CyclePro'}
                  </Text>
                </View>
                <Text style={styles.welcomeBack}>
                  Welcome back, {savedSession?.user?.full_name || 'User'}
                </Text>
                <PinPad value={pinInput} onChange={setPinInput} />
                <TouchableOpacity
                  style={styles.switchLink}
                  onPress={() => setShowPinUnlock(false)}
                >
                  <Text style={styles.switchLinkText}>Use Password / Switch Account</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <View style={styles.roleRow}>
                  {['OWNER', 'EMPLOYEE'].map((tab) => (
                    <TouchableOpacity
                      key={tab}
                      style={[styles.roleTab, roleTab === tab && styles.roleTabActive]}
                      onPress={() => setRoleTab(tab)}
                    >
                      <Text style={[styles.roleText, roleTab === tab && styles.roleTextActive]}>
                        {tab}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <Text style={styles.label}>Mobile / Username / Email</Text>
                <TextInput
                  style={styles.input}
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  placeholder="e.g. 9876543210"
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.label}>Password</Text>
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="Enter password"
                  placeholderTextColor="#94a3b8"
                />

                <Text style={styles.label}>Set 4-Digit Offline PIN (Optional)</Text>
                <TextInput
                  style={styles.input}
                  value={newPin}
                  onChangeText={(v) => setNewPin(v.replace(/\D/g, '').slice(0, 4))}
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={4}
                  placeholder="4 digits for fast offline unlock"
                  placeholderTextColor="#94a3b8"
                />

                <TouchableOpacity
                  style={[styles.loginBtn, loading && { opacity: 0.7 }]}
                  onPress={handleOnlineLogin}
                  disabled={loading}
                >
                  {loading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <Text style={styles.loginBtnText}>Login as {roleTab}</Text>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.switchLink}
                  onPress={() => router.push('/pairing')}
                >
                  <Text style={styles.switchLinkText}>Change PC IP / Cloud VPS URL</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, justifyContent: 'center', padding: 18, paddingBottom: 30 },
  brandHeader: { alignItems: 'center', marginBottom: 20 },
  brandTitle: { fontSize: 26, fontWeight: '900', color: '#fff', letterSpacing: 0.5 },
  brandSub: { fontSize: 13, color: '#94a3b8', marginTop: 3 },
  pairingPill: {
    marginTop: 10,
    backgroundColor: 'rgba(13, 148, 136, 0.25)',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
    maxWidth: '90%',
  },
  pairingBadge: {
    color: '#5eead4',
    fontSize: 11,
    fontWeight: '700',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 18,
    padding: 18,
  },
  roleBadgePill: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 8,
  },
  roleBadgeText: { fontSize: 11, fontWeight: '800', color: COLORS.teal },
  roleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    padding: 4,
    marginBottom: 16,
  },
  roleTab: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: 8 },
  roleTabActive: { backgroundColor: COLORS.navy },
  roleText: { fontSize: 13, fontWeight: '800', color: COLORS.textMuted },
  roleTextActive: { color: '#fff' },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: COLORS.text,
    marginBottom: 12,
    backgroundColor: '#fff',
  },
  loginBtn: {
    backgroundColor: COLORS.teal,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  loginBtnText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  welcomeBack: { fontSize: 17, fontWeight: '800', color: COLORS.navy, marginBottom: 14 },
  switchLink: { marginTop: 14, paddingVertical: 6, alignItems: 'center' },
  switchLinkText: { color: COLORS.teal, fontSize: 13, fontWeight: '700' },
});
