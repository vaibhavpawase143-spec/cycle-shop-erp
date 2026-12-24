import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';
import { AnimatedPressable } from './AnimatedUI';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'];

function PinDot({ filled, error }) {
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.timing(scale, {
        toValue: filled ? 1.32 : 0.9,
        duration: 95,
        useNativeDriver: true,
      }),
      Animated.spring(scale, {
        toValue: 1,
        speed: 36,
        bounciness: 10,
        useNativeDriver: true,
      }),
    ]).start();
  }, [filled, scale]);

  return (
    <Animated.View
      style={[
        styles.dot,
        filled && styles.dotFilled,
        error && styles.dotError,
        { transform: [{ scale }] },
      ]}
    />
  );
}

export default function PinPad({
  value = '',
  onChange,
  title = 'Enter 4-Digit Offline PIN',
  shakeKey = 0,
  error = false,
}) {
  const { width, height } = useWindowDimensions();
  const shakeX = useRef(new Animated.Value(0)).current;

  const compact = height < 690 || width < 350;
  const gridWidth = Math.min(width - 72, compact ? 236 : 272);
  const gap = compact ? 10 : 12;
  const keyWidth = Math.floor((gridWidth - gap * 2) / 3);
  const keyHeight = compact ? 48 : 54;

  useEffect(() => {
    if (!shakeKey) return;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    shakeX.setValue(0);
    Animated.sequence([
      Animated.timing(shakeX, { toValue: -12, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 12, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -9, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 9, duration: 55, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: -4, duration: 45, useNativeDriver: true }),
      Animated.timing(shakeX, { toValue: 0, duration: 45, useNativeDriver: true }),
    ]).start();
  }, [shakeKey, shakeX]);

  const handlePress = (key) => {
    if (key === 'C') {
      onChange('');
    } else if (key === 'BACK') {
      onChange(value.slice(0, -1));
    } else if (value.length < 4) {
      onChange(value + key);
    }
  };

  return (
    <View style={styles.container}>
      <Text
        style={[styles.title, compact && { fontSize: 13.5, marginBottom: SPACING.md }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
      >
        {title}
      </Text>

      <Animated.View
        style={[
          styles.dotsRow,
          compact && { marginBottom: SPACING.lg },
          { transform: [{ translateX: shakeX }] },
        ]}
      >
        {[0, 1, 2, 3].map((i) => (
          <PinDot key={i} filled={i < value.length} error={error} />
        ))}
      </Animated.View>

      <View style={[styles.grid, { width: gridWidth, rowGap: gap }]}>
        {DIGITS.map((d) => {
          const isClear = d === 'C';
          const isBack = d === 'BACK';
          const isSpecial = isClear || isBack;
          return (
            <AnimatedPressable
              key={d}
              onPress={() => handlePress(d)}
              scaleTo={0.92}
              style={[
                styles.key,
                { width: keyWidth, height: keyHeight },
                isSpecial ? styles.keyMuted : SHADOW,
              ]}
              accessibilityLabel={isBack ? 'Backspace' : isClear ? 'Clear PIN' : `Digit ${d}`}
            >
              {isBack ? (
                <Ionicons name="backspace-outline" size={22} color={COLORS.navy} />
              ) : (
                <Text
                  style={[
                    styles.keyText,
                    compact && { fontSize: 19 },
                    isClear && { color: COLORS.danger, fontSize: 15 },
                  ]}
                  allowFontScaling={false}
                >
                  {d}
                </Text>
              )}
            </AnimatedPressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: 'center', width: '100%' },
  title: { fontSize: 14.5, fontWeight: '700', color: COLORS.navy, marginBottom: SPACING.lg },
  dotsRow: { flexDirection: 'row', gap: 18, marginBottom: SPACING.xl },
  dot: {
    width: 15,
    height: 15,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: COLORS.borderStrong,
    backgroundColor: COLORS.canvas,
  },
  dotFilled: {
    backgroundColor: COLORS.teal,
    borderColor: COLORS.teal,
  },
  dotError: {
    backgroundColor: COLORS.danger,
    borderColor: COLORS.danger,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  key: {
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyMuted: {
    backgroundColor: COLORS.surfaceAlt,
  },
  keyText: {
    fontSize: 21,
    fontWeight: '700',
    color: COLORS.navy,
    fontVariant: ['tabular-nums'],
  },
});
