import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../theme';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];

export default function PinPad({ value = '', onChange, title = 'Enter 4-Digit Offline PIN' }) {
  const handlePress = (key) => {
    if (key === 'C') {
      onChange('');
    } else if (key === '⌫') {
      onChange(value.slice(0, -1));
    } else if (value.length < 4) {
      onChange(value + key);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.dotsRow}>
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={[styles.dot, i < value.length && styles.dotFilled]}
          />
        ))}
      </View>
      <View style={styles.grid}>
        {DIGITS.map((d) => (
          <TouchableOpacity
            key={d}
            style={styles.key}
            onPress={() => handlePress(d)}
            activeOpacity={0.7}
          >
            <Text style={styles.keyText}>{d}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', width: '100%' },
  title: { fontSize: 15, fontWeight: '700', color: COLORS.navy, marginBottom: 14 },
  dotsRow: { flexDirection: 'row', gap: 16, marginBottom: 22 },
  dot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.navy,
    backgroundColor: 'transparent',
  },
  dotFilled: { backgroundColor: COLORS.teal, borderColor: COLORS.teal },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    width: 240,
    justifyContent: 'space-between',
    gap: 10,
  },
  key: {
    width: 72,
    height: 54,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 20, fontWeight: '700', color: COLORS.navy },
});
