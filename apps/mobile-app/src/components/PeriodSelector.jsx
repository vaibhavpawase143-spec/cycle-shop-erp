import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useI18n } from '../i18n/labels';
import { COLORS, RADIUS, SHADOW, SPACING } from '../theme';

export default function PeriodSelector({ value = 'today', onChange, options, style }) {
  const { t } = useI18n();
  const resolvedOptions = options || [
    { key: 'today', label: t('period_today', 'Today') },
    { key: 'week', label: t('period_week', 'Weekly') },
    { key: 'month', label: t('period_month', 'Monthly') },
    { key: 'all', label: t('period_all', 'All') },
  ];
  return (
    <View style={[styles.wrap, SHADOW, style]}>
      {resolvedOptions.map((opt) => {
        const active = value === opt.key;
        return (
          <TouchableOpacity
            key={opt.key}
            style={[styles.tab, active && styles.tabActive]}
            activeOpacity={0.82}
            onPress={() => {
              if (!active) {
                Haptics.selectionAsync().catch(() => {});
                onChange?.(opt.key);
              }
            }}
          >
            <Text
              style={[styles.text, active && styles.textActive]}
              allowFontScaling={false}
              numberOfLines={1}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: 4,
    borderWidth: 1,
    borderColor: COLORS.border,
    gap: 4,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    minHeight: 38,
    paddingHorizontal: SPACING.xs,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabActive: {
    backgroundColor: COLORS.teal,
  },
  text: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textSecondary,
    includeFontPadding: false,
  },
  textActive: {
    color: COLORS.white,
    fontWeight: '800',
  },
});
