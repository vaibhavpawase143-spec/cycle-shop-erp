import React, { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  RefreshControl,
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
import { getCachedCounts, getDb, listCachedUnits, listCachedVariants } from '../../src/db/sqlite';
import { onSyncComplete, runAutoSyncIfStale, runFullSync } from '../../src/sync/syncEngine';
import { getAuthSession } from '../../src/storage/secure';
import { setScanCallback } from '../../src/utils/scanBus';
import { shareLowStockList } from '../../src/utils/format';
import { showToast } from '../../src/components/Toast';
import { useI18n } from '../../src/i18n/labels';
import FrameCard from '../../src/components/FrameCard';
import ModuleSwitch from '../../src/components/ModuleSwitch';
import SparePartsStockPanel from '../../src/components/spareParts/SparePartsStockPanel';
import SparePartsStocktakePanel from '../../src/components/spareParts/SparePartsStocktakePanel';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard, TabTransition } from '../../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SHADOW_LG, SPACING } from '../../src/theme';

export default function OwnerStockScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t } = useI18n();
  const [section, setSection] = useState('CYCLES'); // 'CYCLES' | 'SPARE' | 'STOCKTAKE'
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [units, setUnits] = useState([]);
  const [variants, setVariants] = useState([]);
  const [shopName, setShopName] = useState('CyclePro Shop');
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const loadUnits = useCallback(async () => {
    try {
      const [rows, vars, sess] = await Promise.all([
        listCachedUnits({
          search,
          statusFilter: filter,
          isOwner: true,
        }),
        listCachedVariants(),
        getAuthSession(),
      ]);
      setUnits(rows);
      setVariants(vars);
      if (sess?.shop?.name) setShopName(sess.shop.name);
    } finally {
      setLoading(false);
    }
  }, [search, filter]);

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      const res = await runFullSync();
      await loadUnits();
      if (res?.ok) {
        showToast(`${t('sync_done', 'Synced')} (${res.pulledUnits || 0} units)`, 'success');
      } else {
        showToast(res?.error || t('sync_failed', 'Sync failed'), 'warning');
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleShareLowStock = async () => {
    try {
      const allUnits = await listCachedUnits({ search: '', statusFilter: 'ALL', isOwner: true });
      await shareLowStockList({ variants, units: allUnits, shopName });
      showToast('Low stock list ready to share', 'info');
    } catch (err) {
      showToast(err?.message || 'Could not share low stock list', 'error');
    }
  };

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadUnits();
      const unsub = onSyncComplete(() => {
        if (active) loadUnits();
      });
      return () => {
        active = false;
        unsub();
      };
    }, [loadUnits])
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getCachedCounts()
        .then((c) => {
          if (active && c.units === 0) {
            runAutoSyncIfStale(25000).catch(() => {});
          }
        })
        .catch(() => {});
      return () => {
        active = false;
      };
    }, [])
  );

  const handleScanInspect = () => {
    setScanCallback((unit) => {
      setSearch(unit.frame_number);
    });
    router.push({ pathname: '/scanner', params: { mode: 'inspect' } });
  };

  const handleQuickPriceAdjust = (unit) => {
    Alert.alert(`Unit ${unit.frame_number}`, 'Choose an Owner action:', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Mark AVAILABLE',
        onPress: async () => {
          try {
            const sess = await getAuthSession();
            if (!sess?.isDemo) {
              await apiClient.patch(`/api/stock/units/${unit.id}`, { status: 'AVAILABLE' });
            }
            const db = await getDb();
            await db.runAsync(`UPDATE cycle_units SET status = 'AVAILABLE', updated_at = ? WHERE id = ?`, [
              new Date().toISOString(),
              unit.id,
            ]);
            await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            await loadUnits();
            showToast(`Unit ${unit.frame_number} marked AVAILABLE`, 'success');
          } catch (err) {
            showToast(err.friendlyMessage || 'Could not update unit', 'error');
          }
        },
      },
      {
        text: 'Sell This Cycle',
        onPress: () => router.push({ pathname: '/sales-entry', params: { frame: unit.frame_number } }),
      },
    ]);
  };

  const filters = [
    { key: 'ALL', label: 'All Units', icon: 'layers-outline' },
    { key: 'AVAILABLE', label: 'Available', icon: 'checkmark-circle-outline' },
    { key: 'SOLD', label: 'Sold', icon: 'bag-check-outline' },
    { key: 'DAMAGED', label: 'Damaged/Ret', icon: 'alert-circle-outline' },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, paddingBottom: SPACING.xs }}>
        <ModuleSwitch
          value={section === 'CYCLES' ? 'CYCLES' : 'SPARE'}
          onChange={(v) => setSection(v === 'CYCLES' ? 'CYCLES' : 'SPARE')}
        />
      </View>

      {section === 'SPARE' ? (
        <SparePartsStockPanel
          isOwner={true}
          onOpenStocktake={() => setSection('STOCKTAKE')}
          onSelectForBill={(part) =>
            router.push({ pathname: '/sales-entry', params: { module: 'SPARE', partId: part.id } })
          }
        />
      ) : section === 'STOCKTAKE' ? (
        <View style={{ flex: 1 }}>
          <TouchableOpacity
            style={styles.backSpareBar}
            onPress={() => setSection('SPARE')}
            activeOpacity={0.8}
          >
            <Ionicons name="arrow-back-outline" size={16} color={COLORS.navy} />
            <Text style={styles.backSpareText}>Back to Spare Parts Stock</Text>
          </TouchableOpacity>
          <SparePartsStocktakePanel isOwner={true} />
        </View>
      ) : (
      <>
      <FadeInView duration={220} distance={6} style={styles.stickyHeader}>
        <View style={styles.topRow}>
          <View style={[styles.searchWrap, SHADOW]}>
            <Ionicons name="search-outline" size={18} color={COLORS.textSecondary} />
            <TextInput
              style={styles.searchInput}
              value={search}
              onChangeText={setSearch}
              placeholder="Search frame, model, brand..."
              placeholderTextColor={COLORS.textMuted}
            />
            {search.length > 0 ? (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close-circle" size={18} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <AnimatedPressable style={[styles.scanBtn, SHADOW]} onPress={handleScanInspect}>
            <Ionicons name="qr-code-outline" size={18} color={COLORS.white} />
            <Text style={styles.scanText} allowFontScaling={false}>
              Scan
            </Text>
          </AnimatedPressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[styles.filterRow, { paddingRight: SPACING.lg }]}
        >
          {filters.map((f) => {
            const active = filter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  setFilter(f.key);
                }}
              >
                <Ionicons name={f.icon} size={15} color={active ? COLORS.white : COLORS.navyMid} />
                <Text
                  style={[styles.filterText, active && { color: COLORS.white }]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={MAX_FONT_SCALE}
                >
                  {f.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        <View style={styles.countBar}>
          <Text style={styles.countText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Showing <Text style={styles.countStrong}>{units.length}</Text> unit(s)
          </Text>
          <TouchableOpacity
            style={styles.shareStockBtn}
            onPress={handleShareLowStock}
            activeOpacity={0.8}
          >
            <Ionicons name="share-social-outline" size={14} color={COLORS.tealDark} />
            <Text style={styles.shareStockText} allowFontScaling={false}>
              {t('share_low_stock', 'Share Low Stock')}
            </Text>
          </TouchableOpacity>
        </View>
      </FadeInView>

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
          <SkeletonCard lines={3} />
        </View>
      ) : (
        <TabTransition transitionKey={filter} style={{ flex: 1 }}>
          <FlatList
            data={units}
            keyExtractor={(item) => item.id || item.frame_number}
            refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
            contentContainerStyle={{
              paddingHorizontal: SPACING.screenH,
              paddingBottom: Math.max(insets.bottom + 84, 96),
            }}
            showsVerticalScrollIndicator={false}
            renderItem={({ item }) => (
              <FrameCard
                unit={item}
                isOwner={true}
                onPress={() => handleQuickPriceAdjust(item)}
              />
            )}
            ListEmptyComponent={
              <EmptyState
                icon="bicycle-outline"
                title="No matching stock units"
                subtitle="Try clearing the search filter or record a new Purchase Inward bill."
                actionLabel="Add Purchase Inward"
                onAction={() => router.push('/(owner)/purchase-entry')}
              />
            }
          />
        </TabTransition>
      )}

      <AnimatedPressable
        containerStyle={[styles.fabWrap, { bottom: Math.max(insets.bottom + 12, 16) }]}
        style={[styles.fab, SHADOW_LG]}
        onPress={() => router.push('/(owner)/purchase-entry')}
        accessibilityLabel="Add Purchase Inward"
      >
        <Ionicons name="add-outline" size={22} color={COLORS.white} />
        <Text style={styles.fabText} allowFontScaling={false}>
          Inward
        </Text>
      </AnimatedPressable>
      </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.canvas },
  stickyHeader: {
    paddingHorizontal: SPACING.screenH,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.sm,
    backgroundColor: COLORS.canvas,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.sm + 2 },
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
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary, paddingVertical: 0 },
  scanBtn: {
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    height: SPACING.touchLg,
    borderRadius: RADIUS.md,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanText: { color: COLORS.white, fontWeight: '800', fontSize: 13, includeFontPadding: false },
  filterRow: { gap: SPACING.sm, paddingBottom: SPACING.sm, alignItems: 'center' },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: SPACING.md,
    minHeight: 38,
    borderRadius: RADIUS.pill,
  },
  filterChipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  filterText: { fontSize: 12, fontWeight: '700', color: COLORS.navyMid, includeFontPadding: false },
  countBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
  },
  countText: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' },
  countStrong: { color: COLORS.navy, fontWeight: '800', fontVariant: ['tabular-nums'] },
  ownerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  ownerPillText: { fontSize: 10.5, fontWeight: '700', color: COLORS.tealDark },
  shareStockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  shareStockText: { fontSize: 11, fontWeight: '800', color: COLORS.tealDark },
  fabWrap: { position: 'absolute', right: SPACING.screenH },
  fab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.navy,
    paddingHorizontal: SPACING.lg,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    borderColor: 'rgba(153, 246, 228, 0.35)',
  },
  fabText: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
  backSpareBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: SPACING.screenH,
    marginBottom: SPACING.xs,
    paddingHorizontal: SPACING.md,
    paddingVertical: 8,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    alignSelf: 'flex-start',
  },
  backSpareText: { fontSize: 12, fontWeight: '800', color: COLORS.navy },
});
