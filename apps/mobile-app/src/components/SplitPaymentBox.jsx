import React from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';
import { formatINR } from '../utils/format';
import { AnimatedPressable } from './AnimatedUI';

export default function SplitPaymentBox({ grandTotal = 0, cash, upi, bank, onChange }) {
  const cashNum = Math.max(0, Number(cash || 0));
  const upiNum = Math.max(0, Number(upi || 0));
  const bankNum = Math.max(0, Number(bank || 0));
  const totalNum = Math.max(0, Number(grandTotal || 0));
  const paid = Number((cashNum + upiNum + bankNum).toFixed(2));
  const due = Number(Math.max(0, totalNum - paid).toFixed(2));
  const progressPct = totalNum > 0 ? Math.min(100, (paid / totalNum) * 100) : 0;

  return (
    <View style={[styles.box, SHADOW]}>
      <View style={styles.topRow}>
        <View style={styles.titleWrap}>
          <Ionicons name="wallet-outline" size={18} color={COLORS.navy} />
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Split Payment
          </Text>
        </View>
        <View style={styles.quickRow}>
          <AnimatedPressable
            style={styles.quickBtn}
            onPress={() => onChange({ cash: String(totalNum), upi: '0', bank: '0' })}
          >
            <Text style={styles.quickText} maxFontSizeMultiplier={1.1}>
              Cash
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={styles.quickBtn}
            onPress={() => onChange({ cash: '0', upi: String(totalNum), bank: '0' })}
          >
            <Text style={styles.quickText} maxFontSizeMultiplier={1.1}>
              UPI
            </Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={[styles.quickBtn, styles.quickBtnDue]}
            onPress={() => onChange({ cash: '0', upi: '0', bank: '0' })}
          >
            <Text style={[styles.quickText, { color: COLORS.dangerText }]} maxFontSizeMultiplier={1.1}>
              Due
            </Text>
          </AnimatedPressable>
        </View>
      </View>

      <View style={styles.inputRow}>
        <View style={styles.col}>
          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Cash (INR)
          </Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={String(cash ?? '')}
            onChangeText={(v) => onChange({ cash: v, upi, bank })}
            placeholder="0"
            placeholderTextColor={COLORS.textMuted}
          />
        </View>
        <View style={styles.col}>
          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            UPI (INR)
          </Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={String(upi ?? '')}
            onChangeText={(v) => onChange({ cash, upi: v, bank })}
            placeholder="0"
            placeholderTextColor={COLORS.textMuted}
          />
        </View>
        <View style={styles.col}>
          <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Bank (INR)
          </Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={String(bank ?? '')}
            onChangeText={(v) => onChange({ cash, upi, bank: v })}
            placeholder="0"
            placeholderTextColor={COLORS.textMuted}
          />
        </View>
      </View>

      <View style={styles.progressTrack}>
        <View
          style={[
            styles.progressFill,
            {
              width: `${progressPct}%`,
              backgroundColor: due <= 0 ? COLORS.success : COLORS.teal,
            },
          ]}
        />
      </View>

      <View style={styles.summaryRow}>
        <Text
          style={styles.paidText}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          Paid: {formatINR(paid)}
        </Text>
        <Text
          style={[styles.dueText, { color: due > 0 ? COLORS.danger : COLORS.success }]}
          numberOfLines={1}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {due > 0 ? `Due: ${formatINR(due)}` : 'Fully Settled'}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  topRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  titleWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 14, fontWeight: '700', color: COLORS.navy },
  quickRow: { flexDirection: 'row', gap: 6 },
  quickBtn: {
    backgroundColor: COLORS.tealSoft,
    paddingHorizontal: SPACING.md,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: RADIUS.sm,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
  },
  quickBtnDue: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
  },
  quickText: { fontSize: 11.5, fontWeight: '800', color: COLORS.tealDark },
  inputRow: { flexDirection: 'row', gap: SPACING.sm },
  col: { flex: 1, minWidth: 0 },
  label: { fontSize: 11, color: COLORS.textSecondary, marginBottom: 6, fontWeight: '700' },
  input: {
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: RADIUS.md,
    paddingHorizontal: SPACING.sm + 2,
    minHeight: SPACING.touchMin,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
    backgroundColor: COLORS.surfaceAlt,
    fontVariant: ['tabular-nums'],
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.canvas,
    marginTop: SPACING.md,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 3 },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  paidText: { fontSize: 13, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  dueText: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
