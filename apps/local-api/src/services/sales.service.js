const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const { getExistingTables, columnExists, getUserAccessContext } = require('../utils/schemaHelpers');
const { normalizeTemplatePayload, hydrateTemplateRow } = require('../utils/invoiceTemplateConfig');
const { resolveActiveFinancialYear } = require('./financialYears.service');

function toNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function normalizeState(s) {
  return String(s || '').trim().toLowerCase();
}

async function resolveFirmContext(client, shopId, preferredFirmId) {
  const res = await client.query(
    `SELECT f.id, f.legal_name, f.gst_registration_type, f.gstin, f.state
     FROM shop_firm_map sfm
     JOIN firms f ON f.id = sfm.firm_id
     WHERE sfm.shop_id = $1
     ORDER BY (f.id = $2) DESC, sfm.is_default DESC, f.created_at ASC
     LIMIT 1`,
    [shopId, preferredFirmId || null]
  );
  return res.rows[0] || null;
}

async function generateNextSequenceNo(client, shopId, type, dateInput) {
  const dateStr =
    dateInput && /^\d{4}-\d{2}-\d{2}$/.test(String(dateInput).trim())
      ? String(dateInput).trim()
      : new Date().toISOString().slice(0, 10);
  const compact = dateStr.replace(/-/g, '');
  const upperType = String(type || 'RETAIL').toUpperCase();

  let prefixes = {};
  try {
    const ssRes = await client.query(
      `SELECT billing_config_json->'prefixes' AS prefixes FROM shop_settings WHERE shop_id = $1 LIMIT 1`,
      [shopId]
    );
    prefixes = ssRes.rows[0]?.prefixes || {};
  } catch {
    prefixes = {};
  }

  let firmPrefixes = {};
  try {
    const fRes = await client.query(
      `SELECT f.invoice_prefix_retail, f.invoice_prefix_wholesale
       FROM firms f
       JOIN shop_firm_map sfm ON sfm.firm_id = f.id
       WHERE sfm.shop_id = $1
       ORDER BY sfm.is_default DESC, f.created_at ASC LIMIT 1`,
      [shopId]
    );
    firmPrefixes = fRes.rows[0] || {};
  } catch {
    firmPrefixes = {};
  }

  if (upperType === 'QUOTATION') {
    const rawPrefix = String(prefixes.quotation || 'QUO-').trim() || 'QUO-';
    const basePrefix = rawPrefix.endsWith('-') ? rawPrefix : `${rawPrefix}-`;
    const prefix = `${basePrefix}${compact}-`;
    const r = await client.query(
      `SELECT quotation_no FROM quotations
       WHERE shop_id = $1 AND quotation_no LIKE $2
       ORDER BY quotation_no DESC LIMIT 1`,
      [shopId, `${prefix}%`]
    );
    let seq = 1;
    if (r.rows.length > 0) {
      const parsed = parseInt(String(r.rows[0].quotation_no).slice(prefix.length), 10);
      if (Number.isFinite(parsed) && parsed >= 1) seq = parsed + 1;
    }
    return `${prefix}${String(seq).padStart(3, '0')}`;
  }

  const fyRes = await client.query(
    `SELECT id, code FROM financial_years WHERE shop_id = $1 AND is_active = TRUE LIMIT 1`,
    [shopId]
  );
  let fyCode = fyRes.rows[0]?.code;
  if (!fyCode) {
    const istDate = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    const [yStr, mStr] = istDate.split('-');
    const y = Number(yStr);
    const startY = Number(mStr) >= 4 ? y : y - 1;
    fyCode = `${String(startY).slice(-2)}-${String(startY + 1).slice(-2)}`;
  }

  const rawDocPrefix =
    upperType === 'WHOLESALE'
      ? String(prefixes.wholesale || firmPrefixes.invoice_prefix_wholesale || 'WHL').trim()
      : String(prefixes.retail || firmPrefixes.invoice_prefix_retail || 'RET').trim();
  const cleanCode = (rawDocPrefix || (upperType === 'WHOLESALE' ? 'WHL' : 'RET')).replace(/[-/]+$/, '');
  const useDash = !['RET', 'WHL', 'WHO'].includes(cleanCode.toUpperCase());
  const prefix = useDash ? `${cleanCode}-${fyCode}-` : `${cleanCode}/${fyCode}/`;
  const r = await client.query(
    `SELECT invoice_no FROM sales_invoices
     WHERE shop_id = $1 AND invoice_no LIKE $2
     ORDER BY invoice_no DESC LIMIT 1`,
    [shopId, `${prefix}%`]
  );
  let seq = 1;
  if (r.rows.length > 0) {
    const parsed = parseInt(String(r.rows[0].invoice_no).slice(prefix.length), 10);
    if (Number.isFinite(parsed) && parsed >= 1) seq = parsed + 1;
  }
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

async function getOrCreateAccount(client, { shopId, firmId, accountType, preferredAccountId = null }) {
  if (preferredAccountId) {
    const check = await client.query(
      `SELECT id, current_balance FROM accounts WHERE id = $1 AND shop_id = $2 AND is_active = TRUE LIMIT 1`,
      [preferredAccountId, shopId]
    );
    if (check.rows.length > 0) return check.rows[0];
  }

  const existing = await client.query(
    `SELECT id, current_balance FROM accounts
     WHERE shop_id = $1 AND firm_id = $2 AND account_type = $3 AND is_active = TRUE
     ORDER BY created_at ASC LIMIT 1`,
    [shopId, firmId, accountType]
  );
  if (existing.rows.length > 0) return existing.rows[0];

  const defaultName =
    accountType === 'UPI'
      ? 'Shop UPI QR'
      : accountType === 'BANK'
      ? 'Main Bank Account'
      : accountType === 'CARD'
      ? 'POS Card Terminal'
      : 'Main Cash Counter';

  const id = crypto.randomUUID();
  const ins = await client.query(
    `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance)
     VALUES ($1, $2, $3, $4, $4, $5, 0, 0)
     ON CONFLICT (shop_id, firm_id, name) DO UPDATE SET is_active = TRUE
     RETURNING id, current_balance`,
    [id, shopId, firmId, defaultName, accountType]
  );
  return ins.rows[0];
}

function calculateSalesTotals({
  lineItems,
  billingMode = 'GST',
  intraState = true,
  discountType = 'FLAT',
  discountValue = 0,
  additionalCharges = 0,
  roundOff = 0,
  advanceAdjusted = 0,
  splitPayments = {},
}) {
  if (!Array.isArray(lineItems) || lineItems.length === 0) {
    const err = new Error('At least one cycle unit with a valid frame number is required');
    err.statusCode = 400;
    throw err;
  }

  const cleanMode = ['GST', 'COMPOSITION', 'NON_GST'].includes(String(billingMode).toUpperCase())
    ? String(billingMode).toUpperCase()
    : 'GST';

  let subtotal = 0;
  let itemDiscountsTotal = 0;
  let rawItemGst = 0;

  const computedItems = lineItems.map((it) => {
    const qty = Math.max(1, parseInt(it.qty ?? it.quantity ?? 1, 10) || 1);
    const sellingPrice = Math.max(0, toNumber(it.selling_price));
    const itemDiscountPerUnit = Math.min(sellingPrice, Math.max(0, toNumber(it.item_discount || 0)));
    const lineGross = toNumber(sellingPrice * qty);
    const itemDiscount = toNumber(itemDiscountPerUnit * qty);
    const netPrice = toNumber(lineGross - itemDiscount);
    const gstRate = cleanMode === 'GST' ? Math.max(0, toNumber(it.gst_rate ?? 5)) : 0;
    const gstAmount = cleanMode === 'GST' ? toNumber((netPrice * gstRate) / 100) : 0;
    const lineTotal = toNumber(netPrice + gstAmount);

    subtotal = toNumber(subtotal + lineGross);
    itemDiscountsTotal = toNumber(itemDiscountsTotal + itemDiscount);
    rawItemGst = toNumber(rawItemGst + gstAmount);

    return {
      ...it,
      qty,
      selling_price: sellingPrice,
      item_discount: itemDiscount,
      net_price: netPrice,
      gst_rate: gstRate,
      gst_amount: gstAmount,
      line_total: lineTotal,
    };
  });

  const netAfterItemDiscounts = toNumber(subtotal - itemDiscountsTotal);
  const cleanDiscType = String(discountType || 'FLAT').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FLAT';
  const rawDiscVal = Math.max(0, toNumber(discountValue || 0));
  const billLevelDiscount =
    cleanDiscType === 'PERCENT'
      ? toNumber((netAfterItemDiscounts * Math.min(100, rawDiscVal)) / 100)
      : Math.min(netAfterItemDiscounts, rawDiscVal);

  const extraCharges = Math.max(0, toNumber(additionalCharges || 0));
  const taxableAmount = toNumber(Math.max(0, netAfterItemDiscounts - billLevelDiscount) + extraCharges);

  const ratio =
    netAfterItemDiscounts > 0 ? Math.max(0, netAfterItemDiscounts - billLevelDiscount) / netAfterItemDiscounts : 1;
  const effectiveGst = cleanMode === 'GST' ? toNumber(rawItemGst * ratio) : 0;

  const cgstAmount = cleanMode === 'GST' && intraState ? toNumber(effectiveGst / 2) : 0;
  const sgstAmount = cleanMode === 'GST' && intraState ? toNumber(effectiveGst - cgstAmount) : 0;
  const igstAmount = cleanMode === 'GST' && !intraState ? effectiveGst : 0;
  const totalTax = toNumber(cgstAmount + sgstAmount + igstAmount);

  const roundOffVal = toNumber(roundOff || 0);
  const grandTotal = toNumber(Math.max(0, taxableAmount + totalTax + roundOffVal));

  const advAdj = Math.min(grandTotal, Math.max(0, toNumber(advanceAdjusted || 0)));
  const cashAmt = Math.max(0, toNumber(splitPayments.cash_amount || 0));
  const upiAmt = Math.max(0, toNumber(splitPayments.upi_amount || 0));
  const bankAmt = Math.max(0, toNumber(splitPayments.bank_amount || 0));
  const cardAmt = Math.max(0, toNumber(splitPayments.card_amount || 0));

  const totalCollectedNow = toNumber(cashAmt + upiAmt + bankAmt + cardAmt);
  const rawTotalSettled = toNumber(advAdj + totalCollectedNow);
  const totalSettled = toNumber(Math.min(grandTotal, rawTotalSettled));
  const balanceAmount = toNumber(Math.max(0, grandTotal - totalSettled));
  const paymentStatus = balanceAmount === 0 && grandTotal > 0 ? 'PAID' : totalSettled > 0 ? 'PARTIAL' : 'UNPAID';

  const totalDiscountCombined = toNumber(itemDiscountsTotal + billLevelDiscount);
  const effectiveDiscountPercent = subtotal > 0 ? toNumber((totalDiscountCombined / subtotal) * 100) : 0;

  return {
    billingMode: cleanMode,
    intraState,
    computedItems,
    subtotal,
    item_discounts_total: itemDiscountsTotal,
    bill_level_discount: billLevelDiscount,
    total_discount: totalDiscountCombined,
    effective_discount_percent: effectiveDiscountPercent,
    discount_type: cleanDiscType,
    discount_value: rawDiscVal,
    additional_charges: extraCharges,
    taxable_amount: taxableAmount,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    igst_amount: igstAmount,
    total_tax: totalTax,
    round_off: roundOffVal,
    grand_total: grandTotal,
    advance_adjusted: advAdj,
    cash_amount: cashAmt,
    upi_amount: upiAmt,
    bank_amount: bankAmt,
    card_amount: cardAmt,
    raw_total_settled: rawTotalSettled,
    paid_amount: totalSettled,
    balance_amount: balanceAmount,
    payment_status: paymentStatus,
  };
}

function applyDefensivePaymentRounding(calc) {
  const rawPaidOver = toNumber(calc.raw_total_settled - calc.grand_total);
  if (rawPaidOver <= 0.01) return;

  const activeModeKeys = ['cash_amount', 'upi_amount', 'bank_amount', 'card_amount'].filter(
    (k) => toNumber(calc[k] || 0) > 0
  );
  const isTinyRounding = rawPaidOver <= 0.50;
  const isSingleFullModeRounding = rawPaidOver <= 1.00 && activeModeKeys.length === 1;

  if (isTinyRounding || isSingleFullModeRounding) {
    let remaining = rawPaidOver;
    for (const key of activeModeKeys) {
      if (remaining <= 0) break;
      const cur = toNumber(calc[key] || 0);
      const deduct = Math.min(cur, remaining);
      calc[key] = toNumber(cur - deduct);
      remaining = toNumber(remaining - deduct);
    }
    calc.raw_total_settled = calc.grand_total;
    calc.paid_amount = calc.grand_total;
    calc.balance_amount = 0;
    calc.payment_status = calc.grand_total > 0 ? 'PAID' : 'UNPAID';
    return;
  }

  const appliedRates = Array.from(
    new Set((calc.computedItems || []).map((it) => `${it.gst_rate}%`))
  ).join(', ');
  const err = new Error(
    `Total paid amount (₹${calc.raw_total_settled.toFixed(2)}) cannot exceed Grand Total (₹${calc.grand_total.toFixed(2)}). Expected GST rate(s): ${appliedRates || '0%'}.`
  );
  err.statusCode = 400;
  throw err;
}

async function getNextNumber({ shopId, firmId = null, type = 'RETAIL', date = null }) {
  return withShopRls(shopId, async (client) => {
    const [nextNo, shopRes, firm, accRes] = await Promise.all([
      generateNextSequenceNo(client, shopId, type, date),
      client.query(`SELECT state, state_code, gst_status FROM shops WHERE id = $1 LIMIT 1`, [shopId]),
      resolveFirmContext(client, shopId, firmId),
      client.query(
        `SELECT id, name, account_type, current_balance
         FROM accounts
         WHERE shop_id = $1 AND is_active = TRUE
         ORDER BY (account_type = 'CASH') DESC, name ASC`,
        [shopId]
      ),
    ]);

    const gstReg = firm?.gst_registration_type || 'REGULAR';
    const defaultBillingMode =
      gstReg === 'COMPOSITION' ? 'COMPOSITION' : gstReg === 'NON_GST' ? 'NON_GST' : 'GST';

    return {
      next_number: nextNo,
      type: String(type || 'RETAIL').toUpperCase(),
      shop_state: shopRes.rows[0]?.state || 'Maharashtra',
      default_billing_mode: defaultBillingMode,
      firm,
      accounts: accRes.rows,
    };
  });
}

async function searchAvailableUnits({ shopId, firmId = null, userId, q = '' }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canSeeCost = access.canViewPurchasePrice || access.isOwner;
    let cleanQ = String(q || '').trim();
    if (/^CP\|/i.test(cleanQ)) {
      const parts = cleanQ.split('|');
      if (parts.length >= 3) {
        cleanQ = parts.slice(2).join('|').trim();
      }
    }
    const params = [shopId];
    let filterClause = '';
    let exactFrame = '';

    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      params.push(cleanQ.toUpperCase());
      filterClause = `AND (
        cu.frame_number ILIKE $2
        OR COALESCE(cu.battery_no, '') ILIKE $2
        OR COALESCE(cu.motor_no, '') ILIKE $2
        OR cm.name ILIKE $2
        OR b.name ILIKE $2
        OR COALESCE(cv.sku_code, cv.sku, '') ILIKE $2
      )`;
      exactFrame = '$3';
    } else {
      params.push('');
      exactFrame = '$2';
    }

    const firmParamIdx = params.length + 1;
    params.push(firmId || null);
    const res = await client.query(
      `SELECT cu.id, cu.variant_id, cu.frame_number, cu.battery_no, cu.charger_no, cu.motor_no,
              cu.selling_price, cu.mrp, cu.purchase_price, cu.landing_cost, cu.status,
              COALESCE(cv.sku_code, cv.sku) AS sku,
              COALESCE(cv.size, cv.wheel_size) AS size,
              cv.color,
              COALESCE(cv.default_selling_price, cv.mrp) AS default_selling_price,
              cv.default_gst_rate,
              cm.id AS model_id, cm.name AS model_name,
              COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric,
              cm.hsn_code,
              COALESCE(cm.gst_rate, cv.default_gst_rate, 5.00) AS gst_rate,
              COALESCE(cm.warranty_months, 12) AS warranty_months,
              b.name AS brand_name,
              c.name AS category_name
       FROM cycle_units cu
       LEFT JOIN cycle_variants cv ON cv.id = cu.variant_id
       LEFT JOIN cycle_models cm ON cm.id = cv.model_id
       LEFT JOIN brands b ON b.id = cm.brand_id
       LEFT JOIN categories c ON c.id = cm.category_id
       WHERE cu.shop_id = $1 AND ($${firmParamIdx}::uuid IS NULL OR cu.firm_id = $${firmParamIdx}::uuid) AND UPPER(COALESCE(cu.status, 'AVAILABLE')) IN ('AVAILABLE', 'IN_STOCK') ${filterClause}
       ORDER BY CASE WHEN UPPER(cu.frame_number) = ${exactFrame} THEN 0 ELSE 1 END,
                cu.created_at DESC
       LIMIT 200`,
      params
    );

    return {
      units: res.rows.map((u) => ({
        ...u,
        selling_price: toNumber(u.selling_price || u.default_selling_price || u.mrp),
        mrp: toNumber(u.mrp),
        purchase_price: canSeeCost ? toNumber(u.purchase_price) : null,
        landing_cost: canSeeCost ? toNumber(u.landing_cost) : null,
      })),
    };
  });
}

async function searchCustomersQuick({ shopId, q = '' }) {
  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const codeExpr = hasCustCode ? 'customer_code' : 'NULL::varchar AS customer_code';
    const fullNameExpr = hasCustCode ? 'COALESCE(full_name, name)' : 'name';
    const mobileExpr = hasCustCode ? 'COALESCE(mobile, phone)' : 'phone';
    const balExpr = hasCustCode ? 'COALESCE(current_balance, 0)' : '0';
    const advExpr = hasCustCode ? 'COALESCE(advance_balance, 0)' : '0';

    const cleanQ = String(q || '').trim();
    const params = [shopId];
    let filterClause = '';
    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      filterClause = `AND (
        name ILIKE $2
        OR phone ILIKE $2
        ${hasCustCode ? 'OR COALESCE(full_name, \'\') ILIKE $2 OR COALESCE(mobile, \'\') ILIKE $2 OR COALESCE(customer_code, \'\') ILIKE $2' : ''}
      )`;
    }

    const res = await client.query(
      `SELECT id, ${codeExpr}, ${fullNameExpr} AS full_name, ${mobileExpr} AS mobile,
              city, state, gstin, ${balExpr} AS current_balance, ${advExpr} AS advance_balance
       FROM customers
       WHERE shop_id = $1 ${hasCustCode ? 'AND COALESCE(is_active, TRUE) = TRUE' : ''} ${filterClause}
       ORDER BY created_at DESC
       LIMIT 25`,
      params
    );
    return { customers: res.rows };
  });
}

async function resolveOrCreateCustomer(client, { shopId, firmId, customerId, newCustomer, isWalkin }) {
  const hasCustCode = await columnExists(client, 'customers', 'customer_code');

  if (customerId) {
    const res = await client.query(
      `SELECT * FROM customers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [customerId, shopId]
    );
    if (res.rows.length === 0) {
      const err = new Error('Selected customer not found');
      err.statusCode = 404;
      throw err;
    }
    return res.rows[0];
  }

  if (newCustomer && (newCustomer.mobile || newCustomer.phone)) {
    const cleanPhone = String(newCustomer.mobile || newCustomer.phone).trim();
    const cleanName = String(newCustomer.full_name || newCustomer.name || '').trim() || `Customer (${cleanPhone})`;
    const cleanCity = String(newCustomer.village_city || newCustomer.city || '').trim() || null;
    const cleanState = String(newCustomer.state || 'Maharashtra').trim();

    const existing = await client.query(
      `SELECT * FROM customers WHERE shop_id = $1 AND phone = $2 LIMIT 1`,
      [shopId, cleanPhone]
    );
    if (existing.rows.length > 0) return existing.rows[0];

    const cntRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM customers WHERE shop_id = $1`, [shopId]);
    const nextCode = `CUS-${String((cntRes.rows[0]?.cnt || 0) + 1).padStart(6, '0')}`;
    const newId = crypto.randomUUID();

    const insQuery = hasCustCode
      ? `INSERT INTO customers (
           id, shop_id, firm_id, customer_code, name, full_name, phone, mobile, whatsapp_no,
           city, village_city, state, gstin, address, is_walkin, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $5, $6, $6, $6, $7, $7, $8, $9, $10, FALSE, TRUE)
         RETURNING *`
      : `INSERT INTO customers (id, shop_id, name, phone, city, state, gstin, address)
         VALUES ($1, $2, $5, $6, $7, $8, $9, $10)
         RETURNING *`;

    const insParams = hasCustCode
      ? [
          newId,
          shopId,
          firmId,
          nextCode,
          cleanName,
          cleanPhone,
          cleanCity,
          cleanState,
          newCustomer.gstin ? String(newCustomer.gstin).trim().toUpperCase() : null,
          newCustomer.address ? String(newCustomer.address).trim() : null,
        ]
      : [
          newId,
          shopId,
          cleanName,
          cleanPhone,
          cleanCity,
          cleanState,
          newCustomer.gstin ? String(newCustomer.gstin).trim().toUpperCase() : null,
          newCustomer.address ? String(newCustomer.address).trim() : null,
        ];

    const created = await client.query(insQuery, insParams);
    return created.rows[0];
  }

  if (isWalkin || (!customerId && !newCustomer)) {
    const existingWalkin = await client.query(
      `SELECT * FROM customers WHERE shop_id = $1 AND phone = '0000000000' LIMIT 1`,
      [shopId]
    );
    if (existingWalkin.rows.length > 0) return existingWalkin.rows[0];

    const walkinId = crypto.randomUUID();
    const walkinRes = await client.query(
      hasCustCode
        ? `INSERT INTO customers (id, shop_id, firm_id, customer_code, name, full_name, phone, mobile, state, is_walkin, is_active)
           VALUES ($1, $2, $3, 'CUS-000000', 'Walk-in Customer', 'Walk-in Customer', '0000000000', '0000000000', 'Maharashtra', TRUE, TRUE)
           RETURNING *`
        : `INSERT INTO customers (id, shop_id, name, phone, state)
           VALUES ($1, $2, 'Walk-in Customer', '0000000000', 'Maharashtra')
           RETURNING *`,
      hasCustCode ? [walkinId, shopId, firmId] : [walkinId, shopId]
    );
    return walkinRes.rows[0];
  }

  const fallbackWalkin = await client.query(
    `SELECT * FROM customers WHERE shop_id = $1 AND phone = '0000000000' LIMIT 1`,
    [shopId]
  );
  if (fallbackWalkin.rows.length > 0) return fallbackWalkin.rows[0];
  const err = new Error('Customer details are required');
  err.statusCode = 400;
  throw err;
}

async function resolveOrCreateManualCycleUnit(client, { shopId, firmId, item }) {
  const rawFrame = String(item.frame_number || '').trim().toUpperCase();
  if (rawFrame) {
    const existing = await client.query(
      `SELECT cu.id, cu.variant_id, cu.frame_number, cu.battery_no, cu.charger_no, cu.motor_no,
              cu.status, cu.landing_cost, cu.selling_price, cu.mrp,
              cm.hsn_code, COALESCE(cm.gst_rate, cv.default_gst_rate, 5.00) AS default_gst_rate,
              COALESCE(cm.warranty_months, 12) AS warranty_months,
              COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric
       FROM cycle_units cu
       JOIN cycle_variants cv ON cv.id = cu.variant_id
       JOIN cycle_models cm ON cm.id = cv.model_id
       WHERE UPPER(cu.frame_number) = $1 AND cu.shop_id = $2
       FOR UPDATE OF cu`,
      [rawFrame, shopId]
    );
    if (existing.rows.length > 0) {
      const unit = existing.rows[0];
      if (unit.status !== 'AVAILABLE') {
        const err = new Error(`Frame number ${unit.frame_number} is already sold or unavailable (${unit.status})`);
        err.statusCode = 409;
        throw err;
      }
      return unit;
    }
  }

  const isElectric = Boolean(item.is_electric);
  const categoryName = isElectric ? 'E-Cycles' : 'Bicycles';
  const catRes = await client.query(
    `INSERT INTO categories (id, shop_id, name, is_e_cycle_category, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (shop_id, name) DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [crypto.randomUUID(), shopId, categoryName, isElectric]
  );
  const categoryId = catRes.rows[0].id;

  const brandName = String(item.brand_name || 'General Cycles').trim().slice(0, 140) || 'General Cycles';
  const compRes = await client.query(
    `INSERT INTO companies (id, shop_id, name, is_active)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (shop_id, name) DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [crypto.randomUUID(), shopId, brandName]
  );
  const companyId = compRes.rows[0].id;

  const brandRes = await client.query(
    `INSERT INTO brands (id, shop_id, company_id, name, is_active)
     VALUES ($1, $2, $3, $4, TRUE)
     ON CONFLICT (shop_id, company_id, name) DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [crypto.randomUUID(), shopId, companyId, brandName]
  );
  const brandId = brandRes.rows[0].id;

  const modelName = String(item.model_name || 'Complete Cycle').trim().slice(0, 140) || 'Complete Cycle';
  const hsnCode = String(item.hsn_code || (isElectric ? '87116010' : '87120010')).trim();
  const gstRate = Math.max(0, toNumber(item.gst_rate ?? 5));
  const sellingPrice = Math.max(0, toNumber(item.selling_price ?? 0));

  const modelRes = await client.query(
    `INSERT INTO cycle_models (
       id, shop_id, category_id, brand_id, company_id, name,
       is_e_cycle, is_electric, hsn_code, unit_uqc, gst_rate, warranty_months, is_active
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8, 'PCS', $9, 12, TRUE)
     ON CONFLICT (shop_id, brand_id, name) DO UPDATE SET is_active = TRUE
     RETURNING id, hsn_code, gst_rate, warranty_months, is_electric`,
    [crypto.randomUUID(), shopId, categoryId, brandId, companyId, modelName, isElectric, hsnCode, gstRate]
  );
  const model = modelRes.rows[0];

  const sizeVal = String(item.size || '26T').trim().slice(0, 40) || '26T';
  const colorVal = String(item.color || 'Standard').trim().slice(0, 50) || 'Standard';
  const skuSlug = `${brandName}-${modelName}-${sizeVal}-${colorVal}`
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .toUpperCase()
    .slice(0, 80);

  const varRes = await client.query(
    `INSERT INTO cycle_variants (
       id, shop_id, model_id, sku, sku_code, wheel_size, size, color,
       mrp, default_selling_price, default_gst_rate, unit_uqc, is_active
     )
     VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $7, $8, 'PCS', TRUE)
     ON CONFLICT (shop_id, sku) DO UPDATE SET is_active = TRUE
     RETURNING id`,
    [crypto.randomUUID(), shopId, model.id, skuSlug || `SKU-${Date.now()}`, sizeVal, colorVal, sellingPrice, gstRate]
  );
  const variantId = varRes.rows[0].id;

  const finalFrame =
    rawFrame ||
    `MAN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const unitId = crypto.randomUUID();
  const unitIns = await client.query(
    `INSERT INTO cycle_units (
       id, shop_id, firm_id, variant_id, frame_number,
       battery_no, charger_no, motor_no,
       mrp, selling_price, status
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'AVAILABLE')
     RETURNING id, variant_id, frame_number, battery_no, charger_no, motor_no, status, landing_cost, selling_price, mrp`,
    [
      unitId,
      shopId,
      firmId,
      variantId,
      finalFrame,
      item.battery_no ? String(item.battery_no).trim() : null,
      item.charger_no ? String(item.charger_no).trim() : null,
      item.motor_no ? String(item.motor_no).trim() : null,
      sellingPrice,
    ]
  );

  return {
    ...unitIns.rows[0],
    hsn_code: model.hsn_code || hsnCode,
    default_gst_rate: toNumber(model.gst_rate ?? gstRate),
    warranty_months: Number(model.warranty_months || 12),
    is_electric: Boolean(model.is_electric),
  };
}

async function createSalesInvoice({ shopId, userId, firmId, payload, ipAddress, deviceId }) {
  const invoiceType = String(payload.invoice_type || 'RETAIL').toUpperCase() === 'WHOLESALE' ? 'WHOLESALE' : 'RETAIL';
  const rawItems = Array.isArray(payload.items) ? payload.items : [];

  if (rawItems.length === 0) {
    const err = new Error('At least one bicycle/e-cycle item is required');
    err.statusCode = 400;
    throw err;
  }

  if (Number(payload.discount_value || 0) < 0 || Number(payload.additional_charges || 0) < 0 || Number(payload.advance_adjusted || 0) < 0) {
    const err = new Error('Discount, additional charges, and advance adjusted cannot be negative');
    err.statusCode = 400;
    throw err;
  }
  const sp = payload.split_payments || {};
  if (
    Number(sp.cash || 0) < 0 ||
    Number(sp.upi || 0) < 0 ||
    Number(sp.card || 0) < 0 ||
    Number(sp.bank || 0) < 0
  ) {
    const err = new Error('Payment amounts cannot be negative');
    err.statusCode = 400;
    throw err;
  }
  if (payload.new_customer?.mobile && !/^[6-9]\d{9}$/.test(String(payload.new_customer.mobile).trim())) {
    const err = new Error('Customer mobile must be a valid 10-digit Indian mobile number');
    err.statusCode = 400;
    throw err;
  }
  if (
    payload.new_customer?.gstin &&
    !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(String(payload.new_customer.gstin).trim().toUpperCase())
  ) {
    const err = new Error('Customer GSTIN must be a valid 15-character GSTIN');
    err.statusCode = 400;
    throw err;
  }

  // Validate each cart row (either existing cycle_unit_id OR manual model/frame entry)
  const seenUnits = new Set();
  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (item?.selling_price !== undefined && Number(item.selling_price) < 0) {
      const err = new Error(`Item ${i + 1}: Selling price cannot be negative`);
      err.statusCode = 400;
      throw err;
    }
    if (item?.item_discount !== undefined && Number(item.item_discount) < 0) {
      const err = new Error(`Item ${i + 1}: Item discount cannot be negative`);
      err.statusCode = 400;
      throw err;
    }
    if (!item?.cycle_unit_id && !item?.frame_number && !item?.model_name && !item?.variant_id) {
      const err = new Error(`Item ${i + 1}: Model Name, Variant, or Frame Number is required`);
      err.statusCode = 400;
      throw err;
    }
    const key = item.cycle_unit_id || (item.frame_number ? String(item.frame_number).trim().toUpperCase() : null);
    if (key) {
      if (seenUnits.has(key)) {
        const err = new Error(`Duplicate cycle frame selected in cart: ${key}`);
        err.statusCode = 400;
        throw err;
      }
      seenUnits.add(key);
    }
  }

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const firm = await resolveFirmContext(client, shopId, payload.firm_id || firmId);
    if (!firm) {
      const err = new Error('Active legal firm context is required');
      err.statusCode = 400;
      throw err;
    }

    const shopRes = await client.query(
      `SELECT id, state, approval_rules_json, custom_bill_fields FROM shops WHERE id = $1 LIMIT 1`,
      [shopId]
    );
    const shopRow = shopRes.rows[0] || { state: 'Maharashtra', approval_rules_json: {} };
    const fieldDefinitions = Array.isArray(shopRow.custom_bill_fields) ? shopRow.custom_bill_fields : [];
    const suppliedFieldValues = payload.custom_field_values || {};
    if (!suppliedFieldValues || typeof suppliedFieldValues !== 'object' || Array.isArray(suppliedFieldValues)) {
      const err = new Error('custom_field_values must be an object');
      err.statusCode = 400;
      throw err;
    }
    const customFieldValues = {};
    for (const field of fieldDefinitions) {
      if (!field.active) continue;
      const value = suppliedFieldValues[field.id];
      const hasValue = value !== undefined && value !== null && String(value).trim() !== '';
      if (field.required && !hasValue) {
        const err = new Error(`${field.label} is required`);
        err.statusCode = 400;
        throw err;
      }
      if (!hasValue) continue;
      if (!['text', 'number', 'select', 'date'].includes(field.field_type)) continue;
      if (field.field_type === 'select' && !field.options?.includes(String(value))) {
        const err = new Error(`Invalid value for ${field.label}`);
        err.statusCode = 400;
        throw err;
      }
      if (field.field_type === 'number' && !Number.isFinite(Number(value))) {
        const err = new Error(`${field.label} must be a number`);
        err.statusCode = 400;
        throw err;
      }
      if (
        field.field_type === 'date' &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ||
          Number.isNaN(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== String(value))
      ) {
        const err = new Error(`${field.label} must be a valid date`);
        err.statusCode = 400;
        throw err;
      }
      customFieldValues[field.id] = String(value).trim();
    }

    const customer = await resolveOrCreateCustomer(client, {
      shopId,
      firmId: firm.id,
      customerId: payload.customer_id || null,
      newCustomer: payload.new_customer || null,
      isWalkin: payload.is_walkin !== false,
    });

    // Concurrency Lock (FOR UPDATE) on stock units, unified wholesale pool, or manual entry atomically
    const lockedUnits = [];
    if (payload.allow_backorder && !access.isOwner) {
      const err = new Error('Forbidden: only Shop Owner can enable Allow Backorder');
      err.statusCode = 403;
      throw err;
    }
    const allowBackorder = Boolean(payload.allow_backorder) && Boolean(access.isOwner);
    for (const item of rawItems) {
      const reqQty = Math.max(1, parseInt(item.qty ?? item.quantity ?? 1, 10) || 1);

      if (invoiceType === 'WHOLESALE' && item.variant_id && !item.cycle_unit_id && !item.frame_number) {
        const varRes = await client.query(
          `SELECT cv.id AS variant_id, COALESCE(cv.bulk_qty, 0)::int AS bulk_qty,
                  cv.default_selling_price, cv.mrp,
                  cm.hsn_code, COALESCE(cm.gst_rate, cv.default_gst_rate, 5.00) AS default_gst_rate,
                  COALESCE(cm.warranty_months, 12) AS warranty_months,
                  COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric
           FROM cycle_variants cv
           JOIN cycle_models cm ON cm.id = cv.model_id
           WHERE cv.id = $1 AND cv.shop_id = $2
           FOR UPDATE OF cv`,
          [item.variant_id, shopId]
        );
        if (varRes.rows.length === 0) {
          const err = new Error(`Cycle variant not found: ${item.variant_id}`);
          err.statusCode = 404;
          throw err;
        }
        const vRow = varRes.rows[0];
        const availRes = await client.query(
          `SELECT id, variant_id, frame_number, battery_no, charger_no, motor_no, controller_no,
                  status, landing_cost, selling_price, mrp
           FROM cycle_units
           WHERE variant_id = $1 AND shop_id = $2
             AND UPPER(COALESCE(status, 'AVAILABLE')) IN ('AVAILABLE', 'IN_STOCK')
           ORDER BY created_at ASC, id ASC
           FOR UPDATE OF cycle_units`,
          [item.variant_id, shopId]
        );
        const availFrames = availRes.rows;
        const totalAvail = vRow.bulk_qty + availFrames.length;
        if (reqQty > totalAvail && !allowBackorder) {
          const err = new Error(
            `Insufficient stock for variant: requested ${reqQty}, available ${totalAvail} (${vRow.bulk_qty} Bulk + ${availFrames.length} Frame units)`
          );
          err.statusCode = 400;
          throw err;
        }

        const bulkTake = Math.min(vRow.bulk_qty, reqQty);
        if (bulkTake > 0) {
          await client.query(
            `UPDATE cycle_variants SET bulk_qty = COALESCE(bulk_qty, 0) - $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [bulkTake, item.variant_id, shopId]
          );
        }

        const frameNeed = Math.max(0, reqQty - bulkTake);
        const pickedFrames = [];
        const selectedIds = Array.isArray(item.selected_unit_ids) ? item.selected_unit_ids : [];
        const usedIds = new Set();
        for (const sid of selectedIds) {
          if (pickedFrames.length >= frameNeed) break;
          const match = availFrames.find((f) => f.id === sid && !usedIds.has(f.id));
          if (match) {
            pickedFrames.push(match);
            usedIds.add(match.id);
          }
        }
        for (const f of availFrames) {
          if (pickedFrames.length >= frameNeed) break;
          if (!usedIds.has(f.id)) {
            pickedFrames.push(f);
            usedIds.add(f.id);
          }
        }

        const unitLanding = 0;
      if (item.gst_rate !== undefined && access.isOwner) {
        // Owner can override GST rate
      }
      lockedUnits.push({
        unit: {
          id: pickedFrames[0]?.id || null,
          variant_id: vRow.variant_id,
          frame_number: pickedFrames.length > 0 ? pickedFrames.map((f) => f.frame_number).join(', ') : 'BULK',
          landing_cost:
            pickedFrames.reduce((s, f) => s + Number(f.landing_cost || unitLanding), 0) + bulkTake * unitLanding,
          selling_price: vRow.default_selling_price || vRow.mrp,
          mrp: vRow.mrp,
          warranty_months: vRow.warranty_months,
          is_electric: vRow.is_electric,
        },
        is_wholesale_pool: true,
        bulk_deducted: bulkTake,
        picked_units: pickedFrames,
        allocated_frames: pickedFrames.map((f) => f.frame_number),
        qty: reqQty,
        selling_price: item.selling_price !== undefined ? item.selling_price : vRow.default_selling_price || vRow.mrp,
        item_discount: item.item_discount || 0,
        gst_rate: access.isOwner && item.gst_rate !== undefined ? item.gst_rate : vRow.default_gst_rate,
        hsn_code: (access.isOwner && item.hsn_code) || vRow.hsn_code || '87120010',
      });
        continue;
      }

      let unit;
      if (item.cycle_unit_id) {
        const unitRes = await client.query(
          `SELECT cu.id, cu.variant_id, cu.frame_number, cu.battery_no, cu.charger_no, cu.motor_no, cu.controller_no,
                  cu.status, cu.landing_cost, cu.selling_price, cu.mrp,
                  cm.hsn_code, COALESCE(cm.gst_rate, cv.default_gst_rate, 5.00) AS default_gst_rate,
                  COALESCE(cm.warranty_months, 12) AS warranty_months,
                  COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric
           FROM cycle_units cu
           JOIN cycle_variants cv ON cv.id = cu.variant_id
           JOIN cycle_models cm ON cm.id = cv.model_id
           WHERE cu.id = $1 AND cu.shop_id = $2
           FOR UPDATE OF cu`,
          [item.cycle_unit_id, shopId]
        );
        if (unitRes.rows.length === 0) {
          const err = new Error(`Cycle unit not found: ${item.cycle_unit_id}`);
          err.statusCode = 404;
          throw err;
        }
        unit = unitRes.rows[0];
        if (!['AVAILABLE', 'IN_STOCK'].includes(String(unit.status || '').toUpperCase())) {
          const err = new Error(`Frame number ${unit.frame_number} is already sold or unavailable (${unit.status})`);
          err.statusCode = 409;
          throw err;
        }
      } else if (item.convert_from_bulk && item.variant_id && item.frame_number) {
        const cleanFrame = String(item.frame_number).trim().toUpperCase();
        const vUp = await client.query(
          `UPDATE cycle_variants
           SET bulk_qty = COALESCE(bulk_qty, 0) - 1, updated_at = NOW()
           WHERE id = $1 AND shop_id = $2 AND COALESCE(bulk_qty, 0) >= 1
           RETURNING id, default_selling_price, mrp, model_id`,
          [item.variant_id, shopId]
        );
        if (vUp.rows.length === 0) {
          const err = new Error('No bulk stock available to convert for this variant');
          err.statusCode = 400;
          throw err;
        }
        const v = vUp.rows[0];
        const mRes = await client.query(
          `SELECT hsn_code, gst_rate, COALESCE(warranty_months, 12) AS warranty_months, COALESCE(is_electric, is_e_cycle) AS is_electric
           FROM cycle_models WHERE id = $1 LIMIT 1`,
          [v.model_id]
        );
        const m = mRes.rows[0] || {};
        const newUnitId = crypto.randomUUID();
        const uIns = await client.query(
          `INSERT INTO cycle_units (
             id, shop_id, firm_id, variant_id, frame_number,
             purchase_price, selling_price, mrp, status, sync_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'AVAILABLE', 'PENDING')
           RETURNING *`,
          [
            newUnitId,
            shopId,
            firm.id,
            item.variant_id,
            cleanFrame,
            0,
            Number(item.selling_price ?? v.default_selling_price ?? v.mrp ?? 0),
            Number(v.mrp ?? 0),
          ]
        );
        unit = {
          ...uIns.rows[0],
          hsn_code: m.hsn_code || '87120010',
          default_gst_rate: m.gst_rate ?? 5,
          warranty_months: m.warranty_months ?? 12,
          is_electric: Boolean(m.is_electric),
        };
      } else {
        unit = await resolveOrCreateManualCycleUnit(client, { shopId, firmId: firm.id, item });
      }

      lockedUnits.push({
        unit,
        qty: 1,
        selling_price: item.selling_price !== undefined ? item.selling_price : unit.selling_price || unit.mrp,
        item_discount: item.item_discount || 0,
        gst_rate: access.isOwner && item.gst_rate !== undefined ? item.gst_rate : unit.default_gst_rate,
        hsn_code: (access.isOwner && item.hsn_code) || unit.hsn_code || '87120010',
      });
    }

    const defaultBillingMode =
      firm.gst_registration_type === 'COMPOSITION'
        ? 'COMPOSITION'
        : firm.gst_registration_type === 'NON_GST'
        ? 'NON_GST'
        : 'GST';
    const billingMode = payload.billing_mode || defaultBillingMode;
    const placeOfSupply = String(payload.place_of_supply || customer.state || shopRow.state || 'Maharashtra').trim();
    const intraState = normalizeState(shopRow.state) === normalizeState(placeOfSupply);

    const calc = calculateSalesTotals({
      lineItems: lockedUnits,
      billingMode,
      intraState,
      discountType: payload.discount_type || 'FLAT',
      discountValue: payload.discount_value || 0,
      additionalCharges: payload.additional_charges || 0,
      roundOff: payload.round_off || 0,
      advanceAdjusted: payload.advance_adjusted || 0,
      splitPayments: payload.split_payments || {},
    });

    // Staff discount threshold / owner approval check (per-user Percent or Money limit)
    const hasUnlimitedDiscount =
      access.isOwner || access.permissions?.all === true || access.permissions?.sales?.unlimited_discount === true;
    if (!hasUnlimitedDiscount) {
      let discLimitType = 'PERCENT';
      let discLimitVal = Number(shopRow.approval_rules_json?.max_staff_discount_percent ?? 10);
      try {
        const uDiscRes = await client.query(
          `SELECT COALESCE(discount_limit_type, 'PERCENT') AS discount_limit_type,
                  discount_limit_value
           FROM users WHERE id = $1 LIMIT 1`,
          [userId]
        );
        if (uDiscRes.rows[0] && uDiscRes.rows[0].discount_limit_value !== null) {
          discLimitType = String(uDiscRes.rows[0].discount_limit_type || 'PERCENT').toUpperCase();
          discLimitVal = Number(uDiscRes.rows[0].discount_limit_value);
        }
      } catch {
        // fallback to shop approval rule
      }

      if (discLimitType === 'AMOUNT') {
        if (calc.total_discount > discLimitVal + 0.01) {
          const err = new Error(
            `Total discount (₹${calc.total_discount.toFixed(0)}) exceeds staff limit (₹${discLimitVal}). Owner approval required.`
          );
          err.statusCode = 403;
          throw err;
        }
      } else if (calc.effective_discount_percent > discLimitVal + 0.001) {
        const err = new Error(
          `Total discount (${calc.effective_discount_percent.toFixed(1)}%) exceeds staff limit (${discLimitVal}%). Owner approval required.`
        );
        err.statusCode = 403;
        throw err;
      }
    }

    // Verify customer advance balance if advance_adjusted > 0
    const availCustomerAdv = toNumber(customer.advance_balance || 0);
    if (calc.advance_adjusted > availCustomerAdv && calc.advance_adjusted > 0) {
      const err = new Error(`Advance adjusted (₹${calc.advance_adjusted}) exceeds customer available advance (₹${availCustomerAdv})`);
      err.statusCode = 400;
      throw err;
    }

    applyDefensivePaymentRounding(calc);

    const invoiceDate = payload.invoice_date || new Date().toISOString();
    const dateOnly = String(invoiceDate).slice(0, 10);
    const activeFy = await resolveActiveFinancialYear(client, shopId);
    const financialYearId = payload.financial_year_id || activeFy?.id || null;
    const invoiceNo = payload.invoice_no
      ? String(payload.invoice_no).trim()
      : await generateNextSequenceNo(client, shopId, invoiceType, dateOnly);

    const invoiceId = crypto.randomUUID();
    const gstModeCol =
      calc.billingMode === 'COMPOSITION' ? 'COMPOSITION' : calc.billingMode === 'NON_GST' ? 'NON_GST' : 'REGULAR';

    const invRes = await client.query(
      `INSERT INTO sales_invoices (
         id, shop_id, firm_id, customer_id, financial_year_id,
         invoice_number, invoice_no, invoice_type, billing_mode, invoice_date,
         gst_mode, subtotal, discount_type, discount_value, discount_amount,
         additional_charges, taxable_amount, cgst_amount, sgst_amount, igst_amount,
         round_off, grand_total, total_amount, advance_adjusted, paid_amount, balance_amount,
         payment_status, delivery_details_json, terms_snapshot, status, notes, custom_field_values, created_by, is_active, sync_status
       )
       VALUES (
         $1, $2, $3, $4, $30,
         $5, $5, $6, $7, $8::timestamptz,
         $9, $10, $11, $12, $13,
         $14, $15, $16, $17, $18,
         $19, $20, $20, $21, $22, $23,
         $24, $25::jsonb, $26, 'CONFIRMED', $27, $28::jsonb, $29, TRUE, 'PENDING'
       )
       RETURNING *`,
      [
        invoiceId,
        shopId,
        firm.id,
        customer.id,
        invoiceNo,
        invoiceType,
        calc.billingMode,
        invoiceDate,
        gstModeCol,
        calc.subtotal,
        calc.discount_type,
        calc.discount_value,
        calc.total_discount,
        calc.additional_charges,
        calc.taxable_amount,
        calc.cgst_amount,
        calc.sgst_amount,
        calc.igst_amount,
        calc.round_off,
        calc.grand_total,
        calc.advance_adjusted,
        calc.paid_amount,
        calc.balance_amount,
        calc.payment_status,
        JSON.stringify(payload.delivery_details_json || {}),
        payload.terms_snapshot ||
          (await (async () => {
            const tr = await client.query(
              `SELECT COALESCE(
                 NULLIF(ss.billing_config_json->>'terms_and_conditions', ''),
                 (SELECT terms_and_conditions FROM invoice_templates WHERE shop_id = $1 AND is_default = TRUE LIMIT 1)
               ) AS terms
               FROM shop_settings ss WHERE ss.shop_id = $1 LIMIT 1`,
              [shopId]
            );
            return tr.rows[0]?.terms || null;
          })()),
        payload.notes || null,
        JSON.stringify(customFieldValues),
        userId,
        financialYearId,
      ]
    );
    const createdInvoice = invRes.rows[0];

    const insertedItems = [];
    const insertedWarranties = [];
    const allocatedFramesSummary = [];
    let totalLandingCost = 0;

    for (const line of calc.computedItems) {
      const u = line.unit;
      totalLandingCost = toNumber(totalLandingCost + toNumber(u.landing_cost));

      const serialsBase =
        u.is_electric || u.battery_no || u.charger_no || u.motor_no || u.controller_no
          ? {
              battery_no: u.battery_no || null,
              charger_no: u.charger_no || null,
              motor_no: u.motor_no || null,
              controller_no: u.controller_no || null,
            }
          : null;
      const serialsJson = line.is_wholesale_pool
        ? {
            ...(serialsBase || {}),
            wholesale_allocation: {
              bulk_deducted: line.bulk_deducted || 0,
              frame_ids: (line.picked_units || []).map((pf) => pf.id).filter(Boolean),
            },
          }
        : serialsBase;

      const itemId = crypto.randomUUID();
      const siRes = await client.query(
        `INSERT INTO sales_items (
           id, shop_id, sales_invoice_id, invoice_id, cycle_unit_id, variant_id,
           frame_number_snapshot, e_cycle_serials_json, hsn_code, unit_uqc,
           quantity, qty, unit_price, selling_price, discount_amount, item_discount,
           gst_rate, gst_amount, total_amount, line_total, is_active, sync_status
         )
         VALUES (
           $1, $2, $3, $3, $4, $5,
           $6, $7::jsonb, $8, 'PCS',
           $14, $14, $9, $9, $10, $10,
           $11, $12, $13, $13, TRUE, 'PENDING'
         )
         RETURNING *`,
        [
          itemId,
          shopId,
          invoiceId,
          u.id,
          u.variant_id,
          u.frame_number,
          serialsJson ? JSON.stringify(serialsJson) : null,
          line.hsn_code,
          line.selling_price,
          line.item_discount,
          line.gst_rate,
          line.gst_amount,
          line.line_total,
          line.qty || 1,
        ]
      );
      insertedItems.push({
        ...siRes.rows[0],
        bulk_deducted: line.bulk_deducted || 0,
        allocated_frames: line.allocated_frames || [],
      });

      const soldStatus = invoiceType === 'WHOLESALE' ? 'SOLD_WHOLESALE' : 'SOLD_RETAIL';
      if (line.is_wholesale_pool) {
        for (const pf of line.picked_units || []) {
          allocatedFramesSummary.push(pf.frame_number);
          await client.query(
            `UPDATE cycle_units SET status = $1, sold_at = NOW(), updated_at = NOW(), sync_status = 'PENDING'
             WHERE id = $2 AND shop_id = $3`,
            [soldStatus, pf.id, shopId]
          );
        }
      } else if (u.id) {
        await client.query(
          `UPDATE cycle_units SET status = $1, sold_at = NOW(), updated_at = NOW(), sync_status = 'PENDING'
           WHERE id = $2 AND shop_id = $3`,
          [soldStatus, u.id, shopId]
        );
      }

      // Auto-generate warranty records for serialized units sold
      const warrantyUnitIds = line.is_wholesale_pool
        ? (line.picked_units || []).map((pf) => pf.id).filter(Boolean)
        : u.id
        ? [u.id]
        : [];
      const wMonths = Math.max(1, parseInt(u.warranty_months, 10) || 12);
      const startDt = dateOnly;
      const endObj = new Date(startDt);
      endObj.setMonth(endObj.getMonth() + wMonths);
      const endDt = endObj.toISOString().slice(0, 10);

      const warrantyTypes = u.is_electric
        ? ['FULL_CYCLE', 'E_CYCLE_BATTERY', 'E_CYCLE_MOTOR']
        : ['FULL_CYCLE'];

      for (const wUnitId of warrantyUnitIds) {
        for (const wType of warrantyTypes) {
          const wId = crypto.randomUUID();
          const wRes = await client.query(
            `INSERT INTO warranty_records (
               id, shop_id, customer_id, cycle_unit_id, sales_invoice_id, invoice_id,
               warranty_type, warranty_months, start_date, expiry_date, end_date, status, sync_status
             )
             VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $9, 'ACTIVE', 'PENDING')
             RETURNING *`,
            [wId, shopId, customer.id, wUnitId, invoiceId, wType, wMonths, startDt, endDt]
          );
          insertedWarranties.push(wRes.rows[0]);
        }
      }
    }

    // Record Split Payments into payments, accounts & ledger_entries
    const split = payload.split_payments || {};
    const paymentLegs = [
      { mode: 'CASH', accType: 'CASH', amount: calc.cash_amount, accId: split.cash_account_id, ref: null },
      { mode: 'UPI', accType: 'UPI', amount: calc.upi_amount, accId: split.upi_account_id, ref: split.upi_reference || null },
      { mode: 'BANK_TRANSFER', accType: 'BANK', amount: calc.bank_amount, accId: split.bank_account_id, ref: split.bank_reference || null },
      { mode: 'CARD', accType: 'CARD', amount: calc.card_amount, accId: split.card_account_id, ref: split.card_reference || null },
    ];

    const recordedPayments = [];
    for (const leg of paymentLegs) {
      if (leg.amount <= 0) continue;
      const acc = await getOrCreateAccount(client, {
        shopId,
        firmId: firm.id,
        accountType: leg.accType,
        preferredAccountId: leg.accId,
      });

      const payId = crypto.randomUUID();
      const payNo = `REC-${dateOnly.replace(/-/g, '')}-${payId.slice(0, 6).toUpperCase()}`;
      const invDateObj = new Date(dateOnly);
      const fyStart = invDateObj.getMonth() + 1 >= 4 ? invDateObj.getFullYear() : invDateObj.getFullYear() - 1;
      const fyStr = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;

      const payRes = await client.query(
        `INSERT INTO payments (
           id, shop_id, firm_id, account_id, payment_no, payment_type,
           party_type, party_id, customer_id, sales_invoice_id,
           payment_date, payment_mode, amount, reference_number, notes, created_by
         )
         VALUES ($1, $2, $3, $4, $5, 'RECEIPT', 'CUSTOMER', $6, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          payId,
          shopId,
          firm.id,
          acc.id,
          payNo,
          customer.id,
          invoiceId,
          dateOnly,
          leg.mode,
          leg.amount,
          leg.ref || invoiceNo,
          `POS receipt (${leg.mode}) for ${invoiceNo}`,
          userId,
        ]
      );
      recordedPayments.push(payRes.rows[0]);

      await client.query(
        `UPDATE accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2`,
        [leg.amount, acc.id]
      );

      const recDesc = `Receipt ${invoiceNo} (${leg.mode})`;
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
           entry_date, reference_type, reference_id,
           debit_amount, credit_amount, description, narration
         )
         VALUES ($1, $2, $3, $4, $5, 'ACCOUNT', $4, $6, 'SALES_RECEIPT', $7, $8, 0, $9, $9)`,
        [crypto.randomUUID(), shopId, firm.id, acc.id, fyStr, dateOnly, invoiceId, leg.amount, recDesc]
      );
    }

    // Update customer Udhar (current_balance) & Advance (advance_balance) if columns exist
    const hasCustBal = await columnExists(client, 'customers', 'current_balance');
    if (hasCustBal && (calc.balance_amount > 0 || calc.advance_adjusted > 0)) {
      await client.query(
        `UPDATE customers
         SET current_balance = current_balance + $1,
             advance_balance = GREATEST(advance_balance - $2, 0),
             updated_at = NOW()
         WHERE id = $3 AND shop_id = $4`,
        [calc.balance_amount, calc.advance_adjusted, customer.id, shopId]
      );
    }

    // Update daily_shop_summaries
    const hasExtSummary = await columnExists(client, 'daily_shop_summaries', 'estimated_profit');
    const estimatedProfit = toNumber(calc.taxable_amount - totalLandingCost);
    const upiBankTotal = toNumber(calc.upi_amount + calc.bank_amount + calc.card_amount);

    if (hasExtSummary) {
      await client.query(
        `INSERT INTO daily_shop_summaries (
           id, shop_id, firm_id, summary_date, units_sold, total_sales, total_gst,
           cash_collected, upi_bank_collected, estimated_profit, cash_in_hand, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $8, 'PENDING')
         ON CONFLICT (shop_id, firm_id, summary_date)
         DO UPDATE SET
           units_sold = daily_shop_summaries.units_sold + EXCLUDED.units_sold,
           total_sales = daily_shop_summaries.total_sales + EXCLUDED.total_sales,
           total_gst = daily_shop_summaries.total_gst + EXCLUDED.total_gst,
           cash_collected = daily_shop_summaries.cash_collected + EXCLUDED.cash_collected,
           upi_bank_collected = daily_shop_summaries.upi_bank_collected + EXCLUDED.upi_bank_collected,
           estimated_profit = daily_shop_summaries.estimated_profit + EXCLUDED.estimated_profit,
           cash_in_hand = daily_shop_summaries.cash_in_hand + EXCLUDED.cash_in_hand,
           updated_at = NOW(),
           sync_status = 'PENDING'`,
        [
          crypto.randomUUID(),
          shopId,
          firm.id,
          dateOnly,
          calc.computedItems.length,
          calc.grand_total,
          calc.total_tax,
          calc.cash_amount,
          upiBankTotal,
          estimatedProfit,
        ]
      );
    }

    // Query active default template prioritizing firm-specific match
    const tplRes = await client.query(
      `SELECT * FROM invoice_templates
       WHERE shop_id = $1
       ORDER BY (firm_id = $2 AND is_default = TRUE) DESC,
                (firm_id IS NULL AND is_default = TRUE) DESC,
                is_default DESC,
                created_at ASC
       LIMIT 1`,
      [shopId, firm.id]
    );
    const activeTpl = hydrateTemplateRow(tplRes.rows[0] || null);

    const fullInvoice = {
      ...createdInvoice,
      customer,
      items: insertedItems,
      warranties: insertedWarranties,
      payments: recordedPayments,
      default_template: activeTpl,
      invoice_template: activeTpl,
    };

    await enqueueSync(client, {
      shopId,
      entityType: 'sales_invoices',
      entityId: invoiceId,
      operation: 'INSERT',
      payload: fullInvoice,
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'CREATE_INVOICE',
      recordId: invoiceId,
      newValue: {
        invoice_no: invoiceNo,
        invoice_type: invoiceType,
        grand_total: calc.grand_total,
        frames: insertedItems.map((i) => i.frame_number_snapshot),
      },
      ipAddress,
      deviceId,
    });

    return fullInvoice;
  });
}

async function listSalesInvoices({
  shopId,
  firmId = '',
  q = '',
  invoiceType = '',
  billingMode = '',
  paymentStatus = '',
  customerId = '',
  from = '',
  to = '',
  cursor = null,
  limit = 25,
}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const custNameExpr = hasCustCode ? 'COALESCE(c.full_name, c.name)' : 'c.name';
    const custMobExpr = hasCustCode ? 'COALESCE(c.mobile, c.phone)' : 'c.phone';

    const conditions = ['si.shop_id = $1', 'COALESCE(si.is_active, TRUE) = TRUE'];
    const params = [shopId];

    if (firmId) {
      params.push(firmId);
      conditions.push(`si.firm_id = $${params.length}`);
    }

    if (invoiceType && invoiceType !== 'ALL') {
      params.push(invoiceType.toUpperCase());
      conditions.push(`si.invoice_type = $${params.length}`);
    }
    if (billingMode && billingMode !== 'ALL') {
      params.push(billingMode.toUpperCase());
      conditions.push(`si.billing_mode = $${params.length}`);
    }
    if (paymentStatus && paymentStatus !== 'ALL') {
      params.push(paymentStatus.toUpperCase());
      conditions.push(`si.payment_status = $${params.length}`);
    }
    if (customerId) {
      params.push(customerId);
      conditions.push(`si.customer_id = $${params.length}`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`si.invoice_date::date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`si.invoice_date::date <= $${params.length}::date`);
    }

    const cleanQ = String(q || '').trim();
    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      const pIdx = params.length;
      conditions.push(`(
        COALESCE(si.invoice_no, si.invoice_number) ILIKE $${pIdx}
        OR ${custNameExpr} ILIKE $${pIdx}
        OR ${custMobExpr} ILIKE $${pIdx}
        OR EXISTS (
          SELECT 1 FROM sales_items item
          WHERE item.shop_id = $1
            AND COALESCE(item.invoice_id, item.sales_invoice_id) = si.id
            AND item.frame_number_snapshot ILIKE $${pIdx}
        )
      )`);
    }

    if (cursor) {
      try {
        const decoded = Buffer.from(String(cursor), 'base64').toString('utf8');
        const [cursorTs, cursorId] = decoded.split('|');
        if (cursorTs && cursorId) {
          params.push(cursorTs, cursorId);
          conditions.push(`(si.invoice_date, si.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
        }
      } catch (_err) {
        // Ignore malformed cursor
      }
    }

    params.push(safeLimit + 1);
    const listRes = await client.query(
      `SELECT si.*,
              ${custNameExpr} AS customer_name,
              ${custMobExpr} AS customer_mobile,
              CASE
                WHEN COALESCE(item_agg.units_count, 0) > 0 THEN item_agg.units_count::int
                WHEN jsonb_typeof(si.custom_field_values->'spare_part_items') = 'array'
                  THEN jsonb_array_length(si.custom_field_values->'spare_part_items')::int
                ELSE 0
              END AS units_count,
              CASE
                WHEN COALESCE(item_agg.units_count, 0) > 0 THEN COALESCE(item_agg.frames, '[]'::json)
                WHEN jsonb_typeof(si.custom_field_values->'spare_part_items') = 'array'
                  THEN COALESCE((
                    SELECT json_agg(elem->>'sku')
                    FROM jsonb_array_elements(si.custom_field_values->'spare_part_items') elem
                  ), '[]'::json)
                ELSE '[]'::json
              END AS frames,
              (jsonb_typeof(si.custom_field_values->'spare_part_items') = 'array') AS is_spare_parts
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS units_count,
                json_agg(frame_number_snapshot) AS frames
         FROM sales_items item
         WHERE item.shop_id = $1
           AND COALESCE(item.invoice_id, item.sales_invoice_id) = si.id
       ) item_agg ON TRUE
       WHERE ${conditions.join(' AND ')}
       ORDER BY si.invoice_date DESC, si.id DESC
       LIMIT $${params.length}`,
      params
    );

    const hasMore = listRes.rows.length > safeLimit;
    const invoices = hasMore ? listRes.rows.slice(0, safeLimit) : listRes.rows;

    // KPI summary across active non-cancelled invoices
    const kpiParams = firmId ? [shopId, firmId] : [shopId];
    const kpiFirmClause = firmId ? 'AND si.firm_id = $2' : '';
    const kpiRes = await client.query(
      `SELECT COUNT(*)::int AS invoices_count,
              COALESCE(SUM(COALESCE(si.grand_total, si.total_amount)), 0) AS total_sales,
              COALESCE(SUM(si.balance_amount), 0) AS new_credit_udhar
       FROM sales_invoices si
       WHERE si.shop_id = $1 ${kpiFirmClause} AND COALESCE(si.is_active, TRUE) = TRUE AND si.status <> 'CANCELLED'`,
      kpiParams
    );

    const payAggRes = await client.query(
      `SELECT
         COALESCE(SUM(CASE WHEN payment_mode = 'CASH' THEN amount ELSE 0 END), 0) AS cash_collected,
         COALESCE(SUM(CASE WHEN payment_mode = 'UPI' THEN amount ELSE 0 END), 0) AS upi_collected,
         COALESCE(SUM(CASE WHEN payment_mode = 'CARD' THEN amount ELSE 0 END), 0) AS card_collected,
         COALESCE(SUM(CASE WHEN payment_mode IN ('BANK_TRANSFER', 'BANK', 'CHEQUE') THEN amount ELSE 0 END), 0) AS bank_collected,
         COALESCE(SUM(CASE WHEN payment_mode IN ('UPI', 'BANK_TRANSFER', 'BANK', 'CARD', 'CHEQUE') THEN amount ELSE 0 END), 0) AS upi_bank_collected,
         COALESCE(SUM(amount), 0) AS total_collected
       FROM payments
       WHERE shop_id = $1 AND party_type = 'CUSTOMER' AND sales_invoice_id IS NOT NULL`,
      [shopId]
    );

    const retAggRes = await client.query(
      `SELECT COUNT(*)::int AS returns_count FROM sales_returns WHERE shop_id = $1`,
      [shopId]
    );

    let nextCursor = null;
    if (hasMore && invoices.length > 0) {
      const last = invoices[invoices.length - 1];
      nextCursor = Buffer.from(`${new Date(last.invoice_date).toISOString()}|${last.id}`).toString('base64');
    }

    return {
      invoices,
      kpis: {
        invoices_count: kpiRes.rows[0]?.invoices_count || 0,
        total_sales: toNumber(kpiRes.rows[0]?.total_sales),
        cash_collected: toNumber(payAggRes.rows[0]?.cash_collected),
        upi_collected: toNumber(payAggRes.rows[0]?.upi_collected),
        card_collected: toNumber(payAggRes.rows[0]?.card_collected),
        bank_collected: toNumber(payAggRes.rows[0]?.bank_collected),
        upi_bank_collected: toNumber(payAggRes.rows[0]?.upi_bank_collected),
        total_collected: toNumber(payAggRes.rows[0]?.total_collected),
        new_credit_udhar: toNumber(kpiRes.rows[0]?.new_credit_udhar),
        returns_count: retAggRes.rows[0]?.returns_count || 0,
      },
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  });
}

async function getSalesInvoiceById({ shopId, invoiceId, firmId = null }) {
  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const custNameExpr = hasCustCode ? 'COALESCE(c.full_name, c.name)' : 'c.name';
    const custMobExpr = hasCustCode ? 'COALESCE(c.mobile, c.phone)' : 'c.phone';

    // Single query using JOIN + correlated json_agg (zero N+1 queries)
    const res = await client.query(
      `SELECT si.*,
              COALESCE(NULLIF(si.delivery_details_json->>'customer_name_snapshot', ''), ${custNameExpr}) AS customer_name,
              COALESCE(NULLIF(si.delivery_details_json->>'customer_mobile_snapshot', ''), ${custMobExpr}) AS customer_mobile,
              COALESCE(NULLIF(si.delivery_details_json->>'customer_address_snapshot', ''), c.address) AS customer_address,
              COALESCE(c.city, c.village_city) AS customer_city,
              c.state AS customer_state,
              c.state_code AS customer_state_code,
              c.gstin AS customer_gstin,
              COALESCE(c.current_balance, 0) AS customer_current_balance,
              sh.name AS shop_name,
              COALESCE(sh.legal_name, sh.name) AS shop_legal_name,
              sh.address AS shop_address,
              sh.city AS shop_city,
              sh.district AS shop_district,
              sh.state AS shop_state,
              sh.state_code AS shop_state_code,
              sh.pincode AS shop_pincode,
              sh.phone AS shop_phone,
              sh.whatsapp_no AS shop_whatsapp_no,
              sh.email AS shop_email,
              sh.logo_url AS shop_logo_url,
              sh.gstin AS shop_gstin,
              sh.custom_bill_fields,
              COALESCE(NULLIF(si.delivery_details_json->>'salesman_name', ''), COALESCE(u.full_name, u.username, '')) AS salesman_name,
              CASE
                WHEN LOWER(TRIM(COALESCE(f.legal_name, ''))) IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                  AND LOWER(TRIM(COALESCE(sh.name, ''))) NOT IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                THEN COALESCE(sh.legal_name, sh.name)
                ELSE COALESCE(f.legal_name, sh.legal_name, sh.name)
              END AS firm_legal_name,
              CASE
                WHEN LOWER(TRIM(COALESCE(f.trade_name, f.legal_name, ''))) IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                  AND LOWER(TRIM(COALESCE(sh.name, ''))) NOT IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                THEN sh.name
                ELSE COALESCE(f.trade_name, f.legal_name, sh.name)
              END AS firm_trade_name,
              f.gst_registration_type AS firm_gst_type,
              f.gstin AS firm_gstin,
              f.pan AS firm_pan,
              f.address AS firm_address,
              f.state AS firm_state,
              f.state_code AS firm_state_code,
              f.bank_name AS firm_bank_name,
              f.account_no AS firm_account_no,
              f.ifsc_code AS firm_ifsc_code,
              f.upi_id AS firm_upi_id,
              f.jurisdiction_city AS firm_jurisdiction_city,
              f.stamp_url AS firm_stamp_url,
              (
                SELECT COALESCE(json_agg(item_row ORDER BY item_row.created_at ASC), '[]'::json)
                FROM (
                  SELECT s_it.*,
                         COALESCE(cv.sku_code, cv.sku) AS sku,
                         COALESCE(cv.size, cv.wheel_size) AS size,
                         cv.color,
                         COALESCE(cu.mrp, cv.mrp, s_it.selling_price) AS mrp,
                         COALESCE(cv.gear_spec, '') AS gear_spec,
                         COALESCE(cv.frame_size, '') AS frame_size,
                         cm.name AS model_name,
                         COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric,
                         b.name AS brand_name
                  FROM sales_items s_it
                  JOIN cycle_variants cv ON cv.id = s_it.variant_id
                  JOIN cycle_models cm ON cm.id = cv.model_id
                  JOIN brands b ON b.id = cm.brand_id
                  LEFT JOIN cycle_units cu ON cu.id = s_it.cycle_unit_id
                  WHERE s_it.shop_id = $2
                    AND COALESCE(s_it.invoice_id, s_it.sales_invoice_id) = si.id
                ) item_row
              ) AS items,
              (
                SELECT COALESCE(json_agg(w_row ORDER BY w_row.created_at ASC), '[]'::json)
                FROM (
                  SELECT wr.*, cu.frame_number
                  FROM warranty_records wr
                  JOIN cycle_units cu ON cu.id = wr.cycle_unit_id
                  WHERE wr.shop_id = $2
                    AND COALESCE(wr.invoice_id, wr.sales_invoice_id) = si.id
                ) w_row
              ) AS warranties,
              (
                SELECT COALESCE(json_agg(p_row ORDER BY p_row.created_at ASC), '[]'::json)
                FROM (
                  SELECT p.*, a.name AS account_name
                  FROM payments p
                  LEFT JOIN accounts a ON a.id = p.account_id
                  WHERE p.shop_id = $2 AND p.sales_invoice_id = si.id
                ) p_row
              ) AS payments,
              (
                SELECT COALESCE(json_agg(r_row ORDER BY r_row.return_date DESC), '[]'::json)
                FROM (
                  SELECT sr.*, cu.frame_number
                  FROM sales_returns sr
                  JOIN cycle_units cu ON cu.id = sr.cycle_unit_id
                  WHERE sr.shop_id = $2 AND sr.original_invoice_id = si.id
                ) r_row
              ) AS returns,
              (
                SELECT row_to_json(tpl_row)
                FROM (
                  SELECT * FROM invoice_templates
                  WHERE shop_id = $2
                  ORDER BY (firm_id = si.firm_id AND is_default = TRUE) DESC,
                           (firm_id IS NULL AND is_default = TRUE) DESC,
                           is_default DESC,
                           created_at ASC
                  LIMIT 1
                ) tpl_row
              ) AS default_template
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       JOIN shops sh ON sh.id = si.shop_id
       LEFT JOIN firms f ON f.id = COALESCE(
         si.firm_id,
         (SELECT firm_id FROM shop_firm_map WHERE shop_id = si.shop_id ORDER BY is_default DESC LIMIT 1)
       )
       LEFT JOIN users u ON u.id = si.created_by
       WHERE si.id = $1 AND si.shop_id = $2
         AND ($3::uuid IS NULL OR si.firm_id IS NULL OR si.firm_id = $3::uuid)
       LIMIT 1`,
      [invoiceId, shopId, firmId || null]
    );

    if (res.rows.length === 0) return null;
    const invoice = res.rows[0];
    if (
      (!Array.isArray(invoice.items) || invoice.items.length === 0) &&
      Array.isArray(invoice.custom_field_values?.spare_part_items)
    ) {
      invoice.is_spare_parts = true;
      invoice.items = invoice.custom_field_values.spare_part_items.map((sp, idx) => ({
        id: sp.spare_part_id || `sp-${idx}`,
        supplier_id: sp.supplier_id || null,
        firm_id: sp.firm_id || invoice.firm_id || null,
        brand_name: 'Spare Part',
        model_name: sp.name || sp.sku || 'Spare Part',
        frame_number_snapshot: sp.sku || '',
        size: sp.unit_mode || 'PC',
        color: '',
        hsn_code: sp.hsn_code || '8714',
        qty: Number(sp.qty || 1),
        selling_price: Number(sp.unit_price || 0),
        gst_rate: Number(sp.gst_rate || 0),
        gst_amount: Number(sp.gst_amount || 0),
        line_total: Number(sp.line_total || 0),
      }));
      if ((!Array.isArray(invoice.payments) || invoice.payments.length === 0) && invoice.custom_field_values?.split_payments) {
        const sp = invoice.custom_field_values.split_payments;
        const syntheticPayments = [];
        if (Number(sp.cash_amount) > 0) syntheticPayments.push({ id: 'sp-cash', payment_mode: 'CASH', amount: Number(sp.cash_amount) });
        if (Number(sp.upi_amount) > 0) syntheticPayments.push({ id: 'sp-upi', payment_mode: 'UPI', amount: Number(sp.upi_amount) });
        if (Number(sp.bank_amount) > 0) syntheticPayments.push({ id: 'sp-bank', payment_mode: 'BANK', amount: Number(sp.bank_amount) });
        if (Number(sp.card_amount) > 0) syntheticPayments.push({ id: 'sp-card', payment_mode: 'CARD', amount: Number(sp.card_amount) });
        if (syntheticPayments.length > 0) invoice.payments = syntheticPayments;
      }
    }
    const hydratedTpl = hydrateTemplateRow(invoice.default_template);
    return {
      invoice: {
        ...invoice,
        default_template: hydratedTpl,
        invoice_template: hydratedTpl,
      },
    };
  });
}

async function cancelSalesInvoice({ shopId, userId, invoiceId, reason = '', ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canCancel =
      access.isOwner ||
      access.permissions?.all === true ||
      access.permissions?.pos?.delete === true ||
      access.permissions?.system?.settings === true;
    if (!canCancel) {
      const err = new Error('Forbidden: owner or delete permission required to cancel sales invoice');
      err.statusCode = 403;
      throw err;
    }

    const invRes = await client.query(
      `SELECT * FROM sales_invoices WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [invoiceId, shopId]
    );
    if (invRes.rows.length === 0) return null;
    const inv = invRes.rows[0];
    if (inv.status === 'CANCELLED') {
      const err = new Error('Invoice is already cancelled');
      err.statusCode = 409;
      throw err;
    }

    // Restore sold units (and any deducted bulk_qty) to AVAILABLE and deactivate sales_items
    const itemsRes = await client.query(
      `SELECT id, cycle_unit_id, variant_id, e_cycle_serials_json FROM sales_items
       WHERE shop_id = $1 AND COALESCE(invoice_id, sales_invoice_id) = $2 AND is_active = TRUE`,
      [shopId, invoiceId]
    );
    for (const it of itemsRes.rows) {
      const alloc = it.e_cycle_serials_json?.wholesale_allocation;
      if (alloc) {
        const frameIds = Array.isArray(alloc.frame_ids) ? alloc.frame_ids.filter(Boolean) : [];
        for (const fid of frameIds) {
          await client.query(
            `UPDATE cycle_units SET status = 'AVAILABLE', sold_at = NULL, updated_at = NOW(), sync_status = 'PENDING'
             WHERE id = $1 AND shop_id = $2`,
            [fid, shopId]
          );
        }
        const bulkRestored = Number(alloc.bulk_deducted || 0);
        if (bulkRestored > 0 && it.variant_id) {
          await client.query(
            `UPDATE cycle_variants SET bulk_qty = COALESCE(bulk_qty, 0) + $1, updated_at = NOW()
             WHERE id = $2 AND shop_id = $3`,
            [bulkRestored, it.variant_id, shopId]
          );
        }
      } else if (it.cycle_unit_id) {
        await client.query(
          `UPDATE cycle_units SET status = 'AVAILABLE', sold_at = NULL, updated_at = NOW(), sync_status = 'PENDING'
           WHERE id = $1 AND shop_id = $2`,
          [it.cycle_unit_id, shopId]
        );
      }
      await client.query(
        `UPDATE sales_items SET is_active = FALSE, updated_at = NOW(), sync_status = 'PENDING' WHERE id = $1`,
        [it.id]
      );
    }

    await client.query(
      `UPDATE warranty_records SET status = 'VOIDED', updated_at = NOW(), sync_status = 'PENDING'
       WHERE shop_id = $1 AND COALESCE(invoice_id, sales_invoice_id) = $2`,
      [shopId, invoiceId]
    );

    // Reverse recorded account balances & insert reversal ledger entries
    const payRes = await client.query(
      `SELECT * FROM payments WHERE shop_id = $1 AND sales_invoice_id = $2`,
      [shopId, invoiceId]
    );
    for (const p of payRes.rows) {
      await client.query(
        `UPDATE accounts SET current_balance = current_balance - $1, updated_at = NOW() WHERE id = $2`,
        [p.amount, p.account_id]
      );
      const revFyNow = new Date();
      const revFyStart = revFyNow.getMonth() + 1 >= 4 ? revFyNow.getFullYear() : revFyNow.getFullYear() - 1;
      const revFy = `${revFyStart}-${String((revFyStart + 1) % 100).padStart(2, '0')}`;
      const revDesc = `Reversal for cancelled ${inv.invoice_no}`;
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
           entry_date, reference_type, reference_id,
           debit_amount, credit_amount, description, narration
         )
         VALUES ($1, $2, $3, $4, $5, 'ACCOUNT', $4, CURRENT_DATE, 'SALES_CANCEL_REVERSAL', $6, 0, $7, $8, $8)`,
        [crypto.randomUUID(), shopId, inv.firm_id, p.account_id, revFy, invoiceId, p.amount, revDesc]
      );
    }

    const hasCustBal = await columnExists(client, 'customers', 'current_balance');
    if (hasCustBal) {
      await client.query(
        `UPDATE customers
         SET current_balance = GREATEST(current_balance - $1, 0),
             advance_balance = advance_balance + $2,
             updated_at = NOW()
         WHERE id = $3 AND shop_id = $4`,
        [toNumber(inv.balance_amount), toNumber(inv.advance_adjusted), inv.customer_id, shopId]
      );
    }

    const updInv = await client.query(
      `UPDATE sales_invoices
       SET status = 'CANCELLED',
           notes = COALESCE(notes || E'\\n', '') || $1,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $2 AND shop_id = $3
       RETURNING *`,
      [`Cancelled: ${String(reason || 'Owner cancellation').trim()}`, invoiceId, shopId]
    );

    await enqueueSync(client, {
      shopId,
      entityType: 'sales_invoices',
      entityId: invoiceId,
      operation: 'UPDATE',
      payload: updInv.rows[0],
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'CANCEL_INVOICE',
      recordId: invoiceId,
      oldValue: { status: inv.status, grand_total: inv.grand_total },
      newValue: { status: 'CANCELLED', reason },
      ipAddress,
      deviceId,
    });

    return { invoice: updInv.rows[0] };
  });
}

// ============================================================================
// Quotations CRUD & 1-Click Convert to Invoice
// ============================================================================

async function listQuotations({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const custNameExpr = hasCustCode ? 'COALESCE(c.full_name, c.name)' : 'c.name';
    const custMobExpr = hasCustCode ? 'COALESCE(c.mobile, c.phone)' : 'c.phone';

    const res = await client.query(
      `SELECT q.*, ${custNameExpr} AS customer_name, ${custMobExpr} AS customer_mobile
       FROM quotations q
       JOIN customers c ON c.id = q.customer_id
       WHERE q.shop_id = $1
       ORDER BY q.quotation_date DESC, q.created_at DESC
       LIMIT 100`,
      [shopId]
    );
    return { quotations: res.rows };
  });
}

async function createQuotation({ shopId, userId, firmId, payload, ipAddress, deviceId }) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    const err = new Error('At least one cycle item is required for a quotation');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const firm = await resolveFirmContext(client, shopId, firmId);
    const customer = await resolveOrCreateCustomer(client, {
      shopId,
      firmId: firm?.id || null,
      customerId: payload.customer_id || null,
      newCustomer: payload.new_customer || null,
      isWalkin: payload.is_walkin !== false,
    });

    const quotationDate = payload.quotation_date || new Date().toISOString().slice(0, 10);
    const quotationNo = payload.quotation_no
      ? String(payload.quotation_no).trim()
      : await generateNextSequenceNo(client, shopId, 'QUOTATION', quotationDate);

    let grandTotal = 0;
    const normalizedItems = items.map((it) => {
      const qty = Math.max(1, parseInt(it.qty, 10) || 1);
      const price = Math.max(0, toNumber(it.selling_price));
      const gstRate = Math.max(0, toNumber(it.gst_rate ?? 5));
      const lineTotal = toNumber(qty * price * (1 + gstRate / 100));
      grandTotal = toNumber(grandTotal + lineTotal);
      return {
        variant_id: it.variant_id,
        model_name: it.model_name || '',
        sku: it.sku || '',
        qty,
        selling_price: price,
        gst_rate: gstRate,
        line_total: lineTotal,
      };
    });

    const qId = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO quotations (
         id, shop_id, quotation_no, customer_id, quotation_date, valid_until,
         items_json, grand_total, notes, status, created_by, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, 'OPEN', $10, 'PENDING')
       RETURNING *`,
      [
        qId,
        shopId,
        quotationNo,
        customer.id,
        quotationDate,
        payload.valid_until || null,
        JSON.stringify(normalizedItems),
        payload.grand_total !== undefined ? toNumber(payload.grand_total) : grandTotal,
        payload.notes || null,
        userId,
      ]
    );
    const created = res.rows[0];

    await enqueueSync(client, {
      shopId,
      entityType: 'quotations',
      entityId: qId,
      operation: 'INSERT',
      payload: created,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'CREATE_QUOTATION',
      recordId: qId,
      newValue: created,
      ipAddress,
      deviceId,
    });

    return { quotation: created };
  });
}

async function convertQuotationToInvoice({ shopId, userId, firmId, quotationId, payload, ipAddress, deviceId }) {
  const qCheck = await withShopRls(shopId, async (client) => {
    const r = await client.query(
      `SELECT * FROM quotations WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [quotationId, shopId]
    );
    return r.rows[0] || null;
  });

  if (!qCheck) return null;
  if (qCheck.status !== 'OPEN') {
    const err = new Error(`Quotation cannot be converted; current status is ${qCheck.status}`);
    err.statusCode = 409;
    throw err;
  }

  const invoice = await createSalesInvoice({
    shopId,
    userId,
    firmId,
    payload: {
      ...payload,
      customer_id: payload.customer_id || qCheck.customer_id,
      notes: payload.notes || `Converted from ${qCheck.quotation_no}`,
    },
    ipAddress,
    deviceId,
  });

  await withShopRls(shopId, async (client) => {
    await client.query(
      `UPDATE quotations
       SET status = 'CONVERTED', converted_invoice_id = $1, updated_at = NOW(), sync_status = 'PENDING'
       WHERE id = $2 AND shop_id = $3`,
      [invoice.id, quotationId, shopId]
    );
  });

  return { invoice, quotation_id: quotationId };
}

// ============================================================================
// Sales Returns & Exchanges
// ============================================================================

async function createSalesReturn({ shopId, userId, payload, ipAddress, deviceId }) {
  const originalInvoiceId = payload.original_invoice_id;
  const cycleUnitId = payload.cycle_unit_id;
  const reason = String(payload.reason || '').trim();
  const condition = String(payload.condition || 'GOOD').toUpperCase() === 'DAMAGED' ? 'DAMAGED' : 'GOOD';
  const returnType = ['REFUND', 'CREDIT_NOTE', 'EXCHANGE'].includes(String(payload.return_type || 'REFUND').toUpperCase())
    ? String(payload.return_type || 'REFUND').toUpperCase()
    : 'REFUND';

  if (!originalInvoiceId || !cycleUnitId || !reason) {
    const err = new Error('original_invoice_id, cycle_unit_id, and reason are required');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const invRes = await client.query(
      `SELECT * FROM sales_invoices WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [originalInvoiceId, shopId]
    );
    if (invRes.rows.length === 0) return null;
    const inv = invRes.rows[0];

    const unitRes = await client.query(
      `SELECT * FROM cycle_units WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [cycleUnitId, shopId]
    );
    if (unitRes.rows.length === 0) {
      const err = new Error('Cycle unit not found');
      err.statusCode = 404;
      throw err;
    }
    const unit = unitRes.rows[0];
    if (!['SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE'].includes(String(unit.status || '').toUpperCase())) {
      const err = new Error(`Cannot process return for ${unit.frame_number}; status is ${unit.status}`);
      err.statusCode = 409;
      throw err;
    }

    const itemRes = await client.query(
      `SELECT * FROM sales_items
       WHERE shop_id = $1 AND COALESCE(invoice_id, sales_invoice_id) = $2 AND cycle_unit_id = $3 AND is_active = TRUE
       LIMIT 1`,
      [shopId, originalInvoiceId, cycleUnitId]
    );
    if (itemRes.rows.length === 0) {
      const err = new Error('Cycle unit is not an active line item on this sales invoice');
      err.statusCode = 400;
      throw err;
    }
    const item = itemRes.rows[0];

    const refundAmount =
      payload.refund_amount !== undefined && payload.refund_amount !== ''
        ? Math.max(0, toNumber(payload.refund_amount))
        : toNumber(item.line_total);
    const returnDate = payload.return_date || new Date().toISOString().slice(0, 10);

    const nextUnitStatus = condition === 'DAMAGED' ? 'DAMAGED' : 'RETURNED';
    await client.query(
      `UPDATE cycle_units SET status = $1, sold_at = NULL, updated_at = NOW(), sync_status = 'PENDING'
       WHERE id = $2 AND shop_id = $3`,
      [nextUnitStatus, cycleUnitId, shopId]
    );
    await client.query(
      `UPDATE sales_items SET is_active = FALSE, updated_at = NOW(), sync_status = 'PENDING' WHERE id = $1`,
      [item.id]
    );
    await client.query(
      `UPDATE warranty_records SET status = 'VOIDED', updated_at = NOW(), sync_status = 'PENDING'
       WHERE shop_id = $1 AND cycle_unit_id = $2 AND COALESCE(invoice_id, sales_invoice_id) = $3`,
      [shopId, cycleUnitId, originalInvoiceId]
    );

    const returnId = crypto.randomUUID();
    const retRes = await client.query(
      `INSERT INTO sales_returns (
         id, shop_id, original_invoice_id, customer_id, cycle_unit_id,
         return_date, reason, condition, return_type, exchange_invoice_id, refund_amount, status, created_by, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'COMPLETED', $12, 'PENDING')
       RETURNING *`,
      [
        returnId,
        shopId,
        originalInvoiceId,
        inv.customer_id,
        cycleUnitId,
        returnDate,
        reason,
        condition,
        returnType,
        payload.exchange_invoice_id || null,
        refundAmount,
        userId,
      ]
    );

    if (returnType === 'REFUND' && refundAmount > 0) {
      const acc = await getOrCreateAccount(client, {
        shopId,
        firmId: inv.firm_id,
        accountType: payload.refund_mode === 'UPI' ? 'UPI' : 'CASH',
      });
      await client.query(
        `UPDATE accounts SET current_balance = current_balance - $1, updated_at = NOW() WHERE id = $2`,
        [refundAmount, acc.id]
      );
      const retDtObj = new Date(returnDate);
      const retFyStart = retDtObj.getMonth() + 1 >= 4 ? retDtObj.getFullYear() : retDtObj.getFullYear() - 1;
      const retFy = `${retFyStart}-${String((retFyStart + 1) % 100).padStart(2, '0')}`;
      const retDesc = `Refund for ${unit.frame_number} (${inv.invoice_no})`;
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
           entry_date, reference_type, reference_id,
           debit_amount, credit_amount, description, narration
         )
         VALUES ($1, $2, $3, $4, $5, 'ACCOUNT', $4, $6, 'SALES_RETURN_REFUND', $7, 0, $8, $9, $9)`,
        [crypto.randomUUID(), shopId, inv.firm_id, acc.id, retFy, returnDate, returnId, refundAmount, retDesc]
      );
    } else if (returnType === 'CREDIT_NOTE' && refundAmount > 0) {
      const hasCustBal = await columnExists(client, 'customers', 'current_balance');
      if (hasCustBal) {
        const custRes = await client.query(`SELECT current_balance FROM customers WHERE id = $1`, [inv.customer_id]);
        const curBal = toNumber(custRes.rows[0]?.current_balance || 0);
        const reduceUdhar = Math.min(curBal, refundAmount);
        const addAdvance = toNumber(refundAmount - reduceUdhar);
        await client.query(
          `UPDATE customers
           SET current_balance = GREATEST(current_balance - $1, 0),
               advance_balance = advance_balance + $2,
               updated_at = NOW()
           WHERE id = $3 AND shop_id = $4`,
          [reduceUdhar, addAdvance, inv.customer_id, shopId]
        );
      }
    }

    // Update original invoice status
    const remItemsRes = await client.query(
      `SELECT COUNT(*)::int AS active_cnt FROM sales_items
       WHERE shop_id = $1 AND COALESCE(invoice_id, sales_invoice_id) = $2 AND is_active = TRUE`,
      [shopId, originalInvoiceId]
    );
    const nextInvStatus = (remItemsRes.rows[0]?.active_cnt || 0) === 0 ? 'RETURNED' : 'PARTIALLY_RETURNED';
    const nextInvBal = toNumber(Math.max(0, toNumber(inv.balance_amount) - refundAmount));

    await client.query(
      `UPDATE sales_invoices
       SET status = $1, balance_amount = $2, updated_at = NOW(), sync_status = 'PENDING'
       WHERE id = $3 AND shop_id = $4`,
      [nextInvStatus, nextInvBal, originalInvoiceId, shopId]
    );

    await enqueueSync(client, {
      shopId,
      entityType: 'sales_returns',
      entityId: returnId,
      operation: 'INSERT',
      payload: retRes.rows[0],
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'SALES_RETURN',
      recordId: originalInvoiceId,
      oldValue: { unit_status: 'SOLD', invoice_status: inv.status },
      newValue: { return: retRes.rows[0], unit_status: nextUnitStatus, invoice_status: nextInvStatus },
      ipAddress,
      deviceId,
    });

    return { sales_return: retRes.rows[0], unit_status: nextUnitStatus, invoice_status: nextInvStatus };
  });
}

async function listSalesReturns({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const custNameExpr = hasCustCode ? 'COALESCE(c.full_name, c.name)' : 'c.name';

    const res = await client.query(
      `SELECT sr.*,
              si.invoice_no,
              ${custNameExpr} AS customer_name,
              cu.frame_number,
              cm.name AS model_name
       FROM sales_returns sr
       JOIN sales_invoices si ON si.id = sr.original_invoice_id
       JOIN customers c ON c.id = sr.customer_id
       JOIN cycle_units cu ON cu.id = sr.cycle_unit_id
       JOIN cycle_variants cv ON cv.id = cu.variant_id
       JOIN cycle_models cm ON cm.id = cv.model_id
       WHERE sr.shop_id = $1
       ORDER BY sr.return_date DESC, sr.created_at DESC
       LIMIT 100`,
      [shopId]
    );
    return { returns: res.rows };
  });
}

// ============================================================================
// Warranty Check & Invoice Templates
// ============================================================================

async function checkWarrantyByFrame({ shopId, frameNo }) {
  const cleanFrame = String(frameNo || '').trim().toUpperCase();
  if (!cleanFrame) return { found: false, warranties: [] };

  return withShopRls(shopId, async (client) => {
    const hasCustCode = await columnExists(client, 'customers', 'customer_code');
    const custNameExpr = hasCustCode ? 'COALESCE(c.full_name, c.name)' : 'c.name';
    const custMobExpr = hasCustCode ? 'COALESCE(c.mobile, c.phone)' : 'c.phone';

    const unitRes = await client.query(
      `SELECT cu.id, cu.frame_number, cu.battery_no, cu.motor_no, cu.charger_no, cu.status, cu.sold_at,
              cm.name AS model_name, b.name AS brand_name, COALESCE(cv.sku_code, cv.sku) AS sku
       FROM cycle_units cu
       JOIN cycle_variants cv ON cv.id = cu.variant_id
       JOIN cycle_models cm ON cm.id = cv.model_id
       JOIN brands b ON b.id = cm.brand_id
       WHERE cu.shop_id = $1 AND UPPER(cu.frame_number) = $2
       LIMIT 1`,
      [shopId, cleanFrame]
    );
    if (unitRes.rows.length === 0) return { found: false, warranties: [] };
    const unit = unitRes.rows[0];

    const wRes = await client.query(
      `SELECT wr.*,
              si.invoice_no, si.invoice_date,
              ${custNameExpr} AS customer_name, ${custMobExpr} AS customer_mobile,
              GREATEST(0, (COALESCE(wr.end_date, wr.expiry_date) - CURRENT_DATE))::int AS days_remaining
       FROM warranty_records wr
       LEFT JOIN sales_invoices si ON si.id = COALESCE(wr.invoice_id, wr.sales_invoice_id)
       LEFT JOIN customers c ON c.id = wr.customer_id
       WHERE wr.shop_id = $1 AND wr.cycle_unit_id = $2
       ORDER BY wr.created_at DESC`,
      [shopId, unit.id]
    );

    return {
      found: true,
      unit,
      warranties: wRes.rows,
    };
  });
}

async function listTemplates({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT * FROM invoice_templates WHERE shop_id = $1 ORDER BY is_default DESC, created_at ASC`,
      [shopId]
    );
    return { templates: res.rows.map(hydrateTemplateRow) };
  });
}

async function saveTemplate({ shopId, userId, payload, ipAddress, deviceId }) {
  const norm = normalizeTemplatePayload({
    ...payload,
    template_name: payload.template_name || 'Custom Invoice Template',
  });

  return withShopRls(shopId, async (client) => {
    if (norm.is_default) {
      await client.query(`UPDATE invoice_templates SET is_default = FALSE WHERE shop_id = $1`, [shopId]);
    }

    let template;
    if (payload.id) {
      const upd = await client.query(
        `UPDATE invoice_templates
         SET template_name = $1,
             paper_size = $2,
             layout_style = $3,
             logo_config_json = $4::jsonb,
             visible_fields_json = $5::jsonb,
             header_footer_json = $6::jsonb,
             terms_and_conditions = $7,
             config_json = $8::jsonb,
             is_default = COALESCE($9, is_default),
             updated_at = NOW(),
             sync_status = 'PENDING'
         WHERE id = $10 AND shop_id = $11
         RETURNING *`,
        [
          norm.template_name,
          norm.paper_size,
          norm.layout_style,
          JSON.stringify(norm.logo_config_json),
          JSON.stringify(norm.visible_fields_json),
          JSON.stringify(norm.header_footer_json),
          norm.terms_and_conditions,
          JSON.stringify(norm.config_json),
          typeof norm.is_default === 'boolean' ? norm.is_default : null,
          payload.id,
          shopId,
        ]
      );
      template = hydrateTemplateRow(upd.rows[0]);
    }

    if (!template) {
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
          norm.firm_id || null,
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
      template = hydrateTemplateRow(ins.rows[0]);
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'invoice_templates',
      entityId: template.id,
      operation: payload.id ? 'UPDATE' : 'INSERT',
      payload: template,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'SAVE_INVOICE_TEMPLATE',
      recordId: template.id,
      newValue: template,
      ipAddress,
      deviceId,
    });

    return { template };
  });
}

async function applyCustomerEditUpdates(client, { shopId, firmId, inv, payload }) {
  const editName = String(
    payload.customer_name !== undefined
      ? payload.customer_name
      : payload.new_customer?.full_name || payload.new_customer?.name || ''
  ).trim();
  const editMobile = String(
    payload.customer_mobile !== undefined
      ? payload.customer_mobile
      : payload.new_customer?.mobile || payload.new_customer?.phone || ''
  ).trim();
  const editAddress =
    payload.customer_address !== undefined
      ? String(payload.customer_address || '').trim()
      : payload.new_customer?.address !== undefined
        ? String(payload.new_customer.address || '').trim()
        : undefined;
  const editSalesman = payload.salesman_name !== undefined ? String(payload.salesman_name || '').trim() : undefined;

  let nextCustomer = null;

  if (payload.customer_id && payload.customer_id !== inv.customer_id) {
    nextCustomer = await resolveOrCreateCustomer(client, {
      shopId,
      firmId,
      customerId: payload.customer_id,
      newCustomer: null,
      isWalkin: false,
    });
  } else if (payload.is_walkin === true && !editName && !editMobile) {
    nextCustomer = await resolveOrCreateCustomer(client, {
      shopId,
      firmId,
      customerId: null,
      newCustomer: null,
      isWalkin: true,
    });
  } else if (editName || editMobile || editAddress !== undefined) {
    const currRes = await client.query(`SELECT * FROM customers WHERE id = $1 AND shop_id = $2 LIMIT 1`, [
      inv.customer_id,
      shopId,
    ]);
    const currCust = currRes.rows[0];
    const isCurrentWalkin = Boolean(currCust?.is_walkin) || /^walk-?in customer$/i.test(String(currCust?.full_name || currCust?.name || '').trim());

    if (currCust && !isCurrentWalkin) {
      const currentMob = String(currCust.mobile || currCust.phone || '').trim();
      if (editMobile && editMobile !== currentMob) {
        const otherRes = await client.query(
          `SELECT * FROM customers WHERE shop_id = $1 AND (mobile = $2 OR phone = $2) AND id != $3 LIMIT 1`,
          [shopId, editMobile, currCust.id]
        );
        if (otherRes.rows.length > 0) {
          nextCustomer = otherRes.rows[0];
        }
      }

      const targetId = nextCustomer ? nextCustomer.id : currCust.id;
      const updCust = await client.query(
        `UPDATE customers
         SET name = COALESCE(NULLIF($1, ''), name),
             full_name = COALESCE(NULLIF($1, ''), full_name),
             phone = COALESCE(NULLIF($2, ''), phone),
             mobile = COALESCE(NULLIF($2, ''), mobile),
             address = CASE WHEN $3::text IS NOT NULL THEN NULLIF($3::text, '') ELSE address END,
             updated_at = NOW()
         WHERE id = $4 AND shop_id = $5
         RETURNING *`,
        [editName || null, editMobile || null, editAddress !== undefined ? editAddress : null, targetId, shopId]
      );
      nextCustomer = updCust.rows[0] || nextCustomer || currCust;
    } else if (editName && !/^walk-?in customer$/i.test(editName)) {
      nextCustomer = await resolveOrCreateCustomer(client, {
        shopId,
        firmId,
        customerId: null,
        newCustomer: {
          full_name: editName,
          mobile: editMobile || null,
          address: editAddress || null,
        },
        isWalkin: false,
      });
    } else if (editMobile) {
      nextCustomer = await resolveOrCreateCustomer(client, {
        shopId,
        firmId,
        customerId: null,
        newCustomer: {
          full_name: editName || 'Customer',
          mobile: editMobile,
          address: editAddress || null,
        },
        isWalkin: false,
      });
    } else {
      nextCustomer = currCust || { id: inv.customer_id };
    }
  } else {
    const currRes = await client.query(`SELECT * FROM customers WHERE id = $1 AND shop_id = $2 LIMIT 1`, [
      inv.customer_id,
      shopId,
    ]);
    nextCustomer = currRes.rows[0] || { id: inv.customer_id };
  }

  const prevDelivery = inv.delivery_details_json && typeof inv.delivery_details_json === 'object' ? inv.delivery_details_json : {};
  const nextDelivery = { ...prevDelivery };
  if (editName) nextDelivery.customer_name_snapshot = editName;
  else if (nextCustomer?.full_name || nextCustomer?.name) {
    nextDelivery.customer_name_snapshot = nextCustomer.full_name || nextCustomer.name;
  }
  if (editMobile) nextDelivery.customer_mobile_snapshot = editMobile;
  else if (nextCustomer?.mobile || nextCustomer?.phone) {
    nextDelivery.customer_mobile_snapshot = nextCustomer.mobile || nextCustomer.phone;
  }
  if (editAddress !== undefined) nextDelivery.customer_address_snapshot = editAddress;
  if (editSalesman !== undefined) nextDelivery.salesman_name = editSalesman;

  return { nextCustomer, nextDelivery };
}

async function updateSalesInvoice({ shopId, userId, invoiceId, payload = {}, ipAddress, deviceId }) {
  const fullUpdated = await withShopRls(shopId, async (client) => {
    const invRes = await client.query(
      `SELECT * FROM sales_invoices WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [invoiceId, shopId]
    );
    if (invRes.rows.length === 0) return null;
    const inv = invRes.rows[0];
    if (['CANCELLED', 'RETURNED'].includes(inv.status)) {
      const err = new Error(`Cannot edit a ${inv.status} invoice`);
      err.statusCode = 400;
      throw err;
    }

    const oldBalance = toNumber(inv.balance_amount);
    const hasFullItems = Array.isArray(payload.items);

    // Lightweight update path (backward compatible when items are omitted)
    if (!hasFullItems) {
      const { nextCustomer, nextDelivery } = await applyCustomerEditUpdates(client, {
        shopId,
        firmId: inv.firm_id,
        inv,
        payload,
      });
      const nextCustomerId = nextCustomer?.id || payload.customer_id || inv.customer_id;
      const nextDiscount =
        payload.discount_amount !== undefined ? Math.max(0, toNumber(payload.discount_amount)) : toNumber(inv.discount_amount);
      const nextNotes = payload.notes !== undefined ? String(payload.notes || '').trim() || null : inv.notes;

      const subtotal = toNumber(inv.subtotal);
      const gstTotal = toNumber(inv.gst_amount || inv.cgst_amount + inv.sgst_amount + inv.igst_amount);
      const addCharges = toNumber(inv.additional_charges);
      const roundOff = toNumber(inv.round_off);
      const nextGrandTotal = Math.max(0, toNumber(subtotal - nextDiscount + gstTotal + addCharges + roundOff));

      let cashPaid = 0;
      let upiPaid = 0;
      let bankPaid = 0;
      let cardPaid = 0;
      let paymentsReplaced = false;

      if (payload.payment_splits || payload.split_payments) {
        const sp = payload.payment_splits || payload.split_payments;
        cashPaid = Math.max(0, toNumber(sp.cash_amount));
        upiPaid = Math.max(0, toNumber(sp.upi_amount));
        bankPaid = Math.max(0, toNumber(sp.bank_amount));
        cardPaid = Math.max(0, toNumber(sp.card_amount));
        paymentsReplaced = true;
      }

      const advAdj = toNumber(inv.advance_adjusted);
      const nextPaidAmount = paymentsReplaced
        ? toNumber(cashPaid + upiPaid + bankPaid + cardPaid + advAdj)
        : toNumber(inv.paid_amount);
      if (nextPaidAmount > nextGrandTotal + 0.01) {
        const err = new Error('Total paid amount cannot exceed updated grand total');
        err.statusCode = 400;
        throw err;
      }

      const nextBalance = Math.max(0, toNumber(nextGrandTotal - nextPaidAmount));
      const nextPayStatus = nextBalance <= 0.01 ? 'PAID' : nextPaidAmount > 0 ? 'PARTIAL' : 'UNPAID';

      if (paymentsReplaced) {
        const oldPays = await client.query(
          `SELECT * FROM payments WHERE shop_id = $1 AND sales_invoice_id = $2`,
          [shopId, invoiceId]
        );
        for (const p of oldPays.rows) {
          await client.query(`UPDATE accounts SET current_balance = current_balance - $1, updated_at = NOW() WHERE id = $2`, [p.amount, p.account_id]);
        }
        await client.query(`DELETE FROM payments WHERE shop_id = $1 AND sales_invoice_id = $2`, [shopId, invoiceId]);

        const accs = await client.query(`SELECT id, account_type FROM accounts WHERE shop_id = $1 AND is_active = TRUE`, [shopId]);
        const cashAcc = accs.rows.find((a) => a.account_type === 'CASH')?.id || accs.rows[0]?.id;
        const bankAcc = accs.rows.find((a) => ['UPI', 'BANK'].includes(a.account_type))?.id || cashAcc;

        const legs = [
          { mode: 'CASH', amount: cashPaid, accountId: cashAcc },
          { mode: 'UPI', amount: upiPaid, accountId: bankAcc },
          { mode: 'BANK_TRANSFER', amount: bankPaid, accountId: bankAcc },
          { mode: 'CARD', amount: cardPaid, accountId: bankAcc },
        ].filter((l) => l.amount > 0 && l.accountId);

        for (const leg of legs) {
          const payId = crypto.randomUUID();
          await client.query(
            `INSERT INTO payments (
               id, shop_id, firm_id, party_type, customer_id, sales_invoice_id, account_id,
               payment_no, payment_date, payment_mode, amount, notes, created_by
             )
             VALUES ($1, $2, $3, 'CUSTOMER', $4, $5, $6, $7, CURRENT_DATE, $8, $9, $10, $11)`,
            [payId, shopId, inv.firm_id, nextCustomerId, invoiceId, leg.accountId, `PAY-${payId.slice(0, 8).toUpperCase()}`, leg.mode, leg.amount, `Updated bill ${inv.invoice_no}`, userId]
          );
          await client.query(`UPDATE accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2`, [leg.amount, leg.accountId]);
        }
      }

      const hasCustBal = await columnExists(client, 'customers', 'current_balance');
      if (hasCustBal) {
        if (nextCustomerId === inv.customer_id) {
          const delta = toNumber(nextBalance - oldBalance);
          if (delta !== 0) {
            await client.query(
              `UPDATE customers SET current_balance = GREATEST(current_balance + $1, 0), updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
              [delta, nextCustomerId, shopId]
            );
          }
        } else {
          await client.query(
            `UPDATE customers SET current_balance = GREATEST(current_balance - $1, 0), updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [oldBalance, inv.customer_id, shopId]
          );
          await client.query(
            `UPDATE customers SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [nextBalance, nextCustomerId, shopId]
          );
        }
      }

      const updInv = await client.query(
        `UPDATE sales_invoices
         SET customer_id = $1,
             discount_amount = $2,
             grand_total = $3,
             total_amount = $3,
             paid_amount = $4,
             balance_amount = $5,
             payment_status = $6,
             notes = $7,
             delivery_details_json = $8::jsonb,
             updated_at = NOW(),
             sync_status = 'PENDING'
         WHERE id = $9 AND shop_id = $10
         RETURNING *`,
        [
          nextCustomerId,
          nextDiscount,
          nextGrandTotal,
          nextPaidAmount,
          nextBalance,
          nextPayStatus,
          nextNotes,
          JSON.stringify(nextDelivery),
          invoiceId,
          shopId,
        ]
      );

      await enqueueSync(client, {
        shopId,
        entityType: 'sales_invoices',
        entityId: invoiceId,
        operation: 'UPDATE',
        payload: updInv.rows[0],
      });
      await recordAuditLog(client, {
        shopId,
        userId,
        moduleName: 'SALES',
        actionType: 'INVOICE_EDITED',
        recordId: invoiceId,
        oldValue: { invoice_number: inv.invoice_no, grand_total: inv.grand_total, discount_amount: inv.discount_amount, balance_amount: inv.balance_amount },
        newValue: { invoice_number: inv.invoice_no, grand_total: nextGrandTotal, discount_amount: nextDiscount, balance_amount: nextBalance, notes: nextNotes },
        ipAddress,
        deviceId,
      });

      return true;
    }

    // Full Atomic Invoice Edit (with items, stock swap, customer, tax, custom fields & payment reconciliation)
    const rawItems = payload.items;
    if (rawItems.length === 0) {
      const err = new Error('At least one cycle item is required when editing an invoice');
      err.statusCode = 400;
      throw err;
    }
    for (const item of rawItems) {
      if (item.selling_price !== undefined && toNumber(item.selling_price) < 0) {
        const err = new Error('Selling price cannot be negative');
        err.statusCode = 400;
        throw err;
      }
      if (item.item_discount !== undefined && toNumber(item.item_discount) < 0) {
        const err = new Error('Item discount cannot be negative');
        err.statusCode = 400;
        throw err;
      }
    }

    const firmId = payload.firm_id || inv.firm_id;
    const firmRes = await client.query(
      `SELECT f.id, f.legal_name, f.trade_name, f.gst_registration_type, f.gstin, f.state, f.state_code
       FROM firms f
       JOIN shop_firm_map sfm ON sfm.firm_id = f.id
       WHERE f.id = $1 AND sfm.shop_id = $2 LIMIT 1`,
      [firmId, shopId]
    );
    const firm = firmRes.rows[0];
    if (!firm) {
      const err = new Error('Selected firm not found for this shop');
      err.statusCode = 400;
      throw err;
    }

    const shopRes = await client.query(
      `SELECT id, state, approval_rules_json, custom_bill_fields FROM shops WHERE id = $1 LIMIT 1`,
      [shopId]
    );
    const shopRow = shopRes.rows[0] || { state: 'Maharashtra', approval_rules_json: {} };
    const fieldDefinitions = Array.isArray(shopRow.custom_bill_fields) ? shopRow.custom_bill_fields : [];
    const suppliedFieldValues =
      payload.custom_field_values !== undefined ? payload.custom_field_values : inv.custom_field_values || {};
    if (!suppliedFieldValues || typeof suppliedFieldValues !== 'object' || Array.isArray(suppliedFieldValues)) {
      const err = new Error('custom_field_values must be an object');
      err.statusCode = 400;
      throw err;
    }
    const customFieldValues = {};
    for (const field of fieldDefinitions) {
      if (!field.active) continue;
      const value = suppliedFieldValues[field.id];
      const hasValue = value !== undefined && value !== null && String(value).trim() !== '';
      if (field.required && !hasValue) {
        const err = new Error(`${field.label} is required`);
        err.statusCode = 400;
        throw err;
      }
      if (!hasValue) continue;
      if (!['text', 'number', 'select', 'date'].includes(field.field_type)) continue;
      if (field.field_type === 'select' && !field.options?.includes(String(value))) {
        const err = new Error(`Invalid value for ${field.label}`);
        err.statusCode = 400;
        throw err;
      }
      if (field.field_type === 'number' && !Number.isFinite(Number(value))) {
        const err = new Error(`${field.label} must be a number`);
        err.statusCode = 400;
        throw err;
      }
      if (
        field.field_type === 'date' &&
        (!/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ||
          Number.isNaN(Date.parse(value)) ||
          new Date(value).toISOString().slice(0, 10) !== String(value))
      ) {
        const err = new Error(`${field.label} must be a valid date`);
        err.statusCode = 400;
        throw err;
      }
      customFieldValues[field.id] = String(value).trim();
    }

    // Resolve customer & snapshot overrides
    const { nextCustomer, nextDelivery } = await applyCustomerEditUpdates(client, {
      shopId,
      firmId: firm.id,
      inv,
      payload,
    });

    // 1. Restore previous stock units linked to this invoice
    const oldItemsRes = await client.query(
      `SELECT cycle_unit_id FROM sales_items WHERE sales_invoice_id = $1 AND shop_id = $2`,
      [invoiceId, shopId]
    );
    for (const oldIt of oldItemsRes.rows) {
      if (oldIt.cycle_unit_id) {
        await client.query(
          `UPDATE cycle_units
           SET status = 'AVAILABLE', sold_at = NULL, updated_at = NOW(), sync_status = 'PENDING'
           WHERE id = $1 AND shop_id = $2`,
          [oldIt.cycle_unit_id, shopId]
        );
      }
    }
    await client.query(`DELETE FROM warranty_records WHERE sales_invoice_id = $1 AND shop_id = $2`, [
      invoiceId,
      shopId,
    ]);
    await client.query(`DELETE FROM sales_items WHERE sales_invoice_id = $1 AND shop_id = $2`, [
      invoiceId,
      shopId,
    ]);

    // 2. Validate & lock updated stock units
    const lockedUnits = [];
    for (const item of rawItems) {
      let unit;
      if (item.cycle_unit_id) {
        const unitRes = await client.query(
          `SELECT cu.id, cu.variant_id, cu.frame_number, cu.battery_no, cu.charger_no, cu.motor_no, cu.controller_no,
                  cu.status, cu.landing_cost, cu.selling_price, cu.mrp,
                  cm.hsn_code, COALESCE(cm.gst_rate, cv.default_gst_rate, 5.00) AS default_gst_rate,
                  COALESCE(cm.warranty_months, 12) AS warranty_months,
                  COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric
           FROM cycle_units cu
           JOIN cycle_variants cv ON cv.id = cu.variant_id
           JOIN cycle_models cm ON cm.id = cv.model_id
           WHERE cu.id = $1 AND cu.shop_id = $2
           FOR UPDATE OF cu`,
          [item.cycle_unit_id, shopId]
        );
        if (unitRes.rows.length === 0) {
          const err = new Error(`Cycle unit not found: ${item.cycle_unit_id}`);
          err.statusCode = 404;
          throw err;
        }
        unit = unitRes.rows[0];
        if (unit.status !== 'AVAILABLE') {
          const err = new Error(`Frame number ${unit.frame_number} is already sold or unavailable (${unit.status})`);
          err.statusCode = 409;
          throw err;
        }
      } else {
        unit = await resolveOrCreateManualCycleUnit(client, { shopId, firmId: firm.id, item });
      }

      lockedUnits.push({
        unit,
        selling_price: item.selling_price !== undefined ? item.selling_price : unit.selling_price || unit.mrp,
        item_discount: item.item_discount || 0,
        gst_rate: item.gst_rate !== undefined ? item.gst_rate : unit.default_gst_rate,
        hsn_code: item.hsn_code || unit.hsn_code || '87120010',
      });
    }

    const billingMode = payload.billing_mode || payload.tax_mode || inv.billing_mode || 'GST';
    const placeOfSupply = String(payload.place_of_supply || nextCustomer.state || shopRow.state || 'Maharashtra').trim();
    const intraState = normalizeState(shopRow.state) === normalizeState(placeOfSupply);
    const splitPayload = payload.split_payments || payload.payment_splits || {};

    const calc = calculateSalesTotals({
      lineItems: lockedUnits,
      billingMode,
      intraState,
      discountType: payload.discount_type || inv.discount_type || 'FLAT',
      discountValue:
        payload.discount_value !== undefined
          ? payload.discount_value
          : payload.discount_amount !== undefined
          ? payload.discount_amount
          : inv.discount_value || 0,
      additionalCharges:
        payload.additional_charges !== undefined ? payload.additional_charges : inv.additional_charges || 0,
      roundOff: payload.round_off !== undefined ? payload.round_off : inv.round_off || 0,
      advanceAdjusted: payload.advance_adjusted !== undefined ? payload.advance_adjusted : inv.advance_adjusted || 0,
      splitPayments: splitPayload,
    });

    applyDefensivePaymentRounding(calc);

    const rawDate = payload.invoice_date || inv.invoice_date || new Date();
    const nextDate = rawDate instanceof Date ? rawDate.toISOString() : String(rawDate);
    const dateOnly = new Date(nextDate).toISOString().slice(0, 10);
    const gstModeCol =
      calc.billingMode === 'COMPOSITION' ? 'COMPOSITION' : calc.billingMode === 'NON_GST' ? 'NON_GST' : 'REGULAR';
    const nextNotes = payload.notes !== undefined ? String(payload.notes || '').trim() || null : inv.notes;

    // 3. Reverse old payments & ledger entries, then record updated split payments
    const oldPays = await client.query(
      `SELECT * FROM payments WHERE shop_id = $1 AND sales_invoice_id = $2`,
      [shopId, invoiceId]
    );
    for (const p of oldPays.rows) {
      await client.query(
        `UPDATE accounts SET current_balance = current_balance - $1, updated_at = NOW() WHERE id = $2`,
        [p.amount, p.account_id]
      );
    }
    await client.query(`DELETE FROM payments WHERE shop_id = $1 AND sales_invoice_id = $2`, [shopId, invoiceId]);
    await client.query(
      `DELETE FROM ledger_entries WHERE shop_id = $1 AND reference_id = $2 AND reference_type IN ('SALES_RECEIPT', 'SALES_INVOICE')`,
      [shopId, invoiceId]
    );

    const paymentLegs = [
      { mode: 'CASH', accType: 'CASH', amount: calc.cash_amount, accId: splitPayload.cash_account_id, ref: null },
      { mode: 'UPI', accType: 'UPI', amount: calc.upi_amount, accId: splitPayload.upi_account_id, ref: splitPayload.upi_reference || null },
      { mode: 'BANK_TRANSFER', accType: 'BANK', amount: calc.bank_amount, accId: splitPayload.bank_account_id, ref: splitPayload.bank_reference || null },
      { mode: 'CARD', accType: 'CARD', amount: calc.card_amount, accId: splitPayload.card_account_id, ref: splitPayload.card_reference || null },
    ];

    const invDateObj = new Date(dateOnly);
    const fyStart = invDateObj.getMonth() + 1 >= 4 ? invDateObj.getFullYear() : invDateObj.getFullYear() - 1;
    const fyStr = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;

    for (const leg of paymentLegs) {
      if (leg.amount <= 0) continue;
      const acc = await getOrCreateAccount(client, {
        shopId,
        firmId: firm.id,
        accountType: leg.accType,
        preferredAccountId: leg.accId,
      });
      const payId = crypto.randomUUID();
      const payNo = `REC-${dateOnly.replace(/-/g, '')}-${payId.slice(0, 6).toUpperCase()}`;
      await client.query(
        `INSERT INTO payments (
           id, shop_id, firm_id, account_id, payment_no, payment_type,
           party_type, party_id, customer_id, sales_invoice_id,
           payment_date, payment_mode, amount, reference_number, notes, created_by
         )
         VALUES ($1, $2, $3, $4, $5, 'RECEIPT', 'CUSTOMER', $6, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [
          payId,
          shopId,
          firm.id,
          acc.id,
          payNo,
          nextCustomer.id,
          invoiceId,
          dateOnly,
          leg.mode,
          leg.amount,
          leg.ref || inv.invoice_no,
          `Edited receipt (${leg.mode}) for ${inv.invoice_no}`,
          userId,
        ]
      );
      await client.query(
        `UPDATE accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2`,
        [leg.amount, acc.id]
      );
      await client.query(
        `INSERT INTO ledger_entries (
           id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
           entry_date, reference_type, reference_id,
           debit_amount, credit_amount, description, narration
         )
         VALUES ($1, $2, $3, $4, $5, 'ACCOUNT', $4, $6, 'SALES_RECEIPT', $7, $8, 0, $9, $9)`,
        [
          crypto.randomUUID(),
          shopId,
          firm.id,
          acc.id,
          fyStr,
          dateOnly,
          invoiceId,
          leg.amount,
          `Edited receipt ${inv.invoice_no} (${leg.mode})`,
        ]
      );
    }

    // 4. Reconcile customer Udhar balance
    const hasCustBal = await columnExists(client, 'customers', 'current_balance');
    if (hasCustBal) {
      if (nextCustomer.id === inv.customer_id) {
        const delta = toNumber(calc.balance_amount - oldBalance);
        if (delta !== 0) {
          await client.query(
            `UPDATE customers SET current_balance = GREATEST(current_balance + $1, 0), updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [delta, nextCustomer.id, shopId]
          );
        }
      } else {
        await client.query(
          `UPDATE customers SET current_balance = GREATEST(current_balance - $1, 0), updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
          [oldBalance, inv.customer_id, shopId]
        );
        if (calc.balance_amount > 0) {
          await client.query(
            `UPDATE customers SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
            [calc.balance_amount, nextCustomer.id, shopId]
          );
        }
      }
    }

    // 5. Update sales_invoices header (preserving invoice_no / invoice_number)
    const updInv = await client.query(
      `UPDATE sales_invoices
       SET firm_id = $1,
           customer_id = $2,
           billing_mode = $3,
           invoice_date = $4::timestamptz,
           gst_mode = $5,
           subtotal = $6,
           discount_type = $7,
           discount_value = $8,
           discount_amount = $9,
           additional_charges = $10,
           taxable_amount = $11,
           cgst_amount = $12,
           sgst_amount = $13,
           igst_amount = $14,
           round_off = $15,
           grand_total = $16,
           total_amount = $16,
           advance_adjusted = $17,
           paid_amount = $18,
           balance_amount = $19,
           payment_status = $20,
           custom_field_values = $21::jsonb,
           notes = $22,
           delivery_details_json = $23::jsonb,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $24 AND shop_id = $25
       RETURNING *`,
      [
        firm.id,
        nextCustomer.id,
        calc.billingMode,
        nextDate,
        gstModeCol,
        calc.subtotal,
        calc.discount_type,
        calc.discount_value,
        calc.total_discount,
        calc.additional_charges,
        calc.taxable_amount,
        calc.cgst_amount,
        calc.sgst_amount,
        calc.igst_amount,
        calc.round_off,
        calc.grand_total,
        calc.advance_adjusted,
        calc.paid_amount,
        calc.balance_amount,
        calc.payment_status,
        JSON.stringify(customFieldValues),
        nextNotes,
        JSON.stringify(nextDelivery),
        invoiceId,
        shopId,
      ]
    );

    // 6. Insert updated sales_items, lock cycle_units as SOLD, and regenerate warranty_records
    for (const line of calc.computedItems) {
      const u = line.unit;
      const serialsJson =
        u.is_electric || u.battery_no || u.charger_no || u.motor_no || u.controller_no
          ? {
              battery_no: u.battery_no || null,
              charger_no: u.charger_no || null,
              motor_no: u.motor_no || null,
              controller_no: u.controller_no || null,
            }
          : null;

      await client.query(
        `INSERT INTO sales_items (
           id, shop_id, sales_invoice_id, invoice_id, cycle_unit_id, variant_id,
           frame_number_snapshot, e_cycle_serials_json, hsn_code, unit_uqc,
           quantity, qty, unit_price, selling_price, discount_amount, item_discount,
           gst_rate, gst_amount, total_amount, line_total, is_active, sync_status
         )
         VALUES (
           $1, $2, $3, $3, $4, $5,
           $6, $7::jsonb, $8, 'PCS',
           1, 1, $9, $9, $10, $10,
           $11, $12, $13, $13, TRUE, 'PENDING'
         )`,
        [
          crypto.randomUUID(),
          shopId,
          invoiceId,
          u.id,
          u.variant_id,
          u.frame_number,
          serialsJson ? JSON.stringify(serialsJson) : null,
          line.hsn_code,
          line.selling_price,
          line.item_discount,
          line.gst_rate,
          line.gst_amount,
          line.line_total,
        ]
      );

      await client.query(
        `UPDATE cycle_units SET status = 'SOLD', sold_at = NOW(), updated_at = NOW(), sync_status = 'PENDING'
         WHERE id = $1 AND shop_id = $2`,
        [u.id, shopId]
      );

      const wMonths = Math.max(1, parseInt(u.warranty_months, 10) || 12);
      const endObj = new Date(dateOnly);
      endObj.setMonth(endObj.getMonth() + wMonths);
      const endDt = endObj.toISOString().slice(0, 10);
      const warrantyTypes = u.is_electric
        ? ['FULL_CYCLE', 'E_CYCLE_BATTERY', 'E_CYCLE_MOTOR']
        : ['FULL_CYCLE'];

      for (const wType of warrantyTypes) {
        await client.query(
          `INSERT INTO warranty_records (
             id, shop_id, customer_id, cycle_unit_id, sales_invoice_id, invoice_id,
             warranty_type, warranty_months, start_date, expiry_date, end_date, status, sync_status
           )
           VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9, $9, 'ACTIVE', 'PENDING')`,
          [crypto.randomUUID(), shopId, nextCustomer.id, u.id, invoiceId, wType, wMonths, dateOnly, endDt]
        );
      }
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'sales_invoices',
      entityId: invoiceId,
      operation: 'UPDATE',
      payload: updInv.rows[0],
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'INVOICE_EDITED',
      recordId: invoiceId,
      oldValue: {
        invoice_number: inv.invoice_no,
        customer_id: inv.customer_id,
        grand_total: toNumber(inv.grand_total),
        balance_amount: oldBalance,
      },
      newValue: {
        invoice_number: inv.invoice_no,
        customer_id: nextCustomer.id,
        grand_total: calc.grand_total,
        balance_amount: calc.balance_amount,
      },
      ipAddress,
      deviceId,
    });

    return true;
  });

  if (!fullUpdated) return null;
  return getSalesInvoiceById({ shopId, invoiceId });
}

async function deleteSalesInvoice({ shopId, userId, invoiceId, reason = '', ipAddress, deviceId }) {
  const result = await cancelSalesInvoice({
    shopId,
    userId,
    invoiceId,
    reason: `Deleted: ${reason}`,
    ipAddress,
    deviceId,
  });
  if (!result) return null;

  await withShopRls(shopId, async (client) => {
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SALES',
      actionType: 'INVOICE_DELETED',
      recordId: invoiceId,
      oldValue: { invoice_no: result.invoice.invoice_no },
      newValue: { status: 'CANCELLED', reason },
      ipAddress,
      deviceId,
    });
  });

  return result;
}

async function listEstimations({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const r = await client.query(
      `SELECT e.*,
              (SELECT COUNT(*)::int FROM estimation_items ei WHERE ei.estimation_id = e.id) AS items_count
       FROM estimations e
       WHERE e.shop_id = $1
       ORDER BY e.created_at DESC
       LIMIT 100`,
      [shopId]
    );
    return { estimations: r.rows };
  });
}

async function getEstimationById({ shopId, estimationId }) {
  return withShopRls(shopId, async (client) => {
    const estRes = await client.query(
      `SELECT e.*,
              sh.name AS shop_name,
              COALESCE(sh.legal_name, sh.name) AS shop_legal_name,
              sh.address AS shop_address,
              sh.city AS shop_city,
              sh.state AS shop_state,
              sh.pincode AS shop_pincode,
              sh.phone AS shop_phone,
              sh.gstin AS shop_gstin,
              sh.logo_url AS shop_logo_url,
              CASE
                WHEN LOWER(TRIM(COALESCE(f.legal_name, ''))) IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                  AND LOWER(TRIM(COALESCE(sh.name, ''))) NOT IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                THEN COALESCE(sh.legal_name, sh.name)
                ELSE COALESCE(f.legal_name, sh.legal_name, sh.name)
              END AS firm_legal_name,
              CASE
                WHEN LOWER(TRIM(COALESCE(f.trade_name, f.legal_name, ''))) IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                  AND LOWER(TRIM(COALESCE(sh.name, ''))) NOT IN ('', 'demo', 'demo cycle works', 'demo cycle mart')
                THEN sh.name
                ELSE COALESCE(f.trade_name, f.legal_name, sh.name)
              END AS firm_trade_name,
              f.gstin AS firm_gstin,
              f.gst_registration_type AS firm_gst_type,
              f.address AS firm_address,
              c.address AS customer_address,
              COALESCE(c.city, c.village_city) AS customer_city
       FROM estimations e
       JOIN shops sh ON sh.id = e.shop_id
       LEFT JOIN firms f ON f.id = COALESCE(
         e.firm_id,
         (SELECT firm_id FROM shop_firm_map WHERE shop_id = e.shop_id ORDER BY is_default DESC LIMIT 1)
       )
       LEFT JOIN customers c ON c.id = e.customer_id
       WHERE e.id = $1 AND e.shop_id = $2
       LIMIT 1`,
      [estimationId, shopId]
    );
    if (estRes.rows.length === 0) return null;
    const itemsRes = await client.query(
      `SELECT ei.*,
              COALESCE(ei.frame_number, cu.frame_number) AS frame_number,
              COALESCE(cv.color, cm.variant_color) AS color,
              COALESCE(b.name, '') AS brand_name,
              COALESCE(cm.name, '') AS model_name
       FROM estimation_items ei
       LEFT JOIN cycle_units cu ON cu.id = ei.unit_id
       LEFT JOIN cycle_variants cv ON cv.id = cu.variant_id
       LEFT JOIN cycle_models cm ON cm.id = COALESCE(ei.model_id, cv.model_id)
       LEFT JOIN brands b ON b.id = cm.brand_id
       WHERE ei.estimation_id = $1 AND ei.shop_id = $2
       ORDER BY ei.id ASC`,
      [estimationId, shopId]
    );
    return { estimation: { ...estRes.rows[0], items: itemsRes.rows } };
  });
}

async function createEstimation({ shopId, userId, firmId = null, payload = {} }) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    const err = new Error('At least one cycle item is required for an estimation');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const estId = crypto.randomUUID();
    const dateStr = (payload.estimate_date || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
    const countRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM estimations WHERE shop_id = $1`,
      [shopId]
    );
    const seq = String((countRes.rows[0]?.cnt || 0) + 1).padStart(3, '0');
    const estimateNo = `EST-${dateStr}-${seq}`;

    let subtotal = 0;
    let taxAmount = 0;
    const normalizedItems = items.map((it) => {
      const qty = Math.max(1, Number(it.qty) || 1);
      const unitPrice = Math.max(0, toNumber(it.unit_price ?? it.selling_price));
      const disc = Math.max(0, toNumber(it.discount ?? it.item_discount));
      const gstRate = Math.max(0, toNumber(it.gst_rate ?? 5));
      const taxable = Math.max(0, qty * unitPrice - disc);
      const gstAmt = toNumber((taxable * gstRate) / 100);
      const lineTotal = toNumber(taxable + gstAmt);
      subtotal = toNumber(subtotal + qty * unitPrice);
      taxAmount = toNumber(taxAmount + gstAmt);
      return {
        model_id: it.model_id || null,
        unit_id: it.unit_id || it.cycle_unit_id || null,
        description: String(it.description || it.model_name || 'Cycle').trim(),
        hsn_code: String(it.hsn_code || '87120010').trim(),
        frame_number: it.frame_number ? String(it.frame_number).trim().toUpperCase() : null,
        qty,
        unit_price: unitPrice,
        discount: disc,
        gst_rate: gstRate,
        line_total: lineTotal,
      };
    });

    const discountAmount = Math.max(0, toNumber(payload.discount_amount));
    const grandTotal = Math.max(0, toNumber(subtotal - discountAmount + taxAmount));

    const estRes = await client.query(
      `INSERT INTO estimations (
         id, shop_id, firm_id, estimate_no, customer_id, customer_name, customer_mobile,
         estimate_date, valid_until, subtotal, discount_amount, tax_amount, grand_total, notes, status, created_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9::date, $10, $11, $12, $13, $14, 'OPEN', $15)
       RETURNING *`,
      [
        estId,
        shopId,
        firmId,
        estimateNo,
        payload.customer_id || null,
        String(payload.customer_name || 'Walk-in Customer').trim(),
        payload.customer_mobile ? String(payload.customer_mobile).trim() : null,
        payload.estimate_date || new Date().toISOString().slice(0, 10),
        payload.valid_until || null,
        subtotal,
        discountAmount,
        taxAmount,
        grandTotal,
        payload.notes ? String(payload.notes).trim() : null,
        userId,
      ]
    );

    const savedItems = [];
    for (const it of normalizedItems) {
      const itRes = await client.query(
        `INSERT INTO estimation_items (
           id, shop_id, estimation_id, model_id, unit_id, description, hsn_code, frame_number,
           qty, unit_price, discount, gst_rate, line_total
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          crypto.randomUUID(),
          shopId,
          estId,
          it.model_id,
          it.unit_id,
          it.description,
          it.hsn_code,
          it.frame_number,
          it.qty,
          it.unit_price,
          it.discount,
          it.gst_rate,
          it.line_total,
        ]
      );
      savedItems.push(itRes.rows[0]);
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'estimations',
      entityId: estId,
      operation: 'INSERT',
      payload: estRes.rows[0],
    });

    return { estimation: { ...estRes.rows[0], items: savedItems } };
  });
}

async function deleteEstimation({ shopId, estimationId }) {
  return withShopRls(shopId, async (client) => {
    const r = await client.query(
      `DELETE FROM estimations WHERE id = $1 AND shop_id = $2 RETURNING id, estimate_no`,
      [estimationId, shopId]
    );
    if (r.rows.length === 0) return null;
    return { deleted: r.rows[0] };
  });
}

async function convertEstimationToInvoice({ shopId, userId, firmId = null, estimationId, payload = {}, ipAddress, deviceId }) {
  const estDetail = await withShopRls(shopId, async (client) => {
    const estRes = await client.query(
      `SELECT * FROM estimations WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [estimationId, shopId]
    );
    if (estRes.rows.length === 0) return null;
    const est = estRes.rows[0];
    if (est.status === 'CONVERTED') {
      const err = new Error('Estimation has already been converted to an invoice');
      err.statusCode = 409;
      throw err;
    }
    const itemsRes = await client.query(
      `SELECT * FROM estimation_items WHERE estimation_id = $1 AND shop_id = $2`,
      [estimationId, shopId]
    );
    const resolvedItems = [];
    for (const it of itemsRes.rows) {
      let unitId = it.unit_id;
      if (!unitId && it.frame_number) {
        const uRes = await client.query(
          `SELECT id FROM cycle_units WHERE shop_id = $1 AND frame_number = $2 AND status = 'AVAILABLE' LIMIT 1`,
          [shopId, it.frame_number]
        );
        unitId = uRes.rows[0]?.id || null;
      }
      if (!unitId) {
        const anyAvail = await client.query(
          `SELECT id FROM cycle_units WHERE shop_id = $1 AND status = 'AVAILABLE' ORDER BY created_at ASC LIMIT 1`,
          [shopId]
        );
        unitId = anyAvail.rows[0]?.id || null;
      }
      if (!unitId) {
        const err = new Error(`No AVAILABLE cycle unit found for "${it.description}"`);
        err.statusCode = 409;
        throw err;
      }
      resolvedItems.push({
        cycle_unit_id: unitId,
        selling_price: toNumber(it.unit_price),
        item_discount: toNumber(it.discount),
      });
    }
    return { est, resolvedItems };
  });

  if (!estDetail) return null;

  const invoice = await createSalesInvoice({
    shopId,
    userId,
    firmId: estDetail.est.firm_id || firmId,
    payload: {
      invoice_type: 'RETAIL',
      billing_mode: 'GST',
      customer_id: estDetail.est.customer_id || undefined,
      customer: !estDetail.est.customer_id && estDetail.est.customer_mobile
        ? { full_name: estDetail.est.customer_name, mobile: estDetail.est.customer_mobile }
        : undefined,
      items: estDetail.resolvedItems,
      discount_amount: toNumber(estDetail.est.discount_amount),
      split_payments: payload.split_payments || { cash_amount: toNumber(payload.cash_amount || 0) },
      notes: `Converted from ${estDetail.est.estimate_no}`,
    },
    ipAddress,
    deviceId,
  });

  await withShopRls(shopId, async (client) => {
    await client.query(
      `UPDATE estimations SET status = 'CONVERTED', converted_invoice_id = $1 WHERE id = $2 AND shop_id = $3`,
      [invoice.id, estimationId, shopId]
    );
  });

  return { invoice, converted_estimation_id: estimationId };
}

module.exports = {
  calculateSalesTotals,
  applyDefensivePaymentRounding,
  getNextNumber,
  searchAvailableUnits,
  searchCustomersQuick,
  createSalesInvoice,
  listSalesInvoices,
  getSalesInvoiceById,
  updateSalesInvoice,
  deleteSalesInvoice,
  cancelSalesInvoice,
  listEstimations,
  getEstimationById,
  createEstimation,
  deleteEstimation,
  convertEstimationToInvoice,
  listQuotations,
  createQuotation,
  convertQuotationToInvoice,
  createSalesReturn,
  listSalesReturns,
  checkWarrantyByFrame,
  listTemplates,
  saveTemplate,
};
