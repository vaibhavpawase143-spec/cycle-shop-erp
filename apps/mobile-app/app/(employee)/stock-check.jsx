import React, { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getCachedCounts, listCachedUnits } from '../../src/db/sqlite';
import { onSyncComplete, runAutoSyncIfStale, runFullSync } from '../../src/sync/syncEngine';
import { setScanCallback } from '../../src/utils/scanBus';
import { showToast } from '../../src/components/Toast';
import ModuleSwitch from '../../src/components/ModuleSwitch';
import SparePartsStockPanel from '../../src/components/spareParts/SparePartsStockPanel';
import FrameCard from '../../src/components/FrameCard';
import { AnimatedPressable, EmptyState, FadeInView, SkeletonCard } from '../../src/components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../../src/theme';

export default function EmployeeStockCheckScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState('CYCLES'); // 'CYCLES' | 'SPARE'
  const [search, setSearch] = useState('');
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);

  const handleRefresh = async () => {
    setSyncing(true);
    try {
      const res = await runFullSync();
      await loadUnits();
      showToast(res?.ok ? 'Stock refreshed' : res?.error || 'Offline — showing cached stock', res?.ok ? 'success' : 'warning');
    } finally {
      setSyncing(false);
    }
  };

  const loadUnits = useCallback(async () => {
    try {
      // Strictly isOwner: false — never exposes purchase_price, landing_cost, or profit
      const rows = await listCachedUnits({ search, statusFilter: 'AVAILABLE', isOwner: false });
      setUnits(rows);
    } finally {
      setLoading(false);
    }
  }, [search]);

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

  const handleScan = () => {
    setScanCallback((u) => {
      if (u?.frame_number) setSearch(u.frame_number);
    });
    router.push({ pathname: '/scanner', params: { mode: 'inspect' } });
  };

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <View style={{ paddingHorizontal: SPACING.screenH, paddingTop: SPACING.md, paddingBottom: SPACING.xs }}>
        <ModuleSwitch
          value={mode}
          onChange={setMode}
          secondLabel="Spare Parts"
          secondIcon="construct-outline"
        />
      </View>

      {mode === 'SPARE' ? (
        <SparePartsStockPanel
          isOwner={false}
          showEmployeeHeader={true}
          onSelectForBill={(part) =>
            router.push({ pathname: '/sales-entry', params: { module: 'SPARE', partId: part.id } })
          }
        />
      ) : (
      <>
      <FadeInView duration={220} distance={6} style={styles.headerBlock}>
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
          <AnimatedPressable style={[styles.scanBtn, SHADOW]} onPress={handleScan}>
            <Ionicons name="qr-code-outline" size={18} color={COLORS.white} />
            <Text style={styles.scanText} allowFontScaling={false}>
              Scan
            </Text>
          </AnimatedPressable>
        </View>

        <View style={styles.countBar}>
          <View style={styles.countPill}>
            <Ionicons name="checkmark-circle-outline" size={14} color={COLORS.successText} />
            <Text style={styles.countText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Available: {units.length}
            </Text>
          </View>
          <View style={styles.maskPill}>
            <Ionicons name="lock-closed-outline" size={12} color={COLORS.textSecondary} />
            <Text style={styles.maskNote} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Selling price only
            </Text>
          </View>
        </View>
      </FadeInView>

      {loading ? (
        <View style={{ paddingHorizontal: SPACING.screenH }}>
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
          <SkeletonCard lines={2} />
        </View>
      ) : (
        <FlatList
          data={units}
          refreshControl={<RefreshControl refreshing={syncing} onRefresh={handleRefresh} tintColor={COLORS.teal} />}
          keyExtractor={(item) => item.id || item.frame_number}
          contentContainerStyle={{
            paddingHorizontal: SPACING.screenH,
            paddingBottom: Math.max(insets.bottom + 20, 24),
          }}
          showsVerticalScrollIndicator={false}
          renderItem={({ item }) => (
            <FrameCard
              unit={item}
              isOwner={false}
              qtyLabel="1 In Stock"
              actionLabel="Quick Bill This Cycle"
              onPress={() => router.push({ pathname: '/sales-entry', params: { frame: item.frame_number } })}
            />
          )}
          ListEmptyComponent={
            <EmptyState
              icon="bicycle-outline"
              title="No available cycles found"
              subtitle="Try scanning a frame QR or clearing your search query."
              actionLabel="Scan Frame QR"
              onAction={handleScan}
            />
          }
        />
      )}
      </>
      )}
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
  topRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm + 2 },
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
    minHeight: SPACING.touchLg,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: COLORS.textPrimary },
  scanBtn: {
    backgroundColor: COLORS.teal,
    paddingHorizontal: SPACING.md,
    minHeight: SPACING.touchLg,
    borderRadius: RADIUS.md,
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scanText: { color: COLORS.white, fontWeight: '800', fontSize: 13 },
  countBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: SPACING.sm },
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
  countText: { fontSize: 11.5, fontWeight: '800', color: COLORS.successText, fontVariant: ['tabular-nums'] },
  maskPill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  maskNote: { fontSize: 11.5, fontWeight: '600', color: COLORS.textSecondary },
});
