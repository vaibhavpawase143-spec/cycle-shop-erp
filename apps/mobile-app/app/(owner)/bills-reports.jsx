import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  getCachedCounts,
  getCachedShopProfile,
  listCachedCustomers,
  listCachedExpenses,
  listCachedInvoices,
  listCachedPayments,
  listCachedSalesItems,
  listCachedVariants,
} from '../../src/db/sqlite';
import BillPreviewModal from '../../src/printing/BillPreviewModal';
import { onSyncComplete, runAutoSyncIfStale, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import PeriodSelector from '../../src/components/PeriodSelector';
import StatusBadge from '../../src/components/StatusBadge';
import { showToast } from '../../src/components/Toast';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard, TabTransition } from '../../src/components/AnimatedUI';
import { buildPaymentModeBadge, computePeriodMetrics } from '../../src/utils/ownerStats';
import {
  formatINR,
  formatPeriodLabel,
  formatShortDate,
  printReceipt,
  shareReceiptPdf,
  shareReceiptWhatsApp,
} from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SHADOW_MD, SPACING } from '../../src/theme';

function ModeBadge({ badge }) {
  const palette =
    badge.key === 'DUE'
      ? { bg: COLORS.dangerBg, fg: COLORS.dangerText, border: COLORS.dangerBorder }
      : badge.key === 'SPLIT'
      ? { bg: COLORS.purpleBg, fg: COLORS.purple, border: COLORS.purpleBorder }
      : badge.key === 'UPI'
      ? { bg: COLORS.infoBg, fg: COLORS.info, border: COLORS.infoBorder }
      : badge.key === 'BANK'
      ? { bg: COLORS.indigoBg, fg: COLORS.indigo, border: COLORS.indigoBorder }
      : { bg: COLORS.successBg, fg: COLORS.successText, border: COLORS.successBorder };
  return (
    <View style={[styles.modePill, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      <Text style={[styles.modePillText, { color: palette.fg }]} allowFontScaling={false}>
        {badge.label}
      </Text>
    </View>
  );
}

function ProgressRow({ label, amount, total, color }) {
  const pct = total > 0 ? Math.min(100, Math.round((amount / total) * 100)) : 0;
  return (
    <View style={styles.progBlock}>
      <View style={styles.progTop}>
        <Text style={styles.progLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
        <Text style={styles.progVal} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {formatINR(amount)} <Text style={styles.progPct}>({pct}%)</Text>
        </Text>
      </View>
      <View style={styles.progTrack}>
        <View style={[styles.progFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
    </View>
  );
}

export default function BillsReportsScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState('bills'); // 'bills' | 'reports'
  const [period, setPeriod] = useState('today');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [shopName, setShopName] = useState('CyclePro Shop');
  const [shopProfile, setShopProfile] = useState(null);
  const [selectedBill, setSelectedBill] = useState(null);
  const [previewBillData, setPreviewBillData] = useState(null);

  const [rawData, setRawData] = useState({
    invoices: [],
    salesItems: [],
    payments: [],
    expenses: [],
    customers: [],
    variants: [],
  });

  const loadData = useCallback(async () => {
    try {
      const [invoices, salesItems, payments, expenses, customers, variants, sess, sp] = await Promise.all([
        listCachedInvoices({ limit: 300 }),
        listCachedSalesItems(),
        listCachedPayments(500),
        listCachedExpenses(300),
        listCachedCustomers(''),
        listCachedVariants(),
        getAuthSession(),
        getCachedShopProfile(),
      ]);
      if (sp) setShopProfile(sp);
      if (sp?.name || sess?.shop?.name) setShopName(sp?.name || sess.shop.name);
      setRawData({ invoices, salesItems, payments, expenses, customers, variants });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadData();
      const unsub = onSyncComplete(() => {
        if (active) loadData();
      });
      getCachedCounts()
        .then((c) => {
          if (active && c.invoices === 0) runAutoSyncIfStale(25000).catch(() => {});
        })
        .catch(() => {});
      return () => {
        active = false;
        unsub();
      };
    }, [loadData])
  );

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      const res = await runFullSync();
      await loadData();
      showToast(res?.ok ? 'Bills & Reports synced' : res?.error || 'Offline — showing cached data', res?.ok ? 'success' : 'warning');
    } finally {
      setSyncing(false);
    }
  };

  const metrics = useMemo(() => computePeriodMetrics({ ...rawData, period }), [rawData, period]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return metrics.filteredInvoices;
    return metrics.filteredInvoices.filter((inv) => {
      const haystack = `${inv.invoice_no || ''} ${inv.customer_name || ''} ${inv.staff_name || ''} ${inv.customer_phone || ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [metrics.filteredInvoices, search]);

  const selectedItems = useMemo(() => {
    if (!selectedBill) return [];
    return metrics.itemsMap.get(selectedBill.id) || [];
  }, [selectedBill, metrics.itemsMap]);

  const selectedPayments = useMemo(() => {
    if (!selectedBill) return [];
    return metrics.paymentMap.get(selectedBill.id) || [];
  }, [selectedBill, metrics.paymentMap]);

  const selectedModeBadge = useMemo(
    () => (selectedBill ? buildPaymentModeBadge(selectedBill, selectedPayments) : null),
    [selectedBill, selectedPayments]
  );

  const buildSelectedReceiptProps = () => {
    if (!selectedBill) return null;
    const gstTotal = selectedItems.reduce((s, it) => s + Number(it.gst_amount || 0), 0);
    const itemsSub = selectedItems.reduce(
      (s, it) => s + Number(it.selling_price || 0) * Math.max(1, Number(it.qty || 1)),
      0
    );
    const itemsDisc = selectedItems.reduce((s, it) => s + Number(it.discount_amount || 0), 0);
    const subtotal = Number(selectedBill.subtotal || 0) > 0 ? Number(selectedBill.subtotal) : itemsSub;
    const discountAmount =
      Number(selectedBill.discount_amount || 0) > 0 ? Number(selectedBill.discount_amount) : itemsDisc;
    return {
      phone: selectedBill.customer_phone || '',
      invoiceNo: selectedBill.invoice_no,
      invoiceDate: selectedBill.invoice_date,
      invoiceType: selectedBill.invoice_type,
      billingMode: selectedBill.billing_mode,
      isOfflineDraft: Boolean(selectedBill.is_offline_draft),
      shopName,
      salesmanName: selectedBill.staff_name || '',
      customerName: selectedBill.customer_name || 'Walk-in',
      customerAddress: selectedBill.customer_address || '',
      customerCity: selectedBill.customer_city || '',
      customerState: selectedBill.customer_state || '',
      customerStateCode: selectedBill.customer_state_code || '',
      customerGstin: selectedBill.customer_gstin || '',
      customerCurrentBalance: Number(selectedBill.customer_current_balance || 0),
      deliveryNote: selectedBill.delivery_note || '',
      termsSnapshot: selectedBill.terms_snapshot || '',
      items: selectedItems,
      subtotal,
      discountAmount,
      additionalCharges: Number(selectedBill.additional_charges || 0),
      cgstAmount: Number(selectedBill.cgst_amount || 0),
      sgstAmount: Number(selectedBill.sgst_amount || 0),
      igstAmount: Number(selectedBill.igst_amount || 0),
      roundOff: Number(selectedBill.round_off || 0),
      grandTotal: selectedBill.grand_total,
      paidAmount: selectedBill.paid_amount,
      balanceAmount: selectedBill.balance_amount,
      paymentStatus: selectedBill.payment_status,
      gstTotal,
      payments: selectedPayments,
      paymentMode: selectedModeBadge?.label || 'CASH',
      shopProfile,
    };
  };

  const handlePrintInvoice = async () => {
    const props = buildSelectedReceiptProps();
    if (!props) return;
    try {
      await printReceipt(props);
    } catch (err) {
      Alert.alert('Print Error', err?.message || 'Could not open Print preview.');
    }
  };

  const handleShareWhatsApp = async () => {
    const props = buildSelectedReceiptProps();
    if (!props) return;
    try {
      await shareReceiptWhatsApp(props);
    } catch (err) {
      Alert.alert('WhatsApp Error', err?.message || 'Could not open WhatsApp.');
    }
  };

  const handleSharePdf = async () => {
    const props = buildSelectedReceiptProps();
    if (!props) return;
    try {
      await shareReceiptPdf(props);
    } catch (err) {
      Alert.alert('PDF Error', err?.message || 'Could not generate PDF receipt.');
    }
  };

  const periodLabel = formatPeriodLabel(period);
  const marginPct =
    metrics.totalSale > 0 && metrics.hasCostData
      ? Math.round((metrics.profitEstimate / metrics.totalSale) * 100)
      : null;

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.topControls}>
        <View style={styles.toggleRow}>
          {[
            { key: 'bills', label: 'Bills Register', icon: 'receipt-outline' },
            { key: 'reports', label: 'Reports Summary', icon: 'bar-chart-outline' },
          ].map((t) => {
            const active = tab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.toggleTab, active && styles.toggleTabActive]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setTab(t.key);
                }}
              >
                <Ionicons name={t.icon} size={16} color={active ? COLORS.white : COLORS.navyMid} />
                <Text
                  style={[styles.toggleText, active && styles.toggleTextActive]}
                  allowFontScaling={false}
                  numberOfLines={1}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <PeriodSelector value={period} onChange={setPeriod} />

        {tab === 'bills' ? (
          <View style={[styles.searchWrap, SHADOW]}>
            <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search bill no, customer, staff..."
              placeholderTextColor={COLORS.textMuted}
            />
            {search.length > 0 ? (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </View>
      ) : tab === 'bills' ? (
        <TabTransition transitionKey={`bills-${period}`} style={{ flex: 1 }}>
        <FlatList
          data={filteredBills}
          keyExtractor={(item) => item.id || item.invoice_no}
          refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
          contentContainerStyle={{
            paddingHorizontal: SPACING.screenH,
            paddingBottom: Math.max(insets.bottom + 24, 32),
          }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item, index }) => {
            const invPays = metrics.paymentMap.get(item.id) || [];
            const invItems = metrics.itemsMap.get(item.id) || [];
            const modeBadge = buildPaymentModeBadge(item, invPays);
            return (
              <FadeInView delay={Math.min(index * 20, 140)} duration={200}>
                <AnimatedPressable onPress={() => setSelectedBill(item)}>
                  <View style={[styles.billCard, SHADOW]}>
                    <View style={styles.billTop}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.billNo} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {item.invoice_no}
                        </Text>
                        <Text style={styles.billSub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {item.customer_name || 'Walk-in'} • {formatShortDate(item.invoice_date)}
                        </Text>
                      </View>
                      <Text style={styles.billAmt} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {formatINR(item.grand_total)}
                      </Text>
                    </View>

                    <View style={styles.billBottom}>
                      <View style={styles.badgeGroup}>
                        <ModeBadge badge={modeBadge} />
                        <StatusBadge status={item.is_offline_draft ? 'PENDING' : item.payment_status} />
                        {invItems.length > 0 ? (
                          <Text style={styles.itemCount} allowFontScaling={false}>
                            {invItems.length} item{invItems.length === 1 ? '' : 's'}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.staffLabel} numberOfLines={1} allowFontScaling={false}>
                        {item.staff_name || 'Owner'}
                      </Text>
                    </View>
                  </View>
                </AnimatedPressable>
              </FadeInView>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon="receipt-outline"
              title={`No bills in ${periodLabel}`}
              subtitle="Switch to Weekly / Monthly / All or pull down to sync latest bills."
            />
          }
        />
        </TabTransition>
      ) : (
        <TabTransition transitionKey={`reports-${period}`} style={{ flex: 1 }}>
        <ScrollView
          refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
          contentContainerStyle={[
            styles.reportContainer,
            { paddingBottom: Math.max(insets.bottom + 24, 32) },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <FadeInView duration={220} style={[styles.heroSummary, SHADOW_MD]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.heroLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {periodLabel} Turnover
              </Text>
              <Text
                style={styles.heroValue}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {formatINR(metrics.totalSale)}
              </Text>
              <Text style={styles.heroMeta} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {metrics.billCount} bill{metrics.billCount === 1 ? '' : 's'} • Expenses {formatINR(metrics.expenseTotal)}
              </Text>
            </View>
            <View style={styles.profitBox}>
              <Text style={styles.profitLabel} allowFontScaling={false}>
                Profit Est.
              </Text>
              <Text style={styles.profitVal} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}>
                {formatINR(metrics.profitEstimate)}
              </Text>
              {marginPct != null ? (
                <Text style={styles.profitPct} allowFontScaling={false}>
                  {marginPct}% margin
                </Text>
              ) : null}
            </View>
          </FadeInView>

          <FadeInView delay={40} style={[styles.card, SHADOW]}>
            <View style={styles.secHead}>
              <Ionicons name="wallet-outline" size={17} color={COLORS.teal} />
              <Text style={styles.secTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Payment Breakdown ({periodLabel})
              </Text>
            </View>
            <ProgressRow label="Cash" amount={metrics.cashTotal} total={metrics.collectedTotal} color={COLORS.success} />
            <ProgressRow label="UPI" amount={metrics.upiTotal} total={metrics.collectedTotal} color={COLORS.info} />
            <ProgressRow label="Bank / Card" amount={metrics.bankTotal} total={metrics.collectedTotal} color={COLORS.indigo} />
            <View style={styles.totalRow}>
              <Text style={styles.totalRowLabel}>Total Collected</Text>
              <Text style={styles.totalRowVal}>{formatINR(metrics.collectedTotal)}</Text>
            </View>
          </FadeInView>

          <FadeInView delay={80} style={[styles.card, SHADOW]}>
            <View style={styles.secHead}>
              <Ionicons name="people-outline" size={17} color={COLORS.teal} />
              <Text style={styles.secTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Staff-wise Sales Ranking
              </Text>
            </View>
            {metrics.staffRanking.length === 0 ? (
              <Text style={styles.muted}>No sales recorded for {periodLabel}.</Text>
            ) : (
              metrics.staffRanking.map((s, idx) => (
                <View key={s.name} style={[styles.rankRow, idx === metrics.staffRanking.length - 1 && { borderBottomWidth: 0 }]}>
                  <View style={styles.rankBadge}>
                    <Text style={styles.rankNum} allowFontScaling={false}>
                      {idx + 1}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rankName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {s.name}
                    </Text>
                    <Text style={styles.muted}>{s.count} bill{s.count === 1 ? '' : 's'}</Text>
                  </View>
                  <Text style={styles.rankVal}>{formatINR(s.total)}</Text>
                </View>
              ))
            )}
          </FadeInView>

          <FadeInView delay={120} style={[styles.card, SHADOW]}>
            <View style={styles.secHead}>
              <Ionicons name="bicycle-outline" size={17} color={COLORS.teal} />
              <Text style={styles.secTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Top-Selling Models
              </Text>
            </View>
            {metrics.topModels.length === 0 ? (
              <Text style={styles.muted}>No model sales synced for {periodLabel}.</Text>
            ) : (
              metrics.topModels.slice(0, 8).map((m, idx) => (
                <View key={m.name} style={[styles.rankRow, idx === Math.min(metrics.topModels.length, 8) - 1 && { borderBottomWidth: 0 }]}>
                  <View style={[styles.rankBadge, { backgroundColor: COLORS.tealSoft }]}>
                    <Text style={[styles.rankNum, { color: COLORS.tealDark }]} allowFontScaling={false}>
                      {m.qty}
                    </Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rankName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {m.name}
                    </Text>
                    <Text style={styles.muted}>{m.qty} unit{m.qty === 1 ? '' : 's'} sold</Text>
                  </View>
                  <Text style={styles.rankVal}>{formatINR(m.revenue)}</Text>
                </View>
              ))
            )}
          </FadeInView>
        </ScrollView>
        </TabTransition>
      )}

      {/* Bill Detail Modal */}
      <Modal
        visible={Boolean(selectedBill)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedBill(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 16, 20) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {selectedBill?.invoice_no}
                </Text>
                <Text style={styles.muted} numberOfLines={2}>
                  {selectedBill?.customer_name || 'Walk-in'} • {formatShortDate(selectedBill?.invoice_date)} • {selectedBill?.staff_name || 'Owner'}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedBill(null)} style={styles.closeBtn}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
              {selectedModeBadge ? (
                <View style={styles.detailMetaBox}>
                  <ModeBadge badge={selectedModeBadge} />
                  <Text style={styles.detailMetaText} numberOfLines={2}>
                    {selectedModeBadge.detail}
                  </Text>
                </View>
              ) : null}

              <Text style={styles.subHeader}>Items &amp; Frame Numbers</Text>
              {selectedItems.length === 0 ? (
                <Text style={styles.muted}>No line items cached for this bill yet. Pull down to sync.</Text>
              ) : (
                selectedItems.map((it) => {
                  const qty = Math.max(1, Number(it.qty || 1));
                  const lineRev = Number(it.line_total || Number(it.selling_price || 0) * qty);
                  const lineCost = Number(it.cost_price || 0) * qty;
                  const profit = lineCost > 0 ? lineRev - lineCost : null;
                  return (
                    <View key={it.id} style={styles.itemRow}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.itemName} numberOfLines={1}>
                          {[it.brand_name, it.model_name].filter(Boolean).join(' ') || 'Cycle Unit'} × {qty}
                        </Text>
                        <Text style={styles.frameLabel} numberOfLines={1}>
                          Frame: {it.frame_number || 'BULK'}
                        </Text>
                        {profit != null ? (
                          <Text style={[styles.profitLine, { color: profit >= 0 ? COLORS.successText : COLORS.dangerText }]}>
                            Cost {formatINR(lineCost)} • Profit {profit >= 0 ? '+' : ''}{formatINR(profit)}
                          </Text>
                        ) : null}
                      </View>
                      <Text style={styles.itemAmt}>{formatINR(lineRev)}</Text>
                    </View>
                  );
                })
              )}

              <View style={styles.totalsBox}>
                <View style={styles.totLine}>
                  <Text style={styles.muted}>Grand Total</Text>
                  <Text style={styles.totBold}>{formatINR(selectedBill?.grand_total)}</Text>
                </View>
                <View style={styles.totLine}>
                  <Text style={styles.muted}>Paid</Text>
                  <Text style={[styles.totBold, { color: COLORS.successText }]}>{formatINR(selectedBill?.paid_amount)}</Text>
                </View>
                <View style={styles.totLine}>
                  <Text style={styles.muted}>Balance Due</Text>
                  <Text style={[styles.totBold, { color: Number(selectedBill?.balance_amount || 0) > 0 ? COLORS.danger : COLORS.navy }]}>
                    {formatINR(selectedBill?.balance_amount)}
                  </Text>
                </View>
              </View>
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md }}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.shareBtn, { backgroundColor: COLORS.surfaceAlt, borderWidth: 1, borderColor: COLORS.borderStrong }]}
                onPress={() => {
                  const p = buildSelectedReceiptProps();
                  if (p) setPreviewBillData(p);
                }}
              >
                <Ionicons name="eye-outline" size={18} color={COLORS.navy} />
                <Text style={[styles.shareText, { color: COLORS.navy }]}>Preview</Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1.2 }}
                style={[styles.shareBtn, { backgroundColor: COLORS.teal }]}
                onPress={handlePrintInvoice}
              >
                <Ionicons name="print-outline" size={18} color={COLORS.white} />
                <Text style={styles.shareText}>Print Invoice</Text>
              </AnimatedPressable>
            </View>
            <View style={[styles.shareRow, { marginTop: SPACING.sm }]}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.shareBtn, { backgroundColor: COLORS.whatsapp }]}
                onPress={handleShareWhatsApp}
              >
                <Ionicons name="logo-whatsapp" size={18} color={COLORS.white} />
                <Text style={styles.shareText}>WhatsApp</Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.shareBtn, { backgroundColor: COLORS.navy }]}
                onPress={handleSharePdf}
              >
                <Ionicons name="document-text-outline" size={18} color={COLORS.white} />
                <Text style={styles.shareText}>Share PDF</Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>
      </Modal>

      <BillPreviewModal
        visible={Boolean(previewBillData)}
        onClose={() => setPreviewBillData(null)}
        billData={previewBillData}
        shopProfile={shopProfile}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  topControls: {
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  toggleTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm,
  },
  toggleTabActive: { backgroundColor: COLORS.navy },
  toggleText: { fontSize: 12.5, fontWeight: '700', color: COLORS.navyMid },
  toggleTextActive: { color: COLORS.white, fontWeight: '800' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  billCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm + 2,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: SPACING.sm,
  },
  billTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  billNo: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  billSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  billAmt: { fontSize: 16, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'], flexShrink: 0 },
  billBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingTop: SPACING.xs,
    borderTopWidth: 1,
    borderTopColor: COLORS.canvas,
  },
  badgeGroup: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1, minWidth: 0 },
  modePill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
  },
  modePillText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  itemCount: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  staffLabel: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted, maxWidth: 100 },
  reportContainer: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.xs, gap: SPACING.md },
  heroSummary: {
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
  },
  heroLabel: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  heroValue: { color: COLORS.white, fontSize: 24, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  heroMeta: { color: COLORS.tealLight, fontSize: 11.5, fontWeight: '600', marginTop: 4 },
  profitBox: {
    backgroundColor: 'rgba(13, 148, 136, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.35)',
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    minWidth: 104,
    alignItems: 'center',
  },
  profitLabel: { color: COLORS.tealLight, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  profitVal: { color: COLORS.white, fontSize: 17, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  profitPct: { color: COLORS.tealLight, fontSize: 10, fontWeight: '700', marginTop: 2 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  secTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  progBlock: { marginBottom: SPACING.md },
  progTop: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  progLabel: { fontSize: 12.5, fontWeight: '700', color: COLORS.navy },
  progVal: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  progPct: { color: COLORS.textSecondary, fontWeight: '600' },
  progTrack: { height: 8, backgroundColor: COLORS.canvas, borderRadius: 4, overflow: 'hidden' },
  progFill: { height: '100%', borderRadius: 4 },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: SPACING.sm,
  },
  totalRowLabel: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
  totalRowVal: { fontSize: 15, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  rankBadge: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rankNum: { color: COLORS.white, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rankName: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  rankVal: { fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 12, color: COLORS.textSecondary },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(9, 28, 47, 0.58)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADIUS.xxl,
    borderTopRightRadius: RADIUS.xxl,
    paddingHorizontal: SPACING.xl,
    paddingTop: SPACING.md,
  },
  sheetHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
    alignSelf: 'center',
    marginBottom: SPACING.md,
  },
  modalHead: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm, marginBottom: SPACING.md },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailMetaBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.canvas,
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    marginBottom: SPACING.md,
  },
  detailMetaText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.navyMid },
  subHeader: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy, marginBottom: SPACING.xs, textTransform: 'uppercase' },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  itemName: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  frameLabel: { fontSize: 11.5, fontWeight: '600', color: COLORS.teal, marginTop: 1 },
  profitLine: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  itemAmt: { fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  totalsBox: {
    marginTop: SPACING.md,
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    gap: 4,
  },
  totLine: { flexDirection: 'row', justifyContent: 'space-between' },
  totBold: { fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  shareRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
  },
  shareText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
});
