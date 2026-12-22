import React, { useCallback, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { listCachedUnits } from '../../src/db/sqlite';
import { setScanCallback } from '../../src/utils/scanBus';
import FrameCard from '../../src/components/FrameCard';
import { COLORS } from '../../src/theme';

export default function EmployeeStockCheckScreen() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [units, setUnits] = useState([]);

  const loadUnits = useCallback(async () => {
    // Strictly isOwner: false — never exposes purchase_price, landing_cost, or profit
    const rows = await listCachedUnits({ search, statusFilter: 'AVAILABLE', isOwner: false });
    setUnits(rows);
  }, [search]);

  useFocusEffect(
    useCallback(() => {
      loadUnits();
    }, [loadUnits])
  );

  const handleScan = () => {
    setScanCallback((u) => {
      if (u?.frame_number) setSearch(u.frame_number);
    });
    router.push({ pathname: '/scanner', params: { mode: 'inspect' } });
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
        <TouchableOpacity style={styles.scanBtn} onPress={handleScan}>
          <Text style={styles.scanText}>📷 Scan</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.countText}>Available Units: {units.length}</Text>

      <FlatList
        data={units}
        keyExtractor={(item) => item.id || item.frame_number}
        renderItem={({ item }) => (
          <FrameCard
            unit={item}
            isOwner={false}
            actionLabel="Quick Bill This Cycle"
            onPress={() => router.push({ pathname: '/sales-entry', params: { frame: item.frame_number } })}
          />
        )}
        ListEmptyComponent={
          <Text style={{ textAlign: 'center', color: COLORS.textMuted, marginTop: 30 }}>
            No available cycles match your search.
          </Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  searchInput: {
    flex: 1,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  scanBtn: { backgroundColor: COLORS.teal, paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' },
  scanText: { color: '#fff', fontWeight: '800' },
  countText: { fontSize: 12, fontWeight: '700', color: COLORS.navy, marginBottom: 10 },
});
