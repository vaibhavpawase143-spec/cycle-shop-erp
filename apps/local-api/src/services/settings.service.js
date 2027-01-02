const crypto = require('crypto');
const { execFile } = require('child_process');
const CURRENT_VERSION = require('../config/appVersion');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const { getExistingTables, columnExists, getUserAccessContext } = require('../utils/schemaHelpers');
const { sendBackupLinkedConfirmationEmail } = require('./emailOtp.service');
const {
  DEFAULT_PRESET_TEMPLATES,
  normalizeTemplatePayload,
  hydrateTemplateRow,
} = require('../utils/invoiceTemplateConfig');

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const INDIAN_STATE_CODES = {
  'Jammu & Kashmir': '01',
  'Himachal Pradesh': '02',
  Punjab: '03',
  Chandigarh: '04',
  Uttarakhand: '05',
  Haryana: '06',
  Delhi: '07',
  Rajasthan: '08',
  'Uttar Pradesh': '09',
  Bihar: '10',
  Sikkim: '11',
  'Arunachal Pradesh': '12',
  Nagaland: '13',
  Manipur: '14',
  Mizoram: '15',
  Tripura: '16',
  Meghalaya: '17',
  Assam: '18',
  'West Bengal': '19',
  Jharkhand: '20',
  Odisha: '21',
  Chhattisgarh: '22',
  'Madhya Pradesh': '23',
  Gujarat: '24',
  'Dadra & Nagar Haveli and Daman & Diu': '26',
  Maharashtra: '27',
  'Andhra Pradesh': '37',
  Karnataka: '29',
  Goa: '30',
  Lakshadweep: '31',
  Kerala: '32',
  'Tamil Nadu': '33',
  Puducherry: '34',
  'Andaman & Nicobar Islands': '35',
  Telangana: '36',
};

const DEFAULT_SHOP_SETTINGS = {
  general: {
    startup_screen: '/dashboard',
    default_financial_year: '2026-27',
    auto_logout_minutes: 0,
    barcode_scanner_mode: 'USB_HID',
    default_unit: 'PCS',
    currency: 'INR',
  },
  billing: {
    default_billing_mode: 'GST',
    default_invoice_type: 'RETAIL',
    prefixes: { retail: 'RET-', wholesale: 'WHO-', purchase: 'PUR-', quotation: 'QUO-' },
    starting_sequences: { retail: 1, wholesale: 1, purchase: 1, quotation: 1 },
    round_off_rule: 'NEAREST',
    mandatory_frame_no: true,
    allow_negative_stock: false,
    walkin_customer_default: true,
    customer_bill_mode: 'SYSTEM_DEFAULT',
    default_customer_name: '',
    default_customer_phone: '',
    default_warranty_months: 12,
  },
  printer: {
    default_paper_size: 'A4',
    default_printer_name: 'Microsoft Print to PDF',
    auto_print_after_save: false,
    print_copies: 1,
    thermal_cut_mode: 'PARTIAL',
    margins_mm: { top: 8, right: 8, bottom: 8, left: 8 },
  },
  offline_sync: {
    offline_mode_enabled: true,
    auto_sync_interval_sec: 60,
    sync_on_startup: true,
    sync_on_exit: true,
    conflict_strategy: 'SERVER_TIMESTAMP_WINS',
    local_cache_retention_days: 90,
    mobile_vps_url: '',
  },
  approval_rules: {
    require_owner_bill_cancel: true,
    require_owner_high_discount: true,
    high_discount_threshold_percent: 10,
    require_owner_stock_adjustment: true,
    require_owner_backdated_entry: true,
    require_owner_purchase_return_edit: true,
  },
  regional: {
    language: 'en',
    date_format: 'DD/MM/YYYY',
    time_format: '12H',
    number_format: 'en-IN',
    currency_symbol: '₹',
    timezone: 'Asia/Kolkata',
  },
  notifications: {
    in_app: {
      low_stock_alert: true,
      low_stock_threshold_pcs: 3,
      auto_backup_status: true,
      document_expiry_alert: true,
      calendar_expense_reminders: true,
    },
    whatsapp_sms: {
      enabled: false,
      bill_share_enabled: false,
      bill_share_template:
        'Namaskar {{customer_name}}, thank you for buying from {{shop_name}}! Invoice {{invoice_no}} Total: ₹{{grand_total}}.',
      payment_reminder_enabled: false,
      payment_reminder_template:
        'Namaskar {{customer_name}}, gentle reminder from {{shop_name}} for pending balance ₹{{balance_amount}} (Inv {{invoice_no}}).',
    },
  },
  advanced: {
    debug_logs_enabled: false,
    local_db_display_path: 'PostgreSQL Local Cluster (cyclepro_erp)',
    audit_retention_days: 1095,
    factory_reset_locked: true,
  },
};

const SECTION_COLUMN_MAP = {
  general: 'general_config_json',
  billing: 'billing_config_json',
  printer: 'printer_config_json',
  offline_sync: 'offline_sync_config_json',
  approval_rules: 'approval_rules_json',
  regional: 'regional_config_json',
  notifications: 'notification_config_json',
  advanced: 'advanced_config_json',
};

const DEFAULT_USER_PREFERENCES = {
  language: 'en',
  theme: 'light',
  font_size: 'medium',
  ui_density: 'comfortable',
  dashboard_layout_json: { show_kpis: true, show_charts: true, compact_cards: false },
  notification_prefs_json: { sound_enabled: true, desktop_toasts: true },
  shortcuts_json: {
    new_sale: 'F2',
    new_purchase: 'F4',
    quick_search: 'Ctrl+K',
    open_settings: 'Ctrl+,',
  },
};

function createHttpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isPlainObject(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function deepMerge(target, source) {
  const result = { ...(target || {}) };
  for (const [key, value] of Object.entries(source || {})) {
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = deepMerge(result[key], value);
    } else if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function validateSectionPatch(section, merged) {
  if (section === 'general') {
    const fy = String(merged.default_financial_year || '2026-27');
    if (!/^\d{4}-\d{2}$/.test(fy)) {
      throw createHttpError('default_financial_year must match YYYY-YY format');
    }
    const logoutMins = Number(merged.auto_logout_minutes ?? 0);
    return {
      ...merged,
      default_unit: 'PCS',
      currency: 'INR',
      auto_logout_minutes: Math.max(0, Math.min(480, Number.isFinite(logoutMins) ? logoutMins : 0)),
      barcode_scanner_mode: ['USB_HID', 'CAMERA', 'MANUAL'].includes(merged.barcode_scanner_mode)
        ? merged.barcode_scanner_mode
        : 'USB_HID',
    };
  }

  if (section === 'billing') {
    const mode = ['GST', 'COMPOSITION', 'NON_GST'].includes(String(merged.default_billing_mode).toUpperCase())
      ? String(merged.default_billing_mode).toUpperCase()
      : 'GST';
    const invType = ['RETAIL', 'WHOLESALE'].includes(String(merged.default_invoice_type).toUpperCase())
      ? String(merged.default_invoice_type).toUpperCase()
      : 'RETAIL';
    const roundRule = ['NEAREST', 'UP', 'DOWN', 'NONE'].includes(String(merged.round_off_rule).toUpperCase())
      ? String(merged.round_off_rule).toUpperCase()
      : 'NEAREST';

    const parsedWarranty = Number(merged.default_warranty_months ?? 12);
    const parsedGst = Number(merged.default_gst_rate ?? 5);
    const safeSeq = (val) => {
      const n = parseInt(val, 10);
      return Number.isFinite(n) && n >= 1 ? n : 1;
    };
    const VALID_CUST_MODES = new Set(['SYSTEM_DEFAULT', 'CUSTOMER_NAME', 'PHONE', 'CUSTOM']);
    const rawCustMode = String(merged.customer_bill_mode || 'SYSTEM_DEFAULT').trim().toUpperCase();
    const customerBillMode = VALID_CUST_MODES.has(rawCustMode) ? rawCustMode : 'SYSTEM_DEFAULT';
    const defaultCustomerName =
      merged.default_customer_name !== undefined ? String(merged.default_customer_name || '').trim().slice(0, 120) : '';
    const defaultCustomerPhone =
      merged.default_customer_phone !== undefined ? String(merged.default_customer_phone || '').replace(/\D/g, '').slice(-10) : '';

    if (customerBillMode === 'CUSTOM') {
      if (!defaultCustomerName) {
        throw createHttpError('Default customer name is required when Customer Bill Mode is CUSTOM', 400);
      }
      if (defaultCustomerPhone && !/^[6-9]\d{9}$/.test(defaultCustomerPhone)) {
        throw createHttpError('Default customer phone must be a valid 10-digit Indian mobile number', 400);
      }
    }

    return {
      ...merged,
      default_billing_mode: mode,
      default_invoice_type: invType,
      round_off_rule: roundRule,
      allow_negative_stock: false,
      mandatory_frame_no: merged.mandatory_frame_no !== false,
      walkin_customer_default: merged.walkin_customer_default !== false,
      customer_bill_mode: customerBillMode,
      default_customer_name: defaultCustomerName,
      default_customer_phone: defaultCustomerPhone,
      default_warranty_months: Math.max(0, Math.min(120, Number.isFinite(parsedWarranty) ? parsedWarranty : 12)),
      default_gst_rate: Math.max(0, Math.min(28, Number.isFinite(parsedGst) ? parsedGst : 5)),
      terms_and_conditions:
        merged.terms_and_conditions !== undefined ? String(merged.terms_and_conditions || '').trim() : '',
      warranty_terms:
        merged.warranty_terms !== undefined ? String(merged.warranty_terms || '').trim() : '',
      prefixes: {
        retail: String(merged.prefixes?.retail || 'RET-').slice(0, 12),
        wholesale: String(merged.prefixes?.wholesale || 'WHO-').slice(0, 12),
        purchase: String(merged.prefixes?.purchase || 'PUR-').slice(0, 12),
        quotation: String(merged.prefixes?.quotation || 'QUO-').slice(0, 12),
      },
      starting_sequences: {
        retail: safeSeq(merged.starting_sequences?.retail),
        wholesale: safeSeq(merged.starting_sequences?.wholesale),
        purchase: safeSeq(merged.starting_sequences?.purchase),
        quotation: safeSeq(merged.starting_sequences?.quotation),
      },
    };
  }

  if (section === 'printer') {
    const paper = ['A4', '80MM', '58MM'].includes(String(merged.default_paper_size).toUpperCase())
      ? String(merged.default_paper_size).toUpperCase()
      : 'A4';
    return {
      ...merged,
      default_paper_size: paper,
      default_printer_name: String(merged.default_printer_name || 'Microsoft Print to PDF').slice(0, 150),
      auto_print_after_save: Boolean(merged.auto_print_after_save),
      print_copies: Math.max(1, Math.min(5, parseInt(merged.print_copies || 1, 10))),
      thermal_cut_mode: ['FULL', 'PARTIAL', 'NONE'].includes(merged.thermal_cut_mode)
        ? merged.thermal_cut_mode
        : 'PARTIAL',
    };
  }

  if (section === 'offline_sync') {
    return {
      ...merged,
      offline_mode_enabled: merged.offline_mode_enabled !== false,
      auto_sync_interval_sec: Math.max(15, Math.min(3600, parseInt(merged.auto_sync_interval_sec || 60, 10))),
      sync_on_startup: Boolean(merged.sync_on_startup),
      sync_on_exit: Boolean(merged.sync_on_exit),
      local_cache_retention_days: Math.max(7, Math.min(3650, parseInt(merged.local_cache_retention_days || 90, 10))),
      mobile_vps_url: String(merged.mobile_vps_url || '').trim(),
    };
  }

  if (section === 'approval_rules') {
    return {
      require_owner_bill_cancel: Boolean(merged.require_owner_bill_cancel),
      require_owner_high_discount: Boolean(merged.require_owner_high_discount),
      high_discount_threshold_percent: Math.max(
        0,
        Math.min(100, Number(merged.high_discount_threshold_percent ?? 10))
      ),
      require_owner_stock_adjustment: Boolean(merged.require_owner_stock_adjustment),
      require_owner_backdated_entry: Boolean(merged.require_owner_backdated_entry),
      require_owner_purchase_return_edit: Boolean(merged.require_owner_purchase_return_edit),
    };
  }

  if (section === 'regional') {
    return {
      language: merged.language === 'mr' ? 'mr' : 'en',
      date_format: ['DD/MM/YYYY', 'YYYY-MM-DD', 'DD-MMM-YYYY'].includes(merged.date_format)
        ? merged.date_format
        : 'DD/MM/YYYY',
      time_format: merged.time_format === '24H' ? '24H' : '12H',
      number_format: 'en-IN',
      currency_symbol: '₹',
      timezone: 'Asia/Kolkata',
    };
  }

  if (section === 'notifications') {
    return {
      in_app: {
        low_stock_alert: Boolean(merged.in_app?.low_stock_alert),
        low_stock_threshold_pcs: Math.max(1, parseInt(merged.in_app?.low_stock_threshold_pcs || 3, 10)),
        auto_backup_status: Boolean(merged.in_app?.auto_backup_status),
        document_expiry_alert: Boolean(merged.in_app?.document_expiry_alert),
        calendar_expense_reminders: Boolean(merged.in_app?.calendar_expense_reminders),
      },
      whatsapp_sms: {
        enabled: Boolean(merged.whatsapp_sms?.enabled),
        bill_share_enabled: Boolean(merged.whatsapp_sms?.bill_share_enabled),
        bill_share_template: String(
          merged.whatsapp_sms?.bill_share_template || DEFAULT_SHOP_SETTINGS.notifications.whatsapp_sms.bill_share_template
        ),
        payment_reminder_enabled: Boolean(merged.whatsapp_sms?.payment_reminder_enabled),
        payment_reminder_template: String(
          merged.whatsapp_sms?.payment_reminder_template ||
            DEFAULT_SHOP_SETTINGS.notifications.whatsapp_sms.payment_reminder_template
        ),
      },
    };
  }

  if (section === 'advanced') {
    return {
      ...merged,
      debug_logs_enabled: Boolean(merged.debug_logs_enabled),
      audit_retention_days: Math.max(365, parseInt(merged.audit_retention_days || 1095, 10)),
      factory_reset_locked: true,
    };
  }

  return merged;
}

function hydrateSettingsRow(row) {
  return {
    id: row.id,
    shop_id: row.shop_id,
    general: deepMerge(DEFAULT_SHOP_SETTINGS.general, row.general_config_json),
    billing: deepMerge(DEFAULT_SHOP_SETTINGS.billing, row.billing_config_json),
    printer: deepMerge(DEFAULT_SHOP_SETTINGS.printer, row.printer_config_json),
    offline_sync: deepMerge(DEFAULT_SHOP_SETTINGS.offline_sync, row.offline_sync_config_json),
    approval_rules: deepMerge(DEFAULT_SHOP_SETTINGS.approval_rules, row.approval_rules_json),
    regional: deepMerge(DEFAULT_SHOP_SETTINGS.regional, row.regional_config_json),
    notifications: deepMerge(DEFAULT_SHOP_SETTINGS.notifications, row.notification_config_json),
    advanced: deepMerge(DEFAULT_SHOP_SETTINGS.advanced, row.advanced_config_json),
    updated_at: row.updated_at,
    sync_status: row.sync_status,
  };
}

async function ensureShopSettings(client, shopId) {
  const res = await client.query(
    `SELECT * FROM shop_settings WHERE shop_id = $1 LIMIT 1`,
    [shopId]
  );
  if (res.rows.length > 0) {
    return hydrateSettingsRow(res.rows[0]);
  }

  const id = crypto.randomUUID();
  const ins = await client.query(
    `INSERT INTO shop_settings (
       id, shop_id, general_config_json, billing_config_json, printer_config_json,
       offline_sync_config_json, approval_rules_json, regional_config_json,
       notification_config_json, advanced_config_json, sync_status
     )
     VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb, 'PENDING')
     ON CONFLICT (shop_id) DO UPDATE SET updated_at = shop_settings.updated_at
     RETURNING *`,
    [
      id,
      shopId,
      JSON.stringify(DEFAULT_SHOP_SETTINGS.general),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.billing),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.printer),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.offline_sync),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.approval_rules),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.regional),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.notifications),
      JSON.stringify(DEFAULT_SHOP_SETTINGS.advanced),
    ]
  );
  return hydrateSettingsRow(ins.rows[0]);
}

async function requireSettingsPermission(client, userId) {
  const access = await getUserAccessContext(client, userId);
  if (!access.canManageSettings) {
    throw createHttpError('Forbidden: Owner or manage_settings permission required', 403);
  }
  return access;
}

async function getShopSettingsAndProfile({ shopId, userId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const settings = await ensureShopSettings(client, shopId);

    const [hasLegalName, hasWhatsapp, hasDistrict, hasLogoUrl, hasGstStatus, hasPan, hasAadhar, hasOwnerEmail] = await Promise.all([
      columnExists(client, 'shops', 'legal_name'),
      columnExists(client, 'shops', 'whatsapp_no'),
      columnExists(client, 'shops', 'district'),
      columnExists(client, 'shops', 'logo_url'),
      columnExists(client, 'shops', 'gst_status'),
      columnExists(client, 'shops', 'pan_number'),
      columnExists(client, 'shops', 'aadhar_number'),
      columnExists(client, 'shops', 'owner_email'),
    ]);

    const shopRes = await client.query(
      `SELECT id, name, name AS shop_name, code, code AS shop_code,
              ${hasLegalName ? 'COALESCE(legal_name, name)' : 'name'} AS legal_name,
              phone,
              ${hasWhatsapp ? 'whatsapp_no' : 'NULL::varchar AS whatsapp_no'},
              email,
              ${hasOwnerEmail ? 'COALESCE(owner_email, email)' : 'email'} AS owner_email,
              address, city,
              ${hasDistrict ? 'district' : 'NULL::varchar AS district'},
              state, state_code, pincode,
              ${hasGstStatus ? 'gst_status' : "'Regular'::varchar AS gst_status"},
              gstin,
              ${hasPan ? 'pan_number' : 'NULL::varchar AS pan_number'},
              ${hasAadhar ? 'aadhar_number' : 'NULL::varchar AS aadhar_number'},
              ${hasLogoUrl ? 'logo_url' : 'NULL::text AS logo_url'},
              custom_bill_fields, ux_preferences
       FROM shops
       WHERE id = $1
       LIMIT 1`,
      [shopId]
    );

    const tables = await getExistingTables(client, ['invoice_templates']);
    const tplRes = tables.invoice_templates
      ? await client.query(
          `SELECT * FROM invoice_templates WHERE shop_id = $1 ORDER BY is_default DESC, created_at ASC`,
          [shopId]
        )
      : { rows: [] };

    return {
      shop_profile: shopRes.rows[0] || null,
      settings: {
        ...settings,
        custom_bill_fields: shopRes.rows[0]?.custom_bill_fields || [],
        ux_preferences: shopRes.rows[0]?.ux_preferences || {},
      },
      templates: tplRes.rows,
      access: {
        is_owner: access.isOwner,
        can_manage_settings: access.canManageSettings,
        role: access.role,
      },
    };
  });
}

async function updateShopSection({ shopId, userId, section, payload, ipAddress, deviceId }) {
  if (section === 'custom_bill_fields' || section === 'ux_preferences') {
    if (!isPlainObject(payload)) {
      throw createHttpError('Request body must be a JSON object', 400);
    }

    return withShopRls(shopId, async (client) => {
      const access = await requireSettingsPermission(client, userId);
      const currentRes = await client.query(
        `SELECT custom_bill_fields, ux_preferences FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      );
      if (currentRes.rows.length === 0) throw createHttpError('Shop not found', 404);
      const current = currentRes.rows[0];
      let updatedValue;

      if (section === 'custom_bill_fields') {
        if (!access.isOwner) {
          throw createHttpError('Forbidden: Only Shop Owner can update custom bill field layout', 403);
        }
        const VALID_ZONES = new Set(['HEADER', 'INVOICE_META', 'CUSTOMER_BLOCK', 'BEFORE_TOTALS', 'FOOTER']);
        const VALID_ALIGNS = new Set(['LEFT', 'CENTER', 'RIGHT']);
        const VALID_WIDTHS = new Set(['HALF', 'FULL']);
        const fields = payload.custom_bill_fields;
        if (!Array.isArray(fields) || fields.length > 30) {
          throw createHttpError('custom_bill_fields must be an array of at most 30 fields', 400);
        }
        const ids = new Set();
        updatedValue = fields.map((field, idx) => {
          if (!isPlainObject(field)) throw createHttpError('Each custom bill field must be an object', 400);
          const id = String(field.id || '').trim();
          const label = String(field.label || '').trim();
          const fieldType = String(field.field_type || '').trim().toLowerCase();
          if (!id || id.length > 100 || ids.has(id)) throw createHttpError('Custom bill field IDs must be unique', 400);
          if (!label || label.length > 100) throw createHttpError('Custom bill field labels are required (max 100 characters)', 400);
          if (!['text', 'number', 'select', 'date'].includes(fieldType)) {
            throw createHttpError(`Unsupported custom bill field type: ${fieldType}`, 400);
          }
          const zone = field.zone !== undefined && field.zone !== null && String(field.zone).trim() !== ''
            ? String(field.zone).trim().toUpperCase()
            : 'INVOICE_META';
          if (!VALID_ZONES.has(zone)) {
            throw createHttpError(`Invalid custom bill field zone: ${zone}`, 400);
          }
          const align = field.align !== undefined && field.align !== null && String(field.align).trim() !== ''
            ? String(field.align).trim().toUpperCase()
            : 'LEFT';
          if (!VALID_ALIGNS.has(align)) {
            throw createHttpError(`Invalid custom bill field align: ${align}`, 400);
          }
          const width = field.width !== undefined && field.width !== null && String(field.width).trim() !== ''
            ? String(field.width).trim().toUpperCase()
            : 'HALF';
          if (!VALID_WIDTHS.has(width)) {
            throw createHttpError(`Invalid custom bill field width: ${width}`, 400);
          }
          let sortOrder = idx;
          if (field.sort_order !== undefined && field.sort_order !== null && field.sort_order !== '') {
            const parsedOrder = Number(field.sort_order);
            if (!Number.isInteger(parsedOrder) || parsedOrder < 0) {
              throw createHttpError(`Invalid custom bill field sort_order: ${field.sort_order}`, 400);
            }
            sortOrder = parsedOrder;
          }
          ids.add(id);
          const options = Array.isArray(field.options)
            ? field.options.map((option) => String(option).trim()).filter(Boolean).slice(0, 50)
            : [];
          if (fieldType === 'select' && options.length === 0) {
            throw createHttpError(`Select field "${label}" requires at least one option`, 400);
          }
          return {
            id,
            label,
            field_type: fieldType,
            options,
            required: Boolean(field.required),
            show_on_print: Boolean(field.show_on_print),
            active: field.active !== false,
            zone,
            sort_order: sortOrder,
            align,
            width,
            show_label: field.show_label !== false,
            show_on_retail: field.show_on_retail !== false,
            show_on_wholesale: field.show_on_wholesale !== false,
            show_on_thermal: field.show_on_thermal !== false,
          };
        });
        await client.query(
          `UPDATE shops SET custom_bill_fields = $1::jsonb, updated_at = NOW() WHERE id = $2`,
          [JSON.stringify(updatedValue), shopId]
        );
      } else {
        const incoming = payload.ux_preferences;
        if (!isPlainObject(incoming)) throw createHttpError('ux_preferences must be an object', 400);
        updatedValue = { ...(current.ux_preferences || {}), ...incoming };
        if (updatedValue.audio !== undefined) {
          if (!isPlainObject(updatedValue.audio)) throw createHttpError('Audio preferences must be an object', 400);
          updatedValue.audio = {
            startup_chime: updatedValue.audio.startup_chime !== false,
            login_voice: updatedValue.audio.login_voice !== false,
            greeting_name: updatedValue.audio.greeting_name === 'owner' ? 'owner' : 'shop',
          };
        }
        if (updatedValue.shortcuts !== undefined) {
          if (!isPlainObject(updatedValue.shortcuts)) throw createHttpError('Shortcut preferences must be an object', 400);
          for (const key of ['new_bill', 'save_print', 'save_estimation']) {
            const value = String(updatedValue.shortcuts[key] || '').toUpperCase();
            if (!/^F(?:[1-9]|1[0-2])$/.test(value)) {
              throw createHttpError(`Shortcut ${key} must use a function key from F1 to F12`, 400);
            }
            updatedValue.shortcuts[key] = value;
          }
        }
        if (updatedValue.hidden_sidebar_items !== undefined) {
          if (!Array.isArray(updatedValue.hidden_sidebar_items)) {
            throw createHttpError('hidden_sidebar_items must be an array of route paths', 400);
          }
          const PROTECTED_SIDEBAR_ROUTES = new Set(['/dashboard', '/settings', '/staff']);
          updatedValue.hidden_sidebar_items = [
            ...new Set(
              updatedValue.hidden_sidebar_items
                .map((route) => String(route || '').trim())
                .filter((route) => route.startsWith('/') && route.length <= 64 && !PROTECTED_SIDEBAR_ROUTES.has(route))
            ),
          ].slice(0, 30);
        }
        if (incoming.backup_email !== undefined || incoming.backup_email_linked_at !== undefined) {
          if (!access.isOwner) {
            throw createHttpError('Forbidden: Only Shop Owner can link or clear backup email', 403);
          }
          const rawEmail = String(incoming.backup_email || '').trim().toLowerCase();
          if (!rawEmail) {
            updatedValue.backup_email = null;
            updatedValue.backup_email_linked_at = null;
          } else {
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail) || rawEmail.length > 160) {
              throw createHttpError('Please enter a valid backup email address', 400);
            }
            updatedValue.backup_email = rawEmail;
            updatedValue.backup_email_linked_at = incoming.backup_email_linked_at || new Date().toISOString();
          }
        }
        await client.query(
          `UPDATE shops SET ux_preferences = $1::jsonb, updated_at = NOW() WHERE id = $2`,
          [JSON.stringify(updatedValue), shopId]
        );
      }

      await enqueueSync(client, {
        shopId,
        entityType: 'shops',
        entityId: shopId,
        operation: 'UPDATE',
        payload: { [section]: updatedValue },
      });
      await recordAuditLog(client, {
        shopId,
        userId,
        moduleName: 'SETTINGS',
        actionType: `UPDATE_SHOP_SETTINGS_${section.toUpperCase()}`,
        recordId: shopId,
        oldValue: current[section],
        newValue: updatedValue,
        ipAddress,
        deviceId,
      });

      const settings = await ensureShopSettings(client, shopId);
      let confirmationEmailResult = null;
      const prevBackupEmail = String(current.ux_preferences?.backup_email || '').trim().toLowerCase();
      const nextBackupEmail = section === 'ux_preferences' ? String(updatedValue?.backup_email || '').trim().toLowerCase() : '';
      if (section === 'ux_preferences' && nextBackupEmail && nextBackupEmail !== prevBackupEmail) {
        const shopMetaRes = await client.query(`SELECT name, code FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
        const shopRow = shopMetaRes.rows[0] || {};
        confirmationEmailResult = await sendBackupLinkedConfirmationEmail({
          toEmail: nextBackupEmail,
          shopName: shopRow.name || 'CyclePro Shop',
          shopCode: shopRow.code || 'SHOP',
          linkedAt: updatedValue.backup_email_linked_at,
        });
        setImmediate(() => {
          try {
            const { runBackupAndDriveSyncForShop } = require('./vpsBackupSync.service');
            runBackupAndDriveSyncForShop(shopId, 'EMAIL_LINKED', { force: true }).catch((err) => {
              console.error('[settings] Immediate auto-backup on email link failed:', err.message);
            });
          } catch (err) {
            console.error('[settings] Could not trigger auto-backup on email link:', err.message);
          }
        });
      }
      return {
        section,
        ...(confirmationEmailResult ? { confirmation_email: confirmationEmailResult } : {}),
        settings: {
          ...settings,
          custom_bill_fields: section === 'custom_bill_fields' ? updatedValue : current.custom_bill_fields || [],
          ux_preferences: section === 'ux_preferences' ? updatedValue : current.ux_preferences || {},
        },
      };
    });
  }

  const columnName = SECTION_COLUMN_MAP[section];
  if (!columnName) {
    throw createHttpError(`Invalid settings section: ${section}`, 400);
  }
  if (!isPlainObject(payload)) {
    throw createHttpError('Request body must be a JSON object', 400);
  }

  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);
    const current = await ensureShopSettings(client, shopId);
    const oldSectionVal = current[section];
    const merged = deepMerge(oldSectionVal, payload);
    const validated = validateSectionPatch(section, merged);

    const upd = await client.query(
      `UPDATE shop_settings
       SET ${columnName} = $1::jsonb,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE shop_id = $2
       RETURNING *`,
      [JSON.stringify(validated), shopId]
    );

    if (section === 'billing') {
      await client.query(
        `UPDATE firms
         SET invoice_prefix_retail = $1,
             invoice_prefix_wholesale = $2,
             purchase_prefix = $3,
             updated_at = NOW()
         WHERE id IN (SELECT firm_id FROM shop_firm_map WHERE shop_id = $4 AND is_default = TRUE)`,
        [
          validated.prefixes?.retail || 'RET-',
          validated.prefixes?.wholesale || 'WHO-',
          validated.prefixes?.purchase || 'PUR-',
          shopId,
        ]
      );
      if (validated.terms_and_conditions) {
        const tables = await getExistingTables(client, ['invoice_templates']);
        if (tables.invoice_templates) {
          await client.query(
            `UPDATE invoice_templates
             SET terms_and_conditions = $1,
                 config_json = jsonb_set(
                   COALESCE(config_json, '{}'::jsonb),
                   '{footer,terms_and_conditions}',
                   to_jsonb($1::text),
                   true
                 ),
                 updated_at = NOW()
             WHERE shop_id = $2 AND is_default = TRUE`,
            [validated.terms_and_conditions, shopId]
          );
        }
      }
    }

    if (section === 'approval_rules') {
      const hasApprovalCol = await columnExists(client, 'shops', 'approval_rules_json');
      if (hasApprovalCol) {
        await client.query(
          `UPDATE shops
           SET approval_rules_json = $1::jsonb,
               updated_at = NOW()
           WHERE id = $2`,
          [
            JSON.stringify({
              ...validated,
              stock_adjustment_requires_owner: validated.require_owner_stock_adjustment,
              max_staff_discount_percent: validated.high_discount_threshold_percent,
            }),
            shopId,
          ]
        );
      }
    }

    const hydrated = hydrateSettingsRow(upd.rows[0]);
    const shopExtrasRes = await client.query(
      `SELECT custom_bill_fields, ux_preferences FROM shops WHERE id = $1 LIMIT 1`,
      [shopId]
    );
    const shopExtras = shopExtrasRes.rows[0] || {};
    const completeSettings = {
      ...hydrated,
      custom_bill_fields: Array.isArray(shopExtras.custom_bill_fields) ? shopExtras.custom_bill_fields : [],
      ux_preferences:
        shopExtras.ux_preferences && typeof shopExtras.ux_preferences === 'object'
          ? shopExtras.ux_preferences
          : {},
    };

    await enqueueSync(client, {
      shopId,
      entityType: 'shop_settings',
      entityId: completeSettings.id,
      operation: 'UPDATE',
      payload: { section, data: validated },
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: `UPDATE_SHOP_SETTINGS_${section.toUpperCase()}`,
      recordId: completeSettings.id,
      oldValue: oldSectionVal,
      newValue: validated,
      ipAddress,
      deviceId,
    });

    return { section, settings: completeSettings };
  });
}

async function updateShopProfile({ shopId, userId, payload, ipAddress, deviceId }) {
  const shopName = String(payload.shop_name || payload.name || '').trim();
  if (!shopName) {
    throw createHttpError('shop_name is required', 400);
  }

  const gstStatus = ['Regular', 'Composition', 'Non-GST'].includes(payload.gst_status)
    ? payload.gst_status
    : 'Regular';
  const gstin = payload.gstin ? String(payload.gstin).trim().toUpperCase() : null;
  if (gstStatus !== 'Non-GST' && gstin && !GSTIN_REGEX.test(gstin)) {
    throw createHttpError('Invalid 15-character GSTIN format', 400);
  }

  const panNumber = payload.pan_number ? String(payload.pan_number).trim().toUpperCase() : null;
  if (panNumber && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(panNumber)) {
    throw createHttpError('Invalid 10-character PAN format (expected e.g. ABCDE1234F)', 400);
  }
  const aadharNumber = payload.aadhar_number ? String(payload.aadhar_number).replace(/\s+/g, '') : null;
  if (aadharNumber && !/^\d{12}$/.test(aadharNumber)) {
    throw createHttpError('Invalid 12-digit Aadhar number format', 400);
  }

  const state = String(payload.state || 'Maharashtra').trim();
  const stateCode = payload.state_code || INDIAN_STATE_CODES[state] || '27';

  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);

    const oldRes = await client.query(`SELECT * FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
    if (oldRes.rows.length === 0) {
      throw createHttpError('Shop not found', 404);
    }
    const oldRow = oldRes.rows[0];

    const upd = await client.query(
      `UPDATE shops
       SET name = $1,
           legal_name = $2,
           phone = $3,
           whatsapp_no = $4,
           email = $5,
           address = $6,
           city = $7,
           district = $8,
           state = $9,
           state_code = $10,
           pincode = $11,
           gst_status = $12,
           gstin = $13,
           logo_url = $14,
           pan_number = $15,
           aadhar_number = $16,
           owner_email = $17,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $18
       RETURNING id, name, name AS shop_name, code, code AS shop_code,
                 legal_name, phone, whatsapp_no, email, owner_email, address, city, district,
                 state, state_code, pincode, gst_status, gstin, pan_number, aadhar_number, logo_url`,
      [
        shopName,
        String(payload.legal_name || shopName).trim(),
        payload.phone ? String(payload.phone).trim() : null,
        payload.whatsapp_no ? String(payload.whatsapp_no).trim() : null,
        payload.email ? String(payload.email).trim() : null,
        payload.address ? String(payload.address).trim() : null,
        payload.city ? String(payload.city).trim() : null,
        payload.district ? String(payload.district).trim() : null,
        state,
        stateCode,
        payload.pincode ? String(payload.pincode).trim() : null,
        gstStatus,
        gstin,
        payload.logo_url || null,
        panNumber,
        aadharNumber,
        payload.owner_email ? String(payload.owner_email).trim() : payload.email ? String(payload.email).trim() : null,
        shopId,
      ]
    );

    const updated = upd.rows[0];

    await client.query(
      `UPDATE firms
       SET legal_name = $1,
           trade_name = $2,
           address = COALESCE(NULLIF($3, ''), address),
           state = $4,
           state_code = $5,
           gstin = COALESCE($6, gstin),
           pan = COALESCE($7, pan),
           pan_number = COALESCE($7, pan_number),
           aadhar_number = COALESCE($8, aadhar_number),
           updated_at = NOW()
       WHERE id IN (SELECT firm_id FROM shop_firm_map WHERE shop_id = $9 AND is_default = TRUE)
         AND (
           LOWER(TRIM(COALESCE(legal_name, ''))) IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
           OR LOWER(TRIM(COALESCE(legal_name, ''))) = LOWER(TRIM(COALESCE($10, '')))
           OR LOWER(TRIM(COALESCE(legal_name, ''))) = LOWER(TRIM(COALESCE($11, '')))
         )`,
      [
        shopName,
        String(payload.legal_name || shopName).trim(),
        payload.address ? String(payload.address).trim() : null,
        state,
        stateCode,
        gstin,
        panNumber,
        aadharNumber,
        shopId,
        oldRow.name || '',
        oldRow.legal_name || '',
      ]
    );

    const firmsRes = await client.query(
      `SELECT f.*, sfm.is_default
       FROM firms f
       JOIN shop_firm_map sfm ON sfm.firm_id = f.id
       WHERE sfm.shop_id = $1
       ORDER BY sfm.is_default DESC, f.created_at ASC`,
      [shopId]
    );

    await enqueueSync(client, {
      shopId,
      entityType: 'shops',
      entityId: shopId,
      operation: 'UPDATE',
      payload: updated,
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'UPDATE_SHOP_PROFILE',
      recordId: shopId,
      oldValue: oldRow,
      newValue: updated,
      ipAddress,
      deviceId,
    });

    const settings = await ensureShopSettings(client, shopId);
    return { shop_profile: updated, shop: updated, settings, firms: firmsRes.rows };
  });
}

async function updateUnifiedSettings({ shopId, userId, payload = {}, ipAddress, deviceId }) {
  const hasShopFields = Boolean(
    payload.shop_name ||
      payload.name ||
      payload.legal_name ||
      payload.phone !== undefined ||
      payload.address !== undefined ||
      payload.gstin !== undefined ||
      payload.logo_url !== undefined
  );

  let profileResult = null;
  if (hasShopFields) {
    let resolvedShopName = String(payload.shop_name || payload.name || '').trim();
    if (!resolvedShopName) {
      const existing = await withShopRls(shopId, async (client) => {
        const r = await client.query(`SELECT name FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
        return r.rows[0]?.name || 'CyclePro Showroom';
      });
      resolvedShopName = existing;
    }
    profileResult = await updateShopProfile({
      shopId,
      userId,
      payload: { ...payload, shop_name: resolvedShopName },
      ipAddress,
      deviceId,
    });
  }

  const billingPatch = { ...(payload.billing || {}) };
  if (payload.invoice_prefix !== undefined) {
    billingPatch.prefixes = {
      ...(billingPatch.prefixes || {}),
      retail: String(payload.invoice_prefix || 'RET-').trim(),
    };
  }
  if (payload.default_gst_rate !== undefined) billingPatch.default_gst_rate = payload.default_gst_rate;
  if (payload.terms_and_conditions !== undefined) billingPatch.terms_and_conditions = payload.terms_and_conditions;
  if (payload.warranty_terms !== undefined) billingPatch.warranty_terms = payload.warranty_terms;

  let billingResult = null;
  if (Object.keys(billingPatch).length > 0) {
    billingResult = await updateShopSection({
      shopId,
      userId,
      section: 'billing',
      payload: billingPatch,
      ipAddress,
      deviceId,
    });
  }

  if (payload.upi_id !== undefined || payload.bank_name !== undefined || payload.account_no !== undefined || payload.ifsc_code !== undefined) {
    await withShopRls(shopId, async (client) => {
      await client.query(
        `UPDATE firms
         SET upi_id = COALESCE($1, upi_id),
             bank_name = COALESCE($2, bank_name),
             account_no = COALESCE($3, account_no),
             ifsc_code = COALESCE($4, ifsc_code),
             updated_at = NOW()
         WHERE id IN (SELECT firm_id FROM shop_firm_map WHERE shop_id = $5 AND is_default = TRUE)`,
        [
          payload.upi_id !== undefined ? String(payload.upi_id || '').trim() || null : null,
          payload.bank_name !== undefined ? String(payload.bank_name || '').trim() || null : null,
          payload.account_no !== undefined ? String(payload.account_no || '').trim() || null : null,
          payload.ifsc_code !== undefined ? String(payload.ifsc_code || '').trim().toUpperCase() || null : null,
          shopId,
        ]
      );
    });
  }

  const latest = await getShopSettingsAndProfile({ shopId, userId });
  const firms = profileResult?.firms || (await withShopRls(shopId, async (client) => {
    const r = await client.query(
      `SELECT f.*, sfm.is_default FROM firms f JOIN shop_firm_map sfm ON sfm.firm_id = f.id WHERE sfm.shop_id = $1 ORDER BY sfm.is_default DESC, f.created_at ASC`,
      [shopId]
    );
    return r.rows;
  }));

  return {
    shop_profile: latest.shop_profile,
    shop: latest.shop_profile,
    settings: billingResult?.settings || latest.settings,
    firms,
    templates: latest.templates,
  };
}

// ============================================================================
// Invoice Templates CRUD (/api/settings/invoice-templates)
// ============================================================================

async function ensureDefaultPresetsForShop(client, shopId) {
  const existingCountRes = await client.query(
    `SELECT COUNT(*)::int AS cnt FROM invoice_templates WHERE shop_id = $1`,
    [shopId]
  );
  if ((existingCountRes.rows[0]?.cnt || 0) > 0) return;

  for (const preset of DEFAULT_PRESET_TEMPLATES) {
    const normalized = normalizeTemplatePayload(preset);
    await client.query(
      `INSERT INTO invoice_templates (
         id, shop_id, firm_id, template_name, paper_size, layout_style,
         logo_config_json, visible_fields_json, header_footer_json,
         terms_and_conditions, config_json, is_default, sync_status
       )
       VALUES ($1, $2, NULL, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb, $9, $10::jsonb, $11, 'PENDING')`,
      [
        crypto.randomUUID(),
        shopId,
        normalized.template_name,
        normalized.paper_size,
        normalized.layout_style,
        JSON.stringify(normalized.logo_config_json),
        JSON.stringify(normalized.visible_fields_json),
        JSON.stringify(normalized.header_footer_json),
        normalized.terms_and_conditions,
        JSON.stringify(normalized.config_json),
        Boolean(preset.is_default),
      ]
    );
  }
}

async function resolveShopFirmId(client, shopId, rawFirmId) {
  if (!rawFirmId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(rawFirmId))) {
    return null;
  }
  const fRes = await client.query(
    `SELECT f.id
     FROM firms f
     JOIN shop_firm_map sfm ON sfm.firm_id = f.id
     WHERE f.id = $1 AND sfm.shop_id = $2
     LIMIT 1`,
    [rawFirmId, shopId]
  );
  return fRes.rows[0]?.id || null;
}

async function listInvoiceTemplates({ shopId }) {
  return withShopRls(shopId, async (client) => {
    await ensureDefaultPresetsForShop(client, shopId);

    const [tplRes, firmsRes, shopRes] = await Promise.all([
      client.query(
        `SELECT it.*, f.legal_name AS firm_legal_name, f.trade_name AS firm_trade_name, f.gstin AS firm_gstin
         FROM invoice_templates it
         LEFT JOIN firms f ON f.id = it.firm_id
         WHERE it.shop_id = $1
         ORDER BY it.is_default DESC, (it.firm_id IS NULL) DESC, it.created_at ASC`,
        [shopId]
      ),
      client.query(
        `SELECT f.id, f.legal_name, f.trade_name, f.gst_registration_type, f.gstin, f.pan,
                f.address, f.state, f.state_code, f.bank_name, f.account_no, f.ifsc_code,
                f.upi_id, f.jurisdiction_city, sfm.is_default AS is_shop_default
         FROM shop_firm_map sfm
         JOIN firms f ON f.id = sfm.firm_id
         WHERE sfm.shop_id = $1 AND f.is_active = TRUE
         ORDER BY sfm.is_default DESC, f.created_at ASC`,
        [shopId]
      ),
      client.query(
        `SELECT id, name, legal_name, phone, whatsapp_no, email, address, city, district,
                state, state_code, pincode, gst_status, gstin, logo_url
         FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      ),
    ]);

    return {
      templates: tplRes.rows.map(hydrateTemplateRow),
      firms: firmsRes.rows,
      shop_profile: shopRes.rows[0] || null,
    };
  });
}

async function createInvoiceTemplate({ shopId, userId, payload, ipAddress, deviceId }) {
  const norm = normalizeTemplatePayload(payload);
  if (!norm.template_name) {
    throw createHttpError('template_name is required', 400);
  }

  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);

    const validFirmId = await resolveShopFirmId(client, shopId, norm.firm_id);
    if (norm.is_default) {
      if (validFirmId) {
        await client.query(
          `UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1 AND firm_id = $2`,
          [shopId, validFirmId]
        );
      } else {
        await client.query(
          `UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1`,
          [shopId]
        );
      }
    }

    const id = crypto.randomUUID();
    const ins = await client.query(
      `INSERT INTO invoice_templates (
         id, shop_id, firm_id, template_name, paper_size, layout_style,
         logo_config_json, visible_fields_json, header_footer_json,
         terms_and_conditions, config_json, is_default, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, $11::jsonb, $12, 'PENDING')
       RETURNING *`,
      [
        id,
        shopId,
        validFirmId,
        norm.template_name,
        norm.paper_size,
        norm.layout_style,
        JSON.stringify(norm.logo_config_json),
        JSON.stringify(norm.visible_fields_json),
        JSON.stringify(norm.header_footer_json),
        norm.terms_and_conditions,
        JSON.stringify(norm.config_json),
        Boolean(norm.is_default),
      ]
    );

    const template = hydrateTemplateRow(ins.rows[0]);
    await enqueueSync(client, {
      shopId,
      entityType: 'invoice_templates',
      entityId: template.id,
      operation: 'INSERT',
      payload: template,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'CREATE_INVOICE_TEMPLATE',
      recordId: template.id,
      newValue: template,
      ipAddress,
      deviceId,
    });

    return { template };
  });
}

async function updateInvoiceTemplate({ shopId, userId, templateId, payload, ipAddress, deviceId }) {
  const norm = normalizeTemplatePayload(payload);
  if (!norm.template_name) {
    throw createHttpError('template_name is required', 400);
  }

  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);

    const existing = await client.query(
      `SELECT * FROM invoice_templates WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [templateId, shopId]
    );
    if (existing.rows.length === 0) return null;

    const validFirmId =
      payload.firm_id !== undefined
        ? await resolveShopFirmId(client, shopId, norm.firm_id)
        : existing.rows[0].firm_id;

    if (norm.is_default) {
      if (validFirmId) {
        await client.query(
          `UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1 AND firm_id = $2`,
          [shopId, validFirmId]
        );
      } else {
        await client.query(
          `UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1`,
          [shopId]
        );
      }
    }

    const upd = await client.query(
      `UPDATE invoice_templates
       SET firm_id = $1,
           template_name = $2,
           paper_size = $3,
           layout_style = $4,
           logo_config_json = $5::jsonb,
           visible_fields_json = $6::jsonb,
           header_footer_json = $7::jsonb,
           terms_and_conditions = $8,
           config_json = $9::jsonb,
           is_default = COALESCE($10, is_default),
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $11 AND shop_id = $12
       RETURNING *`,
      [
        validFirmId,
        norm.template_name,
        norm.paper_size,
        norm.layout_style,
        JSON.stringify(norm.logo_config_json),
        JSON.stringify(norm.visible_fields_json),
        JSON.stringify(norm.header_footer_json),
        norm.terms_and_conditions,
        JSON.stringify(norm.config_json),
        typeof norm.is_default === 'boolean' ? norm.is_default : null,
        templateId,
        shopId,
      ]
    );

    const updated = hydrateTemplateRow(upd.rows[0]);
    await enqueueSync(client, {
      shopId,
      entityType: 'invoice_templates',
      entityId: updated.id,
      operation: 'UPDATE',
      payload: updated,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'UPDATE_INVOICE_TEMPLATE',
      recordId: updated.id,
      oldValue: existing.rows[0],
      newValue: updated,
      ipAddress,
      deviceId,
    });

    return { template: updated };
  });
}

async function setDefaultInvoiceTemplate({ shopId, userId, templateId, firmId = undefined, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);

    const existing = await client.query(
      `SELECT * FROM invoice_templates WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [templateId, shopId]
    );
    if (existing.rows.length === 0) return null;

    const targetFirmId =
      firmId !== undefined ? await resolveShopFirmId(client, shopId, firmId) : existing.rows[0].firm_id;

    if (targetFirmId) {
      await client.query(
        `UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1 AND firm_id = $2`,
        [shopId, targetFirmId]
      );
    } else {
      await client.query(`UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1`, [shopId]);
    }

    const upd = await client.query(
      `UPDATE invoice_templates
       SET is_default = TRUE,
           firm_id = $3,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $1 AND shop_id = $2
       RETURNING *`,
      [templateId, shopId, targetFirmId]
    );

    const updated = hydrateTemplateRow(upd.rows[0]);
    await enqueueSync(client, {
      shopId,
      entityType: 'invoice_templates',
      entityId: updated.id,
      operation: 'UPDATE',
      payload: updated,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'SET_DEFAULT_INVOICE_TEMPLATE',
      recordId: templateId,
      oldValue: { is_default: existing.rows[0].is_default, firm_id: existing.rows[0].firm_id },
      newValue: { is_default: true, firm_id: targetFirmId },
      ipAddress,
      deviceId,
    });

    return { template: updated };
  });
}

async function deleteInvoiceTemplate({ shopId, userId, templateId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);

    const countRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM invoice_templates WHERE shop_id = $1`,
      [shopId]
    );
    if ((countRes.rows[0]?.cnt || 0) <= 1) {
      throw createHttpError('Cannot delete the only remaining invoice template', 400);
    }

    const del = await client.query(
      `DELETE FROM invoice_templates WHERE id = $1 AND shop_id = $2 RETURNING *`,
      [templateId, shopId]
    );
    if (del.rows.length === 0) return false;

    if (del.rows[0].is_default) {
      await client.query(
        `UPDATE invoice_templates
         SET is_default = TRUE
         WHERE id = (SELECT id FROM invoice_templates WHERE shop_id = $1 ORDER BY created_at ASC LIMIT 1)`,
        [shopId]
      );
    }

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'DELETE_INVOICE_TEMPLATE',
      recordId: templateId,
      oldValue: del.rows[0],
      ipAddress,
      deviceId,
    });

    return true;
  });
}

// ============================================================================
// Personal User Preferences (/api/settings/user-preferences)
// ============================================================================

async function getUserPreferences({ shopId, userId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT * FROM user_preferences WHERE shop_id = $1 AND user_id = $2 LIMIT 1`,
      [shopId, userId]
    );
    if (res.rows.length > 0) {
      return { preferences: res.rows[0] };
    }

    const id = crypto.randomUUID();
    const ins = await client.query(
      `INSERT INTO user_preferences (
         id, shop_id, user_id, language, theme, font_size, ui_density,
         dashboard_layout_json, notification_prefs_json, shortcuts_json, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, 'PENDING')
       ON CONFLICT (shop_id, user_id) DO UPDATE SET updated_at = user_preferences.updated_at
       RETURNING *`,
      [
        id,
        shopId,
        userId,
        DEFAULT_USER_PREFERENCES.language,
        DEFAULT_USER_PREFERENCES.theme,
        DEFAULT_USER_PREFERENCES.font_size,
        DEFAULT_USER_PREFERENCES.ui_density,
        JSON.stringify(DEFAULT_USER_PREFERENCES.dashboard_layout_json),
        JSON.stringify(DEFAULT_USER_PREFERENCES.notification_prefs_json),
        JSON.stringify(DEFAULT_USER_PREFERENCES.shortcuts_json),
      ]
    );
    return { preferences: ins.rows[0] };
  });
}

async function saveUserPreferences({ shopId, userId, payload, ipAddress, deviceId }) {
  const language = payload.language === 'mr' ? 'mr' : 'en';
  const theme = ['light', 'dark', 'system'].includes(payload.theme) ? payload.theme : 'light';
  const fontSize = ['small', 'medium', 'large'].includes(payload.font_size) ? payload.font_size : 'medium';
  const uiDensity = ['compact', 'comfortable'].includes(payload.ui_density) ? payload.ui_density : 'comfortable';

  return withShopRls(shopId, async (client) => {
    const prev = await client.query(
      `SELECT * FROM user_preferences WHERE shop_id = $1 AND user_id = $2 LIMIT 1`,
      [shopId, userId]
    );

    const existing = prev.rows[0] || DEFAULT_USER_PREFERENCES;
    const dashboardLayout = deepMerge(existing.dashboard_layout_json, payload.dashboard_layout_json || {});
    const notifPrefs = deepMerge(existing.notification_prefs_json, payload.notification_prefs_json || {});
    const shortcuts = deepMerge(existing.shortcuts_json, payload.shortcuts_json || {});

    const upsert = await client.query(
      `INSERT INTO user_preferences (
         id, shop_id, user_id, language, theme, font_size, ui_density,
         dashboard_layout_json, notification_prefs_json, shortcuts_json, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10::jsonb, 'PENDING')
       ON CONFLICT (shop_id, user_id)
       DO UPDATE SET
         language = EXCLUDED.language,
         theme = EXCLUDED.theme,
         font_size = EXCLUDED.font_size,
         ui_density = EXCLUDED.ui_density,
         dashboard_layout_json = EXCLUDED.dashboard_layout_json,
         notification_prefs_json = EXCLUDED.notification_prefs_json,
         shortcuts_json = EXCLUDED.shortcuts_json,
         updated_at = NOW(),
         sync_status = 'PENDING'
       RETURNING *`,
      [
        prev.rows[0]?.id || crypto.randomUUID(),
        shopId,
        userId,
        language,
        theme,
        fontSize,
        uiDensity,
        JSON.stringify(dashboardLayout),
        JSON.stringify(notifPrefs),
        JSON.stringify(shortcuts),
      ]
    );

    const saved = upsert.rows[0];
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'UPDATE_USER_PREFERENCES',
      recordId: saved.id,
      oldValue: prev.rows[0] || null,
      newValue: saved,
      ipAddress,
      deviceId,
    });

    return { preferences: saved };
  });
}

// ============================================================================
// System Diagnostics & Printer Enumeration (/api/settings/system-info)
// ============================================================================

function detectLocalPrinters() {
  const fallback = [
    { name: 'Microsoft Print to PDF', driver: 'PDF Virtual Printer', is_default: true, source: 'fallback' },
    { name: 'Thermal Receipt Printer (80mm)', driver: 'ESC/POS 80mm', is_default: false, source: 'fallback' },
    { name: 'Thermal Receipt Printer (58mm)', driver: 'ESC/POS 58mm', is_default: false, source: 'fallback' },
  ];

  if (process.platform !== 'win32') {
    return Promise.resolve(fallback);
  }

  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-Printer | Select-Object Name,DriverName,Default | ConvertTo-Json -Compress'],
      { timeout: 2500 },
      (err, stdout) => {
        if (err || !stdout || !stdout.trim()) {
          return resolve(fallback);
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          const list = (Array.isArray(parsed) ? parsed : [parsed]).map((p) => ({
            name: p.Name,
            driver: p.DriverName || 'Windows Printer',
            is_default: Boolean(p.Default),
            source: 'windows_spooler',
          }));
          return resolve(list.length > 0 ? list : fallback);
        } catch (_e) {
          return resolve(fallback);
        }
      }
    );
  });
}

async function getSystemInfo({ shopId }) {
  const printers = await detectLocalPrinters();

  return withShopRls(shopId, async (client) => {
    const verRes = await client.query(`SELECT version() AS pg_version`);
    const rlsRes = await client.query(
      `SELECT tablename, rowsecurity
       FROM pg_tables
       WHERE schemaname = 'public'
         AND tablename IN ('shop_settings', 'user_preferences', 'invoice_templates', 'sales_invoices', 'purchases')
       ORDER BY tablename ASC`
    );

    const syncRes = await client.query(
      `SELECT status, COUNT(*)::int AS cnt
       FROM sync_queue
       WHERE shop_id = $1
       GROUP BY status`,
      [shopId]
    );

    const auditRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM audit_logs WHERE shop_id = $1`,
      [shopId]
    );

    const syncCounts = { PENDING: 0, SYNCED: 0, FAILED: 0 };
    for (const row of syncRes.rows) {
      syncCounts[row.status] = row.cnt;
    }

    return {
      app_version: CURRENT_VERSION,
      node_version: process.version,
      platform: process.platform,
      postgres_version: verRes.rows[0]?.pg_version || 'PostgreSQL (Offline Local)',
      rls_tables: rlsRes.rows,
      sync_queue_summary: syncCounts,
      audit_logs_count: auditRes.rows[0]?.cnt || 0,
      electron_ipc_available: false,
      printers,
    };
  });
}

async function clearSyncCache({ shopId, userId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    await requireSettingsPermission(client, userId);

    const del = await client.query(
      `DELETE FROM sync_queue WHERE shop_id = $1 AND status = 'SYNCED' RETURNING id`,
      [shopId]
    );

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SETTINGS',
      actionType: 'CLEAR_SYNCED_CACHE',
      newValue: { purged_rows: del.rowCount || 0 },
      ipAddress,
      deviceId,
    });

    return { purged_rows: del.rowCount || 0 };
  });
}

module.exports = {
  DEFAULT_SHOP_SETTINGS,
  DEFAULT_USER_PREFERENCES,
  SECTION_COLUMN_MAP,
  getShopSettingsAndProfile,
  updateShopSection,
  updateShopProfile,
  updateUnifiedSettings,
  listInvoiceTemplates,
  createInvoiceTemplate,
  updateInvoiceTemplate,
  setDefaultInvoiceTemplate,
  deleteInvoiceTemplate,
  getUserPreferences,
  saveUserPreferences,
  getSystemInfo,
  clearSyncCache,
};
