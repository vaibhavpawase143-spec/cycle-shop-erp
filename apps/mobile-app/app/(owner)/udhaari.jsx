import React, { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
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
import { applyLocalCustomerPayment, listCachedCustomers } from '../../src/db/sqlite';
import { enqueueSyncTx, generateLocalRef } from '../../src/db/syncQueue';
import { onSyncComplete, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import { showToast } from '../../src/components/Toast';
import {
  AnimatedPressable,
  EmptyState,
  FadeInView,
  SkeletonCard,
} from '../../src/components/AnimatedUI';
import { formatINR, openWhatsAppReminder } from '../../src/utils/format';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SHADOW_MD, SPACING } from '../../src/theme';

function getInitials(name) {
  return String(name || 'C')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
}

function getAgeingStyle(days) {
  const d = Number(days || 0);
  if (d >= 30) return { bg: COLORS.dangerBg, fg: COLORS.dangerText, border: COLORS.dangerBorder };
  if (d >= 15) return { bg: COLORS.warningBg, fg: COLORS.warningText, border: COLORS.warningBorder };
  return { bg: COLORS.infoBg, fg: COLORS.info, border: COLORS.infoBorder };
}

export default function OwnerUdhaariScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [collectingFor, setCollectingFor] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('CASH');
  const [shopName, setShopName] = useState('CyclePro Shop');
  const [syncing, setSyncing] = useState(false);

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      const res = await runFullSync();
      await loadDues();
      showToast(res?.ok ? 'Udhaari dues synced' : res?.error || 'Offline — showing cached dues', res?.ok ? 'success' : 'warning');
    } finally {
      setSyncing(false);
    }
  };

  const loadDues = useCallback(async () => {
    try {
      const [rows, sess] = await Promise.all([listCachedCustomers(search), getAuthSession()]);
      setCustomers(rows.filter((c) => Number(c.current_balance || 0) > 0));
      if (sess?.shop?.name) setShopName(sess.shop.name);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadDues();
      const unsub = onSyncComplete(() => {
        if (active) loadDues();
      });
      return () => {
        active = false;
        unsub();
      };
    }, [loadDues])
  );

  const totalOutstanding = customers.reduce((s, c) => s + Number(c.current_balance || 0), 0);

  const handleCollectPayment = async () => {
    const amt = Number(payAmount || 0);
    if (!collectingFor || amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter a valid amount greater than 0.');
      return;
    }

    await enqueueSyncTx({
      txType: 'PAYMENT',
      localRefNo: generateLocalRef('DRAFT-PAY'),
      payload: {
        customer_id: collectingFor.id,
        party_id: collectingFor.id,
        amount: amt,
        payment_mode: payMode,
        payment_date: new Date().toISOString().slice(0, 10),
        notes: 'Collected via CyclePro Mobile',
      },
    });
    await applyLocalCustomerPayment(collectingFor.id, amt);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCollectingFor(null);
    setPayAmount('');
    runFullSync().catch(() => {});
    await loadDues();
    showToast(`${formatINR(amt)} (${payMode}) recorded & queued for sync`, 'success');
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <FadeInView duration={220} distance={8} style={styles.headerBlock}>
        <View style={[styles.totalBanner, SHADOW_MD]}>
          <View style={styles.bannerOrb} pointerEvents="none" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.totalLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Total Pending Udhaari
            </Text>
            <Text
              style={styles.totalValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {formatINR(totalOutstanding)}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6, flexShrink: 0 }}>
            <View style={styles.custCountPill}>
              <Ionicons name="people-outline" size={14} color={COLORS.tealLight} />
              <Text style={styles.custCountText} allowFontScaling={false}>
                {customers.length} Due
              </Text>
            </View>
            <TouchableOpacity
              style={styles.ledgerShortcut}
              onPress={() => router.push('/(owner)/ledger')}
              activeOpacity={0.8}
            >
              <Ionicons name="book-outline" size={13} color={COLORS.white} />
              <Text style={styles.ledgerShortcutText} allowFontScaling={false}>
                Ledger
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={[styles.searchWrap, SHADOW]}>
          <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
          <TextInput
            style={styles.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search customer name or mobile..."
            placeholderTextColor={COLORS.textMuted}
          />
          {search.length > 0 ? (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>
      </FadeInView>

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : (
        <FlatList
          data={customers}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{
            paddingHorizontal: SPACING.screenH,
            paddingBottom: Math.max(insets.bottom + 20, 24),
          }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item, index }) => {
            const age = getAgeingStyle(item.ageing_days);
            return (
              <FadeInView delay={Math.min(index * 30, 180)} duration={220}>
                <View style={[styles.card, SHADOW]}>
                  <View style={styles.rowTop}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText} allowFontScaling={false}>
                        {getInitials(item.name)}
                      </Text>
                    </View>
                    <View style={styles.infoBlock}>
                      <Text
                        style={styles.name}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        {item.name}
                      </Text>
                      <View style={styles.metaRow}>
                        <Ionicons name="call-outline" size={12} color={COLORS.textSecondary} />
                        <Text
                          style={styles.meta}
                          numberOfLines={1}
                          maxFontSizeMultiplier={MAX_FONT_SCALE}
                        >
                          {item.phone || 'No phone'}
                        </Text>
                        <View style={[styles.agePill, { backgroundColor: age.bg, borderColor: age.border }]}>
                          <Text style={[styles.ageText, { color: age.fg }]} allowFontScaling={false}>
                            {item.ageing_days || 0}d
                          </Text>
                        </View>
                      </View>
                    </View>
                    <Text
                      style={styles.dueAmt}
                      numberOfLines={1}
                      maxFontSizeMultiplier={MAX_FONT_SCALE}
                    >
                      {formatINR(item.current_balance)}
                    </Text>
                  </View>

                  <View style={styles.btnRow}>
                    <AnimatedPressable
                      containerStyle={{ flex: 1, minWidth: 0 }}
                      style={[styles.btn, { backgroundColor: COLORS.teal }]}
                      onPress={() => {
                        setCollectingFor(item);
                        setPayAmount(String(item.current_balance));
                      }}
                    >
                      <Ionicons name="cash-outline" size={17} color={COLORS.white} />
                      <Text
                        style={styles.btnText}
                        numberOfLines={1}
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        Collect
                      </Text>
                    </AnimatedPressable>
                    <AnimatedPressable
                      containerStyle={{ flex: 1, minWidth: 0 }}
                      style={[styles.btn, { backgroundColor: COLORS.whatsapp }]}
                      onPress={() =>
                        openWhatsAppReminder({
                          phone: item.whatsapp_no || item.phone,
                          customerName: item.name,
                          dueAmount: item.current_balance,
                          shopName,
                        })
                      }
                    >
                      <Ionicons name="logo-whatsapp" size={17} color={COLORS.white} />
                      <Text
                        style={styles.btnText}
                        numberOfLines={1}
                        maxFontSizeMultiplier={MAX_FONT_SCALE}
                      >
                        Remind
                      </Text>
                    </AnimatedPressable>
                  </View>
                </View>
              </FadeInView>
            );
          }}
          ListEmptyComponent={
            <EmptyState
              icon="checkmark-done-circle-outline"
              title="All clear — no pending dues"
              subtitle="Every customer balance is settled."
              color={COLORS.success}
            />
          }
        />
      )}

      <Modal
        visible={Boolean(collectingFor)}
        transparent
        animationType="slide"
        onRequestClose={() => setCollectingFor(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalOverlay}
        >
          <View style={[styles.modalCard, SHADOW_LG, { paddingBottom: Math.max(insets.bottom + 18, 22) }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.modalHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.modalTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Collect Payment
                </Text>
                <Text
                  style={styles.modalSub}
                  numberOfLines={2}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {collectingFor?.name} • Pending {formatINR(collectingFor?.current_balance)}
                </Text>
              </View>
              <TouchableOpacity onPress={() => setCollectingFor(null)} style={styles.closeIconBtn}>
                <Ionicons name="close-outline" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.modeRow}>
              {[
                { key: 'CASH', icon: 'cash-outline' },
                { key: 'UPI', icon: 'phone-portrait-outline' },
              ].map((m) => {
                const active = payMode === m.key;
                return (
                  <TouchableOpacity
                    key={m.key}
                    style={[styles.modeTab, active && styles.modeTabActive]}
                    onPress={() => {
                      Haptics.selectionAsync().catch(() => {});
                      setPayMode(m.key);
                    }}
                  >
                    <Ionicons name={m.icon} size={17} color={active ? COLORS.white : COLORS.navy} />
                    <Text
                      style={[styles.modeText, active && { color: COLORS.white }]}
                      allowFontScaling={false}
                    >
                      {m.key}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.inputLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Amount Received (INR)
            </Text>
            <View style={styles.modalInputWrap}>
              <Ionicons name="cash-outline" size={18} color={COLORS.teal} />
              <TextInput
                style={styles.modalInput}
                keyboardType="numeric"
                value={payAmount}
                onChangeText={setPayAmount}
                placeholder="0"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>

            <View style={styles.btnRow}>
              <AnimatedPressable
                containerStyle={{ flex: 1 }}
                style={[styles.btn, styles.cancelBtn]}
                onPress={() => setCollectingFor(null)}
              >
                <Text style={[styles.btnText, { color: COLORS.navyMid }]} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Cancel
                </Text>
              </AnimatedPressable>
              <AnimatedPressable
                containerStyle={{ flex: 1.4 }}
                style={[styles.btn, { backgroundColor: COLORS.teal }]}
                onPress={handleCollectPayment}
              >
                <Ionicons name="checkmark-circle-outline" size={18} color={COLORS.white} />
                <Text style={styles.btnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                  Save Payment
                </Text>
              </AnimatedPressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  headerBlock: {
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
  },
  totalBanner: {
    backgroundColor: COLORS.navy,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    marginBottom: SPACING.sm + 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    overflow: 'hidden',
    position: 'relative',
  },
  bannerOrb: {
    position: 'absolute',
    right: -30,
    top: -30,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
  },
  totalLabel: {
    color: COLORS.textMuted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  totalValue: {
    color: COLORS.white,
    fontSize: 24,
    fontWeight: '800',
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  custCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(13, 148, 136, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.35)',
    paddingHorizontal: SPACING.md,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
    flexShrink: 0,
  },
  custCountText: { color: COLORS.tealLight, fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  ledgerShortcut: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  ledgerShortcutText: { color: COLORS.white, fontSize: 11.5, fontWeight: '800' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm + 2 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.navy,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: { color: COLORS.tealLight, fontWeight: '800', fontSize: 14 },
  infoBlock: { flex: 1, minWidth: 0 },
  name: { fontSize: 14.5, fontWeight: '700', color: COLORS.navy },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginTop: 3,
  },
  meta: { fontSize: 11.5, color: COLORS.textSecondary, fontWeight: '500', fontVariant: ['tabular-nums'] },
  agePill: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: RADIUS.pill, borderWidth: 1 },
  ageText: { fontSize: 10, fontWeight: '800', fontVariant: ['tabular-nums'] },
  dueAmt: {
    fontSize: 15.5,
    fontWeight: '800',
    color: COLORS.danger,
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  btnRow: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  btn: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtn: { backgroundColor: COLORS.canvas, borderWidth: 1, borderColor: COLORS.border },
  btnText: { color: COLORS.white, fontWeight: '700', fontSize: 13, flexShrink: 1, includeFontPadding: false },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(9, 28, 47, 0.58)',
    justifyContent: 'flex-end',
  },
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
  modalHead: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: SPACING.md, gap: SPACING.sm },
  modalTitle: { fontSize: 18, fontWeight: '800', color: COLORS.navy },
  modalSub: { fontSize: 12.5, color: COLORS.textSecondary, marginTop: 2 },
  closeIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: COLORS.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modeRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.md },
  modeTab: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    minHeight: SPACING.touchMin,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeTabActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  modeText: { fontWeight: '800', color: COLORS.navy, fontSize: 13.5 },
  inputLabel: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 6 },
  modalInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    borderWidth: 1.5,
    borderColor: COLORS.teal,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceAlt,
    paddingHorizontal: SPACING.md,
    minHeight: 52,
  },
  modalInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 20,
    fontWeight: '800',
    color: COLORS.navy,
    fontVariant: ['tabular-nums'],
  },
});
