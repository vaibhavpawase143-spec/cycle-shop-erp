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
    terms_lines: [
      '1. Complete bicycles & e-cycles sold in PCS only.',
      '2. Warranty valid on manufacturing defects as per brand terms.',
      '3. Goods once sold will not be taken back without prior inspection.',
    ],
    footer_greeting: 'Thank you for riding with us! Visit again for free first-month tune-up.',
  },
};

export const COLUMN_DEFINITIONS = [
  { key: 'sr_no', title: 'Sr. No.' },
  { key: 'description', title: 'Item / Model Description' },
  { key: 'hsn_code', title: 'HSN Code' },
  { key: 'frame_number', title: 'Frame / Chassis No.' },
  { key: 'ecycle_serials', title: 'E-Cycle Battery / Motor' },
  { key: 'mrp', title: 'MRP Column' },
  { key: 'qty', title: 'Qty (PCS)' },
  { key: 'rate', title: 'Selling Rate' },
  { key: 'discount', title: 'Discount' },
  { key: 'taxable_value', title: 'Taxable Value' },
  { key: 'gst_split', title: 'GST % & Amount' },
  { key: 'line_total', title: 'Line Total Amount' },
];

export const BUILTIN_PRESETS = [
  {
    key: 'CLASSIC_BOXED_A4',
    template_name: 'Classic Boxed GST A4',
    paper_size: 'A4',
    layout_style: 'CLASSIC_BOXED',
    config_json: DEFAULT_TEMPLATE_CONFIG,
  },
  {
    key: 'TRADITIONAL_VYAPARI_A4',
    template_name: 'Traditional Vyapari Stationery A4',
    paper_size: 'A4',
    layout_style: 'TRADITIONAL_VYAPARI',
    config_json: {
      ...DEFAULT_TEMPLATE_CONFIG,
      branding: {
        ...DEFAULT_TEMPLATE_CONFIG.branding,
        logo_position: 'CENTER',
        dealer_subtitle: 'Authorised Multi-Brand Bicycle & E-Cycle Dealers',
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
        auth_sign_label: 'For Showroom (Proprietor)',
        terms_lines: [
          '1. Goods once sold will not be taken back or exchanged.',
          '2. Frame & E-Cycle Battery warranty strictly as per company policy.',
          '3. Interest @ 18% p.a. will be charged on overdue bills.',
        ],
        footer_greeting: 'Subject to Local Jurisdiction • Thank you, Visit Again!',
      },
    },
  },
  {
    key: 'THERMAL_80MM',
    template_name: '80mm Thermal POS Receipt',
    paper_size: 'THERMAL_80MM',
    layout_style: 'MODERN_CLEAN',
    config_json: {
      ...DEFAULT_TEMPLATE_CONFIG,
      branding: {
        ...DEFAULT_TEMPLATE_CONFIG.branding,
        logo_position: 'CENTER',
        dealer_subtitle: 'Complete Bicycles & E-Cycles',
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
        auth_sign_label: 'Cashier',
        terms_lines: [
          '1. Exchange within 7 days in unused condition.',
          '2. Warranty valid with original bill only.',
        ],
        footer_greeting: 'Thank you for shopping! Ride Safe.',
      },
    },
  },
];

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
  const paper_size = String(tpl.paper_size || 'A4').toUpperCase();
  const layout_style = String(tpl.layout_style || 'CLASSIC_BOXED').toUpperCase();
  return {
    id: tpl.id || null,
    firm_id: tpl.firm_id || null,
    template_name: tpl.template_name || 'Classic Boxed GST A4',
    paper_size,
    layout_style,
    is_default: Boolean(tpl.is_default),
    config_json: mergeTemplateConfig(tpl.config_json, tpl),
  };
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

// Convert numeric INR amount into Indian numbering words.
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
  if (paise > 0) {
    result += ` and ${twoDigits(paise)} Paise`;
  }
  return `${result} Only`;
}

export function buildSamplePreviewInvoice(shopProfile = null, firm = null) {
  return {
    id: 'preview-sample',
    invoice_no: 'RET-20261209-001',
    invoice_type: 'RETAIL',
    billing_mode: 'GST',
    invoice_date: new Date().toISOString(),
    payment_status: 'PARTIAL',
    salesman_name: 'Rutik Pawar',
    customer_name: 'Aarav Deshmukh',
    customer_mobile: '9823011223',
    customer_address: '42, MG Road, Near Bus Stand',
    customer_city: 'Sangamner',
    customer_state: 'Maharashtra',
    customer_state_code: '27',
    customer_gstin: '27AABCU9603R1ZM',
    customer_current_balance: 3500,
    shop_name: shopProfile?.name || 'CyclePro Showroom',
    shop_legal_name: firm?.legal_name || shopProfile?.legal_name || shopProfile?.name || 'Pawar Cycle Works',
    shop_address: firm?.address || shopProfile?.address || 'Shop 12, Station Road, Market Yard',
    shop_city: shopProfile?.city || 'Pune',
    shop_state: firm?.state || shopProfile?.state || 'Maharashtra',
    shop_state_code: firm?.state_code || shopProfile?.state_code || '27',
    shop_pincode: shopProfile?.pincode || '411001',
    shop_phone: shopProfile?.phone || '9876543210',
    shop_whatsapp_no: shopProfile?.whatsapp_no || '9890123456',
    shop_email: shopProfile?.email || 'sales@cycleproshowroom.in',
    shop_logo_url: shopProfile?.logo_url || '',
    firm_legal_name: firm?.legal_name || shopProfile?.legal_name || shopProfile?.name || 'Pawar Cycle Works',
    firm_gstin: firm?.gstin || shopProfile?.gstin || '27AABCP1234F1Z5',
    firm_pan: firm?.pan || 'AABCP1234F',
    firm_state: firm?.state || shopProfile?.state || 'Maharashtra',
    firm_state_code: firm?.state_code || shopProfile?.state_code || '27',
    firm_bank_name: firm?.bank_name || 'State Bank of India',
    firm_account_no: firm?.account_no || '30991234567',
    firm_ifsc_code: firm?.ifsc_code || 'SBIN0000455',
    firm_upi_id: firm?.upi_id || 'pawarcycles@sbi',
    firm_jurisdiction_city: firm?.jurisdiction_city || shopProfile?.city || 'Pune',
    subtotal: 29500,
    discount_amount: 1000,
    additional_charges: 250,
    taxable_amount: 27380.95,
    cgst_amount: 684.52,
    sgst_amount: 684.53,
    igst_amount: 0,
    round_off: 0,
    grand_total: 28750,
    paid_amount: 25250,
    balance_amount: 3500,
    delivery_details_json: {
      note: 'Fitted with Mudguard, Side Stand & Bell',
    },
    payments: [
      { id: 'p1', payment_mode: 'UPI', amount: 15250 },
      { id: 'p2', payment_mode: 'CASH', amount: 10000 },
    ],
    warranties: [
      {
        id: 'w1',
        frame_number: 'LECTRO-C5X-26001',
        warranty_type: 'E_CYCLE_BATTERY',
        end_date: new Date(Date.now() + 365 * 86400000).toISOString(),
      },
    ],
    items: [
      {
        id: 'i1',
        brand_name: 'Hero Lectro',
        model_name: 'C5X Alloy E-Cycle',
        size: '27.5T',
        color: 'Matte Black',
        sku: 'HL-C5X-275',
        hsn_code: '87116010',
        frame_number_snapshot: 'LECTRO-C5X-26001',
        e_cycle_serials_json: { battery_no: 'BAT-99201', motor_no: 'MOT-55102', charger_no: 'CHG-1102' },
        mrp: 29999,
        qty: 1,
        selling_price: 28000,
        item_discount: 1000,
        gst_rate: 5,
        gst_amount: 1285.71,
        line_total: 27000,
      },
      {
        id: 'i2',
        brand_name: 'Hero',
        model_name: 'Sprint Junior 16T',
        size: '16T',
        color: 'Blue',
        sku: 'HR-SJ16',
        hsn_code: '87120010',
        frame_number_snapshot: 'HERO-SJ16-00419',
        e_cycle_serials_json: null,
        mrp: 3990,
        qty: 1,
        selling_price: 1500,
        item_discount: 0,
        gst_rate: 5,
        gst_amount: 71.43,
        line_total: 1500,
      },
    ],
  };
}
