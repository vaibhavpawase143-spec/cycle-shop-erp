import React, { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { apiClient } from '../../src/api/client';
import { listCachedUnits } from '../../src/db/sqlite';
import { setScanCallback } from '../../src/utils/scanBus';
import FrameCard from '../../src/components/FrameCard';
import { COLORS } from '../../src/theme';

export default function OwnerStockScreen() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [units, setUnits] = useState([]);

  const loadUnits = useCallback(async () => {
    const rows = await listCachedUnits({
      search,
      statusFilter: filter === 'AVAILABLE' ? 'AVAILABLE' : 'ALL',
      isOwner: true,
    });
    if (filter === 'LOW_STOCK') {
      setUnits(rows.filter((u) => Number(u.selling_price || 0) <= 0 || u.status === 'DAMAGED'));
    } else {
      setUnits(rows);
    }
  }, [search, filter]);

  useFocusEffect(
    useCallback(() => {
      loadUnits();
    }, [loadUnits])
  );

  const handleScanInspect = () => {
    setScanCallback((unit) => {
      setSearch(unit.frame_number);
    });
    router.push({ pathname: '/scanner', params: { mode: 'inspect' } });
  };

  const handleQuickPriceAdjust = (unit) => {
    Alert.alert(
      `Unit ${unit.frame_number}`,
      'Choose an Owner action:',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark AVAILABLE',
          onPress: async () => {
            try {
              await apiClient.patch(`/api/stock/units/${unit.id}`, { status: 'AVAILABLE' });
              Alert.alert('Updated', 'Unit marked AVAILABLE on server.');
            } catch (err) {
              Alert.alert('Offline/Error', err.friendlyMessage || 'Could not update unit.');
            }
          },
        },
        {
          text: 'Sell This Cycle',
          onPress: () => router.push({ pathname: '/sales-entry', params: { frame: unit.frame_number } }),
        },
      ]
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.surface, padding: 14 }}>
      <View style={styles.topRow}>
        <TextInput
          style={styles.searchInput}
          value={search}
          onChangeText={setSearch}
          placeholder="Search frame, model, brand..."
        />
        <TouchableOpacity style={styles.scanBtn} onPress={handleScanInspect}>
          <Text style={styles.scanText}>📷 Scan</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.filterRow}>
        {['ALL', 'AVAILABLE', 'LOW_STOCK'].map((f) => (
          <TouchableOpacity
            key={f}
            style={[styles.filterChip, filter === f && styles.filterChipActive]}
            onPress={() => setFilter(f)}
          >
            <Text style={[styles.filterText, filter === f && { color: '#fff' }]}>
              {f.replace('_', ' ')}
            </Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={[styles.filterChip, { backgroundColor: COLORS.navy }]}
          onPress={() => router.push('/(owner)/purchase-entry')}
        >
          <Text style={{ color: '#fff', fontSize: 11, fontWeight: '800' }}>+ Purchase Inward</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={units}
        keyExtractor={(item) => item.id || item.frame_number}
        renderItem={({ item }) => (
          <FrameCard
            unit={item}
            isOwner={true}
            onPress={() => handleQuickPriceAdjust(item)}
          />
        )}
        ListEmptyComponent={
          <Text style={{ textAlign: 'center', color: COLORS.textMuted, marginTop: 30 }}>
            No stock units match your filter.
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
  searchInput: {
    flex: 1,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  scanBtn: {
    backgroundColor: COLORS.teal,
    paddingHorizontal: 14,
    borderRadius: 10,
    justifyContent: 'center',
  },
  scanText: { color: '#fff', fontWeight: '800' },
  filterRow: { flexDirection: 'row', gap: 6, marginBottom: 12, flexWrap: 'wrap' },
  filterChip: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
  },
  filterChipActive: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  filterText: { fontSize: 11, fontWeight: '700', color: COLORS.navy },
});
