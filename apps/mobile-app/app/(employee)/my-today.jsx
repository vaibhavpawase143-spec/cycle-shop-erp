import React, { useCallback, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listCachedInvoices } from '../../src/db/sqlite';
import {
  getPendingSyncCount,
  getPendingSyncItems,
  resetFailedItemToPending,
} from '../../src/db/syncQueue';
import { getConnectionStatus, onSyncComplete, runFullSync } from '../../src/sync/syncEngine';
import { clearAuthSession, getAuthSession } from '../../src/storage/secure';
import BrandLogo from '../../src/components/BrandLogo';
import SyncBanner from '../../src/components/SyncBanner';
import StatusBadge from '../../src/components/StatusBadge';
import { showToast } from '../../src/components/Toast';
import {
  AnimatedPressable,
  EmptyState,
  FadeInView,
  SpinIcon,
} from '../../src/components/AnimatedUI';
import { formatINR, formatShortDate } from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_MD, SPACING } from '../../src/theme';

export default function EmployeeMyTodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [myBills, setMyBills] = useState([]);
  const [queueItems, setQueueItems] = useState([]);
  const [staffInfo, setStaffInfo] = useState({ name: 'Staff', role: 'EMPLOYEE', shop: 'CyclePro ERP', isDemo: false });
  const [syncing, setSyncing] = useState(false);

  const loadData = useCallback(async () => {
    const [sess, status] = await Promise.all([getAuthSession(), getConnectionStatus()]);
    setConn(status);
    const userId = sess?.user?.id || '';
    setStaffInfo({
      name: sess?.user?.full_name || 'Employee',
      role: String(sess?.role || 'EMPLOYEE').toUpperCase(),
      shop: sess?.shop?.name || 'CyclePro ERP',
      isDemo: Boolean(sess?.isDemo),
    });
    const todayStr = new Date().toISOString().slice(0, 10);

    const [allMyBills, pending] = await Promise.all([
      listCachedInvoices({ createdBy: userId, limit: 100 }),
      getPendingSyncItems(),
    ]);
    setMyBills(allMyBills.filter((b) => String(b.invoice_date || '').slice(0, 10) === todayStr));
    setQueueItems(pending);
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadData();
      const unsub = onSyncComplete(() => {
        if (active) loadData();
      });
      return () => {
        active = false;
        unsub();
      };
    }, [loadData])
  );

  const handleRetrySync = async () => {
    setSyncing(true);
    try {
      for (const item of queueItems) {
        if (item.status === 'FAILED') {
          await resetFailedItemToPending(item.client_tx_id);
        }
      }
      const res = await runFullSync();
      await loadData();
      showToast(res?.ok ? 'Synced with desktop server' : res?.error || 'Offline — queue preserved', res?.ok ? 'success' : 'warning');
    } finally {
      setSyncing(false);
    }
  };

  const handleLogout = async () => {
    const pending = await getPendingSyncCount();
    const doLogout = async () => {
      await clearAuthSession();
      router.replace('/login');
    };
    if (pending > 0) {
      Alert.alert(
        'Unsynced Queue Warning',
        `You have ${pending} unsynced item(s) in PENDING_SYNC. Logout anyway?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Logout', style: 'destructive', onPress: doLogout },
        ]
      );
    } else {
      await doLogout();
    }
  };

  const todayTotal = myBills.reduce((s, b) => s + Number(b.grand_total || 0), 0);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <SyncBanner
        online={conn.online}
        label={conn.label}
        lastSynced={conn.lastSynced}
        lastError={conn.lastError}
        pendingCount={queueItems.length}
        syncing={syncing}
        onPressSync={handleRetrySync}
      />

      <ScrollView
        style={styles.scroll}
        refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRetrySync} tintColor={COLORS.teal} />}
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={220} style={[styles.staffHeader, SHADOW_MD]}>
          <View style={styles.heroOrb} pointerEvents="none" />
          <BrandLogo size={44} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.staffName} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {staffInfo.name}
            </Text>
            <Text style={styles.staffSub} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {staffInfo.shop} • {staffInfo.isDemo ? 'DEMO STAFF' : staffInfo.role}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
            <Text style={styles.todayLabel} allowFontScaling={false}>
              My Today
            </Text>
            <Text style={styles.todayAmt} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {formatINR(todayTotal)}
            </Text>
          </View>
        </FadeInView>

        <FadeInView delay={50} duration={220} style={[styles.card, SHADOW]}>
          <View style={styles.rowBetween}>
            <View style={styles.secHead}>
              <Ionicons name="cloud-upload-outline" size={18} color={COLORS.teal} />
              <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Sync Queue ({queueItems.length})
              </Text>
            </View>
            <AnimatedPressable style={styles.retryBtn} onPress={handleRetrySync} disabled={syncing}>
              <SpinIcon name="sync-outline" size={15} color={COLORS.white} spinning={syncing} />
              <Text style={styles.retryText} allowFontScaling={false}>
                {syncing ? 'Syncing' : 'Retry Sync'}
              </Text>
            </AnimatedPressable>
          </View>

          {queueItems.length === 0 ? (
            <View style={styles.clearBox}>
              <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.successText} />
              <Text style={styles.clearText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                All your bills &amp; payments are synced.
              </Text>
            </View>
          ) : (
            queueItems.map((q, i) => (
              <View
                key={q.id}
                style={[styles.queueRow, i === queueItems.length - 1 && { borderBottomWidth: 0 }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.qRef} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {q.local_ref_no} ({q.tx_type})
                  </Text>
                  {q.last_error ? (
                    <Text style={styles.errText} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {q.last_error}
                    </Text>
                  ) : null}
                </View>
                <StatusBadge status={q.status} />
              </View>
            ))
          )}
        </FadeInView>

        <FadeInView delay={90} duration={220} style={[styles.card, SHADOW]}>
          <View style={[styles.secHead, { marginBottom: SPACING.sm }]}>
            <Ionicons name="receipt-outline" size={18} color={COLORS.teal} />
            <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              My Today Bills ({myBills.length})
            </Text>
          </View>
          {myBills.length === 0 ? (
            <EmptyState
              icon="receipt-outline"
              title="No bills created today"
              subtitle="Start a Quick Bill to see your daily activity here."
              actionLabel="New Quick Bill"
              onAction={() => router.replace('/(employee)')}
            />
          ) : (
            myBills.map((b, i) => (
              <View
                key={b.id}
                style={[styles.queueRow, i === myBills.length - 1 && { borderBottomWidth: 0 }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.qRef} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {b.invoice_no}
                  </Text>
                  <Text style={styles.muted} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {b.customer_name || 'Walk-in'} • {formatShortDate(b.invoice_date)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 4, flexShrink: 0 }}>
                  <Text style={styles.amt} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {formatINR(b.grand_total)}
                  </Text>
                  <StatusBadge status={b.is_offline_draft ? 'PENDING' : b.payment_status} />
                </View>
              </View>
            ))
          )}
        </FadeInView>

        <FadeInView delay={130} duration={220}>
          <AnimatedPressable style={[styles.actionBtn, { backgroundColor: COLORS.danger }]} onPress={handleLogout}>
            <Ionicons name="log-out-outline" size={18} color={COLORS.white} />
            <Text style={styles.actionText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Logout
            </Text>
          </AnimatedPressable>
        </FadeInView>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  scroll: { flex: 1, backgroundColor: COLORS.canvas },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, gap: SPACING.md },
  staffHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    overflow: 'hidden',
    position: 'relative',
  },
  heroOrb: {
    position: 'absolute',
    right: -35,
    top: -35,
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
  },
  staffName: { fontSize: 16, fontWeight: '800', color: COLORS.white },
  staffSub: { fontSize: 11.5, color: COLORS.textMuted, marginTop: 2 },
  todayLabel: { fontSize: 10, color: COLORS.textMuted, fontWeight: '700', textTransform: 'uppercase' },
  todayAmt: { fontSize: 17, fontWeight: '800', color: COLORS.tealLight, marginTop: 1, fontVariant: ['tabular-nums'] },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm + 2 },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy, flexShrink: 1 },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    minHeight: 38,
    borderRadius: RADIUS.pill,
  },
  retryText: { color: COLORS.white, fontWeight: '800', fontSize: 12 },
  clearBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  clearText: { flex: 1, fontSize: 12.5, fontWeight: '700', color: COLORS.successText },
  muted: { fontSize: 12, color: COLORS.textSecondary },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  qRef: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  errText: { fontSize: 11.5, color: COLORS.dangerText, marginTop: 2 },
  amt: { fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  actionBtn: {
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: COLORS.white, fontWeight: '800', fontSize: 14.5 },
});
