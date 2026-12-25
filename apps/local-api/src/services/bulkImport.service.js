const crypto = require('crypto');
const ExcelJS = require('exceljs');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog } = require('../utils/auditLogger');
const { GSTIN_REGEX, GST_STATE_CODE_MAP, getStateNameByCode } = require('../utils/indianTaxValidators');
const { validateStrictSupplier, cleanIndianMobile, MOBILE_10_REGEX } = require('../utils/supplierValidator');
const { resolveActiveFinancialYear } = require('./financialYears.service');

const VALID_MODULES = ['SUPPLIERS', 'MASTERS', 'STOCK', 'CUSTOMERS', 'SPARE_PARTS'];
const GST_SLABS = ['0', '5', '12', '18', '28'];
const ENTRY_TYPES = ['FRAME', 'BULK'];
const CUSTOMER_TYPES = ['Retail', 'Wholesale'];
const INDIAN_STATES = Object.values(GST_STATE_CODE_MAP).sort();

function parseCleanNumber(raw) {
  if (raw === undefined || raw === null) return NaN;
  const cleaned = String(raw)
    .replace(/(?:rs\.?|inr)/gi, '')
    .replace(/[₹%,\s]/g, '')
    .trim();
  if (cleaned === '') return NaN;
  return Number(cleaned);
}

function dedupeRowsByLowerName(rows, getKey = (r) => r.name) {
  const map = new Map();
  for (const r of rows) {
    const key = String(getKey(r) || '').trim().toLowerCase();
    if (!key) continue;
    if (!map.has(key)) map.set(key, r);
  }
  return Array.from(map.values());
}

function sanitizeFormulaCell(val) {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

function normalizeHeaderKey(h) {
  return String(h || '')
    .replace(/^\uFEFF/, '')
    .replace(/[*₹%.]+/g, '')
    .trim()
    .toLowerCase()
    .replace(/[:\s/()-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

const HEADER_ALIASES = {
  // Suppliers
  party_name: 'supplier_name',
  supplier: 'supplier_name',
  supplier_name: 'supplier_name',
  branch: 'branch_name',
  branch_name: 'branch_name',
  credit_days: 'credit_days',
  credit_days_msme: 'credit_days',
  msme_credit_days: 'credit_days',
  gstin: 'gstin',
  gst_no: 'gstin',
  msme_udyam_no: 'msme_udyam_no',
  udyam_no: 'msme_udyam_no',
  msme_no: 'msme_udyam_no',
  bank_name: 'bank_name',
  account_no: 'account_no',
  account_number: 'account_no',
  ifsc_code: 'ifsc_code',
  ifsc: 'ifsc_code',
  upi_id: 'upi_id',
  upi: 'upi_id',
  mobile: 'mobile',
  mobile_no: 'mobile',
  phone: 'mobile',
  address: 'address',
  city: 'city',
  city_address: 'city',
  state: 'state',
  opening_payable: 'opening_balance',
  opening_balance: 'opening_balance',
  // Masters
  brand: 'brand',
  brand_name: 'brand',
  category: 'category',
  category_name: 'category',
  model: 'model_name',
  model_name: 'model_name',
  size: 'size',
  wheel_size: 'size',
  color: 'color',
  hsn: 'hsn_code',
  hsn_code: 'hsn_code',
  gst: 'gst_rate',
  gst_rate: 'gst_rate',
  mrp: 'mrp',
  mrp_retail_price: 'mrp',
  retail_price: 'mrp',
  selling_price: 'selling_price',
  wholesale_price: 'wholesale_price',
  purchase_rate: 'purchase_rate',
  cycle_type: 'cycle_type',
  is_e_cycle: 'cycle_type',
  is_electric: 'cycle_type',
  battery_spec: 'battery_spec',
  battery_spec_e_cycle: 'battery_spec',
  battery_capacity: 'battery_spec',
  // Stock
  model_variant: 'model_key',
  model_key: 'model_key',
  cycle_model_or_sku: 'model_key',
  auto_brand: 'brand',
  auto_category: 'category',
  auto_size: 'size',
  auto_color: 'color',
  sku: 'sku',
  entry_type: 'entry_type',
  frame_no: 'frame_number',
  frame_number: 'frame_number',
  qty: 'quantity',
  quantity: 'quantity',
  battery_no: 'battery_no',
  battery_serial: 'battery_no',
  battery_serial_no: 'battery_no',
  e_cycle_battery_no: 'battery_no',
  motor_no: 'motor_no',
  motor_serial: 'motor_no',
  motor_serial_no: 'motor_no',
  e_cycle_motor_no: 'motor_no',
  charger_no: 'charger_no',
  charger_serial: 'charger_no',
  charger_serial_no: 'charger_no',
  e_cycle_charger_no: 'charger_no',
  controller_no: 'controller_no',
  controller_serial: 'controller_no',
  controller_serial_no: 'controller_no',
  gst_amount: 'gst_amount',
  gst_amount_rs: 'gst_amount',
  transport_cost: 'transport_cost',
  transport: 'transport_cost',
  fitting_cost: 'fitting_cost',
  fitting: 'fitting_cost',
  lock_bell_cost: 'lock_bell_cost',
  lock_and_bell_cost: 'lock_bell_cost',
  accessories_cost: 'lock_bell_cost',
  auto_total_landing_cost: 'landing_cost',
  total_landing_cost: 'landing_cost',
  landing_cost: 'landing_cost',
  // Customers
  customer_name: 'customer_name',
  full_name: 'customer_name',
  customer_type: 'customer_type',
  opening_due: 'opening_balance',
  notes: 'notes',
  // Spare Parts
  sku: 'sku',
  part_sku: 'sku',
  name: 'name',
  part_name: 'name',
  unit: 'unit_code',
  unit_code: 'unit_code',
  qty: 'qty',
  opening_qty: 'qty',
  stock_qty: 'qty',
  rate: 'selling_price',
  sale_rate: 'selling_price',
  selling_price: 'selling_price',
  purchase_rate: 'purchase_price',
  purchase_price: 'purchase_price',
  gst: 'gst_rate',
  gst_rate: 'gst_rate',
  hsn: 'hsn_code',
  hsn_code: 'hsn_code',
  mrp: 'mrp',
  alias: 'alias',
  reorder_level: 'reorder_level',
  min_stock: 'reorder_level',
};

function mapRawRow(rawObj) {
  const out = {};
  for (const [k, v] of Object.entries(rawObj || {})) {
    const normKey = normalizeHeaderKey(k);
    const canonical = HEADER_ALIASES[normKey] || normKey;
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      out[canonical] = typeof v === 'string' ? v.trim() : v;
    } else if (!(canonical in out)) {
      out[canonical] = '';
    }
  }
  return out;
}

function isSampleMarkerRow(rawObj) {
  const vals = Object.values(rawObj || {}).map((v) => String(v || '').trim().toUpperCase());
  return vals.some((v) => v.includes('[SAMPLE') || v.startsWith('SAMPLE:'));
}

async function resolveFirmId(client, shopId, preferredFirmId) {
  if (preferredFirmId) return preferredFirmId;
  const r = await client.query(
    `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1`,
    [shopId]
  );
  return r.rows[0]?.firm_id || null;
}

async function getCatalogSnapshot(client, shopId, firmId) {
  const [brandsRes, catsRes, varsRes, supsRes] = await Promise.all([
    client.query(
      `SELECT id, name, company_id FROM brands WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE ORDER BY name ASC`,
      [shopId]
    ),
    client.query(
      `SELECT id, name, COALESCE(is_e_cycle_category, FALSE) AS is_e_cycle_category FROM categories WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE ORDER BY name ASC`,
      [shopId]
    ),
    client.query(
      `SELECT cv.id AS variant_id,
              COALESCE(cv.sku_code, cv.sku) AS sku,
              COALESCE(cv.size, cv.wheel_size, cm.variant_size, '26T') AS size,
              COALESCE(cv.color, 'Standard') AS color,
              cv.mrp,
              COALESCE(cv.default_selling_price, cv.mrp) AS selling_price,
              COALESCE(cv.bulk_qty, 0)::int AS bulk_qty,
              cm.id AS model_id,
              cm.name AS model_name,
              cm.hsn_code,
              COALESCE(cm.is_electric, cm.is_e_cycle, FALSE) AS is_electric,
              COALESCE(cm.gst_rate, cv.default_gst_rate, 12.00) AS gst_rate,
              b.id AS brand_id,
              b.name AS brand_name,
              c.id AS category_id,
              c.name AS category_name
       FROM cycle_variants cv
       JOIN cycle_models cm ON cm.id = cv.model_id
       LEFT JOIN brands b ON b.id = cm.brand_id
       LEFT JOIN categories c ON c.id = cm.category_id
       WHERE cv.shop_id = $1 AND COALESCE(cv.is_active, TRUE) = TRUE
       ORDER BY b.name ASC, cm.name ASC, size ASC, color ASC`,
      [shopId]
    ),
    client.query(
      `SELECT id, COALESCE(supplier_name, name) AS name, branch_name, gstin, state, credit_days
       FROM suppliers WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE ORDER BY name ASC`,
      [shopId]
    ),
  ]);

  const brands = dedupeRowsByLowerName(brandsRes.rows, (b) => b.name);
  const rawCategories = dedupeRowsByLowerName(catsRes.rows, (c) => c.name);
  const hasCanonicalECycle = rawCategories.some((c) => c.name.trim().toLowerCase() === 'e-cycles');
  const categories = rawCategories.filter(
    (c) => !(hasCanonicalECycle && c.name.trim().toLowerCase() === 'electric cycles (e-cycles)')
  );
  const rawVariants = varsRes.rows.map((v) => ({
    ...v,
    model_key: `${String(v.brand_name || 'Generic').trim()} | ${String(v.model_name).trim()} | ${String(v.size).trim()} | ${String(v.color).trim()}`,
  }));
  const variants = dedupeRowsByLowerName(rawVariants, (v) => v.model_key);
  const eCycleVariants = variants.filter(
    (v) => v.is_electric || /e-cycle|electric/i.test(String(v.category_name || ''))
  );
  const suppliers = dedupeRowsByLowerName(
    supsRes.rows,
    (s) => `${s.name}::${s.branch_name || ''}`
  );
  const sizes = dedupeRowsByLowerName(
    [...variants.map((v) => v.size), '14T', '16T', '20T', '24T', '26T', '27.5T', '29T', '700C'].filter(Boolean).map((x) => ({ v: String(x).trim() })),
    (x) => x.v
  ).map((x) => x.v).sort();
  const colors = dedupeRowsByLowerName(
    [...variants.map((v) => v.color), 'Black', 'Blue', 'Red', 'Green', 'Silver', 'White', 'Grey'].filter(Boolean).map((x) => ({ v: String(x).trim() })),
    (x) => x.v
  ).map((x) => x.v).sort();
  const models = dedupeRowsByLowerName(
    variants.map((v) => ({ v: String(v.model_name || '').trim() })).filter((x) => x.v),
    (x) => x.v
  ).map((x) => x.v).sort();

  const versionPayload = JSON.stringify({
    firmId: firmId || shopId,
    brands: brands.map((b) => `${b.id}:${b.name}`),
    categories: categories.map((c) => `${c.id}:${c.name}`),
    variants: variants.map((v) => `${v.variant_id}:${v.model_key}:${v.gst_rate}`),
    suppliers: suppliers.map((s) => `${s.id}:${s.name}:${s.branch_name || ''}`),
  });
  const catalogVersion = crypto.createHash('sha256').update(versionPayload).digest('hex').slice(0, 16);

  return {
    firmId: firmId || shopId,
    catalogVersion,
    brands,
    categories,
    rawCategories,
    variants,
    eCycleVariants,
    suppliers,
    sizes,
    colors,
    models,
  };
}

function getModuleColumns(moduleName, templateVariant = '') {
  const variantUpper = String(templateVariant || '').toUpperCase();
  switch (moduleName) {
    case 'SUPPLIERS':
      return [
        { key: 'supplier_name', header: 'Supplier Name *', required: true, width: 26 },
        { key: 'branch_name', header: 'Branch Name', required: false, width: 20 },
        { key: 'credit_days', header: 'Credit Days (MSME) *', required: true, width: 20 },
        { key: 'gstin', header: 'GSTIN *', required: true, width: 20 },
        { key: 'msme_udyam_no', header: 'MSME / Udyam No *', required: true, width: 24 },
        { key: 'bank_name', header: 'Bank Name *', required: true, width: 22 },
        { key: 'account_no', header: 'Account No *', required: true, width: 20 },
        { key: 'ifsc_code', header: 'IFSC Code *', required: true, width: 16 },
        { key: 'upi_id', header: 'UPI ID *', required: true, width: 22 },
        { key: 'mobile', header: 'Mobile No *', required: true, width: 15 },
        { key: 'city', header: 'City / Address *', required: true, width: 22 },
        { key: 'opening_balance', header: 'Opening Payable (₹)', required: false, width: 18 },
      ];
    case 'MASTERS':
      return [
        { key: 'brand', header: 'Brand *', required: true, width: 18 },
        { key: 'category', header: 'Category *', required: true, width: 18 },
        { key: 'model_name', header: 'Model Name *', required: true, width: 26 },
        { key: 'size', header: 'Size *', required: true, width: 12 },
        { key: 'color', header: 'Color', required: false, width: 14 },
        { key: 'hsn_code', header: 'HSN *', required: true, width: 14 },
        { key: 'gst_rate', header: 'GST % *', required: true, width: 10 },
        { key: 'mrp', header: 'MRP / Retail Price *', required: true, width: 18 },
        { key: 'wholesale_price', header: 'Wholesale Price', required: false, width: 16 },
        { key: 'purchase_rate', header: 'Purchase Rate', required: false, width: 16 },
        { key: 'cycle_type', header: 'Cycle Type', required: false, width: 14 },
        { key: 'battery_spec', header: 'Battery Spec (E-Cycle)', required: false, width: 22 },
      ];
    case 'STOCK':
      if (variantUpper === 'ECYCLE') {
        return [
          { key: 'model_key', header: 'Model / Variant *', required: true, width: 48 },
          { key: 'entry_type', header: 'Entry Type *', required: true, width: 14 },
          { key: 'frame_number', header: 'Frame No.', required: false, width: 22 },
          { key: 'battery_no', header: 'Battery Serial No.', required: false, width: 22 },
          { key: 'motor_no', header: 'Motor Serial No.', required: false, width: 22 },
          { key: 'charger_no', header: 'Charger Serial No.', required: false, width: 22 },
          { key: 'controller_no', header: 'Controller No.', required: false, width: 20 },
          { key: 'quantity', header: 'Qty', required: false, width: 10 },
          { key: 'purchase_rate', header: 'Purchase Rate *', required: true, width: 15 },
          { key: 'hsn_code', header: 'HSN Code', required: false, width: 14 },
          { key: 'gst_amount', header: 'GST Amount (₹)', required: false, width: 16 },
          { key: 'transport_cost', header: 'Transport Cost (₹)', required: false, width: 18 },
          { key: 'fitting_cost', header: 'Fitting Cost (₹)', required: false, width: 16 },
          { key: 'lock_bell_cost', header: 'Lock/Bell Cost (₹)', required: false, width: 18 },
          { key: 'landing_cost', header: 'Auto: Total Landing Cost', required: false, width: 24 },
          { key: 'selling_price', header: 'Selling Price', required: false, width: 14 },
          { key: 'mrp', header: 'MRP', required: false, width: 12 },
          { key: 'supplier_name', header: 'Supplier Name', required: false, width: 34 },
          { key: 'brand', header: 'Auto: Brand', required: false, width: 18 },
          { key: 'category', header: 'Auto: Category', required: false, width: 20 },
          { key: 'size', header: 'Auto: Size', required: false, width: 12 },
          { key: 'color', header: 'Auto: Color', required: false, width: 14 },
        ];
      }
      return [
        { key: 'model_key', header: 'Model / Variant *', required: true, width: 48 },
        { key: 'entry_type', header: 'Entry Type *', required: true, width: 14 },
        { key: 'frame_number', header: 'Frame No.', required: false, width: 22 },
        { key: 'quantity', header: 'Qty', required: false, width: 10 },
        { key: 'purchase_rate', header: 'Purchase Rate *', required: true, width: 15 },
        { key: 'selling_price', header: 'Selling Price', required: false, width: 14 },
        { key: 'mrp', header: 'MRP', required: false, width: 12 },
        { key: 'supplier_name', header: 'Supplier Name', required: false, width: 34 },
        { key: 'brand', header: 'Auto: Brand', required: false, width: 18 },
        { key: 'category', header: 'Auto: Category', required: false, width: 20 },
        { key: 'size', header: 'Auto: Size', required: false, width: 12 },
        { key: 'color', header: 'Auto: Color', required: false, width: 14 },
        { key: 'hsn_code', header: 'HSN Code', required: false, width: 14 },
        { key: 'gst_amount', header: 'GST Amount (₹)', required: false, width: 16 },
        { key: 'transport_cost', header: 'Transport Cost (₹)', required: false, width: 18 },
        { key: 'fitting_cost', header: 'Fitting Cost (₹)', required: false, width: 16 },
        { key: 'lock_bell_cost', header: 'Lock/Bell Cost (₹)', required: false, width: 18 },
        { key: 'landing_cost', header: 'Auto: Total Landing Cost', required: false, width: 24 },
        { key: 'battery_no', header: 'Battery Serial No.', required: false, width: 20 },
        { key: 'motor_no', header: 'Motor Serial No.', required: false, width: 20 },
        { key: 'charger_no', header: 'Charger Serial No.', required: false, width: 20 },
        { key: 'controller_no', header: 'Controller No.', required: false, width: 18 },
      ];
    case 'CUSTOMERS':
      return [
        { key: 'customer_name', header: 'Customer Name *', required: true, width: 26 },
        { key: 'mobile', header: 'Mobile No *', required: true, width: 16 },
        { key: 'customer_type', header: 'Customer Type', required: false, width: 15 },
        { key: 'address', header: 'Address', required: false, width: 28 },
        { key: 'city', header: 'City', required: false, width: 16 },
        { key: 'state', header: 'State', required: false, width: 18 },
        { key: 'gstin', header: 'GSTIN', required: false, width: 20 },
        { key: 'opening_balance', header: 'Opening Due (₹)', required: false, width: 16 },
      ];
    case 'SPARE_PARTS':
      return [
        { key: 'sku', header: 'SKU *', required: true, width: 20 },
        { key: 'name', header: 'Part Name *', required: true, width: 28 },
        { key: 'category', header: 'Category', required: false, width: 18 },
        { key: 'unit_code', header: 'Unit (PC/PR/ST/UNIT) *', required: true, width: 20 },
        { key: 'qty', header: 'Opening Qty *', required: true, width: 14 },
        { key: 'purchase_price', header: 'Purchase Rate (₹)', required: false, width: 16 },
        { key: 'selling_price', header: 'Selling Rate (₹) *', required: true, width: 16 },
        { key: 'gst_rate', header: 'GST %', required: false, width: 10 },
        { key: 'hsn_code', header: 'HSN Code', required: false, width: 14 },
        { key: 'mrp', header: 'MRP (₹)', required: false, width: 14 },
        { key: 'alias', header: 'Alias / Search Tags', required: false, width: 22 },
        { key: 'reorder_level', header: 'Reorder Level', required: false, width: 14 },
      ];
    default:
      throw Object.assign(new Error(`Unsupported bulk import module: ${moduleName}`), { statusCode: 400 });
  }
}

async function getBulkImportMeta(shopId, firmId, moduleName) {
  const upper = String(moduleName || '').toUpperCase();
  if (!VALID_MODULES.includes(upper)) {
    throw Object.assign(new Error('Invalid bulk import module'), { statusCode: 400 });
  }
  return withShopRls(shopId, async (client) => {
    const resolvedFirmId = await resolveFirmId(client, shopId, firmId);
    const snap = await getCatalogSnapshot(client, shopId, resolvedFirmId);
    return {
      module: upper,
      firm_id: resolvedFirmId,
      catalog_version: snap.catalogVersion,
      last_updated_at: new Date().toISOString(),
      counts: {
        brands: snap.brands.length,
        categories: snap.categories.length,
        variants: snap.variants.length,
        suppliers: snap.suppliers.length,
      },
    };
  });
}

async function generateTemplateWorkbook(shopId, firmId, moduleName, { variant = '' } = {}) {
  const upper = String(moduleName || '').toUpperCase();
  const variantUpper = upper === 'STOCK' && String(variant || '').trim().toUpperCase() === 'ECYCLE' ? 'ECYCLE' : '';
  if (!VALID_MODULES.includes(upper)) {
    throw Object.assign(new Error('Invalid bulk import module'), { statusCode: 400 });
  }

  const snap = await withShopRls(shopId, async (client) => {
    const resolvedFirmId = await resolveFirmId(client, shopId, firmId);
    return getCatalogSnapshot(client, shopId, resolvedFirmId);
  });

  const wb = new ExcelJS.Workbook();
  wb.creator = 'CyclePro ERP';
  wb.created = new Date();

  const cols = getModuleColumns(upper, variantUpper);
  const wsData = wb.addWorksheet('Import_Data', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  wsData.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const headerRow = wsData.getRow(1);
  headerRow.height = 24;
  cols.forEach((c, idx) => {
    const cell = headerRow.getCell(idx + 1);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: c.required ? 'FFDC2626' : 'FF475569' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  // Sample rows
  const firstVar = snap.variants[0];
  const firstSup = snap.suppliers[0];
  if (upper === 'SUPPLIERS') {
    wsData.addRow({
      supplier_name: '[SAMPLE] Demo Cycle Traders',
      branch_name: '',
      credit_days: 45,
      gstin: '27AAXPT1234A1Z5',
      msme_udyam_no: 'UDYAM-MH-01-0001234',
      bank_name: 'Kotak Mahindra Bank',
      account_no: '9800001111',
      ifsc_code: 'KKBK0001753',
      upi_id: 'demo@okaxis',
      mobile: '9800001111',
      city: 'Pune',
      opening_balance: 0,
    });
  } else if (upper === 'SPARE_PARTS') {
    wsData.addRow({
      sku: '[SAMPLE] SP-CHAIN-01',
      name: 'Shimano 7-Speed Chain',
      category: 'Drivetrain',
      unit_code: 'PC',
      qty: 10,
      purchase_price: 220,
      selling_price: 320,
      gst_rate: 18,
      hsn_code: '87149990',
      mrp: 350,
      alias: 'chain 7spd',
      reorder_level: 3,
    });
  } else if (upper === 'MASTERS') {
    wsData.addRow({
      brand: snap.brands[0]?.name || 'Hero',
      category: snap.categories[0]?.name || 'MTB',
      model_name: '[SAMPLE] Demo Ranger 26T',
      size: '26T',
      color: 'Black',
      hsn_code: '87120010',
      gst_rate: 5,
      mrp: 9500,
      wholesale_price: 7800,
      purchase_rate: 7200,
      cycle_type: 'Normal',
      battery_spec: '',
    });
  } else if (upper === 'STOCK') {
    const sampleVar = variantUpper === 'ECYCLE' ? snap.eCycleVariants[0] || firstVar : firstVar;
    wsData.addRow({
      brand: sampleVar?.brand_name || snap.brands[0]?.name || 'Hero',
      category: sampleVar?.category_name || (variantUpper === 'ECYCLE' ? 'E-Cycles' : snap.categories[0]?.name || 'MTB'),
      model_key:
        sampleVar?.model_key ||
        (variantUpper === 'ECYCLE' ? 'Hero Lectro | Hero Lectro C6 | 26T | Black' : 'Hero | Hero Sprint 26T | 26T | Black'),
      size: sampleVar?.size || '26T',
      color: sampleVar?.color || 'Black',
      supplier_name: firstSup?.name || '',
      entry_type: 'FRAME',
      frame_number: variantUpper === 'ECYCLE' ? '[SAMPLE] EFR-0001' : '[SAMPLE] FRM-0001',
      battery_no: variantUpper === 'ECYCLE' ? 'BAT-2026-0001' : '',
      motor_no: variantUpper === 'ECYCLE' ? 'MOT-2026-0001' : '',
      charger_no: variantUpper === 'ECYCLE' ? 'CHG-2026-0001' : '',
      controller_no: variantUpper === 'ECYCLE' ? 'CTRL-2026-0001' : '',
      quantity: 1,
      purchase_rate: variantUpper === 'ECYCLE' ? 24500 : 7200,
      hsn_code: variantUpper === 'ECYCLE' ? '87116010' : sampleVar?.hsn_code || '87120010',
      gst_amount: 0,
      transport_cost: 0,
      fitting_cost: 0,
      lock_bell_cost: 0,
      landing_cost: variantUpper === 'ECYCLE' ? 24500 : 7200,
      selling_price: variantUpper === 'ECYCLE' ? 29500 : 9500,
      mrp: variantUpper === 'ECYCLE' ? 32000 : 10500,
    });
  } else if (upper === 'CUSTOMERS') {
    wsData.addRow({
      customer_name: '[SAMPLE] Ramesh Patil',
      mobile: '9800000001',
      customer_type: 'Retail',
      address: 'Main Road',
      city: 'Sangamner',
      state: 'Maharashtra',
      gstin: '',
      opening_balance: 0,
    });
  } else if (upper === 'SPARE_PARTS') {
    wsData.addRow({
      sku: '[SAMPLE] SP-CHAIN-01',
      name: 'Shimano 7-Speed Chain',
      category: 'Drivetrain',
      unit_code: 'PC',
      qty: 10,
      purchase_price: 220,
      selling_price: 320,
      gst_rate: 18,
      hsn_code: '87149990',
      mrp: 350,
      alias: 'chain 7spd',
      reorder_level: 3,
    });
  }

  // _Lookups (hidden + protected)
  const wsLookups = wb.addWorksheet('_Lookups', { state: 'veryHidden' });
  const lookupCols = [
    { header: 'Brands', defName: 'LookupBrands', values: snap.brands.map((b) => String(b.name || '').trim()) },
    { header: 'Categories', defName: 'LookupCategories', values: snap.categories.map((c) => String(c.name || '').trim()) },
    { header: 'Models', defName: 'LookupModels', values: snap.models },
    { header: 'Model_Keys', defName: 'LookupModelKeys', values: snap.variants.map((v) => v.model_key) },
    { header: 'Sizes', defName: 'LookupSizes', values: snap.sizes },
    { header: 'Colors', defName: 'LookupColors', values: snap.colors },
    { header: 'Suppliers', defName: 'LookupSuppliers', values: dedupeRowsByLowerName(snap.suppliers.map((s) => ({ name: String(s.name || '').trim() })), (x) => x.name).map((x) => x.name) },
    { header: 'States', defName: 'LookupStates', values: INDIAN_STATES },
    { header: 'GST_Slabs', defName: 'LookupGstSlabs', values: GST_SLABS },
    { header: 'Entry_Types', defName: 'LookupEntryTypes', values: ENTRY_TYPES },
    { header: 'Customer_Types', defName: 'LookupCustomerTypes', values: CUSTOMER_TYPES },
    { header: 'Model_Brands', defName: 'LookupModelBrands', values: snap.variants.map((v) => String(v.brand_name || '').trim()) },
    { header: 'Model_Categories', defName: 'LookupModelCategories', values: snap.variants.map((v) => String(v.category_name || '').trim()) },
    { header: 'Model_Sizes', defName: 'LookupModelSizes', values: snap.variants.map((v) => String(v.size || '').trim()) },
    { header: 'Model_Colors', defName: 'LookupModelColors', values: snap.variants.map((v) => String(v.color || '').trim()) },
    { header: 'Cycle_Types', defName: 'LookupCycleTypes', values: ['Normal', 'E-Cycle'] },
    {
      header: 'ECycle_Model_Keys',
      defName: 'LookupECycleModelKeys',
      values: (snap.eCycleVariants.length > 0 ? snap.eCycleVariants : snap.variants).map((v) => v.model_key),
    },
  ];
  wsLookups.getRow(1).values = lookupCols.map((l) => l.header);
  const maxLen = Math.max(1, ...lookupCols.map((l) => l.values.length));
  for (let r = 0; r < maxLen; r += 1) {
    wsLookups.getRow(r + 2).values = lookupCols.map((l) => l.values[r] || '');
  }
  await wsLookups.protect(crypto.randomBytes(8).toString('hex'), { selectLockedCells: true });

  // Highlight sample row (row 2) in soft amber so users immediately recognize it
  const sampleRow = wsData.getRow(2);
  sampleRow.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF9C3' } };
    cell.font = { italic: true, color: { argb: 'FF78350F' } };
  });

  // _Meta (hidden)
  const wsMeta = wb.addWorksheet('_Meta', { state: 'veryHidden' });
  wsMeta.getRow(1).values = ['key', 'value'];
  wsMeta.addRow(['template_type', upper]);
  wsMeta.addRow(['template_variant', variantUpper || 'STANDARD']);
  wsMeta.addRow(['firm_id', snap.firmId]);
  wsMeta.addRow(['catalog_version', snap.catalogVersion]);
  wsMeta.addRow(['generated_at', new Date().toISOString()]);
  wsMeta.addRow(['schema_version', '1']);

  // Read_Me
  const wsReadme = wb.addWorksheet('Read_Me');
  wsReadme.getColumn(1).width = 32;
  wsReadme.getColumn(2).width = 75;
  wsReadme.addRow(['CyclePro ERP — Bulk Import Guide', `Module: ${upper} | Catalog Version: ${snap.catalogVersion}`]);
  wsReadme.addRow(['Sample Row (Yellow)', 'Delete the yellow [SAMPLE] row or remove the [SAMPLE] prefix before uploading if you edit it.']);
  wsReadme.addRow(['Red Columns (*)', 'Compulsory fields. Rows missing required red columns will be rejected cleanly.']);
  wsReadme.addRow(['Grey Columns', 'Optional fields. For Suppliers, ONLY Branch Name and Opening Payable are optional.']);
  wsReadme.addRow(['Formats', 'GSTIN: 15-char (27AAXPT1234A1Z5) | IFSC: AAAA0XXXXXX | Udyam: UDYAM-MH-01-0001234 | Mobile: 10 digits']);
  wsReadme.addRow([
    'Stock Entry Types',
    'For 20 box/bulk cycles without frame numbers -> pick BULK and enter Qty=20 (leave Frame No. blank). For 20 serialized cycles -> pick FRAME and add 1 row per Frame No.',
  ]);
  wsReadme.addRow([
    'Auto-Filled Columns',
    'Auto: Brand, Auto: Category, Auto: Size, Auto: Color on the right are auto-filled from Model / Variant — do not edit.',
  ]);
  wsReadme.addRow(['Hidden Sheets', 'Do NOT modify or delete _Lookups or _Meta sheets; they power live dropdowns & firm verification.']);

  // Define workbook-level Named Ranges so ExcelJS writes standard OOXML <dataValidations> (zero x14 warnings)
  const colLetterMap = {
    Brands: 'A',
    Categories: 'B',
    Models: 'C',
    Model_Keys: 'D',
    Sizes: 'E',
    Colors: 'F',
    Suppliers: 'G',
    States: 'H',
    GST_Slabs: 'I',
    Entry_Types: 'J',
    Customer_Types: 'K',
    Model_Brands: 'L',
    Model_Categories: 'M',
    Model_Sizes: 'N',
    Model_Colors: 'O',
    Cycle_Types: 'P',
    ECycle_Model_Keys: 'Q',
  };
  const lenMap = Object.fromEntries(lookupCols.map((l) => [l.header, Math.max(1, l.values.length)]));
  const defNameMap = Object.fromEntries(lookupCols.map((l) => [l.header, l.defName]));
  for (const l of lookupCols) {
    const letter = colLetterMap[l.header];
    const endRow = lenMap[l.header] + 1;
    wb.definedNames.add(`_Lookups!$${letter}$2:$${letter}$${endRow}`, l.defName);
  }

  const bindDropdown = (colKey, lookupHeader) => {
    const colIdx = cols.findIndex((c) => c.key === colKey);
    if (colIdx < 0) return;
    const defName = defNameMap[lookupHeader];
    for (let r = 2; r <= 200; r += 1) {
      wsData.getCell(r, colIdx + 1).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [defName],
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: 'Select from Catalog',
        error: `Please select a valid value from ${lookupHeader}.`,
      };
    }
  };

  if (upper === 'MASTERS') {
    bindDropdown('brand', 'Brands');
    bindDropdown('category', 'Categories');
    bindDropdown('size', 'Sizes');
    bindDropdown('color', 'Colors');
    bindDropdown('gst_rate', 'GST_Slabs');
    bindDropdown('cycle_type', 'Cycle_Types');
  } else if (upper === 'STOCK') {
    bindDropdown('model_key', variantUpper === 'ECYCLE' ? 'ECycle_Model_Keys' : 'Model_Keys');
    bindDropdown('entry_type', 'Entry_Types');
    bindDropdown('supplier_name', 'Suppliers');
    const autoColIndices = [
      { col: cols.findIndex((c) => c.key === 'brand') + 1, def: 'LookupModelBrands' },
      { col: cols.findIndex((c) => c.key === 'category') + 1, def: 'LookupModelCategories' },
      { col: cols.findIndex((c) => c.key === 'size') + 1, def: 'LookupModelSizes' },
      { col: cols.findIndex((c) => c.key === 'color') + 1, def: 'LookupModelColors' },
    ].filter((x) => x.col > 0);
    for (let r = 3; r <= 200; r += 1) {
      for (const ac of autoColIndices) {
        const cell = wsData.getCell(r, ac.col);
        cell.value = {
          formula: `IFERROR(INDEX(${ac.def}, MATCH($A${r}, LookupModelKeys, 0)), "")`,
          result: '',
        };
        cell.font = { italic: true, color: { argb: 'FF64748B' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    }
    const landingColIdx = cols.findIndex((c) => c.key === 'landing_cost') + 1;
    const purColLetter = variantUpper === 'ECYCLE' ? 'I' : 'E';
    const gstColLetter = variantUpper === 'ECYCLE' ? 'K' : 'N';
    const trnColLetter = variantUpper === 'ECYCLE' ? 'L' : 'O';
    const fitColLetter = variantUpper === 'ECYCLE' ? 'M' : 'P';
    const lbColLetter = variantUpper === 'ECYCLE' ? 'N' : 'Q';
    if (landingColIdx > 0) {
      for (let r = 3; r <= 200; r += 1) {
        const lCell = wsData.getCell(r, landingColIdx);
        lCell.value = {
          formula: `IF(${purColLetter}${r}="","",N(${purColLetter}${r})+N(${gstColLetter}${r})+N(${trnColLetter}${r})+N(${fitColLetter}${r})+N(${lbColLetter}${r}))`,
          result: '',
        };
        lCell.font = { italic: true, color: { argb: 'FF64748B' } };
        lCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
      }
    }
  } else if (upper === 'CUSTOMERS') {
    bindDropdown('customer_type', 'Customer_Types');
    bindDropdown('state', 'States');
  }

  return { workbook: wb, catalogVersion: snap.catalogVersion };
}

function parseCsvLines(text) {
  const rows = [];
  let cur = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cur.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      cur.push(field);
      if (cur.some((c) => c.trim() !== '')) rows.push(cur);
      cur = [];
      field = '';
    } else {
      field += ch;
    }
  }
  cur.push(field);
  if (cur.some((c) => c.trim() !== '')) rows.push(cur);
  return rows;
}

async function extractRowsFromFileBuffer({ buffer, originalName }) {
  const ext = String(originalName || '').split('.').pop().toLowerCase();
  if (!['xlsx', 'csv'].includes(ext)) {
    throw Object.assign(new Error('Only .xlsx and .csv files are supported.'), { statusCode: 400 });
  }

  if (ext === 'csv') {
    const text = buffer.toString('utf8');
    const matrix = parseCsvLines(text);
    if (matrix.length < 2) {
      throw Object.assign(new Error('CSV contains no data rows.'), { statusCode: 400 });
    }
    const headers = matrix[0].map((h) => String(h || '').trim());
    const rawRows = matrix.slice(1).map((cells) => {
      const obj = {};
      headers.forEach((h, idx) => {
        obj[h] = cells[idx] !== undefined ? String(cells[idx]).trim() : '';
      });
      return obj;
    });
    return { meta: {}, rawRows };
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const wsData = wb.getWorksheet('Import_Data') || wb.worksheets[0];
  if (!wsData || wsData.rowCount < 2) {
    throw Object.assign(new Error('Workbook contains no data rows in Import_Data.'), { statusCode: 400 });
  }

  const meta = {};
  const wsMeta = wb.getWorksheet('_Meta');
  if (wsMeta) {
    wsMeta.eachRow((row, rowNum) => {
      if (rowNum === 1) return;
      const k = String(row.getCell(1).value || '').trim();
      const v = String(row.getCell(2).value || '').trim();
      if (k) meta[k] = v;
    });
  }

  const headerRow = wsData.getRow(1);
  const headers = [];
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    headers[colNumber] = String(cell.text || cell.value || '').trim();
  });

  const rawRows = [];
  wsData.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return;
    const obj = {};
    let hasValue = false;
    for (let colIdx = 1; colIdx < headers.length; colIdx += 1) {
      const h = headers[colIdx];
      if (!h) continue;
      const cell = row.getCell(colIdx);
      let val = cell.value;
      if (val && typeof val === 'object') {
        val = val.text || val.result || '';
      }
      const strVal = val === null || val === undefined ? '' : String(val).trim();
      if (strVal !== '') hasValue = true;
      obj[h] = strVal;
    }
    if (hasValue) rawRows.push(obj);
  });

  return { meta, rawRows };
}

async function validateRowsForModule(client, shopId, snap, moduleName, mappedRows, { allowNewMasters = false } = {}) {
  const results = [];
  const seenKeys = new Set();

  if (moduleName === 'SUPPLIERS') {
    const existingRes = await client.query(
      `SELECT id, LOWER(TRIM(COALESCE(supplier_name, name))) AS sname, LOWER(TRIM(COALESCE(branch_name, ''))) AS bname
       FROM suppliers WHERE shop_id = $1`,
      [shopId]
    );
    const dbMap = new Map(existingRes.rows.map((r) => [`${r.sname}::${r.bname}`, r.id]));

    for (let i = 0; i < mappedRows.length; i += 1) {
      const row = mappedRows[i];
      const v = validateStrictSupplier(row, { requireMobile: true, requireCityOrAddress: true });
      const dupKey = `${v.normalized.supplier_name.toLowerCase()}::${(v.normalized.branch_name || '').toLowerCase()}`;
      if (v.valid && seenKeys.has(dupKey)) {
        results.push({
          row_number: i + 1,
          status: 'ERROR',
          errors: [`Duplicate Supplier + Branch in uploaded file: ${v.normalized.supplier_name}`],
          normalized: v.normalized,
          raw: row,
        });
        continue;
      }
      if (v.valid) seenKeys.add(dupKey);

      if (!v.valid) {
        results.push({ row_number: i + 1, status: 'ERROR', errors: v.errors, normalized: v.normalized, raw: row });
      } else if (dbMap.has(dupKey)) {
        results.push({
          row_number: i + 1,
          status: 'DUPLICATE',
          existing_id: dbMap.get(dupKey),
          errors: ['Supplier + Branch already exists in database'],
          normalized: v.normalized,
          raw: row,
        });
      } else {
        results.push({ row_number: i + 1, status: 'VALID', errors: [], normalized: v.normalized, raw: row });
      }
    }
    return results;
  }

  if (moduleName === 'MASTERS') {
    const brandMap = new Map(snap.brands.map((b) => [b.name.trim().toLowerCase(), b]));
    const catSource = snap.rawCategories || snap.categories;
    const catMap = new Map(catSource.map((c) => [c.name.trim().toLowerCase(), c]));
    const eCycleCatAlias = catSource.find((c) =>
      ['e-cycles', 'electric cycles (e-cycles)'].includes(c.name.trim().toLowerCase())
    );
    if (eCycleCatAlias) {
      for (const alias of ['e-cycles', 'e-cycle', 'electric cycles', 'electric cycle', 'electric cycles (e-cycles)']) {
        if (!catMap.has(alias)) catMap.set(alias, eCycleCatAlias);
      }
    }
    const varMap = new Map(
      snap.variants.map((v) => [
        `${(v.brand_name || '').toLowerCase()}::${v.model_name.toLowerCase()}::${v.size.toLowerCase()}::${(v.color || 'Standard').toLowerCase()}`,
        v.variant_id,
      ])
    );

    for (let i = 0; i < mappedRows.length; i += 1) {
      const row = mappedRows[i];
      const errors = [];
      const brand = String(row.brand || '').trim();
      const rawCategory = String(row.category || '').trim();
      const matchedCatObj = rawCategory ? catMap.get(rawCategory.toLowerCase()) : null;
      const category = matchedCatObj ? matchedCatObj.name : rawCategory;
      const modelName = String(row.model_name || '').trim();
      const size = String(row.size || '').trim();
      const color = String(row.color || 'Standard').trim();
      const cycleTypeRaw = String(row.cycle_type || '').trim().toUpperCase();
      const isElectric =
        ['E-CYCLE', 'ECYCLE', 'ELECTRIC', 'YES', 'TRUE', '1'].includes(cycleTypeRaw) ||
        Boolean(matchedCatObj?.is_e_cycle_category) ||
        /e-cycle|electric/i.test(category);
      const batterySpec = String(row.battery_spec || '').trim() || null;
      const hsnCode = String(row.hsn_code ?? '').trim() || (isElectric ? '87116010' : '');
      const gstRate = parseCleanNumber(row.gst_rate);
      const mrp = parseCleanNumber(row.mrp);
      const wholesalePrice = row.wholesale_price !== '' && row.wholesale_price !== undefined ? parseCleanNumber(row.wholesale_price) : mrp;
      const purchaseRate = row.purchase_rate !== '' && row.purchase_rate !== undefined ? parseCleanNumber(row.purchase_rate) : 0;
      const warnings = [];

      if (!brand) errors.push('Brand is required');
      else if (!brandMap.has(brand.toLowerCase()) && !allowNewMasters) {
        errors.push(`Unknown Brand "${brand}". Enable "Create new master value" or pick from dropdown.`);
      }
      if (!category) errors.push('Category is required');
      else if (!catMap.has(category.toLowerCase()) && !allowNewMasters) {
        errors.push(`Unknown Category "${category}". Enable "Create new master value" or pick from dropdown.`);
      }
      if (!modelName) errors.push('Model Name is required');
      if (!size) errors.push('Size is required');
      if (!hsnCode) errors.push('HSN Code is required');
      if (!Number.isFinite(gstRate) || ![0, 5, 12, 18, 28].includes(gstRate)) {
        errors.push('GST % is required and must be one of 0, 5, 12, 18, 28');
      }
      if (!Number.isFinite(mrp) || mrp <= 0) errors.push('MRP / Retail Price must be > 0');
      if (Number.isFinite(wholesalePrice) && Number.isFinite(mrp) && wholesalePrice > mrp) {
        warnings.push('Wholesale Price exceeds MRP');
      }

      const norm = {
        brand,
        category,
        model_name: modelName,
        size,
        color,
        hsn_code: hsnCode,
        gst_rate: gstRate,
        mrp,
        wholesale_price: Number.isFinite(wholesalePrice) ? wholesalePrice : mrp,
        purchase_rate: Number.isFinite(purchaseRate) ? purchaseRate : 0,
        is_electric: isElectric,
        cycle_type: isElectric ? 'E-Cycle' : 'Normal',
        battery_spec: batterySpec,
      };
      const dupKey = `${brand.toLowerCase()}::${modelName.toLowerCase()}::${size.toLowerCase()}::${color.toLowerCase()}`;
      if (errors.length === 0 && seenKeys.has(dupKey)) {
        results.push({ row_number: i + 1, status: 'ERROR', errors: ['Duplicate Model + Size + Color in file'], normalized: norm, raw: row });
        continue;
      }
      if (errors.length === 0) seenKeys.add(dupKey);

      if (errors.length > 0) {
        results.push({ row_number: i + 1, status: 'ERROR', errors, warnings, normalized: norm, raw: row });
      } else if (varMap.has(dupKey)) {
        results.push({
          row_number: i + 1,
          status: 'DUPLICATE',
          existing_id: varMap.get(dupKey),
          errors: ['Variant already exists in Masters'],
          warnings,
          normalized: norm,
          raw: row,
        });
      } else {
        results.push({ row_number: i + 1, status: 'VALID', errors: [], warnings, normalized: norm, raw: row });
      }
    }
    return results;
  }

  if (moduleName === 'STOCK') {
    const existingFramesRes = await client.query(
      `SELECT UPPER(TRIM(frame_number)) AS frame_number,
              UPPER(TRIM(COALESCE(battery_serial, battery_no, ''))) AS battery_no,
              UPPER(TRIM(COALESCE(motor_serial, motor_no, ''))) AS motor_no
       FROM cycle_units WHERE shop_id = $1`,
      [shopId]
    );
    const dbFrameSet = new Set(existingFramesRes.rows.map((r) => r.frame_number).filter(Boolean));
    const dbBatterySet = new Set(existingFramesRes.rows.map((r) => r.battery_no).filter(Boolean));
    const dbMotorSet = new Set(existingFramesRes.rows.map((r) => r.motor_no).filter(Boolean));
    const seenBatteries = new Set();
    const seenMotors = new Set();
    const supMap = new Map(snap.suppliers.map((s) => [s.name.trim().toLowerCase(), s.id]));

    for (let i = 0; i < mappedRows.length; i += 1) {
      const row = mappedRows[i];
      const errors = [];
      const brandInput = String(row.brand || '').trim();
      const catInput = String(row.category || '').trim();
      const modelKeyInput = String(row.model_key || row.sku || '').trim();
      const sizeInput = String(row.size || '').trim();
      const colorInput = String(row.color || '').trim();
      const supplierInput = String(row.supplier_name || '').trim();
      const entryType = String(row.entry_type || 'FRAME').trim().toUpperCase();
      const frameNo = String(row.frame_number || '').trim().toUpperCase();
      const batteryNo = String(row.battery_no || '').trim().toUpperCase();
      const motorNo = String(row.motor_no || '').trim().toUpperCase();
      const chargerNo = String(row.charger_no || '').trim().toUpperCase();
      const controllerNo = String(row.controller_no || '').trim().toUpperCase();
      const rawQty = String(row.quantity ?? '').trim();
      const purchaseRate = parseCleanNumber(row.purchase_rate);
      const sellingPrice = row.selling_price !== '' && row.selling_price !== undefined ? parseCleanNumber(row.selling_price) : 0;
      const mrp = row.mrp !== '' && row.mrp !== undefined ? parseCleanNumber(row.mrp) : 0;
      const rawHsn = String(row.hsn_code ?? '').trim();
      const gstAmount = row.gst_amount !== '' && row.gst_amount !== undefined ? parseCleanNumber(row.gst_amount) : 0;
      const transportCost = row.transport_cost !== '' && row.transport_cost !== undefined ? parseCleanNumber(row.transport_cost) : 0;
      const fittingCost = row.fitting_cost !== '' && row.fitting_cost !== undefined ? parseCleanNumber(row.fitting_cost) : 0;
      const lockBellCost = row.lock_bell_cost !== '' && row.lock_bell_cost !== undefined ? parseCleanNumber(row.lock_bell_cost) : 0;

      if (!['FRAME', 'BULK'].includes(entryType)) {
        errors.push('Entry Type must be FRAME or BULK');
      }
      if (!Number.isFinite(purchaseRate) || purchaseRate <= 0) {
        errors.push('Purchase Rate is required and must be > 0');
      }
      if (rawHsn && !/^\d{4,8}$/.test(rawHsn)) {
        errors.push('HSN Code must be 4 to 8 digits');
      }
      if (!Number.isFinite(gstAmount) || gstAmount < 0) {
        errors.push('GST Amount (₹) must be >= 0');
      }
      if (!Number.isFinite(transportCost) || transportCost < 0) {
        errors.push('Transport Cost (₹) must be >= 0');
      }
      if (!Number.isFinite(fittingCost) || fittingCost < 0) {
        errors.push('Fitting Cost (₹) must be >= 0');
      }
      if (!Number.isFinite(lockBellCost) || lockBellCost < 0) {
        errors.push('Lock/Bell Cost (₹) must be >= 0');
      }

      // Match Brand + Category + Model + Size against active firm's catalog
      let matchedVariant = snap.variants.find(
        (v) =>
          v.model_key.toLowerCase() === modelKeyInput.toLowerCase() ||
          String(v.sku || '').toLowerCase() === modelKeyInput.toLowerCase()
      );
      if (!matchedVariant && modelKeyInput) {
        // Also try matching by Model Name + Size
        matchedVariant = snap.variants.find(
          (v) =>
            v.model_name.toLowerCase() === modelKeyInput.toLowerCase() &&
            (!sizeInput || v.size.toLowerCase() === sizeInput.toLowerCase())
        );
      }

      if (!matchedVariant) {
        errors.push(`Model / Variant "${modelKeyInput}" not found in active firm catalog`);
      } else {
        // Strict Brand + Category + Model + Size consistency check
        if (brandInput && matchedVariant.brand_name && matchedVariant.brand_name.toLowerCase() !== brandInput.toLowerCase()) {
          errors.push(
            `Brand mismatch: "${modelKeyInput}" belongs to Brand "${matchedVariant.brand_name}", not "${brandInput}"`
          );
        }
        const isECycleAlias = (a, b) => {
          const eCycleNames = ['e-cycles', 'electric cycles (e-cycles)'];
          return eCycleNames.includes(a.toLowerCase()) && eCycleNames.includes(b.toLowerCase());
        };
        if (
          catInput &&
          matchedVariant.category_name &&
          matchedVariant.category_name.toLowerCase() !== catInput.toLowerCase() &&
          !isECycleAlias(matchedVariant.category_name, catInput)
        ) {
          errors.push(
            `Category mismatch: "${modelKeyInput}" belongs to Category "${matchedVariant.category_name}", not "${catInput}"`
          );
        }
        if (sizeInput && matchedVariant.size && matchedVariant.size.toLowerCase() !== sizeInput.toLowerCase()) {
          errors.push(
            `Size mismatch: "${modelKeyInput}" has Size "${matchedVariant.size}", not "${sizeInput}"`
          );
        }
      }

      let supplierId = null;
      if (supplierInput) {
        supplierId = supMap.get(supplierInput.toLowerCase()) || null;
        if (!supplierId) {
          errors.push(`Supplier "${supplierInput}" not found in active shop`);
        }
      }

      let qty = 1;
      let suggestSwitchToBulk = false;
      const warnings = [];
      if (entryType === 'FRAME') {
        const qNum = rawQty !== '' ? Number(rawQty) : 1;
        if (rawQty !== '' && Number.isFinite(qNum) && qNum > 1) {
          errors.push(
            `Entry Type is FRAME but Qty is ${qNum}. For ${qNum} bulk cycles without frame numbers, switch Entry Type to BULK (clear Frame No.). For individual frames, add ${qNum} separate rows with Qty = 1`
          );
          suggestSwitchToBulk = true;
          qty = qNum;
        } else if (rawQty !== '' && (!Number.isInteger(qNum) || qNum <= 0)) {
          errors.push('Qty for Entry Type = FRAME must be 1 (or leave blank)');
        }
        if (!frameNo) {
          errors.push('Frame No. is required for Entry Type = FRAME');
        } else if (seenKeys.has(frameNo)) {
          errors.push(`Duplicate Frame No. "${frameNo}" inside this file`);
        } else if (dbFrameSet.has(frameNo)) {
          errors.push(`Frame No. "${frameNo}" already exists in stock`);
        } else {
          seenKeys.add(frameNo);
        }
        if (batteryNo) {
          if (seenBatteries.has(batteryNo)) {
            errors.push(`Duplicate Battery Serial No. "${batteryNo}" inside this file`);
          } else if (dbBatterySet.has(batteryNo)) {
            errors.push(`Battery Serial No. "${batteryNo}" already exists in stock`);
          } else {
            seenBatteries.add(batteryNo);
          }
        }
        if (motorNo) {
          if (seenMotors.has(motorNo)) {
            errors.push(`Duplicate Motor Serial No. "${motorNo}" inside this file`);
          } else if (dbMotorSet.has(motorNo)) {
            errors.push(`Motor Serial No. "${motorNo}" already exists in stock`);
          } else {
            seenMotors.add(motorNo);
          }
        }
      } else if (entryType === 'BULK') {
        if (frameNo) {
          warnings.push(`Frame No. "${frameNo}" ignored because Entry Type = BULK`);
        }
        const qNum = Number(rawQty);
        if (!rawQty || !Number.isInteger(qNum) || qNum <= 0) {
          errors.push('Qty must be a positive whole number (>= 1) for Entry Type = BULK');
        } else {
          qty = qNum;
        }
      }

      const isElectricRow = Boolean(matchedVariant?.is_electric || batteryNo || motorNo || chargerNo || controllerNo);
      const variantHsn = String(matchedVariant?.hsn_code || '').trim();
      const resolvedHsn =
        rawHsn ||
        (isElectricRow && (!variantHsn || variantHsn === '87120010') ? '87116010' : variantHsn || '87120010');
      const safePur = Number.isFinite(purchaseRate) ? purchaseRate : 0;
      const safeGst = Number.isFinite(gstAmount) ? gstAmount : 0;
      const safeTrans = Number.isFinite(transportCost) ? transportCost : 0;
      const safeFit = Number.isFinite(fittingCost) ? fittingCost : 0;
      const safeLock = Number.isFinite(lockBellCost) ? lockBellCost : 0;

      const norm = {
        variant_id: matchedVariant?.variant_id || null,
        brand: brandInput || matchedVariant?.brand_name || '',
        category: catInput || matchedVariant?.category_name || '',
        model_key: matchedVariant?.model_key || modelKeyInput,
        size: sizeInput || matchedVariant?.size || '',
        color: colorInput || matchedVariant?.color || 'Standard',
        supplier_id: supplierId,
        supplier_name: supplierInput,
        entry_type: entryType,
        frame_number: entryType === 'FRAME' ? frameNo : '',
        battery_no: entryType === 'FRAME' ? batteryNo : '',
        motor_no: entryType === 'FRAME' ? motorNo : '',
        charger_no: entryType === 'FRAME' ? chargerNo : '',
        controller_no: entryType === 'FRAME' ? controllerNo : '',
        quantity: qty,
        purchase_rate: purchaseRate,
        gst_amount: safeGst,
        transport_cost: safeTrans,
        fitting_cost: safeFit,
        lock_bell_cost: safeLock,
        landing_cost: safePur + safeGst + safeTrans + safeFit + safeLock,
        selling_price: sellingPrice > 0 ? sellingPrice : Number(matchedVariant?.selling_price || 0),
        mrp: mrp > 0 ? mrp : Number(matchedVariant?.mrp || 0),
        hsn_code: resolvedHsn,
        is_electric: isElectricRow,
      };

      const isDupDb = entryType === 'FRAME' && frameNo && dbFrameSet.has(frameNo) && errors.length === 1;
      results.push({
        row_number: i + 1,
        status: errors.length === 0 ? 'VALID' : isDupDb ? 'DUPLICATE' : 'ERROR',
        errors,
        warnings,
        suggest_switch_to_bulk: suggestSwitchToBulk,
        normalized: norm,
        matched_variant: matchedVariant
          ? {
              brand: matchedVariant.brand_name || '',
              category: matchedVariant.category_name || '',
              size: matchedVariant.size || '',
              color: matchedVariant.color || 'Standard',
              model_key: matchedVariant.model_key || '',
            }
          : null,
        raw: row,
      });
    }
    return results;
  }

  if (moduleName === 'SPARE_PARTS') {
    const spRes = await client.query(
      `SELECT id, sku FROM spare_parts WHERE shop_id = $1`,
      [shopId]
    );
    const dbSkuMap = new Map(spRes.rows.map((r) => [String(r.sku || '').trim().toUpperCase(), r.id]));
    const seenSkus = new Set();
    const VALID_SP_UNITS = new Set(['PC', 'PR', 'ST', 'UNIT']);

    for (let i = 0; i < mappedRows.length; i += 1) {
      const row = mappedRows[i];
      const errors = [];
      const sku = String(row.sku || '').trim();
      const name = String(row.name || '').trim();
      const unitCode = String(row.unit_code || 'PC').trim().toUpperCase();
      const qtyRaw = row.qty !== undefined && row.qty !== '' ? Number(String(row.qty).replace(/[,\s]/g, '')) : 0;
      const purchasePrice = row.purchase_price !== undefined && row.purchase_price !== ''
        ? Number(String(row.purchase_price).replace(/[₹,\s]/g, ''))
        : 0;
      const sellingPrice = row.selling_price !== undefined && row.selling_price !== ''
        ? Number(String(row.selling_price).replace(/[₹,\s]/g, ''))
        : 0;
      const gstRate = row.gst_rate !== undefined && row.gst_rate !== ''
        ? Number(String(row.gst_rate).replace(/[%\s]/g, ''))
        : 0;
      const mrp = row.mrp !== undefined && row.mrp !== ''
        ? Number(String(row.mrp).replace(/[₹,\s]/g, ''))
        : sellingPrice;
      const reorderLevel = row.reorder_level !== undefined && row.reorder_level !== ''
        ? Number(String(row.reorder_level).replace(/[,\s]/g, ''))
        : 0;

      if (!sku) errors.push('SKU is required');
      if (!name) errors.push('Part Name is required');
      if (!VALID_SP_UNITS.has(unitCode)) errors.push('Unit must be PC, PR, ST, or UNIT');
      if (!Number.isInteger(qtyRaw) || qtyRaw < 0) errors.push('Qty must be a non-negative integer');
      if (!Number.isFinite(purchasePrice) || purchasePrice < 0) errors.push('Purchase Rate must be >= 0');
      if (!Number.isFinite(sellingPrice) || sellingPrice < 0) errors.push('Selling Rate must be >= 0');
      if (!Number.isFinite(gstRate) || gstRate < 0) errors.push('GST % must be >= 0');
      if (!Number.isFinite(mrp) || mrp < 0) errors.push('MRP must be >= 0');
      if (!Number.isInteger(reorderLevel) || reorderLevel < 0) errors.push('Reorder Level must be a non-negative integer');

      const skuKey = sku.toUpperCase();
      if (sku && seenSkus.has(skuKey)) errors.push(`Duplicate SKU '${sku}' in file`);
      if (sku) seenSkus.add(skuKey);

      const existingId = sku ? dbSkuMap.get(skuKey) || null : null;
      const status = errors.length > 0 ? 'ERROR' : existingId ? 'DUPLICATE' : 'VALID';

      results.push({
        row_index: i + 1,
        raw: row,
        normalized: {
          sku,
          name,
          category: String(row.category || '').trim() || null,
          unit_code: unitCode,
          pack_qty: unitCode === 'PR' ? 2 : 1,
          allow_pair_split: unitCode === 'PR',
          qty: Number.isInteger(qtyRaw) ? qtyRaw : 0,
          purchase_price: Number.isFinite(purchasePrice) ? Number(purchasePrice.toFixed(2)) : 0,
          selling_price: Number.isFinite(sellingPrice) ? Number(sellingPrice.toFixed(2)) : 0,
          gst_rate: Number.isFinite(gstRate) ? Number(gstRate.toFixed(2)) : 0,
          hsn_code: String(row.hsn_code || '').trim() || null,
          mrp: Number.isFinite(mrp) ? Number(mrp.toFixed(2)) : 0,
          alias: String(row.alias || '').trim() || null,
          reorder_level: Number.isInteger(reorderLevel) ? reorderLevel : 0,
        },
        status,
        existing_id: existingId,
        errors,
      });
    }
    return results;
  }

  if (moduleName === 'CUSTOMERS') {
    const custRes = await client.query(
      `SELECT id, mobile FROM customers WHERE shop_id = $1`,
      [shopId]
    );
    const dbMobMap = new Map(custRes.rows.map((r) => [cleanIndianMobile(r.mobile), r.id]));

    for (let i = 0; i < mappedRows.length; i += 1) {
      const row = mappedRows[i];
      const errors = [];
      const name = String(row.customer_name || '').trim();
      const mobile = cleanIndianMobile(row.mobile);
      const custType = String(row.customer_type || 'Retail').trim().toUpperCase() === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
      const gstin = String(row.gstin || '').trim().toUpperCase();
      let state = String(row.state || 'Maharashtra').trim();
      const openDue = row.opening_balance ? Number(String(row.opening_balance).replace(/[₹,\s]/g, '')) : 0;

      if (!name) errors.push('Customer Name is required');
      if (!mobile || !MOBILE_10_REGEX.test(mobile)) {
        errors.push('Mobile No must be a valid 10-digit Indian number');
      }
      if (gstin) {
        if (!GSTIN_REGEX.test(gstin)) errors.push('Invalid 15-character GSTIN');
        else state = getStateNameByCode(gstin.slice(0, 2)) || state;
      }
      if (!Number.isFinite(openDue) || openDue < 0) errors.push('Opening Due must be >= 0');

      const norm = {
        customer_name: name,
        mobile,
        customer_type: custType,
        address: String(row.address || '').trim() || null,
        city: String(row.city || '').trim() || null,
        state,
        gstin: gstin || null,
        opening_balance: Number.isFinite(openDue) ? openDue : 0,
      };

      if (errors.length === 0 && seenKeys.has(mobile)) {
        results.push({ row_number: i + 1, status: 'ERROR', errors: [`Duplicate Mobile ${mobile} in file`], normalized: norm, raw: row });
        continue;
      }
      if (errors.length === 0) seenKeys.add(mobile);

      if (errors.length > 0) {
        results.push({ row_number: i + 1, status: 'ERROR', errors, normalized: norm, raw: row });
      } else if (dbMobMap.has(mobile)) {
        results.push({
          row_number: i + 1,
          status: 'DUPLICATE',
          existing_id: dbMobMap.get(mobile),
          errors: [`Customer with mobile ${mobile} already exists`],
          normalized: norm,
          raw: row,
        });
      } else {
        results.push({ row_number: i + 1, status: 'VALID', errors: [], normalized: norm, raw: row });
      }
    }
    return results;
  }

  return results;
}

async function previewBulkImport(shopId, firmId, moduleName, { buffer, originalName, rows: jsonRows, skipSampleRows = true, allowNewMasters = false }) {
  const upper = String(moduleName || '').toUpperCase();
  if (!VALID_MODULES.includes(upper)) {
    throw Object.assign(new Error('Invalid bulk import module'), { statusCode: 400 });
  }

  let meta = {};
  let rawRows = [];
  if (buffer) {
    const parsed = await extractRowsFromFileBuffer({ buffer, originalName });
    meta = parsed.meta;
    rawRows = parsed.rawRows;
  } else if (Array.isArray(jsonRows)) {
    rawRows = jsonRows;
  } else {
    throw Object.assign(new Error('No file or rows provided'), { statusCode: 400 });
  }

  return withShopRls(shopId, async (client) => {
    if (meta.template_type && meta.template_type !== upper) {
      throw Object.assign(
        new Error(
          `This is a ${meta.template_type} Excel template. Please upload it on ${meta.template_type} -> Bulk Import (Excel) (or download the ${upper} template here).`
        ),
        { statusCode: 400 }
      );
    }

    const resolvedFirmId = await resolveFirmId(client, shopId, firmId);
    if (meta.firm_id && resolvedFirmId && meta.firm_id !== resolvedFirmId) {
      throw Object.assign(
        new Error('Cross-firm template blocked: this Excel file belongs to a different firm. Please download a fresh template.'),
        { statusCode: 403 }
      );
    }

    const snap = await getCatalogSnapshot(client, shopId, resolvedFirmId);
    const isStale = Boolean(meta.catalog_version && meta.catalog_version !== snap.catalogVersion);

    const filtered = skipSampleRows ? rawRows.filter((r) => !isSampleMarkerRow(r)) : rawRows;
    const skippedSampleCount = rawRows.length - filtered.length;
    const mapped = filtered.map(mapRawRow);
    const rowResults = await validateRowsForModule(client, shopId, snap, upper, mapped, { allowNewMasters });

    const counts = {
      total: rowResults.length,
      valid: rowResults.filter((r) => r.status === 'VALID').length,
      duplicate: rowResults.filter((r) => r.status === 'DUPLICATE').length,
      error: rowResults.filter((r) => r.status === 'ERROR').length,
    };

    return {
      module: upper,
      firm_id: resolvedFirmId,
      catalog_version: snap.catalogVersion,
      template_catalog_version: meta.catalog_version || null,
      is_stale_template: isStale,
      skipped_sample_count: skippedSampleCount,
      counts,
      rows: rowResults,
      lookups: {
        brands: snap.brands.map((b) => b.name),
        categories: snap.categories.map((c) => c.name),
        model_keys: snap.variants.map((v) => v.model_key),
        sizes: snap.sizes,
        colors: snap.colors,
        suppliers: snap.suppliers.map((s) => s.name),
        entry_types: ENTRY_TYPES,
      },
    };
  });
}

async function commitBulkImport(shopId, firmId, userId, moduleName, { rows = [], duplicateStrategy = 'SKIP', allowNewMasters = false, templateVersion = null }) {
  const upper = String(moduleName || '').toUpperCase();
  if (!VALID_MODULES.includes(upper)) {
    throw Object.assign(new Error('Invalid bulk import module'), { statusCode: 400 });
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    throw Object.assign(new Error('No rows provided to import'), { statusCode: 400 });
  }

  return withShopRls(shopId, async (client) => {
    const resolvedFirmId = await resolveFirmId(client, shopId, firmId);
    const activeFy = await resolveActiveFinancialYear(client, shopId);
    const snap = await getCatalogSnapshot(client, shopId, resolvedFirmId);

    const mapped = rows.map((r) => mapRawRow(r.raw || r.normalized || r));
    const validated = await validateRowsForModule(client, shopId, snap, upper, mapped, { allowNewMasters });

    const createdIds = [];
    const bulkDeltas = [];
    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const errorRows = [];

    for (const item of validated) {
      if (item.status === 'ERROR') {
        errorRows.push(item);
        continue;
      }
      if (item.status === 'DUPLICATE') {
        if (duplicateStrategy === 'SKIP') {
          skippedCount += 1;
          continue;
        }
        // UPDATE_EMPTY / OVERWRITE supported for SUPPLIERS & CUSTOMERS
        if (upper === 'SUPPLIERS' && item.existing_id) {
          const n = item.normalized;
          await client.query(
            `UPDATE suppliers
             SET gstin = COALESCE(NULLIF($1, ''), gstin),
                 msme_udyam_no = COALESCE(NULLIF($2, ''), msme_udyam_no),
                 bank_name = COALESCE(NULLIF($3, ''), bank_name),
                 account_no = COALESCE(NULLIF($4, ''), account_no),
                 ifsc_code = COALESCE(NULLIF($5, ''), ifsc_code),
                 upi_id = COALESCE(NULLIF($6, ''), upi_id),
                 updated_at = NOW()
             WHERE id = $7 AND shop_id = $8`,
            [n.gstin, n.msme_udyam_no, n.bank_name, n.account_no, n.ifsc_code, n.upi_id, item.existing_id, shopId]
          );
          updatedCount += 1;
          continue;
        }
        if (upper === 'CUSTOMERS' && item.existing_id) {
          const n = item.normalized;
          await client.query(
            `UPDATE customers
             SET address = ${duplicateStrategy === 'OVERWRITE' ? '$1' : 'COALESCE(address, $1)'},
                 city = ${duplicateStrategy === 'OVERWRITE' ? '$2' : 'COALESCE(city, $2)'},
                 gstin = ${duplicateStrategy === 'OVERWRITE' ? '$3' : 'COALESCE(gstin, $3)'},
                 updated_at = NOW()
             WHERE id = $4 AND shop_id = $5`,
            [n.address, n.city, n.gstin, item.existing_id, shopId]
          );
          updatedCount += 1;
          continue;
        }
        if (upper === 'SPARE_PARTS' && item.existing_id) {
          const n = item.normalized;
          await client.query(
            `UPDATE spare_parts
             SET name = ${duplicateStrategy === 'OVERWRITE' ? '$1' : 'COALESCE(NULLIF(name, \'\'), $1)'},
                 category = ${duplicateStrategy === 'OVERWRITE' ? '$2' : 'COALESCE(category, $2)'},
                 hsn_code = ${duplicateStrategy === 'OVERWRITE' ? '$3' : 'COALESCE(hsn_code, $3)'},
                 gst_rate = ${duplicateStrategy === 'OVERWRITE' ? '$4' : 'COALESCE(gst_rate, $4)'},
                 mrp = ${duplicateStrategy === 'OVERWRITE' ? '$5' : 'COALESCE(NULLIF(mrp, 0), $5)'},
                 purchase_price = ${duplicateStrategy === 'OVERWRITE' ? '$6' : 'COALESCE(NULLIF(purchase_price, 0), $6)'},
                 selling_price = ${duplicateStrategy === 'OVERWRITE' ? '$7' : 'COALESCE(NULLIF(selling_price, 0), $7)'},
                 alias = ${duplicateStrategy === 'OVERWRITE' ? '$8' : 'COALESCE(alias, $8)'},
                 reorder_level = ${duplicateStrategy === 'OVERWRITE' ? '$9' : 'COALESCE(reorder_level, $9)'},
                 stock_qty = stock_qty + $10,
                 updated_at = NOW()
             WHERE id = $11 AND shop_id = $12`,
            [
              n.name,
              n.category,
              n.hsn_code,
              n.gst_rate,
              n.mrp,
              n.purchase_price,
              n.selling_price,
              n.alias,
              n.reorder_level,
              n.qty,
              item.existing_id,
              shopId,
            ]
          );
          if (n.qty > 0) {
            await client.query(
              `INSERT INTO spare_part_movements (
                 id, movement_uuid, shop_id, spare_part_id, delta_qty, movement_type, reason, actor_role
               ) VALUES ($1,$2,$3,$4,$5,'PURCHASE_IN','Bulk Excel import stock-in',$6)
               ON CONFLICT (movement_uuid) DO NOTHING`,
              [
                crypto.randomUUID(),
                `bulk:${upper}:${item.existing_id}:${item.row_index}:${Date.now()}`,
                shopId,
                item.existing_id,
                n.qty,
                'OWNER',
              ]
            );
          }
          updatedCount += 1;
          continue;
        }
        skippedCount += 1;
        continue;
      }

      // Insert VALID row
      const n = item.normalized;
      if (upper === 'SUPPLIERS') {
        const supId = crypto.randomUUID();
        const bankJson = {
          bank_name: n.bank_name,
          account_holder: n.supplier_name,
          account_no: n.account_no,
          ifsc_code: n.ifsc_code,
          upi_id: n.upi_id,
        };
        await client.query(
          `INSERT INTO suppliers (
             id, shop_id, name, supplier_name, branch_name, supplier_type,
             gstin, pan, msme_udyam_no, state, city, phone, mobile, address, credit_days,
             bank_name, account_no, ifsc_code, upi_id, bank_details_json,
             opening_balance, current_balance, is_active
           )
           VALUES (
             $1, $2, $3, $3, $4, 'Distributor',
             $5, $6, $7, $8, $9, $10, $10, $11, $12,
             $13, $14, $15, $16, $17::jsonb,
             $18, $18, TRUE
           )`,
          [
            supId, shopId, n.supplier_name, n.branch_name,
            n.gstin, n.gstin.slice(2, 12), n.msme_udyam_no, n.state, n.city, n.mobile, n.address, n.credit_days,
            n.bank_name, n.account_no, n.ifsc_code, n.upi_id, JSON.stringify(bankJson),
            n.opening_balance.toFixed(2),
          ]
        );
        createdIds.push({ table: 'suppliers', id: supId });
        insertedCount += 1;
      } else if (upper === 'MASTERS') {
        // Resolve or create Brand & Category if allowNewMasters
        let brandRow = snap.brands.find((b) => b.name.toLowerCase() === n.brand.toLowerCase());
        if (!brandRow && allowNewMasters) {
          let compId = snap.brands[0]?.company_id;
          if (!compId) {
            compId = crypto.randomUUID();
            await client.query(`INSERT INTO companies (id, shop_id, name, is_active) VALUES ($1, $2, $3, TRUE)`, [compId, shopId, n.brand]);
          }
          const bId = crypto.randomUUID();
          await client.query(`INSERT INTO brands (id, shop_id, company_id, name, is_active) VALUES ($1, $2, $3, $4, TRUE)`, [bId, shopId, compId, n.brand]);
          brandRow = { id: bId, name: n.brand, company_id: compId };
          snap.brands.push(brandRow);
        }
        const catSource = snap.rawCategories || snap.categories;
        let catRow = catSource.find((c) => c.name.toLowerCase() === n.category.toLowerCase());
        if (!catRow && allowNewMasters) {
          const cId = crypto.randomUUID();
          await client.query(
            `INSERT INTO categories (id, shop_id, name, is_e_cycle_category, is_active) VALUES ($1, $2, $3, $4, TRUE)`,
            [cId, shopId, n.category, Boolean(n.is_electric)]
          );
          catRow = { id: cId, name: n.category };
          snap.categories.push(catRow);
        }
        const modelId = crypto.randomUUID();
        await client.query(
          `INSERT INTO cycle_models (id, shop_id, brand_id, category_id, name, hsn_code, gst_rate, variant_size, is_e_cycle, is_electric, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, TRUE)`,
          [modelId, shopId, brandRow.id, catRow.id, n.model_name, n.hsn_code, n.gst_rate, n.size, Boolean(n.is_electric)]
        );
        const varId = crypto.randomUUID();
        const sku = `${n.brand.slice(0, 3).toUpperCase()}-${n.model_name.replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase()}-${n.size}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        await client.query(
          `INSERT INTO cycle_variants (id, shop_id, model_id, sku, sku_code, wheel_size, size, color, battery_spec, mrp, default_selling_price, default_gst_rate, is_active)
           VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $8, $9, $10, TRUE)`,
          [varId, shopId, modelId, sku, n.size, n.color, n.battery_spec || null, n.mrp, n.wholesale_price || n.mrp, n.gst_rate]
        );
        createdIds.push({ table: 'cycle_variants', id: varId }, { table: 'cycle_models', id: modelId });
        insertedCount += 1;
      } else if (upper === 'STOCK') {
        if (n.entry_type === 'BULK') {
          await client.query(
            `UPDATE cycle_variants SET bulk_qty = COALESCE(bulk_qty, 0) + $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [n.quantity, n.variant_id, shopId]
          );
          bulkDeltas.push({ variant_id: n.variant_id, delta: n.quantity });
          insertedCount += n.quantity;
        } else {
          const unitId = crypto.randomUUID();
          await client.query(
            `INSERT INTO cycle_units (
               id, shop_id, firm_id, supplier_id, variant_id, frame_number, hsn_code,
               battery_no, battery_serial, motor_no, motor_serial, charger_no, charger_serial, controller_no,
               purchase_price, gst_amount, transport_cost, fitting_cost, lock_bell_cost, accessories_cost,
               selling_price, mrp, status, sync_status
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $9, $10, $10, $11, $12, $13, $14, $15, $16, $16, $17, $18, 'AVAILABLE', 'PENDING')`,
            [
              unitId,
              shopId,
              resolvedFirmId,
              n.supplier_id,
              n.variant_id,
              n.frame_number,
              n.hsn_code || '87120010',
              n.battery_no || null,
              n.motor_no || null,
              n.charger_no || null,
              n.controller_no || null,
              n.purchase_rate,
              n.gst_amount || 0,
              n.transport_cost || 0,
              n.fitting_cost || 0,
              n.lock_bell_cost || 0,
              n.selling_price || n.mrp || n.purchase_rate,
              n.mrp || n.selling_price || n.purchase_rate,
            ]
          );
          createdIds.push({ table: 'cycle_units', id: unitId });
          insertedCount += 1;
        }
      } else if (upper === 'CUSTOMERS') {
        const custId = crypto.randomUUID();
        await client.query(
          `INSERT INTO customers (
             id, shop_id, name, full_name, phone, mobile, address, city, village_city, state, gstin,
             opening_balance, current_balance, is_active
           )
           VALUES ($1, $2, $3, $3, $4, $4, $5, $6, $6, $7, $8, $9, $9, TRUE)`,
          [
            custId,
            shopId,
            n.customer_name,
            n.mobile,
            n.address,
            n.city,
            n.state,
            n.gstin,
            n.opening_balance.toFixed(2),
          ]
        );
        createdIds.push({ table: 'customers', id: custId });
        insertedCount += 1;
      } else if (upper === 'SPARE_PARTS') {
        const partId = crypto.randomUUID();
        await client.query(
          `INSERT INTO spare_parts (
             id, shop_id, sku, name, alias, unit_code, pack_qty, allow_pair_split,
             category, hsn_code, gst_rate, mrp, purchase_price, selling_price, reorder_level, stock_qty
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [
            partId,
            shopId,
            n.sku,
            n.name,
            n.alias,
            n.unit_code,
            n.pack_qty,
            n.allow_pair_split,
            n.category,
            n.hsn_code,
            n.gst_rate,
            n.mrp,
            n.purchase_price,
            n.selling_price,
            n.reorder_level,
            n.qty,
          ]
        );
        if (n.qty > 0) {
          await client.query(
            `INSERT INTO spare_part_movements (
               id, movement_uuid, shop_id, spare_part_id, delta_qty, movement_type, reason, actor_role
             ) VALUES ($1,$2,$3,$4,$5,'PURCHASE_IN','Bulk Excel import opening stock',$6)
             ON CONFLICT (movement_uuid) DO NOTHING`,
            [
              crypto.randomUUID(),
              `bulk:${upper}:${partId}:${item.row_index}`,
              shopId,
              partId,
              n.qty,
              'OWNER',
            ]
          );
        }
        createdIds.push({ table: 'spare_parts', id: partId });
        insertedCount += 1;
      }
    }

    const batchId = crypto.randomUUID();
    await client.query(
      `INSERT INTO import_batches (
         id, shop_id, firm_id, financial_year_id, module, template_version,
         total_rows, inserted_count, updated_count, skipped_count, error_count,
         created_ids, bulk_deltas, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14)`,
      [
        batchId,
        shopId,
        resolvedFirmId,
        activeFy?.id || null,
        upper,
        templateVersion,
        validated.length,
        insertedCount,
        updatedCount,
        skippedCount,
        errorRows.length,
        JSON.stringify(createdIds),
        JSON.stringify(bulkDeltas),
        userId,
      ]
    );

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'BULK_IMPORT',
      actionType: `${upper}_IMPORTED`,
      recordId: batchId,
      newValue: { insertedCount, updatedCount, skippedCount, errorCount: errorRows.length },
    });

    return {
      batch_id: batchId,
      module: upper,
      inserted_count: insertedCount,
      updated_count: updatedCount,
      skipped_count: skippedCount,
      error_count: errorRows.length,
      error_rows: errorRows,
    };
  });
}

async function generateErrorRowsWorkbook(moduleName, errorRows = []) {
  const upper = String(moduleName || '').toUpperCase();
  const cols = getModuleColumns(upper);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Import_Data', { views: [{ state: 'frozen', ySplit: 1 }] });

  const allCols = [...cols, { key: 'validation_error', header: 'Validation_Error', required: false, width: 42 }];
  ws.columns = allCols.map((c) => ({ header: c.header, key: c.key, width: c.width }));
  const hRow = ws.getRow(1);
  allCols.forEach((c, idx) => {
    const cell = hRow.getCell(idx + 1);
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: c.key === 'validation_error' ? 'FF991B1B' : c.required ? 'FFDC2626' : 'FF475569' },
    };
  });

  for (const r of errorRows) {
    const src = r.raw || r.normalized || r;
    const rowObj = {};
    for (const c of cols) {
      rowObj[c.key] = sanitizeFormulaCell(src[c.key] ?? src[c.header] ?? '');
    }
    rowObj.validation_error = sanitizeFormulaCell(Array.isArray(r.errors) ? r.errors.join('; ') : r.validation_error || '');
    ws.addRow(rowObj);
  }
  return wb;
}

async function undoImportBatch(shopId, userId, batchId) {
  return withShopRls(shopId, async (client) => {
    const bRes = await client.query(
      `SELECT * FROM import_batches WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [batchId, shopId]
    );
    if (bRes.rows.length === 0) {
      throw Object.assign(new Error('Import batch not found'), { statusCode: 404 });
    }
    const batch = bRes.rows[0];
    if (batch.undone) {
      throw Object.assign(new Error('This import batch has already been undone'), { statusCode: 400 });
    }

    const createdIds = Array.isArray(batch.created_ids) ? batch.created_ids : [];
    const bulkDeltas = Array.isArray(batch.bulk_deltas) ? batch.bulk_deltas : [];

    // Reference lock checks
    const unitIds = createdIds.filter((x) => x.table === 'cycle_units').map((x) => x.id);
    if (unitIds.length > 0) {
      const refCheck = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM sales_items WHERE shop_id = $1 AND cycle_unit_id = ANY($2::uuid[])`,
        [shopId, unitIds]
      );
      if (refCheck.rows[0].cnt > 0) {
        throw Object.assign(
          new Error('Cannot undo: one or more imported cycle units are already referenced by sales invoices.'),
          { statusCode: 409 }
        );
      }
    }
    const custIds = createdIds.filter((x) => x.table === 'customers').map((x) => x.id);
    if (custIds.length > 0) {
      const refCheck = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM sales_invoices WHERE shop_id = $1 AND customer_id = ANY($2::uuid[])`,
        [shopId, custIds]
      );
      if (refCheck.rows[0].cnt > 0) {
        throw Object.assign(
          new Error('Cannot undo: one or more imported customers already have sales invoices.'),
          { statusCode: 409 }
        );
      }
    }
    const supIds = createdIds.filter((x) => x.table === 'suppliers').map((x) => x.id);
    if (supIds.length > 0) {
      const refCheck = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM purchases WHERE shop_id = $1 AND supplier_id = ANY($2::uuid[])`,
        [shopId, supIds]
      );
      if (refCheck.rows[0].cnt > 0) {
        throw Object.assign(
          new Error('Cannot undo: one or more imported suppliers already have purchase bills.'),
          { statusCode: 409 }
        );
      }
    }

    // Reverse bulk_qty deltas
    for (const bd of bulkDeltas) {
      await client.query(
        `UPDATE cycle_variants SET bulk_qty = GREATEST(0, COALESCE(bulk_qty, 0) - $1), updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
        [bd.delta, bd.variant_id, shopId]
      );
    }

    // Delete created records in safe order
    for (const item of createdIds) {
      if (['cycle_units', 'cycle_variants', 'cycle_models', 'suppliers', 'customers', 'spare_parts'].includes(item.table)) {
        await client.query(`DELETE FROM ${item.table} WHERE id = $1 AND shop_id = $2`, [item.id, shopId]);
      }
    }

    await client.query(
      `UPDATE import_batches SET undone = TRUE, undone_at = NOW() WHERE id = $1 AND shop_id = $2`,
      [batchId, shopId]
    );

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'BULK_IMPORT',
      actionType: `${batch.module}_UNDONE`,
      recordId: batchId,
      newValue: { deleted_records: createdIds.length, reversed_bulk_deltas: bulkDeltas.length },
    });

    return { undone: true, batch_id: batchId, deleted_records: createdIds.length };
  });
}

module.exports = {
  VALID_MODULES,
  sanitizeFormulaCell,
  getBulkImportMeta,
  generateTemplateWorkbook,
  previewBulkImport,
  commitBulkImport,
  generateErrorRowsWorkbook,
  undoImportBatch,
};
