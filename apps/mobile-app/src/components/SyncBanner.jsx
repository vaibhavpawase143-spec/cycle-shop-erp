import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../theme';
import { formatMinutesAgo } from '../utils/format';

export default function SyncBanner({ online, label, lastSynced, pendingCount = 0, syncing = false, onPressSync }) {
  const bg = online ? '#ecfdf5' : '#fff7ed';
  const dotColor = online ? COLORS.success : COLORS.warning;
  const textColor = online ? '#065f46' : '#9a3412';

  const statusText = online
    ? `${label || 'Online'} • Synced: ${formatMinutesAgo(lastSynced)}`
    : `Offline — Last synced: ${formatMinutesAgo(lastSynced)}`;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={onPressSync}
      disabled={syncing}
      style={[styles.banner, { backgroundColor: bg }]}
    >
      <View style={styles.left}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={[styles.text, { color: textColor }]} numberOfLines={1}>
          {statusText}
        </Text>
      </View>
      <View style={styles.right}>
        {pendingCount > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{pendingCount} queued</Text>
          </View>
        ) : null}
        {syncing ? (
          <ActivityIndicator size="small" color={COLORS.teal} />
        ) : (
          <Text style={styles.syncLink}>Sync</Text>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  left: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 8 },
  text: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: {
    backgroundColor: COLORS.navy,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 10,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  syncLink: { color: COLORS.teal, fontSize: 12, fontWeight: '700' },
});
