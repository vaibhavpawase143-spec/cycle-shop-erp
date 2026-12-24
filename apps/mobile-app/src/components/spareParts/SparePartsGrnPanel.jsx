import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import {
  createSparePartGrn,
  getSparePartGrn,
  isPlanLockedError,
  listSparePartGrns,
  listSpareParts,
  listSuppliersByScope,
} from '../../api/spareParts';
import { formatINR, formatShortDate } from '../../utils/format';
import SparePartsLockedCard from '../SparePartsLockedCard';
import StatusBadge from '../StatusBadge';
import { showToast } from '../Toast';
import { AnimatedPressable } from '../AnimatedUI';
import { COLORS, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../theme';

const SCOPES = ['ALL', 'SPARE_PARTS', 'CYCLE', 'BOTH'];
const GST_MODES = ['REGULAR', 'COMPOSITION', 'NON_GST'];

export default function SparePartsGrnPanel({ isOwner = false }) {
  const insets = useSafeAreaInsets();
  const [scopeFilter, setScopeFilter] = useState('SPARE_PARTS');
  const [suppliers, setSuppliers] = useState([]);
  const [selectedSupplier, setSelectedSupplier] = useState(null);
  const [parts, setParts] = useState([]);
  const [selectedPart, setSelectedPart] = useState(null);
  const [grns, setGrns] = useState([]);
  const [detailData, setDetailData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [planLocked, setPlanLocked] = useState(null);

  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [gstMode, setGstMode] = useState('REGULAR');
  const [unitCode, setUnitCode] = useState('PC');
  const [qty, setQty] = useState('1');
  const [freeQty, setFreeQty] = useState('0');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [gstRate, setGstRate] = useState('18');
  const [freightTotal, setFreightTotal] = useState('0');
  const [paidAmount, setPaidAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const loadSuppliers = useCallback(async (sc) => {
    try {
      const sups = await listSuppliersByScope(sc === 'ALL' ? '' : sc);
      setSuppliers(sups);
      if (sups.length > 0 && !sups.some((s) => s.id === selectedSupplier?.id)) {
        const eligible = sups.find((s) => ['SPARE_PARTS', 'BOTH'].includes(String(s.supply_scope || '').toUpperCase()));
        setSelectedSupplier(eligible || sups[0]);
      }
    } catch (err) {
      showToast(err.friendlyMessage || 'Could not load suppliers', 'error');
    }
  }, [selectedSupplier?.id]);

  const loadAll = useCallback(async () => {
    try {
      setPlanLocked(null);
      const [partRows, grnRows, supRows] = await Promise.all([
        listSpareParts(''),
        listSparePartGrns(),
        listSuppliersByScope(scopeFilter === 'ALL' ? '' : scopeFilter),
      ]);
      setParts(partRows);
      if (!selectedPart && partRows[0]) {
        setSelectedPart(partRows[0]);
        setUnitCode(partRows[0].unit_code || 'PC');
      }
      setGrns(grnRows);
      setSuppliers(supRows);
      if (!selectedSupplier && supRows[0]) {
        const eligible = supRows.find((s) => ['SPARE_PARTS', 'BOTH'].includes(String(s.supply_scope || '').toUpperCase()));
        setSelectedSupplier(eligible || supRows[0]);
      }
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else showToast(err.friendlyMessage || 'Could not load GRN data', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [scopeFilter, selectedPart, selectedSupplier]);

  useEffect(() => {
    loadAll();
  }, []);

  const handleScopeChange = async (sc) => {
    setScopeFilter(sc);
    await loadSuppliers(sc);
  };

  const handleCreateGrn = async () => {
    if (!isOwner) return;
    if (!selectedSupplier) {
      Alert.alert('Select Supplier', 'Choose a supplier enabled for SPARE_PARTS or BOTH.');
      return;
    }
    const supScope = String(selectedSupplier.supply_scope || 'CYCLE').toUpperCase();
    if (!['SPARE_PARTS', 'BOTH'].includes(supScope)) {
      Alert.alert('Supplier Scope Mismatch', `${selectedSupplier.name} is scoped as ${supScope}. Only SPARE_PARTS or BOTH suppliers can be used for GRN.`);
      return;
    }
    if (!invoiceNumber.trim() || !selectedPart) {
      Alert.alert('Required', 'Supplier invoice number and spare part are required.');
      return;
    }
    const qNum = Number(qty || 0);
    const fNum = Number(freeQty || 0);
    if (!Number.isInteger(qNum) || qNum <= 0 || !Number.isInteger(fNum) || fNum < 0) {
      Alert.alert('Invalid Qty', 'Qty must be a positive integer and Free Qty non-negative.');
      return;
    }

    setSaving(true);
    try {
      const out = await createSparePartGrn({
        supplier_id: selectedSupplier.id,
        invoice_number: invoiceNumber.trim(),
        gst_mode: gstMode,
        freight_total: Number(freightTotal || 0),
        paid_amount: Number(paidAmount || 0),
        notes: notes.trim() || undefined,
        items: [
          {
            spare_part_id: selectedPart.id,
            unit_code: unitCode,
            qty: qNum,
            free_qty: fNum,
            purchase_price: Number(purchasePrice || 0),
            gst_rate: gstMode === 'NON_GST' ? 0 : Number(gstRate || 0),
          },
        ],
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setInvoiceNumber('');
      setQty('1');
      setFreeQty('0');
      setNotes('');
      showToast(`GRN ${out?.grn?.grn_no || ''} saved`, 'success');
      await loadAll();
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else Alert.alert('GRN Failed', err.friendlyMessage || 'Could not create GRN.');
    } finally {
      setSaving(false);
    }
  };

  const openGrnDetail = async (id) => {
    try {
      const data = await getSparePartGrn(id);
      setDetailData(data);
    } catch (err) {
      showToast(err.friendlyMessage || 'Could not load GRN detail', 'error');
    }
  };

  if (planLocked) {
    return <SparePartsLockedCard currentPlan={planLocked.currentPlan} message={planLocked.message} />;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); loadAll(); }} tintColor={COLORS.teal} />}
        contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="business-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Suppliers (Filter by supply_scope)</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm }}>
            {SCOPES.map((sc) => {
              const active = scopeFilter === sc;
              return (
                <TouchableOpacity
                  key={sc}
                  style={[styles.chip, active && { backgroundColor: COLORS.navy, borderColor: COLORS.navy }]}
                  onPress={() => handleScopeChange(sc)}
                >
                  <Text style={[styles.chipText, active && { color: COLORS.white }]} allowFontScaling={false}>
                    {sc}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {suppliers.length === 0 ? (
            <Text style={styles.muted}>No suppliers found for scope {scopeFilter}.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {suppliers.map((s) => {
                const active = selectedSupplier?.id === s.id;
                const sc = String(s.supply_scope || 'CYCLE').toUpperCase();
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.supCard, active && styles.supCardActive]}
                    onPress={() => setSelectedSupplier(s)}
                  >
                    <Text style={[styles.supName, active && { color: COLORS.white }]} numberOfLines={1}>
                      {s.name}
                    </Text>
                    <Text style={[styles.supScope, active && { color: COLORS.tealLight }]}>
                      {sc}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </View>

        {isOwner ? (
          <View style={[styles.card, SHADOW]}>
            <View style={styles.secHead}>
              <Ionicons name="add-circle-outline" size={17} color={COLORS.teal} />
              <Text style={styles.secTitle}>Create Spare Parts GRN (Owner Only)</Text>
            </View>

            <Text style={styles.label}>Supplier Invoice No. *</Text>
            <TextInput style={styles.input} value={invoiceNumber} onChangeText={setInvoiceNumber} placeholder="SUP-INV-001" placeholderTextColor={COLORS.textMuted} />

            <Text style={styles.label}>GST Mode</Text>
            <View style={styles.modeRow}>
              {GST_MODES.map((m) => (
                <TouchableOpacity
                  key={m}
                  style={[styles.modeOpt, gstMode === m && styles.modeOptActive]}
                  onPress={() => setGstMode(m)}
                >
                  <Text style={[styles.modeText, gstMode === m && { color: COLORS.white }]} allowFontScaling={false}>
                    {m}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.label}>Select Spare Part *</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: SPACING.sm }}>
              {parts.map((p) => {
                const active = selectedPart?.id === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => {
                      setSelectedPart(p);
                      setUnitCode(p.unit_code || 'PC');
                    }}
                  >
                    <Text style={[styles.chipText, active && { color: COLORS.white }]}>
                      {p.name} ({p.unit_code})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Qty *</Text>
                <TextInput style={styles.input} keyboardType="number-pad" value={qty} onChangeText={(v) => setQty(v.replace(/\D/g, ''))} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Free Qty</Text>
                <TextInput style={styles.input} keyboardType="number-pad" value={freeQty} onChangeText={(v) => setFreeQty(v.replace(/\D/g, ''))} />
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Purchase Rate (INR)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={purchasePrice} onChangeText={setPurchasePrice} placeholder="0" placeholderTextColor={COLORS.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>GST %</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={gstRate} onChangeText={setGstRate} editable={gstMode !== 'NON_GST'} />
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Freight (INR)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={freightTotal} onChangeText={setFreightTotal} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label}>Paid Amount (INR)</Text>
                <TextInput style={styles.input} keyboardType="numeric" value={paidAmount} onChangeText={setPaidAmount} />
              </View>
            </View>

            <Text style={styles.label}>Notes</Text>
            <TextInput style={styles.input} value={notes} onChangeText={setNotes} placeholder="Optional remarks" placeholderTextColor={COLORS.textMuted} />

            <AnimatedPressable style={styles.saveBtn} onPress={handleCreateGrn} disabled={saving}>
              {saving ? (
                <ActivityIndicator color={COLORS.white} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.white} />
                  <Text style={styles.saveText}>Post Spare Parts GRN</Text>
                </>
              )}
            </AnimatedPressable>
          </View>
        ) : null}

        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="document-text-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Recent GRNs ({grns.length})</Text>
          </View>
          {loading ? (
            <ActivityIndicator color={COLORS.teal} />
          ) : grns.length === 0 ? (
            <Text style={styles.muted}>No spare part GRNs recorded yet.</Text>
          ) : (
            grns.map((g, i) => (
              <TouchableOpacity
                key={g.id}
                style={[styles.grnRow, i === grns.length - 1 && { borderBottomWidth: 0 }]}
                onPress={() => openGrnDetail(g.id)}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.grnNo} numberOfLines={1}>
                    {g.grn_no} • {g.invoice_number}
                  </Text>
                  <Text style={styles.muted} numberOfLines={1}>
                    {g.supplier_name || 'Supplier'} • {formatShortDate(g.received_date)}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 3 }}>
                  {isOwner && g.total_amount !== undefined ? (
                    <Text style={styles.grnAmt}>{formatINR(g.total_amount)}</Text>
                  ) : null}
                  <StatusBadge status={g.payment_status} />
                </View>
              </TouchableOpacity>
            ))
          )}
        </View>
      </ScrollView>

      {/* GRN Detail Modal */}
      <Modal visible={Boolean(detailData)} transparent animationType="slide" onRequestClose={() => setDetailData(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 18, 22) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>{detailData?.grn?.grn_no}</Text>
                <Text style={styles.muted}>
                  {detailData?.grn?.supplier_name} • Inv: {detailData?.grn?.invoice_number}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setDetailData(null)} style={styles.closeBtn}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 320 }}>
              {(detailData?.items || []).map((it) => (
                <View key={it.id} style={styles.detailItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.grnNo}>{it.name} ({it.sku})</Text>
                    <Text style={styles.muted}>
                      Qty: {it.qty} {it.unit_code}{it.free_qty > 0 ? ` + ${it.free_qty} free` : ''} • GST {it.gst_rate}%
                    </Text>
                  </View>
                  {isOwner && it.line_total !== undefined ? (
                    <Text style={styles.grnAmt}>{formatINR(it.line_total)}</Text>
                  ) : null}
                </View>
              ))}
              {isOwner && detailData?.grn?.total_amount !== undefined ? (
                <View style={styles.totBox}>
                  <Text style={styles.muted}>Subtotal: {formatINR(detailData.grn.subtotal)} • GST: {formatINR(detailData.grn.gst_total)} • Freight: {formatINR(detailData.grn.freight_total)}</Text>
                  <Text style={styles.totBold}>Total: {formatINR(detailData.grn.total_amount)} | Paid: {formatINR(detailData.grn.paid_amount)}</Text>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm, gap: SPACING.md },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  secTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  chip: { paddingHorizontal: SPACING.md, minHeight: 36, borderRadius: RADIUS.pill, backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border, justifyContent: 'center', marginRight: SPACING.sm },
  chipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  chipText: { fontSize: 11.5, fontWeight: '800', color: COLORS.navyMid },
  supCard: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceAlt, marginRight: SPACING.sm, minWidth: 120 },
  supCardActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  supName: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy },
  supScope: { fontSize: 10, fontWeight: '700', color: COLORS.teal, marginTop: 2 },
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
  modeRow: { flexDirection: 'row', gap: 6, marginBottom: SPACING.sm },
  modeOpt: { flex: 1, minHeight: 36, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.canvas, alignItems: 'center', justifyContent: 'center' },
  modeOptActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  modeText: { fontSize: 10.5, fontWeight: '800', color: COLORS.navyMid },
  twoCol: { flexDirection: 'row', gap: SPACING.sm },
  saveBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.teal, minHeight: SPACING.touchLg, borderRadius: RADIUS.md, marginTop: SPACING.xs },
  saveText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
  grnRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, paddingVertical: SPACING.sm + 2, borderBottomWidth: 1, borderBottomColor: COLORS.canvas },
  grnNo: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
  grnAmt: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 11.5, color: COLORS.textSecondary },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(9, 28, 47, 0.58)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: COLORS.card, borderTopLeftRadius: RADIUS.xxl, borderTopRightRadius: RADIUS.xxl, paddingHorizontal: SPACING.xl, paddingTop: SPACING.md },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.borderStrong, alignSelf: 'center', marginBottom: SPACING.md },
  modalHead: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: SPACING.md },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.navy },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.canvas, alignItems: 'center', justifyContent: 'center' },
  detailItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.canvas, gap: SPACING.sm },
  totBox: { marginTop: SPACING.md, backgroundColor: COLORS.canvas, borderRadius: RADIUS.md, padding: SPACING.md, gap: 4 },
  totBold: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy },
});
