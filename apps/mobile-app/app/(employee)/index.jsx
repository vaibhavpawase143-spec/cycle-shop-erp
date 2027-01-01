import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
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
  getCachedShopProfile,
  listCachedCustomers,
  listCachedUnits,
  reserveLocalUnit,
  saveLocalDraftInvoice,
} from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef, getPendingSyncCount } from '../../src/db/syncQueue';
import { getConnectionStatus, onSyncComplete, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import { setScanCallback } from '../../src/utils/scanBus';
import { formatINR } from '../../src/utils/format';
import { calculateBillTotals, resolveUnitGstRate, toMoney } from '../../src/utils/tax';
import { getPrintSettings, getTemplateById } from '../../src/printing/printSettings';
import BillPreviewModal from '../../src/printing/BillPreviewModal';
import PrinterSettingsCard from '../../src/printing/PrinterSettingsCard';
import { showToast } from '../../src/components/Toast';
import SyncBanner from '../../src/components/SyncBanner';
import ModuleSwitch from '../../src/components/ModuleSwitch';
import SparePartsSalePanel from '../../src/components/spareParts/SparePartsSalePanel';
import { AnimatedPressable, FadeInView } from '../../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../src/theme';

const MOBILE_RE = /^[6-9]\d{9}$/;
const MAX_DISCOUNT_PCT = 10;

export default function EmployeeQuickBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const [billModule, setBillModule] = useState('CYCLES'); // 'CYCLES' | 'SPARE'
  const [search, setSearch] = useState('');
  const [availableUnits, setAvailableUnits] = useState([]);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [cart, setCart] = useState([]);

  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [showCustSuggest, setShowCustSuggest] = useState(false);

  const [discType, setDiscType] = useState('PERCENT'); // 'FLAT' | 'PERCENT'
  const [discValue, setDiscValue] = useState('');
  const [fittingCharge, setFittingCharge] = useState('');
  const [autoRoundOff, setAutoRoundOff] = useState(true);

  const [payAutoCash, setPayAutoCash] = useState(true);
  const [payCash, setPayCash] = useState('');
  const [payUpi, setPayUpi] = useState('');
  const [payBank, setPayBank] = useState('');

  const [saving, setSaving] = useState(false);
  const [session, setSession] = useState(null);
  const [shopProfile, setShopProfile] = useState(null);
  const [printSettings, setPrintSettings] = useState(null);
  const [invoiceType, setInvoiceType] = useState('RETAIL');
  const [billingMode, setBillingMode] = useState('GST');
  const [savedReceipt, setSavedReceipt] = useState(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const [status, pending, custs, units, sess, sp, pSet] = await Promise.all([
        getConnectionStatus(),
        getPendingSyncCount(),
        listCachedCustomers(''),
        // Strictly isOwner: false — never exposes purchase_price, landing_cost, or profit
        listCachedUnits({ search: '', statusFilter: 'AVAILABLE', isOwner: false }),
        getAuthSession(),
        getCachedShopProfile(),
        getPrintSettings(),
      ]);
      setConn(status);
      setPendingCount(pending);
      setCustomers(custs.filter((c) => !c.is_walkin && String(c.phone || '').replace(/\D/g, '').length >= 10));
      setAvailableUnits(units || []);
      setSession(sess);
      setShopProfile(sp);
      setPrintSettings(pSet);
      const gstSt = String(sp?.firm_gst_type || sp?.gst_status || '').toUpperCase();
      if (gstSt === 'NON_GST') setBillingMode('NON_GST');
    } finally {
      setCatalogLoading(false);
    }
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

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q
      ? availableUnits
      : availableUnits.filter((u) =>
          `${u.brand_name || ''} ${u.model_name || ''} ${u.frame_number || ''} ${u.size || ''} ${u.color || ''}`
            .toLowerCase()
            .includes(q)
        );
    return list.slice(0, 60);
  }, [availableUnits, search]);

  const filteredCustomers = useMemo(() => {
    const q = (customerName || mobile).trim().toLowerCase();
    if (!q) return customers.slice(0, 6);
    return customers
      .filter(
        (c) =>
          String(c.name || '').toLowerCase().includes(q) ||
          String(c.phone || '').includes(q)
      )
      .slice(0, 6);
  }, [customers, customerName, mobile]);

  const addUnit = (unit) => {
    if (!unit) return;
    const status = String(unit.status || '').toUpperCase();
    if (!['AVAILABLE', 'IN_STOCK'].includes(status)) {
      Alert.alert('Unavailable', `Frame ${unit.frame_number} is ${status}.`);
      return;
    }
    setCart((prev) => {
      if (prev.some((x) => x.frame_number === unit.frame_number)) {
        showToast(`${unit.frame_number} is already in cart`, 'warning');
        return prev;
      }
      Haptics.selectionAsync().catch(() => {});
      return [...prev, unit];
    });
  };

  const handleScan = () => {
    setScanCallback((u) => addUnit(u));
    router.push({ pathname: '/scanner', params: { mode: 'sale' } });
  };

  const calc = useMemo(() => {
    const totals = calculateBillTotals({
      items: cart,
      billingMode,
      discountType: discType,
      discountValue: Math.max(0, Number(discValue || 0) || 0),
      additionalCharges: Math.max(0, Number(fittingCharge || 0) || 0),
      autoRoundOff,
    });
    const effectiveDiscPct =
      totals.subtotal > 0 ? toMoney((totals.discountAmount / totals.subtotal) * 100) : 0;
    return {
      ...totals,
      effectiveDiscPct,
      additionalCharges: Math.max(0, Number(fittingCharge || 0) || 0),
    };
  }, [cart, billingMode, discType, discValue, fittingCharge, autoRoundOff]);

  useEffect(() => {
    if (!payAutoCash) return;
    if (calc.grandTotal > 0) {
      setPayCash(calc.grandTotal.toFixed(2));
      setPayUpi('');
      setPayBank('');
    } else {
      setPayCash('');
    }
  }, [calc.grandTotal, payAutoCash]);

  const cashAmt = Math.max(0, Number(payCash || 0) || 0);
  const upiAmt = Math.max(0, Number(payUpi || 0) || 0);
  const bankAmt = Math.max(0, Number(payBank || 0) || 0);
  const paidTotal = toMoney(cashAmt + upiAmt + bankAmt);
  const balanceDue = toMoney(Math.max(0, calc.grandTotal - paidTotal));
  const isOverpaid = paidTotal > calc.grandTotal + 0.01;

  const quickFillPayment = (mode) => {
    Haptics.selectionAsync().catch(() => {});
    const val = calc.grandTotal > 0 ? calc.grandTotal.toFixed(2) : '';
    if (mode === 'CASH') {
      setPayAutoCash(true);
      setPayCash(val);
      setPayUpi('');
      setPayBank('');
    } else if (mode === 'UPI') {
      setPayAutoCash(false);
      setPayCash('');
      setPayUpi(val);
      setPayBank('');
    } else if (mode === 'BANK') {
      setPayAutoCash(false);
      setPayCash('');
      setPayUpi('');
      setPayBank(val);
    } else {
      setPayAutoCash(false);
      setPayCash('');
      setPayUpi('');
      setPayBank('');
    }
  };

  const buildPreviewData = (invoiceNo, extra = {}) => ({
    invoiceNo: invoiceNo || 'DRAFT-PREVIEW',
    invoiceDate: new Date().toISOString(),
    invoiceType,
    billingMode,
    shopName: shopProfile?.name || session?.shop?.name || 'CyclePro Shop',
    salesmanName: session?.user?.full_name || '',
    customerName: selectedCustomer?.name || customerName.trim() || 'Walk-in Customer',
    phone: selectedCustomer?.phone || mobile.trim() || '',
    customerAddress: selectedCustomer?.address || '',
    customerCity: selectedCustomer?.city || '',
    customerCurrentBalance: Number(selectedCustomer?.current_balance || 0),
    items: calc.computedItems,
    subtotal: calc.subtotal,
    discountAmount: calc.discountAmount,
    additionalCharges: calc.additionalCharges,
    cgstAmount: calc.cgstAmount,
    sgstAmount: calc.sgstAmount,
    gstTotal: calc.gstAmount,
    gstRateLabel: calc.gstRateLabel,
    roundOff: calc.roundOff,
    grandTotal: calc.grandTotal,
    paidAmount: paidTotal,
    balanceAmount: balanceDue,
    splitPayments: {
      cash_amount: cashAmt,
      upi_amount: upiAmt,
      bank_amount: bankAmt,
    },
    isOfflineDraft: Boolean(extra.isOfflineDraft ?? true),
  });

  const handleOpenPreview = () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Tap a cycle above or scan a frame QR first.');
      return;
    }
    setSavedReceipt(buildPreviewData('DRAFT-PREVIEW', { isOfflineDraft: true }));
  };

  const handleCreateQuickBill = async () => {
    if (saving) return;
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Scan or tap at least one cycle.');
      return;
    }
    if (calc.effectiveDiscPct > MAX_DISCOUNT_PCT + 0.001) {
      Alert.alert(
        'Discount Cap Exceeded',
        `Total discount (${calc.effectiveDiscPct.toFixed(1)}%) exceeds staff limit (${MAX_DISCOUNT_PCT}%).`
      );
      return;
    }
    const cleanMobile = String(selectedCustomer?.phone || mobile || '').replace(/\D/g, '').slice(0, 10);
    if (!MOBILE_RE.test(cleanMobile) || cleanMobile === '0000000000') {
      Alert.alert(
        '10-Digit Mobile Required',
        'Valid 10-digit Indian customer mobile (starting with 6-9) is mandatory on all bills.'
      );
      return;
    }
    if (balanceDue > 0 && !selectedCustomer && !customerName.trim()) {
      Alert.alert('Customer Name Required', 'Enter Customer Name for Udhaari / partial payment.');
      return;
    }
    if (isOverpaid) {
      Alert.alert(
        'Overpayment Error',
        `Paid amount (${formatINR(paidTotal)}) cannot exceed Grand Total (${formatINR(calc.grandTotal)}).`
      );
      return;
    }

    setSaving(true);
    try {
      const localRefNo = generateLocalRef('DRAFT');
      const cleanCustName = selectedCustomer?.name || customerName.trim() || `Customer (${cleanMobile})`;
      const receiptSnapshot = buildPreviewData(localRefNo, { isOfflineDraft: true });

      const payments = [];
      if (cashAmt > 0) payments.push({ mode: 'CASH', amount: cashAmt });
      if (upiAmt > 0) payments.push({ mode: 'UPI', amount: upiAmt });
      if (bankAmt > 0) payments.push({ mode: 'BANK_TRANSFER', amount: bankAmt });

      await enqueueSyncTx({
        txType: 'SALE',
        localRefNo,
        payload: {
          invoice_type: invoiceType,
          billing_mode: billingMode,
          customer_id: selectedCustomer?.id || null,
          new_customer: selectedCustomer
            ? undefined
            : {
                full_name: cleanCustName,
                mobile: cleanMobile,
              },
          is_walkin: false,
          discount_type: discType,
          discount_value: Math.max(0, Number(discValue || 0) || 0),
          additional_charges: calc.additionalCharges,
          round_off: calc.roundOff,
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
            cash: cashAmt,
            upi: upiAmt,
            bank: bankAmt,
            card: 0,
            cash_amount: cashAmt,
            upi_amount: upiAmt,
            bank_amount: bankAmt,
            card_amount: 0,
          },
          paid_amount: paidTotal,
          grand_total: calc.grandTotal,
          notes: `Employee Quick Bill ${localRefNo}`,
        },
      });

      await saveLocalDraftInvoice({
        id: Crypto.randomUUID(),
        local_ref_no: localRefNo,
        invoice_type: invoiceType,
        billing_mode: billingMode,
        grand_total: calc.grandTotal,
        paid_amount: paidTotal,
        balance_amount: balanceDue,
        customer_name: cleanCustName,
        created_by: session?.user?.id || '',
        staff_name: session?.user?.full_name || '',
      });

      for (const u of cart) {
        await reserveLocalUnit(u.frame_number);
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setCart([]);
      setDiscValue('');
      setFittingCharge('');
      setMobile('');
      setCustomerName('');
      setSelectedCustomer(null);
      setPayAutoCash(true);
      setPayCash('');
      setPayUpi('');
      setPayBank('');

      const syncRes = await runFullSync().catch((err) => ({ ok: false, error: err?.message }));
      await loadState();
      const syncClean = syncRes?.ok && !(syncRes.failedCount > 0) && !(syncRes.conflictCount > 0);
      setSavedReceipt({
        ...receiptSnapshot,
        invoiceNo: syncClean ? `${localRefNo} (Synced)` : localRefNo,
        isOfflineDraft: !syncClean,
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
    } finally {
      setSaving(false);
    }
  };

  const templateMeta = getTemplateById(printSettings?.templateId);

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
            showToast(
              res?.ok ? 'Synced with desktop' : res?.error || 'Offline — queue safe',
              res?.ok ? 'success' : 'warning'
            );
          } finally {
            setSyncing(false);
          }
        }}
      />

      {/* Unified Pinned POS Control Deck */}
      <View style={[styles.controlDeck, SHADOW]}>
        <ModuleSwitch value={billModule} onChange={setBillModule} />

        <View style={styles.ctrlRow}>
          {billModule === 'CYCLES' ? (
            <View style={styles.segMini}>
              {['RETAIL', 'WHOLESALE'].map((t) => {
                const active = invoiceType === t;
                return (
                  <TouchableOpacity
                    key={t}
                    style={[styles.segMiniOpt, active && styles.segMiniOptActive]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setInvoiceType(t);
                    }}
                  >
                    <Text style={[styles.segMiniTxt, active && styles.segMiniTxtActive]} allowFontScaling={false}>
                      {t === 'RETAIL' ? 'RET' : 'WHO'}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <TouchableOpacity
            style={[
              styles.ctrlPill,
              billingMode === 'GST' ? styles.ctrlPillGst : styles.ctrlPillNonGst,
            ]}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setBillingMode((m) => (m === 'GST' ? 'NON_GST' : 'GST'));
            }}
          >
            <Ionicons
              name={billingMode === 'GST' ? 'receipt-outline' : 'document-text-outline'}
              size={13}
              color={billingMode === 'GST' ? COLORS.tealDark : COLORS.warningText}
            />
            <Text
              style={[
                styles.ctrlPillTxt,
                { color: billingMode === 'GST' ? COLORS.tealDark : COLORS.warningText },
              ]}
              allowFontScaling={false}
              numberOfLines={1}
            >
              {billingMode === 'GST' ? 'GST Invoice' : 'Bill of Supply'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.printPill}
            onPress={() => setSettingsModalOpen(true)}
            accessibilityLabel="Print format settings"
          >
            <Ionicons name="print-outline" size={14} color={COLORS.navy} />
            <Text style={styles.printPillTxt} allowFontScaling={false} numberOfLines={1}>
              {printSettings?.paperFormat === 'THERMAL_80'
                ? '80mm'
                : printSettings?.paperFormat === 'THERMAL_58'
                ? '58mm'
                : printSettings?.paperFormat || 'A4'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {billModule === 'SPARE' ? (
        <SparePartsSalePanel
          isOwner={false}
          shopName={shopProfile?.name || session?.shop?.name || 'CyclePro Shop'}
          shopProfile={shopProfile}
          billingMode={billingMode}
          salesmanName={session?.user?.full_name || ''}
        />
      ) : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView
            contentContainerStyle={[styles.container, { paddingBottom: SPACING.xl }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* A. Customer Card with Autocomplete (Exact Spare Parts twin) */}
            <FadeInView duration={180} style={[styles.card, SHADOW]}>
              <View style={styles.secHead}>
                <Ionicons name="person-outline" size={16} color={COLORS.teal} />
                <Text style={styles.secTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Customer Details (10-Digit Mobile *)
                </Text>
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  style={[styles.input, { flex: 1.05, minWidth: 0, marginBottom: 0 }]}
                  value={customerName}
                  onChangeText={(v) => {
                    setCustomerName(v);
                    setSelectedCustomer(null);
                    setShowCustSuggest(true);
                  }}
                  placeholder="Customer Name"
                  placeholderTextColor={COLORS.textMuted}
                />
                <TextInput
                  style={[styles.input, styles.tabular, { flex: 1, minWidth: 0, marginBottom: 0 }]}
                  value={mobile}
                  onChangeText={(v) => {
                    setMobile(v.replace(/\D/g, '').slice(0, 10));
                    setSelectedCustomer(null);
                    setShowCustSuggest(true);
                  }}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholder="Mobile No. *"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              {showCustSuggest && filteredCustomers.length > 0 && !selectedCustomer ? (
                <View style={styles.suggestBox}>
                  {filteredCustomers.map((c) => (
                    <TouchableOpacity
                      key={c.id}
                      style={styles.suggestRow}
                      onPress={() => {
                        setSelectedCustomer(c);
                        setCustomerName(c.name || '');
                        setMobile(String(c.phone || '').replace(/\D/g, '').slice(0, 10));
                        setShowCustSuggest(false);
                      }}
                    >
                      <Text style={styles.suggestName} numberOfLines={1}>
                        {c.name}
                      </Text>
                      <Text style={styles.muted}>{c.phone}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </FadeInView>

            {/* B. Search & Tap Cycles Catalog + Compact QR Icon */}
            <FadeInView delay={25} duration={180} style={[styles.card, SHADOW]}>
              <View style={styles.rowBetween}>
                <View style={[styles.secHead, { marginBottom: 0 }]}>
                  <Ionicons name="bicycle-outline" size={17} color={COLORS.teal} />
                  <Text style={styles.secTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Add Cycles ({filteredUnits.length})
                  </Text>
                </View>
                <TouchableOpacity onPress={loadState} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                  <Ionicons name="refresh-outline" size={18} color={COLORS.tealDark} />
                </TouchableOpacity>
              </View>

              <View style={[styles.searchActionRow, { marginTop: SPACING.sm }]}>
                <View style={[styles.searchWrap, { flex: 1, minWidth: 0 }]}>
                  <Ionicons name="search-outline" size={17} color={COLORS.textSecondary} />
                  <TextInput
                    style={styles.searchInput}
                    value={search}
                    onChangeText={setSearch}
                    placeholder="Search frame, model, or brand..."
                    placeholderTextColor={COLORS.textMuted}
                  />
                  {search ? (
                    <TouchableOpacity onPress={() => setSearch('')}>
                      <Ionicons name="close-circle" size={17} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <AnimatedPressable
                  style={styles.qrIconBtn}
                  onPress={handleScan}
                  accessibilityLabel="Scan Cycle Frame QR"
                >
                  <Ionicons name="qr-code-outline" size={20} color={COLORS.white} />
                </AnimatedPressable>
              </View>

              {catalogLoading ? (
                <ActivityIndicator color={COLORS.teal} style={{ marginVertical: SPACING.md }} />
              ) : (
                <ScrollView style={{ maxHeight: 190, marginTop: SPACING.sm }} nestedScrollEnabled>
                  {filteredUnits.length === 0 ? (
                    <Text style={styles.muted}>No matching available cycles.</Text>
                  ) : (
                    filteredUnits.map((u) => (
                      <TouchableOpacity key={u.id || u.frame_number} style={styles.partRow} onPress={() => addUnit(u)}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.partName} numberOfLines={1}>
                            {[u.brand_name, u.model_name].filter(Boolean).join(' ') || 'Cycle'}
                          </Text>
                          <Text style={styles.muted} numberOfLines={1}>
                            {u.frame_number}{u.size ? ` • ${u.size}` : ''}{u.color ? ` • ${u.color}` : ''}
                          </Text>
                        </View>
                        <Text style={styles.partRate}>{formatINR(u.selling_price || u.mrp)}</Text>
                        <Ionicons name="add-circle" size={22} color={COLORS.teal} />
                      </TouchableOpacity>
                    ))
                  )}
                </ScrollView>
              )}
            </FadeInView>

            {/* C. Stacked Cart Cards */}
            <FadeInView delay={40} duration={180} style={[styles.card, SHADOW]}>
              <View style={styles.secHead}>
                <Ionicons name="cart-outline" size={16} color={COLORS.teal} />
                <Text style={styles.secTitle}>Cart ({cart.length} unit{cart.length === 1 ? '' : 's'})</Text>
              </View>
              {cart.length === 0 ? (
                <Text style={styles.muted}>Tap any cycle above or scan a frame QR to start billing.</Text>
              ) : (
                <View style={{ gap: SPACING.sm }}>
                  {cart.map((u, idx) => {
                    const comp = calc.computedItems[idx] || {};
                    const rate = toMoney(u.selling_price || u.mrp || 0);
                    const gstRate = resolveUnitGstRate(u, billingMode);
                    return (
                      <View key={u.frame_number} style={styles.cartCard}>
                        <View style={styles.rowBetween}>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.partName} numberOfLines={1}>
                              #{idx + 1} {[u.brand_name, u.model_name].filter(Boolean).join(' ')}
                            </Text>
                            <Text style={styles.muted} numberOfLines={1}>
                              {u.frame_number} • HSN {u.hsn_code || '87120010'}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => setCart((p) => p.filter((x) => x.frame_number !== u.frame_number))}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          >
                            <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
                          </TouchableOpacity>
                        </View>

                        <View style={styles.itemGrid}>
                          <View style={{ flex: 1 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                              <Text style={styles.gridLbl}>RATE (₹)</Text>
                              <Ionicons name="lock-closed-outline" size={10} color={COLORS.textMuted} />
                            </View>
                            <View style={[styles.gridInput, styles.gridInputLocked, { justifyContent: 'center' }]}>
                              <Text style={styles.gridVal}>{formatINR(rate)}</Text>
                            </View>
                          </View>
                          <View style={{ flex: 0.7 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                              <Text style={styles.gridLbl}>GST %</Text>
                              <Ionicons name="lock-closed-outline" size={10} color={COLORS.textMuted} />
                            </View>
                            <View style={[styles.gridInput, styles.gridInputLocked, { justifyContent: 'center' }]}>
                              <Text style={styles.gridVal}>{billingMode === 'GST' ? `${gstRate}%` : '0%'}</Text>
                            </View>
                          </View>
                          <View style={{ flex: 1.1, alignItems: 'flex-end', justifyContent: 'flex-end' }}>
                            <Text style={styles.gridLbl}>LINE TOTAL</Text>
                            <Text style={styles.lineTotalTxt}>{formatINR(comp.line_total ?? rate)}</Text>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}
            </FadeInView>

            {/* D. Bill Summary & Split Payment Card */}
            <FadeInView delay={55} duration={180} style={[styles.card, SHADOW]}>
              <View style={styles.secHead}>
                <Ionicons name="calculator-outline" size={16} color={COLORS.teal} />
                <Text style={styles.secTitle}>Bill Summary &amp; Payment Split</Text>
              </View>

              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Subtotal</Text>
                <Text style={styles.sumVal}>{formatINR(calc.subtotal)}</Text>
              </View>

              <View style={styles.sumRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={styles.sumLbl}>Discount</Text>
                  <View style={styles.miniSeg}>
                    {['FLAT', 'PERCENT'].map((t) => (
                      <TouchableOpacity
                        key={t}
                        style={[styles.miniSegBtn, discType === t && styles.miniSegActive]}
                        onPress={() => setDiscType(t)}
                      >
                        <Text style={[styles.miniSegTxt, discType === t && { color: COLORS.white }]} allowFontScaling={false}>
                          {t === 'FLAT' ? '₹' : '%'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                  <Text style={styles.capNote}>Max {MAX_DISCOUNT_PCT}%</Text>
                </View>
                <TextInput
                  style={styles.sumInput}
                  keyboardType="numeric"
                  value={discValue}
                  onChangeText={setDiscValue}
                  placeholder="0"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Fitting / Service (+)</Text>
                <TextInput
                  style={styles.sumInput}
                  keyboardType="numeric"
                  value={fittingCharge}
                  onChangeText={setFittingCharge}
                  placeholder="0"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              {billingMode === 'GST' && calc.gstAmount > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>CGST + SGST</Text>
                  <Text style={styles.sumVal}>{formatINR(calc.gstAmount)}</Text>
                </View>
              ) : null}

              <View style={styles.sumRow}>
                <TouchableOpacity style={styles.roundToggle} onPress={() => setAutoRoundOff((r) => !r)}>
                  <Ionicons
                    name={autoRoundOff ? 'checkbox' : 'square-outline'}
                    size={16}
                    color={autoRoundOff ? COLORS.teal : COLORS.textMuted}
                  />
                  <Text style={styles.sumLbl}>Auto Round Off</Text>
                </TouchableOpacity>
                <Text style={styles.sumVal}>{calc.roundOff.toFixed(2)}</Text>
              </View>

              <View style={styles.grandRow}>
                <Text style={styles.grandLbl}>Grand Total</Text>
                <Text style={styles.grandVal}>{formatINR(calc.grandTotal)}</Text>
              </View>

              <Text style={[styles.gridLbl, { marginTop: SPACING.sm, marginBottom: 4 }]}>PAYMENT SPLIT</Text>
              <View style={styles.quickPayRow}>
                {['CASH', 'UPI', 'BANK', 'DUE'].map((m) => (
                  <TouchableOpacity key={m} style={styles.quickPayChip} onPress={() => quickFillPayment(m)}>
                    <Text style={styles.quickPayTxt} allowFontScaling={false}>
                      {m}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={styles.threeCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gridLbl}>CASH (₹)</Text>
                  <TextInput
                    style={styles.gridInput}
                    keyboardType="numeric"
                    value={payCash}
                    onChangeText={(v) => { setPayAutoCash(false); setPayCash(v); }}
                    placeholder="0"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gridLbl}>UPI (₹)</Text>
                  <TextInput
                    style={styles.gridInput}
                    keyboardType="numeric"
                    value={payUpi}
                    onChangeText={(v) => { setPayAutoCash(false); setPayUpi(v); }}
                    placeholder="0"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.gridLbl}>BANK (₹)</Text>
                  <TextInput
                    style={styles.gridInput}
                    keyboardType="numeric"
                    value={payBank}
                    onChangeText={(v) => { setPayAutoCash(false); setPayBank(v); }}
                    placeholder="0"
                  />
                </View>
              </View>

              <View
                style={[
                  styles.settlePill,
                  isOverpaid ? styles.settleErr : balanceDue > 0 ? styles.settleWarn : styles.settleOk,
                ]}
              >
                <Text
                  style={[
                    styles.settleTxt,
                    isOverpaid
                      ? { color: COLORS.dangerText }
                      : balanceDue > 0
                      ? { color: COLORS.warningText }
                      : { color: COLORS.successText },
                  ]}
                >
                  {isOverpaid
                    ? `Overpaid by ${formatINR(paidTotal - calc.grandTotal)}`
                    : balanceDue > 0
                    ? `Balance Due (Udhaari): ${formatINR(balanceDue)}`
                    : `Fully Settled ${formatINR(paidTotal)}`}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.returnLink}
                onPress={() => router.push('/return-exchange')}
              >
                <Ionicons name="repeat-outline" size={14} color={COLORS.tealDark} />
                <Text style={styles.returnLinkTxt} allowFontScaling={false}>
                  Need Return / Exchange?
                </Text>
                <Ionicons name="chevron-forward-outline" size={14} color={COLORS.tealDark} />
              </TouchableOpacity>
            </FadeInView>
          </ScrollView>

          {/* Sticky Bottom Action Bar (Exact Spare Parts twin) */}
          <View style={[styles.stickyFooter, SHADOW_LG, { paddingBottom: Math.max(insets.bottom * 0.25, 10) }]}>
            <TouchableOpacity style={styles.previewBtn} onPress={handleOpenPreview}>
              <Ionicons name="eye-outline" size={18} color={COLORS.navy} />
              <Text style={styles.previewBtnTxt} allowFontScaling={false}>
                Preview
              </Text>
            </TouchableOpacity>
            <AnimatedPressable
              containerStyle={{ flex: 1.8 }}
              style={[styles.submitBtn, saving && { opacity: 0.7 }]}
              onPress={handleCreateQuickBill}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Ionicons name="print-outline" size={18} color={COLORS.white} />
                  <Text style={styles.submitText} allowFontScaling={false}>
                    Save &amp; Print • {formatINR(calc.grandTotal)}
                  </Text>
                </>
              )}
            </AnimatedPressable>
          </View>
        </KeyboardAvoidingView>
      )}

      <BillPreviewModal
        visible={Boolean(savedReceipt)}
        onClose={() => setSavedReceipt(null)}
        billData={savedReceipt}
        shopProfile={shopProfile}
        initialSettings={printSettings}
        onSettingsChanged={setPrintSettings}
      />

      <Modal visible={settingsModalOpen} transparent animationType="slide" onRequestClose={() => setSettingsModalOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 16, 22), maxHeight: '85%' }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHeadRow}>
              <Text style={styles.modalTitle} numberOfLines={1}>
                Print Setup ({templateMeta.shortName})
              </Text>
              <TouchableOpacity onPress={() => setSettingsModalOpen(false)} style={styles.closeBtn}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ width: '100%' }} showsVerticalScrollIndicator={false}>
              <PrinterSettingsCard />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  controlDeck: {
    backgroundColor: COLORS.card,
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: SPACING.sm,
    zIndex: 5,
  },
  ctrlRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  segMini: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.sm + 2,
    padding: 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segMiniOpt: {
    paddingHorizontal: 10,
    minHeight: 30,
    borderRadius: RADIUS.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segMiniOptActive: { backgroundColor: COLORS.navy },
  segMiniTxt: { fontSize: 11, fontWeight: '800', color: COLORS.navyMid },
  segMiniTxtActive: { color: COLORS.white },
  ctrlPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 34,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  ctrlPillGst: { backgroundColor: COLORS.tealSoft, borderColor: COLORS.tealBorder },
  ctrlPillNonGst: { backgroundColor: COLORS.warningBg, borderColor: COLORS.warningBorder },
  ctrlPillTxt: { fontSize: 11.5, fontWeight: '800' },
  printPill: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    minHeight: 34,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  printPillTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.navy },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm, gap: SPACING.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  secTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, flexShrink: 1 },
  twoCol: { flexDirection: 'row', gap: SPACING.sm },
  threeCol: { flexDirection: 'row', gap: SPACING.sm },
  tabular: { fontVariant: ['tabular-nums'] },
  suggestBox: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
    overflow: 'hidden',
  },
  suggestRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  suggestName: { flex: 1, fontSize: 12.5, fontWeight: '700', color: COLORS.navy, marginRight: 8 },
  searchActionRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  qrIconBtn: {
    width: 44,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 44,
    backgroundColor: COLORS.surfaceAlt,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  partRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  partName: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  partRate: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 11.5, color: COLORS.textSecondary },
  cartCard: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.sm + 2,
  },
  itemGrid: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm, alignItems: 'flex-end' },
  gridLbl: { fontSize: 10, fontWeight: '800', color: COLORS.textMuted, marginBottom: 3 },
  gridInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    height: 36,
    backgroundColor: COLORS.card,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navy,
    fontVariant: ['tabular-nums'],
  },
  gridInputLocked: { backgroundColor: COLORS.canvas, color: COLORS.textSecondary },
  gridVal: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSecondary, fontVariant: ['tabular-nums'] },
  lineTotalTxt: { fontSize: 14, fontWeight: '800', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 44,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 5, gap: SPACING.sm },
  sumLbl: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  sumVal: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  sumInput: {
    width: 92,
    height: 36,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    textAlign: 'right',
    fontWeight: '700',
    fontSize: 13.5,
    color: COLORS.navy,
    backgroundColor: COLORS.surfaceAlt,
    fontVariant: ['tabular-nums'],
  },
  miniSeg: { flexDirection: 'row', borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.sm, overflow: 'hidden' },
  miniSegBtn: { paddingHorizontal: 8, paddingVertical: 3, backgroundColor: COLORS.canvas },
  miniSegActive: { backgroundColor: COLORS.navy },
  miniSegTxt: { fontSize: 11, fontWeight: '800', color: COLORS.navyMid },
  capNote: { fontSize: 10.5, fontWeight: '700', color: COLORS.warningText },
  roundToggle: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SPACING.sm,
    marginTop: 4,
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: COLORS.navy,
  },
  grandLbl: { fontSize: 15, fontWeight: '900', color: COLORS.navy },
  grandVal: { fontSize: 20, fontWeight: '900', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  quickPayRow: { flexDirection: 'row', gap: 6, marginBottom: SPACING.sm },
  quickPayChip: { flex: 1, minHeight: 34, borderRadius: RADIUS.sm, backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  quickPayTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.navy },
  settlePill: { marginTop: SPACING.sm, paddingVertical: 7, paddingHorizontal: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, alignItems: 'center' },
  settleOk: { backgroundColor: COLORS.successBg, borderColor: COLORS.successBorder },
  settleWarn: { backgroundColor: COLORS.warningBg, borderColor: COLORS.warningBorder },
  settleErr: { backgroundColor: COLORS.dangerBg, borderColor: COLORS.dangerBorder },
  settleTxt: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  returnLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: SPACING.sm + 2,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.canvas,
  },
  returnLinkTxt: { fontSize: 12, fontWeight: '700', color: COLORS.tealDark },
  stickyFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.sm + 2,
  },
  previewBtn: {
    flex: 0.9,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.surfaceAlt,
  },
  previewBtnTxt: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
  },
  submitText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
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
    paddingTop: SPACING.md,
    alignItems: 'center',
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
    marginBottom: SPACING.md,
  },
  modalHeadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    marginBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  modalTitle: { flex: 1, fontSize: 17, fontWeight: '800', color: COLORS.navy },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
