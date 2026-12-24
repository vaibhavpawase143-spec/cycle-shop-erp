import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  approveStocktake,
  createStocktake,
  getRecentStocktakes,
  isPlanLockedError,
  listSpareParts,
  rejectStocktake,
  saveRecentStocktake,
  submitStocktake,
} from '../../api/spareParts';
import SparePartsLockedCard from '../SparePartsLockedCard';
import StatusBadge from '../StatusBadge';
import { showToast } from '../Toast';
import { AnimatedPressable, FadeInView } from '../AnimatedUI';
import { COLORS, RADIUS, SHADOW, SPACING } from '../../theme';

export default function SparePartsStocktakePanel({ isOwner = false }) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [parts, setParts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [planLocked, setPlanLocked] = useState(null);

  const [selectedPart, setSelectedPart] = useState(null);
  const [countQty, setCountQty] = useState('');
  const [reason, setReason] = useState('');
  const [stocktakeIdInput, setStocktakeIdInput] = useState('');
  const [recentList, setRecentList] = useState([]);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async (q = search) => {
    try {
      setPlanLocked(null);
      const [rows, rec] = await Promise.all([listSpareParts(q), getRecentStocktakes()]);
      setParts(rows);
      setRecentList(rec);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else showToast(err.friendlyMessage || 'Could not load spare parts', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search]);

  useEffect(() => {
    loadAll('');
  }, []);

  const variance = selectedPart && countQty !== '' ? Number(countQty) - Number(selectedPart.stock_qty || 0) : 0;

  const handleCreateAndSubmit = async () => {
    if (!selectedPart) {
      Alert.alert('Select Part', 'Tap a spare part from the list first.');
      return;
    }
    const parsedQty = Number(countQty);
    if (countQty === '' || !Number.isInteger(parsedQty) || parsedQty < 0) {
      Alert.alert('Invalid Count', 'Enter a non-negative integer physical count.');
      return;
    }
    if (variance !== 0 && !reason.trim()) {
      Alert.alert('Reason Required', `Variance is ${variance > 0 ? '+' : ''}${variance}. Please enter a reason.`);
      return;
    }

    setBusy(true);
    try {
      let activeId = stocktakeIdInput.trim();
      if (!activeId) {
        const created = await createStocktake();
        activeId = created?.id || '';
        setStocktakeIdInput(activeId);
      }
      await submitStocktake(activeId, [
        {
          spare_part_id: selectedPart.id,
          first_count_qty: parsedQty,
          reason: reason.trim() || undefined,
        },
      ]);
      const updatedRecent = await saveRecentStocktake({
        id: activeId,
        sku: selectedPart.sku,
        part_name: selectedPart.name,
        variance,
        status: 'PENDING_APPROVAL',
        at: new Date().toISOString(),
      });
      setRecentList(updatedRecent);
      setCountQty('');
      setReason('');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(`Stocktake submitted (${activeId.slice(0, 8)})`, 'success');
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else Alert.alert('Stocktake Error', err.friendlyMessage || 'Could not submit count.');
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerDecision = async (stId, action) => {
    if (!isOwner || !stId) return;
    setBusy(true);
    try {
      if (action === 'approve') {
        await approveStocktake(stId);
        await saveRecentStocktake({
          ...(recentList.find((r) => r.id === stId) || { id: stId }),
          status: 'APPROVED',
          at: new Date().toISOString(),
        });
        showToast(`Approved ${stId.slice(0, 8)} • Stock updated`, 'success');
      } else {
        await rejectStocktake(stId);
        await saveRecentStocktake({
          ...(recentList.find((r) => r.id === stId) || { id: stId }),
          status: 'REJECTED',
          at: new Date().toISOString(),
        });
        showToast(`Rejected ${stId.slice(0, 8)}`, 'info');
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (stocktakeIdInput.trim() === stId) setStocktakeIdInput('');
      await loadAll(search);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else Alert.alert('Action Failed', err.friendlyMessage || 'Could not update stocktake.');
    } finally {
      setBusy(false);
    }
  };

  if (planLocked) {
    return <SparePartsLockedCard currentPlan={planLocked.currentPlan} message={planLocked.message} />;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(search); }} tintColor={COLORS.teal} />}
        contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="clipboard-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>1. Select Spare Part to Count</Text>
          </View>
          <View style={styles.searchWrap}>
            <Ionicons name="search-outline" size={17} color={COLORS.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                loadAll(v);
              }}
              placeholder="Search SKU or part name..."
              placeholderTextColor={COLORS.textMuted}
            />
          </View>

          {loading ? (
            <ActivityIndicator color={COLORS.teal} style={{ marginVertical: SPACING.md }} />
          ) : (
            <ScrollView style={{ maxHeight: 170, marginTop: SPACING.sm }} nestedScrollEnabled>
              {parts.map((p) => {
                const active = selectedPart?.id === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.partRow, active && styles.partRowActive]}
                    onPress={() => {
                      setSelectedPart(p);
                      setCountQty(String(p.stock_qty ?? 0));
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.partName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={styles.muted}>
                        {p.sku} • System Qty: {p.stock_qty} PC
                      </Text>
                    </View>
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={active ? COLORS.teal : COLORS.textMuted}
                    />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>

        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="calculator-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>2. Submit Physical Count</Text>
          </View>
          {selectedPart ? (
            <View style={styles.selBox}>
              <Text style={styles.selTitle}>{selectedPart.name}</Text>
              <Text style={styles.muted}>System Qty: {selectedPart.stock_qty} PC</Text>
            </View>
          ) : null}

          <Text style={styles.label}>Physical Count Qty (Base PC) *</Text>
          <TextInput
            style={styles.input}
            keyboardType="number-pad"
            value={countQty}
            onChangeText={(v) => setCountQty(v.replace(/\D/g, ''))}
            placeholder="Enter counted qty"
            placeholderTextColor={COLORS.textMuted}
          />

          {selectedPart && countQty !== '' ? (
            <View style={[styles.varPill, variance === 0 ? styles.varOk : styles.varWarn]}>
              <Text style={[styles.varText, variance === 0 ? { color: COLORS.successText } : { color: COLORS.warningText }]}>
                Variance: {variance > 0 ? `+${variance}` : variance} PC
              </Text>
            </View>
          ) : null}

          <Text style={styles.label}>Reason {variance !== 0 ? '(Mandatory)' : '(Optional)'}</Text>
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder="e.g. Damaged piece, counting fix"
            placeholderTextColor={COLORS.textMuted}
          />

          <Text style={styles.label}>Existing Stocktake ID (Optional — leave blank to create new)</Text>
          <TextInput
            style={styles.input}
            value={stocktakeIdInput}
            onChangeText={setStocktakeIdInput}
            placeholder="UUID (optional)"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
          />

          <AnimatedPressable style={styles.submitBtn} onPress={handleCreateAndSubmit} disabled={busy}>
            {busy ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Ionicons name="send-outline" size={17} color={COLORS.white} />
                <Text style={styles.submitText}>Submit Stocktake Count</Text>
              </>
            )}
          </AnimatedPressable>
        </View>

        <FadeInView duration={200} style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="time-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Recent Stocktakes on This Device</Text>
          </View>
          <Text style={styles.noteText}>
            Note: List API (`GET /api/spare-parts/stocktakes`) is not yet live on server; showing IDs created/submitted on this phone.
          </Text>
          {recentList.length === 0 ? (
            <Text style={[styles.muted, { marginTop: SPACING.sm }]}>No stocktakes submitted from this device yet.</Text>
          ) : (
            recentList.map((st) => (
              <View key={st.id} style={styles.stRow}>
                <View style={styles.stTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.partName} numberOfLines={1}>
                      {st.part_name || st.sku || 'Stocktake'}
                    </Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      ID: {st.id.slice(0, 8)}... {st.variance !== undefined ? `• Var: ${st.variance > 0 ? `+${st.variance}` : st.variance}` : ''}
                    </Text>
                  </View>
                  <StatusBadge status={st.status === 'PENDING_APPROVAL' ? 'PENDING' : st.status} />
                </View>

                {isOwner && st.status === 'PENDING_APPROVAL' ? (
                  <View style={styles.decisionRow}>
                    <AnimatedPressable
                      containerStyle={{ flex: 1 }}
                      style={[styles.decBtn, { backgroundColor: COLORS.success }]}
                      onPress={() => handleOwnerDecision(st.id, 'approve')}
                      disabled={busy}
                    >
                      <Ionicons name="checkmark-outline" size={16} color={COLORS.white} />
                      <Text style={styles.decText}>Approve</Text>
                    </AnimatedPressable>
                    <AnimatedPressable
                      containerStyle={{ flex: 1 }}
                      style={[styles.decBtn, { backgroundColor: COLORS.danger }]}
                      onPress={() => handleOwnerDecision(st.id, 'reject')}
                      disabled={busy}
                    >
                      <Ionicons name="close-outline" size={16} color={COLORS.white} />
                      <Text style={styles.decText}>Reject</Text>
                    </AnimatedPressable>
                  </View>
                ) : null}
              </View>
            ))
          )}
        </FadeInView>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm, gap: SPACING.md },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  secTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 44,
    backgroundColor: COLORS.surfaceAlt,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm + 2, borderBottomWidth: 1, borderBottomColor: COLORS.canvas },
  partRowActive: { backgroundColor: COLORS.tealSoft, paddingHorizontal: SPACING.sm, borderRadius: RADIUS.md },
  partName: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  muted: { fontSize: 11.5, color: COLORS.textSecondary },
  noteText: { fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic', marginBottom: SPACING.sm },
  selBox: { backgroundColor: COLORS.tealSoft, borderWidth: 1, borderColor: COLORS.tealBorder, borderRadius: RADIUS.md, padding: SPACING.sm + 2, marginBottom: SPACING.sm },
  selTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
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
  varPill: { alignSelf: 'flex-start', paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.pill, borderWidth: 1, marginBottom: SPACING.sm },
  varOk: { backgroundColor: COLORS.successBg, borderColor: COLORS.successBorder },
  varWarn: { backgroundColor: COLORS.warningBg, borderColor: COLORS.warningBorder },
  varText: { fontSize: 12, fontWeight: '800' },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.teal, minHeight: SPACING.touchLg, borderRadius: RADIUS.md, marginTop: SPACING.xs },
  submitText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  stRow: { paddingVertical: SPACING.sm + 2, borderTopWidth: 1, borderTopColor: COLORS.canvas, gap: SPACING.sm },
  stTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  decisionRow: { flexDirection: 'row', gap: SPACING.sm },
  decBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 38, borderRadius: RADIUS.md },
  decText: { color: COLORS.white, fontSize: 12.5, fontWeight: '800' },
});
