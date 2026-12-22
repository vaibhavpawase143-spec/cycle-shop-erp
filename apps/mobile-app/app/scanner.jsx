import React, { useRef, useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { apiClient } from '../src/api/client';
import { findUnitByFrameLocal } from '../src/db/sqlite';
import { getAuthSession } from '../src/storage/secure';
import { extractFrameNumber } from '../src/utils/format';
import { emitScannedUnit } from '../src/utils/scanBus';
import FrameCard from '../src/components/FrameCard';
import { COLORS } from '../src/theme';

export default function ScannerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const mode = String(params.mode || 'sale'); // 'sale' | 'inspect' | 'return'

  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [foundUnit, setFoundUnit] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const lastScanTs = useRef(0);

  const lookupFrame = async (rawCode) => {
    const frameNo = extractFrameNumber(rawCode);
    if (!frameNo) return;

    setLoading(true);
    try {
      const session = await getAuthSession();
      const ownerFlag = String(session?.role || '').toUpperCase() === 'OWNER';
      setIsOwner(ownerFlag);

      let unit = null;
      try {
        const res = await apiClient.get(`/api/stock/by-frame/${encodeURIComponent(rawCode)}`);
        unit = res.data?.unit || null;
      } catch (err) {
        // Offline or network error -> SQLite fallback
        if (err.isOffline || !err.response) {
          unit = await findUnitByFrameLocal(rawCode, ownerFlag);
        } else if (err.response?.status === 404) {
          unit = await findUnitByFrameLocal(rawCode, ownerFlag);
        }
      }

      if (!unit) {
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert('Not Found', `No cycle found matching frame '${frameNo}'.`);
        setFoundUnit(null);
        return;
      }

      setFoundUnit(unit);
      const status = String(unit.status || '').toUpperCase();

      if (mode === 'sale') {
        if (status === 'SOLD' || status === 'SOLD_RETAIL' || status === 'SOLD_WHOLESALE') {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          Alert.alert(
            'Already SOLD (Blocked)',
            `Frame ${unit.frame_number} was already sold${
              unit.sold_invoice_no ? ` on Bill ${unit.sold_invoice_no}` : ''
            }. Cannot add to cart.`
          );
          return;
        }
        if (status === 'RESERVED') {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          Alert.alert('Reserved', `Frame ${unit.frame_number} is reserved in an offline draft.`);
          return;
        }
        if (status === 'DAMAGED' || status === 'RETURNED') {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          if (!ownerFlag) {
            Alert.alert(
              'Owner Approval Required',
              `Frame ${unit.frame_number} is marked ${status}. Only Owner can approve selling this unit.`
            );
            return;
          }
          Alert.alert(
            `${status} Unit Warning`,
            `Frame ${unit.frame_number} is ${status}. Approve as Owner to add to cart?`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Owner Approve & Add',
                onPress: () => {
                  emitScannedUnit(unit);
                  router.back();
                },
              },
            ]
          );
          return;
        }
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setLoading(false);
    }
  };

  const handleBarcodeScanned = ({ data }) => {
    const now = Date.now();
    // Strict 1.2s debounce
    if (now - lastScanTs.current < 1200) return;
    lastScanTs.current = now;
    lookupFrame(data);
  };

  const handleUseUnit = () => {
    if (!foundUnit) return;
    if (emitScannedUnit(foundUnit)) {
      router.back();
    } else {
      router.push({ pathname: '/sales-entry', params: { frame: foundUnit.frame_number } });
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <View style={styles.cameraBox}>
        {permission?.granted ? (
          <>
            <CameraView
              style={{ flex: 1 }}
              enableTorch={torch}
              barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128', 'ean13'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
            <View style={styles.reticleWrap} pointerEvents="none">
              <View style={styles.reticleBox} />
              <Text style={styles.reticleLabel}>Scan Cycle QR or Frame Barcode</Text>
            </View>
          </>
        ) : (
          <View style={styles.permBox}>
            <Text style={styles.permText}>Camera permission needed for QR / Barcode scanning</Text>
            <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
              <Text style={styles.permBtnText}>Grant Camera Access</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity style={styles.torchBtn} onPress={() => setTorch((t) => !t)}>
          <Text style={styles.torchText}>{torch ? '🔦 Torch ON' : '🔦 Torch OFF'}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.label}>Manual Frame Fallback (Full or Last 4-5 Digits)</Text>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.input}
            value={manualQuery}
            onChangeText={setManualQuery}
            placeholder="e.g. 4821 or CYC:FR-4821"
            autoCapitalize="characters"
            returnKeyType="search"
            onSubmitEditing={() => lookupFrame(manualQuery)}
          />
          <TouchableOpacity style={styles.searchBtn} onPress={() => lookupFrame(manualQuery)}>
            <Text style={styles.searchBtnText}>Find</Text>
          </TouchableOpacity>
        </View>

        {loading ? <ActivityIndicator size="large" color={COLORS.teal} style={{ marginTop: 16 }} /> : null}

        {foundUnit ? (
          <View style={{ marginTop: 12 }}>
            <FrameCard
              unit={foundUnit}
              isOwner={isOwner}
              actionLabel={
                mode === 'inspect'
                  ? undefined
                  : mode === 'return'
                  ? 'Select for Return / Exchange'
                  : ['AVAILABLE', 'IN_STOCK'].includes(String(foundUnit.status || '').toUpperCase())
                  ? 'Add to Bill / Cart'
                  : undefined
              }
              onPress={
                mode === 'inspect'
                  ? undefined
                  : mode === 'return' || ['AVAILABLE', 'IN_STOCK'].includes(String(foundUnit.status || '').toUpperCase())
                  ? handleUseUnit
                  : undefined
              }
            />
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  cameraBox: { height: 260, backgroundColor: '#0f172a', position: 'relative' },
  reticleWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleBox: {
    width: 190,
    height: 150,
    borderWidth: 2.5,
    borderColor: '#5eead4',
    borderRadius: 14,
    backgroundColor: 'rgba(13, 148, 136, 0.06)',
  },
  reticleLabel: {
    marginTop: 10,
    color: '#fff',
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: 'rgba(15, 43, 70, 0.78)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  permText: { color: '#fff', textAlign: 'center', marginBottom: 12 },
  permBtn: { backgroundColor: COLORS.teal, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  permBtnText: { color: '#fff', fontWeight: '700' },
  torchBtn: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    backgroundColor: 'rgba(15, 43, 70, 0.85)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  torchText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  body: { padding: 16 },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: {
    flex: 1,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  searchBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 18,
    borderRadius: 10,
    justifyContent: 'center',
  },
  searchBtnText: { color: '#fff', fontWeight: '700' },
});
