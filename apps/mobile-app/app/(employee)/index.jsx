import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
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
  getCachedShopProfile,
  listCachedCustomers,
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

const MAX_DISCOUNT_PCT = 10;
const DISCOUNT_PRESETS = ['0', '2', '5', '10'];
const PAY_MODES = [
  { key: 'CASH', label: 'Cash', icon: 'cash-outline' },
  { key: 'UPI', label: 'UPI', icon: 'phone-portrait-outline' },
  { key: 'UDHAARI', label: 'Udhaari', icon: 'time-outline' },
  { key: 'DRAFT', label: 'Draft', icon: 'document-outline' },
];

function getInitials(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function EmployeeQuickBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const [billModule, setBillModule] = useState('CYCLES'); // 'CYCLES' | 'SPARE'
  const [frameQuery, setFrameQuery] = useState('');
  const [cart, setCart] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerMobile, setNewCustomerMobile] = useState('');
  const [payMode, setPayMode] = useState('CASH');
  const [discountPct, setDiscountPct] = useState('0');
  const [saving, setSaving] = useState(false);
  const [session, setSession] = useState(null);
  const [shopProfile, setShopProfile] = useState(null);
  const [printSettings, setPrintSettings] = useState(null);
  const [invoiceType, setInvoiceType] = useState('RETAIL');
  const [billingMode, setBillingMode] = useState('GST');
  const [savedReceipt, setSavedReceipt] = useState(null);
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  const loadState = useCallback(async () => {
    const [status, pending, custs, sess, sp, pSet] = await Promise.all([
      getConnectionStatus(),
      getPendingSyncCount(),
      listCachedCustomers(''),
      getAuthSession(),
      getCachedShopProfile(),
      getPrintSettings(),
    ]);
    setConn(status);
    setPendingCount(pending);
    setCustomers(custs.filter((c) => !c.is_walkin && String(c.phone || '').replace(/\D/g, '').length >= 10));
    setSession(sess);
    setShopProfile(sp);
    setPrintSettings(pSet);
    const gstSt = String(sp?.firm_gst_type || sp?.gst_status || '').toUpperCase();
    if (gstSt === 'NON_GST') {
      setBillingMode('NON_GST');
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

  const addUnit = (unit) => {
    if (!unit) return;
    setCart((prev) => {
      if (prev.some((x) => x.frame_number === unit.frame_number)) {
        Alert.alert('Duplicate', `Frame ${unit.frame_number} is already in cart.`);
        return prev;
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
    billingMode,
    discountType: 'PERCENT',
    discountValue: cappedPct,
  });
  const gstAmt = billTotals.gstAmount;
  const grandTotal = billTotals.grandTotal;
  const mobileDigits = String(newCustomerMobile || '').replace(/\D/g, '');
  const isMobileValid = /^[6-9]\d{9}$/.test(mobileDigits);

  const handleCreateQuickBill = async () => {
    if (saving) return;
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Scan or add at least one cycle.');
      return;
    }

    const selectedDigits = String(selectedCustomer?.phone || '').replace(/\D/g, '');
    const typedDigits = mobileDigits;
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

    setSaving(true);
    try {
      const paidAmount = payMode === 'UDHAARI' || payMode === 'DRAFT' ? 0 : grandTotal;
      const balanceAmount = toMoney(Math.max(0, grandTotal - paidAmount));
      const localRefNo = generateLocalRef('DRAFT');
      const cleanCustName = selectedCustomer?.name || newCustomerName.trim() || `Customer (${typedDigits})`;
      const cleanCustPhone = selectedCustomer?.whatsapp_no || selectedCustomer?.phone || typedDigits;
      const receiptSnapshot = {
        invoiceNo: localRefNo,
        invoiceDate: new Date().toISOString(),
        invoiceType,
        billingMode,
        shopName: shopProfile?.name || session?.shop?.name || 'CyclePro Shop',
        salesmanName: session?.user?.full_name || '',
        customerName: cleanCustName,
        phone: cleanCustPhone,
        customerCurrentBalance: Number(selectedCustomer?.current_balance || 0),
        items: billTotals.computedItems,
        subtotal: billTotals.subtotal,
        discountAmount: billTotals.discountAmount,
        grandTotal,
        paidAmount,
        balanceAmount,
        gstTotal: gstAmt,
        cgstAmount: billTotals.cgstAmount,
        sgstAmount: billTotals.sgstAmount,
        gstRateLabel: billTotals.gstRateLabel,
        paymentMode: payMode,
        splitPayments: {
          cash_amount: payMode === 'CASH' ? paidAmount : 0,
          upi_amount: payMode === 'UPI' ? paidAmount : 0,
          bank_amount: 0,
        },
        isOfflineDraft: true,
      };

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
            gst_rate: resolveUnitGstRate(u, billingMode),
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

  const handleOpenPreview = () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Add a cycle first to preview the bill.');
      return;
    }
    setSavedReceipt({
      invoiceNo: 'DRAFT-PREVIEW',
      invoiceDate: new Date().toISOString(),
      invoiceType,
      billingMode,
      shopName: shopProfile?.name || session?.shop?.name || 'CyclePro Shop',
      salesmanName: session?.user?.full_name || '',
      customerName: selectedCustomer?.name || newCustomerName.trim() || 'Walk-in Customer',
      phone: selectedCustomer?.phone || newCustomerMobile.trim() || '',
      customerCurrentBalance: Number(selectedCustomer?.current_balance || 0),
      items: billTotals.computedItems,
      subtotal: billTotals.subtotal,
      discountAmount: billTotals.discountAmount,
      grandTotal,
      paidAmount: payMode === 'UDHAARI' || payMode === 'DRAFT' ? 0 : grandTotal,
      balanceAmount: payMode === 'UDHAARI' || payMode === 'DRAFT' ? grandTotal : 0,
      gstTotal: gstAmt,
      cgstAmount: billTotals.cgstAmount,
      sgstAmount: billTotals.sgstAmount,
      gstRateLabel: billTotals.gstRateLabel,
      paymentMode: payMode,
      isOfflineDraft: true,
    });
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
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            contentContainerStyle={styles.container}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* 1. Scan & Cart Card */}
            <FadeInView duration={200} style={[styles.card, SHADOW]}>
              <View style={styles.cardHead}>
                <View style={styles.headIconBadge}>
                  <Ionicons name="barcode-outline" size={16} color={COLORS.teal} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Cycle Items
                  </Text>
                  <Text style={styles.cardSub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {cart.length === 0
                      ? 'Scan frame QR or enter last 4 digits'
                      : `${cart.length} unit${cart.length === 1 ? '' : 's'} ready to bill`}
                  </Text>
                </View>
                {cart.length > 0 ? (
                  <TouchableOpacity
                    style={styles.clearCartBtn}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setCart([]);
                    }}
                  >
                    <Ionicons name="close-circle-outline" size={14} color={COLORS.danger} />
                    <Text style={styles.clearCartTxt} allowFontScaling={false}>
                      Clear
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Hero QR Scan CTA */}
              <AnimatedPressable style={styles.scanHeroBtn} onPress={handleScan}>
                <View style={styles.scanHeroIcon}>
                  <Ionicons name="qr-code-outline" size={20} color={COLORS.teal} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.scanHeroTitle} allowFontScaling={false}>
                    Scan Cycle Frame QR
                  </Text>
                  <Text style={styles.scanHeroSub} allowFontScaling={false}>
                    Auto-fills model, frame, E-Cycle serials &amp; GST
                  </Text>
                </View>
                <Ionicons name="chevron-forward-outline" size={18} color={COLORS.tealLight} />
              </AnimatedPressable>

              {/* Manual Frame Lookup Row */}
              <View style={styles.lookupRow}>
                <View style={styles.inputIconWrap}>
                  <Ionicons name="search-outline" size={16} color={COLORS.textMuted} />
                  <TextInput
                    style={styles.inputBare}
                    value={frameQuery}
                    onChangeText={setFrameQuery}
                    onSubmitEditing={handleManualAdd}
                    returnKeyType="done"
                    placeholder="Frame no. or last 4 digits..."
                    placeholderTextColor={COLORS.textMuted}
                    autoCapitalize="characters"
                  />
                  {frameQuery.length > 0 ? (
                    <TouchableOpacity onPress={() => setFrameQuery('')} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                      <Ionicons name="close-circle" size={16} color={COLORS.textMuted} />
                    </TouchableOpacity>
                  ) : null}
                </View>
                <AnimatedPressable style={styles.addBtn} onPress={handleManualAdd}>
                  <Ionicons name="add-outline" size={18} color={COLORS.white} />
                  <Text style={styles.addText} allowFontScaling={false}>
                    Add
                  </Text>
                </AnimatedPressable>
              </View>

              {cart.length === 0 ? (
                <View style={styles.emptyCart}>
                  <View style={styles.emptyIconCircle}>
                    <Ionicons name="bicycle-outline" size={22} color={COLORS.teal} />
                  </View>
                  <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Cart is empty
                  </Text>
                  <Text style={styles.emptySub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Tap Scan QR above or enter a frame number
                  </Text>
                  <TouchableOpacity
                    style={styles.browseStockLink}
                    onPress={() => router.push('/(employee)/stock-check')}
                  >
                    <Ionicons name="list-outline" size={14} color={COLORS.tealDark} />
                    <Text style={styles.browseStockTxt} allowFontScaling={false}>
                      Browse Stock List
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.cartList}>
                  {cart.map((u, idx) => (
                    <View key={u.frame_number} style={styles.cartCard}>
                      <View style={styles.cartAccent} />
                      <View style={styles.cartBody}>
                        <View style={styles.cartTopLine}>
                          <Text
                            style={styles.cartName}
                            numberOfLines={1}
                            ellipsizeMode="tail"
                            maxFontSizeMultiplier={MAX_FONT_SCALE}
                          >
                            {idx + 1}. {[u.brand_name, u.model_name].filter(Boolean).join(' ')}
                          </Text>
                          <Text style={styles.cartPrice} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                            {formatINR(u.selling_price || u.mrp)}
                          </Text>
                        </View>

                        <View style={styles.cartMetaLine}>
                          <View style={styles.framePill}>
                            <Text style={styles.framePillTxt} numberOfLines={1} allowFontScaling={false}>
                              {u.frame_number}
                            </Text>
                          </View>
                          <View style={styles.lockBadge}>
                            <Ionicons name="lock-closed-outline" size={9.5} color={COLORS.navyMid} />
                            <Text style={styles.lockBadgeText} allowFontScaling={false}>
                              HSN {u.hsn_code || '87120010'}
                            </Text>
                          </View>
                          {billingMode === 'GST' ? (
                            <View style={styles.lockBadge}>
                              <Text style={styles.lockBadgeText} allowFontScaling={false}>
                                GST {resolveUnitGstRate(u, billingMode)}%
                              </Text>
                            </View>
                          ) : null}
                          <TouchableOpacity
                            onPress={() => setCart((p) => p.filter((x) => x.frame_number !== u.frame_number))}
                            style={styles.removeBtn}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          >
                            <Ionicons name="trash-outline" size={15} color={COLORS.danger} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </FadeInView>

            {/* 2. Customer Card */}
            <FadeInView delay={35} duration={200} style={[styles.card, SHADOW]}>
              <View style={styles.cardHead}>
                <View style={styles.headIconBadge}>
                  <Ionicons name="person-outline" size={16} color={COLORS.teal} />
                </View>
                <Text style={[styles.cardTitle, { flex: 1 }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Customer Details
                </Text>
                <View style={styles.reqPill}>
                  <Text style={styles.reqPillTxt} allowFontScaling={false}>
                    Mobile Required *
                  </Text>
                </View>
              </View>

              {selectedCustomer ? (
                <View style={styles.selectedCard}>
                  <View style={styles.custAvatar}>
                    <Text style={styles.custAvatarTxt} allowFontScaling={false}>
                      {getInitials(selectedCustomer.name)}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.selName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {selectedCustomer.name}
                    </Text>
                    <Text style={styles.selPhone} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      +91 {selectedCustomer.phone}
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.changeCustBtn}
                    onPress={() => setSelectedCustomer(null)}
                  >
                    <Text style={styles.changeCustTxt} allowFontScaling={false}>
                      Change
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: SPACING.sm }}>
                  <View style={[styles.inputIconWrap, isMobileValid && styles.inputValid]}>
                    <Ionicons
                      name="call-outline"
                      size={16}
                      color={isMobileValid ? COLORS.success : COLORS.textMuted}
                    />
                    <TextInput
                      style={[styles.inputBare, styles.tabular]}
                      value={newCustomerMobile}
                      onChangeText={(v) => setNewCustomerMobile(v.replace(/\D/g, '').slice(0, 10))}
                      keyboardType="phone-pad"
                      maxLength={10}
                      placeholder="10-Digit Mobile No. *"
                      placeholderTextColor={COLORS.textMuted}
                    />
                    {isMobileValid ? (
                      <Ionicons name="checkmark-circle" size={17} color={COLORS.success} />
                    ) : (
                      <Text style={styles.digitCounter} allowFontScaling={false}>
                        {mobileDigits.length}/10
                      </Text>
                    )}
                  </View>

                  <View style={styles.inputIconWrap}>
                    <Ionicons name="person-add-outline" size={16} color={COLORS.textMuted} />
                    <TextInput
                      style={styles.inputBare}
                      value={newCustomerName}
                      onChangeText={setNewCustomerName}
                      placeholder={
                        payMode === 'UDHAARI'
                          ? 'Customer Name (Required for Udhaari) *'
                          : 'Customer Name (Optional)'
                      }
                      placeholderTextColor={COLORS.textMuted}
                    />
                  </View>

                  {customers.length > 0 ? (
                    <View style={styles.recentWrap}>
                      <Text style={styles.microLabel} allowFontScaling={false}>
                        RECENT CUSTOMERS
                      </Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: 6, paddingTop: 4 }}
                      >
                        {customers.slice(0, 8).map((c) => (
                          <TouchableOpacity
                            key={c.id}
                            style={styles.recentChip}
                            onPress={() => {
                              Haptics.selectionAsync().catch(() => {});
                              setSelectedCustomer(c);
                            }}
                          >
                            <View style={styles.miniAvatar}>
                              <Text style={styles.miniAvatarTxt} allowFontScaling={false}>
                                {getInitials(c.name)}
                              </Text>
                            </View>
                            <Text style={styles.recentChipTxt} numberOfLines={1} allowFontScaling={false}>
                              {c.name}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </ScrollView>
                    </View>
                  ) : null}
                </View>
              )}
            </FadeInView>

            {/* 3. Payment & Staff Discount Card */}
            <FadeInView delay={65} duration={200} style={[styles.card, SHADOW]}>
              <View style={styles.cardHead}>
                <View style={styles.headIconBadge}>
                  <Ionicons name="wallet-outline" size={16} color={COLORS.teal} />
                </View>
                <Text style={[styles.cardTitle, { flex: 1 }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Payment &amp; Discount
                </Text>
                <View style={styles.capChip}>
                  <Ionicons name="lock-closed-outline" size={10} color={COLORS.warningText} />
                  <Text style={styles.capChipText} allowFontScaling={false}>
                    Max {MAX_DISCOUNT_PCT}%
                  </Text>
                </View>
              </View>

              <Text style={styles.microLabel} allowFontScaling={false}>
                PAYMENT MODE
              </Text>
              <View style={styles.modeGrid}>
                {PAY_MODES.map((m) => {
                  const active = payMode === m.key;
                  return (
                    <TouchableOpacity
                      key={m.key}
                      style={[styles.modeTile, active && styles.modeTileActive]}
                      onPress={() => {
                        Haptics.selectionAsync().catch(() => {});
                        setPayMode(m.key);
                      }}
                    >
                      <Ionicons
                        name={m.icon}
                        size={17}
                        color={active ? COLORS.white : COLORS.navyMid}
                      />
                      <Text
                        style={[styles.modeTileTxt, active && styles.modeTileTxtActive]}
                        allowFontScaling={false}
                      >
                        {m.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View style={styles.discBlock}>
                <View style={styles.discHeadRow}>
                  <Text style={styles.microLabel} allowFontScaling={false}>
                    STAFF DISCOUNT (%)
                  </Text>
                  <View style={styles.discPresets}>
                    {DISCOUNT_PRESETS.map((preset) => {
                      const active = String(Number(discountPct || 0)) === preset;
                      return (
                        <TouchableOpacity
                          key={preset}
                          style={[styles.presetChip, active && styles.presetChipActive]}
                          onPress={() => {
                            Haptics.selectionAsync().catch(() => {});
                            setDiscountPct(preset);
                          }}
                        >
                          <Text
                            style={[styles.presetTxt, active && { color: COLORS.white }]}
                            allowFontScaling={false}
                          >
                            {preset}%
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.discInputRow}>
                  <Text style={styles.discHelp} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Custom % (capped at {MAX_DISCOUNT_PCT}%)
                  </Text>
                  <View style={styles.discInputBox}>
                    <TextInput
                      style={styles.discInput}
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
                    <Text style={styles.discPctSign} allowFontScaling={false}>
                      %
                    </Text>
                  </View>
                </View>
              </View>

              {/* Live Tax & Total Breakdown */}
              <View style={styles.summaryBox}>
                <View style={styles.sumLine}>
                  <Text style={styles.sumLbl}>Subtotal</Text>
                  <Text style={styles.sumVal}>{formatINR(billTotals.subtotal)}</Text>
                </View>
                {billTotals.discountAmount > 0 ? (
                  <View style={styles.sumLine}>
                    <Text style={[styles.sumLbl, { color: COLORS.successText }]}>
                      Discount ({cappedPct}%)
                    </Text>
                    <Text style={[styles.sumVal, { color: COLORS.successText }]}>
                      -{formatINR(billTotals.discountAmount)}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.sumLine}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Ionicons name="lock-closed-outline" size={11} color={COLORS.textSecondary} />
                    <Text style={styles.sumLbl}>
                      {billingMode === 'GST' ? `${billTotals.gstRateLabel}` : 'Bill of Supply (0% GST)'}
                    </Text>
                  </View>
                  <Text style={styles.sumVal}>{formatINR(gstAmt)}</Text>
                </View>
                <View style={[styles.sumLine, styles.sumGrandRow]}>
                  <Text style={styles.sumGrandLbl}>Payable Total</Text>
                  <Text style={styles.sumGrandVal}>{formatINR(grandTotal)}</Text>
                </View>
              </View>

              {/* More Billing Links */}
              <View style={styles.linkGrid}>
                <TouchableOpacity
                  style={styles.linkCard}
                  onPress={() => router.push('/sales-entry')}
                >
                  <Ionicons name="git-compare-outline" size={15} color={COLORS.tealDark} />
                  <Text style={styles.linkCardTxt} allowFontScaling={false} numberOfLines={1}>
                    Split Payment
                  </Text>
                  <Ionicons name="chevron-forward-outline" size={14} color={COLORS.textMuted} />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.linkCard}
                  onPress={() => router.push('/return-exchange')}
                >
                  <Ionicons name="repeat-outline" size={15} color={COLORS.tealDark} />
                  <Text style={styles.linkCardTxt} allowFontScaling={false} numberOfLines={1}>
                    Return / Exch.
                  </Text>
                  <Ionicons name="chevron-forward-outline" size={14} color={COLORS.textMuted} />
                </TouchableOpacity>
              </View>
            </FadeInView>
          </ScrollView>

          {/* Sticky Elevated Checkout Footer */}
          <View style={[styles.stickyFooter, SHADOW_LG, { paddingBottom: Math.max(insets.bottom * 0.25, 10) }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={styles.footerLabel} allowFontScaling={false}>
                  {cart.length} {cart.length === 1 ? 'cycle' : 'cycles'}
                </Text>
                <View style={styles.footerModePill}>
                  <Text style={styles.footerModeTxt} allowFontScaling={false}>
                    {payMode}
                  </Text>
                </View>
              </View>
              <Text
                style={styles.footerVal}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {formatINR(grandTotal)}
              </Text>
            </View>

            <TouchableOpacity style={styles.previewBtn} onPress={handleOpenPreview}>
              <Ionicons name="eye-outline" size={17} color={COLORS.navy} />
              <Text style={styles.previewBtnTxt} allowFontScaling={false}>
                Preview
              </Text>
            </TouchableOpacity>

            <AnimatedPressable
              style={[styles.checkoutBtn, saving && { opacity: 0.7 }]}
              onPress={handleCreateQuickBill}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={COLORS.white} size="small" />
              ) : (
                <>
                  <Ionicons name="print-outline" size={17} color={COLORS.white} />
                  <Text style={styles.checkoutText} allowFontScaling={false}>
                    Save &amp; Print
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
              <TouchableOpacity
                onPress={() => setSettingsModalOpen(false)}
                style={styles.closeBtn}
              >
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
  ctrlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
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
  container: {
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
    gap: SPACING.md,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.md + 2,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SPACING.sm + 2,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  headIconBadge: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm + 2,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  cardTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  cardSub: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '500', marginTop: 1 },
  clearCartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.dangerBg,
  },
  clearCartTxt: { fontSize: 11, fontWeight: '800', color: COLORS.danger },
  scanHeroBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.lg,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 4,
  },
  scanHeroIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  scanHeroTitle: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  scanHeroSub: { color: COLORS.tealLight, fontSize: 11, fontWeight: '500', marginTop: 1 },
  lookupRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  inputIconWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm + 4,
    height: 46,
    backgroundColor: COLORS.surfaceAlt,
  },
  inputValid: { borderColor: COLORS.successBorder, backgroundColor: COLORS.successBg },
  inputBare: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    paddingVertical: 0,
  },
  tabular: { fontVariant: ['tabular-nums'] },
  digitCounter: { fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted, fontVariant: ['tabular-nums'] },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md + 2,
    height: 46,
    borderRadius: RADIUS.md,
  },
  addText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
  emptyCart: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.lg,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: COLORS.borderStrong,
    gap: 4,
  },
  emptyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  emptySub: { fontSize: 11.5, color: COLORS.textSecondary, textAlign: 'center' },
  browseStockLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
    paddingHorizontal: SPACING.md,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
  },
  browseStockTxt: { fontSize: 12, fontWeight: '800', color: COLORS.tealDark },
  cartList: { gap: SPACING.sm },
  cartCard: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  cartAccent: { width: 4, backgroundColor: COLORS.teal },
  cartBody: { flex: 1, minWidth: 0, paddingHorizontal: SPACING.sm + 4, paddingVertical: SPACING.sm + 2, gap: 6 },
  cartTopLine: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  cartName: { flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  cartPrice: { fontSize: 14.5, fontWeight: '900', color: COLORS.navy, fontVariant: ['tabular-nums'], flexShrink: 0 },
  cartMetaLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  framePill: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
    maxWidth: '58%',
  },
  framePillTxt: { fontSize: 10.5, fontWeight: '700', color: COLORS.navyMid, fontVariant: ['tabular-nums'] },
  lockBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
  },
  lockBadgeText: { fontSize: 9.5, fontWeight: '700', color: COLORS.textSecondary },
  removeBtn: {
    marginLeft: 'auto',
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reqPill: {
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  reqPillTxt: { fontSize: 10, fontWeight: '800', color: COLORS.warningText },
  selectedCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    borderRadius: RADIUS.lg,
    padding: SPACING.sm + 2,
  },
  custAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.teal,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  custAvatarTxt: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
  selName: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  selPhone: { fontSize: 12, fontWeight: '600', color: COLORS.tealDark, fontVariant: ['tabular-nums'], marginTop: 1 },
  changeCustBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
  },
  changeCustTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.tealDark },
  recentWrap: { paddingTop: 2 },
  microLabel: { fontSize: 10, fontWeight: '800', color: COLORS.textMuted, letterSpacing: 0.5 },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingLeft: 4,
    paddingRight: 10,
    paddingVertical: 4,
    maxWidth: 150,
  },
  miniAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniAvatarTxt: { color: COLORS.white, fontSize: 9.5, fontWeight: '800' },
  recentChipTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.navy },
  capChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  capChipText: { fontSize: 10, fontWeight: '800', color: COLORS.warningText },
  modeGrid: { flexDirection: 'row', gap: 6 },
  modeTile: {
    flex: 1,
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 6,
  },
  modeTileActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  modeTileTxt: { fontSize: 11, fontWeight: '800', color: COLORS.navyMid },
  modeTileTxtActive: { color: COLORS.white },
  discBlock: {
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.sm + 2,
    gap: SPACING.sm,
  },
  discHeadRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  discPresets: { flexDirection: 'row', gap: 5 },
  presetChip: {
    paddingHorizontal: 9,
    minHeight: 28,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  presetTxt: { fontSize: 11, fontWeight: '800', color: COLORS.navyMid },
  discInputRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  discHelp: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary, flex: 1 },
  discInputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    height: 36,
    minWidth: 74,
  },
  discInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.navy,
    textAlign: 'right',
    paddingVertical: 0,
    fontVariant: ['tabular-nums'],
  },
  discPctSign: { fontSize: 12.5, fontWeight: '800', color: COLORS.textMuted, marginLeft: 3 },
  summaryBox: {
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.sm + 4,
    gap: 5,
  },
  sumLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  sumLbl: { fontSize: 12.5, fontWeight: '600', color: COLORS.textSecondary },
  sumVal: { fontSize: 13, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  sumGrandRow: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderStrong,
    paddingTop: 6,
    marginTop: 2,
  },
  sumGrandLbl: { fontSize: 14, fontWeight: '900', color: COLORS.navy },
  sumGrandVal: { fontSize: 16, fontWeight: '900', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  linkGrid: { flexDirection: 'row', gap: SPACING.sm },
  linkCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceAlt,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm + 2,
    minHeight: 40,
  },
  linkCardTxt: { flex: 1, fontSize: 12, fontWeight: '700', color: COLORS.navy },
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
  footerLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  footerModePill: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: COLORS.tealSoft,
  },
  footerModeTxt: { fontSize: 9, fontWeight: '800', color: COLORS.tealDark },
  footerVal: {
    fontSize: 20,
    fontWeight: '900',
    color: COLORS.navy,
    fontVariant: ['tabular-nums'],
  },
  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm + 4,
    height: SPACING.touchLg,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  previewBtnTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  checkoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md + 2,
    height: SPACING.touchLg,
    borderRadius: RADIUS.md,
    minWidth: 128,
  },
  checkoutText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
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
