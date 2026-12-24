import React, { useCallback, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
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
import { useFocusEffect, useRouter } from 'expo-router';
import {
  findUnitByFrameLocal,
  listCachedCustomers,
  reserveLocalUnit,
  saveLocalDraftInvoice,
} from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef, getPendingSyncCount } from '../../src/db/syncQueue';
import { getConnectionStatus, onSyncComplete, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import { setScanCallback } from '../../src/utils/scanBus';
import { formatINR, printReceipt, shareReceiptPdf, shareReceiptWhatsApp } from '../../src/utils/format';
import { calculateBillTotals, resolveUnitGstRate, toMoney } from '../../src/utils/tax';
import { showToast } from '../../src/components/Toast';
import SyncBanner from '../../src/components/SyncBanner';
import { AnimatedPressable, FadeInView } from '../../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../src/theme';

const MAX_DISCOUNT_PCT = 10;

export default function EmployeeQuickBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const [frameQuery, setFrameQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerMobile, setNewCustomerMobile] = useState('');
  const [payMode, setPayMode] = useState('CASH');
  const [discountPct, setDiscountPct] = useState('0');
  const [session, setSession] = useState(null);
  const [savedReceipt, setSavedReceipt] = useState(null);

  const loadState = useCallback(async () => {
    const [status, pending, custs, sess] = await Promise.all([
      getConnectionStatus(),
      getPendingSyncCount(),
      listCachedCustomers(''),
      getAuthSession(),
    ]);
    setConn(status);
    setPendingCount(pending);
    setCustomers(custs.filter((c) => !c.is_walkin && String(c.phone || '').replace(/\D/g, '').length >= 10));
    setSession(sess);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadState();
      const unsub = onSyncComplete(() => {
        if (active) loadState();
      });
      return () => {
        active = false;
        unsub();
      };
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

  const cappedPct = Math.min(MAX_DISCOUNT_PCT, Math.max(0, Number(discountPct || 0)));
  const billTotals = calculateBillTotals({
    items: cart,
    billingMode: 'GST',
    discountType: 'PERCENT',
    discountValue: cappedPct,
  });
  const gstAmt = billTotals.gstAmount;
  const grandTotal = billTotals.grandTotal;

  const handleCreateQuickBill = async () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Scan or add at least one cycle.');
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
    if (payMode === 'UDHAARI' && !selectedCustomer && !newCustomerName.trim()) {
      Alert.alert('Customer Name Required', 'Enter Customer Name for Udhaari.');
      return;
    }

    const paidAmount = payMode === 'UDHAARI' || payMode === 'DRAFT' ? 0 : grandTotal;
    const balanceAmount = toMoney(Math.max(0, grandTotal - paidAmount));
    const localRefNo = generateLocalRef('DRAFT');
    const cleanCustName = selectedCustomer?.name || newCustomerName.trim() || `Customer (${typedDigits})`;
    const cleanCustPhone = selectedCustomer?.whatsapp_no || selectedCustomer?.phone || typedDigits;
    const receiptItems = [...cart];
    const receiptSnapshot = {
      invoiceNo: localRefNo,
      invoiceDate: new Date().toISOString(),
      shopName: session?.shop?.name || 'CyclePro Shop',
      customerName: cleanCustName,
      phone: cleanCustPhone,
      items: receiptItems,
      subtotal: billTotals.subtotal,
      discountAmount: billTotals.discountAmount,
      grandTotal,
      paidAmount,
      balanceAmount,
      gstTotal: gstAmt,
      gstRateLabel: billTotals.gstRateLabel,
      paymentMode: payMode,
    };

    await enqueueSyncTx({
      txType: 'SALE',
      localRefNo,
      payload: {
        invoice_type: 'RETAIL',
        billing_mode: 'GST',
        customer_id: selectedCustomer?.id || null,
        new_customer: selectedCustomer
          ? undefined
          : {
              full_name: cleanCustName,
              mobile: typedDigits,
            },
        is_walkin: false,
        discount_type: 'PERCENT',
        discount_value: cappedPct,
        items: cart.map((u) => ({
          cycle_unit_id: u.id,
          frame_number: u.frame_number,
          variant_id: u.variant_id,
          hsn_code: u.hsn_code || '87120010',
          selling_price: toMoney(u.selling_price || u.mrp || 0),
          gst_rate: resolveUnitGstRate(u, 'GST'),
        })),
        payments: paidAmount > 0 ? [{ mode: payMode === 'UPI' ? 'UPI' : 'CASH', amount: paidAmount }] : [],
        split_payments: {
          cash: payMode === 'CASH' ? paidAmount : 0,
          upi: payMode === 'UPI' ? paidAmount : 0,
          bank: 0,
          card: 0,
          cash_amount: payMode === 'CASH' ? paidAmount : 0,
          upi_amount: payMode === 'UPI' ? paidAmount : 0,
          bank_amount: 0,
          card_amount: 0,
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
      customer_name: cleanCustName,
      created_by: session?.user?.id || '',
      staff_name: session?.user?.full_name || '',
    });

    for (const u of cart) {
      await reserveLocalUnit(u.frame_number);
    }

    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCart([]);
    setDiscountPct('0');
    setNewCustomerMobile('');
    setNewCustomerName('');
    setSelectedCustomer(null);
    const syncRes = await runFullSync().catch((err) => ({ ok: false, error: err?.message }));
    await loadState();
    const syncClean = syncRes?.ok && !(syncRes.failedCount > 0) && !(syncRes.conflictCount > 0);
    setSavedReceipt({
      ...receiptSnapshot,
      invoiceNo: syncClean ? `${localRefNo} (Synced)` : localRefNo,
    });
    if (syncClean) {
      showToast('Bill saved & synced with desktop', 'success');
    } else if (syncRes?.failedCount > 0 || syncRes?.conflictCount > 0) {
      Alert.alert(
        'Bill Sync Issue',
        `Saved as ${localRefNo}.\n\n${syncRes.error || 'Check My Today → Sync Queue.'}`
      );
    } else {
      showToast(`Saved offline as ${localRefNo}`, 'warning');
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <SyncBanner
        online={conn.online}
        label={conn.label}
        lastSynced={conn.lastSynced}
        lastError={conn.lastError}
        pendingCount={pendingCount}
        syncing={syncing}
        onPressSync={async () => {
          setSyncing(true);
          try {
            const res = await runFullSync();
            await loadState();
            showToast(res?.ok ? 'Synced with desktop' : res?.error || 'Offline — queue safe', res?.ok ? 'success' : 'warning');
          } finally {
            setSyncing(false);
          }
        }}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={[
            styles.container,
            { paddingBottom: 18 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <FadeInView duration={220} style={[styles.card, SHADOW]}>
            <View style={styles.rowBetween}>
              <View style={styles.secHead}>
                <Ionicons name="barcode-outline" size={18} color={COLORS.teal} />
                <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Scan or Add Cycle
                </Text>
              </View>
              <AnimatedPressable style={styles.scanBtn} onPress={handleScan}>
                <Ionicons name="qr-code-outline" size={16} color={COLORS.white} />
                <Text style={styles.scanText} allowFontScaling={false}>
                  Scan QR
                </Text>
              </AnimatedPressable>
            </View>

            <View style={[styles.rowBetween, { gap: SPACING.sm, marginTop: SPACING.sm + 2 }]}>
              <TextInput
                style={[styles.input, { flex: 1, minWidth: 0 }]}
                value={frameQuery}
                onChangeText={setFrameQuery}
                placeholder="Last 4 digits or frame no."
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="characters"
              />
              <AnimatedPressable style={styles.addBtn} onPress={handleManualAdd}>
                <Ionicons name="add-outline" size={19} color={COLORS.white} />
                <Text style={styles.addText} allowFontScaling={false}>
                  Add
                </Text>
              </AnimatedPressable>
            </View>

            {cart.length === 0 ? (
              <View style={styles.emptyCart}>
                <Ionicons name="cart-outline" size={22} color={COLORS.textMuted} />
                <Text style={styles.emptyCartText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Cart is empty — scan a frame QR to start billing
                </Text>
              </View>
            ) : (
              cart.map((u) => (
                <View key={u.frame_number} style={styles.cartRow}>
                  <View style={styles.cartIcon}>
                    <Ionicons name="bicycle-outline" size={18} color={COLORS.teal} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text
                      style={styles.cartName}
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {u.brand_name} {u.model_name}
                    </Text>
                    <View style={styles.lockedMetaRow}>
                      <Text style={styles.cartMeta} numberOfLines={1}>
                        {u.frame_number}
                      </Text>
                      <View style={styles.lockBadge}>
                        <Ionicons name="lock-closed-outline" size={10} color={COLORS.navyMid} />
                        <Text style={styles.lockBadgeText} allowFontScaling={false}>
                          HSN {u.hsn_code || '87120010'}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <Text style={styles.cartPrice} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {formatINR(u.selling_price || u.mrp)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setCart((p) => p.filter((x) => x.frame_number !== u.frame_number))}
                    style={styles.removeBtn}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
                  </TouchableOpacity>
                </View>
              ))
            )}
          </FadeInView>

          <FadeInView delay={50} duration={220} style={[styles.card, SHADOW]}>
            <View style={styles.rowBetween}>
              <View style={styles.secHead}>
                <Ionicons name="person-outline" size={17} color={COLORS.teal} />
                <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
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

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: SPACING.sm }}>
              {customers.slice(0, 8).map((c) => {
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
                      {c.name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {!selectedCustomer ? (
              <View style={{ gap: SPACING.sm, marginBottom: SPACING.sm }}>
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
                  placeholder="Customer Name (optional for Cash/UPI)"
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

            <Text style={[styles.label, { marginBottom: 6, marginTop: SPACING.xs }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Payment Mode
            </Text>
            <View style={styles.modeRow}>
              {['CASH', 'UPI', 'UDHAARI', 'DRAFT'].map((m) => {
                const active = payMode === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[styles.modeTab, active && styles.modeTabActive]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setPayMode(m);
                    }}
                  >
                    <Text
                      style={[styles.modeText, active && { color: COLORS.white }]}
                      allowFontScaling={false}
                    >
                      {m}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={[styles.rowBetween, { marginTop: SPACING.md, gap: SPACING.sm }]}>
              <View style={styles.discCapWrap}>
                <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Discount %
                </Text>
                <View style={styles.capChip}>
                  <Ionicons name="lock-closed-outline" size={11} color={COLORS.warningText} />
                  <Text style={styles.capChipText} allowFontScaling={false}>
                    Max {MAX_DISCOUNT_PCT}%
                  </Text>
                </View>
              </View>
              <TextInput
                style={[styles.input, { width: 82, textAlign: 'right', fontWeight: '800' }]}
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

            <View style={styles.gstLockStrip}>
              <Ionicons name="lock-closed-outline" size={14} color={COLORS.navyMid} />
              <Text style={styles.gstLockText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {billTotals.gstRateLabel} locked ({formatINR(gstAmt)}) • HSN non-editable
              </Text>
            </View>

            <View style={styles.linkRow}>
              <TouchableOpacity style={styles.quickLink} onPress={() => router.push('/sales-entry')}>
                <Text style={styles.linkText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Split-Payment Bill
                </Text>
                <Ionicons name="arrow-forward-outline" size={14} color={COLORS.teal} />
              </TouchableOpacity>
              <TouchableOpacity style={styles.quickLink} onPress={() => router.push('/return-exchange')}>
                <Text style={styles.linkText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Return / Exchange
                </Text>
                <Ionicons name="arrow-forward-outline" size={14} color={COLORS.teal} />
              </TouchableOpacity>
            </View>
          </FadeInView>
        </ScrollView>

        {/* Sticky bottom checkout bar cleanly above tab bar */}
        <View style={[styles.stickyFooter, SHADOW_LG, { paddingBottom: Math.max(insets.bottom * 0.25, 10) }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.footerLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Total ({cart.length} {cart.length === 1 ? 'cycle' : 'cycles'})
            </Text>
            <Text
              style={styles.footerVal}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {formatINR(grandTotal)}
            </Text>
          </View>
          <AnimatedPressable style={styles.checkoutBtn} onPress={handleCreateQuickBill}>
            <Ionicons name="checkmark-circle-outline" size={19} color={COLORS.white} />
            <Text style={styles.checkoutText} allowFontScaling={false}>
              Checkout
            </Text>
          </AnimatedPressable>
        </View>
      </KeyboardAvoidingView>

      <Modal
        visible={Boolean(savedReceipt)}
        transparent
        animationType="slide"
        onRequestClose={() => setSavedReceipt(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 16, 22) }]}>
            <View style={styles.modalBadge}>
              <Ionicons name="checkmark-outline" size={28} color={COLORS.white} />
            </View>
            <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Bill Saved!
            </Text>
            <Text style={styles.modalSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {savedReceipt?.invoiceNo} • {formatINR(savedReceipt?.grandTotal)}
            </Text>
            <Text style={styles.modalMeta} numberOfLines={1}>
              {savedReceipt?.customerName} ({savedReceipt?.paymentMode})
            </Text>

            <AnimatedPressable
              containerStyle={{ width: '100%', marginTop: SPACING.md }}
              style={[styles.modalBtn, { backgroundColor: COLORS.teal }]}
              onPress={async () => {
                try {
                  await printReceipt(savedReceipt);
                } catch (err) {
                  Alert.alert('Print Error', err?.message || 'Could not open Print preview.');
                }
              }}
            >
              <Ionicons name="print-outline" size={18} color={COLORS.white} />
              <Text style={styles.modalBtnText}>Print Invoice</Text>
            </AnimatedPressable>

            <View style={styles.modalShareRow}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.modalBtn, { backgroundColor: COLORS.whatsapp }]}
                onPress={async () => {
                  try {
                    await shareReceiptWhatsApp(savedReceipt);
                  } catch (err) {
                    Alert.alert('WhatsApp Error', err?.message || 'Could not open WhatsApp.');
                  }
                }}
              >
                <Ionicons name="logo-whatsapp" size={18} color={COLORS.white} />
                <Text style={styles.modalBtnText}>WhatsApp</Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.modalBtn, { backgroundColor: COLORS.navy }]}
                onPress={async () => {
                  try {
                    await shareReceiptPdf(savedReceipt);
                  } catch (err) {
                    Alert.alert('PDF Error', err?.message || 'Could not generate PDF.');
                  }
                }}
              >
                <Ionicons name="document-text-outline" size={18} color={COLORS.white} />
                <Text style={styles.modalBtnText}>Share PDF</Text>
              </AnimatedPressable>
            </View>

            <AnimatedPressable
              containerStyle={{ width: '100%', marginTop: SPACING.sm }}
              style={styles.modalOutlineBtn}
              onPress={() => setSavedReceipt(null)}
            >
              <Text style={styles.modalOutlineText}>Done</Text>
            </AnimatedPressable>
          </View>
        </View>
      </Modal>
    </View>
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
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy, flexShrink: 1 },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADIUS.md,
  },
  scanText: { color: COLORS.white, fontWeight: '800', fontSize: 12.5 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 14,
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
  },
  addText: { color: COLORS.white, fontWeight: '800', fontSize: 13 },
  emptyCart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
  },
  emptyCartText: { fontSize: 12.5, color: COLORS.textSecondary, fontWeight: '500', flex: 1 },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  cartIcon: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.sm + 2,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cartName: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  lockedMetaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 },
  cartMeta: { fontSize: 11, color: COLORS.textSecondary, fontVariant: ['tabular-nums'] },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: RADIUS.xs,
  },
  lockBadgeText: { fontSize: 9.5, fontWeight: '700', color: COLORS.navyMid },
  cartPrice: { fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'], flexShrink: 0 },
  removeBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  newCustLink: { color: COLORS.teal, fontSize: 12.5, fontWeight: '800' },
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
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.sm,
    borderRadius: RADIUS.md,
    marginBottom: SPACING.sm,
  },
  selectedText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: COLORS.tealDark },
  modeRow: { flexDirection: 'row', gap: 6 },
  modeTab: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeTabActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  modeText: { fontSize: 11, fontWeight: '800', color: COLORS.navyMid },
  discCapWrap: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexWrap: 'wrap', flex: 1 },
  capChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  capChipText: { fontSize: 10.5, fontWeight: '800', color: COLORS.warningText },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy },
  gstLockStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.sm,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.sm,
  },
  gstLockText: { fontSize: 11.5, fontWeight: '600', color: COLORS.navyMid, flex: 1 },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    paddingTop: SPACING.sm + 2,
    borderTopWidth: 1,
    borderTopColor: COLORS.canvas,
  },
  quickLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 34 },
  linkText: { color: COLORS.teal, fontWeight: '700', fontSize: 12.5 },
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
  footerVal: {
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    fontVariant: ['tabular-nums'],
  },
  checkoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.xl,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
  },
  checkoutText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(9, 28, 47, 0.58)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADIUS.xxl,
    borderTopRightRadius: RADIUS.xxl,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.xl,
    alignItems: 'center',
  },
  modalBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: COLORS.success,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  modalTitle: { fontSize: 20, fontWeight: '800', color: COLORS.navy },
  modalSub: { fontSize: 15, fontWeight: '800', color: COLORS.tealDark, marginTop: 2, fontVariant: ['tabular-nums'] },
  modalMeta: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 },
  modalShareRow: { flexDirection: 'row', gap: SPACING.sm, width: '100%', marginTop: SPACING.sm },
  modalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
  },
  modalBtnText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  modalOutlineBtn: {
    width: '100%',
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    borderWidth: 1.5,
    borderColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOutlineText: { color: COLORS.navy, fontSize: 14, fontWeight: '800' },
});
