import React, { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { listCachedInvoices } from '../../src/db/sqlite';
import {
  getPendingSyncCount,
  getPendingSyncItems,
  resetFailedItemToPending,
} from '../../src/db/syncQueue';
import { runFullSync } from '../../src/sync/syncEngine';
import { clearAuthSession, getAuthSession } from '../../src/storage/secure';
import BrandLogo from '../../src/components/BrandLogo';
import StatusBadge from '../../src/components/StatusBadge';
import { formatINR, formatShortDate } from '../../src/utils/format';
import { COLORS, SHADOW } from '../../src/theme';

export default function EmployeeMyTodayScreen() {
  const router = useRouter();
  const [myBills, setMyBills] = useState([]);
  const [queueItems, setQueueItems] = useState([]);
  const [staffInfo, setStaffInfo] = useState({ name: 'Staff', role: 'EMPLOYEE', shop: 'CyclePro ERP' });
  const [syncing, setSyncing] = useState(false);

  const loadData = useCallback(async () => {
    const sess = await getAuthSession();
    const userId = sess?.user?.id || '';
    setStaffInfo({
      name: sess?.user?.full_name || 'Employee',
      role: String(sess?.role || 'EMPLOYEE').toUpperCase(),
      shop: sess?.shop?.name || 'CyclePro ERP',
    });
    const todayStr = new Date().toISOString().slice(0, 10);

    const [allMyBills, pending] = await Promise.all([
      listCachedInvoices({ createdBy: userId, limit: 100 }),
      getPendingSyncItems(),
    ]);
    setMyBills(
      allMyBills.filter((b) => String(b.invoice_date || '').slice(0, 10) === todayStr)
    );
    setQueueItems(pending);
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadData();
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
      await runFullSync();
      await loadData();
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
    <ScrollView contentContainerStyle={styles.container}>
      <View style={[styles.staffHeader, SHADOW]}>
        <BrandLogo size={40} />
        <View style={{ flex: 1 }}>
          <Text style={styles.staffName} numberOfLines={1}>{staffInfo.name}</Text>
          <Text style={styles.staffSub}>{staffInfo.shop} • {staffInfo.role}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.todayLabel}>Today</Text>
          <Text style={styles.todayAmt}>{formatINR(todayTotal)}</Text>
        </View>
      </View>

      <View style={[styles.card, SHADOW]}>
        <View style={styles.rowBetween}>
          <Text style={styles.title}>PENDING_SYNC Queue ({queueItems.length})</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={handleRetrySync} disabled={syncing}>
            <Text style={styles.retryText}>{syncing ? 'Syncing...' : 'Retry Sync'}</Text>
          </TouchableOpacity>
        </View>

        {queueItems.length === 0 ? (
          <Text style={styles.muted}>All your bills & payments are synced.</Text>
        ) : (
          queueItems.map((q) => (
            <View key={q.id} style={styles.queueRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.qRef}>
                  {q.local_ref_no} ({q.tx_type})
                </Text>
                {q.last_error ? <Text style={styles.errText}>{q.last_error}</Text> : null}
              </View>
              <StatusBadge status={q.status} />
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.title}>My Today Bills ({myBills.length})</Text>
        {myBills.length === 0 ? (
          <Text style={styles.muted}>No bills created by you today.</Text>
        ) : (
          myBills.map((b) => (
            <View key={b.id} style={styles.queueRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.qRef}>{b.invoice_no}</Text>
                <Text style={styles.muted}>
                  {b.customer_name || 'Walk-in'} • {formatShortDate(b.invoice_date)}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Text style={styles.amt}>{formatINR(b.grand_total)}</Text>
                <StatusBadge status={b.is_offline_draft ? 'PENDING' : b.payment_status} />
              </View>
            </View>
          ))
        )}
      </View>

      <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout}>
        <Text style={styles.logoutText}>Logout</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 28 },
  staffHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.navy,
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
  },
  staffName: { fontSize: 15, fontWeight: '800', color: '#fff' },
  staffSub: { fontSize: 11, color: '#94a3b8', marginTop: 2 },
  todayLabel: { fontSize: 10, color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' },
  todayAmt: { fontSize: 16, fontWeight: '900', color: '#5eead4' },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  retryBtn: { backgroundColor: COLORS.teal, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  muted: { fontSize: 12, color: COLORS.textMuted },
  queueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  qRef: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  errText: { fontSize: 11, color: COLORS.danger, marginTop: 2 },
  amt: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  logoutBtn: {
    backgroundColor: COLORS.danger,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 6,
  },
  logoutText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
