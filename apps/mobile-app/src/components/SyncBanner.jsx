import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, MAX_FONT_SCALE, RADIUS, SPACING } from '../theme';
import { formatMinutesAgo } from '../utils/format';
import { useI18n } from '../i18n/labels';
import { PulseDot, SpinIcon } from './AnimatedUI';

export default function SyncBanner({
  online,
  label,
  lastSynced,
  lastError = null,
  pendingCount = 0,
  syncing = false,
  onPressSync,
}) {
  const { t } = useI18n();
  const isVps = String(label || '').toLowerCase().includes('vps');
  const hasError = Boolean(lastError && String(lastError).trim());

  const bg = hasError ? COLORS.dangerBg : online ? COLORS.successBg : COLORS.warningBg;
  const border = hasError ? COLORS.dangerBorder : online ? COLORS.successBorder : COLORS.warningBorder;
  const dotColor = hasError ? COLORS.danger : online ? COLORS.success : COLORS.warning;
  const textColor = hasError ? COLORS.dangerText : online ? COLORS.successText : COLORS.warningText;
  const iconName = hasError
    ? 'alert-circle-outline'
    : !online
    ? 'cloud-offline-outline'
    : isVps
    ? 'cloud-done-outline'
    : 'wifi-outline';

  const modeTranslated = isVps
    ? t('sync_online_vps', label || 'Online VPS')
    : t('sync_online_lan', label || 'Online LAN');
  const statusText = online
    ? `${modeTranslated} • ${formatMinutesAgo(lastSynced)}`
    : `${t('sync_offline', 'Offline')} • ${t('sync_last', 'Last synced')}: ${formatMinutesAgo(lastSynced)}`;

  return (
    <View style={[styles.wrap, { backgroundColor: bg, borderBottomColor: border }]}>
      <TouchableOpacity
        activeOpacity={0.82}
        onPress={onPressSync}
        disabled={syncing}
        style={styles.banner}
        accessibilityLabel="Sync status banner"
      >
        <View style={styles.left}>
          <PulseDot color={dotColor} size={7} active={online || syncing} />
          <Ionicons name={iconName} size={15} color={textColor} style={styles.icon} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              style={[styles.text, { color: textColor }]}
              numberOfLines={1}
              ellipsizeMode="tail"
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {statusText}
            </Text>
            {pendingCount > 0 ? (
              <Text
                style={[styles.subText, { color: textColor }]}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {pendingCount} pending item{pendingCount === 1 ? '' : 's'} queued for sync
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.right}>
          {pendingCount > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText} maxFontSizeMultiplier={1.1}>
                {pendingCount}
              </Text>
            </View>
          ) : null}
          <View
            style={[
              styles.syncPill,
              {
                borderColor: syncing ? COLORS.teal : border,
                backgroundColor: syncing ? COLORS.tealSoft : 'rgba(255,255,255,0.88)',
              },
            ]}
          >
            {syncing ? <PulseDot color={COLORS.teal} size={5} active={true} /> : null}
            <SpinIcon name="sync-outline" size={14} color={syncing ? COLORS.tealDark : textColor} spinning={syncing} />
            <Text
              style={[styles.syncLink, { color: syncing ? COLORS.tealDark : textColor }]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {syncing ? t('sync_syncing', 'Syncing') : t('sync_btn', 'Sync')}
            </Text>
          </View>
        </View>
      </TouchableOpacity>
      {hasError ? (
        <Text
          style={[styles.errorLine, { color: COLORS.dangerText }]}
          numberOfLines={2}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          Sync Error: {String(lastError).trim()}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderBottomWidth: 1,
    overflow: 'hidden',
    position: 'relative',
    zIndex: 10,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.screenH,
    paddingVertical: SPACING.sm,
    minHeight: SPACING.touchMin,
    gap: SPACING.sm,
  },
  errorLine: {
    fontSize: 11,
    fontWeight: '700',
    paddingHorizontal: SPACING.screenH,
    paddingBottom: SPACING.sm,
    marginTop: -2,
    lineHeight: 15,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  icon: { marginLeft: SPACING.xs, marginRight: SPACING.sm },
  text: { fontSize: 12, fontWeight: '700' },
  subText: { fontSize: 10.5, fontWeight: '600', opacity: 0.85, marginTop: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, flexShrink: 0 },
  badge: {
    backgroundColor: COLORS.navy,
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: RADIUS.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: COLORS.white, fontSize: 10, fontWeight: '800', fontVariant: ['tabular-nums'] },
  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: SPACING.md,
    minHeight: 30,
    borderRadius: RADIUS.pill,
    borderWidth: 1,
    backgroundColor: 'rgba(255,255,255,0.88)',
  },
  syncLink: { fontSize: 11.5, fontWeight: '800', includeFontPadding: false },
});
