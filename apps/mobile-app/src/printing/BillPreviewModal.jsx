import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  PAPER_FORMATS,
  getPrintSettings,
  getTemplateById,
  savePrintSettings,
} from './printSettings';
import { amountToIndianWords, formatMoneyINR } from './billTemplate';
import { printBill, shareBillPdf } from './printService';
import { shareReceiptWhatsApp } from '../utils/format';
import { AnimatedPressable } from '../components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';

function buildPreviewPaymentLine(billData) {
  const sp = billData?.splitPayments || billData?.split_payments || {};
  const parts = [];
  const cash = Number(sp.cash_amount ?? sp.cash ?? 0) || 0;
  const upi = Number(sp.upi_amount ?? sp.upi ?? 0) || 0;
  const bank = Number(sp.bank_amount ?? sp.bank ?? 0) || 0;
  const card = Number(sp.card_amount ?? sp.card ?? 0) || 0;
  if (cash > 0) parts.push(`Cash ${formatMoneyINR(cash, true)}`);
  if (upi > 0) parts.push(`UPI ${formatMoneyINR(upi, true)}`);
  if (bank > 0) parts.push(`Bank ${formatMoneyINR(bank, true)}`);
  if (card > 0) parts.push(`Card ${formatMoneyINR(card, true)}`);
  if (parts.length > 0) return parts.join(' • ');
  if (Array.isArray(billData?.payments) && billData.payments.length > 0) {
    return billData.payments
      .filter((p) => Number(p.amount || 0) > 0)
      .map((p) => `${String(p.payment_mode || p.mode || 'PAY').replace('_TRANSFER', '')} ${formatMoneyINR(p.amount, true)}`)
      .join(' • ');
  }
  return String(billData?.paymentMode || '');
}

export default function BillPreviewModal({
  visible,
  onClose,
  billData,
  shopProfile = null,
  initialSettings = null,
  onSettingsChanged = null,
}) {
  const insets = useSafeAreaInsets();
  const [settings, setSettings] = useState(initialSettings || null);
  const [busy, setBusy] = useState(''); // '' | 'print' | 'pdf'

  useEffect(() => {
    if (!visible) return;
    let active = true;
    getPrintSettings().then((saved) => {
      if (active) setSettings(initialSettings ? { ...saved, ...initialSettings } : saved);
    });
    return () => {
      active = false;
    };
  }, [visible, initialSettings]);

  const activeFormat = settings?.paperFormat || 'A4';
  const isThermal = activeFormat === 'THERMAL_80' || activeFormat === 'THERMAL_58';
  const is58 = activeFormat === 'THERMAL_58';
  const tpl = useMemo(() => getTemplateById(settings?.templateId), [settings?.templateId]);
  const accent = tpl.accentColor;

  const billingMode = String(billData?.billingMode || billData?.billing_mode || 'GST').toUpperCase();
  const isNonGst = billingMode === 'NON_GST' || billingMode === 'COMPOSITION';
  const isEstimation = Boolean(billData?.isEstimation || String(billData?.docType || '').toUpperCase() === 'ESTIMATION');
  const isReturn = Boolean(billData?.isReturn || String(billData?.docType || '').toUpperCase() === 'RETURN');
  const invoiceNo = String(billData?.invoiceNo || billData?.invoice_no || 'DRAFT');
  const isDraft = Boolean(
    billData?.isOfflineDraft || billData?.is_offline_draft || /^DRAFT/i.test(invoiceNo)
  );
  const invoiceTitle = isReturn
    ? 'RETURN / CREDIT NOTE'
    : isEstimation
    ? 'ESTIMATION / QUOTATION'
    : isNonGst
    ? 'BILL OF SUPPLY'
    : tpl.invoiceTitle;

  const shopName =
    [shopProfile?.firm_legal_name, shopProfile?.firm_trade_name, shopProfile?.legal_name, shopProfile?.name, billData?.shopName].find(
      (n) => n && !/^demo$/i.test(String(n).trim())
    ) ||
    billData?.shopName ||
    'CyclePro Showroom';
  const shopAddress = [shopProfile?.firm_address || shopProfile?.address, shopProfile?.city, shopProfile?.pincode]
    .filter(Boolean)
    .join(', ');
  const gstin = shopProfile?.firm_gstin || shopProfile?.gstin || '';
  const upiId = billData?.upiId || shopProfile?.firm_upi_id || '';
  const items = Array.isArray(billData?.items) ? billData.items : [];

  const subtotal = Number(billData?.subtotal ?? 0) || items.reduce((s, it) => s + Number(it.selling_price || 0) * Math.max(1, Number(it.qty || 1)), 0);
  const discountAmount = Number(billData?.discountAmount ?? billData?.discount_amount ?? 0) || 0;
  const fittingCharge = Number(billData?.additionalCharges ?? billData?.additional_charges ?? 0) || 0;
  const gstTotal = isNonGst ? 0 : Number(billData?.gstTotal ?? billData?.gstAmount ?? 0) || 0;
  const roundOff = Number(billData?.roundOff ?? billData?.round_off ?? 0) || 0;
  const grandTotal = Number(billData?.grandTotal ?? billData?.grand_total ?? 0) || 0;
  const paidAmount = Number(billData?.paidAmount ?? billData?.paid_amount ?? 0) || 0;
  const balanceAmount = Math.max(0, Number(billData?.balanceAmount ?? billData?.balance_amount ?? grandTotal - paidAmount) || 0);
  const paymentLine = buildPreviewPaymentLine(billData);

  const handleSelectFormat = async (fmtKey) => {
    Haptics.selectionAsync().catch(() => {});
    const next = await savePrintSettings({ paperFormat: fmtKey });
    setSettings(next);
    if (onSettingsChanged) onSettingsChanged(next);
  };

  const handlePrint = async () => {
    if (!billData || busy) return;
    setBusy('print');
    try {
      const res = await printBill(billData, shopProfile, settings);
      if (res?.skipped) {
        Alert.alert('Please Wait', res.reason);
      }
    } catch (err) {
      Alert.alert('Print Error', err?.message || 'Could not open Android Print preview.');
    } finally {
      setBusy('');
    }
  };

  const handleSharePdf = async () => {
    if (!billData || busy) return;
    setBusy('pdf');
    try {
      await shareBillPdf(billData, shopProfile, settings);
    } catch (err) {
      Alert.alert('PDF Error', err?.message || 'Could not export PDF bill.');
    } finally {
      setBusy('');
    }
  };

  const handleWhatsApp = async () => {
    if (!billData) return;
    try {
      await shareReceiptWhatsApp({
        phone: billData.phone || billData.customer_mobile || '',
        invoiceNo,
        shopName,
        customerName: billData.customerName || billData.customer_name || 'Walk-in Customer',
        items,
        grandTotal,
        paidAmount,
        balanceAmount,
        paymentMode: paymentLine || billData.paymentMode || 'CASH',
      });
    } catch (err) {
      Alert.alert('WhatsApp Error', err?.message || 'Could not open WhatsApp.');
    }
  };

  if (!visible || !billData) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {/* Top safe-area bar */}
        <View style={styles.topBar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.topTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Bill Preview — {invoiceNo}
            </Text>
            <Text style={styles.topSub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {tpl.shortName} • {settings?.copies === 2 ? '2 Copies' : '1 Copy'}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-outline" size={24} color={COLORS.white} />
          </TouchableOpacity>
        </View>

        {/* Format Switcher */}
        <View style={styles.formatBar}>
          {PAPER_FORMATS.map((fmt) => {
            const active = activeFormat === fmt.key;
            return (
              <TouchableOpacity
                key={fmt.key}
                style={[styles.fmtChip, active && { backgroundColor: accent, borderColor: accent }]}
                onPress={() => handleSelectFormat(fmt.key)}
              >
                <Text style={[styles.fmtText, active && { color: COLORS.white }]} allowFontScaling={false}>
                  {fmt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Paper Sheet Preview */}
        <ScrollView
          style={styles.previewBg}
          contentContainerStyle={[styles.previewScroll, { paddingBottom: SPACING.xl }]}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[
              styles.paperSheet,
              SHADOW,
              isThermal && {
                maxWidth: is58 ? 250 : 320,
                borderStyle: 'dashed',
                borderColor: '#64748b',
              },
              tpl.borderStyle === 'DOUBLE' && !isThermal && {
                borderWidth: 3,
                borderColor: accent,
              },
            ]}
          >
            {/* Header */}
            <View style={[styles.sheetHeader, { borderBottomColor: accent }, isThermal && { alignItems: 'center' }]}>
              <View style={[styles.titleTag, { backgroundColor: accent }]}>
                <Text style={styles.titleTagText} allowFontScaling={false}>
                  {invoiceTitle}
                </Text>
              </View>
              <Text style={[styles.shopName, isThermal && { textAlign: 'center', fontSize: 15 }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {shopName}
              </Text>
              <Text style={[styles.sheetSub, isThermal && { textAlign: 'center' }]}>{tpl.dealerSubtitle}</Text>
              {shopAddress ? (
                <Text style={[styles.sheetSub, isThermal && { textAlign: 'center' }]} numberOfLines={2}>
                  {shopAddress}
                </Text>
              ) : null}
              {gstin ? <Text style={[styles.sheetMetaBold, isThermal && { textAlign: 'center' }]}>GSTIN: {gstin}</Text> : null}
              {isDraft ? (
                <View style={styles.draftPill}>
                  <Text style={styles.draftText} allowFontScaling={false}>
                    DRAFT - Pending Sync
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Customer + Bill Meta */}
            <View style={[styles.metaBox, isThermal && { flexDirection: 'column', gap: 6 }]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.microLbl, { color: accent }]}>BILL TO</Text>
                <Text style={styles.custName} numberOfLines={1}>
                  {billData.customerName || billData.customer_name || 'Walk-in Customer'}
                </Text>
                {(billData.phone || billData.customer_mobile) ? (
                  <Text style={styles.sheetSub}>Mob: {billData.phone || billData.customer_mobile}</Text>
                ) : null}
                {(billData.customerAddress || billData.customer_address) ? (
                  <Text style={styles.sheetSub} numberOfLines={2}>
                    {billData.customerAddress || billData.customer_address}
                  </Text>
                ) : null}
              </View>
              <View style={{ alignItems: isThermal ? 'flex-start' : 'flex-end' }}>
                <Text style={[styles.invNoText, { color: accent }]}>{invoiceNo}</Text>
                <Text style={styles.sheetSub}>
                  {String(billData.invoiceType || billData.invoice_type || 'RETAIL').toUpperCase()} ({isNonGst ? 'Non-GST' : 'GST'})
                </Text>
              </View>
            </View>

            {/* Items */}
            <View style={styles.itemsBox}>
              <View style={[styles.itemHead, { borderBottomColor: accent }]}>
                <Text style={styles.microLbl}>ITEMS ({items.length})</Text>
                <Text style={styles.microLbl}>AMOUNT</Text>
              </View>
              {items.length === 0 ? (
                <Text style={[styles.sheetSub, { paddingVertical: 8, textAlign: 'center' }]}>Summary Invoice</Text>
              ) : (
                items.map((it, idx) => {
                  const qty = Math.max(1, Number(it.qty || it.quantity || 1));
                  const title = [it.brand_name, it.model_name || it.label || it.name].filter(Boolean).join(' ') || 'Cycle';
                  const frame = it.frame_number_snapshot || it.frame_number || '';
                  const serialObj = it.e_cycle_serials_json || {};
                  const bat = it.battery_no || serialObj.battery_no || '';
                  const mot = it.motor_no || serialObj.motor_no || '';
                  const chg = it.charger_no || serialObj.charger_no || '';
                  const lineTotal = Number(
                    it.line_total ?? Number(it.selling_price || it.mrp || 0) * qty
                  );
                  return (
                    <View key={`${frame || idx}-${idx}`} style={styles.itemRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.itemTitle} numberOfLines={2}>
                          {idx + 1}. {title}{it.size ? ` (${it.size})` : ''}
                        </Text>
                        <Text style={styles.itemMeta}>
                          {qty} PCS × {formatMoneyINR(it.selling_price || it.mrp || 0)}
                          {!isNonGst && Number(it.gst_rate ?? 0) > 0 ? ` • GST ${it.gst_rate}%` : ''}
                          {it.hsn_code ? ` • HSN ${it.hsn_code}` : ''}
                        </Text>
                        {frame ? <Text style={[styles.frameTxt, { color: accent }]}>Frame: {frame}</Text> : null}
                        {settings?.showEcycleSerials !== false && (bat || mot || chg) ? (
                          <Text style={styles.serialTxt}>
                            {[bat ? `Bat: ${bat}` : '', mot ? `Mot: ${mot}` : '', chg ? `Chg: ${chg}` : '']
                              .filter(Boolean)
                              .join(' | ')}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.itemAmt}>{formatMoneyINR(lineTotal, true)}</Text>
                    </View>
                  );
                })
              )}
            </View>

            {/* Totals */}
            <View style={styles.totalsBox}>
              <View style={styles.totLine}>
                <Text style={styles.totLbl}>Subtotal</Text>
                <Text style={styles.totVal}>{formatMoneyINR(subtotal, true)}</Text>
              </View>
              {discountAmount > 0 ? (
                <View style={styles.totLine}>
                  <Text style={[styles.totLbl, { color: COLORS.successText }]}>Discount</Text>
                  <Text style={[styles.totVal, { color: COLORS.successText }]}>-{formatMoneyINR(discountAmount, true)}</Text>
                </View>
              ) : null}
              {fittingCharge > 0 ? (
                <View style={styles.totLine}>
                  <Text style={styles.totLbl}>Fitting / Delivery</Text>
                  <Text style={styles.totVal}>+{formatMoneyINR(fittingCharge, true)}</Text>
                </View>
              ) : null}
              {settings?.showGstBreakup !== false && !isNonGst && gstTotal > 0 ? (
                <View style={styles.totLine}>
                  <Text style={styles.totLbl}>CGST + SGST</Text>
                  <Text style={styles.totVal}>{formatMoneyINR(gstTotal, true)}</Text>
                </View>
              ) : null}
              {roundOff !== 0 ? (
                <View style={styles.totLine}>
                  <Text style={styles.totLbl}>Round Off</Text>
                  <Text style={styles.totVal}>{roundOff > 0 ? '+' : ''}{roundOff.toFixed(2)}</Text>
                </View>
              ) : null}
              <View style={[styles.grandLine, { borderColor: accent }]}>
                <Text style={[styles.grandLbl, { color: accent }]}>Grand Total</Text>
                <Text style={[styles.grandVal, { color: accent }]}>{formatMoneyINR(grandTotal, true)}</Text>
              </View>
              {!isEstimation ? (
                <>
                  <View style={styles.totLine}>
                    <Text style={[styles.totLbl, { color: COLORS.successText }]}>Paid</Text>
                    <Text style={[styles.totVal, { color: COLORS.successText }]}>{formatMoneyINR(paidAmount, true)}</Text>
                  </View>
                  {balanceAmount > 0 ? (
                    <View style={styles.totLine}>
                      <Text style={[styles.totLbl, { color: COLORS.danger }]}>Balance Due (Udhaari)</Text>
                      <Text style={[styles.totVal, { color: COLORS.danger }]}>{formatMoneyINR(balanceAmount, true)}</Text>
                    </View>
                  ) : null}
                  {paymentLine ? <Text style={styles.payLine}>Paid via: {paymentLine}</Text> : null}
                </>
              ) : null}
            </View>

            {!isThermal ? (
              <View style={styles.wordsBox}>
                <Text style={styles.microLbl}>AMOUNT IN WORDS</Text>
                <Text style={styles.wordsTxt}>{amountToIndianWords(grandTotal)}</Text>
              </View>
            ) : null}

            {upiId ? <Text style={styles.sheetSub}>UPI ID: {upiId}</Text> : null}

            {settings?.showTerms !== false ? (
              <View style={styles.termsBox}>
                <Text style={styles.microLbl}>TERMS &amp; CONDITIONS</Text>
                {tpl.terms.map((line, i) => (
                  <Text key={i} style={styles.termLine}>
                    {line}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={styles.signRow}>
              {!isThermal ? <Text style={styles.signTxt}>Customer Signature</Text> : <View />}
              <Text style={styles.signTxt}>{tpl.authSignLabel}</Text>
            </View>
            <Text style={[styles.greetingTxt, { color: accent }]}>{tpl.greeting}</Text>
          </View>
        </ScrollView>

        {/* Bottom safe-area action bar */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom + 8, 12) }]}>
          <AnimatedPressable
            style={[styles.printBtn, { backgroundColor: COLORS.teal }, busy && { opacity: 0.7 }]}
            onPress={handlePrint}
            disabled={Boolean(busy)}
          >
            {busy === 'print' ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Ionicons name="print-outline" size={19} color={COLORS.white} />
                <Text style={styles.btnText}>Print Bill</Text>
              </>
            )}
          </AnimatedPressable>
          <View style={styles.secondaryRow}>
            <AnimatedPressable
              containerStyle={{ flex: 1 }}
              style={[styles.secBtn, { backgroundColor: COLORS.navy }, busy && { opacity: 0.7 }]}
              onPress={handleSharePdf}
              disabled={Boolean(busy)}
            >
              {busy === 'pdf' ? (
                <ActivityIndicator color={COLORS.white} size="small" />
              ) : (
                <>
                  <Ionicons name="document-text-outline" size={17} color={COLORS.white} />
                  <Text style={styles.secBtnText}>Share PDF</Text>
                </>
              )}
            </AnimatedPressable>
            <AnimatedPressable
              containerStyle={{ flex: 1 }}
              style={[styles.secBtn, { backgroundColor: COLORS.whatsapp }]}
              onPress={handleWhatsApp}
            >
              <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
              <Text style={styles.secBtnText}>WhatsApp</Text>
            </AnimatedPressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.navy },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.screenH,
    paddingVertical: SPACING.sm + 2,
    backgroundColor: COLORS.navy,
  },
  topTitle: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  topSub: { color: COLORS.tealLight, fontSize: 11.5, fontWeight: '600', marginTop: 1 },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  formatBar: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: SPACING.screenH,
    paddingVertical: SPACING.sm,
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  fmtChip: {
    flex: 1,
    minHeight: 34,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fmtText: { fontSize: 12, fontWeight: '800', color: COLORS.navy },
  previewBg: { flex: 1, backgroundColor: '#e2e8f0' },
  previewScroll: { padding: SPACING.md, alignItems: 'center' },
  paperSheet: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderWidth: 1.5,
    borderColor: '#334155',
    borderRadius: 4,
    padding: SPACING.md,
    gap: SPACING.sm,
  },
  sheetHeader: { borderBottomWidth: 2, paddingBottom: SPACING.sm, gap: 2 },
  titleTag: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 3, marginBottom: 3 },
  titleTagText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  shopName: { fontSize: 17, fontWeight: '900', color: COLORS.textPrimary },
  sheetSub: { fontSize: 11, color: COLORS.textSecondary },
  sheetMetaBold: { fontSize: 10.5, fontWeight: '800', color: COLORS.textPrimary, marginTop: 1 },
  draftPill: {
    alignSelf: 'flex-start',
    marginTop: 4,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
  },
  draftText: { color: COLORS.warningText, fontSize: 10, fontWeight: '800' },
  metaBox: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    padding: SPACING.sm,
    borderRadius: 3,
  },
  microLbl: { fontSize: 9.5, fontWeight: '800', color: COLORS.textSecondary, letterSpacing: 0.5 },
  custName: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  invNoText: { fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  itemsBox: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 3, padding: SPACING.sm },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1.5, paddingBottom: 4, marginBottom: 4 },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: SPACING.sm,
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  itemTitle: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary },
  itemMeta: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 1 },
  frameTxt: { fontSize: 10.5, fontWeight: '700', marginTop: 1 },
  serialTxt: { fontSize: 9.5, color: '#334155', marginTop: 1 },
  itemAmt: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totalsBox: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    padding: SPACING.sm,
    borderRadius: 3,
    gap: 3,
  },
  totLine: { flexDirection: 'row', justifyContent: 'space-between' },
  totLbl: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '600' },
  totVal: { fontSize: 11.5, color: COLORS.textPrimary, fontWeight: '700', fontVariant: ['tabular-nums'] },
  grandLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    paddingVertical: 4,
    marginVertical: 3,
  },
  grandLbl: { fontSize: 14, fontWeight: '900' },
  grandVal: { fontSize: 14, fontWeight: '900', fontVariant: ['tabular-nums'] },
  payLine: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 2, fontWeight: '600' },
  wordsBox: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', padding: SPACING.sm, borderRadius: 3 },
  wordsTxt: { fontSize: 11, fontWeight: '700', color: COLORS.textPrimary, marginTop: 1 },
  termsBox: { borderTopWidth: 1, borderTopColor: '#cbd5e1', paddingTop: 6, gap: 1 },
  termLine: { fontSize: 9.5, color: COLORS.textSecondary },
  signRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 18,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  signTxt: { fontSize: 10, fontWeight: '700', color: COLORS.textPrimary, borderTopWidth: 1, borderTopColor: '#64748b', paddingTop: 2 },
  greetingTxt: { fontSize: 10.5, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  bottomBar: {
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.sm + 2,
    gap: SPACING.sm,
  },
  printBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
  },
  btnText: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  secondaryRow: { flexDirection: 'row', gap: SPACING.sm },
  secBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
  },
  secBtnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
});
