import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  createSparePartReturn,
  isPlanLockedError,
  listSparePartReturns,
  listSpareParts,
} from '../../api/spareParts';
import { listCachedInvoices } from '../../db/sqlite';
import { formatINR, formatShortDate } from '../../utils/format';
import SparePartsLockedCard from '../SparePartsLockedCard';
import { showToast } from '../Toast';
import { AnimatedPressable } from '../AnimatedUI';
import { COLORS, RADIUS, SHADOW, SPACING } from '../../theme';

const MOBILE_RE = /^[6-9]\d{9}$/;
const DISPOSITIONS = ['RESTOCK', 'QUARANTINE', 'DAMAGED', 'SCRAP', 'REPAIR'];

export default function SparePartsReturnPanel({ isOwner = false }) {
  const insets = useSafeAreaInsets();
  const [returns, setReturns] = useState([]);
  const [parts, setParts] = useState([]);
  const [recentSpBills, setRecentSpBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [planLocked, setPlanLocked] = useState(null);

  const [invoiceId, setInvoiceId] = useState('');
  const [mobile, setMobile] = useState('');
  const [selectedPart, setSelectedPart] = useState(null);
  const [qty, setQty] = useState('1');
  const [disposition, setDisposition] = useState('RESTOCK');
  const [reason, setReason] = useState('');
  const [overrideByOwner, setOverrideByOwner] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [windowError, setWindowError] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setPlanLocked(null);
      const [retRows, partRows, invRows] = await Promise.all([
        listSparePartReturns(),
        listSpareParts(''),
        listCachedInvoices({ limit: 150 }).catch(() => []),
      ]);
      setReturns(retRows);
      setParts(partRows);
      setRecentSpBills((invRows || []).filter((i) => /^SP-/i.test(String(i.invoice_no || ''))).slice(0, 10));
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else showToast(err.friendlyMessage || 'Could not load returns', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmit = async () => {
    setWindowError('');
    if (!invoiceId.trim()) {
      Alert.alert('Required', 'Enter the Original Invoice UUID.');
      return;
    }
    const cleanMobile = mobile.replace(/\D/g, '').slice(0, 10);
    if (!MOBILE_RE.test(cleanMobile)) {
      Alert.alert('Invalid Mobile', 'Enter a valid 10-digit Indian customer mobile (6-9xxxxxxxxx).');
      return;
    }
    if (!selectedPart) {
      Alert.alert('Select Part', 'Tap a spare part to return.');
      return;
    }
    const qNum = Number(qty || 0);
    if (!Number.isInteger(qNum) || qNum <= 0) {
      Alert.alert('Invalid Qty', 'Return qty must be a positive integer.');
      return;
    }
    if (!reason.trim()) {
      Alert.alert('Required', 'Return reason is required.');
      return;
    }
    if (isOwner && overrideByOwner && !overrideReason.trim()) {
      Alert.alert('Override Reason Required', 'Enter a reason for Owner return window override.');
      return;
    }

    setSaving(true);
    try {
      await createSparePartReturn({
        original_invoice_id: invoiceId.trim(),
        customer_mobile: cleanMobile,
        reason: reason.trim(),
        override_by_owner: isOwner ? overrideByOwner : false,
        override_reason: isOwner && overrideByOwner ? overrideReason.trim() : undefined,
        items: [{ spare_part_id: selectedPart.id, qty: qNum, disposition }],
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setInvoiceId('');
      setMobile('');
      setQty('1');
      setReason('');
      setOverrideByOwner(false);
      setOverrideReason('');
      showToast(`Return recorded (${disposition})`, 'success');
      await loadData();
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) {
        setPlanLocked(locked);
      } else {
        const msg = err.friendlyMessage || err?.response?.data?.error || 'Return failed';
        if (/window|override/i.test(msg)) {
          setWindowError(msg);
          if (isOwner) setOverrideByOwner(true);
        }
        Alert.alert('Return Rejected', msg);
      }
    } finally {
      setSaving(false);
    }
  };

  if (planLocked) {
    return <SparePartsLockedCard currentPlan={planLocked.currentPlan} message={planLocked.message} />;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadData(); }} tintColor={COLORS.teal} />}
        contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="return-up-back-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Record Spare Part Return</Text>
          </View>

          {windowError ? (
            <View style={styles.warnBox}>
              <Ionicons name="alert-circle-outline" size={17} color={COLORS.warningText} />
              <Text style={styles.warnText}>{windowError}</Text>
            </View>
          ) : null}

          {recentSpBills.length > 0 ? (
            <>
              <Text style={styles.label}>Quick-Pick Recent Spare Parts Bill</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm }}>
                {recentSpBills.map((inv) => {
                  const active = invoiceId.trim() === String(inv.id);
                  return (
                    <TouchableOpacity
                      key={inv.id}
                      style={[styles.chip, active && styles.chipActive]}
                      onPress={() => {
                        setInvoiceId(String(inv.id));
                        if (inv.customer_phone) {
                          setMobile(String(inv.customer_phone).replace(/\D/g, '').slice(0, 10));
                        }
                      }}
                    >
                      <Text style={[styles.chipText, active && { color: COLORS.white }]} numberOfLines={1}>
                        {inv.invoice_no} • {formatINR(inv.grand_total)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </>
          ) : null}

          <Text style={styles.label}>Original Invoice ID (UUID) *</Text>
          <TextInput style={styles.input} value={invoiceId} onChangeText={setInvoiceId} placeholder="Paste invoice UUID" placeholderTextColor={COLORS.textMuted} autoCapitalize="none" />

          <Text style={styles.label}>Customer Mobile (10-digit) *</Text>
          <TextInput style={styles.input} value={mobile} onChangeText={(v) => setMobile(v.replace(/\D/g, '').slice(0, 10))} keyboardType="phone-pad" maxLength={10} placeholder="9876543210" placeholderTextColor={COLORS.textMuted} />

          <Text style={styles.label}>Select Spare Part *</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm }}>
            {parts.map((p) => {
              const active = selectedPart?.id === p.id;
              return (
                <TouchableOpacity
                  key={p.id}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => setSelectedPart(p)}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]} numberOfLines={1}>
                    {p.name} ({p.sku})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <Text style={styles.label}>Qty *</Text>
          <TextInput style={styles.input} keyboardType="number-pad" value={qty} onChangeText={(v) => setQty(v.replace(/\D/g, ''))} />

          <Text style={styles.label}>Disposition</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm }}>
            {DISPOSITIONS.map((d) => {
              const active = disposition === d;
              return (
                <TouchableOpacity
                  key={d}
                  style={[styles.chip, active && { backgroundColor: COLORS.navy, borderColor: COLORS.navy }]}
                  onPress={() => setDisposition(d)}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]} allowFontScaling={false}>
                    {d}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <Text style={styles.label}>Reason *</Text>
          <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="e.g. Defective piece, wrong size" placeholderTextColor={COLORS.textMuted} />

          {isOwner ? (
            <View style={styles.overrideBox}>
              <View style={styles.switchRow}>
                <Text style={styles.overrideTitle}>Owner Override (Expired Window)</Text>
                <Switch
                  value={overrideByOwner}
                  onValueChange={setOverrideByOwner}
                  trackColor={{ false: COLORS.borderStrong, true: COLORS.warning }}
                />
              </View>
              {overrideByOwner ? (
                <TextInput
                  style={[styles.input, { marginBottom: 0 }]}
                  value={overrideReason}
                  onChangeText={setOverrideReason}
                  placeholder="Override reason (mandatory if expired)"
                  placeholderTextColor={COLORS.textMuted}
                />
              ) : null}
            </View>
          ) : (
            <Text style={styles.note}>Returns past the shop return window require Owner override.</Text>
          )}

          <AnimatedPressable style={styles.submitBtn} onPress={handleSubmit} disabled={saving}>
            {saving ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.white} />
                <Text style={styles.submitText}>Submit Return</Text>
              </>
            )}
          </AnimatedPressable>
        </View>

        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="list-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Recent Spare Part Returns ({returns.length})</Text>
          </View>
          {loading ? (
            <ActivityIndicator color={COLORS.teal} />
          ) : returns.length === 0 ? (
            <Text style={styles.muted}>No spare part returns recorded yet.</Text>
          ) : (
            returns.map((r, i) => (
              <View key={r.id} style={[styles.retRow, i === returns.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.retTitle} numberOfLines={1}>
                    {r.reason}
                  </Text>
                  <Text style={styles.muted}>
                    {r.customer_mobile} • {formatShortDate(r.return_date)}
                    {r.override_by_owner ? ' • Owner Override' : ''}
                  </Text>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm, gap: SPACING.md },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  secTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  warnBox: { flexDirection: 'row', gap: 6, alignItems: 'center', backgroundColor: COLORS.warningBg, borderWidth: 1, borderColor: COLORS.warningBorder, borderRadius: RADIUS.md, padding: SPACING.sm + 2, marginBottom: SPACING.sm },
  warnText: { flex: 1, fontSize: 12, fontWeight: '700', color: COLORS.warningText },
  label: { fontSize: 11.5, fontWeight: '700', color: COLORS.navy, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 44,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  chip: { paddingHorizontal: SPACING.md, minHeight: 36, borderRadius: RADIUS.pill, backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', marginRight: SPACING.sm },
  chipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.navyMid },
  overrideBox: { backgroundColor: COLORS.warningBg, borderWidth: 1, borderColor: COLORS.warningBorder, borderRadius: RADIUS.md, padding: SPACING.sm + 2, marginBottom: SPACING.sm, gap: 6 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  overrideTitle: { fontSize: 12, fontWeight: '800', color: COLORS.warningText },
  note: { fontSize: 11.5, color: COLORS.textMuted, marginBottom: SPACING.sm, fontStyle: 'italic' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.teal, minHeight: SPACING.touchLg, borderRadius: RADIUS.md, marginTop: SPACING.xs },
  submitText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
  retRow: { paddingVertical: SPACING.sm + 2, borderBottomWidth: 1, borderBottomColor: COLORS.canvas },
  retTitle: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  muted: { fontSize: 11.5, color: COLORS.textSecondary },
});
