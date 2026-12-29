import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import {
  PAPER_FORMATS,
  PRINT_LANGUAGES,
  buildTemplateChoices,
  getPrintSettings,
  resolveActiveTemplate,
  savePrintSettings,
} from './printSettings';
import { pickSystemPrinter } from './printService';
import { getCachedInvoiceTemplates, getCachedShopProfile } from '../db/sqlite';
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
  customerAddress: '42, MG Road, Near Bus Stand',
  customerCity: 'Sangamner',
  salesmanName: 'Showroom Staff',
  customerCurrentBalance: 3500,
  items: [
    {
      brand_name: 'Hero Lectro',
      model_name: 'C5X Alloy E-Cycle',
      size: '27.5T',
      color: 'Matte Black',
      frame_number: 'LECTRO-C5X-26001',
      e_cycle_serials_json: { battery_no: 'BAT-99201', motor_no: 'MOT-55102', charger_no: 'CHG-1102' },
      hsn_code: '87116010',
      mrp: 29999,
      qty: 1,
      selling_price: 28000,
      item_discount: 1000,
      gst_rate: 5,
      gst_amount: 1285.71,
      line_total: 27000,
    },
    {
      brand_name: 'Hero',
      model_name: 'Sprint Junior 16T',
      size: '16T',
      color: 'Blue',
      frame_number: 'HERO-SJ16-00419',
      hsn_code: '87120010',
      mrp: 3990,
      qty: 1,
      selling_price: 1500,
      item_discount: 0,
      gst_rate: 5,
      gst_amount: 71.43,
      line_total: 1500,
    },
  ],
  subtotal: 29500,
  discountAmount: 1000,
  additionalCharges: 250,
  cgstAmount: 684.52,
  sgstAmount: 684.53,
  igstAmount: 0,
  roundOff: 0,
  grandTotal: 28750,
  paidAmount: 25250,
  balanceAmount: 3500,
  payments: [
    { payment_mode: 'UPI', amount: 15250 },
    { payment_mode: 'CASH', amount: 10000 },
  ],
};

export default function PrinterSettingsCard() {
  const [settings, setSettings] = useState(null);
  const [shopProfile, setShopProfile] = useState(null);
  const [syncedTemplates, setSyncedTemplates] = useState([]);
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => {
    (async () => {
      const [saved, sp, tpls] = await Promise.all([
        getPrintSettings(),
        getCachedShopProfile(),
        getCachedInvoiceTemplates().catch(() => []),
      ]);
      setSettings(saved);
      setShopProfile(sp);
      setSyncedTemplates(Array.isArray(tpls) ? tpls : []);
    })();
  }, []);

  const templateChoices = useMemo(
    () => buildTemplateChoices(syncedTemplates),
    [syncedTemplates]
  );

  const activeTemplate = useMemo(
    () => (settings ? resolveActiveTemplate(settings, syncedTemplates) : null),
    [settings, syncedTemplates]
  );

  if (!settings) return null;

  const activeId = activeTemplate?.id ? String(activeTemplate.id) : settings.templateId;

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
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
            Printer &amp; Bill Format
          </Text>
          {syncedTemplates.length > 0 ? (
            <Text style={styles.syncedNote}>
              {syncedTemplates.length} Desktop EXE template{syncedTemplates.length === 1 ? '' : 's'} synced
            </Text>
          ) : null}
        </View>
      </View>

      <Text style={styles.label}>Bill Print Language</Text>
      <View style={[styles.chipRow, { marginBottom: SPACING.md }]}>
        {PRINT_LANGUAGES.map((l) => {
          const active = settings.printLanguage === l.key;
          return (
            <TouchableOpacity
              key={l.key}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => update({ printLanguage: l.key })}
            >
              <Text style={[styles.chipText, active && { color: COLORS.white }]} allowFontScaling={false}>
                {l.label}
              </Text>
            </TouchableOpacity>
          );
        })}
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
        {templateChoices.map((t) => {
          const active = activeId === t.id;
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
              {t.isDefault ? (
                <View style={styles.defaultTag}>
                  <Text style={styles.defaultTagTxt} allowFontScaling={false}>
                    {t.isSyncedExe ? 'EXE DEFAULT' : 'DEFAULT'}
                  </Text>
                </View>
              ) : null}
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
  syncedNote: { fontSize: 11, fontWeight: '600', color: COLORS.tealDark, marginTop: 1 },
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
  defaultTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: COLORS.navy,
  },
  defaultTagTxt: { color: COLORS.white, fontSize: 9, fontWeight: '800', letterSpacing: 0.3 },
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
