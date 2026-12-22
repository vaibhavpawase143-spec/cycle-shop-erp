import React, { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { getMeta, listCachedCustomers, listCachedInvoices, listCachedVariants } from '../../src/db/sqlite';
import { getPendingSyncCount } from '../../src/db/syncQueue';
import { getConnectionStatus, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import BrandLogo from '../../src/components/BrandLogo';
import SyncBanner from '../../src/components/SyncBanner';
import StatusBadge from '../../src/components/StatusBadge';
import { formatINR, formatShortDate } from '../../src/utils/format';
import { COLORS, SHADOW } from '../../src/theme';

export default function OwnerHomeScreen() {
  const router = useRouter();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [shopTitle, setShopTitle] = useState('CyclePro ERP');
  const [ownerName, setOwnerName] = useState('Owner');
  const [kpis, setKpis] = useState({ todaySale: 0, cashTotal: 0, upiTotal: 0, udhaariTotal: 0, lowStock: 0 });
  const [recentBills, setRecentBills] = useState([]);

  const loadLocal = useCallback(async () => {
    const [status, pending, invoices, customers, variants, sess, metaCash, metaUpi] = await Promise.all([
      getConnectionStatus(),
      getPendingSyncCount(),
      listCachedInvoices({ limit: 50 }),
      listCachedCustomers(''),
      listCachedVariants(),
      getAuthSession(),
      getMeta('today_cash'),
      getMeta('today_upi'),
    ]);
    setConn(status);
    setPendingCount(pending);
    if (sess?.shop?.name) setShopTitle(sess.shop.name);
    if (sess?.user?.full_name) setOwnerName(sess.user.full_name);

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayBills = invoices.filter((i) => String(i.invoice_date || '').slice(0, 10) === todayStr);
    const todaySale = todayBills.reduce((s, b) => s + Number(b.grand_total || 0), 0);
    const paidToday = todayBills.reduce((s, b) => s + Number(b.paid_amount || 0), 0);
    const udhaariTotal = customers.reduce((s, c) => s + Number(c.current_balance || 0), 0);
    const lowStock = variants.filter((v) => Number(v.bulk_qty || 0) <= 2).length;

    const cashTotal = metaCash != null ? Number(metaCash) : paidToday;
    const upiTotal = metaUpi != null ? Number(metaUpi) : 0;

    setKpis({
      todaySale,
      cashTotal,
      upiTotal,
      udhaariTotal,
      lowStock,
    });
    setRecentBills(invoices.slice(0, 8));
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocal();
    }, [loadLocal])
  );

  const handleSync = async () => {
    setSyncing(true);
    try {
      await runFullSync();
      await loadLocal();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <SyncBanner
        online={conn.online}
        label={conn.label}
        lastSynced={conn.lastSynced}
        pendingCount={pendingCount}
        syncing={syncing}
        onPressSync={handleSync}
      />

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleSync} />}
      >
        <View style={[styles.shopHeader, SHADOW]}>
          <BrandLogo size={42} />
          <View style={{ flex: 1 }}>
            <Text style={styles.shopName} numberOfLines={1}>{shopTitle}</Text>
            <Text style={styles.ownerSub}>{ownerName} • Owner Mode</Text>
          </View>
          <View style={styles.ownerBadge}>
            <Text style={styles.ownerBadgeText}>OWNER</Text>
          </View>
        </View>

        <View style={styles.kpiGrid}>
          <View style={[styles.kpiCard, SHADOW]}>
            <Text style={styles.kpiLabel}>Today's Sale</Text>
            <Text style={styles.kpiValue}>{formatINR(kpis.todaySale)}</Text>
          </View>
          <View style={[styles.kpiCard, SHADOW]}>
            <Text style={styles.kpiLabel}>Pending Udhaari</Text>
            <Text style={[styles.kpiValue, { color: COLORS.danger }]}>{formatINR(kpis.udhaariTotal)}</Text>
          </View>
          <View style={[styles.kpiCard, SHADOW]}>
            <Text style={styles.kpiLabel}>Cash / UPI Today</Text>
            <Text style={styles.kpiSub}>
              {formatINR(kpis.cashTotal)} / {formatINR(kpis.upiTotal)}
            </Text>
          </View>
          <View style={[styles.kpiCard, SHADOW]}>
            <Text style={styles.kpiLabel}>Low Stock Variants</Text>
            <Text style={[styles.kpiValue, { color: COLORS.warning }]}>{kpis.lowStock}</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>Quick Actions</Text>
        <View style={styles.actionsRow}>
          <TouchableOpacity style={styles.actionBtn} onPress={() => router.push('/sales-entry')}>
            <Text style={styles.actionText}>🧾 New Sale</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: COLORS.navy }]}
            onPress={() => router.push({ pathname: '/scanner', params: { mode: 'sale' } })}
          >
            <Text style={styles.actionText}>📷 Scan QR</Text>
          </TouchableOpacity>
        </View>
        <View style={[styles.actionsRow, { marginTop: 8 }]}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: '#0369a1' }]}
            onPress={() => router.push('/(owner)/purchase-entry')}
          >
            <Text style={styles.actionText}>📦 Purchase Inward</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: '#7c3aed' }]}
            onPress={() => router.push('/return-exchange')}
          >
            <Text style={styles.actionText}>↩️ Return / Exchange</Text>
          </TouchableOpacity>
        </View>

        <Text style={[styles.sectionTitle, { marginTop: 18 }]}>Recent Bills</Text>
        {recentBills.length === 0 ? (
          <View style={[styles.emptyCard, SHADOW]}>
            <Text style={styles.emptyText}>No bills cached yet. Pull down to sync.</Text>
          </View>
        ) : (
          recentBills.map((b) => (
            <View key={b.id} style={[styles.billRow, SHADOW]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.billNo}>{b.invoice_no}</Text>
                <Text style={styles.billMeta}>
                  {b.customer_name || 'Walk-in'} • {formatShortDate(b.invoice_date)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={styles.billTotal}>{formatINR(b.grand_total)}</Text>
                <StatusBadge status={b.is_offline_draft ? 'PENDING' : b.payment_status} />
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 28 },
  shopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.navy,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  shopName: { fontSize: 16, fontWeight: '800', color: '#fff' },
  ownerSub: { fontSize: 12, color: '#94a3b8', marginTop: 2 },
  ownerBadge: {
    backgroundColor: COLORS.teal,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  ownerBadgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  kpiCard: {
    width: '48.5%',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  kpiLabel: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  kpiValue: { fontSize: 18, fontWeight: '900', color: COLORS.navy, marginTop: 4 },
  kpiSub: { fontSize: 13, fontWeight: '800', color: COLORS.teal, marginTop: 6 },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.navy, marginTop: 16, marginBottom: 8 },
  actionsRow: { flexDirection: 'row', gap: 10 },
  actionBtn: {
    flex: 1,
    backgroundColor: COLORS.teal,
    paddingVertical: 13,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  emptyCard: { backgroundColor: COLORS.card, padding: 16, borderRadius: 12, alignItems: 'center' },
  emptyText: { color: COLORS.textMuted, fontSize: 13 },
  billRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  billNo: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  billMeta: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  billTotal: { fontSize: 15, fontWeight: '900', color: COLORS.navy },
});
