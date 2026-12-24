import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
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
  createSparePart,
  isPlanLockedError,
  listSpareParts,
  splitSparePartPair,
} from '../../api/spareParts';
import { formatINR } from '../../utils/format';
import SparePartsLockedCard from '../SparePartsLockedCard';
import { showToast } from '../Toast';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard } from '../AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../theme';

export default function SparePartsStockPanel({ isOwner = false, onOpenStocktake }) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [planLocked, setPlanLocked] = useState(null);
  const [splittingId, setSplittingId] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    alias: '',
    unit_code: 'PC',
    allow_pair_split: true,
    purchase_price: '',
    selling_price: '',
    stock_qty: '',
  });

  const loadParts = useCallback(async (q = search) => {
    try {
      setPlanLocked(null);
      const rows = await listSpareParts(q);
      setItems(rows);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) {
        setPlanLocked(locked);
      } else {
        showToast(err.friendlyMessage || 'Could not load spare parts', 'error');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [search]);

  useEffect(() => {
    loadParts('');
  }, []);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadParts(search);
  };

  const handleSplitPair = async (part) => {
    Alert.alert(
      'Split 1 PC from Pair',
      `Issue 1 PC from "${part.name}" (${part.sku})?\nCurrent stock: ${part.stock_qty} base PC.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Split 1 PC',
          onPress: async () => {
            setSplittingId(part.id);
            try {
              const out = await splitSparePartPair(part.id, {
                qty: 1,
                unit_mode: 'PC',
                reason: 'Mobile counter 1-PC pair split',
              });
              await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
              showToast(`Split 1 PC • Remaining: ${out?.part?.stock_qty ?? ''}`, 'success');
              await loadParts(search);
            } catch (err) {
              const locked = isPlanLockedError(err);
              if (locked.locked) setPlanLocked(locked);
              else showToast(err.friendlyMessage || 'Pair split failed', 'error');
            } finally {
              setSplittingId('');
            }
          },
        },
      ]
    );
  };

  const handleCreatePart = async () => {
    if (!isOwner) return;
    if (!form.sku.trim() || !form.name.trim()) {
      Alert.alert('Required', 'SKU and Part Name are required.');
      return;
    }
    const qty = Number(form.stock_qty || 0);
    if (!Number.isInteger(qty) || qty < 0) {
      Alert.alert('Invalid Qty', 'Base Stock Qty must be a non-negative integer.');
      return;
    }
    setSaving(true);
    try {
      await createSparePart({
        sku: form.sku.trim(),
        name: form.name.trim(),
        alias: form.alias.trim() || undefined,
        unit_code: form.unit_code,
        allow_pair_split: form.unit_code === 'PR' ? form.allow_pair_split : false,
        purchase_price: Number(form.purchase_price || 0),
        selling_price: Number(form.selling_price || 0),
        stock_qty: qty,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setAddOpen(false);
      setForm({
        sku: '',
        name: '',
        alias: '',
        unit_code: 'PC',
        allow_pair_split: true,
        purchase_price: '',
        selling_price: '',
        stock_qty: '',
      });
      showToast('Spare part added', 'success');
      await loadParts(search);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else Alert.alert('Add Part Failed', err.friendlyMessage || 'Could not add spare part.');
    } finally {
      setSaving(false);
    }
  };

  if (planLocked) {
    return <SparePartsLockedCard currentPlan={planLocked.currentPlan} message={planLocked.message} />;
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.controls}>
        <View style={styles.searchRow}>
          <View style={[styles.searchWrap, SHADOW]}>
            <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              onSubmitEditing={() => loadParts(search)}
              returnKeyType="search"
              placeholder="Search SKU, name, alias..."
              placeholderTextColor={COLORS.textMuted}
            />
            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setSearch('');
                  loadParts('');
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <AnimatedPressable style={[styles.findBtn, SHADOW]} onPress={() => loadParts(search)}>
            <Ionicons name="search-outline" size={18} color={COLORS.white} />
          </AnimatedPressable>
        </View>

        <View style={styles.metaBar}>
          <Text style={styles.countText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {items.length} spare part(s)
          </Text>
          <View style={styles.metaActions}>
            {onOpenStocktake ? (
              <TouchableOpacity style={styles.stChip} onPress={onOpenStocktake}>
                <Ionicons name="clipboard-outline" size={14} color={COLORS.navy} />
                <Text style={styles.stChipText} allowFontScaling={false}>
                  Stocktake
                </Text>
              </TouchableOpacity>
            ) : null}
            {isOwner ? (
              <TouchableOpacity style={styles.addChip} onPress={() => setAddOpen(true)}>
                <Ionicons name="add-circle-outline" size={14} color={COLORS.white} />
                <Text style={styles.addChipText} allowFontScaling={false}>
                  Add Part
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
          contentContainerStyle={{
            paddingHorizontal: SPACING.screenH,
            paddingBottom: Math.max(insets.bottom + 84, 96),
          }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item, index }) => {
            const isPair = String(item.unit_code || '').toUpperCase() === 'PR';
            const canSplit = isPair && Boolean(item.allow_pair_split);
            const isLow = Number(item.stock_qty || 0) <= 2;
            return (
              <FadeInView delay={Math.min(index * 20, 140)} duration={200}>
                <View style={[styles.card, SHADOW]}>
                  <View style={styles.topRow}>
                    <View style={[styles.iconBox, { backgroundColor: isPair ? COLORS.purpleBg : COLORS.tealSoft }]}>
                      <Ionicons
                        name={isPair ? 'git-branch-outline' : 'construct-outline'}
                        size={19}
                        color={isPair ? COLORS.purple : COLORS.teal}
                      />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.name} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {item.name}
                      </Text>
                      <Text style={styles.sku} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                        {item.sku}{item.alias ? ` • ${item.alias}` : ''}
                      </Text>
                    </View>
                    <View style={[styles.unitBadge, isPair ? styles.unitPr : styles.unitPc]}>
                      <Text style={[styles.unitBadgeText, isPair && { color: COLORS.purple }]} allowFontScaling={false}>
                        {item.unit_code}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.infoRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.label}>Selling</Text>
                      <Text style={styles.price}>{formatINR(item.selling_price)}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.label}>Base Stock</Text>
                      <Text style={[styles.price, isLow && { color: COLORS.danger }]}>
                        {item.stock_qty} PC
                      </Text>
                    </View>
                    {isOwner && item.purchase_price !== undefined ? (
                      <View style={{ flex: 1.2, minWidth: 0, alignItems: 'flex-end' }}>
                        <Text style={styles.label}>Cost / Margin</Text>
                        <Text style={styles.costText} numberOfLines={1}>
                          {formatINR(item.purchase_price)} / {formatINR(item.margin)}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {canSplit ? (
                    <AnimatedPressable
                      style={styles.splitBtn}
                      onPress={() => handleSplitPair(item)}
                      disabled={splittingId === item.id}
                    >
                      {splittingId === item.id ? (
                        <ActivityIndicator size="small" color={COLORS.purple} />
                      ) : (
                        <>
                          <Ionicons name="cut-outline" size={16} color={COLORS.purple} />
                          <Text style={styles.splitBtnText} allowFontScaling={false}>
                            Split &amp; Issue 1 PC
                          </Text>
                        </>
                      )}
                    </AnimatedPressable>
                  ) : null}
                </View>
              </FadeInView>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon="construct-outline"
              title="No spare parts found"
              subtitle={isOwner ? 'Add a spare part or create a GRN to build your counter inventory.' : 'Ask Owner to add spare parts.'}
              actionLabel={isOwner ? 'Add Spare Part' : undefined}
              onAction={isOwner ? () => setAddOpen(true) : undefined}
            />
          }
        />
      )}

      {/* Owner Add Part Modal */}
      {isOwner ? (
        <Modal visible={addOpen} transparent animationType="slide" onRequestClose={() => setAddOpen(false)}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
            <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 18, 22) }]}>
              <View style={styles.sheetHandle} />
              <View style={styles.modalHead}>
                <Text style={styles.modalTitle}>Add Spare Part (Owner)</Text>
                <TouchableOpacity onPress={() => setAddOpen(false)} style={styles.closeBtn}>
                  <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text style={styles.inputLbl}>SKU *</Text>
                <TextInput style={styles.input} value={form.sku} onChangeText={(v) => setForm({ ...form, sku: v })} placeholder="SP-PED-01" placeholderTextColor={COLORS.textMuted} autoCapitalize="characters" />

                <Text style={styles.inputLbl}>Part Name *</Text>
                <TextInput style={styles.input} value={form.name} onChangeText={(v) => setForm({ ...form, name: v })} placeholder="Alloy Pedal Pair" placeholderTextColor={COLORS.textMuted} />

                <Text style={styles.inputLbl}>Alias / Short Name</Text>
                <TextInput style={styles.input} value={form.alias} onChangeText={(v) => setForm({ ...form, alias: v })} placeholder="Optional" placeholderTextColor={COLORS.textMuted} />

                <Text style={styles.inputLbl}>Unit Type</Text>
                <View style={styles.unitRow}>
                  {['PC', 'PR'].map((u) => {
                    const active = form.unit_code === u;
                    return (
                      <TouchableOpacity
                        key={u}
                        style={[styles.unitOpt, active && styles.unitOptActive]}
                        onPress={() => setForm({ ...form, unit_code: u })}
                      >
                        <Text style={[styles.unitOptText, active && { color: COLORS.white }]} allowFontScaling={false}>
                          {u === 'PC' ? 'PC (Single)' : 'PR (Pair = 2 PC)'}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {form.unit_code === 'PR' ? (
                  <View style={styles.switchRow}>
                    <Text style={styles.inputLbl}>Allow Split to Single PC</Text>
                    <Switch
                      value={form.allow_pair_split}
                      onValueChange={(v) => setForm({ ...form, allow_pair_split: v })}
                      trackColor={{ false: COLORS.borderStrong, true: COLORS.teal }}
                    />
                  </View>
                ) : null}

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>Purchase Price (INR)</Text>
                    <TextInput style={styles.input} keyboardType="numeric" value={form.purchase_price} onChangeText={(v) => setForm({ ...form, purchase_price: v })} placeholder="0" placeholderTextColor={COLORS.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>Selling Price (INR)</Text>
                    <TextInput style={styles.input} keyboardType="numeric" value={form.selling_price} onChangeText={(v) => setForm({ ...form, selling_price: v })} placeholder="0" placeholderTextColor={COLORS.textMuted} />
                  </View>
                </View>

                <Text style={styles.inputLbl}>Opening Stock Qty (Base PC)</Text>
                <TextInput style={styles.input} keyboardType="number-pad" value={form.stock_qty} onChangeText={(v) => setForm({ ...form, stock_qty: v.replace(/\D/g, '') })} placeholder="0" placeholderTextColor={COLORS.textMuted} />
              </ScrollView>

              <AnimatedPressable style={styles.saveBtn} onPress={handleCreatePart} disabled={saving}>
                {saving ? (
                  <ActivityIndicator color={COLORS.white} />
                ) : (
                  <>
                    <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.white} />
                    <Text style={styles.saveBtnText}>Save Spare Part</Text>
                  </>
                )}
              </AnimatedPressable>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  controls: { paddingHorizontal: SPACING.screenH, paddingBottom: SPACING.sm, gap: SPACING.sm },
  searchRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center' },
  searchWrap: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    height: SPACING.touchLg,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  findBtn: {
    backgroundColor: COLORS.teal,
    width: SPACING.touchLg,
    height: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  countText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  metaActions: { flexDirection: 'row', gap: SPACING.sm },
  stChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    minHeight: 34,
    borderRadius: RADIUS.pill,
  },
  stChipText: { fontSize: 11.5, fontWeight: '700', color: COLORS.navy },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.md,
    minHeight: 34,
    borderRadius: RADIUS.pill,
  },
  addChipText: { fontSize: 11.5, fontWeight: '800', color: COLORS.white },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    marginBottom: SPACING.sm + 2,
    gap: SPACING.sm,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm + 2 },
  iconBox: { width: 38, height: 38, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  name: { fontSize: 14, fontWeight: '800', color: COLORS.navy },
  sku: { fontSize: 11.5, fontWeight: '600', color: COLORS.textSecondary, marginTop: 1 },
  unitBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.pill, borderWidth: 1 },
  unitPc: { backgroundColor: COLORS.infoBg, borderColor: COLORS.infoBorder },
  unitPr: { backgroundColor: COLORS.purpleBg, borderColor: COLORS.purpleBorder },
  unitBadgeText: { fontSize: 10, fontWeight: '800', color: COLORS.info },
  infoRow: { flexDirection: 'row', alignItems: 'flex-end', borderTopWidth: 1, borderTopColor: COLORS.canvas, paddingTop: SPACING.sm },
  label: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  price: { fontSize: 15, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'], marginTop: 1 },
  costText: { fontSize: 11.5, fontWeight: '700', color: COLORS.successText, fontVariant: ['tabular-nums'], marginTop: 2 },
  splitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.purpleBg,
    borderWidth: 1,
    borderColor: COLORS.purpleBorder,
    borderRadius: RADIUS.md,
    minHeight: 38,
  },
  splitBtnText: { fontSize: 12.5, fontWeight: '800', color: COLORS.purple },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(9, 28, 47, 0.58)', justifyContent: 'flex-end' },
  modalCard: { backgroundColor: COLORS.card, borderTopLeftRadius: RADIUS.xxl, borderTopRightRadius: RADIUS.xxl, paddingHorizontal: SPACING.xl, paddingTop: SPACING.md },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: COLORS.borderStrong, alignSelf: 'center', marginBottom: SPACING.md },
  modalHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md },
  modalTitle: { fontSize: 17, fontWeight: '800', color: COLORS.navy },
  closeBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.canvas, alignItems: 'center', justifyContent: 'center' },
  inputLbl: { fontSize: 11.5, fontWeight: '700', color: COLORS.navy, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 44,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm + 2,
  },
  unitRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm + 2 },
  unitOpt: { flex: 1, minHeight: 40, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.canvas, alignItems: 'center', justifyContent: 'center' },
  unitOptActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  unitOptText: { fontSize: 12, fontWeight: '700', color: COLORS.navyMid },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm + 2 },
  twoCol: { flexDirection: 'row', gap: SPACING.sm },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.teal,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    marginTop: SPACING.sm,
  },
  saveBtnText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
});
