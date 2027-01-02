import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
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
  applyLocalCustomerPayment,
  getCachedCounts,
  listCachedAccounts,
  listCachedCustomers,
  listCachedExpenses,
  listCachedLedgerEntries,
  listCachedPayments,
} from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../../src/db/syncQueue';
import { onSyncComplete, runAutoSyncIfStale, runFullSync } from '../../src/sync/syncEngine';
import PeriodSelector from '../../src/components/PeriodSelector';
import { showToast } from '../../src/components/Toast';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard, TabTransition } from '../../src/components/AnimatedUI';
import { computeAccountBalances } from '../../src/utils/ownerStats';
import { formatINR, formatPeriodLabel, formatShortDate, matchesPeriod } from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SHADOW_MD, SPACING } from '../../src/theme';

export default function OwnerLedgerScreen() {
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState('all'); // 'all' | 'customer' | 'expenses'
  const [period, setPeriod] = useState('today');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const [accounts, setAccounts] = useState([]);
  const [entries, setEntries] = useState([]);
  const [payments, setPayments] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [customers, setCustomers] = useState([]);

  const [collectOpen, setCollectOpen] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('CASH');

  const loadData = useCallback(async () => {
    try {
      const [accts, le, pays, exps, custs] = await Promise.all([
        listCachedAccounts(),
        listCachedLedgerEntries(500),
        listCachedPayments(500),
        listCachedExpenses(300),
        listCachedCustomers(''),
      ]);
      setAccounts(accts);
      setEntries(le);
      setPayments(pays);
      setExpenses(exps);
      setCustomers(custs);
      if (!selectedCustomer && custs.length > 0) {
        const dueCust = custs.find((c) => Number(c.current_balance || 0) > 0) || custs[0];
        setSelectedCustomer(dueCust);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedCustomer]);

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

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getCachedCounts()
        .then((c) => {
          if (active && c.accounts === 0 && c.ledgerEntries === 0 && c.payments === 0) {
            runAutoSyncIfStale(25000).catch(() => {});
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [])
  );

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      const res = await runFullSync();
      await loadData();
      showToast(res?.ok ? 'Ledger & balances synced' : res?.error || 'Offline — showing cached ledger', res?.ok ? 'success' : 'warning');
    } finally {
      setSyncing(false);
    }
  };

  const balances = useMemo(() => computeAccountBalances(accounts), [accounts]);

  // Combine ledger_entries with chronological running balance
  const computedAllEntries = useMemo(() => {
    const baseRows =
      entries.length > 0
        ? entries.map((e) => ({
            id: e.id,
            date: e.entry_date,
            title: e.description || e.reference_type || 'Ledger Entry',
            subtitle: [e.party_name || e.account_name, e.reference_type].filter(Boolean).join(' • '),
            debit: Number(e.debit_amount || 0),
            credit: Number(e.credit_amount || 0),
            storedBalance: Number(e.balance_after || 0),
            accountType: e.account_type || '',
          }))
        : payments.map((p) => {
            const isReceipt = String(p.payment_type || 'RECEIPT').toUpperCase() === 'RECEIPT';
            const amt = Number(p.amount || 0);
            return {
              id: p.id,
              date: p.payment_date,
              title: p.notes || `${p.payment_type} (${p.payment_mode})`,
              subtitle: [p.party_name, p.payment_mode].filter(Boolean).join(' • '),
              debit: isReceipt ? amt : 0,
              credit: isReceipt ? 0 : amt,
              storedBalance: 0,
              accountType: p.payment_mode || '',
            };
          });

    // Compute chronological running balance
    const asc = [...baseRows].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    let running = 0;
    const withBal = asc.map((row) => {
      running += row.debit - row.credit;
      return {
        ...row,
        runningBalance: row.storedBalance !== 0 ? row.storedBalance : running,
      };
    });
    return withBal.reverse();
  }, [entries, payments]);

  const customerLedgerRows = useMemo(() => {
    const custPays = payments
      .filter((p) => String(p.party_type || '').toUpperCase() === 'CUSTOMER')
      .map((p) => ({
        id: `pay-${p.id}`,
        date: p.payment_date,
        title: p.party_name || 'Customer Receipt',
        subtitle: `${p.payment_mode} • ${p.payment_no || p.notes || 'Payment'}`,
        debit: 0,
        credit: Number(p.amount || 0),
        runningBalance: 0,
      }));
    const custEntries = entries
      .filter((e) => String(e.party_type || '').toUpperCase() === 'CUSTOMER')
      .map((e) => ({
        id: `le-${e.id}`,
        date: e.entry_date,
        title: e.party_name || 'Customer',
        subtitle: e.description || e.reference_type || 'Entry',
        debit: Number(e.debit_amount || 0),
        credit: Number(e.credit_amount || 0),
        runningBalance: Number(e.balance_after || 0),
      }));
    const merged = custEntries.length > 0 ? custEntries : custPays;
    const asc = [...merged].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    let running = 0;
    return asc
      .map((r) => {
        running += r.debit - r.credit;
        return { ...r, runningBalance: r.runningBalance !== 0 ? r.runningBalance : running };
      })
      .reverse();
  }, [entries, payments]);

  const activeRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (tab === 'expenses') {
      return expenses
        .filter((e) => matchesPeriod(e.expense_date, period))
        .filter((e) => !q || `${e.category} ${e.description} ${e.payment_mode}`.toLowerCase().includes(q))
        .map((e) => ({
          id: e.id,
          date: e.expense_date,
          title: e.category || 'Expense',
          subtitle: [e.payment_mode, e.description, e.invoice_ref].filter(Boolean).join(' • '),
          debit: 0,
          credit: Number(e.amount || 0),
          runningBalance: null,
        }));
    }
    const source = tab === 'customer' ? customerLedgerRows : computedAllEntries;
    return source
      .filter((r) => matchesPeriod(r.date, period))
      .filter((r) => !q || `${r.title} ${r.subtitle}`.toLowerCase().includes(q));
  }, [tab, period, search, expenses, customerLedgerRows, computedAllEntries]);

  const handleCollectPayment = async () => {
    const amt = Number(payAmount || 0);
    if (!selectedCustomer || amt <= 0) {
      Alert.alert('Required', 'Select a customer and enter an amount greater than 0.');
      return;
    }
    await enqueueSyncTx({
      txType: 'PAYMENT',
      localRefNo: generateLocalRef('DRAFT-PAY'),
      payload: {
        customer_id: selectedCustomer.id,
        party_id: selectedCustomer.id,
        amount: amt,
        payment_mode: payMode,
        payment_date: new Date().toISOString().slice(0, 10),
        notes: 'Collected via CyclePro Mobile Ledger',
      },
    });
    await applyLocalCustomerPayment(selectedCustomer.id, amt);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCollectOpen(false);
    setPayAmount('');
    runFullSync().catch(() => {});
    await loadData();
    showToast(`${formatINR(amt)} (${payMode}) recorded & queued`, 'success');
  };

  const periodLabel = formatPeriodLabel(period);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={styles.topArea}>
        <FadeInView duration={220} style={[styles.balanceBanner, SHADOW_MD]}>
          <View style={styles.balHead}>
            <Text style={styles.balLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Total Cash / Bank / UPI Balance
            </Text>
            <Text style={styles.balTotal} numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {formatINR(balances.total)}
            </Text>
          </View>
          <View style={styles.balRow}>
            {[
              { label: 'Cash', val: balances.cash, icon: 'cash-outline' },
              { label: 'UPI', val: balances.upi, icon: 'phone-portrait-outline' },
              { label: 'Bank', val: balances.bank, icon: 'business-outline' },
            ].map((b) => (
              <View key={b.label} style={styles.balChip}>
                <Ionicons name={b.icon} size={13} color={COLORS.tealLight} />
                <Text style={styles.balChipLbl} allowFontScaling={false}>
                  {b.label}
                </Text>
                <Text style={styles.balChipVal} numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false}>
                  {formatINR(b.val)}
                </Text>
              </View>
            ))}
          </View>
        </FadeInView>

        <View style={styles.toggleRow}>
          {[
            { key: 'all', label: 'All Entries' },
            { key: 'customer', label: 'Customer Ledger' },
            { key: 'expenses', label: 'Expenses' },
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

        <View style={[styles.searchWrap, SHADOW]}>
          <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search customer, narration, category..."
            placeholderTextColor={COLORS.textMuted}
          />
          {search.length > 0 ? (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : (
        <TabTransition transitionKey={`${tab}-${period}`} style={{ flex: 1 }}>
        <FlatList
          data={activeRows}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
          contentContainerStyle={{
            paddingHorizontal: SPACING.screenH,
            paddingBottom: Math.max(insets.bottom + 88, 96),
          }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item, index }) => (
            <FadeInView delay={Math.min(index * 15, 120)} duration={200}>
              <View style={[styles.entryCard, SHADOW]}>
                <View style={styles.entryTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.entryTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {item.title}
                    </Text>
                    <Text style={styles.entrySub} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                      {formatShortDate(item.date)}{item.subtitle ? ` • ${item.subtitle}` : ''}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                    {item.debit > 0 ? (
                      <Text style={[styles.entryAmt, { color: COLORS.successText }]}>
                        +{formatINR(item.debit)} DR
                      </Text>
                    ) : (
                      <Text style={[styles.entryAmt, { color: COLORS.dangerText }]}>
                        -{formatINR(item.credit)} CR
                      </Text>
                    )}
                    {item.runningBalance != null ? (
                      <Text style={styles.balAfter} allowFontScaling={false}>
                        Bal: {formatINR(item.runningBalance)}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </View>
            </FadeInView>
          )}
          ListEmptyComponent={
            <EmptyState
              icon="book-outline"
              title={`No ${tab === 'expenses' ? 'expenses' : 'entries'} for ${periodLabel}`}
              subtitle="Switch period to Weekly / Monthly / All or pull down to refresh from desktop."
            />
          }
        />
        </TabTransition>
      )}

      <AnimatedPressable
        containerStyle={[styles.fabWrap, { bottom: Math.max(insets.bottom + 12, 16) }]}
        style={[styles.fab, SHADOW_LG]}
        onPress={() => {
          setPayAmount(selectedCustomer?.current_balance > 0 ? String(selectedCustomer.current_balance) : '');
          setCollectOpen(true);
        }}
      >
        <Ionicons name="cash-outline" size={20} color={COLORS.white} />
        <Text style={styles.fabText} allowFontScaling={false}>
          Collect Payment
        </Text>
      </AnimatedPressable>

      <Modal
        visible={collectOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCollectOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 18, 22) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHead}>
              <Text style={styles.modalTitle}>Collect Customer Payment</Text>
              <TouchableOpacity onPress={() => setCollectOpen(false)} style={styles.closeBtn}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Select Customer</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.md }}>
              {customers.slice(0, 12).map((c) => {
                const active = selectedCustomer?.id === c.id;
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.custChip, active && styles.custChipActive]}
                    onPress={() => {
                      setSelectedCustomer(c);
                      setPayAmount(Number(c.current_balance || 0) > 0 ? String(c.current_balance) : '');
                    }}
                  >
                    <Text style={[styles.custChipText, active && { color: COLORS.white }]} numberOfLines={1}>
                      {c.name} ({formatINR(c.current_balance)})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.modeRow}>
              {[
                { key: 'CASH', icon: 'cash-outline' },
                { key: 'UPI', icon: 'phone-portrait-outline' },
                { key: 'BANK', icon: 'business-outline' },
              ].map((m) => {
                const active = payMode === m.key;
                return (
                  <TouchableOpacity
                    key={m.key}
                    style={[styles.modeTab, active && styles.modeTabActive]}
                    onPress={() => setPayMode(m.key)}
                  >
                    <Ionicons name={m.icon} size={16} color={active ? COLORS.white : COLORS.navy} />
                    <Text style={[styles.modeText, active && { color: COLORS.white }]} allowFontScaling={false}>
                      {m.key}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Amount Received (INR)</Text>
            <TextInput
              style={styles.amountInput}
              keyboardType="numeric"
              value={payAmount}
              onChangeText={setPayAmount}
              placeholder="0"
              placeholderTextColor={COLORS.textMuted}
            />

            <AnimatedPressable style={styles.saveBtn} onPress={handleCollectPayment}>
              <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.white} />
              <Text style={styles.saveBtnText}>Save Payment</Text>
            </AnimatedPressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  topArea: {
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    gap: SPACING.sm,
  },
  balanceBanner: {
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    gap: SPACING.md,
  },
  balHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  balLabel: { color: COLORS.textMuted, fontSize: 11.5, fontWeight: '700', flex: 1 },
  balTotal: { color: COLORS.white, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  balRow: { flexDirection: 'row', gap: SPACING.sm },
  balChip: {
    flex: 1,
    minWidth: 0,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.28)',
    borderRadius: RADIUS.md,
    paddingVertical: SPACING.sm,
    paddingHorizontal: SPACING.xs + 2,
    alignItems: 'center',
    gap: 2,
  },
  balChipLbl: { color: COLORS.tealLight, fontSize: 10, fontWeight: '700' },
  balChipVal: { color: COLORS.white, fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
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
    minHeight: 38,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  toggleTabActive: { backgroundColor: COLORS.navy },
  toggleText: { fontSize: 11.5, fontWeight: '700', color: COLORS.navyMid },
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
  entryCard: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  entryTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  entryTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  entrySub: { fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 },
  entryAmt: { fontSize: 13.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  balAfter: { fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted, marginTop: 2, fontVariant: ['tabular-nums'] },
  fabWrap: { position: 'absolute', right: SPACING.screenH },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.lg,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.pill,
  },
  fabText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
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
  modalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.md },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.navy },
  closeBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  custChip: {
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    minHeight: 38,
    borderRadius: RADIUS.pill,
    justifyContent: 'center',
    marginRight: SPACING.sm,
  },
  custChipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  custChipText: { fontSize: 12, fontWeight: '700', color: COLORS.navyMid },
  modeRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.md },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    gap: 5,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeTabActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  modeText: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  amountInput: {
    borderWidth: 1.5,
    borderColor: COLORS.teal,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 50,
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    backgroundColor: COLORS.surfaceAlt,
    marginBottom: SPACING.md,
    fontVariant: ['tabular-nums'],
  },
  saveBtn: {
    flexDirection: 'row',
    gap: 6,
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
});
