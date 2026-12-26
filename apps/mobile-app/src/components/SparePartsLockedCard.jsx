import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';
import { FadeInView } from './AnimatedUI';

export default function SparePartsLockedCard({ currentPlan = '', message = '' }) {
  return (
    <FadeInView duration={220} style={[styles.card, SHADOW]}>
      <View style={styles.iconCircle}>
        <Ionicons name="lock-closed-outline" size={30} color={COLORS.warningText} />
      </View>
      <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Spare Parts Module Locked
      </Text>
      {currentPlan ? (
        <View style={styles.planBadge}>
          <Text style={styles.planText} allowFontScaling={false}>
            Current Plan: {currentPlan}
          </Text>
        </View>
      ) : null}
      <Text style={styles.desc} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {message ||
          'Spare Parts billing, PC/PR pair split, stocktake, returns, and GRN require a plan with Spare Parts enabled. Contact Tech Vision to upgrade.'}
      </Text>
    </FadeInView>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: SPACING.screenH,
    marginTop: SPACING.lg,
    backgroundColor: COLORS.warningBg,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: RADIUS.xl,
    padding: SPACING.xl,
    alignItems: 'center',
    gap: SPACING.sm,
  },
  iconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.xs,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.warningText,
    textAlign: 'center',
  },
  planBadge: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.warningBorder,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACING.md,
    paddingVertical: 4,
  },
  planText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.warningText,
  },
  desc: {
    fontSize: 12.5,
    color: COLORS.warningText,
    textAlign: 'center',
    lineHeight: 18,
    marginTop: SPACING.xs,
  },
});
