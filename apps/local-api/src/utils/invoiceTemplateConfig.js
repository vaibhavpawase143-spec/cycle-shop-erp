const VALID_PAPER_SIZES = ['A4', 'A5', 'THERMAL_80MM', '80MM', '58MM'];
const VALID_LAYOUT_STYLES = ['CLASSIC_BOXED', 'TRADITIONAL_VYAPARI', 'MODERN_CLEAN'];

const DEFAULT_TEMPLATE_CONFIG = {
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

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function deepMergeConfig(base, incoming) {
  const out = { ...(base || {}) };
  for (const [k, val] of Object.entries(incoming || {})) {
    if (isPlainObject(val) && isPlainObject(out[k])) {
      out[k] = deepMergeConfig(out[k], val);
    } else if (val !== undefined) {
      out[k] = val;
    }
  }
  return out;
}

const DEFAULT_PRESET_TEMPLATES = [
  {
    template_name: 'Classic Boxed GST A4',
    paper_size: 'A4',
    layout_style: 'CLASSIC_BOXED',
    is_default: true,
    config_json: DEFAULT_TEMPLATE_CONFIG,
  },
  {
    template_name: 'Traditional Vyapari Stationery A4',
    paper_size: 'A4',
    layout_style: 'TRADITIONAL_VYAPARI',
    is_default: false,
    config_json: deepMergeConfig(DEFAULT_TEMPLATE_CONFIG, {
      branding: {
        logo_position: 'CENTER',
        dealer_subtitle: 'Authorised Multi-Brand Bicycle & E-Cycle Dealers',
        accent_color: '#7C2D12',
        border_style: 'DOUBLE',
        font_family: 'SERIF',
        font_scale: 'MEDIUM',
      },
      header_fields: {
        show_email: false,
        invoice_title: 'CASH / CREDIT MEMO',
      },
      customer_fields: {
        show_delivery_note: true,
      },
      columns: {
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
        auth_sign_label: 'For Showroom (Proprietor)',
        terms_lines: [
          '1. Goods once sold will not be taken back or exchanged.',
          '2. Frame & E-Cycle Battery warranty strictly as per company policy.',
          '3. Interest @ 18% p.a. will be charged on overdue bills.',
        ],
        footer_greeting: 'Subject to Local Jurisdiction • Thank you, Visit Again!',
      },
    }),
  },
  {
    template_name: '80mm Thermal POS Receipt',
    paper_size: 'THERMAL_80MM',
    layout_style: 'MODERN_CLEAN',
    is_default: false,
    config_json: deepMergeConfig(DEFAULT_TEMPLATE_CONFIG, {
      branding: {
        logo_position: 'CENTER',
        dealer_subtitle: 'Complete Bicycles & E-Cycles',
        accent_color: '#0F172A',
        border_style: 'NONE',
        font_family: 'MONO',
        font_scale: 'SMALL',
      },
      header_fields: {
        show_pan: false,
        show_email: false,
        show_state_code: false,
        invoice_title: 'RETAIL CASH RECEIPT',
      },
      customer_fields: {
        show_customer_address: false,
        show_customer_gstin: false,
      },
      columns: {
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
    }),
  },
];

function sanitizeColumns(rawCols = {}, paperSize = 'A4') {
  const isThermal = ['THERMAL_80MM', '80MM', '58MM'].includes(paperSize);
  const out = {};
  for (const [key, defVal] of Object.entries(DEFAULT_TEMPLATE_CONFIG.columns)) {
    if (key === 'min_filler_rows') {
      const n = Number(rawCols.min_filler_rows ?? (isThermal ? 0 : defVal));
      out.min_filler_rows = Math.max(0, Math.min(20, Number.isFinite(n) ? Math.round(n) : 0));
      continue;
    }
    const inc = rawCols[key];
    out[key] = {
      visible: typeof inc?.visible === 'boolean' ? inc.visible : defVal.visible,
      label: String(inc?.label || defVal.label).trim().slice(0, 50) || defVal.label,
    };
  }
  return out;
}

function normalizeConfigJson(rawConfig = {}, legacy = {}, paperSize = 'A4') {
  const merged = deepMergeConfig(DEFAULT_TEMPLATE_CONFIG, rawConfig);

  // If saved from a legacy caller without config_json sections, honor legacy overrides
  const hasRichConfig = isPlainObject(rawConfig) && Object.keys(rawConfig).length > 0;
  if (!hasRichConfig && isPlainObject(legacy)) {
    const legVis = legacy.visible_fields_json || {};
    const legLogo = legacy.logo_config_json || {};
    const legHf = legacy.header_footer_json || {};
    if (legLogo.show_logo === false) merged.branding.logo_position = 'NONE';
    else if (legLogo.position) merged.branding.logo_position = String(legLogo.position).toUpperCase();
    if (legLogo.logo_url) merged.branding.logo_url = String(legLogo.logo_url);
    if (legHf.header_title) merged.header_fields.invoice_title = String(legHf.header_title);
    if (legHf.header_subtitle) merged.branding.dealer_subtitle = String(legHf.header_subtitle);
    if (legHf.footer_note) merged.footer.footer_greeting = String(legHf.footer_note);
    if (legHf.signatory_label) merged.footer.auth_sign_label = String(legHf.signatory_label);
    if (typeof legVis.show_hsn === 'boolean') merged.columns.hsn_code.visible = legVis.show_hsn;
    if (typeof legVis.show_frame_no === 'boolean') merged.columns.frame_number.visible = legVis.show_frame_no;
    if (typeof legVis.show_e_cycle_serials === 'boolean') merged.columns.ecycle_serials.visible = legVis.show_e_cycle_serials;
    if (typeof legVis.show_discount_column === 'boolean') merged.columns.discount.visible = legVis.show_discount_column;
    if (typeof legVis.show_gst_breakdown === 'boolean') merged.columns.gst_split.visible = legVis.show_gst_breakdown;
    if (typeof legVis.show_bank_details === 'boolean') merged.footer.show_bank_details = legVis.show_bank_details;
    if (typeof legVis.show_upi_qr === 'boolean') merged.footer.show_upi_qr = legVis.show_upi_qr;
    if (typeof legVis.show_customer_address === 'boolean') merged.customer_fields.show_customer_address = legVis.show_customer_address;
    if (typeof legVis.show_customer_gstin === 'boolean') merged.customer_fields.show_customer_gstin = legVis.show_customer_gstin;
    if (typeof legVis.show_payment_split === 'boolean') merged.customer_fields.show_payment_mode = legVis.show_payment_split;
    if (legacy.terms_and_conditions) {
      merged.footer.terms_lines = String(legacy.terms_and_conditions)
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }

  const branding = {
    logo_position: ['LEFT', 'CENTER', 'RIGHT', 'NONE'].includes(String(merged.branding?.logo_position).toUpperCase())
      ? String(merged.branding.logo_position).toUpperCase()
      : 'LEFT',
    logo_url: String(merged.branding?.logo_url || '').slice(0, 100000),
    dealer_subtitle: String(merged.branding?.dealer_subtitle || '').slice(0, 140),
    accent_color: /^#[0-9A-Fa-f]{3,8}$/.test(String(merged.branding?.accent_color || ''))
      ? String(merged.branding.accent_color)
      : '#0F3D91',
    border_style: ['SOLID', 'DOUBLE', 'NONE'].includes(String(merged.branding?.border_style).toUpperCase())
      ? String(merged.branding.border_style).toUpperCase()
      : 'SOLID',
    font_family: ['SANS', 'SERIF', 'MONO'].includes(String(merged.branding?.font_family).toUpperCase())
      ? String(merged.branding.font_family).toUpperCase()
      : 'SANS',
    font_scale: ['SMALL', 'MEDIUM', 'LARGE'].includes(String(merged.branding?.font_scale).toUpperCase())
      ? String(merged.branding.font_scale).toUpperCase()
      : 'MEDIUM',
  };

  const header_fields = {
    show_gstin: merged.header_fields?.show_gstin !== false,
    show_pan: Boolean(merged.header_fields?.show_pan),
    show_email: Boolean(merged.header_fields?.show_email),
    show_second_phone: Boolean(merged.header_fields?.show_second_phone),
    show_state_code: Boolean(merged.header_fields?.show_state_code),
    invoice_title: String(merged.header_fields?.invoice_title || 'TAX INVOICE').trim().slice(0, 60) || 'TAX INVOICE',
  };

  const customer_fields = {
    show_customer_address: merged.customer_fields?.show_customer_address !== false,
    show_customer_gstin: merged.customer_fields?.show_customer_gstin !== false,
    show_salesman: Boolean(merged.customer_fields?.show_salesman),
    show_payment_mode: merged.customer_fields?.show_payment_mode !== false,
    show_delivery_note: Boolean(merged.customer_fields?.show_delivery_note),
  };

  const columns = sanitizeColumns(merged.columns || {}, paperSize);

  const termsLines = Array.isArray(merged.footer?.terms_lines)
    ? merged.footer.terms_lines.map((line) => String(line || '').trim()).filter(Boolean).slice(0, 12)
    : DEFAULT_TEMPLATE_CONFIG.footer.terms_lines;

  const footer = {
    show_amount_in_words: Boolean(merged.footer?.show_amount_in_words),
    show_bank_details: Boolean(merged.footer?.show_bank_details),
    show_upi_qr: Boolean(merged.footer?.show_upi_qr),
    upi_id: String(merged.footer?.upi_id || '').trim().slice(0, 120),
    show_previous_udhar: Boolean(merged.footer?.show_previous_udhar),
    show_hsn_summary: Boolean(merged.footer?.show_hsn_summary),
    show_customer_sign: Boolean(merged.footer?.show_customer_sign),
    show_auth_sign: merged.footer?.show_auth_sign !== false,
    auth_sign_label: String(merged.footer?.auth_sign_label || 'Authorized Signatory').trim().slice(0, 60) || 'Authorized Signatory',
    terms_lines: termsLines,
    footer_greeting: String(merged.footer?.footer_greeting || '').slice(0, 200),
  };

  return { branding, header_fields, customer_fields, columns, footer };
}

function buildLegacyFromConfig(configJson, existingLegacy = {}) {
  const { branding, header_fields, customer_fields, columns, footer } = configJson;
  return {
    logo_config_json: {
      ...(isPlainObject(existingLegacy.logo_config_json) ? existingLegacy.logo_config_json : {}),
      show_logo: branding.logo_position !== 'NONE',
      position: branding.logo_position === 'NONE' ? 'LEFT' : branding.logo_position,
      logo_url: branding.logo_url || '',
    },
    visible_fields_json: {
      ...(isPlainObject(existingLegacy.visible_fields_json) ? existingLegacy.visible_fields_json : {}),
      show_hsn: Boolean(columns.hsn_code?.visible),
      show_frame_no: Boolean(columns.frame_number?.visible),
      show_e_cycle_serials: Boolean(columns.ecycle_serials?.visible),
      show_discount_column: Boolean(columns.discount?.visible),
      show_gst_breakdown: Boolean(columns.gst_split?.visible),
      show_customer_address: Boolean(customer_fields.show_customer_address),
      show_customer_gstin: Boolean(customer_fields.show_customer_gstin),
      show_payment_split: Boolean(customer_fields.show_payment_mode),
      show_bank_details: Boolean(footer.show_bank_details),
      show_upi_qr: Boolean(footer.show_upi_qr),
      show_signatory: Boolean(footer.show_auth_sign),
      show_warranty: existingLegacy.visible_fields_json?.show_warranty !== false,
      bilingual_labels: existingLegacy.visible_fields_json?.bilingual_labels !== false,
    },
    header_footer_json: {
      ...(isPlainObject(existingLegacy.header_footer_json) ? existingLegacy.header_footer_json : {}),
      header_title: header_fields.invoice_title,
      header_subtitle: branding.dealer_subtitle,
      footer_note: footer.footer_greeting,
      signatory_label: footer.auth_sign_label,
    },
    terms_and_conditions: (footer.terms_lines || []).join('\n'),
  };
}

function normalizeTemplatePayload(payload = {}) {
  const rawPaper = String(payload.paper_size || 'A4').toUpperCase();
  const paper_size = VALID_PAPER_SIZES.includes(rawPaper) ? rawPaper : 'A4';
  const rawLayout = String(payload.layout_style || 'CLASSIC_BOXED').toUpperCase();
  const layout_style = VALID_LAYOUT_STYLES.includes(rawLayout) ? rawLayout : 'CLASSIC_BOXED';

  const config_json = normalizeConfigJson(payload.config_json, payload, paper_size);
  const legacy = buildLegacyFromConfig(config_json, payload);

  return {
    template_name: String(payload.template_name || '').trim(),
    firm_id: payload.firm_id || null,
    paper_size,
    layout_style,
    is_default: typeof payload.is_default === 'boolean' ? payload.is_default : undefined,
    config_json,
    ...legacy,
  };
}

function hydrateTemplateRow(row) {
  if (!row) return null;
  const paperSize = VALID_PAPER_SIZES.includes(String(row.paper_size || '').toUpperCase())
    ? String(row.paper_size).toUpperCase()
    : 'A4';
  const layoutStyle = VALID_LAYOUT_STYLES.includes(String(row.layout_style || '').toUpperCase())
    ? String(row.layout_style).toUpperCase()
    : 'CLASSIC_BOXED';
  const config_json = normalizeConfigJson(row.config_json, row, paperSize);
  return {
    ...row,
    paper_size: paperSize,
    layout_style: layoutStyle,
    config_json,
  };
}

module.exports = {
  VALID_PAPER_SIZES,
  VALID_LAYOUT_STYLES,
  DEFAULT_TEMPLATE_CONFIG,
  DEFAULT_PRESET_TEMPLATES,
  normalizeConfigJson,
  normalizeTemplatePayload,
  hydrateTemplateRow,
};
