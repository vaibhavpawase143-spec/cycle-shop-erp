import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useRouter } from 'expo-router';
import {
  createSparePart,
  isPlanLockedError,
  listSpareParts,
  splitSparePartPair,
} from '../../api/spareParts';
import { setScanCallback } from '../../utils/scanBus';
import { formatINR } from '../../utils/format';
import SparePartsLockedCard from '../SparePartsLockedCard';
import { showToast } from '../Toast';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard } from '../AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../theme';

export default function SparePartsStockPanel({
  isOwner = false,
  onOpenStocktake,
  onSelectForBill,
  showEmployeeHeader = false,
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [planLocked, setPlanLocked] = useState(null);
  const [splittingId, setSplittingId] = useState('');

  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    sku: '',
    name: '',
    alias: '',
    category: '',
    hsn_code: '8714',
    gst_rate: '18',
    reorder_level: '2',
    unit_code: 'PC',
    allow_pair_split: true,
    purchase_price: '',
    mrp: '',
    selling_price: '',
    stock_qty: '',
  });

  const searchTimerRef = useRef(null);
  const activeReqRef = useRef(0);

  const loadParts = useCallback(async (queryText = '') => {
    const reqId = ++activeReqRef.current;
    try {
      setPlanLocked(null);
      setErrorMsg('');
      const rows = await listSpareParts(queryText);
      if (reqId !== activeReqRef.current) return;
      setItems(rows);
    } catch (err) {
      if (reqId !== activeReqRef.current) return;
      const locked = isPlanLockedError(err);
      if (locked.locked) {
        setPlanLocked(locked);
      } else {
        const msg = err?.isOffline
          ? 'Server unreachable — connect to Wi-Fi LAN or VPS to view spare parts.'
          : err?.friendlyMessage || 'Could not load spare parts stock.';
        setErrorMsg(msg);
      }
    } finally {
      if (reqId === activeReqRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    loadParts('');
    return () => {
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    };
  }, [loadParts]);

  const handleSearchChange = (v) => {
    setSearch(v);
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
    searchTimerRef.current = setTimeout(() => {
      loadParts(v);
    }, 300);
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadParts(search);
  };

  const handleRetry = async () => {
    setLoading(true);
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
        category: form.category.trim() || undefined,
        hsn_code: form.hsn_code.trim() || '8714',
        gst_rate: Math.max(0, Number(form.gst_rate || 0)),
        reorder_level: Math.max(0, parseInt(form.reorder_level || '0', 10) || 0),
        unit_code: form.unit_code,
        allow_pair_split: form.unit_code === 'PR' ? form.allow_pair_split : false,
        purchase_price: Number(form.purchase_price || 0),
        mrp: Number(form.mrp || form.selling_price || 0),
        selling_price: Number(form.selling_price || 0),
        stock_qty: qty,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setAddOpen(false);
      setForm({
        sku: '',
        name: '',
        alias: '',
        category: '',
        hsn_code: '8714',
        gst_rate: '18',
        reorder_level: '2',
        unit_code: 'PC',
        allow_pair_split: true,
        purchase_price: '',
        mrp: '',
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

  const availableCount = items.filter((p) => Number(p.stock_qty || 0) > 0).length;

  return (
    <View style={styles.wrap}>
      <FadeInView duration={200} distance={6} style={styles.controls}>
        <View style={styles.searchRow}>
          <View style={[styles.searchWrap, SHADOW]}>
            <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={handleSearchChange}
              onSubmitEditing={() => loadParts(search)}
              returnKeyType="search"
              placeholder="Search SKU, name, alias..."
              placeholderTextColor={COLORS.textMuted}
            />
            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setSearch('');
                  if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
                  loadParts('');
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <AnimatedPressable
            style={[styles.qrBtn, SHADOW]}
            onPress={() => {
              setScanCallback((part) => {
                const q = String(part?.sku || part?.name || '').trim();
                if (q) {
                  setSearch(q);
                  loadParts(q);
                }
              });
              router.push({ pathname: '/scanner', params: { mode: 'spare-inspect' } });
            }}
            accessibilityLabel="Scan Spare Part QR"
          >
            <Ionicons name="qr-code-outline" size={19} color={COLORS.white} />
          </AnimatedPressable>
          <AnimatedPressable style={[styles.findBtn, SHADOW]} onPress={() => loadParts(search)}>
            <Ionicons name="refresh-outline" size={18} color={COLORS.white} />
          </AnimatedPressable>
        </View>

        <View style={styles.metaBar}>
          {showEmployeeHeader || !isOwner ? (
            <>
              <View style={styles.countPill}>
                <Ionicons name="checkmark-circle-outline" size={14} color={COLORS.successText} />
                <Text style={styles.countPillText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Available: {availableCount}
                </Text>
              </View>
              <View style={styles.maskPill}>
                <Ionicons name="lock-closed-outline" size={12} color={COLORS.textSecondary} />
                <Text style={styles.maskNote} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Selling price only
                </Text>
              </View>
            </>
          ) : (
            <>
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
                <TouchableOpacity style={styles.addChip} onPress={() => setAddOpen(true)}>
                  <Ionicons name="add-circle-outline" size={14} color={COLORS.white} />
                  <Text style={styles.addChipText} allowFontScaling={false}>
                    Add Part
                  </Text>
                </TouchableOpacity>
              </View>
            </>
          )}
        </View>
      </FadeInView>

      {errorMsg ? (
        <View style={styles.errBanner}>
          <Ionicons name="cloud-offline-outline" size={18} color={COLORS.danger} />
          <Text style={styles.errTxt} numberOfLines={3}>
            {errorMsg}
          </Text>
          <TouchableOpacity style={styles.retryChip} onPress={handleRetry}>
            <Text style={styles.retryChipTxt} allowFontScaling={false}>
              Retry
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={2} />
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
            const canSplit = isOwner && isPair && Boolean(item.allow_pair_split);
            const qtyNum = Number(item.stock_qty || 0);
            const isLow = qtyNum <= 2;
            const outOfStock = qtyNum <= 0;
            return (
              <FadeInView delay={Math.min(index * 18, 120)} duration={180}>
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
                        {item.sku}{item.alias ? ` • ${item.alias}` : ''}{item.hsn_code ? ` • HSN ${item.hsn_code}` : ''}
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
                      <Text style={styles.label}>Selling Price</Text>
                      <Text style={styles.price}>{formatINR(item.selling_price)}</Text>
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.label}>In Stock</Text>
                      <Text style={[styles.price, isLow && { color: COLORS.danger }]}>
                        {qtyNum} PC{outOfStock ? ' (Out)' : ''}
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

                  {onSelectForBill ? (
                    <AnimatedPressable
                      style={[styles.billPartBtn, outOfStock && { opacity: 0.45 }]}
                      onPress={() => onSelectForBill(item)}
                      disabled={outOfStock}
                    >
                      <Ionicons name="cart-outline" size={15} color={COLORS.tealDark} />
                      <Text style={styles.billPartText} allowFontScaling={false}>
                        {outOfStock ? 'Out of Stock' : 'Quick Bill This Part'}
                      </Text>
                      {!outOfStock ? <Ionicons name="arrow-forward-outline" size={14} color={COLORS.tealDark} /> : null}
                    </AnimatedPressable>
                  ) : null}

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
              icon={errorMsg ? 'cloud-offline-outline' : 'construct-outline'}
              title={errorMsg ? 'Could not load spare parts' : 'No spare parts found'}
              subtitle={
                errorMsg
                  ? 'Check Wi-Fi LAN / VPS connection and tap Retry.'
                  : isOwner
                  ? 'Add a spare part or create a GRN to build your counter inventory.'
                  : 'Ask Owner to add spare parts or try clearing your search.'
              }
              actionLabel={errorMsg ? 'Retry' : isOwner ? 'Add Spare Part' : undefined}
              onAction={errorMsg ? handleRetry : isOwner ? () => setAddOpen(true) : undefined}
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

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>Category</Text>
                    <TextInput style={styles.input} value={form.category} onChangeText={(v) => setForm({ ...form, category: v })} placeholder="e.g. Pedal, Tube" placeholderTextColor={COLORS.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>HSN Code</Text>
                    <TextInput style={styles.input} keyboardType="number-pad" value={form.hsn_code} onChangeText={(v) => setForm({ ...form, hsn_code: v })} placeholder="8714" placeholderTextColor={COLORS.textMuted} />
                  </View>
                </View>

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
                    <Text style={styles.inputLbl}>MRP (INR)</Text>
                    <TextInput style={styles.input} keyboardType="numeric" value={form.mrp} onChangeText={(v) => setForm({ ...form, mrp: v })} placeholder="0" placeholderTextColor={COLORS.textMuted} />
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>Selling Price (INR)</Text>
                    <TextInput style={styles.input} keyboardType="numeric" value={form.selling_price} onChangeText={(v) => setForm({ ...form, selling_price: v })} placeholder="0" placeholderTextColor={COLORS.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>GST %</Text>
                    <TextInput style={styles.input} keyboardType="numeric" value={form.gst_rate} onChangeText={(v) => setForm({ ...form, gst_rate: v })} placeholder="18" placeholderTextColor={COLORS.textMuted} />
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>Opening Stock (Base PC)</Text>
                    <TextInput style={styles.input} keyboardType="number-pad" value={form.stock_qty} onChangeText={(v) => setForm({ ...form, stock_qty: v.replace(/\D/g, '') })} placeholder="0" placeholderTextColor={COLORS.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLbl}>Reorder Level (PC)</Text>
                    <TextInput style={styles.input} keyboardType="number-pad" value={form.reorder_level} onChangeText={(v) => setForm({ ...form, reorder_level: v.replace(/\D/g, '') })} placeholder="2" placeholderTextColor={COLORS.textMuted} />
                  </View>
                </View>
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
  controls: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, paddingBottom: SPACING.sm, gap: SPACING.sm },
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
  qrBtn: {
    backgroundColor: COLORS.navy,
    width: SPACING.touchLg,
    height: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  findBtn: {
    backgroundColor: COLORS.teal,
    width: SPACING.touchLg,
    height: SPACING.touchLg,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
  countPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.successBg,
    borderWidth: 1,
    borderColor: COLORS.successBorder,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.pill,
  },
  countPillText: { fontSize: 11.5, fontWeight: '800', color: COLORS.successText, fontVariant: ['tabular-nums'] },
  maskPill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  maskNote: { fontSize: 11.5, fontWeight: '600', color: COLORS.textSecondary },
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
  errBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    marginHorizontal: SPACING.screenH,
    marginBottom: SPACING.sm,
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
  },
  errTxt: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.dangerText },
  retryChip: {
    backgroundColor: COLORS.danger,
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
  },
  retryChipTxt: { color: COLORS.white, fontSize: 11.5, fontWeight: '800' },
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
  billPartBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    borderRadius: RADIUS.md,
    minHeight: 38,
  },
  billPartText: { fontSize: 12.5, fontWeight: '800', color: COLORS.tealDark },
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
