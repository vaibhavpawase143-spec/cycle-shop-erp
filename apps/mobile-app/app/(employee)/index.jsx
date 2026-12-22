import React, { useCallback, useState } from 'react';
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
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  findUnitByFrameLocal,
  listCachedCustomers,
  reserveLocalUnit,
  saveLocalDraftInvoice,
} from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef, getPendingSyncCount } from '../../src/db/syncQueue';
import { getConnectionStatus, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import { setScanCallback } from '../../src/utils/scanBus';
import { formatINR } from '../../src/utils/format';
import SyncBanner from '../../src/components/SyncBanner';
import { COLORS, SHADOW } from '../../src/theme';

const MAX_DISCOUNT_PCT = 10;

export default function EmployeeQuickBillScreen() {
  const router = useRouter();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const [frameQuery, setFrameQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [payMode, setPayMode] = useState('CASH');
  const [discountPct, setDiscountPct] = useState('0');
  const [session, setSession] = useState(null);

  const loadState = useCallback(async () => {
    const [status, pending, custs, sess] = await Promise.all([
      getConnectionStatus(),
      getPendingSyncCount(),
      listCachedCustomers(''),
      getAuthSession(),
    ]);
    setConn(status);
    setPendingCount(pending);
    setCustomers(custs);
    setSession(sess);
    if (!selectedCustomer) {
      const walkin = custs.find((c) => c.is_walkin) || custs[0] || null;
      if (walkin) setSelectedCustomer(walkin);
    }
  }, [selectedCustomer]);

  useFocusEffect(
    useCallback(() => {
      loadState();
    }, [loadState])
  );

  const addUnit = (unit) => {
    if (!unit) return;
    setCart((prev) => {
      if (prev.some((x) => x.frame_number === unit.frame_number)) {
        Alert.alert('Duplicate', `Frame ${unit.frame_number} is already in cart.`);
        return prev;
      }
      return [...prev, unit];
    });
  };

  const handleScan = () => {
    setScanCallback((u) => addUnit(u));
    router.push({ pathname: '/scanner', params: { mode: 'sale' } });
  };

  const handleManualAdd = async () => {
    if (!frameQuery.trim()) return;
    const u = await findUnitByFrameLocal(frameQuery.trim(), false);
    if (!u) {
      Alert.alert('Not Found', `Frame '${frameQuery.trim()}' not found locally.`);
      return;
    }
    if (!['AVAILABLE', 'IN_STOCK'].includes(String(u.status || '').toUpperCase())) {
      Alert.alert('Unavailable', `Frame ${u.frame_number} is ${u.status}.`);
      return;
    }
    addUnit(u);
    setFrameQuery('');
  };

  const subtotal = cart.reduce((s, u) => s + Number(u.selling_price || u.mrp || 0), 0);
  const cappedPct = Math.min(MAX_DISCOUNT_PCT, Math.max(0, Number(discountPct || 0)));
  const discountAmt = Math.round((subtotal * cappedPct) / 100);
  const taxable = Math.max(0, subtotal - discountAmt);
  const gstAmt = Math.round(taxable * 0.12); // Locked 12% GST
  const grandTotal = taxable + gstAmt;

  const handleCreateQuickBill = async () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Scan or add at least one cycle.');
      return;
    }
    if (payMode === 'UDHAARI' && (!selectedCustomer || selectedCustomer.is_walkin)) {
      Alert.alert('Customer Required', 'Select a named customer for Udhaari.');
      return;
    }

    const paidAmount = payMode === 'UDHAARI' || payMode === 'DRAFT' ? 0 : grandTotal;
    const balanceAmount = grandTotal - paidAmount;
    const localRefNo = generateLocalRef('DRAFT');

    await enqueueSyncTx({
      txType: 'SALE',
      localRefNo,
      payload: {
        invoice_type: 'RETAIL',
        billing_mode: 'GST',
        customer_id: selectedCustomer?.id || null,
        is_walkin: !selectedCustomer || Boolean(selectedCustomer.is_walkin),
        discount_type: 'PERCENT',
        discount_value: cappedPct,
        items: cart.map((u) => ({
          cycle_unit_id: u.id,
          frame_number: u.frame_number,
          variant_id: u.variant_id,
          hsn_code: u.hsn_code || '87120010',
          selling_price: Number(u.selling_price || u.mrp || 0),
          gst_rate: Number(u.gst_rate || 12),
        })),
        payments: paidAmount > 0 ? [{ mode: payMode === 'UPI' ? 'UPI' : 'CASH', amount: paidAmount }] : [],
        split_payments: {
          cash: payMode === 'CASH' ? paidAmount : 0,
          upi: payMode === 'UPI' ? paidAmount : 0,
          bank: 0,
          card: 0,
        },
        paid_amount: paidAmount,
        grand_total: grandTotal,
        notes: `Employee Quick Bill ${localRefNo}`,
      },
    });

    await saveLocalDraftInvoice({
      id: Crypto.randomUUID(),
      local_ref_no: localRefNo,
      grand_total: grandTotal,
      paid_amount: paidAmount,
      balance_amount: balanceAmount,
      customer_name: selectedCustomer?.name || 'Walk-in',
      created_by: session?.user?.id || '',
      staff_name: session?.user?.full_name || '',
    });

    for (const u of cart) {
      await reserveLocalUnit(u.frame_number);
    }

    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCart([]);
    setDiscountPct('0');
    const syncRes = await runFullSync().catch(() => ({ ok: false }));
    await loadState();
    Alert.alert(
      'Bill Saved',
      syncRes?.ok ? 'Synced with desktop server.' : `Saved offline as ${localRefNo}.`
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <SyncBanner
        online={conn.online}
        label={conn.label}
        lastSynced={conn.lastSynced}
        pendingCount={pendingCount}
        syncing={syncing}
        onPressSync={async () => {
          setSyncing(true);
          await runFullSync();
          await loadState();
          setSyncing(false);
        }}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={[styles.card, SHADOW]}>
          <View style={styles.rowBetween}>
            <Text style={styles.title}>Scan or Add Cycle</Text>
            <TouchableOpacity style={styles.scanBtn} onPress={handleScan}>
              <Text style={styles.scanText}>📷 Scan QR</Text>
            </TouchableOpacity>
          </View>

          <View style={[styles.rowBetween, { gap: 8, marginTop: 10 }]}>
            <TextInput
              style={[styles.input, { flex: 1 }]}
              value={frameQuery}
              onChangeText={setFrameQuery}
              placeholder="Last 4 digits or frame no."
              autoCapitalize="characters"
            />
            <TouchableOpacity style={styles.addBtn} onPress={handleManualAdd}>
              <Text style={styles.addText}>Add</Text>
            </TouchableOpacity>
          </View>

          {cart.map((u) => (
            <View key={u.frame_number} style={styles.cartRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cartName}>
                  {u.brand_name} {u.model_name}
                </Text>
                <Text style={styles.cartMeta}>
                  {u.frame_number} • HSN {u.hsn_code || '87120010'} (Locked)
                </Text>
              </View>
              <Text style={styles.cartPrice}>{formatINR(u.selling_price || u.mrp)}</Text>
              <TouchableOpacity
                onPress={() => setCart((p) => p.filter((x) => x.frame_number !== u.frame_number))}
                style={{ marginLeft: 10 }}
              >
                <Text style={{ color: COLORS.danger, fontWeight: '800' }}>✕</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>

        <View style={[styles.card, SHADOW]}>
          <Text style={styles.title}>Customer & Payment Mode</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 8 }}>
            {customers.slice(0, 8).map((c) => (
              <TouchableOpacity
                key={c.id}
                style={[styles.chip, selectedCustomer?.id === c.id && styles.chipActive]}
                onPress={() => setSelectedCustomer(c)}
              >
                <Text style={[styles.chipText, selectedCustomer?.id === c.id && { color: '#fff' }]}>
                  {c.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <View style={styles.modeRow}>
            {['CASH', 'UPI', 'UDHAARI', 'DRAFT'].map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.modeTab, payMode === m && styles.modeTabActive]}
                onPress={() => setPayMode(m)}
              >
                <Text style={[styles.modeText, payMode === m && { color: '#fff' }]}>{m}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={[styles.rowBetween, { marginTop: 12 }]}>
            <Text style={styles.label}>Discount % (Capped at {MAX_DISCOUNT_PCT}%)</Text>
            <TextInput
              style={[styles.input, { width: 80, textAlign: 'right' }]}
              keyboardType="numeric"
              value={discountPct}
              onChangeText={(v) => {
                if (Number(v) > MAX_DISCOUNT_PCT) {
                  Alert.alert('Discount Cap', `Max staff discount is ${MAX_DISCOUNT_PCT}%.`);
                  setDiscountPct(String(MAX_DISCOUNT_PCT));
                } else {
                  setDiscountPct(v);
                }
              }}
            />
          </View>

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total (incl. Locked 12% GST)</Text>
            <Text style={styles.totalVal}>{formatINR(grandTotal)}</Text>
          </View>

          <TouchableOpacity style={styles.submitBtn} onPress={handleCreateQuickBill}>
            <Text style={styles.submitText}>Save Quick Bill</Text>
          </TouchableOpacity>

          <View style={styles.linkRow}>
            <TouchableOpacity onPress={() => router.push('/sales-entry')}>
              <Text style={styles.linkText}>Full Split-Payment Bill →</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.push('/return-exchange')}>
              <Text style={styles.linkText}>Return / Exchange →</Text>
            </TouchableOpacity>
          </View>
        </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 28 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  scanBtn: { backgroundColor: COLORS.teal, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  scanText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: '#fff',
  },
  addBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  addText: { color: '#fff', fontWeight: '700' },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  cartName: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  cartMeta: { fontSize: 11, color: COLORS.textMuted },
  cartPrice: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  chip: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    marginRight: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  modeRow: { flexDirection: 'row', gap: 6, marginTop: 6 },
  modeTab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8, backgroundColor: COLORS.surface },
  modeTabActive: { backgroundColor: COLORS.navy },
  modeText: { fontSize: 11, fontWeight: '800', color: COLORS.navy },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  totalLabel: { fontSize: 14, fontWeight: '700', color: COLORS.navy },
  totalVal: { fontSize: 18, fontWeight: '900', color: COLORS.teal },
  submitBtn: { backgroundColor: COLORS.teal, paddingVertical: 14, borderRadius: 10, alignItems: 'center', marginTop: 12 },
  submitText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
  linkText: { color: COLORS.teal, fontWeight: '700', fontSize: 12 },
});
