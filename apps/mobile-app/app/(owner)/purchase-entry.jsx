import React, { useEffect, useState } from 'react';
import {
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
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { apiClient } from '../../src/api/client';
import { listCachedSuppliers, listCachedVariants } from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../../src/db/syncQueue';
import { runFullSync } from '../../src/sync/syncEngine';
import { setScanCallback } from '../../src/utils/scanBus';
import { COLORS, SHADOW } from '../../src/theme';

export default function PurchaseEntryScreen() {
  const router = useRouter();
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
      const [vars, cachedSups] = await Promise.all([listCachedVariants(), listCachedSuppliers()]);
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

      await enqueueSyncTx({
        txType: 'PURCHASE',
        localRefNo: generateLocalRef('DRAFT-PUR'),
        payload,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const syncRes = await runFullSync().catch(() => ({ ok: false }));
      Alert.alert(
        'Purchase Inward Saved',
        syncRes?.ok
          ? 'Synced to CyclePro Desktop (cycle_units marked AVAILABLE).'
          : 'Saved offline in PENDING_SYNC queue.',
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Supplier & Invoice (Owner Only)</Text>
        {suppliers.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            {suppliers.slice(0, 8).map((s) => (
              <TouchableOpacity
                key={s.id}
                style={[styles.chip, selectedSupplierId === s.id && styles.chipActive]}
                onPress={() => {
                  setSelectedSupplierId(s.id);
                  setSupplierName(s.name);
                }}
              >
                <Text style={[styles.chipText, selectedSupplierId === s.id && { color: '#fff' }]}>
                  {s.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        ) : (
          <TextInput
            style={styles.input}
            value={supplierName}
            onChangeText={setSupplierName}
            placeholder="Supplier Name"
          />
        )}

        <TextInput
          style={styles.input}
          value={invoiceNumber}
          onChangeText={setInvoiceNumber}
          placeholder="Supplier Invoice No. (e.g. SUP-2026-01)"
        />
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Model / Variant & Serials</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
          {variants.slice(0, 10).map((v) => (
            <TouchableOpacity
              key={v.id}
              style={[styles.chip, selectedVariant?.id === v.id && styles.chipActive]}
              onPress={() => setSelectedVariant(v)}
            >
              <Text style={[styles.chipText, selectedVariant?.id === v.id && { color: '#fff' }]}>
                {v.brand_name} {v.model_name} ({v.size || v.color || v.sku})
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1, marginBottom: 0 }]}
            value={frameNumber}
            onChangeText={setFrameNumber}
            placeholder="Frame Number *"
            autoCapitalize="characters"
          />
          <TouchableOpacity style={styles.scanBtn} onPress={handleScanFrame}>
            <Text style={styles.scanText}>📷</Text>
          </TouchableOpacity>
        </View>

        <TextInput
          style={[styles.input, { marginTop: 8 }]}
          value={batteryNo}
          onChangeText={setBatteryNo}
          placeholder="E-Cycle Battery No. (optional)"
        />
        <TextInput
          style={styles.input}
          value={chargerNo}
          onChangeText={setChargerNo}
          placeholder="E-Cycle Charger No. (optional)"
        />
        <TextInput
          style={styles.input}
          value={motorNo}
          onChangeText={setMotorNo}
          placeholder="E-Cycle Motor No. (optional)"
        />
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Qty, Cost & POD</Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Invoiced Qty</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={invoicedQty}
              onChangeText={setInvoicedQty}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Received Qty</Text>
            <TextInput
              style={styles.input}
              keyboardType="numeric"
              value={receivedQty}
              onChangeText={setReceivedQty}
            />
          </View>
        </View>

        {isShortReceived ? (
          <View style={styles.shortBanner}>
            <Text style={styles.shortText}>
              ⚠ Short Received: {Number(invoicedQty || 0) - Number(receivedQty || 0)} unit(s) short
            </Text>
          </View>
        ) : null}

        <Text style={styles.label}>Purchase Rate (₹)</Text>
        <TextInput
          style={styles.input}
          keyboardType="numeric"
          value={unitPrice}
          onChangeText={setUnitPrice}
          placeholder="0.00"
        />

        <TextInput
          style={styles.input}
          value={landingNotes}
          onChangeText={setLandingNotes}
          placeholder="Landing cost notes (freight, fitting, lock/bell)"
        />

        <TextInput
          style={styles.input}
          value={podRef}
          onChangeText={setPodRef}
          placeholder="POD / LR / Photo reference (optional)"
        />

        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.7 }]}
          onPress={handleSavePurchase}
          disabled={saving}
        >
          <Text style={styles.saveText}>{saving ? 'Saving...' : 'Save Stock Inward'}</Text>
        </TouchableOpacity>
      </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 32 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.navy, marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 9,
    marginBottom: 8,
    backgroundColor: '#fff',
  },
  chip: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    marginRight: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  row: { flexDirection: 'row', gap: 8 },
  scanBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 16, borderRadius: 8, justifyContent: 'center' },
  scanText: { color: '#fff', fontSize: 16 },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.navy, marginBottom: 4 },
  shortBanner: {
    backgroundColor: COLORS.warningBg,
    padding: 8,
    borderRadius: 8,
    marginBottom: 8,
  },
  shortText: { color: COLORS.warning, fontWeight: '800', fontSize: 12 },
  saveBtn: { backgroundColor: COLORS.teal, paddingVertical: 14, borderRadius: 10, alignItems: 'center', marginTop: 6 },
  saveText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
