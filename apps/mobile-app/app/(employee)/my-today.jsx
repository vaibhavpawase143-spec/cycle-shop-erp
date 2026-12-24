import React, { useCallback, useState } from 'react';
import { Alert, Modal, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { listCachedInvoices, listCachedSalesItems } from '../../src/db/sqlite';
import {
  getPendingSyncCount,
  getPendingSyncItems,
  resetFailedItemToPending,
} from '../../src/db/syncQueue';
import {
  isGstOrTotalMismatchError,
  recalculateAndRetryQueueItem,
  removeQueueItemWithCleanup,
} from '../../src/sync/queueActions';
import { getConnectionStatus, onSyncComplete, runFullSync } from '../../src/sync/syncEngine';
import { clearAuthSession, getAuthSession } from '../../src/storage/secure';
import SyncBanner from '../../src/components/SyncBanner';
import StatusBadge from '../../src/components/StatusBadge';
import { showToast } from '../../src/components/Toast';
import {
  AnimatedPressable,
  EmptyState,
  FadeInView,
  SpinIcon,
} from '../../src/components/AnimatedUI';
import { formatINR, formatShortDate, printReceipt, shareReceiptPdf, shareReceiptWhatsApp } from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SHADOW_MD, SPACING } from '../../src/theme';

export default function EmployeeMyTodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [conn, setConn] = useState({ online: false, label: 'Checking...', lastSynced: null });
  const [myBills, setMyBills] = useState([]);
  const [queueItems, setQueueItems] = useState([]);
  const [staffInfo, setStaffInfo] = useState({ name: 'Staff', role: 'EMPLOYEE', shop: 'CyclePro ERP', isDemo: false });
  const [syncing, setSyncing] = useState(false);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [busyTxId, setBusyTxId] = useState(null);
  const [selectedBillModal, setSelectedBillModal] = useState(null);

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

  const handlePullRefresh = async () => {
    setPullRefreshing(true);
    try {
      const res = await runFullSync();
      await loadData();
      if (!res?.ok) {
        showToast(res?.error || 'Offline — queue preserved', 'warning');
      }
    } finally {
      setPullRefreshing(false);
    }
  };

  const handleRecalcOrRetryItem = async (item) => {
    setBusyTxId(item.client_tx_id);
    try {
      const res = await recalculateAndRetryQueueItem(item);
      await loadData();
      if (res.ok) {
        const nextTotal = res.recalculated?.totals?.grandTotal;
        showToast(
          nextTotal != null
            ? `Recalculated (${formatINR(nextTotal)}) & synced`
            : 'Synced with desktop server',
          'success'
        );
      } else if (res.syncRes?.offline) {
        showToast('Recalculated offline — will sync when online', 'info');
      } else {
        Alert.alert('Sync Issue', res.error || 'Could not sync this item yet.');
      }
    } finally {
      setBusyTxId(null);
    }
  };

  const openBillReceipt = async (bill, matchedQ) => {
    let items = [];
    let phone = bill.customer_phone || '';
    let paymentMode = bill.payment_status || '';
    let gstTotal = 0;

    if (matchedQ?.payload_json) {
      try {
        const parsed = JSON.parse(matchedQ.payload_json);
        if (Array.isArray(parsed.items)) items = parsed.items;
        if (!phone) phone = parsed.new_customer?.mobile || '';
        if (Array.isArray(parsed.payments) && parsed.payments.length > 0) {
          paymentMode = parsed.payments.map((p) => p.mode).join('+');
        }
      } catch {
        // ignore malformed draft json
      }
    }
    if (items.length === 0 && bill.id) {
      try {
        items = await listCachedSalesItems(bill.id);
        gstTotal = items.reduce((s, it) => s + Number(it.gst_amount || 0), 0);
      } catch {
        items = [];
      }
    }

    setSelectedBillModal({
      invoiceNo: bill.invoice_no,
      invoiceDate: bill.invoice_date,
      shopName: staffInfo.shop,
      customerName: bill.customer_name || 'Walk-in',
      phone,
      items,
      grandTotal: bill.grand_total,
      paidAmount: bill.paid_amount,
      balanceAmount: bill.balance_amount,
      gstTotal,
      paymentMode,
    });
  };

  const handleRemoveQueueItem = (item) => {
    Alert.alert(
      'Remove Failed Draft?',
      `Delete ${item.local_ref_no || item.tx_type} from the sync queue? Any locally reserved frame will become available again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setBusyTxId(item.client_tx_id);
            try {
              await removeQueueItemWithCleanup(item);
              await loadData();
              showToast(`Removed ${item.local_ref_no || 'failed item'}`, 'info');
            } finally {
              setBusyTxId(null);
            }
          },
        },
      ]
    );
  };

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
  const queueByRef = new Map();
  for (const q of queueItems) {
    if (q.local_ref_no) {
      queueByRef.set(String(q.local_ref_no), q);
    }
  }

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
        refreshControl={<RefreshControl refreshing={pullRefreshing} onRefresh={handlePullRefresh} tintColor={COLORS.teal} />}
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={220} style={[styles.staffHeader, SHADOW_MD]}>
          <View style={styles.heroOrb} pointerEvents="none" />
          <View style={styles.staffAvatar}>
            <Ionicons name="person-circle-outline" size={32} color={COLORS.tealLight} />
          </View>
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
            queueItems.map((q, i) => {
              const isFailed = q.status === 'FAILED';
              const isMismatch = q.tx_type === 'SALE' && isGstOrTotalMismatchError(q.last_error);
              const isBusy = busyTxId === q.client_tx_id;
              return (
                <View
                  key={q.id}
                  style={[styles.queueCardRow, i === queueItems.length - 1 && { borderBottomWidth: 0 }]}
                >
                  <View style={styles.queueTopRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.qRef} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {q.local_ref_no} ({q.tx_type})
                      </Text>
                      {q.last_error ? (
                        <Text style={styles.errText} numberOfLines={4} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                          {q.last_error}
                        </Text>
                      ) : null}
                    </View>
                    <StatusBadge status={q.status} />
                  </View>
                  {isFailed ? (
                    <View style={styles.qActionRow}>
                      <AnimatedPressable
                        style={[styles.qActionBtn, styles.qRecalcBtn, isBusy && { opacity: 0.6 }]}
                        onPress={() => handleRecalcOrRetryItem(q)}
                        disabled={isBusy}
                      >
                        <Ionicons
                          name={isMismatch ? 'calculator-outline' : 'refresh-outline'}
                          size={14}
                          color={COLORS.white}
                        />
                        <Text style={styles.qActionText} allowFontScaling={false}>
                          {isMismatch ? 'Recalculate & Retry' : 'Retry'}
                        </Text>
                      </AnimatedPressable>
                      <AnimatedPressable
                        style={[styles.qActionBtn, styles.qRemoveBtn, isBusy && { opacity: 0.6 }]}
                        onPress={() => handleRemoveQueueItem(q)}
                        disabled={isBusy}
                      >
                        <Ionicons name="trash-outline" size={14} color={COLORS.dangerText} />
                        <Text style={[styles.qActionText, { color: COLORS.dangerText }]} allowFontScaling={false}>
                          Remove
                        </Text>
                      </AnimatedPressable>
                    </View>
                  ) : null}
                </View>
              );
            })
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
            myBills.map((b, i) => {
              const matchedQ = queueByRef.get(String(b.local_ref_no || '')) || queueByRef.get(String(b.invoice_no || ''));
              const billStatus =
                matchedQ?.status === 'FAILED'
                  ? 'FAILED'
                  : matchedQ?.status === 'CONFLICT'
                  ? 'CONFLICT'
                  : b.is_offline_draft || matchedQ?.status === 'PENDING'
                  ? 'PENDING'
                  : b.payment_status;
              return (
                <AnimatedPressable
                  key={b.id}
                  style={[styles.queueRow, i === myBills.length - 1 && { borderBottomWidth: 0 }]}
                  onPress={() => openBillReceipt(b, matchedQ)}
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
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <StatusBadge status={billStatus} />
                      <Ionicons name="print-outline" size={16} color={COLORS.teal} />
                    </View>
                  </View>
                </AnimatedPressable>
              );
            })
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

      <Modal
        visible={Boolean(selectedBillModal)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedBillModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 16, 22) }]}>
            <View style={styles.modalHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {selectedBillModal?.invoiceNo}
                </Text>
                <Text style={styles.muted} numberOfLines={1}>
                  {selectedBillModal?.customerName} • {formatShortDate(selectedBillModal?.invoiceDate)}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedBillModal(null)} style={styles.closeBtn}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={styles.modalAmtRow}>
              <Text style={styles.muted}>Grand Total</Text>
              <Text style={styles.modalAmt}>{formatINR(selectedBillModal?.grandTotal)}</Text>
            </View>
            <AnimatedPressable
              style={[styles.actionBtn, { backgroundColor: COLORS.teal, marginTop: SPACING.md }]}
              onPress={async () => {
                try {
                  await printReceipt(selectedBillModal);
                } catch (err) {
                  Alert.alert('Print Error', err?.message || 'Could not open Print preview.');
                }
              }}
            >
              <Ionicons name="print-outline" size={18} color={COLORS.white} />
              <Text style={styles.actionText}>Print Invoice</Text>
            </AnimatedPressable>
            <View style={{ flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm }}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.actionBtn, { backgroundColor: COLORS.whatsapp }]}
                onPress={async () => {
                  try {
                    await shareReceiptWhatsApp(selectedBillModal);
                  } catch (err) {
                    Alert.alert('WhatsApp Error', err?.message || 'Could not open WhatsApp.');
                  }
                }}
              >
                <Ionicons name="logo-whatsapp" size={18} color={COLORS.white} />
                <Text style={styles.actionText}>WhatsApp</Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.actionBtn, { backgroundColor: COLORS.navy }]}
                onPress={async () => {
                  try {
                    await shareReceiptPdf(selectedBillModal);
                  } catch (err) {
                    Alert.alert('PDF Error', err?.message || 'Could not generate PDF.');
                  }
                }}
              >
                <Ionicons name="document-text-outline" size={18} color={COLORS.white} />
                <Text style={styles.actionText}>Share PDF</Text>
              </AnimatedPressable>
            </View>
          </View>
        </View>
      </Modal>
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
  staffAvatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: 'rgba(20, 184, 166, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(45, 212, 191, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  queueCardRow: {
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
    gap: SPACING.sm,
  },
  queueTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  qActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  qActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 34,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.sm,
  },
  qRecalcBtn: { backgroundColor: COLORS.teal },
  qRemoveBtn: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  qActionText: { color: COLORS.white, fontSize: 11.5, fontWeight: '800' },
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
    paddingTop: SPACING.lg,
  },
  modalHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalAmtRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
  },
  modalAmt: { fontSize: 19, fontWeight: '800', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
});
