import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../theme';

const STATUS_MAP = {
  AVAILABLE: { bg: COLORS.successBg, fg: COLORS.success, label: 'AVAILABLE' },
  IN_STOCK: { bg: COLORS.successBg, fg: COLORS.success, label: 'AVAILABLE' },
  RESERVED: { bg: COLORS.warningBg, fg: COLORS.warning, label: 'RESERVED' },
  SOLD: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'SOLD' },
  SOLD_RETAIL: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'SOLD' },
  SOLD_WHOLESALE: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'SOLD (W)' },
  RETURNED: { bg: COLORS.warningBg, fg: COLORS.warning, label: 'RETURNED' },
  DAMAGED: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'DAMAGED' },
  PENDING: { bg: COLORS.warningBg, fg: COLORS.warning, label: 'PENDING SYNC' },
  SYNCED: { bg: COLORS.successBg, fg: COLORS.success, label: 'SYNCED' },
  CONFLICT: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'CONFLICT' },
  FAILED: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'FAILED' },
  PAID: { bg: COLORS.successBg, fg: COLORS.success, label: 'PAID' },
  PARTIAL: { bg: COLORS.warningBg, fg: COLORS.warning, label: 'PARTIAL' },
  UNPAID: { bg: COLORS.dangerBg, fg: COLORS.danger, label: 'UDHAARI' },
};

export default function StatusBadge({ status }) {
  const key = String(status || '').toUpperCase();
  const cfg = STATUS_MAP[key] || { bg: '#e2e8f0', fg: COLORS.textMuted, label: key || 'UNKNOWN' };

  return (
    <View
      style={{
        backgroundColor: cfg.bg,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
        alignSelf: 'flex-start',
      }}
    >
      <Text style={{ color: cfg.fg, fontSize: 11, fontWeight: '700' }}>{cfg.label}</Text>
    </View>
  );
}
