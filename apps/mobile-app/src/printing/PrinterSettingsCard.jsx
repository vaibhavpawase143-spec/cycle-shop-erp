import React, { useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  PAPER_FORMATS,
  PRINT_TEMPLATES,
  getPrintSettings,
  savePrintSettings,
} from './printSettings';
import { pickSystemPrinter } from './printService';
import { getCachedShopProfile } from '../db/sqlite';
import BillPreviewModal from './BillPreviewModal';
import { showToast } from '../components/Toast';
import { AnimatedPressable } from '../components/AnimatedUI';
import { COLORS, MAX_FONT_SCALE, RADIUS, SHADOW, SPACING } from '../theme';

const SAMPLE_BILL = {
  invoiceNo: 'RET-SAMPLE-001',
  invoiceDate: new Date().toISOString(),
  invoiceType: 'RETAIL',
  billingMode: 'GST',
  customerName: 'Aarav Deshmukh',
  phone: '9823011223',
  customerAddress: 'MG Road, Sangamner',
  items: [
    {
      brand_name: 'Hero',
      model_name: 'Meraki 27.5T',
      size: '27.5T',
      frame_number: 'MERAKI-SAMPLE-371',
      hsn_code: '87120010',
      qty: 1,
      selling_price: 7800,
      item_discount: 0,
      gst_rate: 5,
      gst_amount: 390,
      line_total: 8190,
    },
  ],
  subtotal: 7800,
  discountAmount: 0,
  additionalCharges: 0,
  gstTotal: 390,
  roundOff: 0,
  grandTotal: 8190,
  paidAmount: 8190,
  balanceAmount: 0,
  splitPayments: { cash_amount: 8190, upi_amount: 0, bank_amount: 0 },
};

export default function PrinterSettingsCard() {
  const [settings, setSettings] = useState(null);
  const [shopProfile, setShopProfile] = useState(null);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    (async () => {
      const [saved, sp] = await Promise.all([getPrintSettings(), getCachedShopProfile()]);
      setSettings(saved);
      setShopProfile(sp);
    })();
  }, []);

  if (!settings) return null;

  const update = async (patch) => {
    Haptics.selectionAsync().catch(() => {});
    const next = await savePrintSettings(patch);
    setSettings(next);
  };

  const handleSelectPrinter = async () => {
    if (Platform.OS === 'android') {
      showToast('On Android, choose your Wi-Fi/USB/PDF printer in the Print dialog', 'info');
      return;
    }
    const printer = await pickSystemPrinter();
    if (printer) {
      await update({ selectedPrinter: printer });
      showToast(`Default printer: ${printer.name}`, 'success');
    }
  };

  return (
    <View style={[styles.card, SHADOW]}>
      <View style={styles.header}>
        <View style={styles.iconBox}>
          <Ionicons name="print-outline" size={16} color={COLORS.teal} />
        </View>
        <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          Printer &amp; Bill Format
        </Text>
      </View>

      <Text style={styles.label}>Paper Format</Text>
      <View style={styles.chipRow}>
        {PAPER_FORMATS.map((f) => {
          const active = settings.paperFormat === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => update({ paperFormat: f.key })}
            >
              <Text style={[styles.chipText, active && { color: COLORS.white }]} allowFontScaling={false}>
                {f.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={[styles.label, { marginTop: SPACING.md }]}>Bill Template</Text>
      <View style={styles.tplList}>
        {PRINT_TEMPLATES.map((t) => {
          const active = settings.templateId === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              style={[styles.tplRow, active && styles.tplRowActive]}
              onPress={() => update({ templateId: t.id, paperFormat: t.defaultPaperFormat })}
            >
              <View style={[styles.tplDot, { backgroundColor: t.accentColor }]} />
              <Text style={[styles.tplText, active && { color: COLORS.navy, fontWeight: '800' }]} numberOfLines={1}>
                {t.name}
              </Text>
              {active ? <Ionicons name="checkmark-circle" size={18} color={COLORS.teal} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={[styles.rowBetween, { marginTop: SPACING.md }]}>
        <Text style={styles.label}>Copies</Text>
        <View style={styles.copiesRow}>
          {[1, 2].map((n) => {
            const active = settings.copies === n;
            return (
              <TouchableOpacity
                key={n}
                style={[styles.copyChip, active && styles.chipActive]}
                onPress={() => update({ copies: n })}
              >
                <Text style={[styles.chipText, active && { color: COLORS.white }]} allowFontScaling={false}>
                  {n} {n === 1 ? 'Copy' : 'Copies'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.switchRow}>
        <Text style={styles.switchLbl}>Show E-Cycle Serials (Bat/Chg/Mot)</Text>
        <Switch
          value={settings.showEcycleSerials}
          onValueChange={(v) => update({ showEcycleSerials: v })}
          trackColor={{ false: COLORS.borderStrong, true: COLORS.tealLight }}
          thumbColor={settings.showEcycleSerials ? COLORS.teal : '#f1f5f9'}
        />
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.switchLbl}>Show GST / HSN Breakup</Text>
        <Switch
          value={settings.showGstBreakup}
          onValueChange={(v) => update({ showGstBreakup: v })}
          trackColor={{ false: COLORS.borderStrong, true: COLORS.tealLight }}
          thumbColor={settings.showGstBreakup ? COLORS.teal : '#f1f5f9'}
        />
      </View>
      <View style={styles.switchRow}>
        <Text style={styles.switchLbl}>Show Terms &amp; Conditions</Text>
        <Switch
          value={settings.showTerms}
          onValueChange={(v) => update({ showTerms: v })}
          trackColor={{ false: COLORS.borderStrong, true: COLORS.tealLight }}
          thumbColor={settings.showTerms ? COLORS.teal : '#f1f5f9'}
        />
      </View>

      <TouchableOpacity style={styles.printerRow} onPress={handleSelectPrinter}>
        <Ionicons name="hardware-chip-outline" size={16} color={COLORS.navyMid} />
        <Text style={styles.printerTxt} numberOfLines={1}>
          {settings.selectedPrinter?.name || (Platform.OS === 'android' ? 'Android System Print Dialog' : 'Select Default Printer')}
        </Text>
        <Ionicons name="chevron-forward-outline" size={16} color={COLORS.textMuted} />
      </TouchableOpacity>

      <AnimatedPressable style={styles.previewBtn} onPress={() => setPreviewOpen(true)}>
        <Ionicons name="eye-outline" size={17} color={COLORS.white} />
        <Text style={styles.previewBtnTxt}>Test Preview</Text>
      </AnimatedPressable>

      <BillPreviewModal
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        billData={SAMPLE_BILL}
        shopProfile={shopProfile}
        initialSettings={settings}
        onSettingsChanged={setSettings}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADIUS.xl,
    padding: SPACING.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  iconBox: {
    width: 30,
    height: 30,
    borderRadius: RADIUS.sm + 2,
    backgroundColor: COLORS.tealSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 14.5, fontWeight: '800', color: COLORS.navy },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary, marginBottom: 6 },
  chipRow: { flexDirection: 'row', gap: 6 },
  chip: {
    flex: 1,
    minHeight: 36,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  chipText: { fontSize: 12, fontWeight: '800', color: COLORS.navyMid },
  tplList: { gap: 6 },
  tplRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    minHeight: 40,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceAlt,
  },
  tplRowActive: { backgroundColor: COLORS.tealSoft, borderColor: COLORS.tealBorder },
  tplDot: { width: 10, height: 10, borderRadius: 5 },
  tplText: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.navyMid },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  copiesRow: { flexDirection: 'row', gap: 6 },
  copyChip: {
    paddingHorizontal: SPACING.md,
    minHeight: 34,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.canvas,
  },
  switchLbl: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.navy },
  printerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: SPACING.sm,
    padding: SPACING.sm + 2,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.canvas,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  printerTxt: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.navyMid },
  previewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: SPACING.md,
    minHeight: SPACING.touchMin,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.teal,
  },
  previewBtnTxt: { color: COLORS.white, fontSize: 13.5, fontWeight: '800' },
});
