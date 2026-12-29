import * as SecureStore from 'expo-secure-store';

const STORAGE_KEY = 'cyclepro_print_settings';

export const PAPER_FORMATS = [
  { key: 'A4', label: 'A4', sub: 'Standard Full Page' },
  { key: 'A5', label: 'A5', sub: 'Half Page' },
  { key: 'THERMAL_80', label: '80mm', sub: 'Thermal Receipt' },
  { key: 'THERMAL_58', label: '58mm', sub: 'Compact Thermal' },
];

export const PRINT_LANGUAGES = [
  { key: 'en', label: 'English' },
  { key: 'mr', label: 'मराठी' },
];

export const PRINT_TEMPLATES = [
  {
    id: 'classic_boxed_gst_a4',
    desktopKey: 'CLASSIC_BOXED_A4',
    name: 'Classic Boxed GST A4',
    shortName: 'Classic Boxed A4',
    defaultPaperFormat: 'A4',
    paper_size: 'A4',
    layoutStyle: 'CLASSIC_BOXED',
    layout_style: 'CLASSIC_BOXED',
    accentColor: '#0F3D91',
    borderStyle: 'SOLID',
    fontFamily: 'SANS',
    dealerSubtitle: 'Complete Bicycles & E-Cycles Showroom',
    invoiceTitle: 'TAX INVOICE',
    authSignLabel: 'Authorized Signatory',
    terms: [
      '1. Complete bicycles & e-cycles sold in PCS only.',
      '2. Warranty valid on manufacturing defects as per brand terms.',
      '3. Goods once sold will not be taken back without prior inspection.',
    ],
    greeting: 'Thank you for riding with us! Visit again for free first-month tune-up.',
  },
  {
    id: 'traditional_vyapari_a4',
    desktopKey: 'TRADITIONAL_VYAPARI_A4',
    name: 'Traditional Vyapari Stationery A4',
    shortName: 'Vyapari A4',
    defaultPaperFormat: 'A4',
    paper_size: 'A4',
    layoutStyle: 'TRADITIONAL_VYAPARI',
    layout_style: 'TRADITIONAL_VYAPARI',
    accentColor: '#7C2D12',
    borderStyle: 'DOUBLE',
    fontFamily: 'SERIF',
    dealerSubtitle: 'Authorised Multi-Brand Bicycle & E-Cycle Dealers',
    invoiceTitle: 'CASH / CREDIT MEMO',
    authSignLabel: 'For Showroom (Proprietor)',
    terms: [
      '1. Goods once sold will not be taken back or exchanged.',
      '2. Frame & E-Cycle Battery warranty strictly as per company policy.',
      '3. Interest @ 18% p.a. will be charged on overdue bills.',
    ],
    greeting: 'Subject to Local Jurisdiction • Thank you, Visit Again!',
  },
  {
    id: 'thermal_80mm',
    desktopKey: 'THERMAL_80MM',
    name: '80mm Thermal POS Receipt',
    shortName: 'Thermal 80mm',
    defaultPaperFormat: 'THERMAL_80',
    paper_size: 'THERMAL_80MM',
    layoutStyle: 'MODERN_CLEAN',
    layout_style: 'MODERN_CLEAN',
    accentColor: '#0F172A',
    borderStyle: 'NONE',
    fontFamily: 'MONO',
    dealerSubtitle: 'Complete Bicycles & E-Cycles',
    invoiceTitle: 'RETAIL CASH RECEIPT',
    authSignLabel: 'Cashier',
    terms: [
      '1. Exchange within 7 days in unused condition.',
      '2. Warranty valid with original bill only.',
    ],
    greeting: 'Thank you for shopping! Ride Safe.',
  },
];

export const DEFAULT_PRINT_SETTINGS = {
  paperFormat: 'A4',
  templateId: 'classic_boxed_gst_a4',
  printLanguage: 'en',
  selectedPrinter: null,
  showEcycleSerials: true,
  showGstBreakup: true,
  showTerms: true,
  copies: 1,
};

export function mapDesktopPaperSize(paperSize) {
  const s = String(paperSize || 'A4').toUpperCase();
  if (s === '58MM' || s === 'THERMAL_58') return 'THERMAL_58';
  if (s === 'THERMAL_80MM' || s === '80MM' || s === 'THERMAL_80') return 'THERMAL_80';
  if (s === 'A5') return 'A5';
  return 'A4';
}

export function getTemplateById(templateId) {
  return PRINT_TEMPLATES.find((t) => t.id === templateId || t.desktopKey === templateId) || PRINT_TEMPLATES[0];
}

export function buildTemplateChoices(syncedTemplates = []) {
  if (Array.isArray(syncedTemplates) && syncedTemplates.length > 0) {
    return syncedTemplates.map((st) => {
      const accent = st?.config_json?.branding?.accent_color || '#0F3D91';
      return {
        id: String(st.id),
        name: st.template_name || 'Saved EXE Template',
        shortName: String(st.template_name || 'EXE Template').replace(/\s+Stationery|\s+GST|\s+POS Receipt/gi, '').trim(),
        defaultPaperFormat: mapDesktopPaperSize(st.paper_size),
        layoutStyle: String(st.layout_style || 'CLASSIC_BOXED').toUpperCase(),
        accentColor: accent,
        isDefault: Boolean(st.is_default),
        isSyncedExe: true,
        raw: st,
      };
    });
  }
  return PRINT_TEMPLATES.map((t) => ({
    ...t,
    isDefault: t.id === 'classic_boxed_gst_a4',
    isSyncedExe: false,
    raw: null,
  }));
}

export function resolveActiveTemplate(settings = {}, syncedTemplates = []) {
  const targetId = settings?.templateId ? String(settings.templateId) : '';
  if (Array.isArray(syncedTemplates) && syncedTemplates.length > 0) {
    const exact = syncedTemplates.find((t) => String(t.id) === targetId);
    if (exact) return exact;
    const byName = syncedTemplates.find((t) => {
      const fallback = getTemplateById(targetId);
      return (
        String(t.layout_style || '').toUpperCase() === fallback.layoutStyle ||
        String(t.template_name || '').toLowerCase() === fallback.name.toLowerCase()
      );
    });
    if (targetId && !PRINT_TEMPLATES.some((p) => p.id === targetId || p.desktopKey === targetId) && byName) {
      return byName;
    }
    const def = syncedTemplates.find((t) => t.is_default) || syncedTemplates[0];
    if (def && (!targetId || targetId === 'classic_boxed_gst_a4')) return def;
    if (byName) return byName;
    return def;
  }
  return getTemplateById(targetId);
}

export async function getPrintSettings() {
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINT_SETTINGS };
    const parsed = JSON.parse(raw);
    const validFormat = PAPER_FORMATS.some((f) => f.key === parsed.paperFormat)
      ? parsed.paperFormat
      : DEFAULT_PRINT_SETTINGS.paperFormat;
    const validLang = parsed.printLanguage === 'mr' ? 'mr' : 'en';
    const rawTplId = parsed.templateId ? String(parsed.templateId) : DEFAULT_PRINT_SETTINGS.templateId;
    return {
      ...DEFAULT_PRINT_SETTINGS,
      ...parsed,
      paperFormat: validFormat,
      templateId: rawTplId,
      printLanguage: validLang,
      copies: Number(parsed.copies) === 2 ? 2 : 1,
      showEcycleSerials: parsed.showEcycleSerials !== false,
      showGstBreakup: parsed.showGstBreakup !== false,
      showTerms: parsed.showTerms !== false,
      selectedPrinter:
        parsed.selectedPrinter && parsed.selectedPrinter.url
          ? { name: String(parsed.selectedPrinter.name || 'Printer'), url: String(parsed.selectedPrinter.url) }
          : null,
    };
  } catch {
    return { ...DEFAULT_PRINT_SETTINGS };
  }
}

export async function savePrintSettings(patch) {
  const current = await getPrintSettings();
  const next = {
    ...current,
    ...(patch || {}),
  };
  if (!PAPER_FORMATS.some((f) => f.key === next.paperFormat)) {
    next.paperFormat = DEFAULT_PRINT_SETTINGS.paperFormat;
  }
  next.templateId = next.templateId ? String(next.templateId) : DEFAULT_PRINT_SETTINGS.templateId;
  next.printLanguage = next.printLanguage === 'mr' ? 'mr' : 'en';
  next.copies = Number(next.copies) === 2 ? 2 : 1;
  next.showEcycleSerials = next.showEcycleSerials !== false;
  next.showGstBreakup = next.showGstBreakup !== false;
  next.showTerms = next.showTerms !== false;
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(next));
  return next;
}
