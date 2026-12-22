import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, SHADOW } from '../theme';
import { formatINR } from '../utils/format';
import StatusBadge from './StatusBadge';

export default function FrameCard({ unit, isOwner = false, onPress, actionLabel }) {
  if (!unit) return null;
  const selling = Number(unit.selling_price || unit.mrp || 0);
  const landing = unit.landing_cost != null ? Number(unit.landing_cost) : unit.purchase_price != null ? Number(unit.purchase_price) : null;
  const profit = isOwner && landing != null ? selling - landing : null;
  const isECycle = Boolean(unit.is_e_cycle || unit.battery_no || unit.motor_no);

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.85 : 1}
      onPress={onPress}
      style={[styles.card, SHADOW]}
    >
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandModel} numberOfLines={1}>
            {unit.brand_name ? `${unit.brand_name} ` : ''}
            {unit.model_name || 'Cycle Unit'}
          </Text>
          <Text style={styles.frame}>Frame: {unit.frame_number}</Text>
        </View>
        <StatusBadge status={unit.status} />
      </View>

      <Text style={styles.meta}>
        {[unit.size, unit.color, unit.sku].filter(Boolean).join(' • ') || 'Standard Spec'}
      </Text>

      {isECycle ? (
        <View style={styles.eCycleBox}>
          <Text style={styles.eCycleTitle}>E-Cycle Serials</Text>
          <Text style={styles.eCycleText}>
            Bat: {unit.battery_no || '—'}  |  Chg: {unit.charger_no || '—'}  |  Mot: {unit.motor_no || '—'}
          </Text>
        </View>
      ) : null}

      <View style={styles.priceRow}>
        <View>
          <Text style={styles.priceLabel}>Selling Price</Text>
          <Text style={styles.priceValue}>{formatINR(selling)}</Text>
        </View>
        <View>
          <Text style={styles.priceLabel}>MRP</Text>
          <Text style={styles.mrpValue}>{formatINR(unit.mrp)}</Text>
        </View>
        {isOwner && landing != null ? (
          <View>
            <Text style={styles.priceLabel}>Landing / Profit</Text>
            <Text style={[styles.profitValue, { color: profit >= 0 ? COLORS.success : COLORS.danger }]}>
              {formatINR(landing)} / {profit >= 0 ? '+' : ''}
              {formatINR(profit)}
            </Text>
          </View>
        ) : null}
      </View>

      {actionLabel ? (
        <View style={styles.actionPill}>
          <Text style={styles.actionText}>{actionLabel}</Text>
        </View>
      ) : null}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  brandModel: { fontSize: 15, fontWeight: '700', color: COLORS.navy },
  frame: { fontSize: 13, fontWeight: '600', color: COLORS.teal, marginTop: 2 },
  meta: { fontSize: 12, color: COLORS.textMuted, marginTop: 6 },
  eCycleBox: {
    backgroundColor: '#f0fdfa',
    borderRadius: 8,
    padding: 8,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#99f6e4',
  },
  eCycleTitle: { fontSize: 11, fontWeight: '700', color: COLORS.teal },
  eCycleText: { fontSize: 11, color: COLORS.navy, marginTop: 2 },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  priceLabel: { fontSize: 10, color: COLORS.textMuted, textTransform: 'uppercase' },
  priceValue: { fontSize: 15, fontWeight: '800', color: COLORS.navy },
  mrpValue: { fontSize: 13, fontWeight: '600', color: COLORS.textMuted },
  profitValue: { fontSize: 12, fontWeight: '700' },
  actionPill: {
    marginTop: 10,
    backgroundColor: COLORS.teal,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  actionText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
