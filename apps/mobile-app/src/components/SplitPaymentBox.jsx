import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../theme';
import { formatINR } from '../utils/format';

export default function SplitPaymentBox({ grandTotal = 0, cash, upi, bank, onChange }) {
  const cashNum = Number(cash || 0);
  const upiNum = Number(upi || 0);
  const bankNum = Number(bank || 0);
  const paid = cashNum + upiNum + bankNum;
  const due = Math.max(0, Number(grandTotal || 0) - paid);

  return (
    <View style={styles.box}>
      <View style={styles.topRow}>
        <Text style={styles.title}>Split Payment</Text>
        <View style={styles.quickRow}>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => onChange({ cash: String(grandTotal), upi: '0', bank: '0' })}
          >
            <Text style={styles.quickText}>Full Cash</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => onChange({ cash: '0', upi: String(grandTotal), bank: '0' })}
          >
            <Text style={styles.quickText}>Full UPI</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.quickBtn}
            onPress={() => onChange({ cash: '0', upi: '0', bank: '0' })}
          >
            <Text style={styles.quickText}>Full Due</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.inputRow}>
        <View style={styles.col}>
          <Text style={styles.label}>Cash (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={String(cash ?? '')}
            onChangeText={(v) => onChange({ cash: v, upi, bank })}
            placeholder="0"
          />
        </View>
        <View style={styles.col}>
          <Text style={styles.label}>UPI (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={String(upi ?? '')}
            onChangeText={(v) => onChange({ cash, upi: v, bank })}
            placeholder="0"
          />
        </View>
        <View style={styles.col}>
          <Text style={styles.label}>Bank (₹)</Text>
          <TextInput
            style={styles.input}
            keyboardType="numeric"
            value={String(bank ?? '')}
            onChangeText={(v) => onChange({ cash, upi, bank: v })}
            placeholder="0"
          />
        </View>
      </View>

      <View style={styles.summaryRow}>
        <Text style={styles.paidText}>Paid: {formatINR(paid)}</Text>
        <Text style={[styles.dueText, { color: due > 0 ? COLORS.danger : COLORS.success }]}>
          Due (Udhaari): {formatINR(due)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 10,
  },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  title: { fontSize: 14, fontWeight: '700', color: COLORS.navy },
  quickRow: { flexDirection: 'row', gap: 6 },
  quickBtn: {
    backgroundColor: COLORS.surface,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickText: { fontSize: 11, fontWeight: '700', color: COLORS.navy },
  inputRow: { flexDirection: 'row', gap: 8 },
  col: { flex: 1 },
  label: { fontSize: 11, color: COLORS.textMuted, marginBottom: 4, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.navy,
    backgroundColor: '#fff',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  paidText: { fontSize: 13, fontWeight: '700', color: COLORS.navy },
  dueText: { fontSize: 13, fontWeight: '700' },
});
