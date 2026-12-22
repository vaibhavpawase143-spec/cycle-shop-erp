import React, { useEffect, useMemo, useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  findUnitByFrameLocal,
  listCachedCustomers,
  reserveLocalUnit,
  saveLocalDraftInvoice,
} from '../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../src/db/syncQueue';
import { runFullSync } from '../src/sync/syncEngine';
import { getAuthSession } from '../src/storage/secure';
import { setScanCallback } from '../src/utils/scanBus';
import { formatINR, shareReceiptPdf, shareReceiptWhatsApp } from '../src/utils/format';
import SplitPaymentBox from '../src/components/SplitPaymentBox';
import { COLORS, SHADOW } from '../src/theme';

const MAX_EMPLOYEE_DISCOUNT_PCT = 10;

export default function SalesEntryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();

  const [session, setSession] = useState(null);
  const [invoiceType, setInvoiceType] = useState('RETAIL');
  const [billingMode, setBillingMode] = useState('GST');
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [cart, setCart] = useState([]);
  const [frameInput, setFrameInput] = useState('');
  const [discountPct, setDiscountPct] = useState('0');
  const [pay, setPay] = useState({ cash: '0', upi: '0', bank: '0' });
  const [savedReceipt, setSavedReceipt] = useState(null);
  const [saving, setSaving] = useState(false);

  const isOwner = String(session?.role || '').toUpperCase() === 'OWNER';

  useEffect(() => {
    (async () => {
      const [sess, custList] = await Promise.all([getAuthSession(), listCachedCustomers('')]);
      setSession(sess);
      setCustomers(custList);
      const walkin = custList.find((c) => c.is_walkin) || null;
      if (walkin) setSelectedCustomer(walkin);

      if (params.frame) {
        const u = await findUnitByFrameLocal(String(params.frame), String(sess?.role || '').toUpperCase() === 'OWNER');
        if (u && ['AVAILABLE', 'IN_STOCK'].includes(String(u.status || '').toUpperCase())) {
          setCart([u]);
          setPay({ cash: String(u.selling_price || u.mrp || 0), upi: '0', bank: '0' });
        }
      }
    })();
  }, [params.frame]);

  const addUnitToCart = (unit) => {
    if (!unit) return;
    setCart((prev) => {
      if (prev.some((x) => x.frame_number === unit.frame_number)) {
        Alert.alert('Duplicate Blocked', `Frame ${unit.frame_number} is already in this bill.`);
        return prev;
      }
      const next = [...prev, unit];
      const nextTotal = next.reduce((s, it) => s + Number(it.selling_price || it.mrp || 0), 0);
      setPay({ cash: String(Math.round(nextTotal)), upi: '0', bank: '0' });
      return next;
    });
  };

  const handleOpenScanner = () => {
    setScanCallback((unit) => {
      addUnitToCart(unit);
    });
    router.push({ pathname: '/scanner', params: { mode: 'sale' } });
  };

  const handleManualAdd = async () => {
    if (!frameInput.trim()) return;
    const u = await findUnitByFrameLocal(frameInput.trim(), isOwner);
    if (!u) {
      Alert.alert('Not Found', `Frame '${frameInput.trim()}' not found in local stock.`);
      return;
    }
    const st = String(u.status || '').toUpperCase();
    if (!['AVAILABLE', 'IN_STOCK'].includes(st)) {
      Alert.alert('Unavailable', `Frame ${u.frame_number} is ${st}.`);
      return;
    }
    addUnitToCart(u);
    setFrameInput('');
  };

  const totals = useMemo(() => {
    const subtotal = cart.reduce((s, it) => s + Number(it.selling_price || it.mrp || 0), 0);
    let pct = Math.max(0, Number(discountPct || 0));
    if (!isOwner && pct > MAX_EMPLOYEE_DISCOUNT_PCT) {
      pct = MAX_EMPLOYEE_DISCOUNT_PCT;
    }
    const discountAmount = Math.round((subtotal * pct) / 100);
    const taxable = Math.max(0, subtotal - discountAmount);
    const gstAmount = billingMode === 'GST' ? Math.round(taxable * 0.12) : 0;
    const grandTotal = taxable + gstAmount;
    const paidAmount = Number(pay.cash || 0) + Number(pay.upi || 0) + Number(pay.bank || 0);
    const balanceAmount = Math.max(0, grandTotal - paidAmount);
    return { subtotal, discountAmount, gstAmount, grandTotal, paidAmount, balanceAmount };
  }, [cart, discountPct, billingMode, pay, isOwner]);

  const handleDiscountChange = (val) => {
    const num = Number(val || 0);
    if (!isOwner && num > MAX_EMPLOYEE_DISCOUNT_PCT) {
      Alert.alert('Discount Cap', `Employee max discount is capped at ${MAX_EMPLOYEE_DISCOUNT_PCT}%.`);
      setDiscountPct(String(MAX_EMPLOYEE_DISCOUNT_PCT));
      return;
    }
    setDiscountPct(val);
  };

  const handleSaveBill = async () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Scan or add at least one cycle unit.');
      return;
    }
    if (totals.balanceAmount > 0 && (!selectedCustomer || selectedCustomer.is_walkin)) {
      Alert.alert('Customer Required', 'Select a named customer for Udhaari / partial payment.');
      return;
    }

    setSaving(true);
    try {
      const localRefNo = generateLocalRef('DRAFT');
      const payments = [];
      if (Number(pay.cash) > 0) payments.push({ mode: 'CASH', amount: Number(pay.cash) });
      if (Number(pay.upi) > 0) payments.push({ mode: 'UPI', amount: Number(pay.upi) });
      if (Number(pay.bank) > 0) payments.push({ mode: 'BANK_TRANSFER', amount: Number(pay.bank) });

      const payload = {
        invoice_type: invoiceType,
        billing_mode: billingMode,
        customer_id: selectedCustomer?.id || null,
        is_walkin: !selectedCustomer || Boolean(selectedCustomer.is_walkin),
        discount_type: 'PERCENT',
        discount_value: Number(discountPct || 0),
        items: cart.map((u) => ({
          cycle_unit_id: u.id,
          frame_number: u.frame_number,
          variant_id: u.variant_id,
          hsn_code: u.hsn_code || '87120010',
          selling_price: Number(u.selling_price || u.mrp || 0),
          gst_rate: billingMode === 'GST' ? Number(u.gst_rate || 12) : 0,
        })),
        payments,
        split_payments: {
          cash: Number(pay.cash || 0),
          upi: Number(pay.upi || 0),
          bank: Number(pay.bank || 0),
          card: 0,
        },
        paid_amount: totals.paidAmount,
        grand_total: totals.grandTotal,
        notes: `Mobile ${localRefNo}`,
      };

      await enqueueSyncTx({ txType: 'SALE', payload, localRefNo });
      await saveLocalDraftInvoice({
        id: Crypto.randomUUID(),
        local_ref_no: localRefNo,
        invoice_type: invoiceType,
        billing_mode: billingMode,
        grand_total: totals.grandTotal,
        paid_amount: totals.paidAmount,
        balance_amount: totals.balanceAmount,
        customer_name: selectedCustomer?.name || 'Walk-in Customer',
        created_by: session?.user?.id || '',
        staff_name: session?.user?.full_name || '',
      });

      for (const u of cart) {
        await reserveLocalUnit(u.frame_number);
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const syncRes = await runFullSync().catch(() => ({ ok: false }));
      const finalNo = syncRes?.ok ? 'Synced (INV assigned)' : localRefNo;

      setSavedReceipt({
        invoiceNo: finalNo,
        shopName: session?.shop?.name || 'CyclePro Shop',
        customerName: selectedCustomer?.name || 'Walk-in Customer',
        phone: selectedCustomer?.whatsapp_no || selectedCustomer?.phone || '',
        items: cart,
        grandTotal: totals.grandTotal,
        paidAmount: totals.paidAmount,
        balanceAmount: totals.balanceAmount,
        gstTotal: totals.gstAmount,
        paymentMode: payments.map((p) => p.mode).join('+') || 'DUE',
      });
    } finally {
      setSaving(false);
    }
  };

  if (savedReceipt) {
    return (
      <ScrollView contentContainerStyle={styles.container}>
        <View style={[styles.card, SHADOW, { alignItems: 'center' }]}>
          <Text style={styles.successTitle}>✅ Bill Saved</Text>
          <Text style={styles.receiptNo}>{savedReceipt.invoiceNo}</Text>
          <Text style={styles.receiptMeta}>
            Total: {formatINR(savedReceipt.grandTotal)} • Paid: {formatINR(savedReceipt.paidAmount)}
          </Text>

          <TouchableOpacity
            style={[styles.primaryBtn, { width: '100%', backgroundColor: '#16a34a' }]}
            onPress={() => shareReceiptWhatsApp(savedReceipt)}
          >
            <Text style={styles.primaryBtnText}>Share Receipt on WhatsApp</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.primaryBtn, { width: '100%', backgroundColor: COLORS.navy, marginTop: 10 }]}
            onPress={() => shareReceiptPdf(savedReceipt)}
          >
            <Text style={styles.primaryBtnText}>Generate & Share PDF Receipt</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.outlineBtn, { width: '100%', marginTop: 14 }]}
            onPress={() => router.back()}
          >
            <Text style={styles.outlineBtnText}>Done</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  const filteredCustomers = customers
    .filter((c) => {
      const q = customerSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phone || '').includes(q) ||
        String(c.customer_code || '').toLowerCase().includes(q)
      );
    })
    .slice(0, 6);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: COLORS.surface }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={[styles.card, SHADOW]}>
        <View style={styles.toggleRow}>
          {['RETAIL', 'WHOLESALE'].map((t) => (
            <TouchableOpacity
              key={t}
              style={[styles.tab, invoiceType === t && styles.tabActive]}
              onPress={() => setInvoiceType(t)}
            >
              <Text style={[styles.tabText, invoiceType === t && styles.tabTextActive]}>{t}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={[styles.toggleRow, { marginTop: 8 }]}>
          {['GST', 'NON_GST'].map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.tab, billingMode === m && styles.tabActive]}
              onPress={() => setBillingMode(m)}
            >
              <Text style={[styles.tabText, billingMode === m && styles.tabTextActive]}>
                {m === 'GST' ? 'GST (Locked 12%)' : 'Non-GST'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Customer</Text>
        <TextInput
          style={styles.input}
          value={customerSearch}
          onChangeText={setCustomerSearch}
          placeholder="Search customer name, phone, or CUS-xxxx"
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
          {filteredCustomers.map((c) => {
            const active = selectedCustomer?.id === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setSelectedCustomer(c)}
              >
                <Text style={[styles.chipText, active && { color: '#fff' }]}>
                  {c.name} {c.current_balance > 0 ? `(Due ${formatINR(c.current_balance)})` : ''}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <View style={[styles.card, SHADOW]}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Cycle Units ({cart.length})</Text>
          <TouchableOpacity style={styles.scanBtn} onPress={handleOpenScanner}>
            <Text style={styles.scanBtnText}>📷 Scan Frame</Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.rowBetween, { gap: 8, marginTop: 10 }]}>
          <TextInput
            style={[styles.input, { flex: 1, marginBottom: 0 }]}
            value={frameInput}
            onChangeText={setFrameInput}
            placeholder="Manual frame / last 4 digits"
            autoCapitalize="characters"
          />
          <TouchableOpacity style={styles.addBtn} onPress={handleManualAdd}>
            <Text style={styles.addBtnText}>Add</Text>
          </TouchableOpacity>
        </View>

        {cart.map((u) => (
          <View key={u.frame_number} style={styles.cartItem}>
            <View style={{ flex: 1 }}>
              <Text style={styles.cartTitle}>
                {u.brand_name} {u.model_name}
              </Text>
              <Text style={styles.cartSub}>
                Frame: {u.frame_number} • HSN: {u.hsn_code || '87120010'} (Locked)
              </Text>
            </View>
            <Text style={styles.cartPrice}>{formatINR(u.selling_price || u.mrp)}</Text>
            <TouchableOpacity
              onPress={() => setCart((prev) => prev.filter((x) => x.frame_number !== u.frame_number))}
              style={{ marginLeft: 10 }}
            >
              <Text style={{ color: COLORS.danger, fontWeight: '800' }}>✕</Text>
            </TouchableOpacity>
          </View>
        ))}

        <View style={[styles.rowBetween, { marginTop: 12 }]}>
          <Text style={styles.label}>
            Discount % {!isOwner ? `(Max ${MAX_EMPLOYEE_DISCOUNT_PCT}%)` : '(Owner)'}
          </Text>
          <TextInput
            style={[styles.input, { width: 90, textAlign: 'right', marginBottom: 0 }]}
            keyboardType="numeric"
            value={discountPct}
            onChangeText={handleDiscountChange}
          />
        </View>
      </View>

      <SplitPaymentBox
        grandTotal={totals.grandTotal}
        cash={pay.cash}
        upi={pay.upi}
        bank={pay.bank}
        onChange={setPay}
      />

      <View style={[styles.card, SHADOW, { marginTop: 10 }]}>
        <View style={styles.rowBetween}>
          <Text style={styles.metaText}>Subtotal</Text>
          <Text style={styles.metaVal}>{formatINR(totals.subtotal)}</Text>
        </View>
        <View style={styles.rowBetween}>
          <Text style={styles.metaText}>Discount</Text>
          <Text style={styles.metaVal}>-{formatINR(totals.discountAmount)}</Text>
        </View>
        <View style={styles.rowBetween}>
          <Text style={styles.metaText}>GST</Text>
          <Text style={styles.metaVal}>{formatINR(totals.gstAmount)}</Text>
        </View>
        <View style={[styles.rowBetween, { marginTop: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: '#eee' }]}>
          <Text style={styles.grandLabel}>Grand Total</Text>
          <Text style={styles.grandVal}>{formatINR(totals.grandTotal)}</Text>
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, { marginTop: 14 }, saving && { opacity: 0.7 }]}
          onPress={handleSaveBill}
          disabled={saving}
        >
          <Text style={styles.primaryBtnText}>{saving ? 'Saving...' : 'Complete & Save Bill'}</Text>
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
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  toggleRow: { flexDirection: 'row', backgroundColor: COLORS.surface, borderRadius: 8, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 6 },
  tabActive: { backgroundColor: COLORS.navy },
  tabText: { fontSize: 12, fontWeight: '700', color: COLORS.textMuted },
  tabTextActive: { color: '#fff' },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 6,
    backgroundColor: '#fff',
  },
  chip: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    marginRight: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  scanBtn: { backgroundColor: COLORS.teal, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 8 },
  scanBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  addBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8 },
  addBtnText: { color: '#fff', fontWeight: '700' },
  cartItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  cartTitle: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  cartSub: { fontSize: 11, color: COLORS.textMuted },
  cartPrice: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  metaText: { fontSize: 13, color: COLORS.textMuted, marginVertical: 2 },
  metaVal: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  grandLabel: { fontSize: 16, fontWeight: '800', color: COLORS.navy },
  grandVal: { fontSize: 18, fontWeight: '900', color: COLORS.teal },
  primaryBtn: { backgroundColor: COLORS.teal, paddingVertical: 14, borderRadius: 10, alignItems: 'center' },
  primaryBtnText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  outlineBtn: { borderWidth: 1, borderColor: COLORS.navy, paddingVertical: 12, borderRadius: 10, alignItems: 'center' },
  outlineBtnText: { color: COLORS.navy, fontWeight: '700' },
  successTitle: { fontSize: 20, fontWeight: '900', color: COLORS.success, marginBottom: 6 },
  receiptNo: { fontSize: 16, fontWeight: '800', color: COLORS.navy, marginBottom: 6 },
  receiptMeta: { fontSize: 13, color: COLORS.textMuted, marginBottom: 18 },
});
