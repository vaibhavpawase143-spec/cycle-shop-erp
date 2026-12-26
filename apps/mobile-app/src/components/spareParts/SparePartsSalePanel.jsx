import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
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
  createSparePartSale,
  isPlanLockedError,
  listSpareParts,
  makeIdempotencyKey,
} from '../../api/spareParts';
import { formatINR, printReceipt, shareReceiptPdf, shareReceiptWhatsApp } from '../../utils/format';
import SparePartsLockedCard from '../SparePartsLockedCard';
import { showToast } from '../Toast';
import { AnimatedPressable, FadeInView } from '../AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../theme';

const MOBILE_RE = /^[6-9]\d{9}$/;

export default function SparePartsSalePanel({ isOwner = false, shopName = 'CyclePro Shop' }) {
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [planLocked, setPlanLocked] = useState(null);

  const [cart, setCart] = useState([]);
  const [mobile, setMobile] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [saving, setSaving] = useState(false);
  const [receipt, setReceipt] = useState(null);

  const loadCatalog = useCallback(async (q = '') => {
    try {
      setPlanLocked(null);
      const rows = await listSpareParts(q);
      setCatalog(rows);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else showToast(err.friendlyMessage || 'Could not load spare parts', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog('');
  }, [loadCatalog]);

  const addPart = (part) => {
    if (Number(part.stock_qty || 0) <= 0) {
      showToast(`${part.sku} is out of stock`, 'warning');
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.part.id === part.id);
      if (existing) {
        return prev.map((c) => (c.part.id === part.id ? { ...c, qty: c.qty + 1 } : c));
      }
      const defaultMode = part.unit_code === 'PR' && !part.allow_pair_split ? 'PR' : part.unit_code || 'PC';
      return [...prev, { part, qty: 1, unit_mode: defaultMode }];
    });
    Haptics.selectionAsync().catch(() => {});
  };

  const updateCartQty = (partId, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.part.id === partId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const updateUnitMode = (partId, mode) => {
    setCart((prev) => prev.map((c) => (c.part.id === partId ? { ...c, unit_mode: mode } : c)));
  };

  const grandTotal = useMemo(() => {
    return cart.reduce((sum, item) => {
      const p = item.part;
      const unitRate =
        p.unit_code === 'PR' && item.unit_mode === 'PC'
          ? Number(p.selling_price || 0) / Number(p.pack_qty || 2)
          : Number(p.selling_price || 0);
      return sum + unitRate * item.qty;
    }, 0);
  }, [cart]);

  const handleSubmit = async () => {
    if (cart.length === 0) {
      Alert.alert('Empty Cart', 'Tap a spare part from the list above to add it.');
      return;
    }
    const cleanMobile = mobile.replace(/\D/g, '').slice(0, 10);
    if (!MOBILE_RE.test(cleanMobile) || cleanMobile === '0000000000') {
      Alert.alert(
        '10-Digit Mobile Required',
        'Valid 10-digit Indian customer mobile (starting with 6-9) is compulsory for Spare Parts billing.'
      );
      return;
    }

    setSaving(true);
    try {
      const payload = {
        customer_mobile: cleanMobile,
        customer_name: customerName.trim() || undefined,
        idempotency_key: makeIdempotencyKey('sp-sale'),
        items: cart.map((c) => ({
          spare_part_id: c.part.id,
          qty: c.qty,
          unit_mode: c.unit_mode,
        })),
      };
      const out = await createSparePartSale(payload);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setReceipt({
        invoice: out.invoice,
        items: out.items || [],
        phone: cleanMobile,
        customerName: customerName.trim() || `Customer (${cleanMobile})`,
      });
      setCart([]);
      setMobile('');
      setCustomerName('');
      showToast(`Bill ${out?.invoice?.invoice_no || ''} saved`, 'success');
      await loadCatalog(search);
    } catch (err) {
      const locked = isPlanLockedError(err);
      if (locked.locked) setPlanLocked(locked);
      else Alert.alert('Bill Failed', err.friendlyMessage || 'Could not save spare parts bill.');
    } finally {
      setSaving(false);
    }
  };

  if (planLocked) {
    return <SparePartsLockedCard currentPlan={planLocked.currentPlan} message={planLocked.message} />;
  }

  if (receipt) {
    return (
      <ScrollView contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}>
        <FadeInView duration={220} style={[styles.receiptCard, SHADOW_LG]}>
          <View style={styles.checkCircle}>
            <Ionicons name="checkmark-outline" size={34} color={COLORS.white} />
          </View>
          <Text style={styles.receiptTitle}>Spare Parts Bill Saved</Text>
          <Text style={styles.receiptNo}>{receipt.invoice?.invoice_no}</Text>
          <Text style={styles.receiptMeta}>
            {receipt.customerName} • {receipt.phone}
          </Text>
          <Text style={styles.receiptTotal}>{formatINR(receipt.invoice?.grand_total)}</Text>
          {isOwner && receipt.invoice?.estimated_profit !== undefined ? (
            <View style={styles.profitPill}>
              <Text style={styles.profitText}>
                Est. Profit: {formatINR(receipt.invoice.estimated_profit)}
              </Text>
            </View>
          ) : null}

          <View style={styles.receiptItems}>
            {receipt.items.map((it) => (
              <View key={`${it.spare_part_id}-${it.unit_mode}`} style={styles.rItemRow}>
                <Text style={styles.rItemName} numberOfLines={1}>
                  {it.name} × {it.qty} {it.unit_mode}
                </Text>
                <Text style={styles.rItemAmt}>{formatINR(it.line_total)}</Text>
              </View>
            ))}
          </View>

          <AnimatedPressable
            style={[styles.btn, { backgroundColor: COLORS.teal, marginBottom: SPACING.sm, width: '100%' }]}
            onPress={async () => {
              try {
                await printReceipt({
                  phone: receipt.phone,
                  invoiceNo: receipt.invoice?.invoice_no,
                  shopName,
                  customerName: receipt.customerName,
                  items: receipt.items.map((it) => ({
                    model_name: it.name,
                    sku: `${it.sku} (${it.unit_mode})`,
                    qty: it.qty,
                    line_total: it.line_total,
                  })),
                  grandTotal: receipt.invoice?.grand_total,
                  paidAmount: receipt.invoice?.grand_total,
                  balanceAmount: 0,
                  paymentMode: 'CASH/COUNTER',
                });
              } catch (err) {
                Alert.alert('Print Error', err?.message || 'Could not open Print preview.');
              }
            }}
          >
            <Ionicons name="print-outline" size={17} color={COLORS.white} />
            <Text style={styles.btnText}>Print Invoice</Text>
          </AnimatedPressable>

          <View style={styles.shareRow}>
            <AnimatedPressable
              containerStyle={{ flex: 1 }}
              style={[styles.btn, { backgroundColor: COLORS.whatsapp }]}
              onPress={() =>
                shareReceiptWhatsApp({
                  phone: receipt.phone,
                  invoiceNo: receipt.invoice?.invoice_no,
                  shopName,
                  customerName: receipt.customerName,
                  items: receipt.items.map((it) => ({
                    model_name: it.name,
                    frame_number: `${it.sku} (${it.unit_mode})`,
                    line_total: it.line_total,
                  })),
                  grandTotal: receipt.invoice?.grand_total,
                  paidAmount: receipt.invoice?.grand_total,
                  balanceAmount: 0,
                  paymentMode: 'CASH/COUNTER',
                })
              }
            >
              <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
              <Text style={styles.btnText}>WhatsApp</Text>
            </AnimatedPressable>
            <AnimatedPressable
              containerStyle={{ flex: 1 }}
              style={[styles.btn, { backgroundColor: COLORS.indigo }]}
              onPress={async () => {
                try {
                  await shareReceiptPdf({
                    phone: receipt.phone,
                    invoiceNo: receipt.invoice?.invoice_no,
                    shopName,
                    customerName: receipt.customerName,
                    items: receipt.items.map((it) => ({
                      model_name: it.name,
                      sku: `${it.sku} (${it.unit_mode})`,
                      qty: it.qty,
                      line_total: it.line_total,
                    })),
                    grandTotal: receipt.invoice?.grand_total,
                    paidAmount: receipt.invoice?.grand_total,
                    balanceAmount: 0,
                    paymentMode: 'CASH/COUNTER',
                  });
                } catch (err) {
                  Alert.alert('PDF Error', err?.message || 'Could not generate PDF.');
                }
              }}
            >
              <Ionicons name="document-text-outline" size={17} color={COLORS.white} />
              <Text style={styles.btnText}>Share PDF</Text>
            </AnimatedPressable>
          </View>
          <AnimatedPressable
            style={[styles.btn, { backgroundColor: COLORS.navy, marginTop: SPACING.sm, width: '100%' }]}
            onPress={() => setReceipt(null)}
          >
            <Ionicons name="add-outline" size={18} color={COLORS.white} />
            <Text style={styles.btnText}>New Bill</Text>
          </AnimatedPressable>
        </FadeInView>
      </ScrollView>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        contentContainerStyle={[styles.container, { paddingBottom: Math.max(insets.bottom + 24, 32) }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="search-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Search &amp; Tap Spare Part (No Scanner Needed)</Text>
          </View>
          <View style={styles.searchWrap}>
            <Ionicons name="construct-outline" size={17} color={COLORS.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={(v) => {
                setSearch(v);
                loadCatalog(v);
              }}
              placeholder="Type SKU, name, or alias..."
              placeholderTextColor={COLORS.textMuted}
            />
          </View>

          {loading ? (
            <ActivityIndicator color={COLORS.teal} style={{ marginVertical: SPACING.md }} />
          ) : (
            <ScrollView style={{ maxHeight: 200, marginTop: SPACING.sm }} nestedScrollEnabled>
              {catalog.length === 0 ? (
                <Text style={styles.muted}>No matching spare parts.</Text>
              ) : (
                catalog.map((p) => (
                  <TouchableOpacity key={p.id} style={styles.partRow} onPress={() => addPart(p)}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.partName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={styles.muted} numberOfLines={1}>
                        {p.sku} • {p.unit_code} • Stock: {p.stock_qty} PC
                      </Text>
                    </View>
                    <Text style={styles.partRate}>{formatINR(p.selling_price)}</Text>
                    <Ionicons name="add-circle" size={22} color={COLORS.teal} />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          )}
        </View>

        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="cart-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Cart ({cart.length})</Text>
          </View>
          {cart.length === 0 ? (
            <Text style={styles.muted}>Tap items above to add to bill.</Text>
          ) : (
            cart.map((c) => {
              const p = c.part;
              const isPair = p.unit_code === 'PR' && p.allow_pair_split;
              const rate =
                p.unit_code === 'PR' && c.unit_mode === 'PC'
                  ? Number(p.selling_price || 0) / Number(p.pack_qty || 2)
                  : Number(p.selling_price || 0);
              return (
                <View key={p.id} style={styles.cartRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.partName} numberOfLines={1}>
                      {p.name}
                    </Text>
                    <Text style={styles.muted}>
                      {formatINR(rate)} × {c.qty} = {formatINR(rate * c.qty)}
                    </Text>
                    {isPair ? (
                      <View style={styles.modeRow}>
                        {['PC', 'PR'].map((m) => (
                          <TouchableOpacity
                            key={m}
                            style={[styles.modeChip, c.unit_mode === m && styles.modeChipActive]}
                            onPress={() => updateUnitMode(p.id, m)}
                          >
                            <Text style={[styles.modeChipText, c.unit_mode === m && { color: COLORS.white }]} allowFontScaling={false}>
                              {m}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.stepper}>
                    <TouchableOpacity style={styles.stepBtn} onPress={() => updateCartQty(p.id, -1)}>
                      <Ionicons name="remove-outline" size={16} color={COLORS.navy} />
                    </TouchableOpacity>
                    <Text style={styles.stepVal}>{c.qty}</Text>
                    <TouchableOpacity style={styles.stepBtn} onPress={() => updateCartQty(p.id, 1)}>
                      <Ionicons name="add-outline" size={16} color={COLORS.navy} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </View>

        <View style={[styles.card, SHADOW]}>
          <View style={styles.secHead}>
            <Ionicons name="call-outline" size={17} color={COLORS.teal} />
            <Text style={styles.secTitle}>Customer Details (10-Digit Mobile Compulsory)</Text>
          </View>
          <TextInput
            style={styles.input}
            value={mobile}
            onChangeText={(v) => setMobile(v.replace(/\D/g, '').slice(0, 10))}
            keyboardType="phone-pad"
            maxLength={10}
            placeholder="10-digit mobile (6-9xxxxxxxxx) *"
            placeholderTextColor={COLORS.textMuted}
          />
          <TextInput
            style={styles.input}
            value={customerName}
            onChangeText={setCustomerName}
            placeholder="Customer name (optional)"
            placeholderTextColor={COLORS.textMuted}
          />

          <View style={styles.totalRow}>
            <Text style={styles.totalLbl}>Total Payable</Text>
            <Text style={styles.totalVal}>{formatINR(grandTotal)}</Text>
          </View>

          <AnimatedPressable style={styles.submitBtn} onPress={handleSubmit} disabled={saving}>
            {saving ? (
              <ActivityIndicator color={COLORS.white} />
            ) : (
              <>
                <Ionicons name="checkmark-circle-outline" size={19} color={COLORS.white} />
                <Text style={styles.submitText}>Save Spare Parts Bill</Text>
              </>
            )}
          </AnimatedPressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: SPACING.screenH, paddingTop: SPACING.sm, gap: SPACING.md },
  card: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: SPACING.sm },
  secTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, flexShrink: 1 },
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
  partRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  partName: { fontSize: 13.5, fontWeight: '700', color: COLORS.navy },
  partRate: { fontSize: 13.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  muted: { fontSize: 11.5, color: COLORS.textSecondary },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  modeRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  modeChip: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: RADIUS.pill, backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border },
  modeChipActive: { backgroundColor: COLORS.purple, borderColor: COLORS.purple },
  modeChipText: { fontSize: 10.5, fontWeight: '800', color: COLORS.navyMid },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  stepVal: { minWidth: 20, textAlign: 'center', fontSize: 14, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: 46,
    backgroundColor: COLORS.surfaceAlt,
    fontSize: 14,
    color: COLORS.textPrimary,
    marginBottom: SPACING.sm,
  },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: 4 },
  totalLbl: { fontSize: 13.5, fontWeight: '700', color: COLORS.textSecondary },
  totalVal: { fontSize: 20, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: COLORS.teal, minHeight: SPACING.touchLg, borderRadius: RADIUS.md, marginTop: SPACING.xs },
  submitText: { color: COLORS.white, fontSize: 14.5, fontWeight: '800' },
  receiptCard: { backgroundColor: COLORS.card, borderRadius: RADIUS.xl, padding: SPACING.xl, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', gap: SPACING.xs },
  checkCircle: { width: 60, height: 60, borderRadius: 30, backgroundColor: COLORS.success, alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.xs },
  receiptTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy },
  receiptNo: { fontSize: 14, fontWeight: '800', color: COLORS.teal, fontVariant: ['tabular-nums'] },
  receiptMeta: { fontSize: 12.5, color: COLORS.textSecondary },
  receiptTotal: { fontSize: 26, fontWeight: '800', color: COLORS.navy, marginTop: SPACING.xs, fontVariant: ['tabular-nums'] },
  profitPill: { backgroundColor: COLORS.successBg, borderWidth: 1, borderColor: COLORS.successBorder, paddingHorizontal: SPACING.md, paddingVertical: 4, borderRadius: RADIUS.pill },
  profitText: { fontSize: 12, fontWeight: '800', color: COLORS.successText },
  receiptItems: { width: '100%', marginTop: SPACING.md, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.sm },
  rItemRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: SPACING.sm },
  rItemName: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.navy },
  rItemAmt: { fontSize: 12.5, fontWeight: '800', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  shareRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.lg, width: '100%' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: SPACING.touchMin, borderRadius: RADIUS.md },
  btnText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
});
