import React, { useCallback, useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  getCachedCounts,
  listCachedCustomers,
  listCachedExpenses,
  listCachedInvoices,
  listCachedPayments,
  listCachedSalesItems,
  listCachedVariants,
} from '../../src/db/sqlite';
import { getPendingSyncCount } from '../../src/db/syncQueue';
import { getConnectionStatus, onSyncComplete, runAutoSyncIfStale, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import SyncBanner from '../../src/components/SyncBanner';
import StatusBadge from '../../src/components/StatusBadge';
import PeriodSelector from '../../src/components/PeriodSelector';
import { showToast } from '../../src/components/Toast';
import { useI18n } from '../../src/i18n/labels';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard, TabTransition } from '../../src/components/AnimatedUI';
import { buildPaymentModeBadge, computePeriodMetrics } from '../../src/utils/ownerStats';
import { formatINR, formatPeriodLabel, formatShortDate } from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_MD, SPACING } from '../../src/theme';

function KpiTile({ icon, iconBg, iconColor, label, value, valueColor, delay, sub }) {
  return (
    <FadeInView delay={delay} duration={220} style={[styles.kpiCard, SHADOW]}>
      <View style={[styles.kpiIconBox, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={18} color={iconColor} />
      </View>
      <Text style={styles.kpiLabel} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
      <Text
        style={[styles.kpiValue, valueColor ? { color: valueColor } : null]}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {value}
      </Text>
      {sub ? (
        <Text style={styles.kpiSub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {sub}
        </Text>
      ) : null}
    </FadeInView>
  );
}

function ActionTile({ icon, label, sub, bg, onPress, delay }) {
  return (
    <FadeInView delay={delay} duration={220} style={{ flex: 1, minWidth: 0 }}>
      <AnimatedPressable onPress={onPress} style={[styles.actionTile, { backgroundColor: bg }, SHADOW_MD]}>
        <View style={styles.actionIconCircle}>
          <Ionicons name={icon} size={19} color={COLORS.white} />
        </View>
        <Text style={styles.actionText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
        <Text style={styles.actionSub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {sub}
        </Text>
      </AnimatedPressable>
    </FadeInView>
  );
}

export default function OwnerHomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lang, toggleLang, t } = useI18n();
  const [period, setPeriod] = useState('today');
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null, lastError: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [shopTitle, setShopTitle] = useState('CyclePro ERP');
  const [ownerName, setOwnerName] = useState('Owner');
  const [isDemo, setIsDemo] = useState(false);

  const [rawData, setRawData] = useState({
    invoices: [],
    salesItems: [],
    payments: [],
    expenses: [],
    customers: [],
    variants: [],
  });

  const loadLocal = useCallback(async () => {
    try {
      const [status, pending, invoices, salesItems, payments, expenses, customers, variants, sess] =
        await Promise.all([
          getConnectionStatus(),
          getPendingSyncCount(),
          listCachedInvoices({ limit: 300 }),
          listCachedSalesItems(),
          listCachedPayments(500),
          listCachedExpenses(300),
          listCachedCustomers(''),
          listCachedVariants(),
          getAuthSession(),
        ]);
      setConn(status);
      setPendingCount(pending);
      setIsDemo(Boolean(sess?.isDemo));
      if (sess?.shop?.name) setShopTitle(sess.shop.name);
      if (sess?.user?.full_name) setOwnerName(sess.user.full_name);
      setRawData({ invoices, salesItems, payments, expenses, customers, variants });
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadLocal();
      const unsub = onSyncComplete(() => {
        if (active) loadLocal();
      });
      getCachedCounts()
        .then((c) => {
          if (active && (c.units === 0 || (c.accounts === 0 && c.ledgerEntries === 0 && c.payments === 0))) {
            runAutoSyncIfStale(25000).catch(() => {});
          }
        })
        .catch(() => {});
      return () => {
        active = false;
        unsub();
      };
    }, [loadLocal])
  );

  const metrics = useMemo(
    () =>
      computePeriodMetrics({
        ...rawData,
        period,
      }),
    [rawData, period]
  );

  const handleSync = async () => {
    setSyncing(true);
    try {
      const res = await runFullSync();
      await loadLocal();
      if (res?.ok) {
        showToast(`${t('sync_done', 'Synced')} (${res.pulledUnits || 0} units)`, 'success');
      } else {
        showToast(res?.error || t('sync_failed', 'Could not reach server'), 'warning');
      }
    } finally {
      setSyncing(false);
    }
  };

  const recentBills = metrics.filteredInvoices.slice(0, 8);
  const periodLabel = formatPeriodLabel(period);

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
        onPressSync={handleSync}
      />

      <ScrollView
        style={{ flex: 1, backgroundColor: COLORS.canvas }}
        contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 28, 36) }]}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleSync} tintColor={COLORS.teal} />}
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={220} distance={10} style={[styles.heroCard, SHADOW_MD]}>
          <View style={styles.heroOrb} pointerEvents="none" />
          <View style={styles.heroTopRow}>
            <View style={styles.heroLogoBadge}>
              <Ionicons name="bicycle" size={26} color={COLORS.tealLight} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={styles.shopName}
                numberOfLines={2}
                ellipsizeMode="tail"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {shopTitle}
              </Text>
              <Text
                style={styles.ownerSub}
                numberOfLines={1}
                ellipsizeMode="tail"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {ownerName} • Owner Dashboard
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
              <View style={styles.ownerBadge}>
                <Ionicons name={isDemo ? 'flask-outline' : 'shield-checkmark-outline'} size={12} color={COLORS.white} />
                <Text style={styles.ownerBadgeText} allowFontScaling={false}>
                  {isDemo ? 'DEMO' : 'OWNER'}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.langPill}
                onPress={async () => {
                  const next = await toggleLang();
                  showToast(next === 'MR' ? 'भाषा: मराठी' : 'Language: English', 'info');
                }}
                activeOpacity={0.8}
              >
                <Ionicons name="language-outline" size={12} color={COLORS.tealLight} />
                <Text style={styles.langPillText} allowFontScaling={false}>
                  {lang === 'MR' ? 'मराठी' : 'EN'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </FadeInView>

        <PeriodSelector value={period} onChange={setPeriod} style={{ marginBottom: SPACING.md }} />

        {loading ? (
          <>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </>
        ) : (
          <TabTransition transitionKey={period}>
            <View style={styles.kpiRow}>
              <KpiTile
                icon="trending-up-outline"
                iconBg={COLORS.tealSoft}
                iconColor={COLORS.teal}
                label={`${periodLabel} ${t('sale_suffix', 'Sale')}`}
                value={formatINR(metrics.totalSale)}
                sub={`${metrics.billCount} bill${metrics.billCount === 1 ? '' : 's'}`}
                delay={30}
              />
              <KpiTile
                icon="swap-horizontal-outline"
                iconBg={COLORS.infoBg}
                iconColor={COLORS.info}
                label={t('collected', 'Collected')}
                value={formatINR(metrics.collectedTotal)}
                sub={`C ${formatINR(metrics.cashTotal)} • U ${formatINR(metrics.upiTotal)} • B ${formatINR(metrics.bankTotal)}`}
                delay={60}
              />
            </View>
            <View style={[styles.kpiRow, { marginTop: SPACING.md }]}>
              <KpiTile
                icon="analytics-outline"
                iconBg={COLORS.successBg}
                iconColor={COLORS.success}
                label={t('est_profit', 'Est. Profit')}
                value={metrics.hasCostData ? formatINR(metrics.profitEstimate) : '₹0'}
                valueColor={metrics.profitEstimate >= 0 ? COLORS.successText : COLORS.danger}
                sub={metrics.hasCostData ? `${periodLabel} margin` : 'Owner only'}
                delay={90}
              />
              <KpiTile
                icon="receipt-outline"
                iconBg={COLORS.indigoBg}
                iconColor={COLORS.indigo}
                label={t('total_bills', 'Total Bills')}
                value={String(metrics.billCount)}
                sub={`Exp: ${formatINR(metrics.expenseTotal)}`}
                delay={120}
              />
            </View>
            <View style={[styles.kpiRow, { marginTop: SPACING.md }]}>
              <KpiTile
                icon="wallet-outline"
                iconBg={COLORS.dangerBg}
                iconColor={COLORS.danger}
                label={t('pending_udhaari', 'Pending Udhaari')}
                value={formatINR(metrics.udhaariTotal)}
                valueColor={COLORS.danger}
                sub="Live total due"
                delay={150}
              />
              <KpiTile
                icon="layers-outline"
                iconBg={COLORS.warningBg}
                iconColor={COLORS.warning}
                label={t('low_stock', 'Low Stock')}
                value={String(metrics.lowStock)}
                valueColor={COLORS.warning}
                sub="Live variants <= 2"
                delay={180}
              />
            </View>
          </TabTransition>
        )}

        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {t('quick_actions', 'Quick Actions')}
          </Text>
          <Text style={styles.sectionHint} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {t('owner_shortcuts', 'Owner Shortcuts')}
          </Text>
        </View>

        <View style={styles.actionsRow}>
          <ActionTile
            icon="receipt-outline"
            label={t('qa_new_sale', 'New Sale')}
            sub="GST / Retail"
            bg={COLORS.teal}
            delay={40}
            onPress={() => router.push('/sales-entry')}
          />
          <ActionTile
            icon="qr-code-outline"
            label={t('qa_scan_qr', 'Scan QR')}
            sub="Frame & EV"
            bg={COLORS.navy}
            delay={80}
            onPress={() => router.push({ pathname: '/scanner', params: { mode: 'sale' } })}
          />
        </View>
        <View style={[styles.actionsRow, { marginTop: SPACING.md }]}>
          <ActionTile
            icon="bar-chart-outline"
            label={t('qa_bills_reports', 'Bills & Reports')}
            sub="Register & Profit"
            bg={COLORS.indigo}
            delay={120}
            onPress={() => router.push('/(owner)/bills-reports')}
          />
          <ActionTile
            icon="book-outline"
            label={t('qa_ledger', 'Ledger')}
            sub="Cash / Bank / UPI"
            bg={COLORS.tealDark}
            delay={160}
            onPress={() => router.push('/(owner)/ledger')}
          />
        </View>
        <View style={[styles.actionsRow, { marginTop: SPACING.md }]}>
          <ActionTile
            icon="add-circle-outline"
            label={t('qa_purchase', 'Purchase')}
            sub="Stock Inward"
            bg={COLORS.sky}
            delay={200}
            onPress={() => router.push('/(owner)/purchase-entry')}
          />
          <ActionTile
            icon="return-up-back-outline"
            label={t('qa_return', 'Return')}
            sub="Exchange"
            bg={COLORS.purple}
            delay={240}
            onPress={() => router.push('/return-exchange')}
          />
        </View>

        <View style={[styles.sectionHead, { marginTop: SPACING.xl }]}>
          <Text style={styles.sectionTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Bills ({periodLabel})
          </Text>
          <AnimatedPressable onPress={() => router.push('/(owner)/bills-reports')}>
            <Text style={styles.viewAllLink} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {t('view_all', 'View All')}
            </Text>
          </AnimatedPressable>
        </View>

        {loading ? (
          <>
            <SkeletonCard lines={2} />
            <SkeletonCard lines={2} />
          </>
        ) : recentBills.length === 0 ? (
          <EmptyState
            icon="receipt-outline"
            title={`No bills for ${periodLabel}`}
            subtitle="Switch period above (Weekly / Monthly / All) or pull down to sync with CyclePro Desktop."
            actionLabel="Create New Sale"
            onAction={() => router.push('/sales-entry')}
          />
        ) : (
          recentBills.map((b, idx) => {
            const invPays = metrics.paymentMap.get(b.id) || [];
            const modeBadge = buildPaymentModeBadge(b, invPays);
            return (
              <FadeInView key={b.id} delay={Math.min(idx * 25, 150)} duration={220}>
                <AnimatedPressable onPress={() => router.push('/(owner)/bills-reports')}>
                  <View style={[styles.billRow, SHADOW]}>
                    <View style={styles.billIcon}>
                      <Ionicons name="receipt-outline" size={18} color={COLORS.navyMid} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={styles.billNo}
                        numberOfLines={1}
                        ellipsizeMode="middle"
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        {b.invoice_no}
                      </Text>
                      <Text
                        style={styles.billMeta}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        {b.customer_name || 'Walk-in'} • {formatShortDate(b.invoice_date)} • {modeBadge.label}
                      </Text>
                    </View>
                    <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                      <Text
                        style={styles.billTotal}
                        numberOfLines={1}
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        {formatINR(b.grand_total)}
                      </Text>
                      <StatusBadge status={b.is_offline_draft ? 'PENDING' : b.payment_status} />
                    </View>
                  </View>
                </AnimatedPressable>
              </FadeInView>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md },
  heroCard: {
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    overflow: 'hidden',
    position: 'relative',
  },
  heroOrb: {
    position: 'absolute',
    right: -36,
    top: -36,
    width: 124,
    height: 124,
    borderRadius: 62,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
  },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm + 2 },
  heroLogoBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(13, 148, 136, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shopName: { fontSize: 15.5, fontWeight: '800', color: COLORS.white, lineHeight: 20 },
  ownerSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2, fontWeight: '500' },
  ownerBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
    flexShrink: 0,
  },
  ownerBadgeText: { color: COLORS.white, fontSize: 10, fontWeight: '800', letterSpacing: 0.4, includeFontPadding: false },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACING.sm + 1,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.35)',
    backgroundColor: 'rgba(13, 148, 136, 0.22)',
  },
  langPillText: { color: COLORS.tealLight, fontSize: 10, fontWeight: '800' },
  kpiRow: { flexDirection: 'row', gap: SPACING.md },
  kpiCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiIconBox: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.sm,
  },
  kpiLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  kpiValue: {
    fontSize: 19,
    fontWeight: '800',
    color: COLORS.navy,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: {
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.textMuted,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  sectionHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm + 2,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  sectionHint: { fontSize: 11.5, fontWeight: '600', color: COLORS.textSecondary },
  viewAllLink: { fontSize: 12.5, fontWeight: '800', color: COLORS.teal },
  actionsRow: { flexDirection: 'row', gap: SPACING.md },
  actionTile: {
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    minHeight: 88,
    justifyContent: 'space-between',
  },
  actionIconCircle: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.md,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  actionText: { color: COLORS.white, fontWeight: '800', fontSize: 13.5 },
  actionSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: '500', marginTop: 1 },
  billRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    gap: SPACING.sm + 2,
  },
  billIcon: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  billNo: { fontSize: 14, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  billMeta: { fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 },
  billTotal: { fontSize: 15, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
});
