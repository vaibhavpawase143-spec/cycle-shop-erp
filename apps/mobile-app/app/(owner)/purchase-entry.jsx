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
import { apiClient } from '../../src/api/client';
import { listCachedSuppliers, listCachedVariants } from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../../src/db/syncQueue';
import { runFullSync } from '../../src/sync/syncEngine';
import { setScanCallback } from '../../src/utils/scanBus';
import { getAuthSession } from '../../src/storage/secure';
import ModuleSwitch from '../../src/components/ModuleSwitch';
import SparePartsGrnPanel from '../../src/components/spareParts/SparePartsGrnPanel';
import { AnimatedPressable, FadeInView } from '../../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../../src/theme';

export default function PurchaseEntryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [purModule, setPurModule] = useState('CYCLES'); // 'CYCLES' | 'SPARE'
  const [isOwner, setIsOwner] = useState(false);
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplierId, setSelectedSupplierId] = useState(null);
  const [supplierName, setSupplierName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [variants, setVariants] = useState([]);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [frameNumber, setFrameNumber] = useState('');
  const [batteryNo, setBatteryNo] = useState('');
  const [chargerNo, setChargerNo] = useState('');
  const [motorNo, setMotorNo] = useState('');
  const [invoicedQty, setInvoicedQty] = useState('1');
  const [receivedQty, setReceivedQty] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [landingNotes, setLandingNotes] = useState('');
  const [podRef, setPodRef] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [vars, cachedSups, sess] = await Promise.all([listCachedVariants(), listCachedSuppliers(), getAuthSession()]);
      setIsOwner(String(sess?.role || '').toUpperCase() === 'OWNER');
      setVariants(vars);
      if (vars[0]) setSelectedVariant(vars[0]);
      if (cachedSups.length > 0) {
        setSuppliers(cachedSups);
        setSelectedSupplierId(cachedSups[0].id);
        setSupplierName(cachedSups[0].name);
      }
      try {
        const res = await apiClient.get('/api/purchases/meta');
        const sups = res.data?.suppliers || [];
        if (sups.length > 0) {
          setSuppliers(sups);
          setSelectedSupplierId(sups[0].id);
          setSupplierName(sups[0].name);
        }
      } catch {
        // Offline fallback uses cachedSups
      }
    })();
  }, []);

  const isShortReceived = Number(receivedQty || 0) < Number(invoicedQty || 0);

  const handleScanFrame = () => {
    setScanCallback((u) => {
      if (u?.frame_number) setFrameNumber(u.frame_number);
    });
    router.push({ pathname: '/scanner', params: { mode: 'inspect' } });
  };

  const handleSavePurchase = async () => {
    if (!invoiceNumber.trim() || !selectedVariant || !frameNumber.trim()) {
      Alert.alert('Required', 'Supplier invoice no, variant, and frame number are required.');
      return;
    }

    setSaving(true);
    try {
      const qtyRec = Math.max(1, Number(receivedQty || 1));
      const price = Number(unitPrice || 0);
      const payload = {
        supplier_id: selectedSupplierId,
        supplier_name: supplierName.trim() || 'Supplier',
        invoice_number: invoiceNumber.trim(),
        purchase_date: new Date().toISOString().slice(0, 10),
        gst_mode: 'REGULAR',
        notes: [landingNotes.trim(), podRef ? `POD: ${podRef}` : '', isShortReceived ? 'SHORT_RECEIVED' : '']
          .filter(Boolean)
          .join(' | '),
        items: [
          {
            variant_id: selectedVariant.id,
            quantity: qtyRec,
            invoiced_qty: Number(invoicedQty || qtyRec),
            received_qty: qtyRec,
            pack_qty: 1,
            pack_unit: 'NOS',
            purchase_rate: price,
            list_price: price,
            unit_price: price,
            gst_rate: Number(selectedVariant.default_gst_rate || 12),
            units: [
              {
                frame_number: frameNumber.trim(),
                battery_no: batteryNo.trim() || null,
                charger_no: chargerNo.trim() || null,
                motor_no: motorNo.trim() || null,
                purchase_price: price,
                mrp: Number(selectedVariant.mrp || price),
                selling_price: Number(selectedVariant.mrp || price),
              },
            ],
          },
        ],
      };

      const queued = await enqueueSyncTx({
        txType: 'PURCHASE',
        localRefNo: generateLocalRef('DRAFT-PUR'),
        payload,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const syncRes = await runFullSync().catch((err) => ({ ok: false, error: err?.message || 'Sync error' }));
      const matchingFail = (syncRes?.failedItems || []).find((f) => f.client_tx_id === queued.client_tx_id);

      if (matchingFail) {
        Alert.alert(
          'Purchase Import Failed',
          `Server rejected ${queued.local_ref_no}:\n\n${matchingFail.error}\n\nFix the issue and retry from Sync Queue.`,
          [{ text: 'OK' }]
        );
      } else if (!syncRes?.ok) {
        Alert.alert(
          'Saved Offline (Not Yet Synced)',
          `Queued as ${queued.local_ref_no}.\n\nReason: ${syncRes?.error || 'Server unreachable'}` ,
          [{ text: 'OK', onPress: () => router.back() }]
        );
      } else if (syncRes?.failedCount > 0) {
        Alert.alert(
          'Purchase Saved with Sync Warning',
          `Queued as ${queued.local_ref_no}. Other queue error: ${syncRes.error || 'Some items failed to sync.'}`,
          [{ text: 'OK', onPress: () => router.back() }]
        );
      } else {
        Alert.alert(
          'Purchase Inward Saved',
          'Synced to CyclePro Desktop (cycle_units marked AVAILABLE).',
          [{ text: 'OK', onPress: () => router.back() }]
        );
      }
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
        <ModuleSwitch
          value={purModule}
          onChange={setPurModule}
          secondLabel="Spare Parts GRN"
          secondIcon="cube-outline"
        />
      </View>

      {purModule === 'SPARE' ? (
        <SparePartsGrnPanel isOwner={isOwner} />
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
            <Ionicons name="business-outline" size={18} color={COLORS.teal} />
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Supplier &amp; Invoice (Owner Only)
            </Text>
          </View>
          {suppliers.length > 0 ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm + 2 }}>
              {suppliers.slice(0, 8).map((s) => {
                const active = selectedSupplierId === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setSelectedSupplierId(s.id);
                      setSupplierName(s.name);
                    }}
                  >
                    <Text
                      style={[styles.chipText, active && { color: COLORS.white }]}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {s.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <TextInput
              style={styles.input}
              value={supplierName}
              onChangeText={setSupplierName}
              placeholder="Supplier Name"
              placeholderTextColor={COLORS.textMuted}
            />
          )}

          <TextInput
            style={styles.input}
            value={invoiceNumber}
            onChangeText={setInvoiceNumber}
            placeholder="Supplier Invoice No. (e.g. SUP-2026-01)"
            placeholderTextColor={COLORS.textMuted}
          />
        </FadeInView>

        <FadeInView delay={50} duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="bicycle-outline" size={18} color={COLORS.teal} />
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Model / Variant &amp; Serials
            </Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm + 2 }}>
            {variants.slice(0, 10).map((v) => {
              const active = selectedVariant?.id === v.id;
              return (
                <TouchableOpacity
                  key={v.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedVariant(v)}
                >
                  <Text
                    style={[styles.chipText, active && { color: COLORS.white }]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {v.brand_name} {v.model_name} ({v.size || v.color || v.sku})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 1, minWidth: 0, marginBottom: 0 }]}
              value={frameNumber}
              onChangeText={setFrameNumber}
              placeholder="Frame Number *"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="characters"
            />
            <AnimatedPressable style={styles.scanBtn} onPress={handleScanFrame}>
              <Ionicons name="qr-code-outline" size={20} color={COLORS.white} />
            </AnimatedPressable>
          </View>

          <TextInput
            style={[styles.input, { marginTop: SPACING.sm + 2 }]}
            value={batteryNo}
            onChangeText={setBatteryNo}
            placeholder="E-Cycle Battery No. (optional)"
            placeholderTextColor={COLORS.textMuted}
          />
          <TextInput
            style={styles.input}
            value={chargerNo}
            onChangeText={setChargerNo}
            placeholder="E-Cycle Charger No. (optional)"
            placeholderTextColor={COLORS.textMuted}
          />
          <TextInput
            style={styles.input}
            value={motorNo}
            onChangeText={setMotorNo}
            placeholder="E-Cycle Motor No. (optional)"
            placeholderTextColor={COLORS.textMuted}
          />
        </FadeInView>

        <FadeInView delay={100} duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="calculator-outline" size={18} color={COLORS.teal} />
            <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Qty, Cost &amp; POD
            </Text>
          </View>
          <View style={styles.row}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Invoiced Qty
              </Text>
              <TextInput
                style={[styles.input, styles.tabular]}
                keyboardType="numeric"
                value={invoicedQty}
                onChangeText={setInvoicedQty}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Received Qty
              </Text>
              <TextInput
                style={[styles.input, styles.tabular]}
                keyboardType="numeric"
                value={receivedQty}
                onChangeText={setReceivedQty}
              />
            </View>
          </View>

          {isShortReceived ? (
            <View style={styles.shortBanner}>
              <Ionicons name="alert-circle-outline" size={18} color={COLORS.warningText} />
              <Text style={styles.shortText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Short Received: {Number(invoicedQty || 0) - Number(receivedQty || 0)} unit(s) short
              </Text>
            </View>
          ) : null}

          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Purchase Rate (INR)
          </Text>
          <TextInput
            style={[styles.input, styles.tabular]}
            keyboardType="numeric"
            value={unitPrice}
            onChangeText={setUnitPrice}
            placeholder="0.00"
            placeholderTextColor={COLORS.textMuted}
          />

          <TextInput
            style={styles.input}
            value={landingNotes}
            onChangeText={setLandingNotes}
            placeholder="Landing cost notes (freight, fitting, lock/bell)"
            placeholderTextColor={COLORS.textMuted}
          />

          <TextInput
            style={styles.input}
            value={podRef}
            onChangeText={setPodRef}
            placeholder="POD / LR / Photo reference (optional)"
            placeholderTextColor={COLORS.textMuted}
          />

          <AnimatedPressable
            style={[styles.saveBtn, saving && { opacity: 0.7 }]}
            onPress={handleSavePurchase}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Ionicons name="add-circle-outline" size={19} color={COLORS.white} />
                <Text style={styles.saveText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Save Stock Inward
                </Text>
              </>
            )}
          </AnimatedPressable>
        </FadeInView>
      </ScrollView>
      )}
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
  secHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  sectionTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    marginBottom: SPACING.sm,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 14,
    color: COLORS.textPrimary,
  },
  tabular: { fontVariant: ['tabular-nums'], fontWeight: '700' },
  chip: {
    backgroundColor: COLORS.canvas,
    paddingHorizontal: SPACING.md,
    minHeight: 38,
    justifyContent: 'center',
    borderRadius: RADIUS.pill,
    marginRight: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.navyMid },
  row: { flexDirection: 'row', gap: SPACING.sm },
  scanBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 11.5, fontWeight: '700', color: COLORS.navy, marginBottom: SPACING.xs },
  shortBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    marginBottom: SPACING.sm,
  },
  shortText: { flex: 1, color: COLORS.warningText, fontWeight: '700', fontSize: 12 },
  saveBtn: {
    flexDirection: 'row',
    gap: SPACING.sm,
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: SPACING.xs,
  },
  saveText: { color: COLORS.white, fontWeight: '800', fontSize: 15 },
});
