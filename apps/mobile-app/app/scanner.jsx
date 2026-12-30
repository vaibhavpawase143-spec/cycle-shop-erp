import React, { useRef, useState } from 'react';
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
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { apiClient } from '../src/api/client';
import { listSpareParts } from '../src/api/spareParts';
import { findUnitByFrameLocal } from '../src/db/sqlite';
import { getAuthSession } from '../src/storage/secure';
import { extractFrameNumber, formatINR } from '../src/utils/format';
import { emitScannedUnit } from '../src/utils/scanBus';
import FrameCard from '../src/components/FrameCard';
import { AnimatedPressable, FadeInView, ScanLaser } from '../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../src/theme';

export default function ScannerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const params = useLocalSearchParams();
  const mode = String(params.mode || 'sale');
  const isSpareMode = mode === 'spare' || mode === 'spare-inspect';

  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [foundUnit, setFoundUnit] = useState(null);
  const [foundPart, setFoundPart] = useState(null);
  const [isOwner, setIsOwner] = useState(false);
  const [scanFeedback, setScanFeedback] = useState('idle'); // 'idle' | 'ok' | 'error'
  const lastScanTs = useRef(0);
  const shakeX = useRef(new Animated.Value(0)).current;
  const checkScale = useRef(new Animated.Value(0)).current;

  const cameraHeight = Math.min(280, Math.max(210, Math.round(height * 0.34)));
  const reticleWidth = Math.min(230, width - 80);
  const reticleHeight = Math.min(156, cameraHeight - 72);

  const triggerOkFeedback = () => {
    setScanFeedback('ok');
    checkScale.setValue(0.4);
    Animated.spring(checkScale, {
      toValue: 1,
      speed: 22,
      bounciness: 12,
      useNativeDriver: true,
    }).start();
    setTimeout(() => setScanFeedback('idle'), 950);
  };

  const triggerErrorFeedback = () => {
    setScanFeedback('error');
    shakeX.setValue(0);
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -10, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 10, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -7, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 7, duration: 50, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 0, duration: 45, useNativeDriver: true }),
    ]).start();
    setTimeout(() => setScanFeedback('idle'), 950);
  };

  const lookupFrame = async (rawCode) => {
    const frameNo = extractFrameNumber(rawCode);
    if (!frameNo) return;

    setLoading(true);
    try {
      const session = await getAuthSession();
      const ownerFlag = String(session?.role || '').toUpperCase() === 'OWNER';
      setIsOwner(ownerFlag);

      let unit = null;
      if (session?.isDemo) {
        unit = await findUnitByFrameLocal(rawCode, ownerFlag);
      } else {
        try {
          const res = await apiClient.get(`/api/stock/by-frame/${encodeURIComponent(rawCode)}`);
          unit = res.data?.unit || null;
        } catch (err) {
          if (err.isOffline || !err.response || err.response?.status === 404) {
            unit = await findUnitByFrameLocal(rawCode, ownerFlag);
          }
        }
      }

      if (!unit) {
        triggerErrorFeedback();
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert('Not Found', `No cycle found matching frame '${frameNo}'.`);
        setFoundUnit(null);
        return;
      }

      setFoundUnit(unit);
      const status = String(unit.status || '').toUpperCase();

      if (mode === 'sale') {
        if (status === 'SOLD' || status === 'SOLD_RETAIL' || status === 'SOLD_WHOLESALE') {
          triggerErrorFeedback();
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
          triggerErrorFeedback();
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          Alert.alert('Reserved', `Frame ${unit.frame_number} is reserved in an offline draft.`);
          return;
        }
        if (status === 'DAMAGED' || status === 'RETURNED') {
          triggerErrorFeedback();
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

      triggerOkFeedback();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } finally {
      setLoading(false);
    }
  };

  const lookupSparePart = async (rawCode) => {
    const clean = String(rawCode || '')
      .trim()
      .replace(/^SP:/i, '')
      .trim();
    if (!clean) return;

    setLoading(true);
    try {
      const session = await getAuthSession();
      setIsOwner(String(session?.role || '').toUpperCase() === 'OWNER');
      const rows = await listSpareParts(clean);
      const lo = clean.toLowerCase();
      const matched =
        rows.find((p) => String(p.sku || '').toLowerCase() === lo) ||
        rows.find((p) => String(p.alias || '').toLowerCase() === lo) ||
        rows[0] ||
        null;

      if (!matched) {
        triggerErrorFeedback();
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        Alert.alert('Not Found', `No spare part found matching '${clean}'.`);
        setFoundPart(null);
        return;
      }

      setFoundPart(matched);
      setFoundUnit(null);
      if (mode === 'spare' && Number(matched.stock_qty || 0) <= 0) {
        triggerErrorFeedback();
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        Alert.alert('Out of Stock', `${matched.name} (${matched.sku}) has 0 PC in stock.`);
        return;
      }

      triggerOkFeedback();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (err) {
      triggerErrorFeedback();
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      Alert.alert(
        'Spare Lookup Failed',
        err?.friendlyMessage || 'Connect to Wi-Fi LAN or Cloud VPS to scan spare parts.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBarcodeScanned = ({ data }) => {
    const now = Date.now();
    if (now - lastScanTs.current < 1200) return;
    lastScanTs.current = now;
    if (isSpareMode) lookupSparePart(data);
    else lookupFrame(data);
  };

  const handleUsePart = () => {
    if (!foundPart) return;
    if (emitScannedUnit(foundPart)) {
      router.back();
    } else {
      router.push({ pathname: '/sales-entry', params: { module: 'SPARE', partId: foundPart.id } });
    }
  };

  const handleUseUnit = () => {
    if (!foundUnit) return;
    if (emitScannedUnit(foundUnit)) {
      router.back();
    } else {
      router.push({ pathname: '/sales-entry', params: { frame: foundUnit.frame_number } });
    }
  };

  const cornerColor =
    scanFeedback === 'ok'
      ? COLORS.success
      : scanFeedback === 'error'
      ? COLORS.danger
      : COLORS.tealBright;

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.canvas }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style="light" />
      <View style={[styles.cameraBox, { height: cameraHeight }]}>
        {permission?.granted ? (
          <>
            <CameraView
              style={{ flex: 1 }}
              enableTorch={torch}
              barcodeScannerSettings={{ barcodeTypes: ['qr', 'code128', 'ean13'] }}
              onBarcodeScanned={handleBarcodeScanned}
            />
            <View style={styles.reticleWrap} pointerEvents="none">
              <Animated.View
                style={[
                  styles.reticleBox,
                  {
                    width: reticleWidth,
                    height: reticleHeight,
                    borderColor:
                      scanFeedback === 'error'
                        ? COLORS.danger
                        : scanFeedback === 'ok'
                        ? COLORS.success
                        : 'transparent',
                    backgroundColor:
                      scanFeedback === 'error'
                        ? 'rgba(220, 38, 38, 0.16)'
                        : scanFeedback === 'ok'
                        ? 'rgba(22, 163, 74, 0.16)'
                        : 'rgba(13, 148, 136, 0.06)',
                    transform: [{ translateX: shakeX }],
                  },
                ]}
              >
                <View style={[styles.corner, styles.cornerTL, { borderColor: cornerColor }]} />
                <View style={[styles.corner, styles.cornerTR, { borderColor: cornerColor }]} />
                <View style={[styles.corner, styles.cornerBL, { borderColor: cornerColor }]} />
                <View style={[styles.corner, styles.cornerBR, { borderColor: cornerColor }]} />

                {scanFeedback === 'idle' ? (
                  <ScanLaser height={reticleHeight - 14} color={COLORS.tealBright} />
                ) : null}

                {scanFeedback === 'ok' ? (
                  <Animated.View
                    style={[styles.feedbackBadge, { transform: [{ scale: checkScale }] }]}
                  >
                    <Ionicons name="checkmark-circle" size={44} color={COLORS.success} />
                  </Animated.View>
                ) : null}

                {scanFeedback === 'error' ? (
                  <View style={styles.feedbackBadge}>
                    <Ionicons name="close-circle" size={44} color={COLORS.danger} />
                  </View>
                ) : null}
              </Animated.View>

              <View style={styles.reticlePill}>
                <Ionicons name="qr-code-outline" size={14} color={COLORS.tealLight} />
                <Text style={styles.reticleLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {scanFeedback === 'ok'
                    ? isSpareMode
                      ? 'Spare Part Matched!'
                      : 'Frame Matched!'
                    : scanFeedback === 'error'
                    ? 'Blocked / Not Found'
                    : isSpareMode
                    ? 'Spare SKU QR / Barcode • 1.2s debounce'
                    : 'QR / Barcode • 1.2s auto-debounce'}
                </Text>
              </View>
            </View>
          </>
        ) : (
          <View style={styles.permBox}>
            <View style={styles.permIcon}>
              <Ionicons name="camera-outline" size={30} color={COLORS.tealLight} />
            </View>
            <Text style={styles.permText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Camera permission needed for QR &amp; Barcode scanning
            </Text>
            <AnimatedPressable style={styles.permBtn} onPress={requestPermission}>
              <Text style={styles.permBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Grant Camera Access
              </Text>
            </AnimatedPressable>
          </View>
        )}

        <TouchableOpacity
          style={[styles.torchBtn, torch && styles.torchBtnOn]}
          onPress={() => {
            Haptics.selectionAsync().catch(() => {});
            setTorch((t) => !t);
          }}
          activeOpacity={0.85}
        >
          <Ionicons
            name={torch ? 'flashlight' : 'flashlight-outline'}
            size={18}
            color={torch ? COLORS.navy : COLORS.white}
          />
          <Text
            style={[styles.torchText, torch && { color: COLORS.navy }]}
            allowFontScaling={false}
          >
            {torch ? 'ON' : 'Torch'}
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: Math.max(insets.bottom + 20, 24) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.searchCard, SHADOW]}>
          <View style={styles.labelRow}>
            <Ionicons name="keypad-outline" size={16} color={COLORS.teal} />
            <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {isSpareMode
                ? 'Manual Spare Part Lookup (SKU / Name / Alias)'
                : 'Manual Frame Lookup (Full or Last 4-5 Digits)'}
            </Text>
          </View>
          <View style={styles.searchRow}>
            <View style={styles.inputWrap}>
              <Ionicons name="barcode-outline" size={18} color={COLORS.textSecondary} />
              <TextInput
                style={styles.input}
                value={manualQuery}
                onChangeText={setManualQuery}
                placeholder={isSpareMode ? 'e.g. SP-PED-01 or Pedal' : 'e.g. 4821 or CYC:FR-4821'}
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="characters"
                returnKeyType="search"
                onSubmitEditing={() => (isSpareMode ? lookupSparePart(manualQuery) : lookupFrame(manualQuery))}
              />
              {manualQuery.length > 0 ? (
                <TouchableOpacity onPress={() => setManualQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <AnimatedPressable
              style={styles.searchBtn}
              onPress={() => (isSpareMode ? lookupSparePart(manualQuery) : lookupFrame(manualQuery))}
            >
              <Ionicons name="search-outline" size={18} color={COLORS.white} />
              <Text style={styles.searchBtnText} allowFontScaling={false}>
                Find
              </Text>
            </AnimatedPressable>
          </View>
        </View>

        {loading ? (
          <View style={styles.loadingWrap}>
            <ActivityIndicator size="large" color={COLORS.teal} />
            <Text style={styles.loadingText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {isSpareMode ? 'Looking up spare part…' : 'Looking up frame…'}
            </Text>
          </View>
        ) : null}

        {isSpareMode && foundPart ? (
          <FadeInView duration={220} distance={10} style={{ marginTop: SPACING.md }}>
            <View style={[styles.searchCard, SHADOW, { gap: SPACING.sm }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACING.sm }}>
                <View style={{ width: 38, height: 38, borderRadius: RADIUS.md, backgroundColor: COLORS.tealSoft, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="construct-outline" size={19} color={COLORS.teal} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.navy }} numberOfLines={1}>
                    {foundPart.name}
                  </Text>
                  <Text style={{ fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' }} numberOfLines={1}>
                    {foundPart.sku} • {foundPart.unit_code} • HSN {foundPart.hsn_code || '8714'}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.canvas }}>
                <View>
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted }}>SELLING PRICE</Text>
                  <Text style={{ fontSize: 16, fontWeight: '900', color: COLORS.navy }}>{formatINR(foundPart.selling_price)}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted }}>IN STOCK</Text>
                  <Text style={{ fontSize: 16, fontWeight: '900', color: Number(foundPart.stock_qty || 0) > 0 ? COLORS.successText : COLORS.danger }}>
                    {foundPart.stock_qty} PC
                  </Text>
                </View>
              </View>
              {mode === 'spare-inspect' || Number(foundPart.stock_qty || 0) > 0 ? (
                <AnimatedPressable style={[styles.searchBtn, { width: '100%' }]} onPress={handleUsePart}>
                  <Ionicons name={mode === 'spare-inspect' ? 'checkmark-circle-outline' : 'cart-outline'} size={18} color={COLORS.white} />
                  <Text style={styles.searchBtnText}>
                    {mode === 'spare-inspect' ? 'Use This Part' : 'Add to Bill / Cart'}
                  </Text>
                </AnimatedPressable>
              ) : null}
            </View>
          </FadeInView>
        ) : foundUnit ? (
          <FadeInView duration={220} distance={10} style={{ marginTop: SPACING.md }}>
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
          </FadeInView>
        ) : (
          <FadeInView delay={80} style={styles.tipBox}>
            <Ionicons name="information-circle-outline" size={18} color={COLORS.teal} />
            <Text style={styles.tipText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {isSpareMode
                ? 'Scan Spare Part SKU QR/Barcode (or SP:<SKU>). Requires live Wi-Fi LAN or Cloud VPS connection.'
                : 'Works online (live server) and offline (SQLite cache). E-Cycle scans automatically pull battery, charger & motor serials.'}
            </Text>
          </FadeInView>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  cameraBox: { backgroundColor: COLORS.navyDeep, position: 'relative' },
  reticleWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reticleBox: {
    position: 'relative',
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  feedbackBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  corner: { position: 'absolute', width: 24, height: 24 },
  cornerTL: { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 12 },
  cornerTR: { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 12 },
  cornerBL: { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 12 },
  cornerBR: { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 12 },
  reticlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.md,
    backgroundColor: 'rgba(15, 43, 70, 0.88)',
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  reticleLabel: { color: COLORS.white, fontSize: 11, fontWeight: '700' },
  permBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.lg },
  permIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  permText: { color: COLORS.white, textAlign: 'center', marginBottom: SPACING.md, fontSize: 13 },
  permBtn: {
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.lg,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
  },
  permBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
  torchBtn: {
    position: 'absolute',
    right: SPACING.md,
    top: SPACING.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 43, 70, 0.88)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADIUS.pill,
  },
  torchBtnOn: { backgroundColor: COLORS.warningBg, borderColor: COLORS.warning },
  torchText: { color: COLORS.white, fontWeight: '800', fontSize: 12 },
  body: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.lg },
  searchCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, flexShrink: 1 },
  searchRow: { flexDirection: 'row', gap: SPACING.sm },
  inputWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
  },
  input: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  searchBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
  loadingWrap: { alignItems: 'center', paddingVertical: SPACING.xl, gap: SPACING.sm },
  loadingText: { fontSize: 12.5, fontWeight: '600', color: COLORS.textSecondary },
  tipBox: {
    marginTop: SPACING.md,
    flexDirection: 'row',
    gap: SPACING.sm,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    alignItems: 'flex-start',
  },
  tipText: { flex: 1, fontSize: 12, color: COLORS.navyMid, lineHeight: 17 },
});
