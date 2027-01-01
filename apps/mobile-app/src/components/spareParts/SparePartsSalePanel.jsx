import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import {
  createSparePartSale,
  isPlanLockedError,
  listSpareParts,
  makeIdempotencyKey,
} from '../../api/spareParts';
import { listCachedCustomers } from '../../db/sqlite';
import { setScanCallback } from '../../utils/scanBus';
import { formatINR, shareReceiptWhatsApp } from '../../utils/format';
import { toMoney } from '../../utils/tax';
import BillPreviewModal from '../../printing/BillPreviewModal';
import SparePartsLockedCard from '../SparePartsLockedCard';
import { showToast } from '../Toast';
import { AnimatedPressable, FadeInView } from '../AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../theme';

const MOBILE_RE = /^[6-9]\d{9}$/;
const MAX_EMPLOYEE_DISCOUNT_PCT = 10;

export default function SparePartsSalePanel({
  isOwner = false,
  shopName = 'CyclePro Shop',
  shopProfile = null,
  billingMode = 'GST',
  salesmanName = '',
  preselectPartId = null,
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [planLocked, setPlanLocked] = useState(null);

  const [customers, setCustomers] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [showCustSuggest, setShowCustSuggest] = useState(false);

  const [cart, setCart] = useState([]);
  const [mobile, setMobile] = useState('');
  const [customerName, setCustomerName] = useState('');

  const [discType, setDiscType] = useState('FLAT'); // 'FLAT' | 'PERCENT'
  const [discValue, setDiscValue] = useState('');
  const [fittingCharge, setFittingCharge] = useState('');
  const [autoRoundOff, setAutoRoundOff] = useState(true);

  const [payAutoCash, setPayAutoCash] = useState(true);
  const [payCash, setPayCash] = useState('');
  const [payUpi, setPayUpi] = useState('');
  const [payBank, setPayBank] = useState('');

  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const [previewBillData, setPreviewBillData] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  const searchTimerRef = useRef(null);
  const activeReqRef = useRef(0);
  const preselectedRef = useRef(false);

  const isGst = String(billingMode || 'GST').toUpperCase() === 'GST';

  const loadCatalog = useCallback(async (queryText = '') => {
    const reqId = ++activeReqRef.current;
    try {
      setPlanLocked(null);
      setErrorMsg('');
      const rows = await listSpareParts(queryText);
      if (reqId !== activeReqRef.current) return;
      setCatalog(rows);
      if (preselectPartId && !preselectedRef.current && !queryText) {
        const hit = rows.find((p) => String(p.id) === String(preselectPartId));
        if (hit && Number(hit.stock_qty || 0) > 0) {
          preselectedRef.current = true;
          const defaultMode =
            hit.unit_code === 'PR' && !hit.allow_pair_split ? 'PR' : hit.unit_code || 'PC';
          const defaultRate =
            hit.unit_code === 'PR' && defaultMode === 'PC'
              ? toMoney(Number(hit.selling_price || 0) / Number(hit.pack_qty || 2))
              : toMoney(hit.selling_price || 0);
          setCart([{ part: hit, qty: 1, unit_mode: defaultMode, customRate: String(defaultRate) }]);
        }
      }
    } catch (err) {
      if (reqId !== activeReqRef.current) return;
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else {
        setErrorMsg(
          err?.isOffline
            ? 'Server unreachable — connect to Wi-Fi LAN or VPS to load spare parts.'
            : err?.friendlyMessage || 'Could not load spare parts.'
        );
      }
    } finally {
      if (reqId === activeReqRef.current) setLoading(false);
    }
  }, [preselectPartId]);

  useEffect(() => {
    loadCatalog('');
    listCachedCustomers('')
      .then((rows) => setCustomers((rows || []).filter((c) => !c.is_walkin)))
      .catch(() => {});
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [loadCatalog]);

  const handleSearchChange = (v) => {
    setSearch(v);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      loadCatalog(v);
    }, 300);
  };

  const getDefaultRate = (part, mode) => {
    if (part.unit_code === 'PR' && mode === 'PC') {
      return toMoney(Number(part.selling_price || 0) / Number(part.pack_qty || 2));
    }
    return toMoney(part.selling_price || 0);
  };

  const addPart = (part) => {
    const stock = Number(part.stock_qty || 0);
    if (stock <= 0) {
      showToast(`${part.sku} is out of stock`, 'warning');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.part.id === part.id);
      if (existing) {
        const deductPerUnit =
          part.unit_code === 'PR' && existing.unit_mode === 'PR' ? Number(part.pack_qty || 2) : 1;
        if ((existing.qty + 1) * deductPerUnit > stock) {
          showToast(`Only ${stock} PC available for ${part.sku}`, 'warning');
          return prev;
        }
        return prev.map((c) => (c.part.id === part.id ? { ...c, qty: c.qty + 1 } : c));
      }
      const defaultMode = part.unit_code === 'PR' && !part.allow_pair_split ? 'PR' : part.unit_code || 'PC';
      const defaultRate = getDefaultRate(part, defaultMode);
      return [...prev, { part, qty: 1, unit_mode: defaultMode, customRate: String(defaultRate) }];
    });
    Haptics.selectionAsync().catch(() => {});
  };

  const updateCartQty = (partId, delta) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.part.id !== partId) return c;
          const nextQty = c.qty + delta;
          if (nextQty <= 0) return null;
          const deductPerUnit =
            c.part.unit_code === 'PR' && c.unit_mode === 'PR' ? Number(c.part.pack_qty || 2) : 1;
          if (nextQty * deductPerUnit > Number(c.part.stock_qty || 0)) {
            showToast(`Only ${c.part.stock_qty} PC available`, 'warning');
            return c;
          }
          return { ...c, qty: nextQty };
        })
        .filter(Boolean)
    );
  };

  const updateUnitMode = (partId, mode) => {
    setCart((prev) =>
      prev.map((c) => {
        if (c.part.id !== partId) return c;
        const rate = getDefaultRate(c.part, mode);
        return { ...c, unit_mode: mode, customRate: String(rate) };
      })
    );
  };

  const updateItemRate = (partId, val) => {
    setCart((prev) => prev.map((c) => (c.part.id === partId ? { ...c, customRate: val } : c)));
  };

  // Match sparePartsSales.service.js math exactly down to the paisa
  const calc = useMemo(() => {
    let subtotal = 0;
    let rawGstTotal = 0;
    const computedItems = cart.map((c) => {
      const p = c.part;
      const defaultRate = getDefaultRate(p, c.unit_mode);
      const unitPrice = isOwner ? Math.max(0, Number(c.customRate ?? defaultRate) || 0) : defaultRate;
      const lineTaxable = toMoney(unitPrice * c.qty);
      const gstRate = isGst ? Math.max(0, Number(p.gst_rate ?? 0)) : 0;
      const itemGst = toMoney((lineTaxable * gstRate) / 100);
      const lineTotal = toMoney(lineTaxable + itemGst);
      subtotal = toMoney(subtotal + lineTaxable);
      rawGstTotal = toMoney(rawGstTotal + itemGst);
      return {
        part: p,
        qty: c.qty,
        unit_mode: c.unit_mode,
        unit_price: unitPrice,
        gst_rate: gstRate,
        gst_amount: itemGst,
        line_taxable: lineTaxable,
        line_total: lineTotal,
      };
    });

    const dVal = Math.max(0, Number(discValue || 0) || 0);
    const discountAmount =
      discType === 'PERCENT'
        ? toMoney((subtotal * Math.min(100, dVal)) / 100)
        : toMoney(Math.min(subtotal, dVal));
    const effectiveDiscPct = subtotal > 0 ? toMoney((discountAmount / subtotal) * 100) : 0;
    const additionalCharges = Math.max(0, Number(fittingCharge || 0) || 0);
    const taxableAmount = toMoney(Math.max(0, subtotal - discountAmount) + additionalCharges);
    const discRatio = subtotal > 0 ? Math.max(0, subtotal - discountAmount) / subtotal : 1;
    const gstTotal = isGst ? toMoney(rawGstTotal * discRatio) : 0;
    const cgstAmount = toMoney(gstTotal / 2);
    const sgstAmount = toMoney(gstTotal - cgstAmount);
    const preRoundTotal = toMoney(taxableAmount + gstTotal);
    const roundOff = autoRoundOff ? toMoney(Math.round(preRoundTotal) - preRoundTotal) : 0;
    const grandTotal = Math.max(0, toMoney(preRoundTotal + roundOff));
    const totalQty = cart.reduce((s, c) => s + c.qty, 0);

    return {
      computedItems,
      subtotal,
      discountAmount,
      effectiveDiscPct,
      additionalCharges,
      taxableAmount,
      gstTotal,
      cgstAmount,
      sgstAmount,
      roundOff,
      grandTotal,
      totalQty,
    };
  }, [cart, isOwner, isGst, discType, discValue, fittingCharge, autoRoundOff]);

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

  const buildExePreviewData = (invoiceNo, extra = {}) => ({
    invoiceNo: invoiceNo || 'SP-PREVIEW',
    invoiceDate: extra.invoiceDate || new Date().toISOString(),
    invoiceType: 'RETAIL',
    billingMode: isGst ? 'GST' : 'NON_GST',
    shopName,
    salesmanName,
    customerName: extra.customerName || selectedCustomer?.name || customerName.trim() || 'Walk-in Customer',
    phone: extra.phone || selectedCustomer?.phone || mobile.trim() || '',
    customerAddress: selectedCustomer?.address || '',
    customerCity: selectedCustomer?.city || '',
    customerCurrentBalance: Number(selectedCustomer?.current_balance || 0),
    isOfflineDraft: Boolean(extra.isPreview),
    items: (extra.items || calc.computedItems).map((it) => {
      if (it.part) {
        return {
          model_name: it.part.name,
          sku: `${it.part.sku} (${it.unit_mode})`,
          hsn_code: it.part.hsn_code || '8714',
          qty: it.qty,
          selling_price: it.unit_price,
          gst_rate: it.gst_rate,
          gst_amount: it.gst_amount,
          line_total: it.line_total,
        };
      }
      return {
        model_name: it.name,
        sku: `${it.sku} (${it.unit_mode})`,
        hsn_code: it.hsn_code || '8714',
        qty: it.qty,
        selling_price: it.unit_price,
        gst_rate: it.gst_rate || 0,
        gst_amount: it.gst_amount || 0,
        line_total: it.line_total,
      };
    }),
    subtotal: extra.subtotal ?? calc.subtotal,
    discountAmount: extra.discountAmount ?? calc.discountAmount,
    additionalCharges: extra.additionalCharges ?? calc.additionalCharges,
    cgstAmount: extra.cgstAmount ?? calc.cgstAmount,
    sgstAmount: extra.sgstAmount ?? calc.sgstAmount,
    gstTotal: extra.gstTotal ?? calc.gstTotal,
    roundOff: extra.roundOff ?? calc.roundOff,
    grandTotal: extra.grandTotal ?? calc.grandTotal,
    paidAmount: extra.paidAmount ?? paidTotal,
    balanceAmount: extra.balanceAmount ?? balanceDue,
    splitPayments: extra.splitPayments || {
      cash_amount: cashAmt,
      upi_amount: upiAmt,
      bank_amount: bankAmt,
    },
  });

  const handleOpenPreview = () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Tap a spare part first to preview the bill.');
      return;
    }
    setPreviewBillData(buildExePreviewData('SP-PREVIEW', { isPreview: true }));
    setPreviewOpen(true);
  };

  const handleSubmit = async () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Tap a spare part from the list above to add it.');
      return;
    }
    if (!isOwner && calc.effectiveDiscPct > MAX_EMPLOYEE_DISCOUNT_PCT + 0.001) {
      Alert.alert(
        'Discount Cap Exceeded',
        `Total discount (${calc.effectiveDiscPct.toFixed(1)}%) exceeds staff limit (${MAX_EMPLOYEE_DISCOUNT_PCT}%).`
      );
      return;
    }
    const cleanMobile = (selectedCustomer?.phone || mobile).replace(/\D/g, '').slice(0, 10);
    if (!MOBILE_RE.test(cleanMobile) || cleanMobile === '0000000000') {
      Alert.alert(
        '10-Digit Mobile Required',
        'Valid 10-digit Indian customer mobile (starting with 6-9) is compulsory for Spare Parts billing.'
      );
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
      const cleanName = selectedCustomer?.name || customerName.trim() || `Customer (${cleanMobile})`;
      const payload = {
        customer_mobile: cleanMobile,
        customer_name: cleanName,
        billing_mode: isGst ? 'GST' : 'NON_GST',
        discount_type: discType,
        discount_value: Math.max(0, Number(discValue || 0) || 0),
        additional_charges: calc.additionalCharges,
        round_off: calc.roundOff,
        idempotency_key: makeIdempotencyKey('sp-sale'),
        split_payments: {
          cash_amount: cashAmt,
          upi_amount: upiAmt,
          bank_amount: bankAmt,
          card_amount: 0,
        },
        items: calc.computedItems.map((c) => ({
          spare_part_id: c.part.id,
          qty: c.qty,
          unit_mode: c.unit_mode,
          ...(isOwner ? { selling_price: c.unit_price } : {}),
          gst_rate: c.gst_rate,
        })),
      };
      const out = await createSparePartSale(payload);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      const savedPreview = buildExePreviewData(out.invoice?.invoice_no, {
        invoiceDate: out.invoice?.invoice_date,
        customerName: cleanName,
        phone: cleanMobile,
        items: out.items || [],
        subtotal: out.invoice?.subtotal,
        discountAmount: out.invoice?.discount_amount,
        additionalCharges: calc.additionalCharges,
        cgstAmount: out.invoice?.cgst_amount,
        sgstAmount: out.invoice?.sgst_amount,
        gstTotal: Number(out.invoice?.cgst_amount || 0) + Number(out.invoice?.sgst_amount || 0),
        roundOff: calc.roundOff,
        grandTotal: out.invoice?.grand_total,
        paidAmount: out.invoice?.paid_amount,
        balanceAmount: out.invoice?.balance_amount,
      });

      setReceipt({
        invoice: out.invoice,
        items: out.items || [],
        phone: cleanMobile,
        customerName: cleanName,
        previewData: savedPreview,
      });
      setPreviewBillData(savedPreview);
      setPreviewOpen(true);

      setCart([]);
      setMobile('');
      setCustomerName('');
      setSelectedCustomer(null);
      setDiscValue('');
      setFittingCharge('');
      setPayAutoCash(true);
      setPayCash('');
      setPayUpi('');
      setPayBank('');
      showToast(`Bill ${out?.invoice?.invoice_no || ''} saved`, 'success');
      await loadCatalog(search);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else Alert.alert('Bill Failed', err.friendlyMessage || 'Could not save spare parts bill.');
    } finally {
      setSaving(false);
    }
  };

  if (planLocked) {
    return <SparePartsLockedCard currentPlan={planLocked.currentPlan} message={planLocked.message} />;
  }

  if (receipt) {
    return (
      <View style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}>
          <FadeInView duration={220} style={[styles.receiptCard, SHADOW_LG]}>
            <View style={styles.checkCircle}>
              <Ionicons name="checkmark-outline" size={34} color={COLORS.white} />
            </View>
            <Text style={styles.receiptTitle}>Spare Parts Bill Saved</Text>
            <Text style={styles.receiptNo}>{receipt.invoice?.invoice_no}</Text>
            <Text style={styles.receiptMeta}>
              {receipt.customerName} • {receipt.phone}
            </Text>
            <Text style={styles.receiptTotal}>{formatINR(receipt.invoice?.grand_total)}</Text>
            <Text style={styles.receiptMeta}>
              Paid {formatINR(receipt.invoice?.paid_amount)} • Due {formatINR(receipt.invoice?.balance_amount)}
            </Text>
            {isOwner && receipt.invoice?.estimated_profit !== undefined ? (
              <View style={styles.profitPill}>
                <Text style={styles.profitText}>
                  Est. Profit: {formatINR(receipt.invoice.estimated_profit)}
                </Text>
              </View>
            ) : null}

            <View style={styles.receiptItems}>
              {receipt.items.map((it) => (
                <View key={`${it.spare_part_id}-${it.unit_mode}`} style={styles.rItemRow}>
                  <Text style={styles.rItemName} numberOfLines={1}>
                    {it.name} × {it.qty} {it.unit_mode}
                  </Text>
                  <Text style={styles.rItemAmt}>{formatINR(it.line_total)}</Text>
                </View>
              ))}
            </View>

            <AnimatedPressable
              style={[styles.btn, { backgroundColor: COLORS.teal, marginBottom: SPACING.sm, width: '100%' }]}
              onPress={() => {
                setPreviewBillData(receipt.previewData);
                setPreviewOpen(true);
              }}
            >
              <Ionicons name="print-outline" size={17} color={COLORS.white} />
              <Text style={styles.btnText}>Preview &amp; Print Bill</Text>
            </AnimatedPressable>

            <View style={styles.shareRow}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.btn, { backgroundColor: COLORS.whatsapp }]}
                onPress={() =>
                  shareReceiptWhatsApp({
                    phone: receipt.phone,
                    invoiceNo: receipt.invoice?.invoice_no,
                    shopName,
                    customerName: receipt.customerName,
                    items: receipt.items.map((it) => ({
                      model_name: it.name,
                      frame_number: `${it.sku} (${it.unit_mode})`,
                      line_total: it.line_total,
                    })),
                    grandTotal: receipt.invoice?.grand_total,
                    paidAmount: receipt.invoice?.paid_amount,
                    balanceAmount: receipt.invoice?.balance_amount,
                    paymentMode: receipt.invoice?.payment_status || 'PAID',
                  })
                }
              >
                <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
                <Text style={styles.btnText}>WhatsApp</Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.btn, { backgroundColor: COLORS.navy }]}
                onPress={() => setReceipt(null)}
              >
                <Ionicons name="add-outline" size={18} color={COLORS.white} />
                <Text style={styles.btnText}>New Bill</Text>
              </AnimatedPressable>
            </View>
          </FadeInView>
        </ScrollView>

        <BillPreviewModal
          visible={previewOpen}
          onClose={() => setPreviewOpen(false)}
          billData={previewBillData}
          shopProfile={shopProfile}
        />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: SPACING.xl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* A. Customer Card with Autocomplete */}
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

        {/* B. Search & Tap Catalog */}
        <FadeInView delay={25} duration={180} style={[styles.card, SHADOW]}>
          <View style={styles.rowBetween}>
            <View style={styles.secHead}>
              <Ionicons name="construct-outline" size={16} color={COLORS.teal} />
              <Text style={styles.secTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Add Spare Parts ({catalog.length})
              </Text>
            </View>
            <TouchableOpacity onPress={() => loadCatalog(search)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
              <Ionicons name="refresh-outline" size={18} color={COLORS.tealDark} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchActionRow}>
            <View style={[styles.searchWrap, { flex: 1, minWidth: 0 }]}>
              <Ionicons name="search-outline" size={17} color={COLORS.textSecondary} />
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={handleSearchChange}
                placeholder="Search SKU, part name, or alias..."
                placeholderTextColor={COLORS.textMuted}
              />
              {search ? (
                <TouchableOpacity
                  onPress={() => {
                    setSearch('');
                    loadCatalog('');
                  }}
                >
                  <Ionicons name="close-circle" size={17} color={COLORS.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <AnimatedPressable
              style={styles.qrIconBtn}
              onPress={() => {
                setScanCallback((part) => {
                  if (part?.id) addPart(part);
                });
                router.push({ pathname: '/scanner', params: { mode: 'spare' } });
              }}
              accessibilityLabel="Scan Spare Part QR"
            >
              <Ionicons name="qr-code-outline" size={20} color={COLORS.white} />
            </AnimatedPressable>
          </View>

          {errorMsg ? (
            <View style={styles.errBox}>
              <Text style={styles.errTxt}>{errorMsg}</Text>
              <TouchableOpacity onPress={() => { setLoading(true); loadCatalog(search); }}>
                <Text style={styles.retryLink}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : loading ? (
            <ActivityIndicator color={COLORS.teal} style={{ marginVertical: SPACING.md }} />
          ) : (
            <ScrollView style={{ maxHeight: 190, marginTop: SPACING.sm }} nestedScrollEnabled>
              {catalog.length === 0 ? (
                <Text style={styles.muted}>No matching spare parts.</Text>
              ) : (
                catalog.map((p) => {
                  const stock = Number(p.stock_qty || 0);
                  const out = stock <= 0;
                  return (
                    <TouchableOpacity
                      key={p.id}
                      style={[styles.partRow, out && { opacity: 0.45 }]}
                      onPress={() => addPart(p)}
                      disabled={out}
                    >
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.partName} numberOfLines={1}>
                          {p.name}
                        </Text>
                        <Text style={styles.muted} numberOfLines={1}>
                          {p.sku} • {p.unit_code} • Stock: {stock} PC{out ? ' (Out)' : ''}
                        </Text>
                      </View>
                      <Text style={styles.partRate}>{formatINR(p.selling_price)}</Text>
                      <Ionicons
                        name={out ? 'close-circle-outline' : 'add-circle'}
                        size={22}
                        color={out ? COLORS.danger : COLORS.teal}
                      />
                    </TouchableOpacity>
                  );
                })
              )}
            </ScrollView>
          )}
        </FadeInView>

        {/* C. Stacked Cart Cards */}
        <FadeInView delay={40} duration={180} style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="cart-outline" size={16} color={COLORS.teal} />
            <Text style={styles.secTitle}>Cart ({calc.totalQty} units)</Text>
          </View>
          {calc.computedItems.length === 0 ? (
            <Text style={styles.muted}>Tap any spare part above to start billing.</Text>
          ) : (
            <View style={{ gap: SPACING.sm }}>
              {calc.computedItems.map((it, idx) => {
                const p = it.part;
                const orig = cart[idx];
                const isPair = p.unit_code === 'PR' && p.allow_pair_split;
                return (
                  <View key={p.id} style={styles.cartCard}>
                    <View style={styles.rowBetween}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.partName} numberOfLines={1}>
                          #{idx + 1} {p.name}
                        </Text>
                        <Text style={styles.muted}>
                          {p.sku} • HSN {p.hsn_code || '8714'}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => setCart((prev) => prev.filter((x) => x.part.id !== p.id))}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Ionicons name="trash-outline" size={17} color={COLORS.danger} />
                      </TouchableOpacity>
                    </View>

                    <View style={[styles.rowBetween, { marginTop: 6, gap: SPACING.sm }]}>
                      {isPair ? (
                        <View style={styles.modeRow}>
                          {['PC', 'PR'].map((m) => (
                            <TouchableOpacity
                              key={m}
                              style={[styles.modeChip, it.unit_mode === m && styles.modeChipActive]}
                              onPress={() => updateUnitMode(p.id, m)}
                            >
                              <Text style={[styles.modeChipText, it.unit_mode === m && { color: COLORS.white }]} allowFontScaling={false}>
                                {m}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : (
                        <View style={styles.unitTag}>
                          <Text style={styles.unitTagTxt}>{it.unit_mode}</Text>
                        </View>
                      )}
                      <View style={styles.stepper}>
                        <TouchableOpacity style={styles.stepBtn} onPress={() => updateCartQty(p.id, -1)}>
                          <Ionicons name="remove-outline" size={16} color={COLORS.navy} />
                        </TouchableOpacity>
                        <Text style={styles.stepVal}>{it.qty}</Text>
                        <TouchableOpacity style={styles.stepBtn} onPress={() => updateCartQty(p.id, 1)}>
                          <Ionicons name="add-outline" size={16} color={COLORS.navy} />
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={styles.itemGrid}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                          <Text style={styles.gridLbl}>RATE (₹)</Text>
                          {!isOwner ? <Ionicons name="lock-closed-outline" size={10} color={COLORS.textMuted} /> : null}
                        </View>
                        <TextInput
                          style={[styles.gridInput, !isOwner && styles.gridInputLocked]}
                          editable={isOwner}
                          keyboardType="numeric"
                          value={isOwner ? String(orig.customRate ?? it.unit_price) : String(it.unit_price)}
                          onChangeText={(v) => updateItemRate(p.id, v)}
                        />
                      </View>
                      <View style={{ flex: 0.7 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                          <Text style={styles.gridLbl}>GST %</Text>
                          <Ionicons name="lock-closed-outline" size={10} color={COLORS.textMuted} />
                        </View>
                        <View style={[styles.gridInput, styles.gridInputLocked, { justifyContent: 'center' }]}>
                          <Text style={styles.gridVal}>{isGst ? `${it.gst_rate}%` : '0%'}</Text>
                        </View>
                      </View>
                      <View style={{ flex: 1.1, alignItems: 'flex-end', justifyContent: 'flex-end' }}>
                        <Text style={styles.gridLbl}>LINE TOTAL</Text>
                        <Text style={styles.lineTotalTxt}>{formatINR(it.line_total)}</Text>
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
              {!isOwner ? <Text style={styles.capNote}>Max {MAX_EMPLOYEE_DISCOUNT_PCT}%</Text> : null}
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

          {isGst && calc.gstTotal > 0 ? (
            <View style={styles.sumRow}>
              <Text style={styles.sumLbl}>CGST + SGST</Text>
              <Text style={styles.sumVal}>{formatINR(calc.gstTotal)}</Text>
            </View>
          ) : null}

          <View style={styles.sumRow}>
            <TouchableOpacity
              style={styles.roundToggle}
              onPress={() => setAutoRoundOff((r) => !r)}
            >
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

          {/* Split Payments */}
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

          <View style={[styles.settlePill, isOverpaid ? styles.settleErr : balanceDue > 0 ? styles.settleWarn : styles.settleOk]}>
            <Text style={[styles.settleTxt, isOverpaid ? { color: COLORS.dangerText } : balanceDue > 0 ? { color: COLORS.warningText } : { color: COLORS.successText }]}>
              {isOverpaid
                ? `Overpaid by ${formatINR(paidTotal - calc.grandTotal)}`
                : balanceDue > 0
                ? `Balance Due (Udhaari): ${formatINR(balanceDue)}`
                : `Fully Settled ${formatINR(paidTotal)}`}
            </Text>
          </View>
        </FadeInView>
      </ScrollView>

      {/* Sticky Bottom Action Bar */}
      <View style={[styles.stickyFooter, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 8, 12) }]}>
        <TouchableOpacity style={styles.previewBtn} onPress={handleOpenPreview}>
          <Ionicons name="eye-outline" size={18} color={COLORS.navy} />
          <Text style={styles.previewBtnTxt} allowFontScaling={false}>
            Preview
          </Text>
        </TouchableOpacity>
        <AnimatedPressable
          containerStyle={{ flex: 1.8 }}
          style={[styles.submitBtn, saving && { opacity: 0.7 }]}
          onPress={handleSubmit}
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

      <BillPreviewModal
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        billData={previewBillData}
        shopProfile={shopProfile}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm, gap: SPACING.md },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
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
  errBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  errTxt: { flex: 1, fontSize: 11.5, color: COLORS.dangerText, fontWeight: '600' },
  retryLink: { fontSize: 12, fontWeight: '800', color: COLORS.danger },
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
  modeRow: { flexDirection: 'row', gap: 6 },
  modeChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border },
  modeChipActive: { backgroundColor: COLORS.purple, borderColor: COLORS.purple },
  modeChipText: { fontSize: 10.5, fontWeight: '800', color: COLORS.navyMid },
  unitTag: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, backgroundColor: COLORS.infoBg, borderWidth: 1, borderColor: COLORS.infoBorder },
  unitTagTxt: { fontSize: 10, fontWeight: '800', color: COLORS.info },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  stepVal: { minWidth: 20, textAlign: 'center', fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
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
  receiptCard: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.xl, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', gap: SPACING.xs },
  checkCircle: { width: 60, height: 60, borderRadius: 30, backgroundColor: COLORS.success, alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.xs },
  receiptTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy },
  receiptNo: { fontSize: 14, fontWeight: '800', color: COLORS.teal, fontVariant: ['tabular-nums'] },
  receiptMeta: { fontSize: 12.5, color: COLORS.textSecondary },
  receiptTotal: { fontSize: 26, fontWeight: '800', color: COLORS.navy, marginTop: SPACING.xs, fontVariant: ['tabular-nums'] },
  profitPill: { backgroundColor: COLORS.successBg, borderWidth: 1, borderColor: COLORS.successBorder, paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.pill },
  profitText: { fontSize: 12, fontWeight: '800', color: COLORS.successText },
  receiptItems: { width: '100%', marginTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.sm },
  rItemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: SPACING.sm },
  rItemName: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.navy },
  rItemAmt: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  shareRow: { flexDirection: 'row', gap: SPACING.sm, width: '100%' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: SPACING.touchMin, borderRadius: RADIUS.md },
  btnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
});
