import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

const LOGO_SRC = require('../../assets/splash-icon.png');

export default function BrandLogo({ size = 72, style }) {
  return (
    <View style={[styles.wrap, { width: size, height: size, borderRadius: size / 2 }, style]}>
      <Image source={LOGO_SRC} style={{ width: size, height: size, borderRadius: size / 2 }} resizeMode="contain" />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
