import React, { useEffect, useMemo, useState } from 'react';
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
import { formatINR, printReceipt, shareReceiptPdf, shareReceiptWhatsApp } from '../src/utils/format';
import { calculateBillTotals, resolveUnitGstRate, toMoney } from '../src/utils/tax';
import SplitPaymentBox from '../src/components/SplitPaymentBox';
import ModuleSwitch from '../src/components/ModuleSwitch';
import SparePartsSalePanel from '../src/components/spareParts/SparePartsSalePanel';
import { AnimatedPressable, FadeInView } from '../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../src/theme';

const MAX_EMPLOYEE_DISCOUNT_PCT = 10;

export default function SalesEntryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();

  const [session, setSession] = useState(null);
  const [saleModule, setSaleModule] = useState('CYCLES'); // 'CYCLES' | 'SPARE'
  const [invoiceType, setInvoiceType] = useState('RETAIL');
  const [billingMode, setBillingMode] = useState('GST');
  const [customers, setCustomers] = useState([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerMobile, setNewCustomerMobile] = useState('');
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
      setCustomers(custList.filter((c) => !c.is_walkin && String(c.phone || '').replace(/\D/g, '').length >= 10));

      if (params.frame) {
        const u = await findUnitByFrameLocal(String(params.frame), String(sess?.role || '').toUpperCase() === 'OWNER');
        if (u && ['AVAILABLE', 'IN_STOCK'].includes(String(u.status || '').toUpperCase())) {
          setCart([u]);
          const initTotals = calculateBillTotals({ items: [u], billingMode: 'GST', discountType: 'PERCENT', discountValue: 0 });
          setPay({ cash: String(initTotals.grandTotal), upi: '0', bank: '0' });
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
      const nextPct = !isOwner ? Math.min(MAX_EMPLOYEE_DISCOUNT_PCT, Math.max(0, Number(discountPct || 0))) : Math.max(0, Number(discountPct || 0));
      const nextTotals = calculateBillTotals({
        items: next,
        billingMode,
        discountType: 'PERCENT',
        discountValue: nextPct,
      });
      setPay({ cash: String(nextTotals.grandTotal), upi: '0', bank: '0' });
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
    let pct = Math.max(0, Number(discountPct || 0));
    if (!isOwner && pct > MAX_EMPLOYEE_DISCOUNT_PCT) {
      pct = MAX_EMPLOYEE_DISCOUNT_PCT;
    }
    const calc = calculateBillTotals({
      items: cart,
      billingMode,
      discountType: 'PERCENT',
      discountValue: pct,
    });
    const paidAmount = toMoney(Number(pay.cash || 0) + Number(pay.upi || 0) + Number(pay.bank || 0));
    const balanceAmount = toMoney(Math.max(0, calc.grandTotal - paidAmount));
    return {
      subtotal: calc.subtotal,
      discountAmount: calc.discountAmount,
      gstAmount: calc.gstAmount,
      gstRateLabel: calc.gstRateLabel,
      grandTotal: calc.grandTotal,
      paidAmount,
      balanceAmount,
    };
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

    const selectedDigits = String(selectedCustomer?.phone || '').replace(/\D/g, '');
    const typedDigits = String(newCustomerMobile || '').replace(/\D/g, '');
    const activeDigits = selectedCustomer ? selectedDigits : typedDigits;

    if (activeDigits.length < 10 || activeDigits === '0000000000') {
      Alert.alert('Customer Mobile Required', 'Customer Mobile No. (10 digits) is mandatory on all bills.');
      return;
    }
    if (!selectedCustomer && !/^[6-9]\d{9}$/.test(typedDigits)) {
      Alert.alert('Invalid Mobile', 'Enter a valid 10-digit Indian mobile number (starting with 6-9).');
      return;
    }

    if (totals.balanceAmount > 0 && !selectedCustomer && !newCustomerName.trim()) {
      Alert.alert('Customer Name Required', 'Enter Customer Name for Udhaari / partial payment.');
      return;
    }

    setSaving(true);
    try {
      const localRefNo = generateLocalRef('DRAFT');
      const payments = [];
      if (Number(pay.cash) > 0) payments.push({ mode: 'CASH', amount: Number(pay.cash) });
      if (Number(pay.upi) > 0) payments.push({ mode: 'UPI', amount: Number(pay.upi) });
      if (Number(pay.bank) > 0) payments.push({ mode: 'BANK_TRANSFER', amount: Number(pay.bank) });

      const cleanCustName = selectedCustomer?.name || newCustomerName.trim() || `Customer (${typedDigits})`;
      const cleanCustPhone = selectedCustomer?.whatsapp_no || selectedCustomer?.phone || typedDigits;

      const payload = {
        invoice_type: invoiceType,
        billing_mode: billingMode,
        customer_id: selectedCustomer?.id || null,
        new_customer: selectedCustomer
          ? undefined
          : {
              full_name: cleanCustName,
              mobile: typedDigits,
            },
        is_walkin: false,
        discount_type: 'PERCENT',
        discount_value: Number(discountPct || 0),
        items: cart.map((u) => ({
          cycle_unit_id: u.id,
          frame_number: u.frame_number,
          variant_id: u.variant_id,
          hsn_code: u.hsn_code || '87120010',
          selling_price: toMoney(u.selling_price || u.mrp || 0),
          gst_rate: resolveUnitGstRate(u, billingMode),
        })),
        payments,
        split_payments: {
          cash: Number(pay.cash || 0),
          upi: Number(pay.upi || 0),
          bank: Number(pay.bank || 0),
          card: 0,
          cash_amount: Number(pay.cash || 0),
          upi_amount: Number(pay.upi || 0),
          bank_amount: Number(pay.bank || 0),
          card_amount: 0,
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
        customer_name: cleanCustName,
        created_by: session?.user?.id || '',
        staff_name: session?.user?.full_name || '',
      });

      for (const u of cart) {
        await reserveLocalUnit(u.frame_number);
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const syncRes = await runFullSync().catch((err) => ({ ok: false, error: err?.message }));
      const syncSucceededCleanly =
        syncRes?.ok && !(syncRes.failedCount > 0) && !(syncRes.conflictCount > 0);
      if (syncRes?.failedCount > 0 || syncRes?.conflictCount > 0) {
        Alert.alert(
          'Bill Sync Issue',
          `Saved locally as ${localRefNo}.\n\n${syncRes.error || 'Check Sync Queue for details.'}`
        );
      }
      const finalNo = syncSucceededCleanly ? 'Synced (INV assigned)' : localRefNo;

      setSavedReceipt({
        invoiceNo: finalNo,
        invoiceDate: new Date().toISOString(),
        shopName: session?.shop?.name || 'CyclePro Shop',
        customerName: cleanCustName,
        phone: cleanCustPhone,
        items: cart,
        subtotal: totals.subtotal,
        discountAmount: totals.discountAmount,
        grandTotal: totals.grandTotal,
        paidAmount: totals.paidAmount,
        balanceAmount: totals.balanceAmount,
        gstTotal: totals.gstAmount,
        gstRateLabel: billingMode === 'GST' ? totals.gstRateLabel : 'GST (0%)',
        paymentMode: payments.map((p) => p.mode).join('+') || 'DUE',
      });
    } finally {
      setSaving(false);
    }
  };

  if (savedReceipt) {
    return (
      <View style={styles.screen}>
        <StatusBar style="light" />
        <ScrollView
          contentContainerStyle={[
            styles.container,
            { flexGrow: 1, justifyContent: 'center', paddingBottom: Math.max(insets.bottom + 24, 32) },
          ]}
        >
          <FadeInView duration={260} distance={16} style={[styles.successCard, SHADOW_LG]}>
            <View style={styles.successCircle}>
              <Ionicons name="checkmark-outline" size={38} color={COLORS.white} />
            </View>
            <Text style={styles.successTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Bill Saved!
            </Text>
            <Text style={styles.receiptNo} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {savedReceipt.invoiceNo}
            </Text>
            <View style={styles.receiptSummaryBox}>
              <View style={styles.rowBetween}>
                <Text style={styles.metaText}>Customer</Text>
                <Text style={styles.metaVal} numberOfLines={1}>
                  {savedReceipt.customerName}
                </Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.metaText}>Grand Total</Text>
                <Text style={[styles.metaVal, styles.tabular]}>{formatINR(savedReceipt.grandTotal)}</Text>
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.metaText}>Paid ({savedReceipt.paymentMode})</Text>
                <Text style={[styles.metaVal, styles.tabular, { color: COLORS.success }]}>
                  {formatINR(savedReceipt.paidAmount)}
                </Text>
              </View>
              {savedReceipt.balanceAmount > 0 ? (
                <View style={styles.rowBetween}>
                  <Text style={styles.metaText}>Balance Due</Text>
                  <Text style={[styles.metaVal, styles.tabular, { color: COLORS.danger }]}>
                    {formatINR(savedReceipt.balanceAmount)}
                  </Text>
                </View>
              ) : null}
            </View>

            <AnimatedPressable
              containerStyle={{ width: '100%' }}
              style={[styles.primaryBtn, { backgroundColor: COLORS.teal }]}
              onPress={async () => {
                try {
                  await printReceipt(savedReceipt);
                } catch (err) {
                  Alert.alert('Print Error', err?.message || 'Could not open Print preview.');
                }
              }}
            >
              <Ionicons name="print-outline" size={19} color={COLORS.white} />
              <Text style={styles.primaryBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Print Invoice
              </Text>
            </AnimatedPressable>

            <AnimatedPressable
              containerStyle={{ width: '100%', marginTop: SPACING.sm + 2 }}
              style={[styles.primaryBtn, { backgroundColor: COLORS.whatsapp }]}
              onPress={() => shareReceiptWhatsApp(savedReceipt)}
            >
              <Ionicons name="logo-whatsapp" size={19} color={COLORS.white} />
              <Text style={styles.primaryBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Share on WhatsApp
              </Text>
            </AnimatedPressable>

            <AnimatedPressable
              containerStyle={{ width: '100%', marginTop: SPACING.sm + 2 }}
              style={[styles.primaryBtn, { backgroundColor: COLORS.navy }]}
              onPress={() => shareReceiptPdf(savedReceipt)}
            >
              <Ionicons name="document-text-outline" size={19} color={COLORS.white} />
              <Text style={styles.primaryBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Share PDF Receipt
              </Text>
            </AnimatedPressable>

            <AnimatedPressable
              containerStyle={{ width: '100%', marginTop: SPACING.md }}
              style={styles.outlineBtn}
              onPress={() => router.back()}
            >
              <Text style={styles.outlineBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Done
              </Text>
            </AnimatedPressable>
          </FadeInView>
        </ScrollView>
      </View>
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
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, paddingBottom: SPACING.xs }}>
        <ModuleSwitch value={saleModule} onChange={setSaleModule} />
      </View>

      {saleModule === 'SPARE' ? (
        <SparePartsSalePanel isOwner={isOwner} shopName={session?.shop?.name || 'CyclePro Shop'} />
      ) : (
      <>
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: SPACING.lg }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.toggleRow}>
            {['RETAIL', 'WHOLESALE'].map((t) => {
              const active = invoiceType === t;
              return (
                <TouchableOpacity
                  key={t}
                  style={[styles.tab, active && styles.tabActive]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setInvoiceType(t);
                  }}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                    allowFontScaling={false}
                  >
                    {t}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.toggleRow, { marginTop: SPACING.sm }]}>
            {['GST', 'NON_GST'].map((m) => {
              const active = billingMode === m;
              return (
                <TouchableOpacity
                  key={m}
                  style={[styles.tab, active && { backgroundColor: COLORS.teal }]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setBillingMode(m);
                  }}
                >
                  <Text
                    style={[styles.tabText, active && styles.tabTextActive]}
                    allowFontScaling={false}
                  >
                    {m === 'GST' ? `${totals.gstRateLabel} (Locked)` : 'Non-GST'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </FadeInView>

        <FadeInView delay={40} duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.rowBetween}>
            <View style={styles.secHead}>
              <Ionicons name="person-outline" size={17} color={COLORS.teal} />
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Customer (10-Digit Mobile *)
              </Text>
            </View>
            {selectedCustomer ? (
              <TouchableOpacity onPress={() => setSelectedCustomer(null)}>
                <Text style={styles.newCustLink} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  + New
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
          <TextInput
            style={styles.input}
            value={customerSearch}
            onChangeText={setCustomerSearch}
            placeholder="Search saved customer, phone, or CUS-xxxx"
            placeholderTextColor={COLORS.textMuted}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: SPACING.sm }}>
            {filteredCustomers.map((c) => {
              const active = selectedCustomer?.id === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedCustomer(c)}
                >
                  <Text
                    style={[styles.chipText, active && { color: COLORS.white }]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE}
                  >
                    {c.name} ({c.phone})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {!selectedCustomer ? (
            <View style={{ marginTop: SPACING.sm, gap: SPACING.xs }}>
              <TextInput
                style={styles.input}
                value={newCustomerMobile}
                onChangeText={(v) => setNewCustomerMobile(v.replace(/\D/g, '').slice(0, 10))}
                keyboardType="phone-pad"
                maxLength={10}
                placeholder="Customer 10-Digit Mobile No. *"
                placeholderTextColor={COLORS.textMuted}
              />
              <TextInput
                style={styles.input}
                value={newCustomerName}
                onChangeText={setNewCustomerName}
                placeholder="Customer Full Name (optional for Cash/UPI)"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
          ) : (
            <View style={styles.selectedPill}>
              <Ionicons name="checkmark-circle-outline" size={16} color={COLORS.tealDark} />
              <Text style={styles.selectedText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {selectedCustomer.name} • {selectedCustomer.phone}
              </Text>
            </View>
          )}
        </FadeInView>

        <FadeInView delay={80} duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.rowBetween}>
            <View style={styles.secHead}>
              <Ionicons name="bicycle-outline" size={18} color={COLORS.teal} />
              <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Cycle Units ({cart.length})
              </Text>
            </View>
            <AnimatedPressable style={styles.scanBtn} onPress={handleOpenScanner}>
              <Ionicons name="qr-code-outline" size={15} color={COLORS.white} />
              <Text style={styles.scanBtnText} allowFontScaling={false}>
                Scan
              </Text>
            </AnimatedPressable>
          </View>

          <View style={[styles.rowBetween, { gap: SPACING.sm, marginTop: SPACING.sm + 2 }]}>
            <TextInput
              style={[styles.input, { flex: 1, minWidth: 0, marginTop: 0 }]}
              value={frameInput}
              onChangeText={setFrameInput}
              placeholder="Manual frame / last 4 digits"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="characters"
            />
            <AnimatedPressable style={styles.addBtn} onPress={handleManualAdd}>
              <Text style={styles.addBtnText} allowFontScaling={false}>
                Add
              </Text>
            </AnimatedPressable>
          </View>

          {cart.map((u) => (
            <View key={u.frame_number} style={styles.cartItem}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cartTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {u.brand_name} {u.model_name}
                </Text>
                <Text style={styles.cartSub} numberOfLines={1}>
                  {u.frame_number} • HSN {u.hsn_code || '87120010'} (Locked)
                </Text>
              </View>
              <Text style={[styles.cartPrice, styles.tabular]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {formatINR(u.selling_price || u.mrp)}
              </Text>
              <TouchableOpacity
                onPress={() => setCart((prev) => prev.filter((x) => x.frame_number !== u.frame_number))}
                style={styles.removeBtn}
              >
                <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
              </TouchableOpacity>
            </View>
          ))}

          <View style={[styles.rowBetween, { marginTop: SPACING.md, gap: SPACING.sm }]}>
            <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Discount % {!isOwner ? `(Max ${MAX_EMPLOYEE_DISCOUNT_PCT}%)` : '(Owner)'}
            </Text>
            <TextInput
              style={[styles.input, styles.tabular, { width: 88, textAlign: 'right', marginTop: 0 }]}
              keyboardType="numeric"
              value={discountPct}
              onChangeText={handleDiscountChange}
            />
          </View>
        </FadeInView>

        <FadeInView delay={120} duration={220}>
          <SplitPaymentBox
            grandTotal={totals.grandTotal}
            cash={pay.cash}
            upi={pay.upi}
            bank={pay.bank}
            onChange={setPay}
          />
        </FadeInView>

        <FadeInView delay={150} duration={220} style={[styles.card, SHADOW, { marginTop: SPACING.sm + 2 }]}>
          <View style={styles.rowBetween}>
            <Text style={styles.metaText}>Subtotal</Text>
            <Text style={[styles.metaVal, styles.tabular]}>{formatINR(totals.subtotal)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.metaText}>Discount</Text>
            <Text style={[styles.metaVal, styles.tabular]}>-{formatINR(totals.discountAmount)}</Text>
          </View>
          <View style={styles.rowBetween}>
            <Text style={styles.metaText}>{billingMode === 'GST' ? totals.gstRateLabel : 'GST (0%)'}</Text>
            <Text style={[styles.metaVal, styles.tabular]}>{formatINR(totals.gstAmount)}</Text>
          </View>
        </FadeInView>
      </ScrollView>

      <View
        style={[
          styles.stickyFooter,
          SHADOW_LG,
          { paddingBottom: Math.max(insets.bottom + 8, 14) },
        ]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.footerLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Grand Total
          </Text>
          <Text
            style={styles.grandVal}
            numberOfLines={1}
            adjustsFontSizeToFit
            maxFontSizeMultiplier={MAX_FONT_SCALE}
          >
            {formatINR(totals.grandTotal)}
          </Text>
        </View>
        <AnimatedPressable
          style={[styles.saveBtn, saving && { opacity: 0.7 }]}
          onPress={handleSaveBill}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color={COLORS.white} />
          ) : (
            <>
              <Ionicons name="checkmark-circle-outline" size={19} color={COLORS.white} />
              <Text style={styles.primaryBtnText} allowFontScaling={false}>
                Save Bill
              </Text>
            </>
          )}
        </AnimatedPressable>
      </View>
      </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.sm + 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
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
  tabText: { fontSize: 12, fontWeight: '800', color: COLORS.textSecondary },
  tabTextActive: { color: COLORS.white },
  sectionTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, flexShrink: 1 },
  newCustLink: { color: COLORS.teal, fontSize: 12.5, fontWeight: '800' },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    marginTop: 6,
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
  selectedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.sm + 2,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
  },
  selectedText: { flex: 1, fontSize: 12, fontWeight: '700', color: COLORS.tealDark },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADIUS.md,
  },
  scanBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 12.5 },
  addBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.lg,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
  },
  addBtnText: { color: COLORS.white, fontWeight: '800', fontSize: 13 },
  cartItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  cartTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  cartSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  cartPrice: { fontSize: 14, fontWeight: '800', color: COLORS.navy, flexShrink: 0 },
  removeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  metaText: { fontSize: 13, color: COLORS.textSecondary, marginVertical: 2 },
  metaVal: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  stickyFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.sm + 2,
  },
  footerLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  grandVal: { fontSize: 21, fontWeight: '800', color: COLORS.teal, fontVariant: ['tabular-nums'] },
  saveBtn: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.xl,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtn: {
    flexDirection: 'row',
    gap: SPACING.sm,
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
  outlineBtn: {
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineBtnText: { color: COLORS.navy, fontWeight: '800', fontSize: 14 },
  successCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xxl,
    padding: SPACING.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  successCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  successTitle: { fontSize: 22, fontWeight: '800', color: COLORS.navy },
  receiptNo: { fontSize: 14, fontWeight: '800', color: COLORS.teal, marginTop: 2, marginBottom: SPACING.md },
  receiptSummaryBox: {
    width: '100%',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    marginBottom: SPACING.lg,
    gap: SPACING.xs,
  },
});
