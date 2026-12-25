import * as SecureStore from 'expo-secure-store';

const STORAGE_KEY = 'cyclepro_print_settings';

export const PAPER_FORMATS = [
  { key: 'A4', label: 'A4', sub: 'Standard Full Page' },
  { key: 'A5', label: 'A5', sub: 'Half Page' },
  { key: 'THERMAL_80', label: '80mm', sub: 'Thermal Receipt' },
  { key: 'THERMAL_58', label: '58mm', sub: 'Compact Thermal' },
];

export const PRINT_TEMPLATES = [
  {
    id: 'classic_boxed_gst_a4',
    desktopKey: 'CLASSIC_BOXED_A4',
    name: 'Classic Boxed GST A4',
    shortName: 'Classic Boxed A4',
    defaultPaperFormat: 'A4',
    layoutStyle: 'CLASSIC_BOXED',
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
    layoutStyle: 'TRADITIONAL_VYAPARI',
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
    layoutStyle: 'MODERN_CLEAN',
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
  selectedPrinter: null,
  showEcycleSerials: true,
  showGstBreakup: true,
  showTerms: true,
  copies: 1,
};

export function getTemplateById(templateId) {
  return PRINT_TEMPLATES.find((t) => t.id === templateId || t.desktopKey === templateId) || PRINT_TEMPLATES[0];
}

export async function getPrintSettings() {
  try {
    const raw = await SecureStore.getItemAsync(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINT_SETTINGS };
    const parsed = JSON.parse(raw);
    const validFormat = PAPER_FORMATS.some((f) => f.key === parsed.paperFormat)
      ? parsed.paperFormat
      : DEFAULT_PRINT_SETTINGS.paperFormat;
    const validTemplate = getTemplateById(parsed.templateId).id;
    return {
      ...DEFAULT_PRINT_SETTINGS,
      ...parsed,
      paperFormat: validFormat,
      templateId: validTemplate,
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
  next.templateId = getTemplateById(next.templateId).id;
  next.copies = Number(next.copies) === 2 ? 2 : 1;
  next.showEcycleSerials = next.showEcycleSerials !== false;
  next.showGstBreakup = next.showGstBreakup !== false;
  next.showTerms = next.showTerms !== false;
  await SecureStore.setItemAsync(STORAGE_KEY, JSON.stringify(next));
  return next;
}
