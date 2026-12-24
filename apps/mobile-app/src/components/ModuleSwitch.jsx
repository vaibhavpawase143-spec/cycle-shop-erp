import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, RADIUS, SHADOW, SPACING } from '../theme';

export default function ModuleSwitch({ value = 'CYCLES', onChange, secondLabel = 'Spare Parts', secondIcon = 'construct-outline', style }) {
  return (
    <View style={[styles.wrap, SHADOW, style]}>
      {[
        { key: 'CYCLES', label: 'Cycles', icon: 'bicycle-outline' },
        { key: 'SPARE', label: secondLabel, icon: secondIcon },
      ].map((opt) => {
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
            <Ionicons name={opt.icon} size={15} color={active ? COLORS.white : COLORS.navyMid} />
            <Text style={[styles.text, active && styles.textActive]} allowFontScaling={false} numberOfLines={1}>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm,
  },
  tabActive: {
    backgroundColor: COLORS.navy,
  },
  text: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.navyMid,
  },
  textActive: {
    color: COLORS.white,
    fontWeight: '800',
  },
});
