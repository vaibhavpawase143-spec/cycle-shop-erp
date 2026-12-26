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
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { apiClient } from '../../src/api/client';
import { getDb, listCachedAccounts, listCachedInvoices } from '../../src/db/sqlite';
import { computeAccountBalances } from '../../src/utils/ownerStats';
import { getPendingSyncCount, getPendingSyncItems } from '../../src/db/syncQueue';
import {
  isGstOrTotalMismatchError,
  recalculateAndRetryQueueItem,
  removeQueueItemWithCleanup,
} from '../../src/sync/queueActions';
import { onSyncComplete, runFullSync } from '../../src/sync/syncEngine';
import { clearAuthSession, getAuthSession, saveOfflinePin } from '../../src/storage/secure';
import StatusBadge from '../../src/components/StatusBadge';
import PrinterSettingsCard from '../../src/printing/PrinterSettingsCard';
import { showToast } from '../../src/components/Toast';
import { useI18n } from '../../src/i18n/labels';
import { AnimatedPressable, FadeInView, SpinIcon } from '../../src/components/AnimatedUI';
import { formatINR, formatShortDate } from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../../src/theme';

function SectionHeader({ icon, title, badge, badgeDanger = false }) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionIcon}>
        <Ionicons name={icon} size={16} color={COLORS.teal} />
      </View>
      <Text
        style={styles.sectionTitle}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {title}
      </Text>
      {badge ? (
        <View
          style={[
            styles.badgePill,
            badgeDanger && { backgroundColor: COLORS.dangerBg, borderColor: COLORS.dangerBorder },
          ]}
        >
          <Text
            style={[styles.badgeText, badgeDanger && { color: COLORS.dangerText }]}
            allowFontScaling={false}
          >
            {badge}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export default function OwnerMoreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { lang, setLang, t } = useI18n();
  const [period, setPeriod] = useState('today'); // 'today' | 'week' | 'month'
  const [summary, setSummary] = useState({ today: 0, week: 0, month: 0, counts: { today: 0, week: 0, month: 0 } });
  const [staffBills, setStaffBills] = useState([]);
  const [conflicts, setConflicts] = useState([]);
  const [queueItems, setQueueItems] = useState([]);
  const [busyTxId, setBusyTxId] = useState(null);
  const [devices, setDevices] = useState([]);
  const [newPin, setNewPin] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [totalBillsCount, setTotalBillsCount] = useState(0);
  const [acctTotal, setAcctTotal] = useState(0);

  const loadAdminData = useCallback(async () => {
    const [invoices, accounts, pendingRows] = await Promise.all([
      listCachedInvoices({ limit: 300 }),
      listCachedAccounts(),
      getPendingSyncItems(),
    ]);
    setQueueItems(pendingRows.filter((r) => r.status === 'FAILED' || r.status === 'PENDING'));
    setTotalBillsCount(invoices.length);
    setAcctTotal(computeAccountBalances(accounts).total);
    const now = Date.now();
    const todayStr = new Date().toISOString().slice(0, 10);

    let today = 0;
    let week = 0;
    let month = 0;
    let cToday = 0;
    let cWeek = 0;
    let cMonth = 0;
    for (const inv of invoices) {
      const amt = Number(inv.grand_total || 0);
      const dt = String(inv.invoice_date || '').slice(0, 10);
      const ageDays = (now - new Date(inv.invoice_date || now).getTime()) / 86400000;
      if (dt === todayStr) {
        today += amt;
        cToday += 1;
      }
      if (ageDays <= 7) {
        week += amt;
        cWeek += 1;
      }
      if (ageDays <= 30) {
        month += amt;
        cMonth += 1;
      }
    }
    setSummary({ today, week, month, counts: { today: cToday, week: cWeek, month: cMonth } });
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
      let active = true;
      loadAdminData();
      const unsub = onSyncComplete(() => {
        if (active) loadAdminData();
      });
      return () => {
        active = false;
        unsub();
      };
    }, [loadAdminData])
  );

  const handleRecalcQueueItem = async (item) => {
    setBusyTxId(item.client_tx_id);
    try {
      const res = await recalculateAndRetryQueueItem(item);
      await loadAdminData();
      if (res.ok) {
        showToast('Draft recalculated & synced', 'success');
      } else if (res.syncRes?.offline) {
        showToast('Recalculated offline — pending sync', 'info');
      } else {
        Alert.alert('Sync Issue', res.error || 'Could not sync item.');
      }
    } finally {
      setBusyTxId(null);
    }
  };

  const handleRemoveQueueItem = (item) => {
    Alert.alert(
      'Remove Failed Draft?',
      `Delete ${item.local_ref_no || item.tx_type} from the sync queue? Locally reserved frames will be released.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setBusyTxId(item.client_tx_id);
            try {
              await removeQueueItemWithCleanup(item);
              await loadAdminData();
              showToast(`Removed ${item.local_ref_no || 'item'}`, 'info');
            } finally {
              setBusyTxId(null);
            }
          },
        },
      ]
    );
  };

  const handleResolveConflict = async (conflictId) => {
    try {
      await apiClient.post(`/api/mobile/conflicts/${conflictId}/resolve`, {
        status: 'RESOLVED',
        resolution_note: 'Reviewed by Owner on mobile',
      });
      const db = await getDb();
      await db.runAsync(`UPDATE conflicts_cache SET status = 'RESOLVED' WHERE id = ?`, [conflictId]);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await loadAdminData();
      showToast('Conflict marked as resolved', 'success');
    } catch (err) {
      showToast(err.friendlyMessage || 'Could not resolve conflict', 'error');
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
            showToast('Device session revoked', 'success');
          } catch (err) {
            showToast(err.friendlyMessage || 'Failed to revoke device', 'error');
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
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    showToast('4-digit offline PIN updated', 'success');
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

  const activeAmount = summary[period] || 0;
  const activeCount = summary.counts?.[period] || 0;
  const periodLabel = period === 'today' ? 'Today' : period === 'week' ? 'Last 7 Days' : 'Last 30 Days';

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView
        contentContainerStyle={[
          styles.container,
          { paddingBottom: Math.max(insets.bottom + 24, 32) },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <FadeInView duration={200} style={[styles.card, SHADOW]}>
          <SectionHeader icon="briefcase-outline" title="Owner Tools" badge="Full Access" />
          <AnimatedPressable
            style={styles.navRow}
            onPress={() => router.push('/(owner)/bills-reports')}
          >
            <View style={[styles.navIcon, { backgroundColor: COLORS.indigoBg }]}>
              <Ionicons name="bar-chart-outline" size={20} color={COLORS.indigo} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.navTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Bills &amp; Reports
              </Text>
              <Text style={styles.muted} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Register, item details, profit, staff &amp; top models
              </Text>
            </View>
            <View style={styles.navRight}>
              <Text style={styles.navMeta} allowFontScaling={false}>
                {totalBillsCount} bills
              </Text>
              <Ionicons name="chevron-forward-outline" size={18} color={COLORS.textMuted} />
            </View>
          </AnimatedPressable>

          <AnimatedPressable
            style={[styles.navRow, { borderBottomWidth: 0, paddingBottom: 0 }]}
            onPress={() => router.push('/(owner)/ledger')}
          >
            <View style={[styles.navIcon, { backgroundColor: COLORS.tealSoft }]}>
              <Ionicons name="book-outline" size={20} color={COLORS.teal} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.navTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Ledger &amp; Balances
              </Text>
              <Text style={styles.muted} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Cash / Bank / UPI, customer ledger &amp; expenses
              </Text>
            </View>
            <View style={styles.navRight}>
              <Text style={styles.navMeta} allowFontScaling={false}>
                {formatINR(acctTotal)}
              </Text>
              <Ionicons name="chevron-forward-outline" size={18} color={COLORS.textMuted} />
            </View>
          </AnimatedPressable>
        </FadeInView>

        <FadeInView delay={30} duration={220} style={[styles.card, SHADOW]}>
          <SectionHeader icon="bar-chart-outline" title="Sales Summary" badge="INR" />
          <View style={styles.segRow}>
            {[
              { key: 'today', label: 'Today' },
              { key: 'week', label: '7D' },
              { key: 'month', label: 'Month' },
            ].map((p) => {
              const active = period === p.key;
              return (
                <TouchableOpacity
                  key={p.key}
                  style={[styles.segTab, active && styles.segTabActive]}
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    setPeriod(p.key);
                  }}
                >
                  <Text
                    style={[styles.segText, active && styles.segTextActive]}
                    allowFontScaling={false}
                  >
                    {p.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.summaryHero}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.summaryLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {periodLabel} Turnover
              </Text>
              <Text
                style={styles.summaryVal}
                numberOfLines={1}
                adjustsFontSizeToFit
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {formatINR(activeAmount)}
              </Text>
            </View>
            <View style={styles.summaryCount}>
              <Text style={styles.summaryCountNum} allowFontScaling={false}>
                {activeCount}
              </Text>
              <Text style={styles.summaryCountLbl} allowFontScaling={false}>
                Bills
              </Text>
            </View>
          </View>
        </FadeInView>

        {queueItems.length > 0 ? (
          <FadeInView delay={40} duration={220} style={[styles.card, SHADOW]}>
            <SectionHeader
              icon="cloud-upload-outline"
              title="Sync Queue"
              badge={`${queueItems.length}`}
              badgeDanger={queueItems.some((q) => q.status === 'FAILED')}
            />
            {queueItems.map((q) => {
              const isFailed = q.status === 'FAILED';
              const isMismatch = q.tx_type === 'SALE' && isGstOrTotalMismatchError(q.last_error);
              const isBusy = busyTxId === q.client_tx_id;
              return (
                <View key={q.id} style={styles.conflictBox}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Text style={[styles.conflictTitle, { flex: 1 }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {q.local_ref_no} ({q.tx_type})
                    </Text>
                    <StatusBadge status={q.status} />
                  </View>
                  {q.last_error ? (
                    <Text style={styles.conflictReason} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {q.last_error}
                    </Text>
                  ) : null}
                  {isFailed ? (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, marginTop: SPACING.sm }}>
                      <AnimatedPressable
                        style={[styles.resolveBtn, { marginTop: 0, backgroundColor: COLORS.teal }, isBusy && { opacity: 0.6 }]}
                        onPress={() => handleRecalcQueueItem(q)}
                        disabled={isBusy}
                      >
                        <Ionicons name={isMismatch ? 'calculator-outline' : 'refresh-outline'} size={14} color={COLORS.white} />
                        <Text style={styles.resolveText} allowFontScaling={false}>
                          {isMismatch ? 'Recalculate & Retry' : 'Retry'}
                        </Text>
                      </AnimatedPressable>
                      <AnimatedPressable
                        style={[styles.resolveBtn, { marginTop: 0, backgroundColor: COLORS.danger }, isBusy && { opacity: 0.6 }]}
                        onPress={() => handleRemoveQueueItem(q)}
                        disabled={isBusy}
                      >
                        <Ionicons name="trash-outline" size={14} color={COLORS.white} />
                        <Text style={styles.resolveText} allowFontScaling={false}>
                          Remove
                        </Text>
                      </AnimatedPressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </FadeInView>
        ) : null}

        <FadeInView delay={50} duration={220} style={[styles.card, SHADOW]}>
          <SectionHeader
            icon="warning-outline"
            title="Conflict Review"
            badge={conflicts.length > 0 ? `${conflicts.length} Open` : 'Clear'}
            badgeDanger={conflicts.length > 0}
          />
          {conflicts.length === 0 ? (
            <View style={styles.clearBox}>
              <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.successText} />
              <Text style={styles.clearText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                No open double-sell or sync conflicts.
              </Text>
            </View>
          ) : (
            conflicts.map((c) => (
              <View key={c.id} style={styles.conflictBox}>
                <Text style={styles.conflictTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Frame: {c.frame_number || 'N/A'} ({c.local_ref_no || c.tx_type})
                </Text>
                <Text style={styles.conflictReason} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {c.reason}
                </Text>
                <AnimatedPressable
                  style={styles.resolveBtn}
                  onPress={() => handleResolveConflict(c.id)}
                >
                  <Ionicons name="checkmark-outline" size={15} color={COLORS.white} />
                  <Text style={styles.resolveText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    Mark Resolved
                  </Text>
                </AnimatedPressable>
              </View>
            ))
          )}
        </FadeInView>

        <FadeInView delay={90} duration={220} style={[styles.card, SHADOW]}>
          <SectionHeader icon="receipt-outline" title="Staff Activity" badge={`${staffBills.length}`} />
          {staffBills.length === 0 ? (
            <Text style={styles.muted} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              No bills cached yet.
            </Text>
          ) : (
            staffBills.slice(0, 6).map((b, i) => (
              <View
                key={b.id}
                style={[styles.rowItem, i === Math.min(staffBills.length, 6) - 1 && { borderBottomWidth: 0 }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {b.invoice_no}
                  </Text>
                  <Text style={styles.muted} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {b.staff_name || 'Owner'} • {formatShortDate(b.invoice_date)}
                  </Text>
                </View>
                <Text style={styles.rowVal} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  {formatINR(b.grand_total)}
                </Text>
              </View>
            ))
          )}
        </FadeInView>

        <FadeInView delay={130} duration={220} style={[styles.card, SHADOW]}>
          <SectionHeader icon="shield-outline" title="Active Devices" badge={`${devices.length}`} />
          {devices.length === 0 ? (
            <Text style={styles.muted} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Connect online to manage active devices.
            </Text>
          ) : (
            devices.map((d, i) => (
              <View
                key={d.id}
                style={[styles.rowItem, i === devices.length - 1 && { borderBottomWidth: 0 }]}
              >
                <View style={styles.deviceIcon}>
                  <Ionicons name="phone-portrait-outline" size={18} color={COLORS.navyMid} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {d.device_name || 'Device'}
                  </Text>
                  <Text style={styles.muted} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {[
                      `${d.user_name || 'User'} (${d.role_name || 'STAFF'})`,
                      d.last_login_at ? formatShortDate(d.last_login_at) : '',
                    ]
                      .filter(Boolean)
                      .join(' • ')}
                  </Text>
                </View>
                {d.is_active ? (
                  <AnimatedPressable
                    style={styles.revokeBtn}
                    onPress={() => handleRevokeDevice(d.id, d.device_name)}
                  >
                    <Ionicons name="trash-outline" size={14} color={COLORS.white} />
                    <Text style={styles.revokeText} allowFontScaling={false}>
                      Revoke
                    </Text>
                  </AnimatedPressable>
                ) : (
                  <Text style={styles.muted} allowFontScaling={false}>
                    Revoked
                  </Text>
                )}
              </View>
            ))
          )}
        </FadeInView>

        <FadeInView delay={160} duration={220} style={[styles.card, SHADOW]}>
          <SectionHeader icon="settings-outline" title="Sync, PIN & Pairing" />

          <View style={styles.langRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="language-outline" size={17} color={COLORS.navy} />
              <Text style={styles.langLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {t('language', 'Language')}
              </Text>
            </View>
            <View style={styles.langToggle}>
              {[
                { key: 'EN', label: 'EN' },
                { key: 'MR', label: 'मराठी' },
              ].map((opt) => {
                const active = lang === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.langBtn, active && styles.langBtnActive]}
                    onPress={async () => {
                      await setLang(opt.key);
                      showToast(opt.key === 'MR' ? 'भाषा: मराठी' : 'Language: English', 'info');
                    }}
                  >
                    <Text style={[styles.langBtnText, active && { color: COLORS.white }]} allowFontScaling={false}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <AnimatedPressable
            style={[styles.actionBtn, { backgroundColor: COLORS.teal }]}
            onPress={async () => {
              setSyncing(true);
              try {
                const res = await runFullSync();
                await loadAdminData();
                if (!res?.ok) {
                  showToast(res?.error || 'Could not sync with server', 'warning');
                } else if (res.failedCount > 0 || res.conflictCount > 0) {
                  showToast(res.error || `${res.failedCount} failed, ${res.conflictCount} conflict(s)`, 'warning');
                } else {
                  showToast(`${t('sync_done', 'Synced')} (${res.pulledUnits || 0} units)`, 'success');
                }
              } finally {
                setSyncing(false);
              }
            }}
            disabled={syncing}
          >
            <SpinIcon name="sync-outline" size={18} color={COLORS.white} spinning={syncing} />
            <Text style={styles.actionText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {syncing ? t('sync_syncing', 'Syncing...') : t('manual_sync', 'Manual Sync Now')}
            </Text>
          </AnimatedPressable>

          <View style={styles.pinRow}>
            <View style={styles.pinInputWrap}>
              <Ionicons name="keypad-outline" size={18} color={COLORS.textSecondary} />
              <TextInput
                style={styles.pinInput}
                value={newPin}
                onChangeText={(v) => setNewPin(v.replace(/\D/g, '').slice(0, 4))}
                keyboardType="number-pad"
                maxLength={4}
                secureTextEntry
                placeholder="New 4-digit PIN"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
            <AnimatedPressable style={styles.pinBtn} onPress={handleUpdatePin}>
              <Text style={styles.actionText} allowFontScaling={false}>
                Save PIN
              </Text>
            </AnimatedPressable>
          </View>

          <AnimatedPressable
            style={[styles.actionBtn, { backgroundColor: COLORS.navy, marginTop: SPACING.sm + 2 }]}
            onPress={() => router.push('/pairing')}
          >
            <Ionicons name="wifi-outline" size={18} color={COLORS.tealLight} />
            <Text style={styles.actionText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              PC IP / Cloud VPS Settings
            </Text>
          </AnimatedPressable>

          <AnimatedPressable
            style={[styles.actionBtn, { backgroundColor: COLORS.danger, marginTop: SPACING.sm + 2 }]}
            onPress={handleLogout}
          >
            <Ionicons name="log-out-outline" size={18} color={COLORS.white} />
            <Text style={styles.actionText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Logout
            </Text>
          </AnimatedPressable>
        </FadeInView>

        <FadeInView delay={190} duration={220}>
          <PrinterSettingsCard />
        </FadeInView>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, gap: SPACING.md },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  sectionIcon: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm + 2,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sectionTitle: { flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  badgePill: {
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    flexShrink: 0,
  },
  badgeText: { fontSize: 10.5, fontWeight: '800', color: COLORS.navyMid },
  segRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.md,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: SPACING.md,
  },
  segTab: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
  },
  segTabActive: { backgroundColor: COLORS.navy },
  segText: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSecondary },
  segTextActive: { color: COLORS.white },
  summaryHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.surfaceAlt,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
  },
  summaryLabel: { fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary, textTransform: 'uppercase' },
  summaryVal: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.tealDark,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  summaryCount: {
    minWidth: 56,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
  },
  summaryCountNum: { color: COLORS.white, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  summaryCountLbl: { color: COLORS.textMuted, fontSize: 10, fontWeight: '700' },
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
  muted: { fontSize: 12, color: COLORS.textSecondary, marginTop: 1 },
  conflictBox: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.md,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  conflictTitle: { fontSize: 13, fontWeight: '800', color: COLORS.dangerText },
  conflictReason: { fontSize: 12, color: COLORS.textPrimary, marginTop: 2 },
  resolveBtn: {
    marginTop: SPACING.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.navy,
    minHeight: 36,
    paddingHorizontal: SPACING.md,
    borderRadius: RADIUS.sm,
    alignSelf: 'flex-start',
  },
  resolveText: { color: COLORS.white, fontSize: 11.5, fontWeight: '700', includeFontPadding: false },
  rowItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm + 2,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  deviceIcon: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  rowTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  rowVal: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'], flexShrink: 0 },
  revokeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.danger,
    paddingHorizontal: SPACING.sm + 2,
    minHeight: 36,
    borderRadius: RADIUS.sm,
    flexShrink: 0,
  },
  revokeText: { color: COLORS.white, fontSize: 11.5, fontWeight: '700' },
  actionBtn: {
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { color: COLORS.white, fontWeight: '700', fontSize: 13.5 },
  pinRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm + 2 },
  pinInputWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
    backgroundColor: COLORS.surfaceAlt,
  },
  pinInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  pinBtn: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.lg,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    justifyContent: 'center',
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  navIcon: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  navTitle: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  navRight: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 },
  navMeta: { fontSize: 11.5, fontWeight: '800', color: COLORS.tealDark, fontVariant: ['tabular-nums'] },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
    paddingBottom: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  langLabel: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  langToggle: {
    flexDirection: 'row',
    backgroundColor: COLORS.canvas,
    borderRadius: RADIUS.pill,
    padding: 3,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 2,
  },
  langBtn: {
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  langBtnActive: { backgroundColor: COLORS.navy },
  langBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.textSecondary },
});
