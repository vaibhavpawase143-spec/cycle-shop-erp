import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW_LG, SPACING } from '../theme';

let toastListener = null;

export function showToast(messageOrOpts, maybeType = 'success') {
  const opts =
    typeof messageOrOpts === 'string'
      ? { message: messageOrOpts, type: maybeType }
      : messageOrOpts || {};
  if (!opts.message) return;
  if (toastListener) {
    toastListener({
      id: Date.now() + Math.random(),
      message: String(opts.message),
      type: opts.type || 'success',
      duration: Number(opts.duration || 2600),
    });
  }
}

export function ToastHost() {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState(null);
  const translateY = useRef(new Animated.Value(80)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const timerRef = useRef(null);

  const dismiss = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    Animated.parallel([
      Animated.timing(translateY, { toValue: 80, duration: 180, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }),
    ]).start(() => setToast(null));
  };

  useEffect(() => {
    toastListener = (next) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      setToast(next);
      translateY.setValue(48);
      opacity.setValue(0);

      if (next.type === 'error') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      } else if (next.type === 'warning') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      Animated.parallel([
        Animated.spring(translateY, { toValue: 0, speed: 24, bounciness: 6, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }),
      ]).start();

      timerRef.current = setTimeout(dismiss, next.duration || 2600);
    };
    return () => {
      toastListener = null;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [opacity, translateY]);

  if (!toast) return null;

  const styleMap = {
    success: { bg: COLORS.navy, icon: 'checkmark-circle', color: COLORS.tealBright },
    warning: { bg: '#78350f', icon: 'alert-circle', color: '#fde68a' },
    error: { bg: '#991b1b', icon: 'close-circle', color: '#fecaca' },
    info: { bg: COLORS.navyMid, icon: 'information-circle', color: COLORS.tealLight },
  };
  const cfg = styleMap[toast.type] || styleMap.success;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.overlay,
        { bottom: Math.max(insets.bottom + 72, 82) },
      ]}
    >
      <Animated.View
        style={[
          styles.pill,
          SHADOW_LG,
          { backgroundColor: cfg.bg, opacity, transform: [{ translateY }] },
        ]}
      >
        <Ionicons name={cfg.icon} size={19} color={cfg.color} />
        <Text
          style={styles.text}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {toast.message}
        </Text>
        <TouchableOpacity onPress={dismiss} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="close-outline" size={18} color={COLORS.textMuted} />
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: SPACING.screenH,
    right: SPACING.screenH,
    alignItems: 'center',
    zIndex: 9999,
    elevation: 20,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: SPACING.sm + 3,
    borderRadius: RADIUS.pill,
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  text: {
    flexShrink: 1,
    color: COLORS.white,
    fontSize: 12.5,
    fontWeight: '700',
    lineHeight: 17,
  },
});
