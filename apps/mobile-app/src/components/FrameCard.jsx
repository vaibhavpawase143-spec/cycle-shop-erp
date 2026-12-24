import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';
import { formatINR } from '../utils/format';
import { AnimatedPressable } from './AnimatedUI';
import StatusBadge from './StatusBadge';

function formatCycleTitle(brandName, modelName) {
  const brand = String(brandName || '').trim();
  const model = String(modelName || '').trim();
  if (!brand) return model || 'Cycle Unit';
  if (!model) return brand;
  const brandLower = brand.toLowerCase();
  const modelLower = model.toLowerCase();
  if (modelLower.startsWith(brandLower)) return model;
  const brandWords = brand.split(/\s+/);
  const modelWords = model.split(/\s+/);
  const lastBrandWord = brandWords[brandWords.length - 1].toLowerCase();
  if (modelWords.length > 0 && modelWords[0].toLowerCase() === lastBrandWord) {
    return `${brand} ${modelWords.slice(1).join(' ')}`.trim();
  }
  return `${brand} ${model}`;
}

export default function FrameCard({ unit, isOwner = false, onPress, actionLabel, qtyLabel }) {
  if (!unit) return null;
  const selling = Number(unit.selling_price || unit.mrp || 0);
  const mrp = Number(unit.mrp || 0);
  const landing =
    isOwner && unit.landing_cost != null
      ? Number(unit.landing_cost)
      : isOwner && unit.purchase_price != null
      ? Number(unit.purchase_price)
      : null;
  const profit = isOwner && landing != null ? selling - landing : null;
  const marginPct = isOwner && profit != null && selling > 0 ? Math.round((profit / selling) * 100) : null;
  const isECycle = Boolean(unit.is_e_cycle || unit.battery_no || unit.motor_no);
  const statusKey = String(unit.status || '').toUpperCase();

  const accentColor = ['AVAILABLE', 'IN_STOCK'].includes(statusKey)
    ? COLORS.success
    : ['SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE', 'DAMAGED'].includes(statusKey)
    ? COLORS.danger
    : COLORS.warning;

  const content = (
    <View style={[styles.card, SHADOW]}>
      <View style={[styles.accentBar, { backgroundColor: accentColor }]} />
      <View style={styles.inner}>
        <View style={styles.headerRow}>
          <View style={[styles.iconBox, { backgroundColor: isECycle ? COLORS.tealSoft : COLORS.canvas }]}>
            <Ionicons
              name={isECycle ? 'flash' : 'bicycle-outline'}
              size={20}
              color={isECycle ? COLORS.teal : COLORS.navy}
            />
          </View>
          <View style={styles.titleBlock}>
            <Text
              style={styles.brandModel}
              numberOfLines={1}
              ellipsizeMode="tail"
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {formatCycleTitle(unit.brand_name, unit.model_name)}
            </Text>
            <View style={styles.frameRow}>
              <Text
                style={styles.framePill}
                numberOfLines={1}
                ellipsizeMode="middle"
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {unit.frame_number}
              </Text>
              {isECycle ? (
                <View style={styles.evTag}>
                  <Text style={styles.evTagText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    E-CYCLE
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <StatusBadge status={unit.status} />
        </View>

        <Text
          style={styles.meta}
          numberOfLines={1}
          ellipsizeMode="tail"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
        >
          {[unit.size, unit.color, unit.sku].filter(Boolean).join('  •  ') || 'Standard Specification'}
        </Text>

        {isECycle ? (
          <View style={styles.eCycleBox}>
            {[
              { icon: 'battery-charging-outline', val: unit.battery_no },
              { icon: 'flash-outline', val: unit.charger_no },
              { icon: 'cog-outline', val: unit.motor_no },
            ]
              .filter((s) => s.val && String(s.val).trim() && String(s.val).trim() !== '-')
              .map((s) => (
                <View key={s.icon} style={styles.serialChip}>
                  <Ionicons name={s.icon} size={13} color={COLORS.teal} />
                  <Text style={styles.serialText} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                    {String(s.val).trim()}
                  </Text>
                </View>
              ))}
            {![unit.battery_no, unit.charger_no, unit.motor_no].some(
              (v) => v && String(v).trim() && String(v).trim() !== '-'
            ) ? (
              <Text style={styles.serialEmpty} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                EV serials not recorded
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.priceRow}>
          <View style={styles.priceCol}>
            <Text style={styles.priceLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              Selling Price
            </Text>
            <Text
              style={styles.priceValue}
              numberOfLines={1}
              adjustsFontSizeToFit
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {formatINR(selling)}
            </Text>
          </View>

          {isOwner ? (
            <View style={styles.priceCol}>
              <Text style={styles.priceLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                MRP
              </Text>
              <Text
                style={styles.mrpValue}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {formatINR(mrp)}
              </Text>
            </View>
          ) : (
            <View style={[styles.priceCol, { alignItems: 'flex-end' }]}>
              <Text style={styles.priceLabel} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                Qty
              </Text>
              <Text
                style={styles.qtyValue}
                numberOfLines={1}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {qtyLabel || (['AVAILABLE', 'IN_STOCK'].includes(statusKey) ? '1 In Stock' : '0')}
              </Text>
            </View>
          )}
        </View>

        {isOwner && landing != null ? (
          <View
            style={[
              styles.ownerCostPill,
              {
                backgroundColor: profit >= 0 ? COLORS.successBg : COLORS.dangerBg,
                borderColor: profit >= 0 ? COLORS.successBorder : COLORS.dangerBorder,
              },
            ]}
          >
            <Ionicons
              name="lock-closed-outline"
              size={12}
              color={profit >= 0 ? COLORS.successText : COLORS.dangerText}
            />
            <Text
              style={[
                styles.ownerCostText,
                { color: profit >= 0 ? COLORS.successText : COLORS.dangerText },
              ]}
              numberOfLines={1}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              Cost {formatINR(landing)}  •  Profit {profit >= 0 ? '+' : ''}
              {formatINR(profit)}
              {marginPct != null ? ` (${marginPct}%)` : ''}
            </Text>
          </View>
        ) : null}

        {actionLabel ? (
          <View style={styles.actionPill}>
            <Text style={styles.actionText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
              {actionLabel}
            </Text>
            <Ionicons name="arrow-forward-outline" size={16} color={COLORS.white} />
          </View>
        ) : null}
      </View>
    </View>
  );

  if (onPress) {
    return (
      <AnimatedPressable onPress={onPress} scaleTo={0.98}>
        {content}
      </AnimatedPressable>
    );
  }
  return content;
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.lg,
    marginBottom: SPACING.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
  },
  accentBar: { width: 4 },
  inner: { flex: 1, padding: SPACING.md, minWidth: 0 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACING.sm + 2 },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  titleBlock: { flex: 1, minWidth: 0 },
  brandModel: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy, letterSpacing: -0.2 },
  frameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: SPACING.xs,
  },
  framePill: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.teal,
    backgroundColor: COLORS.tealSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
    overflow: 'hidden',
    maxWidth: '100%',
    fontVariant: ['tabular-nums'],
  },
  evTag: {
    backgroundColor: COLORS.indigoBg,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.xs,
  },
  evTagText: { fontSize: 9, fontWeight: '800', color: COLORS.indigo, letterSpacing: 0.4 },
  meta: { fontSize: 12, color: COLORS.textSecondary, marginTop: SPACING.sm, fontWeight: '500' },
  eCycleBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: SPACING.sm,
  },
  serialChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.xs,
    backgroundColor: COLORS.tealSoft,
    borderWidth: 1,
    borderColor: COLORS.tealBorder,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.sm,
    maxWidth: '100%',
  },
  serialText: { fontSize: 11, fontWeight: '700', color: COLORS.navy, fontVariant: ['tabular-nums'] },
  serialEmpty: { fontSize: 11, fontWeight: '500', color: COLORS.textMuted, fontStyle: 'italic' },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginTop: SPACING.md,
    paddingTop: SPACING.sm + 2,
    borderTopWidth: 1,
    borderTopColor: COLORS.canvas,
    gap: SPACING.sm,
  },
  priceCol: { flex: 1, minWidth: 0 },
  priceLabel: {
    fontSize: 10,
    color: COLORS.textMuted,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  priceValue: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.navy,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  mrpValue: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  qtyValue: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.successText,
    marginTop: 3,
    fontVariant: ['tabular-nums'],
  },
  ownerCostPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.sm + 2,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    borderWidth: 1,
  },
  ownerCostText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: SPACING.md,
    backgroundColor: COLORS.teal,
    borderRadius: RADIUS.md,
    minHeight: SPACING.touchMin,
  },
  actionText: { color: COLORS.white, fontWeight: '700', fontSize: 13 },
});
