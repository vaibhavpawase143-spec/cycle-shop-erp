import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';

export function FadeInView({ children, delay = 0, duration = 220, distance = 10, style }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(distance)).current;

  useEffect(() => {
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [delay, distance, duration, opacity, translateY]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

export function AnimatedPressable({
  children,
  onPress,
  disabled = false,
  style,
  containerStyle,
  scaleTo = 0.97,
  activeOpacity = 0.9,
  haptic = true,
  hitSlop,
  accessibilityLabel,
}) {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    if (disabled) return;
    Animated.spring(scale, {
      toValue: scaleTo,
      useNativeDriver: true,
      speed: 50,
      bounciness: 4,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 40,
      bounciness: 6,
    }).start();
  };

  const handlePress = (e) => {
    if (disabled) return;
    if (haptic) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    onPress?.(e);
  };

  return (
    <Pressable
      onPress={handlePress}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [containerStyle, pressed && !disabled ? { opacity: activeOpacity } : null]}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

export const PressScale = AnimatedPressable;

export function PulseDot({ color = COLORS.success, size = 8, active = true }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      pulse.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1050,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 850,
          easing: Easing.in(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [active, pulse]);

  const haloScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.15] });
  const haloOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });

  return (
    <View style={{ width: size * 2, height: size * 2, alignItems: 'center', justifyContent: 'center' }}>
      {active ? (
        <Animated.View
          style={{
            position: 'absolute',
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: color,
            opacity: haloOpacity,
            transform: [{ scale: haloScale }],
          }}
        />
      ) : null}
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: color,
        }}
      />
    </View>
  );
}

export function SpinIcon({ name = 'sync-outline', size = 16, color = COLORS.white, spinning = false }) {
  const rot = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!spinning) {
      rot.stopAnimation();
      rot.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(rot, {
        toValue: 1,
        duration: 850,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [rot, spinning]);

  const spin = rot.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <Animated.View style={{ transform: [{ rotate: spin }] }}>
      <Ionicons name={name} size={size} color={color} />
    </Animated.View>
  );
}

export function ScanLaser({ height = 140, color = COLORS.tealBright }) {
  const pos = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pos, {
          toValue: Math.max(0, height - 12),
          duration: 1450,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pos, {
          toValue: 0,
          duration: 1450,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [height, pos]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.laser,
        {
          backgroundColor: color,
          shadowColor: color,
          transform: [{ translateY: pos }],
        },
      ]}
    />
  );
}

export function LogoHalo({ size = 80, children }) {
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(glow, {
          toValue: 1,
          duration: 2100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(glow, {
          toValue: 0,
          duration: 2100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [glow]);

  const scale = glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.09] });
  const opacity = glow.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.7] });

  return (
    <View style={{ width: size + 20, height: size + 20, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={{
          position: 'absolute',
          width: size + 16,
          height: size + 16,
          borderRadius: (size + 16) / 2,
          borderWidth: 1.5,
          borderColor: 'rgba(94, 234, 212, 0.55)',
          backgroundColor: 'rgba(20, 184, 166, 0.12)',
          opacity,
          transform: [{ scale }],
        }}
      />
      {children}
    </View>
  );
}

export function SkeletonCard({ lines = 2, style }) {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 700,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <View style={[styles.skelCard, SHADOW, style]}>
      <Animated.View style={[styles.skelAvatar, { opacity: pulse }]} />
      <View style={{ flex: 1, gap: 8 }}>
        <Animated.View style={[styles.skelLine, { width: '62%', opacity: pulse }]} />
        {lines >= 2 ? <Animated.View style={[styles.skelLineSm, { width: '84%', opacity: pulse }]} /> : null}
        {lines >= 3 ? <Animated.View style={[styles.skelLineSm, { width: '44%', opacity: pulse }]} /> : null}
      </View>
    </View>
  );
}

export function TabTransition({ children, transitionKey, style }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const translateY = useRef(new Animated.Value(6)).current;

  useEffect(() => {
    opacity.setValue(0);
    translateY.setValue(6);
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 190,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 190,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [opacity, translateY, transitionKey]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

export function EmptyState({ icon = 'file-tray-outline', title, subtitle, actionLabel, onAction, color = COLORS.teal }) {
  return (
    <FadeInView style={[styles.emptyWrap, SHADOW]}>
      <View style={[styles.emptyIconCircle, { backgroundColor: COLORS.canvas }]}>
        <Ionicons name={icon} size={32} color={color} />
      </View>
      <Text style={styles.emptyTitle} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.emptySub} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {subtitle}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <AnimatedPressable onPress={onAction} style={[styles.emptyBtn, { backgroundColor: color }]}>
          <Text style={styles.emptyBtnText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            {actionLabel}
          </Text>
        </AnimatedPressable>
      ) : null}
    </FadeInView>
  );
}

const styles = StyleSheet.create({
  laser: {
    position: 'absolute',
    left: 10,
    right: 10,
    top: 6,
    height: 2.5,
    borderRadius: 2,
    opacity: 0.92,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 6,
    elevation: 3,
  },
  skelCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.md,
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
    marginBottom: SPACING.sm,
  },
  skelAvatar: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.md,
    backgroundColor: '#e2e8f0',
  },
  skelLine: {
    height: 12,
    borderRadius: 6,
    backgroundColor: '#e2e8f0',
  },
  skelLineSm: {
    height: 9,
    borderRadius: 5,
    backgroundColor: '#edf2f7',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: SPACING.xxl,
    paddingHorizontal: SPACING.xl,
    marginTop: SPACING.sm,
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: SPACING.xs,
    lineHeight: 18,
  },
  emptyBtn: {
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 10,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBtnText: {
    color: COLORS.white,
    fontSize: 13,
    fontWeight: '700',
  },
});
