import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { COLORS, MAX_FONT_SCALE, RADIUS, SPACING } from '../theme';

const STATUS_MAP = {
  AVAILABLE: { bg: COLORS.successBg, border: COLORS.successBorder, fg: COLORS.successText, dot: COLORS.success, label: 'AVAILABLE' },
  IN_STOCK: { bg: COLORS.successBg, border: COLORS.successBorder, fg: COLORS.successText, dot: COLORS.success, label: 'AVAILABLE' },
  RESERVED: { bg: COLORS.warningBg, border: COLORS.warningBorder, fg: COLORS.warningText, dot: COLORS.warning, label: 'RESERVED' },
  SOLD: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'SOLD' },
  SOLD_RETAIL: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'SOLD' },
  SOLD_WHOLESALE: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'SOLD (W)' },
  RETURNED: { bg: COLORS.warningBg, border: COLORS.warningBorder, fg: COLORS.warningText, dot: COLORS.warning, label: 'RETURNED' },
  DAMAGED: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'DAMAGED' },
  PENDING: { bg: COLORS.warningBg, border: COLORS.warningBorder, fg: COLORS.warningText, dot: COLORS.warning, label: 'QUEUED' },
  SYNCED: { bg: COLORS.successBg, border: COLORS.successBorder, fg: COLORS.successText, dot: COLORS.success, label: 'SYNCED' },
  CONFLICT: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'CONFLICT' },
  FAILED: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'FAILED' },
  PAID: { bg: COLORS.successBg, border: COLORS.successBorder, fg: COLORS.successText, dot: COLORS.success, label: 'PAID' },
  PARTIAL: { bg: COLORS.warningBg, border: COLORS.warningBorder, fg: COLORS.warningText, dot: COLORS.warning, label: 'PARTIAL' },
  UNPAID: { bg: COLORS.dangerBg, border: COLORS.dangerBorder, fg: COLORS.dangerText, dot: COLORS.danger, label: 'UDHAARI' },
  RESOLVED: { bg: COLORS.infoBg, border: COLORS.infoBorder, fg: COLORS.info, dot: COLORS.info, label: 'RESOLVED' },
};

export default function StatusBadge({ status }) {
  const key = String(status || '').toUpperCase();
  const cfg = STATUS_MAP[key] || {
    bg: COLORS.surfaceAlt,
    border: COLORS.borderStrong,
    fg: COLORS.textSecondary,
    dot: COLORS.textMuted,
    label: key || 'UNKNOWN',
  };

  return (
    <View style={[styles.pill, { backgroundColor: cfg.bg, borderColor: cfg.border }]}>
      <View style={[styles.dot, { backgroundColor: cfg.dot }]} />
      <Text
        style={[styles.label, { color: cfg.fg }]}
        numberOfLines={1}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {cfg.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    alignSelf: 'flex-start',
    flexShrink: 0,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  label: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
});
