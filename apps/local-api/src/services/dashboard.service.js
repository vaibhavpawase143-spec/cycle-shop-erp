const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const {
  getExistingTables,
  columnExists,
  getUserAccessContext,
  normalizeDateRange,
} = require('../utils/schemaHelpers');

const DOCUMENTS_STORAGE_ROOT = path.resolve(__dirname, '../../storage/documents');
const BACKUPS_STORAGE_ROOT = path.resolve(__dirname, '../../storage/backups');

function toNumber(val) {
  const num = Number(val);
  return Number.isFinite(num) ? Number(num.toFixed(2)) : 0;
}

function sanitizeFileName(name) {
  return String(name || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 180);
}

function resolveSafeStoragePath(shopId, fileName) {
  const safeShop = String(shopId).replace(/[^a-zA-Z0-9-]/g, '');
  const dir = path.resolve(DOCUMENTS_STORAGE_ROOT, safeShop);
  if (!dir.startsWith(DOCUMENTS_STORAGE_ROOT)) {
    throw new Error('Invalid storage directory');
  }
  const fullPath = path.resolve(dir, fileName);
  if (!fullPath.startsWith(dir)) {
    throw new Error('Invalid file path');
  }
  return { dir, fullPath };
}

function computeDaysRemaining(dateValue) {
  if (!dateValue) return 0;
  const diffMs = new Date(dateValue).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

async function getOverview({ shopId, userId, from, to, firmId = null }) {
  const range = normalizeDateRange(from, to);

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const tables = await getExistingTables(client, [
      'daily_shop_summaries',
      'sales_invoices',
      'purchases',
      'expenses',
      'payments',
      'accounts',
      'cycle_units',
    ]);

    let summaryRowsCount = 0;
    let totalSales = 0;
    let totalPurchases = 0;
    let totalExpenses = 0;
    let totalGst = 0;
    let cashCollected = 0;
    let upiBankCollected = 0;
    let estimatedProfit = 0;
    let unitsSold = 0;

    if (tables.daily_shop_summaries) {
      const hasExtendedCols = await columnExists(client, 'daily_shop_summaries', 'estimated_profit');
      const firmFilter = firmId ? 'AND firm_id = $4' : '';
      const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];

      const summaryQuery = hasExtendedCols
        ? `SELECT COUNT(*)::int AS row_count,
                  COALESCE(SUM(total_sales), 0) AS total_sales,
                  COALESCE(SUM(total_purchases), 0) AS total_purchases,
                  COALESCE(SUM(total_expenses), 0) AS total_expenses,
                  COALESCE(SUM(total_gst), 0) AS total_gst,
                  COALESCE(SUM(cash_collected), 0) AS cash_collected,
                  COALESCE(SUM(upi_bank_collected), 0) AS upi_bank_collected,
                  COALESCE(SUM(estimated_profit), 0) AS estimated_profit,
                  COALESCE(SUM(units_sold), 0)::int AS units_sold
           FROM daily_shop_summaries
           WHERE shop_id = $1 AND summary_date BETWEEN $2 AND $3 ${firmFilter}`
        : `SELECT COUNT(*)::int AS row_count,
                  COALESCE(SUM(total_sales), 0) AS total_sales,
                  COALESCE(SUM(total_purchases), 0) AS total_purchases,
                  COALESCE(SUM(total_expenses), 0) AS total_expenses,
                  0 AS total_gst,
                  0 AS cash_collected,
                  0 AS upi_bank_collected,
                  0 AS estimated_profit,
                  COALESCE(SUM(units_sold), 0)::int AS units_sold
           FROM daily_shop_summaries
           WHERE shop_id = $1 AND summary_date BETWEEN $2 AND $3 ${firmFilter}`;

      const sumRes = await client.query(summaryQuery, params);
      const row = sumRes.rows[0];
      summaryRowsCount = row?.row_count || 0;
      totalSales = toNumber(row?.total_sales);
      totalPurchases = toNumber(row?.total_purchases);
      totalExpenses = toNumber(row?.total_expenses);
      totalGst = toNumber(row?.total_gst);
      cashCollected = toNumber(row?.cash_collected);
      upiBankCollected = toNumber(row?.upi_bank_collected);
      estimatedProfit = toNumber(row?.estimated_profit);
      unitsSold = row?.units_sold || 0;
    }

    // Fallback to transactional tables if daily_shop_summaries has no entries in range
    if (summaryRowsCount === 0) {
      if (tables.sales_invoices) {
        const firmFilter = firmId ? 'AND firm_id = $4' : '';
        const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
        const sRes = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS total_sales,
                  COALESCE(SUM(cgst_amount + sgst_amount + igst_amount), 0) AS total_gst
           FROM sales_invoices
           WHERE shop_id = $1 AND invoice_date BETWEEN $2 AND $3 ${firmFilter}`,
          params
        );
        totalSales = toNumber(sRes.rows[0]?.total_sales);
        totalGst = toNumber(sRes.rows[0]?.total_gst);
      }

      if (tables.purchases) {
        const firmFilter = firmId ? 'AND firm_id = $4' : '';
        const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
        const pRes = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS total_purchases
           FROM purchases
           WHERE shop_id = $1 AND purchase_date BETWEEN $2 AND $3 ${firmFilter}`,
          params
        );
        totalPurchases = toNumber(pRes.rows[0]?.total_purchases);
      }

      if (tables.expenses) {
        const firmFilter = firmId ? 'AND firm_id = $4' : '';
        const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
        const eRes = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS total_expenses
           FROM expenses
           WHERE shop_id = $1 AND expense_date BETWEEN $2 AND $3 ${firmFilter}`,
          params
        );
        totalExpenses = toNumber(eRes.rows[0]?.total_expenses);
      }

      let upiCollected = 0;
      let cardCollected = 0;
      let bankCollected = 0;
      if (tables.payments) {
        const firmFilter = firmId ? 'AND firm_id = $4' : '';
        const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
        const payRes = await client.query(
          `SELECT
             COALESCE(SUM(CASE WHEN payment_mode = 'CASH' THEN amount ELSE 0 END), 0) AS cash_collected,
             COALESCE(SUM(CASE WHEN payment_mode = 'UPI' THEN amount ELSE 0 END), 0) AS upi_collected,
             COALESCE(SUM(CASE WHEN payment_mode = 'CARD' THEN amount ELSE 0 END), 0) AS card_collected,
             COALESCE(SUM(CASE WHEN payment_mode IN ('BANK_TRANSFER', 'BANK', 'CHEQUE') THEN amount ELSE 0 END), 0) AS bank_collected,
             COALESCE(SUM(CASE WHEN payment_mode IN ('UPI', 'BANK_TRANSFER', 'BANK', 'CARD', 'CHEQUE') THEN amount ELSE 0 END), 0) AS upi_bank_collected
           FROM payments
           WHERE shop_id = $1 AND party_type = 'CUSTOMER' AND payment_date BETWEEN $2 AND $3 ${firmFilter}`,
          params
        );
        cashCollected = toNumber(payRes.rows[0]?.cash_collected);
        upiCollected = toNumber(payRes.rows[0]?.upi_collected);
        cardCollected = toNumber(payRes.rows[0]?.card_collected);
        bankCollected = toNumber(payRes.rows[0]?.bank_collected);
        upiBankCollected = toNumber(payRes.rows[0]?.upi_bank_collected);
      }

      estimatedProfit = toNumber(totalSales - totalPurchases - totalExpenses);
      var _dashPayModes = { upiCollected, cardCollected, bankCollected };
    }

    let outstandingReceivables = 0;
    if (tables.sales_invoices) {
      const firmFilter = firmId ? 'AND firm_id = $2' : '';
      const params = firmId ? [shopId, firmId] : [shopId];
      const recRes = await client.query(
        `SELECT COALESCE(SUM(GREATEST(total_amount - paid_amount, 0)), 0) AS receivables
         FROM sales_invoices
         WHERE shop_id = $1 AND payment_status IN ('UNPAID', 'PARTIAL') ${firmFilter}`,
        params
      );
      outstandingReceivables = toNumber(recRes.rows[0]?.receivables);
    }

    let outstandingPayables = 0;
    if (tables.purchases) {
      const firmFilter = firmId ? 'AND p.firm_id = $2' : '';
      const params = firmId ? [shopId, firmId] : [shopId];
      const paySumJoin = tables.payments
        ? `LEFT JOIN (
             SELECT purchase_id, COALESCE(SUM(amount), 0) AS paid_amount
             FROM payments
             WHERE shop_id = $1 AND party_type = 'SUPPLIER' AND purchase_id IS NOT NULL
             GROUP BY purchase_id
           ) pay ON pay.purchase_id = p.id`
        : '';
      const paidExpr = tables.payments ? 'COALESCE(pay.paid_amount, 0)' : '0';

      const payablesRes = await client.query(
        `SELECT COALESCE(SUM(GREATEST(p.total_amount - ${paidExpr}, 0)), 0) AS payables
         FROM purchases p
         ${paySumJoin}
         WHERE p.shop_id = $1 AND p.payment_status IN ('UNPAID', 'PARTIAL') ${firmFilter}`,
        params
      );
      outstandingPayables = toNumber(payablesRes.rows[0]?.payables);
    }

    let cashAndBankBalance = 0;
    if (tables.accounts) {
      const firmFilter = firmId ? 'AND firm_id = $2' : '';
      const params = firmId ? [shopId, firmId] : [shopId];
      const accRes = await client.query(
        `SELECT COALESCE(SUM(current_balance), 0) AS balance
         FROM accounts
         WHERE shop_id = $1 AND is_active = TRUE ${firmFilter}`,
        params
      );
      cashAndBankBalance = toNumber(accRes.rows[0]?.balance);
    }

    let stockUnitsCount = 0;
    let stockSellingValuation = 0;
    let stockMrpValuation = 0;
    let stockLandingValuation = 0;
    let stockPurchaseValuation = 0;

    if (tables.cycle_units) {
      const firmFilter = firmId ? 'AND firm_id = $2' : '';
      const params = firmId ? [shopId, firmId] : [shopId];
      const stockRes = await client.query(
        `SELECT COUNT(*)::int AS unit_count,
                COALESCE(SUM(selling_price), 0) AS selling_val,
                COALESCE(SUM(mrp), 0) AS mrp_val,
                COALESCE(SUM(landing_cost), 0) AS landing_val,
                COALESCE(SUM(purchase_price), 0) AS purchase_val
         FROM cycle_units
         WHERE shop_id = $1 AND status = 'AVAILABLE' ${firmFilter}`,
        params
      );
      stockUnitsCount = stockRes.rows[0]?.unit_count || 0;
      stockSellingValuation = toNumber(stockRes.rows[0]?.selling_val);
      stockMrpValuation = toNumber(stockRes.rows[0]?.mrp_val);
      stockLandingValuation = toNumber(stockRes.rows[0]?.landing_val);
      stockPurchaseValuation = toNumber(stockRes.rows[0]?.purchase_val);
    }

    const netCollection = toNumber(cashCollected + upiBankCollected);

    const kpis = {
      total_sales: totalSales,
      total_purchases: totalPurchases,
      total_expenses: totalExpenses,
      total_gst: totalGst,
      units_sold: unitsSold,
      cash_collected: cashCollected,
      upi_collected: typeof _dashPayModes !== 'undefined' ? _dashPayModes.upiCollected : 0,
      card_collected: typeof _dashPayModes !== 'undefined' ? _dashPayModes.cardCollected : 0,
      bank_collected: typeof _dashPayModes !== 'undefined' ? _dashPayModes.bankCollected : 0,
      upi_bank_collected: upiBankCollected,
      total_collected: netCollection,
      net_collection: netCollection,
      cash_and_bank_balance: cashAndBankBalance,
      outstanding_receivables: outstandingReceivables,
      outstanding_payables: outstandingPayables,
      stock_units_count: stockUnitsCount,
      stock_valuation: access.canViewPurchasePrice ? stockLandingValuation : stockSellingValuation,
      stock_valuation_basis: access.canViewPurchasePrice ? 'LANDING_COST' : 'SELLING_PRICE',
      stock_mrp_valuation: stockMrpValuation,
      stock_selling_valuation: stockSellingValuation,
    };

    // Strict API-level permission gating: omit profit & purchase/landing valuations if unauthorized
    if (access.canViewProfit) {
      kpis.estimated_profit = estimatedProfit;
    }
    if (access.canViewPurchasePrice) {
      kpis.landing_cost_valuation = stockLandingValuation;
      kpis.purchase_price_valuation = stockPurchaseValuation;
    }

    return {
      shop_id: shopId,
      date_range: range,
      permissions: {
        role: access.role,
        can_view_profit: access.canViewProfit,
        can_view_purchase_price: access.canViewPurchasePrice,
      },
      kpis,
    };
  });
}

async function getCharts({ shopId, userId, from, to, firmId = null }) {
  const range = normalizeDateRange(from, to);
  const diffDays = Math.max(
    1,
    Math.ceil((new Date(range.to).getTime() - new Date(range.from).getTime()) / (1000 * 60 * 60 * 24)) + 1
  );
  const useMonthly = diffDays > 62;

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const tables = await getExistingTables(client, [
      'daily_shop_summaries',
      'sales_invoices',
      'sales_items',
      'purchases',
      'expenses',
      'payments',
      'cycle_units',
      'cycle_variants',
      'cycle_models',
      'categories',
      'brands',
    ]);

    // 1. Sales vs Purchase vs Expense Trend
    let trend = [];
    if (tables.daily_shop_summaries) {
      const firmFilter = firmId ? 'AND firm_id = $4' : '';
      const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
      const bucketExpr = useMonthly
        ? "TO_CHAR(DATE_TRUNC('month', summary_date), 'YYYY-MM')"
        : "TO_CHAR(summary_date, 'YYYY-MM-DD')";

      const tRes = await client.query(
        `SELECT ${bucketExpr} AS period,
                COALESCE(SUM(total_sales), 0) AS sales,
                COALESCE(SUM(total_purchases), 0) AS purchases,
                COALESCE(SUM(total_expenses), 0) AS expenses,
                COALESCE(SUM(units_sold), 0)::int AS units_sold
         FROM daily_shop_summaries
         WHERE shop_id = $1 AND summary_date BETWEEN $2 AND $3 ${firmFilter}
         GROUP BY period
         ORDER BY period ASC`,
        params
      );
      trend = tRes.rows.map((r) => ({
        period: r.period,
        sales: toNumber(r.sales),
        purchases: toNumber(r.purchases),
        expenses: toNumber(r.expenses),
        units_sold: r.units_sold || 0,
      }));
    }

    // 2. Payment Mode Breakdown (Cash vs UPI vs Bank Transfer)
    let paymentModes = [];
    if (tables.payments) {
      const firmFilter = firmId ? 'AND firm_id = $4' : '';
      const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
      const pRes = await client.query(
        `SELECT payment_mode, COALESCE(SUM(amount), 0) AS total
         FROM payments
         WHERE shop_id = $1 AND party_type = 'CUSTOMER' AND payment_date BETWEEN $2 AND $3 ${firmFilter}
         GROUP BY payment_mode
         ORDER BY total DESC`,
        params
      );
      paymentModes = pRes.rows.map((r) => ({
        mode: r.payment_mode,
        amount: toNumber(r.total),
      }));
    }

    if (paymentModes.length === 0 && tables.daily_shop_summaries) {
      const hasExt = await columnExists(client, 'daily_shop_summaries', 'cash_collected');
      if (hasExt) {
        const firmFilter = firmId ? 'AND firm_id = $4' : '';
        const params = firmId ? [shopId, range.from, range.to, firmId] : [shopId, range.from, range.to];
        const sumPayRes = await client.query(
          `SELECT COALESCE(SUM(cash_collected), 0) AS cash_total,
                  COALESCE(SUM(upi_bank_collected), 0) AS upi_bank_total
           FROM daily_shop_summaries
           WHERE shop_id = $1 AND summary_date BETWEEN $2 AND $3 ${firmFilter}`,
          params
        );
        const cashTotal = toNumber(sumPayRes.rows[0]?.cash_total);
        const upiBankTotal = toNumber(sumPayRes.rows[0]?.upi_bank_total);
        if (cashTotal > 0 || upiBankTotal > 0) {
          paymentModes = [
            { mode: 'CASH', amount: cashTotal },
            { mode: 'UPI', amount: toNumber(upiBankTotal * 0.65) },
            { mode: 'BANK_TRANSFER', amount: toNumber(upiBankTotal * 0.35) },
          ];
        }
      }
    }

    // 3. Category & Brand-wise Stock & Sales Distribution (Complete Bicycles & E-Cycles)
    let categoryDistribution = [];
    if (tables.categories && tables.cycle_models && tables.cycle_variants && tables.cycle_units) {
      const valExpr = access.canViewPurchasePrice ? 'cu.landing_cost' : 'cu.selling_price';
      const cRes = await client.query(
        `SELECT c.name AS category_name,
                c.is_e_cycle_category,
                COUNT(cu.id) FILTER (WHERE cu.status = 'AVAILABLE')::int AS available_units,
                COUNT(cu.id) FILTER (WHERE cu.status = 'SOLD')::int AS sold_units,
                COALESCE(SUM(${valExpr}) FILTER (WHERE cu.status = 'AVAILABLE'), 0) AS stock_value,
                COALESCE(SUM(cu.selling_price) FILTER (WHERE cu.status = 'SOLD'), 0) AS sales_value
         FROM categories c
         LEFT JOIN cycle_models cm ON cm.category_id = c.id AND cm.shop_id = c.shop_id
         LEFT JOIN cycle_variants cv ON cv.model_id = cm.id AND cv.shop_id = c.shop_id
         LEFT JOIN cycle_units cu ON cu.variant_id = cv.id AND cu.shop_id = c.shop_id
         WHERE c.shop_id = $1
         GROUP BY c.id, c.name, c.is_e_cycle_category
         ORDER BY available_units DESC, c.name ASC`,
        [shopId]
      );
      categoryDistribution = cRes.rows.map((r) => ({
        category: r.category_name,
        is_e_cycle: Boolean(r.is_e_cycle_category),
        available_units: r.available_units || 0,
        sold_units: r.sold_units || 0,
        stock_value: toNumber(r.stock_value),
        sales_value: toNumber(r.sales_value),
      }));
    }

    // 4. Top Selling Models & Slow-Moving Stock Ageing (30 / 60 / 90 days)
    let topModels = [];
    let stockAgeing = [
      { bucket: '0-30 Days', units: 0, value: 0 },
      { bucket: '31-60 Days', units: 0, value: 0 },
      { bucket: '61-90 Days', units: 0, value: 0 },
      { bucket: '90+ Days', units: 0, value: 0 },
    ];

    if (tables.cycle_models && tables.cycle_variants && tables.cycle_units && tables.brands) {
      const valExpr = access.canViewPurchasePrice ? 'cu.landing_cost' : 'cu.selling_price';
      const topRes = await client.query(
        `SELECT cm.name AS model_name,
                b.name AS brand_name,
                cm.is_e_cycle,
                COUNT(cu.id) FILTER (WHERE cu.status = 'SOLD')::int AS sold_units,
                COUNT(cu.id) FILTER (WHERE cu.status = 'AVAILABLE')::int AS available_units,
                COALESCE(SUM(cu.selling_price) FILTER (WHERE cu.status = 'SOLD'), 0) AS sold_revenue,
                COALESCE(SUM(${valExpr}) FILTER (WHERE cu.status = 'AVAILABLE'), 0) AS stock_value
         FROM cycle_models cm
         JOIN brands b ON b.id = cm.brand_id AND b.shop_id = cm.shop_id
         LEFT JOIN cycle_variants cv ON cv.model_id = cm.id AND cv.shop_id = cm.shop_id
         LEFT JOIN cycle_units cu ON cu.variant_id = cv.id AND cu.shop_id = cm.shop_id
         WHERE cm.shop_id = $1
         GROUP BY cm.id, cm.name, b.name, cm.is_e_cycle
         ORDER BY sold_units DESC, available_units DESC, cm.name ASC
         LIMIT 6`,
        [shopId]
      );
      topModels = topRes.rows.map((r) => ({
        model: r.model_name,
        brand: r.brand_name,
        is_e_cycle: Boolean(r.is_e_cycle),
        sold_units: r.sold_units || 0,
        available_units: r.available_units || 0,
        sold_revenue: toNumber(r.sold_revenue),
        stock_value: toNumber(r.stock_value),
      }));

      const ageingRes = await client.query(
        `SELECT
           CASE
             WHEN (CURRENT_DATE - created_at::date) <= 30 THEN '0-30 Days'
             WHEN (CURRENT_DATE - created_at::date) <= 60 THEN '31-60 Days'
             WHEN (CURRENT_DATE - created_at::date) <= 90 THEN '61-90 Days'
             ELSE '90+ Days'
           END AS bucket,
           COUNT(*)::int AS units,
           COALESCE(SUM(${access.canViewPurchasePrice ? 'landing_cost' : 'selling_price'}), 0) AS value
         FROM cycle_units
         WHERE shop_id = $1 AND status = 'AVAILABLE'
         GROUP BY bucket`,
        [shopId]
      );

      const bucketMap = new Map(ageingRes.rows.map((r) => [r.bucket, r]));
      stockAgeing = stockAgeing.map((b) => {
        const hit = bucketMap.get(b.bucket);
        return {
          bucket: b.bucket,
          units: hit?.units || 0,
          value: toNumber(hit?.value || 0),
        };
      });
    }

    return {
      shop_id: shopId,
      date_range: range,
      granularity: useMonthly ? 'monthly' : 'daily',
      trend,
      payment_modes: paymentModes,
      category_distribution: categoryDistribution,
      top_models: topModels,
      stock_ageing: stockAgeing,
    };
  });
}

async function quickSearch({ shopId, q }) {
  const term = String(q || '').trim();
  if (!term) {
    return { query: '', frames: [], invoices: [], customers: [], models: [] };
  }

  const pattern = `%${term}%`;

  return withShopRls(shopId, async (client) => {
    const tables = await getExistingTables(client, [
      'cycle_units',
      'cycle_variants',
      'cycle_models',
      'brands',
      'sales_invoices',
      'customers',
    ]);

    let frames = [];
    if (tables.cycle_units && tables.cycle_variants && tables.cycle_models) {
      const fRes = await client.query(
        `SELECT cu.id, cu.frame_number, cu.battery_no, cu.motor_no, cu.status, cu.selling_price, cu.mrp,
                cm.name AS model_name, cv.sku, cv.color, cv.wheel_size
         FROM cycle_units cu
         JOIN cycle_variants cv ON cv.id = cu.variant_id
         JOIN cycle_models cm ON cm.id = cv.model_id
         WHERE cu.shop_id = $1
           AND (
             cu.frame_number ILIKE $2
             OR COALESCE(cu.battery_no, '') ILIKE $2
             OR COALESCE(cu.motor_no, '') ILIKE $2
             OR COALESCE(cu.charger_no, '') ILIKE $2
           )
         ORDER BY cu.created_at DESC
         LIMIT 8`,
        [shopId, pattern]
      );
      frames = fRes.rows;
    }

    let invoices = [];
    if (tables.sales_invoices) {
      const invRes = await client.query(
        `SELECT si.id, si.invoice_number, si.invoice_date, si.total_amount, si.payment_status,
                c.name AS customer_name, c.phone AS customer_phone
         FROM sales_invoices si
         LEFT JOIN customers c ON c.id = si.customer_id
         WHERE si.shop_id = $1
           AND (si.invoice_number ILIKE $2 OR COALESCE(c.name, '') ILIKE $2)
         ORDER BY si.invoice_date DESC
         LIMIT 8`,
        [shopId, pattern]
      );
      invoices = invRes.rows;
    }

    let customers = [];
    if (tables.customers) {
      const custRes = await client.query(
        `SELECT id, name, phone, city, state
         FROM customers
         WHERE shop_id = $1
           AND (name ILIKE $2 OR phone ILIKE $2 OR COALESCE(city, '') ILIKE $2)
         ORDER BY name ASC
         LIMIT 8`,
        [shopId, pattern]
      );
      customers = custRes.rows;
    }

    let models = [];
    if (tables.cycle_models && tables.cycle_variants) {
      const mRes = await client.query(
        `SELECT cm.id, cm.name AS model_name, cm.is_e_cycle, cm.hsn_code,
                b.name AS brand_name, cv.sku, cv.mrp, cv.color, cv.wheel_size
         FROM cycle_models cm
         LEFT JOIN brands b ON b.id = cm.brand_id
         LEFT JOIN cycle_variants cv ON cv.model_id = cm.id
         WHERE cm.shop_id = $1
           AND (cm.name ILIKE $2 OR COALESCE(cv.sku, '') ILIKE $2 OR COALESCE(b.name, '') ILIKE $2)
         ORDER BY cm.name ASC
         LIMIT 8`,
        [shopId, pattern]
      );
      models = mRes.rows;
    }

    return {
      query: term,
      frames,
      invoices,
      customers,
      models,
    };
  });
}

async function getMultiShopRanking({ userId, ownerId, activeShopId, from, to }) {
  const range = normalizeDateRange(from, to);

  const shopsRes = await pool.query(
    `SELECT DISTINCT s.id, s.name, s.code AS shop_code, s.city, s.state, s.shop_type
     FROM shops s
     LEFT JOIN user_shop_access usa ON usa.shop_id = s.id AND usa.user_id = $1
     WHERE s.is_active = TRUE
       AND (s.id = $2 OR s.owner_id = $3 OR usa.user_id = $1)
     ORDER BY s.name ASC`,
    [userId, activeShopId, ownerId || null]
  );

  // Determine profit permission from the user's active shop context
  const activeAccess = await withShopRls(activeShopId, (client) => getUserAccessContext(client, userId));

  const rankings = [];
  for (const shop of shopsRes.rows) {
    const metrics = await withShopRls(shop.id, async (client) => {
      const tables = await getExistingTables(client, [
        'daily_shop_summaries',
        'sales_invoices',
        'expenses',
        'cycle_units',
        'sync_queue',
      ]);

      let revenue = 0;
      let collection = 0;
      let expenses = 0;
      let estimatedProfit = 0;
      let unitsSold = 0;

      if (tables.daily_shop_summaries) {
        const hasExt = await columnExists(client, 'daily_shop_summaries', 'estimated_profit');
        const q = hasExt
          ? `SELECT COALESCE(SUM(total_sales), 0) AS revenue,
                    COALESCE(SUM(cash_collected + upi_bank_collected), 0) AS collection,
                    COALESCE(SUM(total_expenses), 0) AS expenses,
                    COALESCE(SUM(estimated_profit), 0) AS estimated_profit,
                    COALESCE(SUM(units_sold), 0)::int AS units_sold
             FROM daily_shop_summaries
             WHERE shop_id = $1 AND summary_date BETWEEN $2 AND $3`
          : `SELECT COALESCE(SUM(total_sales), 0) AS revenue,
                    0 AS collection,
                    COALESCE(SUM(total_expenses), 0) AS expenses,
                    0 AS estimated_profit,
                    COALESCE(SUM(units_sold), 0)::int AS units_sold
             FROM daily_shop_summaries
             WHERE shop_id = $1 AND summary_date BETWEEN $2 AND $3`;

        const res = await client.query(q, [shop.id, range.from, range.to]);
        const row = res.rows[0];
        revenue = toNumber(row?.revenue);
        collection = toNumber(row?.collection);
        expenses = toNumber(row?.expenses);
        estimatedProfit = toNumber(row?.estimated_profit);
        unitsSold = row?.units_sold || 0;
      }

      if (revenue === 0 && tables.sales_invoices) {
        const sRes = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS revenue,
                  COALESCE(SUM(paid_amount), 0) AS collection
           FROM sales_invoices
           WHERE shop_id = $1 AND invoice_date BETWEEN $2 AND $3`,
          [shop.id, range.from, range.to]
        );
        revenue = toNumber(sRes.rows[0]?.revenue);
        collection = toNumber(sRes.rows[0]?.collection);
      }

      let stockUnits = 0;
      if (tables.cycle_units) {
        const uRes = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1 AND status = 'AVAILABLE'`,
          [shop.id]
        );
        stockUnits = uRes.rows[0]?.cnt || 0;
      }

      let lastSyncedAt = null;
      let pendingSyncCount = 0;
      if (tables.sync_queue) {
        const sqRes = await client.query(
          `SELECT COUNT(*) FILTER (WHERE status IN ('PENDING', 'FAILED'))::int AS pending_cnt,
                  MAX(synced_at) AS last_synced_at
           FROM sync_queue
           WHERE shop_id = $1`,
          [shop.id]
        );
        pendingSyncCount = sqRes.rows[0]?.pending_cnt || 0;
        lastSyncedAt = sqRes.rows[0]?.last_synced_at || null;
      }

      const item = {
        shop_id: shop.id,
        shop_name: shop.name,
        shop_code: shop.shop_code,
        city: shop.city,
        state: shop.state,
        shop_type: shop.shop_type,
        revenue,
        collection,
        expenses,
        units_sold: unitsSold,
        stock_units: stockUnits,
        pending_sync_count: pendingSyncCount,
        last_synced_at: lastSyncedAt,
      };

      if (activeAccess.canViewProfit) {
        item.estimated_profit = estimatedProfit;
      }

      return item;
    });

    rankings.push(metrics);
  }

  rankings.sort((a, b) => b.revenue - a.revenue || b.collection - a.collection);
  const ranked = rankings.map((item, idx) => ({
    rank: idx + 1,
    ...item,
  }));

  return {
    date_range: range,
    can_view_profit: activeAccess.canViewProfit,
    total_shops: ranked.length,
    shops: ranked,
  };
}

async function getHealth({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const tables = await getExistingTables(client, [
      'licenses',
      'sync_queue',
      'cycle_units',
      'cycle_variants',
      'cycle_models',
      'shop_documents',
      'business_calendar_events',
      'audit_logs',
    ]);

    let license = { status: 'TRIAL', plan_name: 'TRIAL_7_DAY', days_remaining: 0, trial_ends_at: null };
    if (tables.licenses) {
      const licRes = await client.query(
        `SELECT id, plan_name, status, trial_starts_at, trial_ends_at
         FROM licenses
         WHERE shop_id = $1
         LIMIT 1`,
        [shopId]
      );
      if (licRes.rows[0]) {
        const l = licRes.rows[0];
        license = {
          ...l,
          days_remaining: computeDaysRemaining(l.trial_ends_at),
        };
      }
    }

    let sync = { pending_count: 0, failed_count: 0, synced_count: 0, last_synced_at: null };
    if (tables.sync_queue) {
      const sqRes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_count,
           COUNT(*) FILTER (WHERE status = 'SYNCED')::int AS synced_count,
           MAX(synced_at) AS last_synced_at
         FROM sync_queue
         WHERE shop_id = $1`,
        [shopId]
      );
      if (sqRes.rows[0]) {
        sync = {
          pending_count: sqRes.rows[0].pending_count || 0,
          failed_count: sqRes.rows[0].failed_count || 0,
          synced_count: sqRes.rows[0].synced_count || 0,
          last_synced_at: sqRes.rows[0].last_synced_at || null,
        };
      }
    }

    let lowStockItems = [];
    if (tables.cycle_variants && tables.cycle_models && tables.cycle_units) {
      const lsRes = await client.query(
        `SELECT cv.id AS variant_id, cv.sku, cv.color, cv.wheel_size, cm.name AS model_name,
                COUNT(cu.id) FILTER (WHERE cu.status = 'AVAILABLE')::int AS available_count
         FROM cycle_variants cv
         JOIN cycle_models cm ON cm.id = cv.model_id
         LEFT JOIN cycle_units cu ON cu.variant_id = cv.id AND cu.shop_id = cv.shop_id
         WHERE cv.shop_id = $1 AND cv.is_active = TRUE
         GROUP BY cv.id, cv.sku, cv.color, cv.wheel_size, cm.name
         HAVING COUNT(cu.id) FILTER (WHERE cu.status = 'AVAILABLE') <= 2
         ORDER BY available_count ASC, cm.name ASC
         LIMIT 10`,
        [shopId]
      );
      lowStockItems = lsRes.rows;
    }

    let expiringDocuments = [];
    if (tables.shop_documents) {
      const docRes = await client.query(
        `SELECT id, file_name, category, expiry_date
         FROM shop_documents
         WHERE shop_id = $1
           AND is_deleted = FALSE
           AND expiry_date IS NOT NULL
           AND expiry_date <= CURRENT_DATE + INTERVAL '30 days'
         ORDER BY expiry_date ASC
         LIMIT 10`,
        [shopId]
      );
      expiringDocuments = docRes.rows;
    }

    let upcomingEvents = [];
    if (tables.business_calendar_events) {
      const evRes = await client.query(
        `SELECT id, title, event_type, event_date
         FROM business_calendar_events
         WHERE shop_id = $1
           AND reminder_flag = TRUE
           AND event_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'
         ORDER BY event_date ASC
         LIMIT 10`,
        [shopId]
      );
      upcomingEvents = evRes.rows;
    }

    let lastBackupAt = null;
    if (tables.audit_logs) {
      const hasModule = await columnExists(client, 'audit_logs', 'module_name');
      if (hasModule) {
        const bRes = await client.query(
          `SELECT created_at FROM audit_logs
           WHERE shop_id = $1 AND module_name = 'BACKUP'
           ORDER BY created_at DESC LIMIT 1`,
          [shopId]
        );
        lastBackupAt = bRes.rows[0]?.created_at || null;
      }
    }

    const backupDirExists = fs.existsSync(BACKUPS_STORAGE_ROOT);
    const backup = {
      status: lastBackupAt ? 'HEALTHY' : 'LOCAL_READY',
      last_local_backup_at: lastBackupAt,
      last_cloud_backup_at: sync.last_synced_at,
      backup_folder_ready: backupDirExists,
    };

    return {
      shop_id: shopId,
      license,
      sync,
      backup,
      alerts: {
        low_stock_count: lowStockItems.length,
        low_stock_items: lowStockItems,
        expiring_documents_count: expiringDocuments.length,
        expiring_documents: expiringDocuments,
        upcoming_reminders_count: upcomingEvents.length,
        upcoming_reminders: upcomingEvents,
      },
    };
  });
}

// ============================================================================
// Notice Board CRUD
// ============================================================================

async function listNotices({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT n.*, u.full_name AS created_by_name
       FROM shop_notices n
       LEFT JOIN users u ON u.id = n.created_by
       WHERE n.shop_id = $1
       ORDER BY n.is_pinned DESC, n.is_active DESC, n.created_at DESC`,
      [shopId]
    );
    return res.rows;
  });
}

async function createNotice({ shopId, userId, data, ipAddress, deviceId }) {
  const id = crypto.randomUUID();
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `INSERT INTO shop_notices (
         id, shop_id, title, content, priority, is_pinned, created_by, expires_at, is_active, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, 'PENDING')
       RETURNING *`,
      [
        id,
        shopId,
        data.title,
        data.content,
        data.priority,
        Boolean(data.is_pinned),
        userId,
        data.expires_at || null,
      ]
    );
    const created = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'shop_notices',
      entityId: id,
      operation: 'INSERT',
      payload: created,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'NOTICE_BOARD',
      actionType: 'CREATE',
      recordId: id,
      newValue: created,
      ipAddress,
      deviceId,
    });
    return created;
  });
}

async function updateNotice({ shopId, userId, noticeId, patch, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM shop_notices WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [noticeId, shopId]
    );
    if (existingRes.rows.length === 0) return null;
    const prev = existingRes.rows[0];

    const res = await client.query(
      `UPDATE shop_notices
       SET title = $1,
           content = $2,
           priority = $3,
           is_pinned = $4,
           is_active = $5,
           expires_at = $6,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $7 AND shop_id = $8
       RETURNING *`,
      [
        patch.title !== undefined ? String(patch.title).trim() : prev.title,
        patch.content !== undefined ? String(patch.content).trim() : prev.content,
        patch.priority !== undefined ? patch.priority : prev.priority,
        patch.is_pinned !== undefined ? Boolean(patch.is_pinned) : prev.is_pinned,
        patch.is_active !== undefined ? Boolean(patch.is_active) : prev.is_active,
        patch.expires_at !== undefined ? patch.expires_at || null : prev.expires_at,
        noticeId,
        shopId,
      ]
    );
    const updated = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'shop_notices',
      entityId: noticeId,
      operation: 'UPDATE',
      payload: updated,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'NOTICE_BOARD',
      actionType: 'UPDATE',
      recordId: noticeId,
      oldValue: prev,
      newValue: updated,
      ipAddress,
      deviceId,
    });
    return updated;
  });
}

async function deleteNotice({ shopId, userId, noticeId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM shop_notices WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [noticeId, shopId]
    );
    if (existingRes.rows.length === 0) return false;
    const prev = existingRes.rows[0];

    await client.query(`DELETE FROM shop_notices WHERE id = $1 AND shop_id = $2`, [noticeId, shopId]);
    await enqueueSync(client, {
      shopId,
      entityType: 'shop_notices',
      entityId: noticeId,
      operation: 'DELETE',
      payload: { id: noticeId, shop_id: shopId },
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'NOTICE_BOARD',
      actionType: 'DELETE',
      recordId: noticeId,
      oldValue: prev,
      ipAddress,
      deviceId,
    });
    return true;
  });
}

// ============================================================================
// Business Calendar CRUD
// ============================================================================

async function listCalendarEvents({ shopId, from, to }) {
  return withShopRls(shopId, async (client) => {
    if (from && to) {
      const res = await client.query(
        `SELECT e.*, u.full_name AS created_by_name
         FROM business_calendar_events e
         LEFT JOIN users u ON u.id = e.created_by
         WHERE e.shop_id = $1 AND e.event_date BETWEEN $2 AND $3
         ORDER BY e.event_date ASC, e.created_at ASC`,
        [shopId, from, to]
      );
      return res.rows;
    }

    const res = await client.query(
      `SELECT e.*, u.full_name AS created_by_name
       FROM business_calendar_events e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.shop_id = $1
       ORDER BY e.event_date ASC, e.created_at ASC`,
      [shopId]
    );
    return res.rows;
  });
}

async function createCalendarEvent({ shopId, userId, data, ipAddress, deviceId }) {
  const id = crypto.randomUUID();
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `INSERT INTO business_calendar_events (
         id, shop_id, title, event_type, event_date, reminder_flag, notes, created_by, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'PENDING')
       RETURNING *`,
      [
        id,
        shopId,
        data.title,
        data.event_type,
        data.event_date,
        data.reminder_flag !== undefined ? Boolean(data.reminder_flag) : true,
        data.notes || null,
        userId,
      ]
    );
    const created = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'business_calendar_events',
      entityId: id,
      operation: 'INSERT',
      payload: created,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'BUSINESS_CALENDAR',
      actionType: 'CREATE',
      recordId: id,
      newValue: created,
      ipAddress,
      deviceId,
    });
    return created;
  });
}

async function updateCalendarEvent({ shopId, userId, eventId, patch, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM business_calendar_events WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [eventId, shopId]
    );
    if (existingRes.rows.length === 0) return null;
    const prev = existingRes.rows[0];

    const res = await client.query(
      `UPDATE business_calendar_events
       SET title = $1,
           event_type = $2,
           event_date = $3,
           reminder_flag = $4,
           notes = $5,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $6 AND shop_id = $7
       RETURNING *`,
      [
        patch.title !== undefined ? String(patch.title).trim() : prev.title,
        patch.event_type !== undefined ? patch.event_type : prev.event_type,
        patch.event_date !== undefined ? patch.event_date : prev.event_date,
        patch.reminder_flag !== undefined ? Boolean(patch.reminder_flag) : prev.reminder_flag,
        patch.notes !== undefined ? patch.notes || null : prev.notes,
        eventId,
        shopId,
      ]
    );
    const updated = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'business_calendar_events',
      entityId: eventId,
      operation: 'UPDATE',
      payload: updated,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'BUSINESS_CALENDAR',
      actionType: 'UPDATE',
      recordId: eventId,
      oldValue: prev,
      newValue: updated,
      ipAddress,
      deviceId,
    });
    return updated;
  });
}

async function deleteCalendarEvent({ shopId, userId, eventId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM business_calendar_events WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [eventId, shopId]
    );
    if (existingRes.rows.length === 0) return false;
    const prev = existingRes.rows[0];

    await client.query(
      `DELETE FROM business_calendar_events WHERE id = $1 AND shop_id = $2`,
      [eventId, shopId]
    );
    await enqueueSync(client, {
      shopId,
      entityType: 'business_calendar_events',
      entityId: eventId,
      operation: 'DELETE',
      payload: { id: eventId, shop_id: shopId },
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'BUSINESS_CALENDAR',
      actionType: 'DELETE',
      recordId: eventId,
      oldValue: prev,
      ipAddress,
      deviceId,
    });
    return true;
  });
}

// ============================================================================
// Shop Documents Manager (Versioning, Expiry & 90-Day Recycle Bin)
// ============================================================================

async function purgeExpiredRecycleBin(client, { shopId, userId = null, ipAddress = null, deviceId = null }) {
  const purgedRes = await client.query(
    `DELETE FROM shop_documents
     WHERE shop_id = $1
       AND is_deleted = TRUE
       AND deleted_at < NOW() - INTERVAL '90 days'
     RETURNING id, file_name, category, folder_path, version_no, deleted_at`,
    [shopId]
  );

  for (const doc of purgedRes.rows) {
    await enqueueSync(client, {
      shopId,
      entityType: 'shop_documents',
      entityId: doc.id,
      operation: 'DELETE',
      payload: { id: doc.id, shop_id: shopId, reason: '90_DAY_AUTO_PURGE' },
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SHOP_DOCUMENTS',
      actionType: 'AUTO_PURGE',
      recordId: doc.id,
      oldValue: doc,
      ipAddress,
      deviceId,
    });
  }

  return purgedRes.rows.length;
}

async function listDocuments({ shopId, category = null, folder = null, deleted = false, userId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const autoPurgedCount = await purgeExpiredRecycleBin(client, {
      shopId,
      userId,
      ipAddress,
      deviceId,
    });

    const conditions = ['d.shop_id = $1', 'd.is_deleted = $2'];
    const params = [shopId, Boolean(deleted)];

    if (category && category !== 'ALL') {
      params.push(category);
      conditions.push(`d.category = $${params.length}`);
    }
    if (folder && folder !== 'ALL') {
      params.push(folder);
      conditions.push(`d.folder_path = $${params.length}`);
    }

    const res = await client.query(
      `SELECT d.*,
              u.full_name AS deleted_by_name,
              CASE
                WHEN d.expiry_date IS NULL THEN NULL
                ELSE (d.expiry_date - CURRENT_DATE)
              END AS days_to_expiry,
              CASE
                WHEN d.is_deleted = TRUE AND d.deleted_at IS NOT NULL
                THEN GREATEST(0, 90 - EXTRACT(DAY FROM (NOW() - d.deleted_at))::int)
                ELSE NULL
              END AS recycle_days_remaining
       FROM shop_documents d
       LEFT JOIN users u ON u.id = d.deleted_by
       WHERE ${conditions.join(' AND ')}
       ORDER BY d.updated_at DESC, d.created_at DESC`,
      params
    );

    return {
      auto_purged_count: autoPurgedCount,
      documents: res.rows,
    };
  });
}

async function uploadDocument({ shopId, userId, data, ipAddress, deviceId }) {
  const docId = crypto.randomUUID();
  const safeFileName = sanitizeFileName(data.file_name);
  const folderPath = String(data.folder_path || `/${data.category}`).trim() || '/';

  let storedUrl = String(data.file_url || '').trim();
  let computedSize = Number(data.file_size) || 0;

  if (data.file_content_base64) {
    const rawBase64 = String(data.file_content_base64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(rawBase64, 'base64');
    computedSize = buffer.length;
    const diskName = `${docId}_${safeFileName}`;
    const { dir, fullPath } = resolveSafeStoragePath(shopId, diskName);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    storedUrl = `/api/dashboard/documents/${docId}/download`;
  }

  if (!storedUrl) {
    storedUrl = `/api/dashboard/documents/${docId}/download`;
  }

  return withShopRls(shopId, async (client) => {
    const verRes = await client.query(
      `SELECT COALESCE(MAX(version_no), 0)::int AS max_ver
       FROM shop_documents
       WHERE shop_id = $1 AND folder_path = $2 AND file_name = $3`,
      [shopId, folderPath, safeFileName]
    );
    const nextVersion = (verRes.rows[0]?.max_ver || 0) + 1;

    const res = await client.query(
      `INSERT INTO shop_documents (
         id, shop_id, category, folder_path, file_name, file_url, file_size,
         version_no, expiry_date, is_deleted, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, FALSE, 'PENDING')
       RETURNING *`,
      [
        docId,
        shopId,
        data.category,
        folderPath,
        safeFileName,
        storedUrl,
        computedSize,
        nextVersion,
        data.expiry_date || null,
      ]
    );

    const created = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'shop_documents',
      entityId: docId,
      operation: 'INSERT',
      payload: created,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SHOP_DOCUMENTS',
      actionType: nextVersion > 1 ? 'NEW_VERSION' : 'UPLOAD',
      recordId: docId,
      newValue: created,
      ipAddress,
      deviceId,
    });

    return created;
  });
}

async function getDocumentForDownload({ shopId, docId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT * FROM shop_documents WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [docId, shopId]
    );
    const doc = res.rows[0];
    if (!doc) return null;

    const diskName = `${doc.id}_${sanitizeFileName(doc.file_name)}`;
    const { fullPath } = resolveSafeStoragePath(shopId, diskName);
    const fileExists = fs.existsSync(fullPath);

    return { doc, fullPath: fileExists ? fullPath : null };
  });
}

async function softDeleteDocument({ shopId, userId, docId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM shop_documents WHERE id = $1 AND shop_id = $2 AND is_deleted = FALSE LIMIT 1`,
      [docId, shopId]
    );
    if (existingRes.rows.length === 0) return null;
    const prev = existingRes.rows[0];

    const res = await client.query(
      `UPDATE shop_documents
       SET is_deleted = TRUE,
           deleted_at = NOW(),
           deleted_by = $1,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $2 AND shop_id = $3
       RETURNING *`,
      [userId, docId, shopId]
    );
    const updated = res.rows[0];

    await enqueueSync(client, {
      shopId,
      entityType: 'shop_documents',
      entityId: docId,
      operation: 'UPDATE',
      payload: updated,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SHOP_DOCUMENTS',
      actionType: 'SOFT_DELETE',
      recordId: docId,
      oldValue: prev,
      newValue: updated,
      ipAddress,
      deviceId,
    });

    return updated;
  });
}

async function restoreDocument({ shopId, userId, docId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    await purgeExpiredRecycleBin(client, { shopId, userId, ipAddress, deviceId });

    const existingRes = await client.query(
      `SELECT * FROM shop_documents
       WHERE id = $1 AND shop_id = $2 AND is_deleted = TRUE
         AND deleted_at >= NOW() - INTERVAL '90 days'
       LIMIT 1`,
      [docId, shopId]
    );
    if (existingRes.rows.length === 0) return null;
    const prev = existingRes.rows[0];

    const res = await client.query(
      `UPDATE shop_documents
       SET is_deleted = FALSE,
           deleted_at = NULL,
           deleted_by = NULL,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $1 AND shop_id = $2
       RETURNING *`,
      [docId, shopId]
    );
    const restored = res.rows[0];

    await enqueueSync(client, {
      shopId,
      entityType: 'shop_documents',
      entityId: docId,
      operation: 'UPDATE',
      payload: restored,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SHOP_DOCUMENTS',
      actionType: 'RESTORE',
      recordId: docId,
      oldValue: prev,
      newValue: restored,
      ipAddress,
      deviceId,
    });

    return restored;
  });
}

// ============================================================================
// Tamper-Proof Audit Log Viewer (Read-Only + Keyset Pagination)
// ============================================================================

async function listAuditLogs({ shopId, moduleName, userId, from, to, cursor, limit = 25 }) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  return withShopRls(shopId, async (client) => {
    const hasMod3Cols = await columnExists(client, 'audit_logs', 'module_name');
    const modExpr = hasMod3Cols ? 'COALESCE(a.module_name, a.entity_type)' : 'a.entity_type';
    const actExpr = hasMod3Cols ? 'COALESCE(a.action_type, a.action)' : 'a.action';
    const recExpr = hasMod3Cols ? 'COALESCE(a.record_id, a.entity_id)' : 'a.entity_id';
    const oldExpr = hasMod3Cols ? 'COALESCE(a.old_value_json, a.old_values)' : 'a.old_values';
    const newExpr = hasMod3Cols ? 'COALESCE(a.new_value_json, a.new_values)' : 'a.new_values';
    const devExpr = hasMod3Cols ? 'a.device_id' : 'NULL::varchar';

    const conditions = ['a.shop_id = $1'];
    const params = [shopId];

    if (moduleName && moduleName !== 'ALL') {
      params.push(moduleName);
      conditions.push(`${modExpr} = $${params.length}`);
    }
    if (userId) {
      params.push(userId);
      conditions.push(`a.user_id = $${params.length}`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`a.created_at::date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`a.created_at::date <= $${params.length}::date`);
    }

    if (cursor) {
      try {
        const decoded = Buffer.from(String(cursor), 'base64').toString('utf8');
        const [cursorTs, cursorId] = decoded.split('|');
        if (cursorTs && cursorId) {
          params.push(cursorTs, cursorId);
          conditions.push(`(a.created_at, a.id) < ($${params.length - 1}::timestamptz, $${params.length}::uuid)`);
        }
      } catch (_err) {
        // Ignore malformed cursor
      }
    }

    params.push(safeLimit + 1);
    const query = `
      SELECT a.id, a.shop_id, a.user_id,
             u.full_name AS user_name, u.username,
             ${modExpr} AS module_name,
             ${actExpr} AS action_type,
             ${recExpr} AS record_id,
             ${oldExpr} AS old_value_json,
             ${newExpr} AS new_value_json,
             a.ip_address,
             ${devExpr} AS device_id,
             a.created_at
      FROM audit_logs a
      LEFT JOIN users u ON u.id = a.user_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY a.created_at DESC, a.id DESC
      LIMIT $${params.length}
    `;

    const res = await client.query(query, params);
    const hasMore = res.rows.length > safeLimit;
    const logs = hasMore ? res.rows.slice(0, safeLimit) : res.rows;

    let nextCursor = null;
    if (hasMore && logs.length > 0) {
      const last = logs[logs.length - 1];
      nextCursor = Buffer.from(`${new Date(last.created_at).toISOString()}|${last.id}`).toString('base64');
    }

    return {
      logs,
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  });
}

// ============================================================================
// Support Tickets, Feedback & App Version
// ============================================================================

async function listSupportAndFeedback({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const [ticketsRes, feedbackRes] = await Promise.all([
      client.query(
        `SELECT t.*, u.full_name AS user_name
         FROM support_tickets t
         LEFT JOIN users u ON u.id = t.user_id
         WHERE t.shop_id = $1
         ORDER BY t.created_at DESC`,
        [shopId]
      ),
      client.query(
        `SELECT f.*, u.full_name AS user_name
         FROM user_feedback f
         LEFT JOIN users u ON u.id = f.user_id
         WHERE f.shop_id = $1
         ORDER BY f.created_at DESC`,
        [shopId]
      ),
    ]);

    return {
      tickets: ticketsRes.rows,
      feedback: feedbackRes.rows,
    };
  });
}

async function createSupportTicket({ shopId, userId, data, ipAddress, deviceId }) {
  const id = crypto.randomUUID();
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `INSERT INTO support_tickets (
         id, shop_id, user_id, subject, category, description, status, priority, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'OPEN', $7, 'PENDING')
       RETURNING *`,
      [id, shopId, userId, data.subject, data.category, data.description, data.priority]
    );
    const ticket = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'support_tickets',
      entityId: id,
      operation: 'INSERT',
      payload: ticket,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SUPPORT_TICKETS',
      actionType: 'CREATE',
      recordId: id,
      newValue: ticket,
      ipAddress,
      deviceId,
    });
    return ticket;
  });
}

async function createUserFeedback({ shopId, userId, data, ipAddress, deviceId }) {
  const id = crypto.randomUUID();
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `INSERT INTO user_feedback (
         id, shop_id, user_id, subject, category, description, status, priority, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, 'SUBMITTED', $7, 'PENDING')
       RETURNING *`,
      [id, shopId, userId, data.subject, data.category, data.description, data.priority]
    );
    const feedback = res.rows[0];
    await enqueueSync(client, {
      shopId,
      entityType: 'user_feedback',
      entityId: id,
      operation: 'INSERT',
      payload: feedback,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'USER_FEEDBACK',
      actionType: 'CREATE',
      recordId: id,
      newValue: feedback,
      ipAddress,
      deviceId,
    });
    return feedback;
  });
}

function getAppVersionInfo() {
  const pkgPath = path.resolve(__dirname, '../../package.json');
  let pkgVersion = '0.1.0';
  try {
    const raw = fs.readFileSync(pkgPath, 'utf8');
    pkgVersion = JSON.parse(raw).version || '0.1.0';
  } catch (_err) {
    // Fallback
  }

  const currentVersion = process.env.APP_VERSION || pkgVersion;
  const latestVersion = process.env.LATEST_APP_VERSION || currentVersion;
  const updateAvailable = currentVersion !== latestVersion;

  return {
    app_name: 'CyclePro India Desktop ERP',
    platform: 'Electron + React + Local PostgreSQL',
    current_version: currentVersion,
    latest_version: latestVersion,
    update_available: updateAvailable,
    channel: process.env.UPDATE_CHANNEL || 'stable',
    release_notes: updateAvailable
      ? `Version ${latestVersion} is ready with sync performance and GST compliance improvements.`
      : 'You are running the latest verified offline-first release.',
    checked_at: new Date().toISOString(),
  };
}

module.exports = {
  getOverview,
  getCharts,
  quickSearch,
  getMultiShopRanking,
  getHealth,
  listNotices,
  createNotice,
  updateNotice,
  deleteNotice,
  listCalendarEvents,
  createCalendarEvent,
  updateCalendarEvent,
  deleteCalendarEvent,
  listDocuments,
  uploadDocument,
  getDocumentForDownload,
  softDeleteDocument,
  restoreDocument,
  listAuditLogs,
  listSupportAndFeedback,
  createSupportTicket,
  createUserFeedback,
  getAppVersionInfo,
};
