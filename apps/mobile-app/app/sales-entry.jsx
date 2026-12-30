import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  findUnitByFrameLocal,
  getCachedInvoiceTemplates,
  getCachedPaymentAccounts,
  getCachedShopProfile,
  listCachedCustomers,
  listCachedUnits,
  reserveLocalUnit,
  saveLocalDraftInvoice,
} from '../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../src/db/syncQueue';
import { runFullSync } from '../src/sync/syncEngine';
import { getAuthSession } from '../src/storage/secure';
import { setScanCallback } from '../src/utils/scanBus';
import { calculateBillTotals, resolveUnitGstRate, toMoney } from '../src/utils/tax';
import { formatINR } from '../src/utils/format';
import {
  buildTemplateChoices,
  getPrintSettings,
  resolveActiveTemplate,
  savePrintSettings,
} from '../src/printing/printSettings';
import BillPreviewModal from '../src/printing/BillPreviewModal';
import PrinterSettingsCard from '../src/printing/PrinterSettingsCard';
import ModuleSwitch from '../src/components/ModuleSwitch';
import SparePartsSalePanel from '../src/components/spareParts/SparePartsSalePanel';
import { showToast } from '../src/components/Toast';
import { AnimatedPressable, FadeInView } from '../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../src/theme';

const MAX_EMPLOYEE_DISCOUNT_PCT = 10;

function makeBlankRow(defaultGst = 5) {
  return {
    row_key: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    id: null,
    variant_id: null,
    is_manual: true,
    brand_name: '',
    model_name: '',
    size: '26T',
    color: '',
    frame_number: '',
    hsn_code: '87120010',
    is_e_cycle: 0,
    battery_no: '',
    charger_no: '',
    motor_no: '',
    qty: 1,
    selling_price: '',
    item_discount: '',
    gst_rate: String(defaultGst),
  };
}

function unitToRow(unit, billingMode) {
  const rate = resolveUnitGstRate(unit, billingMode);
  return {
    row_key: unit.id || `${unit.frame_number}-${Date.now()}`,
    id: unit.id || null,
    variant_id: unit.variant_id || null,
    is_manual: false,
    brand_name: unit.brand_name || '',
    model_name: unit.model_name || 'Cycle',
    size: unit.size || '26T',
    color: unit.color || '',
    frame_number: unit.frame_number || '',
    hsn_code: unit.hsn_code || '87120010',
    is_e_cycle: unit.is_e_cycle ? 1 : 0,
    battery_no: unit.battery_no || '',
    charger_no: unit.charger_no || '',
    motor_no: unit.motor_no || '',
    qty: 1,
    selling_price: String(unit.selling_price || unit.mrp || ''),
    item_discount: '',
    gst_rate: String(billingMode === 'GST' ? rate : 0),
  };
}

export default function SalesEntryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();

  const [session, setSession] = useState(null);
  const [shopProfile, setShopProfile] = useState(null);
  const [printSettings, setPrintSettings] = useState(null);
  const [syncedTemplates, setSyncedTemplates] = useState([]);
  const [paymentAccounts, setPaymentAccounts] = useState([]);
  const [saleModule, setSaleModule] = useState(
    String(params.module || '').toUpperCase() === 'SPARE' ? 'SPARE' : 'CYCLES'
  ); // 'CYCLES' | 'SPARE'

  useEffect(() => {
    if (String(params.module || '').toUpperCase() === 'SPARE') {
      setSaleModule('SPARE');
    }
  }, [params.module]);

  // POS Top Controls
  const [activeDraftNo, setActiveDraftNo] = useState('');
  const [invoiceType, setInvoiceType] = useState('RETAIL'); // 'RETAIL' | 'WHOLESALE'
  const [billingMode, setBillingMode] = useState('GST'); // 'GST' | 'NON_GST'

  // Customer Card
  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [showAddress, setShowAddress] = useState(false);
  const [showCustSuggest, setShowCustSuggest] = useState(false);

  // Stock & Items
  const [availableStock, setAvailableStock] = useState([]);
  const [stockPickerOpen, setStockPickerOpen] = useState(false);
  const [stockSearch, setStockSearch] = useState('');
  const [frameInput, setFrameInput] = useState('');
  const [cart, setCart] = useState([]);

  // E-Cycle serial edit modal
  const [ecycleEditKey, setEcycleEditKey] = useState(null);
  const [ecycleForm, setEcycleForm] = useState({ battery_no: '', charger_no: '', motor_no: '' });

  // Bill Summary & Split Payment
  const [billDiscType, setBillDiscType] = useState('FLAT'); // 'FLAT' | 'PERCENT'
  const [billDiscVal, setBillDiscVal] = useState('');
  const [fittingCharge, setFittingCharge] = useState('');
  const [autoRoundOff, setAutoRoundOff] = useState(false);
  const [manualRoundOff, setManualRoundOff] = useState('0');
  const [payAutoCash, setPayAutoCash] = useState(true);
  const [payCash, setPayCash] = useState('');
  const [payUpi, setPayUpi] = useState('');
  const [payBank, setPayBank] = useState('');
  const [selectedUpiAccountId, setSelectedUpiAccountId] = useState('');

  // Modals
  const [previewBill, setPreviewBill] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(null);

  const isOwner = String(session?.role || '').toUpperCase() === 'OWNER';
  const templateChoices = useMemo(() => buildTemplateChoices(syncedTemplates), [syncedTemplates]);
  const activeTemplateRaw = useMemo(
    () => resolveActiveTemplate(printSettings || {}, syncedTemplates),
    [printSettings, syncedTemplates]
  );
  const activeTemplate = useMemo(
    () =>
      templateChoices.find((t) => t.id === String(activeTemplateRaw?.id || '')) ||
      templateChoices[0] || { id: 'classic_boxed_gst_a4', name: 'Classic Boxed GST A4', shortName: 'Classic Boxed A4' },
    [templateChoices, activeTemplateRaw]
  );
  const upiAccounts = useMemo(
    () => paymentAccounts.filter((a) => String(a.account_type || '').toUpperCase() === 'UPI'),
    [paymentAccounts]
  );

  useEffect(() => {
    (async () => {
      const [sess, custList, availList, sp, pSet, accs, tpls] = await Promise.all([
        getAuthSession(),
        listCachedCustomers(''),
        listCachedUnits({ statusFilter: 'AVAILABLE', isOwner: false }),
        getCachedShopProfile(),
        getPrintSettings(),
        getCachedPaymentAccounts(),
        getCachedInvoiceTemplates().catch(() => []),
      ]);
      setSession(sess);
      setCustomers(custList.filter((c) => !c.is_walkin));
      setAvailableStock(availList);
      setShopProfile(sp);
      setPrintSettings(pSet);
      setSyncedTemplates(Array.isArray(tpls) ? tpls : []);
      setPaymentAccounts(accs);
      const firstUpi = accs.find((a) => String(a.account_type || '').toUpperCase() === 'UPI');
      if (firstUpi) setSelectedUpiAccountId(firstUpi.id);

      const shopGstStatus = String(sp?.firm_gst_type || sp?.gst_status || '').toUpperCase();
      const defaultMode = shopGstStatus === 'NON_GST' ? 'NON_GST' : 'GST';
      setBillingMode(defaultMode);

      if (params.frame) {
        const u = await findUnitByFrameLocal(
          String(params.frame),
          String(sess?.role || '').toUpperCase() === 'OWNER'
        );
        if (u && ['AVAILABLE', 'IN_STOCK'].includes(String(u.status || '').toUpperCase())) {
          setCart([unitToRow(u, defaultMode)]);
        }
      }
    })();
  }, [params.frame]);

  const calc = useMemo(() => {
    const normalizedItems = cart.map((r) => {
      const qty = invoiceType === 'WHOLESALE' ? Math.max(1, parseInt(r.qty, 10) || 1) : 1;
      const lineDisc = Math.max(0, Number(r.item_discount || 0) || 0);
      const perUnitDisc = qty > 0 ? toMoney(lineDisc / qty) : 0;
      return {
        ...r,
        qty,
        selling_price: Math.max(0, Number(r.selling_price || 0) || 0),
        item_discount: perUnitDisc,
        gst_rate: billingMode === 'GST' ? resolveUnitGstRate(r, billingMode) : 0,
      };
    });

    const totals = calculateBillTotals({
      items: normalizedItems,
      billingMode,
      discountType: billDiscType,
      discountValue: Number(billDiscVal || 0) || 0,
      additionalCharges: Number(fittingCharge || 0) || 0,
      roundOff: autoRoundOff ? 0 : Number(manualRoundOff || 0) || 0,
      autoRoundOff,
    });

    const effectiveDiscPct =
      totals.subtotal > 0 ? toMoney((totals.discountAmount / totals.subtotal) * 100) : 0;

    return {
      ...totals,
      normalizedItems,
      effectiveDiscPct,
      totalQty: normalizedItems.reduce((s, it) => s + it.qty, 0),
    };
  }, [cart, invoiceType, billingMode, billDiscType, billDiscVal, fittingCharge, autoRoundOff, manualRoundOff]);

  // Auto-fill Cash when user hasn't manually edited split payment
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

  const selectedUpiObj = upiAccounts.find((a) => a.id === selectedUpiAccountId) || null;

  const addUnitToCart = (unit) => {
    if (!unit) return;
    setCart((prev) => {
      if (unit.frame_number && prev.some((x) => x.frame_number === unit.frame_number)) {
        Alert.alert('Duplicate Blocked', `Frame ${unit.frame_number} is already in this bill.`);
        return prev;
      }
      return [...prev, unitToRow(unit, billingMode)];
    });
  };

  const handleOpenScanner = () => {
    setScanCallback((unit) => addUnitToCart(unit));
    router.push({ pathname: '/scanner', params: { mode: 'sale' } });
  };

  const handleManualAdd = async () => {
    if (!frameInput.trim()) {
      handleOpenScanner();
      return;
    }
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

  const updateRow = (rowKey, patch) => {
    setCart((prev) => prev.map((r) => (r.row_key === rowKey ? { ...r, ...patch } : r)));
  };

  const openEcycleEditor = (row) => {
    setEcycleEditKey(row.row_key);
    setEcycleForm({
      battery_no: row.battery_no || '',
      charger_no: row.charger_no || '',
      motor_no: row.motor_no || '',
    });
  };

  const saveEcycleSerials = () => {
    if (!ecycleEditKey) return;
    updateRow(ecycleEditKey, {
      is_e_cycle: 1,
      battery_no: ecycleForm.battery_no.trim(),
      charger_no: ecycleForm.charger_no.trim(),
      motor_no: ecycleForm.motor_no.trim(),
    });
    setEcycleEditKey(null);
  };

  const handleResetBill = () => {
    const doReset = () => {
      setActiveDraftNo('');
      setCart([]);
      setSelectedCustomer(null);
      setCustomerName('');
      setCustomerMobile('');
      setCustomerAddress('');
      setShowAddress(false);
      setBillDiscVal('');
      setFittingCharge('');
      setAutoRoundOff(false);
      setManualRoundOff('0');
      setPayAutoCash(true);
      setPayCash('');
      setPayUpi('');
      setPayBank('');
      setSavedNotice(null);
    };
    if (cart.length > 0) {
      Alert.alert('New Bill?', 'Clear current cart and start a fresh bill?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: doReset },
      ]);
    } else {
      doReset();
    }
  };

  const fillPaymentMode = (mode) => {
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

  const buildCurrentBillData = (docNo, extra = {}) => ({
    invoiceNo: docNo || activeDraftNo || 'DRAFT-PREVIEW',
    invoiceDate: new Date().toISOString(),
    invoiceType,
    billingMode,
    shopName: shopProfile?.name || session?.shop?.name || 'CyclePro Shop',
    salesmanName: session?.user?.full_name || '',
    customerName: selectedCustomer?.name || customerName.trim() || 'Walk-in Customer',
    phone: selectedCustomer?.phone || customerMobile.trim() || '',
    customerAddress: customerAddress.trim() || selectedCustomer?.address || '',
    customerCity: selectedCustomer?.city || '',
    customerCurrentBalance: Number(selectedCustomer?.current_balance || 0),
    upiId: selectedUpiObj?.upi_id || shopProfile?.firm_upi_id || '',
    items: calc.computedItems.map((it) => ({
      ...it,
      item_discount_is_line: true,
    })),
    subtotal: calc.subtotal,
    discountAmount: calc.discountAmount,
    additionalCharges: Number(fittingCharge || 0) || 0,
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
    isOfflineDraft: Boolean(extra.isOfflineDraft ?? String(docNo || '').startsWith('DRAFT')),
    isEstimation: Boolean(extra.isEstimation),
    docType: extra.docType,
  });

  const handleOpenPreview = () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Add at least one cycle row or scan a frame first.');
      return;
    }
    setPreviewBill(buildCurrentBillData(activeDraftNo || 'DRAFT-PREVIEW', { isOfflineDraft: true }));
    setPreviewOpen(true);
  };

  const validateBillBeforeSave = (requireMobile = true) => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Scan or add at least one cycle.');
      return null;
    }
    if (!isOwner && calc.effectiveDiscPct > MAX_EMPLOYEE_DISCOUNT_PCT + 0.001) {
      Alert.alert(
        'Discount Cap Exceeded',
        `Total discount (${calc.effectiveDiscPct.toFixed(1)}%) exceeds staff limit (${MAX_EMPLOYEE_DISCOUNT_PCT}%).`
      );
      return null;
    }
    if (requireMobile) {
      const selDigits = String(selectedCustomer?.phone || '').replace(/\D/g, '');
      const typedDigits = String(customerMobile || '').replace(/\D/g, '');
      const activeDigits = selectedCustomer && selDigits.length >= 10 ? selDigits : typedDigits;
      if (activeDigits.length < 10 || activeDigits === '0000000000') {
        Alert.alert('Customer Mobile Required', 'Customer Mobile No. (10 digits) is mandatory on all bills.');
        return null;
      }
      if (!selectedCustomer && !/^[6-9]\d{9}$/.test(typedDigits)) {
        Alert.alert('Invalid Mobile', 'Enter a valid 10-digit Indian mobile number (starting with 6-9).');
        return null;
      }
      if (balanceDue > 0 && !selectedCustomer && !customerName.trim()) {
        Alert.alert('Customer Name Required', 'Enter Customer Name for Udhaari / partial payment.');
        return null;
      }
      if (isOverpaid) {
        Alert.alert(
          'Overpayment Error',
          `Paid amount (${formatINR(paidTotal)}) cannot exceed Grand Total (${formatINR(calc.grandTotal)}).`
        );
        return null;
      }
      return activeDigits;
    }
    return String(selectedCustomer?.phone || customerMobile || '').replace(/\D/g, '');
  };

  const handleSaveEstimation = async () => {
    const mobileDigits = validateBillBeforeSave(false);
    if (mobileDigits === null) return;
    setSaving(true);
    try {
      const localRefNo = generateLocalRef('EST');
      const cleanName = selectedCustomer?.name || customerName.trim() || 'Walk-in Customer';
      await enqueueSyncTx({
        txType: 'ESTIMATION',
        localRefNo,
        payload: {
          customer_id: selectedCustomer?.id || null,
          customer_name: cleanName,
          customer_mobile: mobileDigits || null,
          discount_amount: calc.discountAmount,
          items: calc.normalizedItems.map((it) => ({
            unit_id: it.id || undefined,
            description: [it.brand_name, it.model_name].filter(Boolean).join(' ') || 'Cycle',
            frame_number: it.frame_number || undefined,
            hsn_code: it.hsn_code || '87120010',
            qty: it.qty,
            unit_price: it.selling_price,
            discount: toMoney(it.item_discount * it.qty),
            gst_rate: it.gst_rate,
          })),
        },
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const syncRes = await runFullSync().catch(() => ({ ok: false }));
      showToast(
        syncRes?.ok ? `Estimation ${localRefNo} saved & synced` : `Estimation saved offline (${localRefNo})`,
        syncRes?.ok ? 'success' : 'warning'
      );
      setPreviewBill(
        buildCurrentBillData(localRefNo, {
          isEstimation: true,
          docType: 'ESTIMATION',
          isOfflineDraft: !syncRes?.ok,
        })
      );
      setPreviewOpen(true);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAndPrintBill = async () => {
    const activeDigits = validateBillBeforeSave(true);
    if (!activeDigits) return;
    setSaving(true);
    try {
      const localRefNo = generateLocalRef('DRAFT');
      setActiveDraftNo(localRefNo);
      const cleanCustName = selectedCustomer?.name || customerName.trim() || `Customer (${activeDigits})`;

      const payments = [];
      if (cashAmt > 0) payments.push({ mode: 'CASH', amount: cashAmt });
      if (upiAmt > 0) payments.push({ mode: 'UPI', amount: upiAmt });
      if (bankAmt > 0) payments.push({ mode: 'BANK_TRANSFER', amount: bankAmt });

      const payload = {
        invoice_type: invoiceType,
        billing_mode: billingMode,
        customer_id: selectedCustomer?.id || null,
        new_customer: selectedCustomer
          ? undefined
          : {
              full_name: cleanCustName,
              mobile: activeDigits,
              address: customerAddress.trim() || undefined,
            },
        is_walkin: false,
        discount_type: billDiscType,
        discount_value: Number(billDiscVal || 0) || 0,
        additional_charges: Number(fittingCharge || 0) || 0,
        round_off: calc.roundOff,
        items: calc.normalizedItems.map((it) => ({
          cycle_unit_id: it.id || undefined,
          variant_id: it.variant_id || undefined,
          is_manual: !it.id,
          brand_name: it.brand_name || 'Showroom Cycle',
          model_name: it.model_name || 'Complete Bicycle',
          frame_number: it.frame_number || undefined,
          size: it.size || '26T',
          color: it.color || '',
          is_electric: Boolean(it.is_e_cycle || it.battery_no || it.motor_no),
          battery_no: it.battery_no || undefined,
          charger_no: it.charger_no || undefined,
          motor_no: it.motor_no || undefined,
          hsn_code: it.hsn_code || '87120010',
          qty: it.qty,
          selling_price: it.selling_price,
          item_discount: it.item_discount > 0 ? it.item_discount : undefined,
          gst_rate: billingMode === 'GST' ? it.gst_rate : 0,
        })),
        payments,
        split_payments: {
          cash: cashAmt,
          upi: upiAmt,
          bank: bankAmt,
          card: 0,
          cash_amount: cashAmt,
          upi_amount: upiAmt,
          upi_account_id: selectedUpiAccountId || undefined,
          bank_amount: bankAmt,
          card_amount: 0,
        },
        paid_amount: paidTotal,
        grand_total: calc.grandTotal,
        notes: `Mobile ${localRefNo}`,
      };

      await enqueueSyncTx({ txType: 'SALE', payload, localRefNo });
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

      for (const r of cart) {
        if (r.frame_number) {
          await reserveLocalUnit(r.frame_number);
        }
      }

      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const syncRes = await runFullSync().catch((err) => ({ ok: false, error: err?.message }));
      const syncClean =
        syncRes?.ok && !(syncRes.failedCount > 0) && !(syncRes.conflictCount > 0);
      if (syncRes?.failedCount > 0 || syncRes?.conflictCount > 0) {
        Alert.alert(
          'Bill Sync Issue',
          `Saved locally as ${localRefNo}.\n\n${syncRes.error || 'Check Sync Queue for details.'}`
        );
      }

      const displayNo = syncClean ? `${localRefNo} (Synced)` : localRefNo;
      const finalBillData = buildCurrentBillData(displayNo, { isOfflineDraft: !syncClean });
      setSavedNotice(displayNo);
      setPreviewBill(finalBillData);
      setPreviewOpen(true);
    } finally {
      setSaving(false);
    }
  };

  const filteredCustomers = useMemo(() => {
    const q = (customerName || customerMobile).trim().toLowerCase();
    if (!q) return customers.slice(0, 6);
    return customers
      .filter(
        (c) =>
          String(c.name || '').toLowerCase().includes(q) ||
          String(c.phone || '').includes(q) ||
          String(c.customer_code || '').toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [customers, customerName, customerMobile]);

  const filteredStock = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    if (!q) return availableStock.slice(0, 60);
    return availableStock
      .filter((u) =>
        `${u.brand_name || ''} ${u.model_name || ''} ${u.frame_number || ''} ${u.size || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 60);
  }, [availableStock, stockSearch]);

  const handleTemplateQuickPick = async (tpl) => {
    Haptics.selectionAsync().catch(() => {});
    const next = await savePrintSettings({
      templateId: tpl.id,
      paperFormat: tpl.defaultPaperFormat,
    });
    setPrintSettings(next);
    setTemplateModalOpen(false);
    showToast(`Template: ${tpl.shortName}`, 'success');
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <StatusBar style="light" />
      {/* Custom Safe-Area Desktop-Matched POS Header */}
      <View style={[styles.headerBar, { paddingTop: Math.max(insets.top + 8, 12) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.iconBtn}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Ionicons name="arrow-back-outline" size={22} color={COLORS.white} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={styles.headerTitleRow}>
            <Text style={styles.headerTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              POS Billing
            </Text>
            <View style={styles.headerBillBadge}>
              <Text style={styles.headerBillText} allowFontScaling={false}>
                {activeDraftNo || (invoiceType === 'WHOLESALE' ? 'WHO' : 'RET')}
              </Text>
            </View>
          </View>
        </View>
        <TouchableOpacity style={styles.newPill} onPress={handleResetBill}>
          <Ionicons name="add-outline" size={16} color={COLORS.navy} />
          <Text style={styles.newPillText} allowFontScaling={false}>
            New
          </Text>
        </TouchableOpacity>
      </View>

      {/* Scrollable Top Controls Chips */}
      <View style={styles.controlsStrip}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: SPACING.screenH, gap: 8, alignItems: 'center' }}
        >
          <View style={styles.segPill}>
            {[
              { key: 'RETAIL', label: 'Retail (RET)' },
              { key: 'WHOLESALE', label: 'Wholesale (WHO)' },
            ].map((t) => {
              const active = invoiceType === t.key;
              return (
                <TouchableOpacity
                  key={t.key}
                  style={[styles.segOpt, active && styles.segOptActive]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setInvoiceType(t.key);
                  }}
                >
                  <Text style={[styles.segTxt, active && styles.segTxtActive]} allowFontScaling={false}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            style={[
              styles.ctrlChip,
              billingMode === 'GST' ? styles.ctrlChipGst : styles.ctrlChipNonGst,
            ]}
            onPress={() => {
              Haptics.selectionAsync().catch(() => {});
              setBillingMode((m) => (m === 'GST' ? 'NON_GST' : 'GST'));
            }}
          >
            <Ionicons
              name={billingMode === 'GST' ? 'receipt-outline' : 'document-text-outline'}
              size={14}
              color={billingMode === 'GST' ? COLORS.tealDark : COLORS.warningText}
            />
            <Text
              style={[
                styles.ctrlChipTxt,
                { color: billingMode === 'GST' ? COLORS.tealDark : COLORS.warningText },
              ]}
              allowFontScaling={false}
            >
              {billingMode === 'GST' ? 'GST Tax Invoice' : 'Bill of Supply'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.ctrlChip} onPress={() => setTemplateModalOpen(true)}>
            <Ionicons name="print-outline" size={14} color={COLORS.navy} />
            <Text style={styles.ctrlChipTxt} allowFontScaling={false}>
              {activeTemplate.shortName}
            </Text>
            <Ionicons name="chevron-down-outline" size={13} color={COLORS.textSecondary} />
          </TouchableOpacity>
        </ScrollView>
      </View>

      {saleModule === 'SPARE' ? (
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm }}>
            <ModuleSwitch value={saleModule} onChange={setSaleModule} />
          </View>
          <SparePartsSalePanel
            isOwner={isOwner}
            shopName={shopProfile?.name || session?.shop?.name || 'CyclePro Shop'}
            shopProfile={shopProfile}
            billingMode={billingMode}
            salesmanName={session?.user?.full_name || ''}
            preselectPartId={params.partId || null}
          />
        </View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={[styles.container, { paddingBottom: SPACING.xl }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {savedNotice ? (
              <FadeInView style={styles.savedStrip}>
                <Ionicons name="checkmark-circle" size={18} color={COLORS.success} />
                <Text style={styles.savedStripTxt} numberOfLines={1}>
                  Saved: {savedNotice}
                </Text>
                <TouchableOpacity onPress={handleResetBill}>
                  <Text style={styles.savedNewLink}>Start New Bill</Text>
                </TouchableOpacity>
              </FadeInView>
            ) : null}

            {/* B. Customer Card */}
            <FadeInView duration={180} style={[styles.card, SHADOW]}>
              <View style={styles.cardHeader}>
                <Ionicons name="person-outline" size={16} color={COLORS.teal} />
                <Text style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Customer Details
                </Text>
                <TouchableOpacity
                  style={styles.addrChip}
                  onPress={() => setShowAddress((s) => !s)}
                >
                  <Ionicons name={showAddress ? 'remove-outline' : 'add-outline'} size={13} color={COLORS.tealDark} />
                  <Text style={styles.addrChipTxt} allowFontScaling={false}>
                    Address
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.custRow}>
                <TextInput
                  style={[styles.input, { flex: 1.1, minWidth: 0 }]}
                  value={customerName}
                  onChangeText={(v) => {
                    setCustomerName(v);
                    setSelectedCustomer(null);
                    setShowCustSuggest(true);
                  }}
                  onFocus={() => setShowCustSuggest(true)}
                  placeholder="Customer Name"
                  placeholderTextColor={COLORS.textMuted}
                />
                <TextInput
                  style={[styles.input, styles.tabular, { flex: 1, minWidth: 0 }]}
                  value={customerMobile}
                  onChangeText={(v) => {
                    setCustomerMobile(v.replace(/\D/g, '').slice(0, 10));
                    setSelectedCustomer(null);
                  }}
                  keyboardType="phone-pad"
                  maxLength={10}
                  placeholder="Mobile No. *"
                  placeholderTextColor={COLORS.textMuted}
                />
              </View>

              {showCustSuggest && !selectedCustomer && filteredCustomers.length > 0 ? (
                <View style={styles.suggestBox}>
                  {filteredCustomers.map((c) => (
                    <TouchableOpacity
                      key={c.id}
                      style={styles.suggestItem}
                      onPress={() => {
                        setSelectedCustomer(c);
                        setCustomerName(c.name || '');
                        setCustomerMobile(String(c.phone || '').replace(/\D/g, '').slice(0, 10));
                        setShowCustSuggest(false);
                      }}
                    >
                      <Text style={styles.suggestName} numberOfLines={1}>
                        {c.name}
                      </Text>
                      <Text style={styles.suggestPhone}>{c.phone || c.customer_code}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

              {showAddress ? (
                <TextInput
                  style={[styles.input, { marginTop: SPACING.sm }]}
                  value={customerAddress}
                  onChangeText={setCustomerAddress}
                  placeholder="Address / Village / City (optional)"
                  placeholderTextColor={COLORS.textMuted}
                />
              ) : null}
            </FadeInView>

            {/* C. Cycle / Stock Scan & Items Card */}
            <FadeInView delay={30} duration={180} style={[styles.card, SHADOW]}>
              <ModuleSwitch value={saleModule} onChange={setSaleModule} />

              <View style={[styles.dualRow, { marginTop: SPACING.sm + 2 }]}>
                <AnimatedPressable
                  containerStyle={{ flex: 1.25 }}
                  style={styles.stockPickerBtn}
                  onPress={() => setStockPickerOpen(true)}
                >
                  <Ionicons name="albums-outline" size={16} color={COLORS.navy} />
                  <Text style={styles.stockPickerTxt} numberOfLines={1} allowFontScaling={false}>
                    Select Stock ({availableStock.length})
                  </Text>
                </AnimatedPressable>
                <AnimatedPressable
                  containerStyle={{ flex: 1 }}
                  style={styles.addRowBtn}
                  onPress={() =>
                    setCart((p) => [...p, makeBlankRow(billingMode === 'GST' ? 5 : 0)])
                  }
                >
                  <Ionicons name="add-outline" size={16} color={COLORS.tealDark} />
                  <Text style={styles.addRowTxt} numberOfLines={1} allowFontScaling={false}>
                    Add Row
                  </Text>
                </AnimatedPressable>
              </View>

              <View style={[styles.dualRow, { marginTop: SPACING.sm }]}>
                <TextInput
                  style={[styles.input, { flex: 1, minWidth: 0 }]}
                  value={frameInput}
                  onChangeText={setFrameInput}
                  onSubmitEditing={handleManualAdd}
                  placeholder="CP|SHOP|FRAME or last 4 digits"
                  placeholderTextColor={COLORS.textMuted}
                  autoCapitalize="characters"
                />
                <AnimatedPressable style={styles.scanBtn} onPress={handleManualAdd}>
                  <Ionicons name={frameInput.trim() ? 'add-circle-outline' : 'qr-code-outline'} size={17} color={COLORS.white} />
                  <Text style={styles.scanBtnTxt} allowFontScaling={false}>
                    {frameInput.trim() ? 'Add' : 'Scan'}
                  </Text>
                </AnimatedPressable>
              </View>

              {cart.length === 0 ? (
                <View style={styles.emptyCart}>
                  <Ionicons name="bicycle-outline" size={24} color={COLORS.textMuted} />
                  <Text style={styles.emptyCartTxt}>
                    Scan a frame QR, pick from stock, or tap Add Row to start billing.
                  </Text>
                </View>
              ) : (
                <View style={{ gap: SPACING.sm + 2, marginTop: SPACING.md }}>
                  {calc.computedItems.map((row, idx) => {
                    const originalRow = cart[idx];
                    const hasSerials = Boolean(originalRow.battery_no || originalRow.charger_no || originalRow.motor_no || originalRow.is_e_cycle);
                    return (
                      <View key={originalRow.row_key} style={styles.itemCard}>
                        {/* Row 1: Badge + Brand/Model + Size + Delete */}
                        <View style={styles.itemTopRow}>
                          <View style={styles.idxBadge}>
                            <Text style={styles.idxBadgeTxt} allowFontScaling={false}>
                              #{idx + 1}
                            </Text>
                          </View>
                          {originalRow.is_manual ? (
                            <View style={{ flex: 1, flexDirection: 'row', gap: 6, minWidth: 0 }}>
                              <TextInput
                                style={[styles.miniInput, { flex: 1 }]}
                                value={originalRow.brand_name}
                                onChangeText={(v) => updateRow(originalRow.row_key, { brand_name: v })}
                                placeholder="Brand"
                                placeholderTextColor={COLORS.textMuted}
                              />
                              <TextInput
                                style={[styles.miniInput, { flex: 1.2 }]}
                                value={originalRow.model_name}
                                onChangeText={(v) => updateRow(originalRow.row_key, { model_name: v })}
                                placeholder="Model *"
                                placeholderTextColor={COLORS.textMuted}
                              />
                            </View>
                          ) : (
                            <Text style={styles.itemName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                              {[originalRow.brand_name, originalRow.model_name].filter(Boolean).join(' ')}
                            </Text>
                          )}
                          <View style={styles.sizeChip}>
                            <Text style={styles.sizeChipTxt} allowFontScaling={false}>
                              {originalRow.size || '26T'}
                            </Text>
                          </View>
                          <TouchableOpacity
                            onPress={() => setCart((p) => p.filter((x) => x.row_key !== originalRow.row_key))}
                            style={styles.delBtn}
                            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                          >
                            <Ionicons name="trash-outline" size={16} color={COLORS.danger} />
                          </TouchableOpacity>
                        </View>

                        {/* Row 2: Frame / Serial + E-Cycle icon */}
                        <View style={styles.itemMidRow}>
                          <TextInput
                            style={[styles.miniInput, { flex: 1, minWidth: 0 }]}
                            value={originalRow.frame_number}
                            editable={originalRow.is_manual || invoiceType === 'WHOLESALE'}
                            onChangeText={(v) => updateRow(originalRow.row_key, { frame_number: v })}
                            placeholder="Frame / Serial No."
                            placeholderTextColor={COLORS.textMuted}
                            autoCapitalize="characters"
                          />
                          {invoiceType === 'WHOLESALE' ? (
                            <TextInput
                              style={[styles.miniInput, styles.tabular, { width: 54, textAlign: 'center' }]}
                              value={String(originalRow.qty || 1)}
                              onChangeText={(v) => updateRow(originalRow.row_key, { qty: v.replace(/\D/g, '') || '1' })}
                              keyboardType="number-pad"
                              placeholder="Qty"
                            />
                          ) : null}
                          <TouchableOpacity
                            style={[styles.evBtn, hasSerials && styles.evBtnActive]}
                            onPress={() => openEcycleEditor(originalRow)}
                          >
                            <Ionicons
                              name="flash-outline"
                              size={16}
                              color={hasSerials ? COLORS.white : COLORS.navyMid}
                            />
                          </TouchableOpacity>
                        </View>

                        {/* Row 3: Balanced 3 flex columns PRICE | DISC | GST% */}
                        <View style={styles.itemGrid}>
                          <View style={styles.gridCol}>
                            <Text style={styles.gridLbl} allowFontScaling={false}>
                              PRICE (₹)
                            </Text>
                            <TextInput
                              style={[styles.gridInput, styles.tabular]}
                              keyboardType="numeric"
                              value={String(originalRow.selling_price)}
                              onChangeText={(v) => updateRow(originalRow.row_key, { selling_price: v })}
                              placeholder="0"
                            />
                          </View>
                          <View style={styles.gridCol}>
                            <Text style={styles.gridLbl} allowFontScaling={false}>
                              DISC (₹)
                            </Text>
                            <TextInput
                              style={[styles.gridInput, styles.tabular]}
                              keyboardType="numeric"
                              value={String(originalRow.item_discount)}
                              onChangeText={(v) => updateRow(originalRow.row_key, { item_discount: v })}
                              placeholder="0"
                            />
                          </View>
                          <View style={styles.gridCol}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                              <Text style={styles.gridLbl} allowFontScaling={false}>
                                GST %
                              </Text>
                              {!isOwner || billingMode !== 'GST' ? (
                                <Ionicons name="lock-closed-outline" size={10} color={COLORS.textMuted} />
                              ) : null}
                            </View>
                            <TextInput
                              style={[
                                styles.gridInput,
                                styles.tabular,
                                (!isOwner || billingMode !== 'GST') && styles.gridInputLocked,
                              ]}
                              keyboardType="numeric"
                              editable={isOwner && billingMode === 'GST'}
                              value={billingMode === 'GST' ? String(originalRow.gst_rate ?? 5) : '0'}
                              onChangeText={(v) => updateRow(originalRow.row_key, { gst_rate: v })}
                              placeholder="5"
                            />
                          </View>
                        </View>

                        {/* Row 4: Right-aligned Line Total */}
                        <View style={styles.lineTotalRow}>
                          <Text style={styles.hsnTxt}>HSN {originalRow.hsn_code || '87120010'}</Text>
                          <Text style={styles.lineTotalTxt} allowFontScaling={false}>
                            LINE TOTAL: {formatINR(row.line_total)}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              )}

              <View style={styles.itemsFooter}>
                <Text style={styles.itemsFooterTxt} allowFontScaling={false}>
                  Total Units: {calc.totalQty} PCS • Disc: {formatINR(calc.itemDiscountsTotal)} • GST: {formatINR(calc.gstAmount)}
                </Text>
              </View>
            </FadeInView>

            {/* D. Bill Summary & Split Payment Card */}
            <FadeInView delay={60} duration={180} style={[styles.card, SHADOW]}>
              <View style={styles.cardHeader}>
                <Ionicons name="calculator-outline" size={16} color={COLORS.teal} />
                <Text style={styles.cardTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Bill Summary &amp; Payment Split
                </Text>
              </View>

              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Subtotal:</Text>
                <Text style={styles.sumVal}>{formatINR(calc.subtotal)}</Text>
              </View>

              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>
                  Bill Discount:{!isOwner ? ` (Max ${MAX_EMPLOYEE_DISCOUNT_PCT}%)` : ''}
                </Text>
                <View style={styles.discInputGroup}>
                  <TouchableOpacity
                    style={[styles.discToggle, billDiscType === 'FLAT' && styles.discToggleActive]}
                    onPress={() => setBillDiscType('FLAT')}
                  >
                    <Text style={[styles.discToggleTxt, billDiscType === 'FLAT' && { color: COLORS.white }]} allowFontScaling={false}>
                      ₹
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.discToggle, billDiscType === 'PERCENT' && styles.discToggleActive]}
                    onPress={() => setBillDiscType('PERCENT')}
                  >
                    <Text style={[styles.discToggleTxt, billDiscType === 'PERCENT' && { color: COLORS.white }]} allowFontScaling={false}>
                      %
                    </Text>
                  </TouchableOpacity>
                  <TextInput
                    style={[styles.smallNumInput, styles.tabular]}
                    keyboardType="numeric"
                    value={billDiscVal}
                    onChangeText={setBillDiscVal}
                    placeholder="0"
                  />
                </View>
              </View>

              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Fitting / Delivery (+):</Text>
                <TextInput
                  style={[styles.smallNumInput, styles.tabular, { width: 96 }]}
                  keyboardType="numeric"
                  value={fittingCharge}
                  onChangeText={setFittingCharge}
                  placeholder="0"
                />
              </View>

              {billingMode === 'GST' ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>CGST + SGST:</Text>
                  <Text style={styles.sumVal}>{formatINR(calc.gstAmount)}</Text>
                </View>
              ) : null}

              <View style={styles.sumRow}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={styles.sumLbl}>Round Off:</Text>
                  <TouchableOpacity
                    style={[styles.autoPill, autoRoundOff && styles.autoPillActive]}
                    onPress={() => setAutoRoundOff((a) => !a)}
                  >
                    <Text style={[styles.autoPillTxt, autoRoundOff && { color: COLORS.white }]} allowFontScaling={false}>
                      Auto
                    </Text>
                  </TouchableOpacity>
                </View>
                <TextInput
                  style={[styles.smallNumInput, styles.tabular, { width: 96 }, autoRoundOff && styles.gridInputLocked]}
                  editable={!autoRoundOff}
                  keyboardType="numbers-and-punctuation"
                  value={autoRoundOff ? calc.roundOff.toFixed(2) : manualRoundOff}
                  onChangeText={setManualRoundOff}
                  placeholder="0"
                />
              </View>

              <View style={styles.grandRow}>
                <Text style={styles.grandLbl}>Grand Total:</Text>
                <Text style={styles.grandVal}>{formatINR(calc.grandTotal)}</Text>
              </View>

              <Text style={[styles.subSecLbl, { marginTop: SPACING.md }]}>Payment Split</Text>
              <View style={styles.quickPayRow}>
                {['CASH', 'UPI', 'BANK', 'DUE'].map((mode) => (
                  <TouchableOpacity
                    key={mode}
                    style={styles.quickPayChip}
                    onPress={() => fillPaymentMode(mode)}
                  >
                    <Text style={styles.quickPayTxt} allowFontScaling={false}>
                      {mode === 'CASH' ? 'Cash' : mode === 'UPI' ? 'UPI' : mode === 'BANK' ? 'Bank' : 'Due'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <View style={styles.payGrid}>
                <View style={styles.gridCol}>
                  <Text style={styles.gridLbl}>Cash (₹)</Text>
                  <TextInput
                    style={[styles.gridInput, styles.tabular]}
                    keyboardType="numeric"
                    value={payCash}
                    onChangeText={(v) => {
                      setPayAutoCash(false);
                      setPayCash(v);
                    }}
                    placeholder="0"
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.gridLbl}>UPI (₹)</Text>
                  <TextInput
                    style={[styles.gridInput, styles.tabular]}
                    keyboardType="numeric"
                    value={payUpi}
                    onChangeText={(v) => {
                      setPayAutoCash(false);
                      setPayUpi(v);
                    }}
                    placeholder="0"
                  />
                </View>
                <View style={styles.gridCol}>
                  <Text style={styles.gridLbl}>Bank (₹)</Text>
                  <TextInput
                    style={[styles.gridInput, styles.tabular]}
                    keyboardType="numeric"
                    value={payBank}
                    onChangeText={(v) => {
                      setPayAutoCash(false);
                      setPayBank(v);
                    }}
                    placeholder="0"
                  />
                </View>
              </View>

              {upiAccounts.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: SPACING.sm }}>
                  {upiAccounts.map((acc) => {
                    const active = acc.id === selectedUpiAccountId;
                    return (
                      <TouchableOpacity
                        key={acc.id}
                        style={[styles.upiAccChip, active && styles.upiAccChipActive]}
                        onPress={() => setSelectedUpiAccountId(acc.id)}
                      >
                        <Ionicons name="qr-code-outline" size={13} color={active ? COLORS.white : COLORS.navyMid} />
                        <Text style={[styles.upiAccTxt, active && { color: COLORS.white }]} allowFontScaling={false}>
                          {acc.name}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : null}

              <View
                style={[
                  styles.statusBanner,
                  isOverpaid
                    ? { backgroundColor: COLORS.dangerBg, borderColor: COLORS.dangerBorder }
                    : balanceDue > 0
                    ? { backgroundColor: COLORS.warningBg, borderColor: COLORS.warningBorder }
                    : { backgroundColor: COLORS.successBg, borderColor: COLORS.successBorder },
                ]}
              >
                <Ionicons
                  name={isOverpaid ? 'alert-circle' : balanceDue > 0 ? 'time-outline' : 'checkmark-circle'}
                  size={16}
                  color={isOverpaid ? COLORS.danger : balanceDue > 0 ? COLORS.warningText : COLORS.success}
                />
                <Text
                  style={[
                    styles.statusBannerTxt,
                    { color: isOverpaid ? COLORS.dangerText : balanceDue > 0 ? COLORS.warningText : COLORS.successText },
                  ]}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {isOverpaid
                    ? `Overpaid by ${formatINR(paidTotal - calc.grandTotal)}`
                    : balanceDue > 0
                    ? `Balance Due (Udhaari): ${formatINR(balanceDue)}`
                    : `Fully Settled ${formatINR(paidTotal)}`}
                </Text>
              </View>
            </FadeInView>
          </ScrollView>

          {/* E. Sticky Bottom Action Bar */}
          <View style={[styles.stickyFooter, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 8, 12) }]}>
            <View style={styles.secondaryActionRow}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={styles.secFooterBtn}
                onPress={handleOpenPreview}
              >
                <Ionicons name="eye-outline" size={16} color={COLORS.navy} />
                <Text style={styles.secFooterTxt} allowFontScaling={false}>
                  Preview
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={styles.secFooterBtn}
                onPress={handleSaveEstimation}
                disabled={saving}
              >
                <Ionicons name="document-outline" size={16} color={COLORS.tealDark} />
                <Text style={[styles.secFooterTxt, { color: COLORS.tealDark }]} allowFontScaling={false}>
                  Estimation
                </Text>
              </AnimatedPressable>
            </View>
            <AnimatedPressable
              style={[styles.primaryCta, saving && { opacity: 0.7 }]}
              onPress={handleSaveAndPrintBill}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Ionicons name="print-outline" size={19} color={COLORS.white} />
                  <Text style={styles.primaryCtaTxt} allowFontScaling={false}>
                    Save &amp; Print Bill • {formatINR(calc.grandTotal)}
                  </Text>
                </>
              )}
            </AnimatedPressable>
          </View>
        </>
      )}

      {/* Searchable Stock Picker Modal */}
      <Modal visible={stockPickerOpen} animationType="slide" onRequestClose={() => setStockPickerOpen(false)}>
        <View style={[styles.modalFull, { paddingTop: insets.top }]}>
          <View style={styles.headerBar}>
            <Text style={[styles.headerTitle, { flex: 1 }]}>Select Available Stock</Text>
            <TouchableOpacity onPress={() => setStockPickerOpen(false)} style={styles.iconBtn}>
              <Ionicons name="close-outline" size={24} color={COLORS.white} />
            </TouchableOpacity>
          </View>
          <View style={{ padding: SPACING.screenH, backgroundColor: COLORS.card, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
            <TextInput
              style={styles.input}
              value={stockSearch}
              onChangeText={setStockSearch}
              placeholder="Search brand, model, frame, size..."
              placeholderTextColor={COLORS.textMuted}
            />
          </View>
          <FlatList
            data={filteredStock}
            keyExtractor={(u) => u.id || u.frame_number}
            contentContainerStyle={{ padding: SPACING.screenH, paddingBottom: Math.max(insets.bottom + 20, 28), gap: 8 }}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[styles.stockPickRow, SHADOW]}
                onPress={() => {
                  addUnitToCart(item);
                  setStockPickerOpen(false);
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.itemName} numberOfLines={1}>
                    {item.brand_name} {item.model_name}
                  </Text>
                  <Text style={styles.hsnTxt}>
                    {item.frame_number} • {item.size || '26T'} • GST {resolveUnitGstRate(item, billingMode)}%
                  </Text>
                </View>
                <Text style={styles.stockPickPrice}>{formatINR(item.selling_price || item.mrp)}</Text>
              </TouchableOpacity>
            )}
          />
        </View>
      </Modal>

      {/* E-Cycle Serial Edit Modal */}
      <Modal visible={Boolean(ecycleEditKey)} transparent animationType="fade" onRequestClose={() => setEcycleEditKey(null)}>
        <View style={styles.dimOverlay}>
          <View style={[styles.dialogCard, SHADOW_LG]}>
            <Text style={styles.dialogTitle}>E-Cycle Serial Numbers</Text>
            <TextInput
              style={[styles.input, { marginTop: SPACING.sm }]}
              value={ecycleForm.battery_no}
              onChangeText={(v) => setEcycleForm((f) => ({ ...f, battery_no: v }))}
              placeholder="Battery No."
              placeholderTextColor={COLORS.textMuted}
            />
            <TextInput
              style={[styles.input, { marginTop: SPACING.sm }]}
              value={ecycleForm.charger_no}
              onChangeText={(v) => setEcycleForm((f) => ({ ...f, charger_no: v }))}
              placeholder="Charger No."
              placeholderTextColor={COLORS.textMuted}
            />
            <TextInput
              style={[styles.input, { marginTop: SPACING.sm }]}
              value={ecycleForm.motor_no}
              onChangeText={(v) => setEcycleForm((f) => ({ ...f, motor_no: v }))}
              placeholder="Motor No."
              placeholderTextColor={COLORS.textMuted}
            />
            <View style={{ flexDirection: 'row', gap: 8, marginTop: SPACING.md }}>
              <TouchableOpacity style={[styles.secFooterBtn, { flex: 1 }]} onPress={() => setEcycleEditKey(null)}>
                <Text style={styles.secFooterTxt}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.primaryCta, { flex: 1, minHeight: 42 }]} onPress={saveEcycleSerials}>
                <Text style={styles.primaryCtaTxt}>Save Serials</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Template Quick Picker Modal */}
      <Modal visible={templateModalOpen} transparent animationType="slide" onRequestClose={() => setTemplateModalOpen(false)}>
        <View style={styles.dimOverlay}>
          <View style={[styles.dialogCard, SHADOW_LG]}>
            <View style={styles.cardHeader}>
              <Ionicons name="print-outline" size={18} color={COLORS.teal} />
              <Text style={styles.dialogTitle}>Print Template</Text>
              <TouchableOpacity onPress={() => setTemplateModalOpen(false)}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            {templateChoices.map((tpl) => {
              const active = tpl.id === activeTemplate.id;
              return (
                <TouchableOpacity
                  key={tpl.id}
                  style={[styles.tplPickRow, active && styles.tplPickRowActive]}
                  onPress={() => handleTemplateQuickPick(tpl)}
                >
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tpl.accentColor }} />
                  <Text style={styles.tplPickTxt} numberOfLines={1}>
                    {tpl.name}
                  </Text>
                  {active ? <Ionicons name="checkmark-circle" size={18} color={COLORS.teal} /> : null}
                </TouchableOpacity>
              );
            })}
            <ScrollView style={{ maxHeight: 320, marginTop: SPACING.sm }}>
              <PrinterSettingsCard />
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Desktop-Exact Bill Preview Modal */}
      <BillPreviewModal
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        billData={previewBill}
        shopProfile={shopProfile}
        initialSettings={printSettings}
        onSettingsChanged={setPrintSettings}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.screenH,
    paddingBottom: 10,
  },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headerTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerTitle: { color: COLORS.white, fontSize: 17, fontWeight: '800' },
  headerBillBadge: {
    backgroundColor: 'rgba(20,184,166,0.22)',
    borderWidth: 1,
    borderColor: 'rgba(45,212,191,0.45)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  headerBillText: { color: COLORS.tealLight, fontSize: 10, fontWeight: '800' },
  newPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: COLORS.white,
    paddingHorizontal: 10,
    minHeight: 32,
    borderRadius: RADIUS.pill,
  },
  newPillText: { color: COLORS.navy, fontSize: 12, fontWeight: '800' },
  controlsStrip: {
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 8,
  },
  segPill: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.pill,
    padding: 2,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segOpt: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: RADIUS.pill },
  segOptActive: { backgroundColor: COLORS.navy },
  segTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  segTxtActive: { color: COLORS.white, fontWeight: '800' },
  ctrlChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  ctrlChipGst: { backgroundColor: COLORS.tealSoft, borderColor: COLORS.tealBorder },
  ctrlChipNonGst: { backgroundColor: COLORS.warningBg, borderColor: COLORS.warningBorder },
  ctrlChipTxt: { fontSize: 11.5, fontWeight: '800', color: COLORS.navy },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm + 2, gap: SPACING.sm + 2 },
  savedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
  },
  savedStripTxt: { flex: 1, fontSize: 12.5, fontWeight: '700', color: COLORS.successText },
  savedNewLink: { fontSize: 12, fontWeight: '800', color: COLORS.tealDark },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  cardTitle: { flex: 1, fontSize: 14, fontWeight: '800', color: COLORS.navy },
  addrChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
  },
  addrChipTxt: { fontSize: 11, fontWeight: '700', color: COLORS.tealDark },
  custRow: { flexDirection: 'row', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm + 2,
    minHeight: 42,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 13.5,
    color: COLORS.textPrimary,
  },
  tabular: { fontVariant: ['tabular-nums'] },
  suggestBox: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.card,
    overflow: 'hidden',
  },
  suggestItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  suggestName: { flex: 1, fontSize: 13, fontWeight: '700', color: COLORS.navy },
  suggestPhone: { fontSize: 12, color: COLORS.textSecondary },
  dualRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  stockPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    paddingHorizontal: 8,
  },
  stockPickerTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  addRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: 8,
  },
  addRowTxt: { fontSize: 12.5, fontWeight: '800', color: COLORS.tealDark },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    minHeight: 42,
    borderRadius: RADIUS.md,
  },
  scanBtnTxt: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  emptyCart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.canvas,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    marginTop: SPACING.sm + 2,
  },
  emptyCartTxt: { flex: 1, fontSize: 12, color: COLORS.textSecondary },
  itemCard: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    padding: SPACING.sm + 2,
    backgroundColor: COLORS.surfaceAlt,
    gap: 8,
  },
  itemTopRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  idxBadge: {
    backgroundColor: COLORS.navy,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  idxBadgeTxt: { color: COLORS.white, fontSize: 10.5, fontWeight: '800' },
  itemName: { flex: 1, minWidth: 0, fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  sizeChip: {
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sizeChipTxt: { fontSize: 10.5, fontWeight: '700', color: COLORS.navyMid },
  delBtn: {
    width: 32,
    height: 32,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemMidRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  miniInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    minHeight: 36,
    backgroundColor: COLORS.card,
    fontSize: 12.5,
    color: COLORS.textPrimary,
  },
  evBtn: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  evBtnActive: { backgroundColor: COLORS.warning, borderColor: COLORS.warning },
  itemGrid: { flexDirection: 'row', gap: 6 },
  gridCol: { flex: 1, minWidth: 0, gap: 3 },
  gridLbl: { fontSize: 10, fontWeight: '800', color: COLORS.textSecondary },
  gridInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    minHeight: 38,
    backgroundColor: COLORS.card,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navy,
  },
  gridInputLocked: { backgroundColor: COLORS.canvas, color: COLORS.textSecondary },
  lineTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 5,
  },
  hsnTxt: { fontSize: 11, color: COLORS.textSecondary },
  lineTotalTxt: { fontSize: 13, fontWeight: '800', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  itemsFooter: {
    marginTop: SPACING.sm + 2,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.canvas,
  },
  itemsFooterTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.navyMid, textAlign: 'center' },
  sumRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    gap: 8,
  },
  sumLbl: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary, flex: 1 },
  sumVal: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  discInputGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  discToggle: {
    width: 30,
    height: 32,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discToggleActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  discToggleTxt: { fontSize: 12, fontWeight: '800', color: COLORS.navyMid },
  smallNumInput: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.sm,
    paddingHorizontal: 8,
    minHeight: 34,
    width: 72,
    textAlign: 'right',
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.navy,
  },
  autoPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  autoPillActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  autoPillTxt: { fontSize: 10.5, fontWeight: '800', color: COLORS.navyMid },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1.5,
    borderTopColor: COLORS.navy,
  },
  grandLbl: { fontSize: 16, fontWeight: '900', color: COLORS.navy },
  grandVal: { fontSize: 20, fontWeight: '900', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  subSecLbl: { fontSize: 12, fontWeight: '800', color: COLORS.navy, marginBottom: 6 },
  quickPayRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  quickPayChip: {
    flex: 1,
    minHeight: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickPayTxt: { fontSize: 12, fontWeight: '800', color: COLORS.tealDark },
  payGrid: { flexDirection: 'row', gap: 6 },
  upiAccChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginRight: 6,
  },
  upiAccChipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  upiAccTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.navyMid },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: SPACING.sm + 2,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: RADIUS.md,
    borderWidth: 1,
  },
  statusBannerTxt: { fontSize: 12.5, fontWeight: '800' },
  stickyFooter: {
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: SPACING.screenH,
    paddingTop: 8,
    gap: 7,
  },
  secondaryActionRow: { flexDirection: 'row', gap: 8 },
  secFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
  },
  secFooterTxt: { fontSize: 13, fontWeight: '800', color: COLORS.navy },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.teal,
  },
  primaryCtaTxt: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
  modalFull: { flex: 1, backgroundColor: COLORS.canvas },
  stockPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.card,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  stockPickPrice: { fontSize: 14.5, fontWeight: '800', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  dimOverlay: { flex: 1, backgroundColor: 'rgba(9, 28, 47, 0.58)', justifyContent: 'center', padding: SPACING.lg },
  dialogCard: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.lg },
  dialogTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: COLORS.navy },
  tplPickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 6,
  },
  tplPickRowActive: { backgroundColor: COLORS.tealSoft, borderColor: COLORS.tealBorder },
  tplPickTxt: { flex: 1, fontSize: 13, fontWeight: '700', color: COLORS.navy },
});
