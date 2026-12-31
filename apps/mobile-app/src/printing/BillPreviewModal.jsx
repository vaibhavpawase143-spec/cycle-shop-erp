import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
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
  PRINT_LANGUAGES,
  buildTemplateChoices,
  getPrintSettings,
  resolveActiveTemplate,
  savePrintSettings,
} from './printSettings';
import {
  EN_INVOICE,
  MR_INVOICE,
  amountToIndianWords,
  buildBillHtml,
  formatBillDateTime,
  formatMoneyINR,
  localizeTemplateText,
  normalizeBillInput,
  normalizeTemplateState,
} from './billTemplate';
import { printBill, shareBillPdf } from './printService';
import { getCachedInvoiceTemplates } from '../db/sqlite';
import { shareReceiptWhatsApp } from '../utils/format';
import { AnimatedPressable } from '../components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';

function buildHsnGroups(inv) {
  const map = new Map();
  const isIgst = inv.igstAmount > 0;
  inv.items.forEach((it) => {
    const hsn = it.hsn_code || '87120010';
    const rate = Number(it.gst_rate || 0);
    const key = `${hsn}-${rate}`;
    const taxable = Math.max(0, it.line_total - it.gst_amount);
    if (!map.has(key)) {
      map.set(key, { hsn, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0 });
    }
    const g = map.get(key);
    g.taxable += taxable;
    if (isIgst) g.igst += it.gst_amount;
    else {
      g.cgst += it.gst_amount / 2;
      g.sgst += it.gst_amount / 2;
    }
  });
  return Array.from(map.values());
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
  const [syncedTemplates, setSyncedTemplates] = useState([]);
  const [busy, setBusy] = useState(''); // '' | 'print' | 'pdf'

  useEffect(() => {
    if (!visible) return;
    let active = true;
    Promise.all([
      getPrintSettings(),
      getCachedInvoiceTemplates().catch(() => []),
    ]).then(([saved, tpls]) => {
      if (!active) return;
      setSyncedTemplates(Array.isArray(tpls) ? tpls : []);
      setSettings(initialSettings ? { ...saved, ...initialSettings } : saved);
    });
    return () => {
      active = false;
    };
  }, [visible, initialSettings]);

  const templateChoices = useMemo(
    () => buildTemplateChoices(syncedTemplates),
    [syncedTemplates]
  );

  const activeTemplateRaw = useMemo(
    () => resolveActiveTemplate(settings || {}, syncedTemplates),
    [settings, syncedTemplates]
  );

  const normalizedTpl = useMemo(
    () => normalizeTemplateState(activeTemplateRaw),
    [activeTemplateRaw]
  );

  const effectiveSettings = useMemo(
    () => ({
      ...(settings || {}),
      paperFormat: settings?.paperFormat || 'A4',
      printLanguage: settings?.printLanguage === 'mr' ? 'mr' : 'en',
      templateConfig: activeTemplateRaw,
    }),
    [settings, activeTemplateRaw]
  );

  const billHtml = useMemo(() => {
    if (!visible || !billData || Platform.OS !== 'web') return '';
    return buildBillHtml(billData, shopProfile, effectiveSettings);
  }, [visible, billData, shopProfile, effectiveSettings]);

  const inv = useMemo(
    () => (billData ? normalizeBillInput(billData, shopProfile, effectiveSettings) : null),
    [billData, shopProfile, effectiveSettings]
  );

  if (!visible || !billData || !inv) return null;

  const lang = effectiveSettings.printLanguage;
  const isMarathi = lang === 'mr';
  const labels = isMarathi ? MR_INVOICE : EN_INVOICE;
  const activeFormat = effectiveSettings.paperFormat;
  const isThermal = activeFormat === 'THERMAL_80' || activeFormat === 'THERMAL_58';
  const is58 = activeFormat === 'THERMAL_58';
  const { branding, header_fields, customer_fields, columns, footer } = normalizedTpl.config_json;
  const isVyapari = normalizedTpl.layout_style === 'TRADITIONAL_VYAPARI';
  const accent = branding.accent_color || '#0F3D91';

  const defaultTitles = {
    'TAX INVOICE': labels.taxInvoice,
    'RETAIL INVOICE': isMarathi ? 'किरकोळ बिल' : 'RETAIL INVOICE',
    'CASH / CREDIT MEMO': labels.cashCreditMemo,
    'RETAIL CASH RECEIPT': labels.retailCashReceipt,
  };
  let rawTitle = header_fields.invoice_title || '';
  if (inv.isReturn) rawTitle = isMarathi ? 'परतावा / जमा पावती' : 'RETURN / CREDIT NOTE';
  else if (inv.isEstimation) rawTitle = isMarathi ? 'अंदाजपत्रक / कोटेशन' : 'ESTIMATION / QUOTATION';
  else if (inv.isNonGstBill && (!rawTitle || String(rawTitle).trim().toUpperCase() === 'TAX INVOICE')) {
    rawTitle = 'RETAIL INVOICE';
  }
  const invoiceTitle = isMarathi
    ? defaultTitles[String(rawTitle).trim().toUpperCase()] || rawTitle
    : rawTitle || labels.taxInvoice;

  const payModeMap = {
    CASH: labels.cashPayment,
    UPI: labels.upiPayment,
    BANK: labels.bankPayment,
    BANK_TRANSFER: labels.bankPayment,
    CARD: labels.cardPayment,
  };
  const paymentLine = inv.payments
    .map((p) => `${isMarathi ? payModeMap[p.payment_mode] || p.payment_mode : p.payment_mode}: ${formatMoneyINR(p.amount)}`)
    .join(', ');

  const hsnGroups = buildHsnGroups(inv);
  const termsList =
    settings?.showTerms === false
      ? []
      : Array.isArray(footer.terms_lines) && footer.terms_lines.length > 0
      ? footer.terms_lines.filter((ln) => String(ln || '').trim())
      : String(inv.termsSnapshot || '').split(/\r?\n/).filter(Boolean);

  const effectiveUpiId = String(footer.upi_id || inv.firmUpiId || '').trim();
  const totalGst = inv.cgstAmount + inv.sgstAmount + inv.igstAmount;
  const activeChoiceId = activeTemplateRaw?.id ? String(activeTemplateRaw.id) : String(settings?.templateId || '');

  const updateSettings = async (patch) => {
    Haptics.selectionAsync().catch(() => {});
    const next = await savePrintSettings(patch);
    setSettings(next);
    if (onSettingsChanged) onSettingsChanged(next);
  };

  const handlePrint = async () => {
    if (!billData || busy) return;
    setBusy('print');
    try {
      const res = await printBill(billData, shopProfile, effectiveSettings);
      if (res?.skipped) Alert.alert('Please Wait', res.reason);
    } catch (err) {
      Alert.alert('Print Error', err?.message || 'Could not open Print preview.');
    } finally {
      setBusy('');
    }
  };

  const handleSharePdf = async () => {
    if (!billData || busy) return;
    setBusy('pdf');
    try {
      await shareBillPdf(billData, shopProfile, effectiveSettings);
    } catch (err) {
      Alert.alert('PDF Error', err?.message || 'Could not export PDF bill.');
    } finally {
      setBusy('');
    }
  };

  const handleWhatsApp = async () => {
    setBusy('whatsapp');
    try {
      // 1. Share the actual Bill PDF via native Share Sheet (WhatsApp)
      await shareBillPdf(
        {
          ...inv,
          invoice_no: inv.invoiceNo,
          customer_name: inv.customerName,
          customer_mobile: inv.customerMobile,
          grand_total: inv.grandTotal,
          paid_amount: inv.paidAmount,
          balance_amount: inv.balanceAmount,
        },
        shopProfile,
        effectiveSettings
      );
      // 2. Also offer sending the pre-filled WhatsApp text summary to customer's number
      Alert.alert(
        'PDF Ready for WhatsApp',
        'Send the formatted text bill message to the customer on WhatsApp as well?',
        [
          { text: 'Done', style: 'cancel' },
          {
            text: 'Send Text Msg',
            onPress: () => {
              shareReceiptWhatsApp({
                phone: inv.customerMobile,
                invoiceNo: inv.invoiceNo,
                shopName: inv.firmName,
                customerName: inv.customerName,
                items: inv.items,
                grandTotal: inv.grandTotal,
                paidAmount: inv.paidAmount,
                balanceAmount: inv.balanceAmount,
                paymentMode: paymentLine || 'CASH',
              }).catch(() => {});
            },
          },
        ]
      );
    } catch (err) {
      Alert.alert('WhatsApp Error', err?.message || 'Could not share PDF to WhatsApp.');
    } finally {
      setBusy('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        {/* Top bar with EN / मराठी toggle */}
        <View style={styles.topBar}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.topTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {inv.invoiceNo}
            </Text>
            <Text style={styles.topSub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {normalizedTpl.template_name} • {settings?.copies === 2 ? '2 Copies' : '1 Copy'}
            </Text>
          </View>
          <View style={styles.langPill}>
            {PRINT_LANGUAGES.map((l) => {
              const active = lang === l.key;
              return (
                <TouchableOpacity
                  key={l.key}
                  style={[styles.langBtn, active && { backgroundColor: COLORS.teal }]}
                  onPress={() => updateSettings({ printLanguage: l.key })}
                >
                  <Text
                    style={[styles.langBtnTxt, active && { color: COLORS.white }]}
                    allowFontScaling={false}
                  >
                    {l.key === 'en' ? 'EN' : 'मराठी'}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close-outline" size={24} color={COLORS.white} />
          </TouchableOpacity>
        </View>

        {/* Format & Template switcher */}
        <View style={styles.controlsBar}>
          <View style={styles.formatBar}>
            {PAPER_FORMATS.map((fmt) => {
              const active = activeFormat === fmt.key;
              return (
                <TouchableOpacity
                  key={fmt.key}
                  style={[styles.fmtChip, active && { backgroundColor: accent, borderColor: accent }]}
                  onPress={() => updateSettings({ paperFormat: fmt.key })}
                >
                  <Text style={[styles.fmtText, active && { color: COLORS.white }]} allowFontScaling={false}>
                    {fmt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {templateChoices.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.tplStrip}
            >
              {templateChoices.map((tc) => {
                const active = activeChoiceId === tc.id || normalizedTpl.template_name === tc.name;
                return (
                  <TouchableOpacity
                    key={tc.id}
                    style={[
                      styles.tplChip,
                      active && { backgroundColor: `${tc.accentColor}15`, borderColor: tc.accentColor },
                    ]}
                    onPress={() =>
                      updateSettings({
                        templateId: tc.id,
                        paperFormat: tc.defaultPaperFormat,
                      })
                    }
                  >
                    <View style={[styles.tplDot, { backgroundColor: tc.accentColor }]} />
                    {tc.isDefault ? <Ionicons name="star" size={10} color={tc.accentColor} /> : null}
                    <Text
                      style={[styles.tplChipTxt, active && { color: tc.accentColor, fontWeight: '800' }]}
                      numberOfLines={1}
                      allowFontScaling={false}
                    >
                      {tc.shortName}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}
        </View>

        {/* Web renders exact EXE HTML inside iframe; Native renders matching EXE sheet */}
        {Platform.OS === 'web' ? (
          <View style={styles.webFrameWrap}>
            {React.createElement('iframe', {
              srcDoc: billHtml,
              title: `Invoice ${inv.invoiceNo}`,
              style: { width: '100%', height: '100%', border: 'none', backgroundColor: '#e2e8f0' },
            })}
          </View>
        ) : (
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
                  maxWidth: is58 ? 256 : 330,
                  borderStyle: 'dashed',
                  borderColor: '#64748b',
                },
                branding.border_style === 'DOUBLE' && !isThermal && {
                  borderWidth: 3,
                  borderColor: accent,
                },
              ]}
            >
              {isVyapari && !isThermal ? (
                <View style={styles.vyapariTop}>
                  <Text style={[styles.vyapariTxt, { color: accent }]} numberOfLines={1}>
                    {inv.firmJurisdictionCity ? `${labels.subjectTo} ${inv.firmJurisdictionCity}` : ''}
                  </Text>
                  <Text style={[styles.vyapariTxt, { color: accent, fontWeight: '800' }]}>{labels.shree}</Text>
                  <Text style={[styles.vyapariTxt, { color: accent }]} numberOfLines={1}>
                    {labels.originalForRecipient}
                  </Text>
                </View>
              ) : null}

              {/* Header */}
              <View style={[styles.sheetHeader, { borderBottomColor: accent }, (isThermal || branding.logo_position === 'CENTER') && { alignItems: 'center' }]}>
                <View style={[styles.titleTag, { backgroundColor: accent }]}>
                  <Text style={styles.titleTagText} allowFontScaling={false}>
                    {invoiceTitle}
                  </Text>
                </View>
                <Text style={[styles.shopName, (isThermal || branding.logo_position === 'CENTER') && { textAlign: 'center' }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {inv.firmName}
                </Text>
                {branding.dealer_subtitle ? (
                  <Text style={[styles.sheetSub, (isThermal || branding.logo_position === 'CENTER') && { textAlign: 'center' }]}>
                    {localizeTemplateText(branding.dealer_subtitle, lang)}
                  </Text>
                ) : null}
                {(inv.shopAddress || inv.shopCity) ? (
                  <Text style={[styles.sheetSub, (isThermal || branding.logo_position === 'CENTER') && { textAlign: 'center' }]} numberOfLines={2}>
                    {[inv.shopAddress, inv.shopCity, inv.shopPincode].filter(Boolean).join(', ')}
                  </Text>
                ) : null}
                {inv.shopPhone ? (
                  <Text style={[styles.sheetSub, (isThermal || branding.logo_position === 'CENTER') && { textAlign: 'center' }]}>
                    {labels.phone}: {inv.shopPhone}
                    {header_fields.show_second_phone && inv.shopWhatsapp ? ` • ${inv.shopWhatsapp}` : ''}
                  </Text>
                ) : null}
                {(header_fields.show_gstin && inv.firmGstin) || (header_fields.show_pan && inv.firmPan) ? (
                  <Text style={[styles.sheetMetaBold, (isThermal || branding.logo_position === 'CENTER') && { textAlign: 'center' }]}>
                    {[
                      header_fields.show_gstin && inv.firmGstin ? `GSTIN: ${inv.firmGstin}` : '',
                      header_fields.show_pan && inv.firmPan ? `PAN: ${inv.firmPan}` : '',
                    ].filter(Boolean).join(' | ')}
                  </Text>
                ) : null}
                {inv.isOfflineDraft ? (
                  <View style={styles.draftPill}>
                    <Text style={styles.draftText} allowFontScaling={false}>
                      DRAFT - Pending Sync
                    </Text>
                  </View>
                ) : null}
              </View>

              {/* Customer + Invoice Meta */}
              <View style={[styles.metaBox, isThermal && { flexDirection: 'column', gap: 6 }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[styles.microLbl, { color: accent }]}>{labels.billTo}</Text>
                  <Text style={styles.custName} numberOfLines={1}>
                    {inv.customerName}
                  </Text>
                  <Text style={styles.sheetSub}>
                    {labels.mobile}: {inv.customerMobile || labels.notAvailable}
                  </Text>
                  {customer_fields.show_customer_address && (inv.customerAddress || inv.customerCity) ? (
                    <Text style={styles.sheetSub} numberOfLines={2}>
                      {[inv.customerAddress, inv.customerCity, inv.customerState].filter(Boolean).join(', ')}
                    </Text>
                  ) : null}
                  {customer_fields.show_customer_gstin && inv.customerGstin ? (
                    <Text style={styles.sheetSub}>{labels.customerGstin}: {inv.customerGstin}</Text>
                  ) : null}
                </View>
                <View style={{ alignItems: isThermal ? 'flex-start' : 'flex-end' }}>
                  <Text style={[styles.invNoText, { color: accent }]}>{inv.invoiceNo}</Text>
                  <Text style={styles.sheetSub}>{formatBillDateTime(inv.invoiceDate, lang)}</Text>
                  <Text style={styles.sheetSub}>
                    {inv.invoiceType} ({inv.isNonGstBill ? 'NON_GST' : 'GST'})
                  </Text>
                  {customer_fields.show_salesman && inv.salesmanName ? (
                    <Text style={styles.sheetSub}>{labels.salesman}: {inv.salesmanName}</Text>
                  ) : null}
                </View>
              </View>

              {/* Items Table */}
              <View style={styles.itemsBox}>
                <View style={[styles.itemHead, { borderBottomColor: accent }]}>
                  <Text style={styles.microLbl}>
                    {isMarathi ? labels.item : 'BICYCLE / E-CYCLE DESCRIPTION'} ({inv.items.length})
                  </Text>
                  <Text style={styles.microLbl}>{labels.amount}</Text>
                </View>
                {inv.items.length === 0 ? (
                  <Text style={[styles.sheetSub, { paddingVertical: 8, textAlign: 'center' }]}>—</Text>
                ) : (
                  inv.items.map((it, idx) => (
                    <View key={`${it.frame_number || idx}-${idx}`} style={styles.itemRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.itemTitle} numberOfLines={2}>
                          {columns.sr_no?.visible !== false ? `${idx + 1}. ` : ''}
                          {[it.brand_name, it.model_name].filter(Boolean).join(' ')}
                          {it.size ? ` (${it.size})` : ''}
                        </Text>
                        <Text style={styles.itemMeta}>
                          {it.qty} {labels.pieces} × {formatMoneyINR(it.selling_price)}
                          {columns.mrp?.visible && it.mrp > 0 ? ` • ${labels.mrp} ${formatMoneyINR(it.mrp)}` : ''}
                          {columns.discount?.visible && it.item_discount > 0 ? ` • ${labels.discountShort} ${formatMoneyINR(it.item_discount)}` : ''}
                          {columns.hsn_code?.visible && it.hsn_code ? ` • ${labels.hsn} ${it.hsn_code}` : ''}
                        </Text>
                        {!inv.isNonGstBill && settings?.showGstBreakup !== false && it.gst_rate > 0 ? (
                          <Text style={styles.taxMeta}>
                            {labels.taxable}: {formatMoneyINR(Math.max(0, it.line_total - it.gst_amount), true)} • {labels.gst} {it.gst_rate}% ({(it.gst_rate / 2).toFixed(1)}%+{(it.gst_rate / 2).toFixed(1)}%)
                          </Text>
                        ) : null}
                        {columns.frame_number?.visible !== false && it.frame_number ? (
                          <Text style={[styles.frameTxt, { color: accent }]}>
                            {labels.frame}: {it.frame_number}
                          </Text>
                        ) : null}
                        {settings?.showEcycleSerials !== false && columns.ecycle_serials?.visible !== false && (it.battery_no || it.motor_no || it.charger_no) ? (
                          <Text style={styles.serialTxt}>
                            {[
                              it.battery_no ? `${labels.battery}: ${it.battery_no}` : '',
                              it.motor_no ? `${labels.motor}: ${it.motor_no}` : '',
                              it.charger_no ? `${labels.charger}: ${it.charger_no}` : '',
                            ].filter(Boolean).join(' | ')}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.itemAmt}>{formatMoneyINR(it.line_total, true)}</Text>
                    </View>
                  ))
                )}
                <View style={styles.itemsFooterRow}>
                  <Text style={styles.itemsFooterTxt}>
                    {labels.itemsTotal} ({inv.items.length} {inv.items.length === 1 ? labels.cycle : labels.cycles} • {labels.pieces})
                  </Text>
                  <Text style={styles.itemsFooterTxt}>{formatMoneyINR(inv.subtotal, true)}</Text>
                </View>
              </View>

              {/* Totals */}
              <View style={styles.totalsBox}>
                <View style={styles.totLine}>
                  <Text style={styles.totLbl}>{labels.subtotal}</Text>
                  <Text style={styles.totVal}>{formatMoneyINR(inv.subtotal, true)}</Text>
                </View>
                {inv.discountAmount > 0 ? (
                  <View style={styles.totLine}>
                    <Text style={[styles.totLbl, { color: COLORS.successText }]}>{labels.billItemDiscount}</Text>
                    <Text style={[styles.totVal, { color: COLORS.successText }]}>{formatMoneyINR(inv.discountAmount, true)}</Text>
                  </View>
                ) : null}
                {inv.additionalCharges > 0 ? (
                  <View style={styles.totLine}>
                    <Text style={styles.totLbl}>{labels.fittingDelivery}</Text>
                    <Text style={styles.totVal}>{formatMoneyINR(inv.additionalCharges, true)}</Text>
                  </View>
                ) : null}
                {settings?.showGstBreakup !== false && !inv.isNonGstBill && totalGst > 0 ? (
                  <View style={styles.totLine}>
                    <Text style={styles.totLbl}>{inv.igstAmount > 0 ? 'IGST' : 'CGST + SGST'}</Text>
                    <Text style={styles.totVal}>{formatMoneyINR(totalGst, true)}</Text>
                  </View>
                ) : null}
                {inv.roundOff !== 0 ? (
                  <View style={styles.totLine}>
                    <Text style={styles.totLbl}>{labels.roundOff}</Text>
                    <Text style={styles.totVal}>{inv.roundOff.toFixed(2)}</Text>
                  </View>
                ) : null}
                <View style={[styles.grandLine, { borderColor: accent }]}>
                  <Text style={[styles.grandLbl, { color: accent }]}>{labels.grandTotal}</Text>
                  <Text style={[styles.grandVal, { color: accent }]}>{formatMoneyINR(inv.grandTotal, true)}</Text>
                </View>
                {!inv.isEstimation ? (
                  <>
                    <View style={styles.totLine}>
                      <Text style={[styles.totLbl, { color: COLORS.successText }]}>{labels.paidReceived}</Text>
                      <Text style={[styles.totVal, { color: COLORS.successText }]}>{formatMoneyINR(inv.paidAmount, true)}</Text>
                    </View>
                    {inv.balanceAmount > 0 ? (
                      <View style={styles.totLine}>
                        <Text style={[styles.totLbl, { color: COLORS.danger }]}>{labels.billBalance}</Text>
                        <Text style={[styles.totVal, { color: COLORS.danger }]}>{formatMoneyINR(inv.balanceAmount, true)}</Text>
                      </View>
                    ) : null}
                    {footer.show_previous_udhar && inv.customerCurrentBalance > 0 ? (
                      <View style={[styles.totLine, styles.udharTotal]}>
                        <Text style={[styles.totLbl, { color: '#991b1b', fontWeight: '700' }]}>{labels.totalCustomerCredit}</Text>
                        <Text style={[styles.totVal, { color: '#991b1b', fontWeight: '800' }]}>{formatMoneyINR(inv.customerCurrentBalance, true)}</Text>
                      </View>
                    ) : null}
                    {paymentLine ? <Text style={styles.payLine}>{labels.paymentMode}: {paymentLine}</Text> : null}
                  </>
                ) : null}
              </View>

              {/* Words + HSN Table */}
              {!isThermal && footer.show_amount_in_words ? (
                <View style={styles.wordsBox}>
                  <Text style={styles.microLbl}>{labels.amountInWords}</Text>
                  <Text style={styles.wordsTxt}>{amountToIndianWords(inv.grandTotal, lang)}</Text>
                </View>
              ) : null}

              {!isThermal && footer.show_hsn_summary && settings?.showGstBreakup !== false && !inv.isNonGstBill && hsnGroups.length > 0 ? (
                <View style={styles.hsnBox}>
                  <View style={styles.hsnHead}>
                    <Text style={[styles.hsnCell, { flex: 1.2, textAlign: 'left', fontWeight: '800' }]}>HSN</Text>
                    <Text style={[styles.hsnCell, { fontWeight: '800' }]}>{labels.taxable}</Text>
                    <Text style={[styles.hsnCell, { fontWeight: '800' }]}>CGST</Text>
                    <Text style={[styles.hsnCell, { fontWeight: '800' }]}>SGST</Text>
                  </View>
                  {hsnGroups.map((g, gi) => (
                    <View key={gi} style={styles.hsnRow}>
                      <Text style={[styles.hsnCell, { flex: 1.2, textAlign: 'left' }]}>{g.hsn}</Text>
                      <Text style={styles.hsnCell}>{formatMoneyINR(g.taxable, true)}</Text>
                      <Text style={styles.hsnCell}>{formatMoneyINR(g.cgst, true)}</Text>
                      <Text style={styles.hsnCell}>{formatMoneyINR(g.sgst, true)}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {footer.show_bank_details && (inv.firmBankName || inv.firmAccountNo) ? (
                <Text style={styles.sheetSub}>
                  {labels.bankDetails}: {inv.firmBankName} • {labels.account}: {inv.firmAccountNo} • IFSC: {inv.firmIfscCode}
                </Text>
              ) : null}

              {effectiveUpiId ? (
                <View style={styles.qrNote}>
                  <Ionicons name="qr-code-outline" size={16} color={accent} />
                  <Text style={[styles.sheetSub, { flex: 1, fontWeight: '700', color: accent }]}>
                    {labels.scanPay}: {effectiveUpiId} (QR included in Print / PDF)
                  </Text>
                </View>
              ) : null}

              {termsList.length > 0 ? (
                <View style={styles.termsBox}>
                  <Text style={styles.microLbl}>{labels.terms}</Text>
                  {termsList.map((line, i) => (
                    <Text key={i} style={styles.termLine}>
                      {localizeTemplateText(line, lang)}
                    </Text>
                  ))}
                </View>
              ) : null}

              <View style={styles.signRow}>
                {!isThermal && footer.show_customer_sign ? (
                  <Text style={styles.signTxt}>{labels.customerSignature}</Text>
                ) : (
                  <View />
                )}
                {footer.show_auth_sign ? (
                  <Text style={styles.signTxt}>
                    {localizeTemplateText(footer.auth_sign_label || labels.authorizedSignatory, lang)}
                  </Text>
                ) : null}
              </View>
              {footer.footer_greeting ? (
                <Text style={[styles.greetingTxt, { color: accent }]}>
                  {localizeTemplateText(footer.footer_greeting, lang)}
                </Text>
              ) : null}
            </View>
          </ScrollView>
        )}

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
  topTitle: { color: COLORS.white, fontSize: 15, fontWeight: '800' },
  topSub: { color: COLORS.tealLight, fontSize: 11, fontWeight: '600', marginTop: 1 },
  langPill: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: RADIUS.sm,
    padding: 2,
  },
  langBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: RADIUS.xs || 5,
  },
  langBtnTxt: { color: COLORS.white, fontSize: 11, fontWeight: '800' },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsBar: {
    backgroundColor: COLORS.card,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingBottom: SPACING.sm,
  },
  formatBar: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.sm,
    paddingBottom: 6,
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
  tplStrip: {
    paddingHorizontal: SPACING.screenH,
    gap: 6,
  },
  tplChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 30,
    borderRadius: RADIUS.full,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
  },
  tplDot: { width: 8, height: 8, borderRadius: 4 },
  tplChipTxt: { fontSize: 11.5, fontWeight: '600', color: COLORS.navyMid },
  webFrameWrap: { flex: 1, backgroundColor: '#e2e8f0' },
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
  vyapariTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  vyapariTxt: { fontSize: 9.5, fontWeight: '600' },
  sheetHeader: { borderBottomWidth: 2, paddingBottom: SPACING.sm, gap: 2 },
  titleTag: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 3, marginBottom: 3 },
  titleTagText: { color: '#fff', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  shopName: { fontSize: 16.5, fontWeight: '900', color: COLORS.textPrimary },
  sheetSub: { fontSize: 10.5, color: COLORS.textSecondary },
  sheetMetaBold: { fontSize: 10, fontWeight: '800', color: COLORS.textPrimary, marginTop: 1 },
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
  microLbl: { fontSize: 9, fontWeight: '800', color: COLORS.textSecondary, letterSpacing: 0.4 },
  custName: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  invNoText: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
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
  itemTitle: { fontSize: 11.5, fontWeight: '800', color: COLORS.textPrimary },
  itemMeta: { fontSize: 10, color: COLORS.textSecondary, marginTop: 1 },
  taxMeta: { fontSize: 9.5, color: '#334155', marginTop: 1 },
  frameTxt: { fontSize: 10, fontWeight: '700', marginTop: 1 },
  serialTxt: { fontSize: 9.5, color: '#334155', marginTop: 1 },
  itemAmt: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  itemsFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 5,
    marginTop: 2,
    borderTopWidth: 1,
    borderTopColor: '#94a3b8',
    backgroundColor: '#f8fafc',
    paddingHorizontal: 4,
    paddingBottom: 3,
  },
  itemsFooterTxt: { fontSize: 10.5, fontWeight: '800', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  totalsBox: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    padding: SPACING.sm,
    borderRadius: 3,
    gap: 3,
  },
  totLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  totLbl: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600', flex: 1 },
  totVal: { fontSize: 11, color: COLORS.textPrimary, fontWeight: '700', fontVariant: ['tabular-nums'] },
  udharTotal: { borderTopWidth: 1, borderTopColor: '#cbd5e1', borderStyle: 'dashed', paddingTop: 3, marginTop: 2 },
  grandLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    paddingVertical: 4,
    marginVertical: 3,
  },
  grandLbl: { fontSize: 13.5, fontWeight: '900' },
  grandVal: { fontSize: 13.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
  payLine: { fontSize: 10, color: COLORS.textSecondary, marginTop: 2, fontWeight: '600' },
  wordsBox: { backgroundColor: '#f8fafc', borderWidth: 1, borderColor: '#cbd5e1', padding: SPACING.sm, borderRadius: 3 },
  wordsTxt: { fontSize: 10.5, fontWeight: '700', color: COLORS.textPrimary, marginTop: 1 },
  hsnBox: { borderWidth: 1, borderColor: '#94a3b8', borderRadius: 2, overflow: 'hidden' },
  hsnHead: { flexDirection: 'row', backgroundColor: '#f1f5f9', paddingVertical: 3, paddingHorizontal: 5, borderBottomWidth: 1, borderBottomColor: '#94a3b8' },
  hsnRow: { flexDirection: 'row', paddingVertical: 3, paddingHorizontal: 5 },
  hsnCell: { flex: 1, fontSize: 9.5, textAlign: 'right', color: COLORS.textPrimary, fontVariant: ['tabular-nums'] },
  qrNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderStyle: 'dashed',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 4,
  },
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
  greetingTxt: { fontSize: 10, fontWeight: '700', textAlign: 'center', marginTop: 4 },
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
