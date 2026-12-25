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
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { apiClient } from '../src/api/client';
import { findUnitByFrameLocal, getCachedShopProfile } from '../src/db/sqlite';
import BillPreviewModal from '../src/printing/BillPreviewModal';
import { enqueueSyncTx, generateLocalRef } from '../src/db/syncQueue';
import { runFullSync } from '../src/sync/syncEngine';
import { getAuthSession } from '../src/storage/secure';
import { setScanCallback } from '../src/utils/scanBus';
import { formatINR } from '../src/utils/format';
import StatusBadge from '../src/components/StatusBadge';
import ModuleSwitch from '../src/components/ModuleSwitch';
import SparePartsReturnPanel from '../src/components/spareParts/SparePartsReturnPanel';
import { AnimatedPressable, FadeInView } from '../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../src/theme';

export default function ReturnExchangeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [retModule, setRetModule] = useState('CYCLES'); // 'CYCLES' | 'SPARE'
  const [isOwner, setIsOwner] = useState(false);
  const [shopProfile, setShopProfile] = useState(null);
  const [returnReceipt, setReturnReceipt] = useState(null);
  const [frameNo, setFrameNo] = useState('');

  useEffect(() => {
    Promise.all([getAuthSession(), getCachedShopProfile()]).then(([sess, sp]) => {
      setIsOwner(String(sess?.role || '').toUpperCase() === 'OWNER');
      setShopProfile(sp);
    });
  }, []);
  const [unit, setUnit] = useState(null);
  const [returnType, setReturnType] = useState('EXCHANGE');
  const [condition, setCondition] = useState('GOOD');
  const [refundAmount, setRefundAmount] = useState('0');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const lookupSoldFrame = async (raw) => {
    const clean = String(raw || frameNo).trim();
    if (!clean) return;
    const sess = await getAuthSession();
    let found = null;
    if (sess?.isDemo) {
      found = await findUnitByFrameLocal(clean, false);
    } else {
      try {
        const res = await apiClient.get(`/api/stock/by-frame/${encodeURIComponent(clean)}`);
        found = res.data?.unit || null;
      } catch {
        found = await findUnitByFrameLocal(clean, false);
      }
    }
    if (!found) {
      Alert.alert('Not Found', `Frame '${clean}' not found.`);
      return;
    }
    setUnit(found);
    setFrameNo(found.frame_number);
    setRefundAmount(String(found.selling_price || found.mrp || 0));
  };

  const handleScan = () => {
    setScanCallback((u) => {
      setUnit(u);
      setFrameNo(u.frame_number);
      setRefundAmount(String(u.selling_price || u.mrp || 0));
    });
    router.push({ pathname: '/scanner', params: { mode: 'return' } });
  };

  const handleSubmit = async () => {
    if (!unit) {
      Alert.alert('Required', 'Look up or scan a sold cycle frame first.');
      return;
    }
    if (!reason.trim()) {
      Alert.alert('Required', 'Please enter a return/exchange reason.');
      return;
    }

    setSaving(true);
    try {
      const localRefNo = generateLocalRef('DRAFT-RET');
      await enqueueSyncTx({
        txType: 'RETURN',
        localRefNo,
        payload: {
          frame_number: unit.frame_number,
          cycle_unit_id: unit.id,
          original_invoice_id: unit.sold_invoice_id || null,
          return_type: returnType,
          condition,
          refund_amount: Number(refundAmount || 0),
          reason: reason.trim(),
        },
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const res = await runFullSync().catch(() => ({ ok: false }));
      const amt = Number(refundAmount || 0);
      setReturnReceipt({
        invoiceNo: localRefNo,
        invoiceDate: new Date().toISOString(),
        docType: 'RETURN',
        isReturn: true,
        isOfflineDraft: !res?.ok,
        invoiceType: returnType,
        billingMode: 'NON_GST',
        shopName: shopProfile?.name || 'CyclePro Shop',
        customerName: `Return (${returnType.replace('_', ' ')})`,
        items: [
          {
            brand_name: unit.brand_name || '',
            model_name: unit.model_name || 'Cycle',
            frame_number: unit.frame_number,
            battery_no: unit.battery_no || '',
            motor_no: unit.motor_no || '',
            charger_no: unit.charger_no || '',
            qty: 1,
            selling_price: amt,
            gst_rate: 0,
            gst_amount: 0,
            line_total: amt,
          },
        ],
        subtotal: amt,
        grandTotal: amt,
        paidAmount: returnType === 'REFUND' ? amt : 0,
        balanceAmount: returnType === 'CREDIT_NOTE' ? amt : 0,
        paymentMode: `${returnType} • ${condition}`,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, paddingBottom: SPACING.xs }}>
        <ModuleSwitch value={retModule} onChange={setRetModule} />
      </View>

      {retModule === 'SPARE' ? (
        <SparePartsReturnPanel isOwner={isOwner} />
      ) : (
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="search-outline" size={18} color={COLORS.teal} />
            <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Lookup Sold Cycle Frame
            </Text>
          </View>
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1, minWidth: 0 }]}
              value={frameNo}
              onChangeText={setFrameNo}
              placeholder="Frame number"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="characters"
            />
            <AnimatedPressable style={styles.findBtn} onPress={() => lookupSoldFrame(frameNo)}>
              <Text style={styles.btnText} allowFontScaling={false}>
                Find
              </Text>
            </AnimatedPressable>
            <AnimatedPressable style={[styles.findBtn, { backgroundColor: COLORS.teal }]} onPress={handleScan}>
              <Ionicons name="qr-code-outline" size={20} color={COLORS.white} />
            </AnimatedPressable>
          </View>

          {unit ? (
            <FadeInView duration={220} style={styles.unitBox}>
              <View style={styles.unitTop}>
                <Text
                  style={styles.unitName}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {unit.brand_name} {unit.model_name}
                </Text>
                <StatusBadge status={unit.status} />
              </View>
              <Text style={styles.unitMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Frame: {unit.frame_number} • Price: {formatINR(unit.selling_price || unit.mrp)}
                {unit.sold_invoice_no ? ` • Bill: ${unit.sold_invoice_no}` : ''}
              </Text>
            </FadeInView>
          ) : null}
        </FadeInView>

        <FadeInView delay={60} duration={220} style={[styles.card, SHADOW]}>
          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Return Type
          </Text>
          <View style={styles.toggleRow}>
            {['EXCHANGE', 'REFUND', 'CREDIT_NOTE'].map((t) => {
              const active = returnType === t;
              return (
                <TouchableOpacity
                  key={t}
                  style={[styles.tab, active && styles.tabActive]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setReturnType(t);
                  }}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                    allowFontScaling={false}
                  >
                    {t.replace('_', ' ')}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { marginTop: SPACING.md }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Condition
          </Text>
          <View style={styles.toggleRow}>
            {['GOOD', 'DAMAGED'].map((c) => {
              const active = condition === c;
              return (
                <TouchableOpacity
                  key={c}
                  style={[
                    styles.tab,
                    active && { backgroundColor: c === 'DAMAGED' ? COLORS.danger : COLORS.success },
                  ]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setCondition(c);
                  }}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                    allowFontScaling={false}
                  >
                    {c}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={[styles.label, { marginTop: SPACING.md }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Refund / Credit Amount (INR)
          </Text>
          <TextInput
            style={[styles.input, styles.tabular, { fontSize: 16 }]}
            keyboardType="numeric"
            value={refundAmount}
            onChangeText={setRefundAmount}
          />

          <Text style={[styles.label, { marginTop: SPACING.md }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Reason
          </Text>
          <TextInput
            style={[styles.input, { minHeight: 84, textAlignVertical: 'top', paddingVertical: SPACING.sm + 2 }]}
            multiline
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Size upgrade, gear issue, frame exchange"
            placeholderTextColor={COLORS.textMuted}
          />

          <AnimatedPressable
            style={[styles.submitBtn, saving && { opacity: 0.7 }]}
            onPress={handleSubmit}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Ionicons name="return-up-back-outline" size={19} color={COLORS.white} />
                <Text style={styles.submitText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Submit Return / Exchange
                </Text>
              </>
            )}
          </AnimatedPressable>
        </FadeInView>
      </ScrollView>
      )}
      <BillPreviewModal
        visible={Boolean(returnReceipt)}
        onClose={() => {
          setReturnReceipt(null);
          router.back();
        }}
        billData={returnReceipt}
        shopProfile={shopProfile}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, gap: SPACING.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm + 2 },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  row: { flexDirection: 'row', gap: SPACING.sm },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  tabular: { fontVariant: ['tabular-nums'], fontWeight: '800' },
  findBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: COLORS.white, fontWeight: '800', fontSize: 13 },
  unitBox: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
  },
  unitTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  unitName: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '800', color: COLORS.navy },
  unitMeta: { fontSize: 12, color: COLORS.textSecondary, marginTop: SPACING.xs },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tab: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.sm },
  tabActive: { backgroundColor: COLORS.navy },
  tabText: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary },
  tabTextActive: { color: COLORS.white },
  submitBtn: {
    flexDirection: 'row',
    gap: SPACING.sm,
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.lg,
  },
  submitText: { color: COLORS.white, fontWeight: '800', fontSize: 14.5 },
});
