import React, { useCallback, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { apiClient } from '../../src/api/client';
import { getDb, listCachedInvoices } from '../../src/db/sqlite';
import { getPendingSyncCount } from '../../src/db/syncQueue';
import { runFullSync } from '../../src/sync/syncEngine';
import { clearAuthSession, getAuthSession, saveOfflinePin } from '../../src/storage/secure';
import { formatINR, formatShortDate } from '../../src/utils/format';
import { COLORS, SHADOW } from '../../src/theme';

export default function OwnerMoreScreen() {
  const router = useRouter();
  const [summary, setSummary] = useState({ today: 0, week: 0, month: 0 });
  const [staffBills, setStaffBills] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [devices, setDevices] = useState([]);
  const [newPin, setNewPin] = useState('');
  const [syncing, setSyncing] = useState(false);

  const loadAdminData = useCallback(async () => {
    const invoices = await listCachedInvoices({ limit: 150 });
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);

    let today = 0;
    let week = 0;
    let month = 0;
    for (const inv of invoices) {
      const amt = Number(inv.grand_total || 0);
      const dt = String(inv.invoice_date || '').slice(0, 10);
      const ageDays = (now - new Date(inv.invoice_date || now).getTime()) / 86400000;
      if (dt === todayStr) today += amt;
      if (ageDays <= 7) week += amt;
      if (ageDays <= 30) month += amt;
    }
    setSummary({ today, week, month });
    setStaffBills(invoices.slice(0, 12));

    const db = await getDb();
    const localConflicts = await db.getAllAsync(
      `SELECT * FROM conflicts_cache WHERE status = 'OPEN' ORDER BY created_at DESC`
    );
    setConflicts(localConflicts);

    try {
      const [devRes, confRes] = await Promise.all([
        apiClient.get('/api/mobile/devices'),
        apiClient.get('/api/mobile/conflicts'),
      ]);
      setDevices(devRes.data?.devices || []);
      if (Array.isArray(confRes.data?.conflicts)) {
        setConflicts(confRes.data.conflicts.filter((c) => c.status === 'OPEN'));
      }
    } catch {
      // Offline fallback uses local conflicts_cache
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAdminData();
    }, [loadAdminData])
  );

  const handleResolveConflict = async (conflictId) => {
    try {
      await apiClient.post(`/api/mobile/conflicts/${conflictId}/resolve`, {
        status: 'RESOLVED',
        resolution_note: 'Reviewed by Owner on mobile',
      });
      const db = await getDb();
      await db.runAsync(`UPDATE conflicts_cache SET status = 'RESOLVED' WHERE id = ?`, [conflictId]);
      await loadAdminData();
      Alert.alert('Resolved', 'Conflict marked as resolved.');
    } catch (err) {
      Alert.alert('Error', err.friendlyMessage || 'Could not resolve conflict.');
    }
  };

  const handleRevokeDevice = async (deviceId, deviceName) => {
    Alert.alert('Revoke Device', `Force logout "${deviceName || 'Mobile Device'}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Revoke',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiClient.post('/api/mobile/devices/revoke', { device_id: deviceId });
            await loadAdminData();
            Alert.alert('Revoked', 'Device session has been revoked.');
          } catch (err) {
            Alert.alert('Error', err.friendlyMessage || 'Failed to revoke device.');
          }
        },
      },
    ]);
  };

  const handleUpdatePin = async () => {
    if (!/^\d{4}$/.test(newPin)) {
      Alert.alert('Invalid PIN', 'Enter exactly 4 digits.');
      return;
    }
    const sess = await getAuthSession();
    await saveOfflinePin(newPin, sess?.user?.id);
    setNewPin('');
    Alert.alert('PIN Saved', '4-digit offline PIN updated.');
  };

  const handleLogout = async () => {
    const pending = await getPendingSyncCount();
    const doLogout = async () => {
      await clearAuthSession();
      router.replace('/login');
    };
    if (pending > 0) {
      Alert.alert(
        'Unsynced Bills Warning',
        `You have ${pending} item(s) in PENDING_SYNC queue. Logging out now will leave them unsynced until re-login. Continue?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Logout Anyway', style: 'destructive', onPress: doLogout },
        ]
      );
    } else {
      await doLogout();
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Sales Summary (Today / 7D / 30D)</Text>
        <View style={styles.sumRow}>
          <View style={styles.sumCol}>
            <Text style={styles.sumLabel}>Today</Text>
            <Text style={styles.sumVal}>{formatINR(summary.today)}</Text>
          </View>
          <View style={styles.sumCol}>
            <Text style={styles.sumLabel}>7 Days</Text>
            <Text style={styles.sumVal}>{formatINR(summary.week)}</Text>
          </View>
          <View style={styles.sumCol}>
            <Text style={styles.sumLabel}>30 Days</Text>
            <Text style={styles.sumVal}>{formatINR(summary.month)}</Text>
          </View>
        </View>
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Conflict Review ({conflicts.length} Open)</Text>
        {conflicts.length === 0 ? (
          <Text style={styles.muted}>No open double-sell or sync conflicts.</Text>
        ) : (
          conflicts.map((c) => (
            <View key={c.id} style={styles.conflictBox}>
              <Text style={styles.conflictTitle}>
                Frame: {c.frame_number || 'N/A'} ({c.local_ref_no || c.tx_type})
              </Text>
              <Text style={styles.conflictReason}>{c.reason}</Text>
              <TouchableOpacity
                style={styles.resolveBtn}
                onPress={() => handleResolveConflict(c.id)}
              >
                <Text style={styles.resolveText}>Mark Resolved</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Staff-Wise Recent Bills</Text>
        {staffBills.slice(0, 6).map((b) => (
          <View key={b.id} style={styles.rowItem}>
            <Text style={styles.rowTitle}>
              {b.invoice_no} • {b.staff_name || 'Owner'}
            </Text>
            <Text style={styles.rowVal}>{formatINR(b.grand_total)}</Text>
          </View>
        ))}
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Active Devices (Owner Revoke)</Text>
        {devices.length === 0 ? (
          <Text style={styles.muted}>Connect online to manage active devices.</Text>
        ) : (
          devices.map((d) => (
            <View key={d.id} style={styles.rowItem}>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{d.device_name || 'Device'}</Text>
                <Text style={styles.muted}>
                  {d.user_name} ({d.role_name}) • {formatShortDate(d.last_login_at)}
                </Text>
              </View>
              {d.is_active ? (
                <TouchableOpacity
                  style={styles.revokeBtn}
                  onPress={() => handleRevokeDevice(d.id, d.device_name)}
                >
                  <Text style={styles.revokeText}>Revoke</Text>
                </TouchableOpacity>
              ) : (
                <Text style={styles.muted}>Revoked</Text>
              )}
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, SHADOW]}>
        <Text style={styles.sectionTitle}>Sync, PIN & Pairing</Text>
        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: COLORS.teal }]}
          onPress={async () => {
            setSyncing(true);
            await runFullSync();
            await loadAdminData();
            setSyncing(false);
          }}
        >
          <Text style={styles.actionText}>{syncing ? 'Syncing...' : 'Manual Sync Now'}</Text>
        </TouchableOpacity>

        <View style={styles.pinRow}>
          <TextInput
            style={styles.pinInput}
            value={newPin}
            onChangeText={(v) => setNewPin(v.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="New 4-digit PIN"
          />
          <TouchableOpacity style={styles.pinBtn} onPress={handleUpdatePin}>
            <Text style={styles.actionText}>Save PIN</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: COLORS.navy, marginTop: 10 }]}
          onPress={() => router.push('/pairing')}
        >
          <Text style={styles.actionText}>PC IP / Cloud VPS Settings</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionBtn, { backgroundColor: COLORS.danger, marginTop: 10 }]}
          onPress={handleLogout}
        >
          <Text style={styles.actionText}>Logout</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 14, paddingBottom: 32 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: COLORS.navy, marginBottom: 10 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sumCol: { flex: 1 },
  sumLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '700' },
  sumVal: { fontSize: 15, fontWeight: '900', color: COLORS.teal, marginTop: 2 },
  muted: { fontSize: 12, color: COLORS.textMuted },
  conflictBox: {
    backgroundColor: COLORS.dangerBg,
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  conflictTitle: { fontSize: 13, fontWeight: '800', color: COLORS.danger },
  conflictReason: { fontSize: 12, color: COLORS.text, marginTop: 2 },
  resolveBtn: {
    marginTop: 8,
    backgroundColor: COLORS.navy,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  resolveText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  rowItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  rowTitle: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  rowVal: { fontSize: 13, fontWeight: '800', color: COLORS.navy },
  revokeBtn: { backgroundColor: COLORS.danger, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6 },
  revokeText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  actionBtn: { paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  actionText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  pinRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  pinInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pinBtn: { backgroundColor: COLORS.navy, paddingHorizontal: 16, borderRadius: 8, justifyContent: 'center' },
});
