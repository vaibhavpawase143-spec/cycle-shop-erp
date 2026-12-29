/**
 * Pure-JS 1:1 Desktop EXE invoice HTML builder mirroring:
 * - apps/desktop-ui/src/components/sales/DynamicInvoiceRenderer.jsx
 * - apps/desktop-ui/src/utils/invoiceTemplateDefaults.js
 * - apps/desktop-ui/src/i18n/locales/{en,mr}.json (invoice keys)
 *
 * Strictly NEVER outputs purchase_price, landing_cost, cost_price, profit, or margin.
 */
import QRCodeCore from 'qrcode/lib/core/qrcode.js';

export const EN_INVOICE = {
  bill: 'Bill',
  by: 'By',
  customer: 'Customer',
  item: 'Item',
  amount: 'Amount',
  subtotal: 'Subtotal',
  discount: 'Discount (-)',
  fittingCharges: 'Fitting/Charges',
  totalGst: 'Total GST',
  grandTotal: 'GRAND TOTAL',
  paid: 'Paid',
  balance: 'Balance (Credit)',
  totalCustomerCredit: 'Total Customer Credit',
  paymentMode: 'Mode',
  billTo: 'Bill To / Customer Details',
  mobile: 'Mobile',
  customerGstin: 'Customer GSTIN',
  stateCode: 'State Code',
  deliveryNote: 'Delivery Note',
  invoiceNo: 'Invoice No',
  date: 'Date',
  billType: 'Bill Type',
  salesman: 'Salesman',
  status: 'Status',
  itemsTotal: 'Total',
  cycle: 'Cycle',
  cycles: 'Cycles',
  amountInWords: 'Amount Chargeable (In Words)',
  taxable: 'Taxable',
  warranty: 'Warranty',
  billItemDiscount: 'Bill / Item Discount (-)',
  fittingDelivery: 'Fitting / Delivery (+)',
  roundOff: 'Round Off',
  paidReceived: 'Paid / Received',
  billBalance: 'Bill Balance (Credit)',
  bankDetails: 'Bank Details',
  terms: 'Terms & Conditions',
  authorizedSignatory: 'Authorized Signatory',
  frame: 'Frame',
  scanPay: 'Scan & Pay',
  taxInvoice: 'Tax Invoice',
  cashCreditMemo: 'Cash / Credit Memo',
  retailCashReceipt: 'Retail Cash Receipt',
  serialNumber: 'Sr.',
  quantity: 'Qty',
  pieces: 'PCS',
  rate: 'Rate',
  mrp: 'MRP',
  discountShort: 'Disc',
  hsn: 'HSN',
  gst: 'GST',
  battery: 'Battery',
  motor: 'Motor',
  charger: 'Charger',
  subjectTo: 'Subject to',
  jurisdiction: 'Jurisdiction',
  originalForRecipient: 'Original for Recipient',
  customerName: 'Customer Name',
  frameNumber: 'Frame Number',
  notAvailable: 'N/A',
  shree: '|| Shree ||',
  dealerSubtitle: 'Complete Bicycles & E-Cycles Showroom',
  vyapariSubtitle: 'Authorised Multi-Brand Bicycle & E-Cycle Dealers',
  thermalSubtitle: 'Complete Bicycles & E-Cycles',
  vyapariGreeting: 'Subject to Local Jurisdiction • Thank you, Visit Again!',
  thermalGreeting: 'Thank you for shopping! Ride Safe.',
  vyapariAuthLabel: 'For Showroom (Proprietor)',
  thermalAuthLabel: 'Cashier',
  phone: 'Phone',
  altPhone: 'Alt./WhatsApp',
  email: 'Email',
  state: 'State',
  account: 'Account',
  until: 'until',
  paidStatus: 'Paid',
  partialStatus: 'Partially Paid',
  unpaidStatus: 'Unpaid',
  retailBill: 'Retail Bill',
  quotation: 'Quotation',
  creditNote: 'Credit Note',
  cashPayment: 'Cash',
  upiPayment: 'UPI',
  bankPayment: 'Bank Transfer',
  cardPayment: 'Card',
  defaultTerms: [
    '1. Complete bicycles & e-cycles sold in PCS only.',
    '2. Warranty valid on manufacturing defects as per brand terms.',
    '3. Goods once sold will not be taken back without prior inspection.',
  ],
  vyapariTerms: [
    '1. Goods once sold will not be taken back or exchanged.',
    '2. Frame & E-Cycle Battery warranty strictly as per company policy.',
    '3. Interest @ 18% p.a. will be charged on overdue bills.',
  ],
  thermalTerms: [
    '1. Exchange within 7 days in unused condition.',
    '2. Warranty valid with original bill only.',
  ],
  defaultGreeting: 'Thank you for riding with us! Visit again for free first-month tune-up.',
  customerSignature: "Customer's Signature",
  for: 'For',
  payViaUpi: 'Pay via UPI',
};

export const MR_INVOICE = {
  bill: 'बिल',
  by: 'विक्रेता',
  customer: 'ग्राहक',
  item: 'वस्तू',
  amount: 'रक्कम',
  subtotal: 'उपएकूण',
  discount: 'सवलत (-)',
  fittingCharges: 'फिटिंग/शुल्क',
  totalGst: 'एकूण जीएसटी',
  grandTotal: 'एकूण देय',
  paid: 'भरले',
  balance: 'बाकी (उधार)',
  totalCustomerCredit: 'ग्राहकाची एकूण उधारी',
  paymentMode: 'पद्धत',
  billTo: 'ग्राहक तपशील',
  mobile: 'मोबाइल',
  customerGstin: 'ग्राहक जीएसटीआयएन',
  stateCode: 'राज्य कोड',
  deliveryNote: 'डिलिव्हरी नोंद',
  invoiceNo: 'पावती क्र.',
  date: 'दिनांक',
  billType: 'बिल प्रकार',
  salesman: 'विक्रेता',
  status: 'स्थिती',
  itemsTotal: 'एकूण',
  cycle: 'सायकल',
  cycles: 'सायकली',
  amountInWords: 'अक्षरी रक्कम',
  taxable: 'करपात्र',
  warranty: 'वॉरंटी',
  billItemDiscount: 'बिल / वस्तू सवलत (-)',
  fittingDelivery: 'फिटिंग / डिलिव्हरी (+)',
  roundOff: 'पूर्णांक समायोजन',
  paidReceived: 'भरलेली रक्कम',
  billBalance: 'बिल बाकी (उधार)',
  bankDetails: 'बँक तपशील',
  terms: 'नियम व अटी',
  authorizedSignatory: 'अधिकृत स्वाक्षरीकर्ता',
  frame: 'फ्रेम',
  scanPay: 'स्कॅन करून भरा',
  taxInvoice: 'कर पावती / टॅक्स इनव्हॉइस',
  cashCreditMemo: 'रोख / उधारी पावती',
  retailCashReceipt: 'किरकोळ रोख पावती',
  serialNumber: 'अनु. क्र.',
  quantity: 'प्रमाण',
  pieces: 'नग',
  rate: 'दर',
  mrp: 'एमआरपी',
  discountShort: 'सवलत',
  hsn: 'एचएसएन',
  gst: 'जीएसटी',
  battery: 'बॅटरी',
  motor: 'मोटर',
  charger: 'चार्जर',
  subjectTo: 'अधीन',
  jurisdiction: 'न्यायक्षेत्र',
  originalForRecipient: 'मूळ प्रत - ग्राहकासाठी',
  customerName: 'ग्राहकाचे नाव',
  frameNumber: 'फ्रेम नंबर',
  notAvailable: 'उपलब्ध नाही',
  shree: '|| श्री ||',
  dealerSubtitle: 'संपूर्ण सायकल व ई-सायकल शोरूम',
  vyapariSubtitle: 'अधिकृत बहु-ब्रँड सायकल व ई-सायकल विक्रेते',
  thermalSubtitle: 'संपूर्ण सायकली व ई-सायकली',
  vyapariGreeting: 'स्थानिक न्यायक्षेत्राच्या अधीन • धन्यवाद, पुन्हा भेट द्या!',
  thermalGreeting: 'खरेदीबद्दल धन्यवाद! सुरक्षितपणे सायकल चालवा.',
  vyapariAuthLabel: 'शोरूमतर्फे (मालक)',
  thermalAuthLabel: 'रोखपाल',
  phone: 'फोन',
  altPhone: 'पर्यायी / व्हॉट्सअॅप',
  email: 'ईमेल',
  state: 'राज्य',
  account: 'खाते',
  until: 'पर्यंत',
  paidStatus: 'भरले',
  partialStatus: 'अंशतः भरले',
  unpaidStatus: 'बाकी',
  retailBill: 'किरकोळ विक्री पावती',
  quotation: 'दरपत्रक',
  creditNote: 'जमा पावती',
  cashPayment: 'रोख',
  upiPayment: 'UPI',
  bankPayment: 'बँक हस्तांतरण',
  cardPayment: 'कार्ड',
  defaultTerms: [
    '१. पूर्ण सायकली व ई-सायकली फक्त नगांमध्ये विकल्या जातात.',
    '२. ब्रँडच्या अटींनुसार उत्पादनातील दोषांसाठी वॉरंटी लागू आहे.',
    '३. पूर्वतपासणीशिवाय विकलेला माल परत घेतला जाणार नाही.',
  ],
  vyapariTerms: [
    '१. विकलेला माल परत किंवा बदलून दिला जाणार नाही.',
    '२. फ्रेम व ई-सायकल बॅटरीची वॉरंटी कंपनीच्या धोरणानुसार लागू आहे.',
    '३. थकीत बिलांवर वार्षिक १८% व्याज आकारले जाईल.',
  ],
  thermalTerms: [
    '१. न वापरलेली वस्तू ७ दिवसांत बदलता येईल.',
    '२. वॉरंटी फक्त मूळ बिलासह लागू आहे.',
  ],
  defaultGreeting: 'आमच्यासोबत प्रवास केल्याबद्दल धन्यवाद! पहिल्या महिन्याच्या मोफत ट्यून-अपसाठी पुन्हा भेट द्या.',
  customerSignature: 'ग्राहकाची स्वाक्षरी',
  for: 'तर्फे',
  payViaUpi: 'UPI द्वारे भरा',
};

const MR_TEMPLATE_TEXT_MAP = new Map([
  [EN_INVOICE.dealerSubtitle, MR_INVOICE.dealerSubtitle],
  [EN_INVOICE.vyapariSubtitle, MR_INVOICE.vyapariSubtitle],
  [EN_INVOICE.thermalSubtitle, MR_INVOICE.thermalSubtitle],
  [EN_INVOICE.vyapariGreeting, MR_INVOICE.vyapariGreeting],
  [EN_INVOICE.thermalGreeting, MR_INVOICE.thermalGreeting],
  [EN_INVOICE.vyapariAuthLabel, MR_INVOICE.vyapariAuthLabel],
  [EN_INVOICE.thermalAuthLabel, MR_INVOICE.thermalAuthLabel],
  [EN_INVOICE.defaultGreeting, MR_INVOICE.defaultGreeting],
  [EN_INVOICE.authorizedSignatory, MR_INVOICE.authorizedSignatory],
  ...EN_INVOICE.defaultTerms.map((v, i) => [v, MR_INVOICE.defaultTerms[i]]),
  ...EN_INVOICE.vyapariTerms.map((v, i) => [v, MR_INVOICE.vyapariTerms[i]]),
  ...EN_INVOICE.thermalTerms.map((v, i) => [v, MR_INVOICE.thermalTerms[i]]),
]);

export function localizeTemplateText(value, language = 'en') {
  if (language !== 'mr' || typeof value !== 'string') return value;
  return MR_TEMPLATE_TEXT_MAP.get(value) || value;
}

export const DEFAULT_TEMPLATE_CONFIG = {
  branding: {
    logo_position: 'LEFT',
    logo_url: '',
    dealer_subtitle: 'Complete Bicycles & E-Cycles Showroom',
    accent_color: '#0F3D91',
    border_style: 'SOLID',
    font_family: 'SANS',
    font_scale: 'MEDIUM',
  },
  header_fields: {
    show_gstin: true,
    show_pan: true,
    show_email: true,
    show_second_phone: true,
    show_state_code: true,
    invoice_title: 'TAX INVOICE',
  },
  customer_fields: {
    show_customer_address: true,
    show_customer_gstin: true,
    show_salesman: true,
    show_payment_mode: true,
    show_delivery_note: false,
  },
  columns: {
    sr_no: { visible: true, label: 'Sr.' },
    description: { visible: true, label: 'Bicycle / E-Cycle Description' },
    hsn_code: { visible: true, label: 'HSN' },
    frame_number: { visible: true, label: 'Frame / Chassis No.' },
    ecycle_serials: { visible: true, label: 'Battery / Motor No.' },
    mrp: { visible: false, label: 'MRP (₹)' },
    qty: { visible: true, label: 'Qty' },
    rate: { visible: true, label: 'Rate (₹)' },
    discount: { visible: true, label: 'Disc (₹)' },
    taxable_value: { visible: true, label: 'Taxable' },
    gst_split: { visible: true, label: 'GST' },
    line_total: { visible: true, label: 'Amount (₹)' },
    min_filler_rows: 6,
  },
  footer: {
    show_amount_in_words: true,
    show_bank_details: true,
    show_upi_qr: true,
    upi_id: '',
    show_previous_udhar: true,
    show_hsn_summary: true,
    show_customer_sign: true,
    show_auth_sign: true,
    auth_sign_label: 'Authorized Signatory',
    terms_lines: EN_INVOICE.defaultTerms,
    footer_greeting: EN_INVOICE.defaultGreeting,
  },
};

const BUILTIN_PRESETS_BY_ID = {
  classic_boxed_gst_a4: {
    template_name: 'Classic Boxed GST A4',
    paper_size: 'A4',
    layout_style: 'CLASSIC_BOXED',
    config_json: DEFAULT_TEMPLATE_CONFIG,
  },
  traditional_vyapari_a4: {
    template_name: 'Traditional Vyapari Stationery A4',
    paper_size: 'A4',
    layout_style: 'TRADITIONAL_VYAPARI',
    config_json: {
      ...DEFAULT_TEMPLATE_CONFIG,
      branding: {
        ...DEFAULT_TEMPLATE_CONFIG.branding,
        logo_position: 'CENTER',
        dealer_subtitle: EN_INVOICE.vyapariSubtitle,
        accent_color: '#7C2D12',
        border_style: 'DOUBLE',
        font_family: 'SERIF',
      },
      header_fields: {
        ...DEFAULT_TEMPLATE_CONFIG.header_fields,
        show_email: false,
        invoice_title: 'CASH / CREDIT MEMO',
      },
      customer_fields: {
        ...DEFAULT_TEMPLATE_CONFIG.customer_fields,
        show_delivery_note: true,
      },
      columns: {
        ...DEFAULT_TEMPLATE_CONFIG.columns,
        sr_no: { visible: true, label: 'No.' },
        description: { visible: true, label: 'Particulars (Cycle Model / Make)' },
        mrp: { visible: true, label: 'MRP (₹)' },
        discount: { visible: true, label: 'Less Disc' },
        taxable_value: { visible: false, label: 'Taxable' },
        gst_split: { visible: true, label: 'CGST/SGST' },
        line_total: { visible: true, label: 'Total (₹)' },
        min_filler_rows: 8,
      },
      footer: {
        ...DEFAULT_TEMPLATE_CONFIG.footer,
        auth_sign_label: EN_INVOICE.vyapariAuthLabel,
        terms_lines: EN_INVOICE.vyapariTerms,
        footer_greeting: EN_INVOICE.vyapariGreeting,
      },
    },
  },
  thermal_80mm: {
    template_name: '80mm Thermal POS Receipt',
    paper_size: 'THERMAL_80MM',
    layout_style: 'MODERN_CLEAN',
    config_json: {
      ...DEFAULT_TEMPLATE_CONFIG,
      branding: {
        ...DEFAULT_TEMPLATE_CONFIG.branding,
        logo_position: 'CENTER',
        dealer_subtitle: EN_INVOICE.thermalSubtitle,
        accent_color: '#0F172A',
        border_style: 'NONE',
        font_family: 'MONO',
        font_scale: 'SMALL',
      },
      header_fields: {
        ...DEFAULT_TEMPLATE_CONFIG.header_fields,
        show_pan: false,
        show_email: false,
        show_state_code: false,
        invoice_title: 'RETAIL CASH RECEIPT',
      },
      customer_fields: {
        ...DEFAULT_TEMPLATE_CONFIG.customer_fields,
        show_customer_address: false,
        show_customer_gstin: false,
      },
      columns: {
        ...DEFAULT_TEMPLATE_CONFIG.columns,
        sr_no: { visible: false, label: '#' },
        description: { visible: true, label: 'Item' },
        hsn_code: { visible: false, label: 'HSN' },
        frame_number: { visible: true, label: 'Frame No' },
        ecycle_serials: { visible: true, label: 'Bat/Mot' },
        mrp: { visible: false, label: 'MRP' },
        discount: { visible: false, label: 'Disc' },
        taxable_value: { visible: false, label: 'Taxable' },
        gst_split: { visible: false, label: 'GST' },
        line_total: { visible: true, label: 'Amt' },
        min_filler_rows: 0,
      },
      footer: {
        ...DEFAULT_TEMPLATE_CONFIG.footer,
        show_amount_in_words: false,
        show_bank_details: false,
        show_upi_qr: true,
        show_hsn_summary: false,
        show_customer_sign: false,
        auth_sign_label: EN_INVOICE.thermalAuthLabel,
        terms_lines: EN_INVOICE.thermalTerms,
        footer_greeting: EN_INVOICE.thermalGreeting,
      },
    },
  },
};

function isObj(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function mergeTemplateConfig(rawConfig = {}, legacy = {}) {
  const base = DEFAULT_TEMPLATE_CONFIG;
  const c = isObj(rawConfig) ? rawConfig : {};
  const hasRich = Object.keys(c).length > 0;
  const vis = isObj(legacy.visible_fields_json) ? legacy.visible_fields_json : {};
  const hf = isObj(legacy.header_footer_json) ? legacy.header_footer_json : {};
  const lg = isObj(legacy.logo_config_json) ? legacy.logo_config_json : {};

  const mergedCols = {};
  Object.entries(base.columns).forEach(([k, defVal]) => {
    if (k === 'min_filler_rows') {
      mergedCols.min_filler_rows = Number(c.columns?.min_filler_rows ?? defVal);
      return;
    }
    mergedCols[k] = {
      ...defVal,
      ...(isObj(c.columns?.[k]) ? c.columns[k] : {}),
    };
  });

  if (!hasRich) {
    if (typeof vis.show_hsn === 'boolean') mergedCols.hsn_code.visible = vis.show_hsn;
    if (typeof vis.show_frame_no === 'boolean') mergedCols.frame_number.visible = vis.show_frame_no;
    if (typeof vis.show_e_cycle_serials === 'boolean') mergedCols.ecycle_serials.visible = vis.show_e_cycle_serials;
    if (typeof vis.show_discount_column === 'boolean') mergedCols.discount.visible = vis.show_discount_column;
    if (typeof vis.show_gst_breakdown === 'boolean') mergedCols.gst_split.visible = vis.show_gst_breakdown;
  }

  return {
    branding: {
      ...base.branding,
      ...(!hasRich && lg.position ? { logo_position: lg.position } : {}),
      ...(!hasRich && lg.show_logo === false ? { logo_position: 'NONE' } : {}),
      ...(!hasRich && lg.logo_url ? { logo_url: lg.logo_url } : {}),
      ...(!hasRich && hf.header_subtitle ? { dealer_subtitle: hf.header_subtitle } : {}),
      ...(isObj(c.branding) ? c.branding : {}),
    },
    header_fields: {
      ...base.header_fields,
      ...(!hasRich && hf.header_title ? { invoice_title: hf.header_title } : {}),
      ...(isObj(c.header_fields) ? c.header_fields : {}),
    },
    customer_fields: {
      ...base.customer_fields,
      ...(!hasRich && typeof vis.show_customer_address === 'boolean'
        ? { show_customer_address: vis.show_customer_address }
        : {}),
      ...(!hasRich && typeof vis.show_customer_gstin === 'boolean'
        ? { show_customer_gstin: vis.show_customer_gstin }
        : {}),
      ...(!hasRich && typeof vis.show_payment_split === 'boolean'
        ? { show_payment_mode: vis.show_payment_split }
        : {}),
      ...(isObj(c.customer_fields) ? c.customer_fields : {}),
    },
    columns: mergedCols,
    footer: {
      ...base.footer,
      ...(!hasRich && typeof vis.show_bank_details === 'boolean' ? { show_bank_details: vis.show_bank_details } : {}),
      ...(!hasRich && typeof vis.show_upi_qr === 'boolean' ? { show_upi_qr: vis.show_upi_qr } : {}),
      ...(!hasRich && typeof vis.show_signatory === 'boolean' ? { show_auth_sign: vis.show_signatory } : {}),
      ...(!hasRich && hf.signatory_label ? { auth_sign_label: hf.signatory_label } : {}),
      ...(!hasRich && hf.footer_note ? { footer_greeting: hf.footer_note } : {}),
      ...(!hasRich && legacy.terms_and_conditions
        ? {
            terms_lines: String(legacy.terms_and_conditions)
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
      ...(isObj(c.footer) ? c.footer : {}),
    },
  };
}

export function normalizeTemplateState(tpl = {}) {
  let source = tpl;
  if (typeof tpl === 'string') {
    source = BUILTIN_PRESETS_BY_ID[tpl] || BUILTIN_PRESETS_BY_ID.classic_boxed_gst_a4;
  } else if (tpl && !tpl.config_json && tpl.id && BUILTIN_PRESETS_BY_ID[tpl.id]) {
    source = BUILTIN_PRESETS_BY_ID[tpl.id];
  } else if (tpl && !tpl.config_json && tpl.desktopKey) {
    const map = {
      CLASSIC_BOXED_A4: 'classic_boxed_gst_a4',
      TRADITIONAL_VYAPARI_A4: 'traditional_vyapari_a4',
      THERMAL_80MM: 'thermal_80mm',
    };
    source = BUILTIN_PRESETS_BY_ID[map[tpl.desktopKey]] || BUILTIN_PRESETS_BY_ID.classic_boxed_gst_a4;
  }
  const paper_size = String(source?.paper_size || 'A4').toUpperCase();
  const layout_style = String(source?.layout_style || 'CLASSIC_BOXED').toUpperCase();
  return {
    id: source?.id || null,
    firm_id: source?.firm_id || null,
    template_name: source?.template_name || 'Classic Boxed GST A4',
    paper_size,
    layout_style,
    is_default: Boolean(source?.is_default),
    config_json: mergeTemplateConfig(source?.config_json, source || {}),
  };
}

function getFontFamilyCss(key) {
  if (key === 'SERIF') return 'Georgia, Cambria, "Times New Roman", Times, serif';
  if (key === 'MONO') return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  return 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
}

function getBaseFontPx(paperSize, fontScale) {
  const isThermal = ['THERMAL_80MM', 'THERMAL_80', '80MM', '58MM', 'THERMAL_58'].includes(paperSize);
  const isA5 = paperSize === 'A5';
  if (isThermal || isA5) {
    if (fontScale === 'LARGE') return '11.5px';
    if (fontScale === 'SMALL') return '9.5px';
    return '10.5px';
  }
  if (fontScale === 'LARGE') return '13px';
  if (fontScale === 'SMALL') return '10.5px';
  return '11.5px';
}

export function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatMoneyINR(amount, forceDecimals = false) {
  const num = Number(amount || 0);
  if (!Number.isFinite(num)) return forceDecimals ? '₹0.00' : '₹0';
  const showDecimals = forceDecimals || num % 1 !== 0;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBillDateTime(dateInput, language = 'en') {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);
  const locale = language === 'mr' ? 'mr-IN' : 'en-IN';
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
}

function formatBillDateOnly(dateInput, language = 'en') {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return String(dateInput);
  const locale = language === 'mr' ? 'mr-IN' : 'en-IN';
  try {
    return new Intl.DateTimeFormat(locale, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

const MARATHI_NUMBER_WORDS = [
  'शून्य', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ',
  'दहा', 'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस',
  'वीस', 'एकवीस', 'बावीस', 'तेवीस', 'चोवीस', 'पंचवीस', 'सव्वीस', 'सत्तावीस', 'अठ्ठावीस', 'एकोणतीस',
  'तीस', 'एकतीस', 'बत्तीस', 'तेहतीस', 'चौतीस', 'पस्तीस', 'छत्तीस', 'सदतीस', 'अडतीस', 'एकोणचाळीस',
  'चाळीस', 'एकेचाळीस', 'बेचाळीस', 'त्रेचाळीस', 'चव्वेचाळीस', 'पंचेचाळीस', 'सेहेचाळीस', 'सत्तेचाळीस', 'अठ्ठेचाळीस', 'एकोणपन्नास',
  'पन्नास', 'एकावन्न', 'बावन्न', 'त्रेपन्न', 'चौपन्न', 'पंचावन्न', 'छप्पन्न', 'सत्तावन्न', 'अठ्ठावन्न', 'एकोणसाठ',
  'साठ', 'एकसष्ठ', 'बासष्ठ', 'त्रेसष्ठ', 'चौसष्ठ', 'पासष्ठ', 'सहासष्ठ', 'सदुसष्ठ', 'अडुसष्ठ', 'एकोणसत्तर',
  'सत्तर', 'एकाहत्तर', 'बहात्तर', 'त्र्याहत्तर', 'चौऱ्याहत्तर', 'पंचाहत्तर', 'शहात्तर', 'सत्याहत्तर', 'अठ्ठ्याहत्तर', 'एकोणऐंशी',
  'ऐंशी', 'एक्याऐंशी', 'ब्याऐंशी', 'त्र्याऐंशी', 'चौऱ्याऐंशी', 'पंच्याऐंशी', 'शहाऐंशी', 'सत्त्याऐंशी', 'अठ्ठ्याऐंशी', 'एकोणनव्वद',
  'नव्वद', 'एक्याण्णव', 'ब्याण्णव', 'त्र्याण्णव', 'चौऱ्याण्णव', 'पंच्याण्णव', 'शहाण्णव', 'सत्त्याण्णव', 'अठ्ठ्याण्णव', 'नव्याण्णव',
];

function amountToMarathiWords(amount) {
  if (amount <= 0) return 'रुपये शून्य फक्त';
  let whole = Math.floor(amount);
  let paise = Math.round((amount - whole) * 100);
  if (paise === 100) {
    whole += 1;
    paise = 0;
  }
  const numberWords = (value) => {
    if (value < 100) return MARATHI_NUMBER_WORDS[value];
    if (value >= 1000) {
      const thousands = Math.floor(value / 1000);
      const remainder = value % 1000;
      return `${numberWords(thousands)} हजार${remainder ? ` ${numberWords(remainder)}` : ''}`;
    }
    const hundreds = Math.floor(value / 100);
    const remainder = value % 100;
    return `${MARATHI_NUMBER_WORDS[hundreds]}शे${remainder ? ` ${MARATHI_NUMBER_WORDS[remainder]}` : ''}`;
  };
  const groups = [
    [Math.floor(whole / 10000000), 'कोटी'],
    [Math.floor((whole % 10000000) / 100000), 'लाख'],
    [Math.floor((whole % 100000) / 1000), 'हजार'],
    [Math.floor((whole % 1000) / 100), 'शे'],
    [whole % 100, ''],
  ];
  const parts = groups
    .filter(([value]) => value > 0)
    .map(([value, unit]) => `${numberWords(value)}${unit === 'शे' ? unit : unit ? ` ${unit}` : ''}`);
  const rupeesInWords = parts.join(' ') || 'शून्य';
  const paiseInWords = paise > 0 && paise < 100 ? ` आणि ${numberWords(paise)} पैसे` : '';
  return `रुपये ${rupeesInWords}${paiseInWords} फक्त`;
}

export function amountToIndianWords(num, language = 'en') {
  const amount = Number(num) || 0;
  if (language === 'mr') return amountToMarathiWords(amount);
  if (amount <= 0) return 'Rupees Zero Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (n) => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ''}`;
  };

  let whole = Math.floor(amount);
  let paise = Math.round((amount - whole) * 100);
  if (paise === 100) {
    whole += 1;
    paise = 0;
  }

  const parts = [];
  const crore = Math.floor(whole / 10000000);
  const lakh = Math.floor((whole % 10000000) / 100000);
  const thousand = Math.floor((whole % 100000) / 1000);
  const hundred = Math.floor((whole % 1000) / 100);
  const rem = whole % 100;

  if (crore > 0) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ones[hundred]} Hundred`);
  if (rem > 0) parts.push(twoDigits(rem));

  let result = `Rupees ${parts.join(' ').trim() || 'Zero'}`;
  if (paise > 0) result += ` and ${twoDigits(paise)} Paise`;
  return `${result} Only`;
}

/**
 * Synchronous pure-JS inline SVG QR generator (works in Hermes, Web, Android Print, Node).
 */
export function buildUpiQrSvg(upiUri, pxSize = 84) {
  const uri = String(upiUri || '').trim();
  if (!uri) return '';
  try {
    const QR = QRCodeCore.create ? QRCodeCore : QRCodeCore.default || QRCodeCore;
    const qr = QR.create(uri, { errorCorrectionLevel: 'M' });
    const size = qr.modules.size;
    const quiet = 1;
    const dim = size + quiet * 2;
    const dParts = [];
    for (let r = 0; r < size; r += 1) {
      let c = 0;
      while (c < size) {
        if (qr.modules.get(r, c)) {
          let run = 1;
          while (c + run < size && qr.modules.get(r, c + run)) run += 1;
          dParts.push(`M${c + quiet} ${r + quiet}h${run}v1h-${run}z`);
          c += run;
        } else {
          c += 1;
        }
      }
    }
    return `<svg width="${pxSize}" height="${pxSize}" viewBox="0 0 ${dim} ${dim}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="UPI QR Code" style="display:block;margin:0 auto;"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${dParts.join('')}" fill="#0f172a"/></svg>`;
  } catch {
    return '';
  }
}

function buildLogoBadgeHtml(logoUrl, firmName, accentColor, compact = false) {
  if (logoUrl && /^https?:|^data:image\//i.test(String(logoUrl))) {
    return `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(firmName)}" style="height:${compact ? '34px' : '48px'};width:auto;max-width:${compact ? '100px' : '140px'};object-fit:contain;display:block;" />`;
  }
  const box = compact ? 34 : 46;
  const ico = compact ? 22 : 28;
  return `<div style="width:${box}px;height:${box}px;border-radius:8px;background:${accentColor};color:#ffffff;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;" title="${escapeHtml(firmName)}"><svg width="${ico}" height="${ico}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="17.5" r="3.5"/><circle cx="18.5" cy="17.5" r="3.5"/><path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/><path d="M5.5 17.5L9 11h5l4.5 6.5"/></svg></div>`;
}

function normalizeItems(rawItems = []) {
  return (Array.isArray(rawItems) ? rawItems : []).map((it) => {
    const qty = Math.max(1, Number(it.qty || it.quantity || 1));
    const sellingPrice = Number(it.selling_price ?? it.unit_price ?? it.price ?? it.mrp ?? 0);
    const mrp = Number(it.mrp ?? sellingPrice);
    const rawDisc = Number(it.item_discount ?? it.discount_amount ?? 0);
    const gstRate = Number(it.gst_rate ?? 0);
    const lineTotal = Number(it.line_total ?? it.total_amount ?? sellingPrice * qty);
    const gstAmount = Number(it.gst_amount ?? 0);

    let serialObj = {};
    if (it.e_cycle_serials_json && typeof it.e_cycle_serials_json === 'object') {
      serialObj = it.e_cycle_serials_json;
    } else if (typeof it.e_cycle_serials_json === 'string' && it.e_cycle_serials_json.trim()) {
      try {
        serialObj = JSON.parse(it.e_cycle_serials_json);
      } catch {
        serialObj = {};
      }
    }

    return {
      brand_name: String(it.brand_name || ''),
      model_name: String(it.model_name || it.label || it.name || 'Cycle'),
      size: String(it.size || ''),
      color: String(it.color || ''),
      sku: String(it.sku || ''),
      hsn_code: String(it.hsn_code || '87120010'),
      frame_number: String(it.frame_number_snapshot || it.frame_number || ''),
      battery_no: String(it.battery_no || serialObj.battery_no || ''),
      motor_no: String(it.motor_no || serialObj.motor_no || ''),
      charger_no: String(it.charger_no || serialObj.charger_no || ''),
      controller_no: String(it.controller_no || serialObj.controller_no || ''),
      mrp: Number.isFinite(mrp) ? mrp : sellingPrice,
      qty,
      selling_price: Number.isFinite(sellingPrice) ? sellingPrice : 0,
      item_discount: Number.isFinite(rawDisc) ? rawDisc : 0,
      gst_rate: Number.isFinite(gstRate) ? gstRate : 0,
      gst_amount: Number.isFinite(gstAmount) ? gstAmount : 0,
      line_total: Number.isFinite(lineTotal) ? lineTotal : 0,
    };
  });
}

function normalizePaymentsList(billData = {}) {
  const out = [];
  if (Array.isArray(billData.payments) && billData.payments.length > 0) {
    billData.payments.forEach((p) => {
      const amt = Number(p.amount || 0);
      if (amt > 0) {
        out.push({
          payment_mode: String(p.payment_mode || p.mode || 'CASH').toUpperCase(),
          amount: amt,
        });
      }
    });
    return out;
  }
  const sp = billData.splitPayments || billData.split_payments || {};
  const cash = Number(sp.cash_amount ?? sp.cash ?? 0) || 0;
  const upi = Number(sp.upi_amount ?? sp.upi ?? 0) || 0;
  const bank = Number(sp.bank_amount ?? sp.bank ?? 0) || 0;
  const card = Number(sp.card_amount ?? sp.card ?? 0) || 0;
  if (cash > 0) out.push({ payment_mode: 'CASH', amount: cash });
  if (upi > 0) out.push({ payment_mode: 'UPI', amount: upi });
  if (bank > 0) out.push({ payment_mode: 'BANK_TRANSFER', amount: bank });
  if (card > 0) out.push({ payment_mode: 'CARD', amount: card });
  if (out.length === 0 && Number(billData.paidAmount ?? billData.paid_amount ?? 0) > 0 && billData.paymentMode) {
    out.push({
      payment_mode: String(billData.paymentMode).toUpperCase(),
      amount: Number(billData.paidAmount ?? billData.paid_amount ?? 0),
    });
  }
  return out;
}

export function normalizeBillInput(billData = {}, shopProfile = null, settings = {}) {
  const items = normalizeItems(billData.items);
  const rawBillingMode = String(billData.billingMode || billData.billing_mode || 'GST').toUpperCase();
  const billingMode = rawBillingMode === 'NON_GST' || rawBillingMode === 'COMPOSITION' ? 'NON_GST' : 'GST';
  const invoiceType = String(billData.invoiceType || billData.invoice_type || 'RETAIL').toUpperCase();
  const isNonGstBill =
    billingMode === 'NON_GST' ||
    (String(shopProfile?.firm_gst_type || shopProfile?.gst_status || '').toUpperCase() === 'NON_GST' &&
      Number(billData.gstTotal ?? billData.gstAmount ?? 0) === 0 &&
      Number(billData.cgstAmount ?? billData.cgst_amount ?? 0) === 0 &&
      Number(billData.igstAmount ?? billData.igst_amount ?? 0) === 0);

  const invoiceNo = String(billData.invoiceNo || billData.invoice_no || 'DRAFT');
  const isOfflineDraft = Boolean(
    billData.isOfflineDraft || billData.is_offline_draft || /^DRAFT/i.test(invoiceNo)
  );
  const isEstimation = Boolean(
    billData.isEstimation || String(billData.docType || '').toUpperCase() === 'ESTIMATION'
  );
  const isReturn = Boolean(
    billData.isReturn || String(billData.docType || '').toUpperCase() === 'RETURN'
  );

  const itemsGross = items.reduce((s, it) => s + it.selling_price * it.qty, 0);
  const subtotal =
    Number(billData.subtotal ?? 0) > 0 ? Number(billData.subtotal) : itemsGross;
  const itemsDiscSum = items.reduce((s, it) => s + it.item_discount, 0);
  const discountAmount =
    billData.discountAmount != null
      ? Number(billData.discountAmount)
      : billData.discount_amount != null
      ? Number(billData.discount_amount)
      : itemsDiscSum;
  const additionalCharges = Number(billData.additionalCharges ?? billData.additional_charges ?? 0) || 0;

  const itemsGstSum = items.reduce((s, it) => s + it.gst_amount, 0);
  const rawCgst = Number(billData.cgstAmount ?? billData.cgst_amount ?? 0) || 0;
  const rawSgst = Number(billData.sgstAmount ?? billData.sgst_amount ?? 0) || 0;
  const rawIgst = Number(billData.igstAmount ?? billData.igst_amount ?? 0) || 0;
  let cgstAmount = rawCgst;
  let sgstAmount = rawSgst;
  let igstAmount = rawIgst;
  const explicitGstTotal = Number(billData.gstTotal ?? billData.gstAmount ?? 0) || 0;
  if (!isNonGstBill && cgstAmount === 0 && sgstAmount === 0 && igstAmount === 0) {
    const gstTot = explicitGstTotal > 0 ? explicitGstTotal : itemsGstSum;
    cgstAmount = Math.round((gstTot / 2) * 100) / 100;
    sgstAmount = Math.round((gstTot - cgstAmount) * 100) / 100;
  }
  if (isNonGstBill) {
    cgstAmount = 0;
    sgstAmount = 0;
    igstAmount = 0;
  }
  const roundOff = Number(billData.roundOff ?? billData.round_off ?? 0) || 0;
  const grandTotal = Number(
    billData.grandTotal ?? billData.grand_total ?? subtotal - discountAmount + additionalCharges + cgstAmount + sgstAmount + igstAmount + roundOff
  );
  const paidAmount = Number(billData.paidAmount ?? billData.paid_amount ?? 0);
  const balanceAmount = Math.max(0, Number(billData.balanceAmount ?? billData.balance_amount ?? grandTotal - paidAmount));
  const paymentStatus = String(
    billData.paymentStatus ||
      billData.payment_status ||
      (balanceAmount <= 0.005 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID')
  ).toUpperCase();

  const firmName =
    [
      shopProfile?.firm_legal_name,
      shopProfile?.firm_trade_name,
      shopProfile?.legal_name,
      shopProfile?.name,
      billData.shopName,
    ].find((n) => n && !/^demo$/i.test(String(n).trim())) ||
    billData.shopName ||
    'CyclePro Showroom';

  const payments = normalizePaymentsList(billData);
  const warranties = Array.isArray(billData.warranties) ? billData.warranties : [];

  return {
    invoiceNo,
    invoiceDate: billData.invoiceDate || billData.invoice_date || new Date().toISOString(),
    invoiceType,
    billingMode,
    isNonGstBill,
    isOfflineDraft,
    isEstimation,
    isReturn,
    salesmanName: String(billData.salesmanName || billData.salesman_name || billData.staff_name || ''),
    customerName: String(billData.customerName || billData.customer_name || 'Walk-in Customer'),
    customerMobile: String(billData.phone || billData.customerMobile || billData.customer_mobile || billData.customer_phone || ''),
    customerAddress: String(billData.customerAddress || billData.customer_address || ''),
    customerCity: String(billData.customerCity || billData.customer_city || ''),
    customerState: String(billData.customerState || billData.customer_state || ''),
    customerStateCode: String(billData.customerStateCode || billData.customer_state_code || ''),
    customerGstin: String(billData.customerGstin || billData.customer_gstin || ''),
    customerCurrentBalance: Number(billData.customerCurrentBalance ?? billData.customer_current_balance ?? 0) || 0,
    deliveryNote: String(billData.deliveryNote || billData.delivery_note || billData.delivery_details_json?.note || ''),
    termsSnapshot: String(billData.termsSnapshot || billData.terms_snapshot || ''),
    firmName,
    shopAddress: String(shopProfile?.firm_address || shopProfile?.address || billData.shopAddress || ''),
    shopCity: String(shopProfile?.city || ''),
    shopState: String(shopProfile?.firm_state || shopProfile?.state || ''),
    shopStateCode: String(shopProfile?.firm_state_code || shopProfile?.state_code || ''),
    shopPincode: String(shopProfile?.pincode || ''),
    shopPhone: String(shopProfile?.phone || billData.shopPhone || ''),
    shopWhatsapp: String(shopProfile?.whatsapp_no || ''),
    shopEmail: String(shopProfile?.email || ''),
    shopLogoUrl: String(shopProfile?.firm_logo_url || shopProfile?.logo_url || ''),
    firmGstin: String(shopProfile?.firm_gstin || shopProfile?.gstin || billData.gstin || ''),
    firmPan: String(shopProfile?.firm_pan || shopProfile?.pan_number || ''),
    firmBankName: String(shopProfile?.firm_bank_name || ''),
    firmAccountNo: String(shopProfile?.firm_account_no || ''),
    firmIfscCode: String(shopProfile?.firm_ifsc_code || ''),
    firmUpiId: String(billData.upiId || shopProfile?.firm_upi_id || ''),
    firmJurisdictionCity: String(shopProfile?.firm_jurisdiction_city || shopProfile?.city || ''),
    items,
    payments,
    warranties,
    subtotal,
    discountAmount,
    additionalCharges,
    cgstAmount,
    sgstAmount,
    igstAmount,
    roundOff,
    grandTotal,
    paidAmount,
    balanceAmount,
    paymentStatus,
    language: settings?.printLanguage === 'mr' ? 'mr' : 'en',
  };
}

function buildHsnGroups(inv) {
  const map = new Map();
  const isIgst = inv.igstAmount > 0;
  inv.items.forEach((it) => {
    const hsn = it.hsn_code || '87120010';
    const rate = Number(it.gst_rate || 0);
    const key = `${hsn}-${rate}`;
    const lineTotal = Number(it.line_total || 0);
    const gstAmt = Number(it.gst_amount || 0);
    const taxable = Math.max(0, lineTotal - gstAmt);
    if (!map.has(key)) {
      map.set(key, { hsn, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 });
    }
    const grp = map.get(key);
    grp.taxable += taxable;
    grp.totalTax += gstAmt;
    if (isIgst) grp.igst += gstAmt;
    else {
      grp.cgst += gstAmt / 2;
      grp.sgst += gstAmt / 2;
    }
  });
  return Array.from(map.values());
}

function renderSingleCopy({ inv, normalizedTpl, paperFormat, settings, copyTag }) {
  const language = inv.language;
  const isMarathi = language === 'mr';
  const labels = isMarathi ? MR_INVOICE : EN_INVOICE;
  const layoutStyle = normalizedTpl.layout_style || 'CLASSIC_BOXED';
  const cfg = normalizedTpl.config_json;
  const { branding, header_fields, customer_fields, columns, footer } = cfg;

  const is58mm = paperFormat === 'THERMAL_58' || paperFormat === '58MM';
  const isThermal = is58mm || paperFormat === 'THERMAL_80' || paperFormat === 'THERMAL_80MM' || paperFormat === '80MM';
  const isA5 = paperFormat === 'A5';
  const isVyapari = layoutStyle === 'TRADITIONAL_VYAPARI';

  const accent = branding.accent_color || '#0F3D91';
  const logoUrlToRender = inv.shopLogoUrl || branding.logo_url || '';
  const effectiveUpiId = String(footer.upi_id || inv.firmUpiId || '').trim();
  const qrPayAmount = inv.balanceAmount > 0 ? inv.balanceAmount : inv.grandTotal;
  const showUpiQr = footer.show_upi_qr !== false && Boolean(effectiveUpiId) && !inv.isEstimation;
  const upiUri = showUpiQr
    ? `upi://pay?pa=${encodeURIComponent(effectiveUpiId)}&pn=${encodeURIComponent(inv.firmName)}&am=${qrPayAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Inv ${inv.invoiceNo}`)}`
    : '';
  const qrSvg = upiUri ? buildUpiQrSvg(upiUri, isThermal ? 86 : isA5 ? 64 : 78) : '';

  // Mobile toggle overrides (only suppress when user explicitly turned them off)
  const allowEcycle = settings?.showEcycleSerials !== false;
  const allowGstBreakup = settings?.showGstBreakup !== false;
  const allowTerms = settings?.showTerms !== false;

  const defaultInvoiceTitles = {
    'TAX INVOICE': labels.taxInvoice,
    'RETAIL INVOICE': isMarathi ? 'किरकोळ बिल' : 'RETAIL INVOICE',
    'CASH / CREDIT MEMO': labels.cashCreditMemo,
    'RETAIL CASH RECEIPT': labels.retailCashReceipt,
  };
  let configuredTitle = header_fields.invoice_title || '';
  if (inv.isReturn) {
    configuredTitle = isMarathi ? 'परतावा / जमा पावती' : 'RETURN / CREDIT NOTE';
  } else if (inv.isEstimation) {
    configuredTitle = isMarathi ? 'अंदाजपत्रक / कोटेशन' : 'ESTIMATION / QUOTATION';
  } else if (inv.isNonGstBill && (!configuredTitle || String(configuredTitle).trim().toUpperCase() === 'TAX INVOICE')) {
    configuredTitle = 'RETAIL INVOICE';
  } else if (!configuredTitle) {
    configuredTitle = labels.taxInvoice;
  }
  const invoiceTitle = isMarathi
    ? defaultInvoiceTitles[String(configuredTitle).trim().toUpperCase()] || configuredTitle
    : configuredTitle;

  const nonGstAmountLabel = isMarathi ? 'रक्कम (₹)' : 'AMOUNT (₹)';
  const columnLabels = {
    sr_no: labels.serialNumber,
    description: labels.item,
    hsn_code: labels.hsn,
    frame_number: labels.frameNumber,
    ecycle_serials: `${labels.battery} / ${labels.motor}`,
    mrp: labels.mrp,
    qty: labels.quantity,
    rate: labels.rate,
    discount: labels.discountShort,
    taxable_value: inv.isNonGstBill ? nonGstAmountLabel : labels.taxable,
    gst_split: labels.gst,
    line_total: labels.amount,
  };
  const getColLabel = (key, configuredLabel) => {
    if (inv.isNonGstBill && key === 'taxable_value') return nonGstAmountLabel;
    return isMarathi ? columnLabels[key] || configuredLabel : configuredLabel || columnLabels[key];
  };

  const invoiceTypeMap = {
    RETAIL: labels.retailBill,
    WHOLESALE: isMarathi ? 'घाऊक विक्री पावती' : 'WHOLESALE',
    TAX_INVOICE: labels.taxInvoice,
    QUOTATION: labels.quotation,
    ESTIMATE: labels.quotation,
    CREDIT_NOTE: labels.creditNote,
  };
  const invoiceTypeLabel = isMarathi
    ? invoiceTypeMap[inv.invoiceType] || inv.invoiceType
    : inv.invoiceType;

  const payStatusMap = {
    PAID: labels.paidStatus,
    PARTIAL: labels.partialStatus,
    PARTIALLY_PAID: labels.partialStatus,
    UNPAID: labels.unpaidStatus,
  };
  const payStatusLabel = isMarathi
    ? payStatusMap[inv.paymentStatus] || inv.paymentStatus
    : inv.paymentStatus;

  const payModeMap = {
    CASH: labels.cashPayment,
    UPI: labels.upiPayment,
    BANK: labels.bankPayment,
    BANK_TRANSFER: labels.bankPayment,
    CARD: labels.cardPayment,
  };
  const paymentModesStr = inv.payments
    .map((p) => {
      const m = isMarathi ? payModeMap[p.payment_mode] || p.payment_mode : p.payment_mode;
      return `${m}: ${formatMoneyINR(p.amount)}`;
    })
    .join(', ');

  const outerBorderCss =
    branding.border_style === 'NONE'
      ? 'none'
      : branding.border_style === 'DOUBLE'
      ? `4px double ${isVyapari ? accent : '#1e293b'}`
      : `1.5px solid ${layoutStyle === 'MODERN_CLEAN' ? '#cbd5e1' : '#334155'}`;

  const cellBorder =
    branding.border_style === 'NONE'
      ? '1px solid #e2e8f0'
      : branding.border_style === 'DOUBLE'
      ? '1px solid #475569'
      : '1px solid #94a3b8';

  const sheetWidthCss = is58mm ? '58mm' : isThermal ? '80mm' : isA5 ? '148mm' : '210mm';
  const sheetMinHeightCss = isThermal ? 'auto' : isA5 ? '195mm' : '274mm';
  const fontFamilyCss = getFontFamilyCss(branding.font_family);
  const baseFontPx = getBaseFontPx(paperFormat, branding.font_scale);

  const phoneLine = [
    inv.shopPhone ? `${labels.phone}: ${escapeHtml(inv.shopPhone)}` : '',
    header_fields.show_second_phone && inv.shopWhatsapp ? `${labels.altPhone}: ${escapeHtml(inv.shopWhatsapp)}` : '',
    header_fields.show_email && inv.shopEmail ? escapeHtml(inv.shopEmail) : '',
  ]
    .filter(Boolean)
    .join(' • ');

  const taxIdLine = [
    header_fields.show_gstin && inv.firmGstin ? `GSTIN: ${escapeHtml(inv.firmGstin)}` : '',
    header_fields.show_pan && inv.firmPan ? `PAN: ${escapeHtml(inv.firmPan)}` : '',
    header_fields.show_state_code && inv.shopState
      ? `${labels.state}: ${escapeHtml(inv.shopState)}${inv.shopStateCode ? ` (${escapeHtml(inv.shopStateCode)})` : ''}`
      : '',
  ]
    .filter(Boolean)
    .join('  |  ');

  const termsList = !allowTerms
    ? []
    : Array.isArray(footer.terms_lines) && footer.terms_lines.length > 0
    ? footer.terms_lines.filter((line) => String(line || '').trim())
    : String(inv.termsSnapshot || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

  const draftBadgeHtml = inv.isOfflineDraft
    ? `<div style="display:inline-block;margin-top:4px;padding:2px 7px;border:1px solid #d97706;background:#fef3c7;color:#92400e;border-radius:3px;font-size:0.78em;font-weight:800;">DRAFT - Pending Sync</div>`
    : '';
  const copyBadgeText = copyTag || labels.originalForRecipient;

  // =========================================================================
  // THERMAL RECEIPT (80mm / 58mm)
  // =========================================================================
  if (isThermal) {
    const itemsHtml = inv.items
      .map((it, idx) => {
        const metaParts = [];
        if (columns.qty?.visible) metaParts.push(`${escapeHtml(getColLabel('qty', columns.qty?.label))}: ${it.qty} ${labels.pieces}`);
        if (columns.rate?.visible) metaParts.push(`${escapeHtml(getColLabel('rate', columns.rate?.label))}: ${formatMoneyINR(it.selling_price)}`);
        if (columns.mrp?.visible && it.mrp > 0) metaParts.push(`${labels.mrp}:${formatMoneyINR(it.mrp)}`);
        if (columns.discount?.visible && it.item_discount > 0) metaParts.push(`${labels.discountShort}:${formatMoneyINR(it.item_discount)}`);
        if (columns.hsn_code?.visible && it.hsn_code) metaParts.push(`${labels.hsn}:${escapeHtml(it.hsn_code)}`);
        if (columns.gst_split?.visible && allowGstBreakup && !inv.isNonGstBill && it.gst_rate > 0) metaParts.push(`${labels.gst}:${it.gst_rate}%`);
        const serialParts = allowEcycle && columns.ecycle_serials?.visible
          ? [
              it.battery_no ? `${labels.battery}:${escapeHtml(it.battery_no)}` : '',
              it.motor_no ? `${labels.motor}:${escapeHtml(it.motor_no)}` : '',
              it.charger_no ? `${labels.charger}:${escapeHtml(it.charger_no)}` : '',
              it.controller_no ? `Ctrl:${escapeHtml(it.controller_no)}` : '',
            ].filter(Boolean)
          : [];
        return `
          <div style="margin-bottom:5px;border-bottom:1px dotted #e2e8f0;padding-bottom:4px;">
            <div style="display:flex;justify-content:space-between;font-weight:700;gap:6px;">
              <span>${columns.sr_no?.visible ? `${idx + 1}. ` : ''}${columns.description?.visible !== false ? escapeHtml(`${it.brand_name ? `${it.brand_name} ` : ''}${it.model_name}`) : ''}</span>
              ${columns.line_total?.visible !== false ? `<span style="white-space:nowrap;">${formatMoneyINR(it.line_total, true)}</span>` : ''}
            </div>
            ${metaParts.length ? `<div style="font-size:0.84em;color:#334155;">${metaParts.join(' ')}</div>` : ''}
            ${columns.frame_number?.visible && it.frame_number ? `<div style="font-size:0.84em;font-weight:600;color:${accent};">${escapeHtml(getColLabel('frame_number', columns.frame_number?.label))}: ${escapeHtml(it.frame_number)}</div>` : ''}
            ${serialParts.length ? `<div style="font-size:0.82em;color:#475569;">${serialParts.join(' ')}</div>` : ''}
          </div>
        `;
      })
      .join('');

    const totalGst = inv.cgstAmount + inv.sgstAmount + inv.igstAmount;
    const addrText = [inv.shopAddress || inv.shopCity, inv.shopPincode ? `- ${inv.shopPincode}` : ''].filter(Boolean).join(' ');

    return `
      <div data-invoice-sheet="true" style="width:${sheetWidthCss};max-width:100%;margin:0 auto;background:#fff;color:#0f172a;font-family:${fontFamilyCss};font-size:${baseFontPx};line-height:1.35;padding:${is58mm ? '8px' : '11px'};border:${outerBorderCss === 'none' ? '1px dashed #cbd5e1' : outerBorderCss};box-sizing:border-box;">
        <div style="text-align:center;border-bottom:1px dashed #334155;padding-bottom:6px;margin-bottom:6px;">
          ${branding.logo_position !== 'NONE' ? `<div style="display:flex;justify-content:center;margin-bottom:4px;">${buildLogoBadgeHtml(logoUrlToRender, inv.firmName, accent, true)}</div>` : ''}
          <div style="font-weight:800;font-size:1.18em;color:${accent};letter-spacing:0.4px;">${escapeHtml(invoiceTitle)}</div>
          <div style="font-weight:800;font-size:1.12em;margin-top:2px;">${escapeHtml(inv.firmName)}</div>
          ${branding.dealer_subtitle ? `<div style="font-size:0.88em;color:#475569;">${escapeHtml(localizeTemplateText(branding.dealer_subtitle, language))}</div>` : ''}
          ${addrText ? `<div style="font-size:0.85em;color:#334155;margin-top:2px;">${escapeHtml(addrText)}</div>` : ''}
          ${phoneLine ? `<div style="font-size:0.85em;color:#334155;">${phoneLine}</div>` : ''}
          ${taxIdLine ? `<div style="font-size:0.82em;font-weight:600;margin-top:2px;">${taxIdLine}</div>` : ''}
          ${draftBadgeHtml}
        </div>

        <div style="border-bottom:1px dashed #334155;padding-bottom:5px;margin-bottom:6px;font-size:0.9em;">
          <div style="display:flex;justify-content:space-between;font-weight:700;gap:6px;">
            <span>${labels.invoiceNo}: ${escapeHtml(inv.invoiceNo)}</span>
            <span>${escapeHtml(invoiceTypeLabel)}</span>
          </div>
          <div style="display:flex;justify-content:space-between;color:#334155;gap:6px;">
            <span>${escapeHtml(formatBillDateTime(inv.invoiceDate, language))}</span>
            ${customer_fields.show_salesman && inv.salesmanName ? `<span>${labels.by}: ${escapeHtml(inv.salesmanName)}</span>` : ''}
          </div>
          <div style="margin-top:3px;">
            <span style="font-weight:700;">${labels.customerName}: ${escapeHtml(inv.customerName)}</span>
            ${inv.customerMobile ? ` <span>(${escapeHtml(inv.customerMobile)})</span>` : ''}
          </div>
          ${customer_fields.show_customer_address && (inv.customerAddress || inv.customerCity) ? `<div style="font-size:0.88em;color:#475569;">${escapeHtml([inv.customerAddress, inv.customerCity].filter(Boolean).join(', '))}</div>` : ''}
          ${customer_fields.show_customer_gstin && inv.customerGstin ? `<div style="font-size:0.86em;">${labels.customerGstin}: ${escapeHtml(inv.customerGstin)}</div>` : ''}
        </div>

        <div style="border-bottom:1px dashed #334155;padding-bottom:5px;margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;font-weight:700;font-size:0.86em;border-bottom:1px solid #cbd5e1;padding-bottom:2px;margin-bottom:4px;">
            <span>${escapeHtml(getColLabel('description', columns.description?.label))}</span>
            <span>${escapeHtml(getColLabel('line_total', columns.line_total?.label))}</span>
          </div>
          ${itemsHtml || `<div style="text-align:center;color:#64748b;padding:6px 0;">—</div>`}
        </div>

        <div style="font-size:0.92em;border-bottom:1px dashed #334155;padding-bottom:5px;margin-bottom:6px;">
          <div style="display:flex;justify-content:space-between;"><span>${labels.subtotal}</span><span>${formatMoneyINR(inv.subtotal, true)}</span></div>
          ${inv.discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;"><span>${labels.discount}</span><span>${formatMoneyINR(inv.discountAmount, true)}</span></div>` : ''}
          ${inv.additionalCharges > 0 ? `<div style="display:flex;justify-content:space-between;"><span>${labels.fittingCharges}</span><span>${formatMoneyINR(inv.additionalCharges, true)}</span></div>` : ''}
          ${allowGstBreakup && totalGst > 0 ? `<div style="display:flex;justify-content:space-between;"><span>${labels.totalGst}</span><span>${formatMoneyINR(totalGst, true)}</span></div>` : ''}
          ${inv.roundOff !== 0 ? `<div style="display:flex;justify-content:space-between;"><span>${labels.roundOff}</span><span>${inv.roundOff.toFixed(2)}</span></div>` : ''}
          <div style="display:flex;justify-content:space-between;font-weight:800;font-size:1.12em;border-top:1px solid #334155;padding-top:3px;margin-top:3px;color:${accent};">
            <span>${labels.grandTotal}</span><span>${formatMoneyINR(inv.grandTotal, true)}</span>
          </div>
          ${!inv.isEstimation ? `
            <div style="display:flex;justify-content:space-between;margin-top:2px;"><span>${labels.paid}</span><span>${formatMoneyINR(inv.paidAmount, true)}</span></div>
            ${inv.balanceAmount > 0 ? `<div style="display:flex;justify-content:space-between;font-weight:700;color:#b91c1c;"><span>${labels.balance}</span><span>${formatMoneyINR(inv.balanceAmount, true)}</span></div>` : ''}
            ${footer.show_previous_udhar && inv.customerCurrentBalance > 0 ? `<div style="display:flex;justify-content:space-between;font-size:0.88em;color:#7f1d1d;"><span>${labels.totalCustomerCredit}</span><span>${formatMoneyINR(inv.customerCurrentBalance, true)}</span></div>` : ''}
            ${customer_fields.show_payment_mode && paymentModesStr ? `<div style="font-size:0.82em;color:#475569;margin-top:2px;">${labels.paymentMode}: ${escapeHtml(paymentModesStr)}</div>` : ''}
          ` : ''}
        </div>

        ${qrSvg ? `<div style="text-align:center;margin-bottom:6px;">${qrSvg}<div style="font-size:0.82em;font-weight:700;margin-top:2px;">${labels.scanPay}: ${escapeHtml(effectiveUpiId)}</div></div>` : ''}
        ${termsList.length ? `<div style="font-size:0.8em;color:#475569;margin-bottom:4px;"><strong>${labels.terms}:</strong>${termsList.map((ln) => `<div>${escapeHtml(localizeTemplateText(ln, language))}</div>`).join('')}</div>` : ''}
        ${footer.show_auth_sign ? `<div style="text-align:right;font-size:0.84em;font-weight:600;margin-top:10px;">${escapeHtml(localizeTemplateText(footer.auth_sign_label || labels.authorizedSignatory, language))}</div>` : ''}
        ${footer.footer_greeting ? `<div style="text-align:center;font-weight:700;font-size:0.86em;border-top:1px dashed #cbd5e1;padding-top:4px;margin-top:4px;">${escapeHtml(localizeTemplateText(footer.footer_greeting, language))}</div>` : ''}
      </div>
    `;
  }

  // =========================================================================
  // A4 & A5 STRUCTURED STATIONERY / GST INVOICE (1:1 DynamicInvoiceRenderer)
  // =========================================================================
  const paddingCss = isA5 ? '10px 12px' : '16px 18px';
  const isIgst = inv.igstAmount > 0;
  const minFillerRows = Math.max(0, Number(columns.min_filler_rows || 0));
  const fillerCount = Math.max(0, minFillerRows - inv.items.length);

  const visibleColumnsList = [
    { key: 'sr_no', cfg: columns.sr_no, align: 'center', width: '28px' },
    { key: 'description', cfg: columns.description, align: 'left' },
    { key: 'hsn_code', cfg: columns.hsn_code, align: 'center' },
    { key: 'frame_number', cfg: columns.frame_number, align: 'left' },
    { key: 'ecycle_serials', cfg: allowEcycle ? columns.ecycle_serials : { visible: false }, align: 'left' },
    { key: 'mrp', cfg: columns.mrp, align: 'right' },
    { key: 'qty', cfg: columns.qty, align: 'center' },
    { key: 'rate', cfg: columns.rate, align: 'right' },
    { key: 'discount', cfg: columns.discount, align: 'right' },
    { key: 'taxable_value', cfg: columns.taxable_value, align: 'right' },
    { key: 'gst_split', cfg: allowGstBreakup ? columns.gst_split : { visible: false }, align: 'right' },
    { key: 'line_total', cfg: columns.line_total, align: 'right' },
  ].filter((c) => c.cfg?.visible);

  const totalColsCount = visibleColumnsList.length;
  const hsnGroups = buildHsnGroups(inv);

  const headerAddrParts = [inv.shopAddress, inv.shopCity ? `, ${inv.shopCity}` : '', inv.shopPincode ? ` - ${inv.shopPincode}` : ''].join('');
  const headerHtml =
    branding.logo_position === 'CENTER'
      ? `<div style="text-align:center;">
          <div style="display:flex;justify-content:center;margin-bottom:4px;">${buildLogoBadgeHtml(logoUrlToRender, inv.firmName, accent, isA5)}</div>
          <div style="font-size:0.9em;font-weight:800;text-transform:uppercase;letter-spacing:1px;color:${accent};">${escapeHtml(invoiceTitle)}</div>
          <h1 style="font-size:${isA5 ? '1.35em' : '1.65em'};font-weight:900;margin:2px 0;color:#0f172a;">${escapeHtml(inv.firmName)}</h1>
          ${branding.dealer_subtitle ? `<div style="font-size:0.92em;color:#475569;">${escapeHtml(localizeTemplateText(branding.dealer_subtitle, language))}</div>` : ''}
          ${headerAddrParts ? `<div style="font-size:0.88em;color:#334155;margin-top:2px;">${escapeHtml(headerAddrParts)}</div>` : ''}
          ${phoneLine ? `<div style="font-size:0.88em;color:#334155;">${phoneLine}</div>` : ''}
          ${taxIdLine ? `<div style="font-size:0.86em;font-weight:700;margin-top:2px;">${taxIdLine}</div>` : ''}
          ${draftBadgeHtml}
        </div>`
      : `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
          <div style="display:flex;align-items:flex-start;gap:10px;flex:1;">
            ${branding.logo_position === 'LEFT' ? buildLogoBadgeHtml(logoUrlToRender, inv.firmName, accent, isA5) : ''}
            <div style="flex:1;">
              <div style="display:inline-block;font-size:0.84em;font-weight:800;text-transform:uppercase;letter-spacing:0.8px;color:#fff;background:${accent};padding:2px 8px;border-radius:3px;margin-bottom:4px;">${escapeHtml(invoiceTitle)}</div>
              <h1 style="font-size:${isA5 ? '1.3em' : '1.55em'};font-weight:900;margin:0;color:#0f172a;">${escapeHtml(inv.firmName)}</h1>
              ${branding.dealer_subtitle ? `<div style="font-size:0.9em;color:#475569;">${escapeHtml(localizeTemplateText(branding.dealer_subtitle, language))}</div>` : ''}
              ${headerAddrParts ? `<div style="font-size:0.86em;color:#334155;margin-top:2px;">${escapeHtml(headerAddrParts)}</div>` : ''}
              ${phoneLine ? `<div style="font-size:0.86em;color:#334155;">${phoneLine}</div>` : ''}
              ${taxIdLine ? `<div style="font-size:0.85em;font-weight:700;margin-top:2px;color:#0f172a;">${taxIdLine}</div>` : ''}
              ${draftBadgeHtml}
            </div>
          </div>
          ${branding.logo_position === 'RIGHT' ? buildLogoBadgeHtml(logoUrlToRender, inv.firmName, accent, isA5) : ''}
        </div>`;

  const thRow = visibleColumnsList
    .map(
      (col) =>
        `<th style="border:${cellBorder};padding:${isA5 ? '4px' : '6px'};text-align:${col.align};font-size:0.86em;font-weight:800;text-transform:uppercase;${col.width ? `width:${col.width};` : ''}">${escapeHtml(getColLabel(col.key, col.cfg.label))}</th>`
    )
    .join('');

  const bodyRows = inv.items
    .map((it, idx) => {
      const taxableVal = Math.max(0, it.line_total - it.gst_amount);
      const borderB = fillerCount > 0 || idx < inv.items.length - 1 ? '1px solid #e2e8f0' : cellBorder;
      const cells = visibleColumnsList
        .map((col) => {
          const baseTd = `border-left:${cellBorder};border-right:${cellBorder};border-bottom:${borderB};padding:${isA5 ? '4px' : '6px'};text-align:${col.align};vertical-align:top;`;
          if (col.key === 'sr_no') return `<td style="${baseTd}">${idx + 1}</td>`;
          if (col.key === 'description') {
            const spec = [it.size, it.color, it.sku].filter(Boolean).join(' • ');
            return `<td style="${baseTd}"><div style="font-weight:700;">${escapeHtml(`${it.brand_name ? `${it.brand_name} ` : ''}${it.model_name}`)}</div>${spec ? `<div style="font-size:0.85em;color:#475569;">${escapeHtml(spec)}</div>` : ''}</td>`;
          }
          if (col.key === 'hsn_code') return `<td style="${baseTd}font-family:monospace;font-size:0.9em;">${escapeHtml(it.hsn_code)}</td>`;
          if (col.key === 'frame_number') return `<td style="${baseTd}font-family:monospace;font-weight:700;color:${accent};font-size:0.9em;">${escapeHtml(it.frame_number || '—')}</td>`;
          if (col.key === 'ecycle_serials') {
            const parts = [
              it.battery_no ? `${labels.battery}: ${escapeHtml(it.battery_no)}` : '',
              it.motor_no ? `${labels.motor}: ${escapeHtml(it.motor_no)}` : '',
              it.charger_no ? `${labels.charger}: ${escapeHtml(it.charger_no)}` : '',
              it.controller_no ? `Ctrl: ${escapeHtml(it.controller_no)}` : '',
            ].filter(Boolean);
            return `<td style="${baseTd}font-family:monospace;font-size:0.84em;">${parts.length ? parts.join(' | ') : '—'}</td>`;
          }
          if (col.key === 'mrp') return `<td style="${baseTd}">${formatMoneyINR(it.mrp || it.selling_price)}</td>`;
          if (col.key === 'qty') return `<td style="${baseTd}">${it.qty} ${labels.pieces}</td>`;
          if (col.key === 'rate') return `<td style="${baseTd}">${formatMoneyINR(it.selling_price)}</td>`;
          if (col.key === 'discount') return `<td style="${baseTd}">${formatMoneyINR(it.item_discount || 0)}</td>`;
          if (col.key === 'taxable_value') return `<td style="${baseTd}">${formatMoneyINR(taxableVal, true)}</td>`;
          if (col.key === 'gst_split') {
            if (inv.isNonGstBill || it.gst_rate === 0) return `<td style="${baseTd}">0%</td>`;
            const subSplit = !isIgst
              ? `<div style="font-size:0.82em;color:#475569;">${(it.gst_rate / 2).toFixed(1)}%+${(it.gst_rate / 2).toFixed(1)}%</div>`
              : `<div style="font-size:0.82em;color:#475569;">IGST</div>`;
            return `<td style="${baseTd}font-size:0.88em;"><div>${it.gst_rate}% (${formatMoneyINR(it.gst_amount, true)})</div>${subSplit}</td>`;
          }
          return `<td style="${baseTd}font-weight:800;">${formatMoneyINR(it.line_total, true)}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  const fillerRowsHtml = Array.from({ length: fillerCount })
    .map((_, fIdx) => {
      const bb = fIdx === fillerCount - 1 ? cellBorder : '1px dashed #f1f5f9';
      return `<tr style="height:${isA5 ? '20px' : '24px'};">${visibleColumnsList
        .map(() => `<td style="border-left:${cellBorder};border-right:${cellBorder};border-bottom:${bb};padding:4px 6px;">&nbsp;</td>`)
        .join('')}</tr>`;
    })
    .join('');

  const hsnTableHtml =
    footer.show_hsn_summary && allowGstBreakup && hsnGroups.length > 0 && !inv.isNonGstBill
      ? `<table style="width:100%;border-collapse:collapse;border:${cellBorder};font-size:0.84em;">
          <thead><tr style="background:#f1f5f9;">
            <th style="border:${cellBorder};padding:3px 5px;text-align:left;">HSN</th>
            <th style="border:${cellBorder};padding:3px 5px;text-align:right;">${labels.taxable}</th>
            <th style="border:${cellBorder};padding:3px 5px;text-align:right;">CGST</th>
            <th style="border:${cellBorder};padding:3px 5px;text-align:right;">SGST</th>
            <th style="border:${cellBorder};padding:3px 5px;text-align:right;">IGST</th>
          </tr></thead>
          <tbody>${hsnGroups
            .map(
              (g) => `<tr>
                <td style="border:${cellBorder};padding:3px 5px;font-family:monospace;">${escapeHtml(g.hsn)}</td>
                <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.taxable, true)}</td>
                <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.cgst, true)}</td>
                <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.sgst, true)}</td>
                <td style="border:${cellBorder};padding:3px 5px;text-align:right;">${formatMoneyINR(g.igst, true)}</td>
              </tr>`
            )
            .join('')}</tbody>
        </table>`
      : '';

  const warrantyHtml =
    inv.warranties.length > 0
      ? `<div style="border:${cellBorder};padding:5px 8px;font-size:0.84em;color:#334155;"><strong style="color:${accent};">${labels.warranty}:</strong> ${inv.warranties
          .map(
            (w) =>
              `${escapeHtml(w.frame_number)} (${escapeHtml(String(w.warranty_type || '').replace(/_/g, ' '))} ${labels.until} ${escapeHtml(formatBillDateOnly(w.end_date || w.expiry_date, language))})`
          )
          .join(' • ')}</div>`
      : '';

  const custAddrLine = [inv.customerAddress, inv.customerCity, inv.customerState].filter(Boolean).join(', ');
  const statusColor = inv.paymentStatus === 'PAID' ? '#047857' : '#b45309';

  return `
    <div data-invoice-sheet="true" style="width:${sheetWidthCss};min-height:${sheetMinHeightCss};max-width:100%;margin:0 auto;background:#fff;color:#0f172a;font-family:${fontFamilyCss};font-size:${baseFontPx};line-height:1.4;padding:${paddingCss};border:${outerBorderCss};box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between;">
      <div>
        ${isVyapari ? `<div style="display:flex;justify-content:space-between;font-size:0.82em;font-weight:600;color:${accent};margin-bottom:4px;">
          <span>${inv.firmJurisdictionCity ? `${labels.subjectTo} ${escapeHtml(inv.firmJurisdictionCity)} ${labels.jurisdiction}` : ''}</span>
          <span>${labels.shree}</span>
          <span>${escapeHtml(copyBadgeText)}</span>
        </div>` : copyTag ? `<div style="text-align:right;font-size:0.78em;font-weight:700;color:${accent};margin-bottom:3px;">${escapeHtml(copyTag)}</div>` : ''}

        <div style="border-bottom:2px solid ${accent};padding-bottom:${isA5 ? '7px' : '10px'};margin-bottom:${isA5 ? '7px' : '10px'};">
          ${headerHtml}
        </div>

        <div style="display:grid;grid-template-columns:1.35fr 1fr;border:${cellBorder};margin-bottom:${isA5 ? '8px' : '10px'};background:${layoutStyle === 'CLASSIC_BOXED' ? '#f8fafc' : '#fff'};">
          <div style="padding:${isA5 ? '6px 8px' : '8px 10px'};border-right:${cellBorder};">
            <div style="font-size:0.78em;font-weight:700;text-transform:uppercase;color:${accent};">${labels.billTo}</div>
            <div style="font-weight:800;font-size:1.08em;margin-top:2px;">${labels.customerName}: ${escapeHtml(inv.customerName)}</div>
            <div style="font-size:0.9em;color:#334155;">${labels.mobile}: <strong>${escapeHtml(inv.customerMobile || labels.notAvailable)}</strong></div>
            ${customer_fields.show_customer_address && custAddrLine ? `<div style="font-size:0.88em;color:#334155;margin-top:1px;">${escapeHtml(custAddrLine)}</div>` : ''}
            ${customer_fields.show_customer_gstin && inv.customerGstin ? `<div style="font-size:0.86em;font-weight:600;margin-top:1px;">${labels.customerGstin}: ${escapeHtml(inv.customerGstin)}${inv.customerStateCode ? ` (${labels.stateCode}: ${escapeHtml(inv.customerStateCode)})` : ''}</div>` : ''}
            ${customer_fields.show_delivery_note && inv.deliveryNote ? `<div style="font-size:0.84em;color:#475569;margin-top:2px;">${labels.deliveryNote}: ${escapeHtml(inv.deliveryNote)}</div>` : ''}
          </div>
          <div style="padding:${isA5 ? '6px 8px' : '8px 10px'};font-size:0.9em;">
            <div style="display:flex;justify-content:space-between;margin-bottom:2px;gap:6px;"><span style="color:#475569;">${labels.invoiceNo}:</span><strong style="color:${accent};font-size:1.05em;">${escapeHtml(inv.invoiceNo)}</strong></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:2px;gap:6px;"><span style="color:#475569;">${labels.date}:</span><strong>${escapeHtml(formatBillDateTime(inv.invoiceDate, language))}</strong></div>
            <div style="display:flex;justify-content:space-between;margin-bottom:2px;gap:6px;"><span style="color:#475569;">${labels.billType}:</span><strong>${escapeHtml(invoiceTypeLabel)} (${inv.isNonGstBill ? 'NON_GST' : 'GST'})</strong></div>
            ${customer_fields.show_salesman && inv.salesmanName ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;gap:6px;"><span style="color:#475569;">${labels.salesman}:</span><strong>${escapeHtml(inv.salesmanName)}</strong></div>` : ''}
            ${customer_fields.show_payment_mode && !inv.isEstimation ? `<div style="display:flex;justify-content:space-between;gap:6px;"><span style="color:#475569;">${labels.status}:</span><strong style="color:${statusColor};text-align:right;">${escapeHtml(payStatusLabel)}${paymentModesStr ? ` (${escapeHtml(paymentModesStr)})` : ''}</strong></div>` : ''}
          </div>
        </div>

        <table style="width:100%;border-collapse:collapse;border:${cellBorder};margin-bottom:${isA5 ? '8px' : '10px'};">
          <thead>
            <tr style="background:${isVyapari ? '#fff7ed' : '#f1f5f9'};color:#0f172a;border-bottom:1.5px solid ${accent};">${thRow}</tr>
          </thead>
          <tbody>
            ${bodyRows}
            ${fillerRowsHtml}
            ${totalColsCount > 0 ? `<tr style="background:#f8fafc;font-weight:700;border-top:${cellBorder};">
              <td colspan="${Math.max(1, totalColsCount - 1)}" style="border:${cellBorder};padding:5px 8px;text-align:right;">${labels.itemsTotal} (${inv.items.length} ${inv.items.length === 1 ? labels.cycle : labels.cycles} &bull; ${labels.pieces})</td>
              <td style="border:${cellBorder};padding:5px 8px;text-align:right;">${formatMoneyINR(inv.subtotal, true)}</td>
            </tr>` : ''}
          </tbody>
        </table>

        <div style="display:grid;grid-template-columns:1.3fr 1fr;gap:${isA5 ? '8px' : '12px'};margin-bottom:${isA5 ? '8px' : '10px'};">
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${footer.show_amount_in_words ? `<div style="border:${cellBorder};padding:6px 8px;background:#f8fafc;">
              <div style="font-size:0.78em;font-weight:700;text-transform:uppercase;color:#475569;">${labels.amountInWords}</div>
              <div style="font-weight:700;color:#0f172a;margin-top:1px;">${escapeHtml(amountToIndianWords(inv.grandTotal, language))}</div>
            </div>` : ''}
            ${hsnTableHtml}
            ${warrantyHtml}
          </div>

          <div style="border:${cellBorder};padding:7px 10px;">
            <div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>${labels.subtotal}:</span><span>${formatMoneyINR(inv.subtotal, true)}</span></div>
            ${inv.discountAmount > 0 ? `<div style="display:flex;justify-content:space-between;color:#047857;margin-bottom:2px;"><span>${labels.billItemDiscount}</span><span>${formatMoneyINR(inv.discountAmount, true)}</span></div>` : ''}
            ${inv.additionalCharges > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>${labels.fittingDelivery}</span><span>${formatMoneyINR(inv.additionalCharges, true)}</span></div>` : ''}
            ${allowGstBreakup && inv.cgstAmount > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>CGST + SGST:</span><span>${formatMoneyINR(inv.cgstAmount + inv.sgstAmount, true)}</span></div>` : ''}
            ${allowGstBreakup && inv.igstAmount > 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>IGST:</span><span>${formatMoneyINR(inv.igstAmount, true)}</span></div>` : ''}
            ${inv.roundOff !== 0 ? `<div style="display:flex;justify-content:space-between;margin-bottom:2px;"><span>${labels.roundOff}:</span><span>${inv.roundOff.toFixed(2)}</span></div>` : ''}
            <div style="display:flex;justify-content:space-between;font-weight:900;font-size:1.16em;border-top:1.5px solid ${accent};border-bottom:1.5px solid ${accent};padding:4px 0;margin:4px 0;color:${accent};">
              <span>${labels.grandTotal}:</span><span>${formatMoneyINR(inv.grandTotal, true)}</span>
            </div>
            ${!inv.isEstimation ? `
              <div style="display:flex;justify-content:space-between;color:#047857;font-weight:700;"><span>${labels.paidReceived}:</span><span>${formatMoneyINR(inv.paidAmount, true)}</span></div>
              ${inv.balanceAmount > 0 ? `<div style="display:flex;justify-content:space-between;color:#b91c1c;font-weight:700;"><span>${labels.billBalance}:</span><span>${formatMoneyINR(inv.balanceAmount, true)}</span></div>` : ''}
              ${footer.show_previous_udhar && inv.customerCurrentBalance > 0 ? `<div style="display:flex;justify-content:space-between;margin-top:3px;padding-top:3px;border-top:1px dashed #cbd5e1;color:#991b1b;font-weight:700;font-size:0.92em;"><span>${labels.totalCustomerCredit}:</span><span>${formatMoneyINR(inv.customerCurrentBalance, true)}</span></div>` : ''}
            ` : ''}
          </div>
        </div>
      </div>

      <div>
        <div style="display:grid;grid-template-columns:${qrSvg ? '1fr auto' : '1fr'};gap:12px;border-top:${cellBorder};padding-top:8px;margin-bottom:8px;">
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${footer.show_bank_details && (inv.firmBankName || inv.firmAccountNo) ? `<div style="font-size:0.88em;color:#334155;">
              <strong style="color:#0f172a;">${labels.bankDetails}:</strong> ${escapeHtml(inv.firmBankName)} &bull; ${labels.account}: <strong>${escapeHtml(inv.firmAccountNo)}</strong> &bull; IFSC: <strong>${escapeHtml(inv.firmIfscCode)}</strong>${effectiveUpiId ? ` &bull; UPI: ${escapeHtml(effectiveUpiId)}` : ''}
            </div>` : ''}
            ${termsList.length ? `<div style="font-size:0.84em;color:#475569;"><strong style="color:#0f172a;">${labels.terms}:</strong>${termsList.map((ln) => `<div>${escapeHtml(localizeTemplateText(ln, language))}</div>`).join('')}</div>` : ''}
          </div>
          ${qrSvg ? `<div style="text-align:center;border:${cellBorder};padding:5px;background:#fff;">${qrSvg}<div style="font-size:0.78em;font-weight:700;margin-top:2px;">${labels.payViaUpi}</div><div style="font-size:0.72em;color:#475569;">${escapeHtml(effectiveUpiId)}</div></div>` : ''}
        </div>

        <div style="display:flex;justify-content:space-between;align-items:flex-end;padding-top:${isA5 ? '14px' : '22px'};border-top:1px solid #e2e8f0;">
          <div>
            ${footer.show_customer_sign ? `<div style="border-top:1px solid #64748b;padding-top:3px;min-width:140px;font-size:0.88em;font-weight:600;">${escapeHtml(labels.customerSignature)}</div>` : ''}
          </div>
          ${footer.footer_greeting ? `<div style="text-align:center;font-size:0.88em;font-weight:600;color:${accent};padding:0 10px;">${escapeHtml(localizeTemplateText(footer.footer_greeting, language))}</div>` : ''}
          <div style="text-align:right;">
            ${footer.show_auth_sign ? `<div>
              <div style="font-size:0.82em;color:#475569;margin-bottom:${isA5 ? '16px' : '22px'};">${labels.for} <strong>${escapeHtml(inv.firmName)}</strong></div>
              <div style="border-top:1px solid #64748b;padding-top:3px;min-width:150px;font-size:0.88em;font-weight:700;">${escapeHtml(localizeTemplateText(footer.auth_sign_label || labels.authorizedSignatory, language))}</div>
            </div>` : ''}
          </div>
        </div>
      </div>
    </div>
  `;
}

export function buildBillHtml(billData = {}, shopProfile = null, settings = {}) {
  const paperFormat = String(settings?.paperFormat || 'A4').toUpperCase();
  const is58mm = paperFormat === 'THERMAL_58' || paperFormat === '58MM';
  const isThermal = is58mm || paperFormat === 'THERMAL_80' || paperFormat === 'THERMAL_80MM' || paperFormat === '80MM';
  const isA5 = paperFormat === 'A5';

  // Honor synced Desktop EXE template object if passed; else resolve builtin templateId
  const rawTpl = settings?.templateConfig || settings?.syncedTemplate || settings?.templateId || 'classic_boxed_gst_a4';
  const normalizedTpl = normalizeTemplateState(rawTpl);
  const inv = normalizeBillInput(billData, shopProfile, settings);
  const copies = Number(settings?.copies) === 2 ? 2 : 1;

  const pageCssRule = is58mm
    ? '@page { size: 58mm auto; margin: 2mm; }'
    : isThermal
    ? '@page { size: 80mm auto; margin: 2.5mm; }'
    : isA5
    ? '@page { size: A5 portrait; margin: 5mm; }'
    : '@page { size: A4 portrait; margin: 6mm; }';

  const copyLabels =
    inv.language === 'mr'
      ? ['मूळ प्रत - ग्राहकासाठी', 'दुसरी प्रत - दुकानदारासाठी']
      : ['Original for Recipient', 'Duplicate for Office'];

  const sheetsHtml = Array.from({ length: copies })
    .map((_, idx) => {
      const sheet = renderSingleCopy({
        inv,
        normalizedTpl,
        paperFormat,
        settings,
        copyTag: copies === 2 ? copyLabels[idx] : '',
      });
      return idx < copies - 1 ? `${sheet}<div style="page-break-after:always;height:14px;"></div>` : sheet;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="${inv.language === 'mr' ? 'mr' : 'en'}">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(inv.firmName)} — ${escapeHtml(inv.invoiceNo)}</title>
  <style>
    ${pageCssRule}
    * { box-sizing: border-box; }
    body { margin: 0; padding: 12px; background: #e2e8f0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    @media print {
      body { background: #ffffff; padding: 0; margin: 0; }
      [data-invoice-sheet="true"] { width: 100% !important; max-width: 100% !important; min-height: 0 !important; height: auto !important; box-shadow: none !important; }
    }
  </style>
</head>
<body>
  ${sheetsHtml}
</body>
</html>`;
}
