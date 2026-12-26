const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const MASKED_COST_PROFIT_KEYS = new Set([
  'purchase_price',
  'purchase_rate',
  'landing_cost',
  'stock_valuation',
  'estimated_profit',
  'gross_profit',
  'net_profit',
  'cogs',
  'total_purchase_cost',
  'total_purchase_value',
  'gross_margin',
  'gross_margin_pct',
  'expected_margin',
  'blocked_capital',
]);

const NON_SUMMABLE_NUMERIC_KEYS = new Set([
  'age_days',
  'overdue_days',
  'days_overdue',
  'credit_days',
  'gst_rate',
  'tax_rate_pct',
  'gross_margin_pct',
  'warranty_months',
  'min_stock_alert',
  'charged_weight',
]);

const REPORT_CATALOG = {
  SALES: {
    label: 'Sales',
    reports: [
      {
        key: 'sales-register',
        title: 'Sales Register (Bill-Wise)',
        description: 'Invoice-wise retail & wholesale cycle sales with Frame No, Payment Mode & GST',
        ownerOnly: false,
      },
      {
        key: 'sales-model-analysis',
        title: 'Model & Brand Sales Analysis',
        description: 'Units sold, revenue, purchase cost & gross margin grouped by Brand & Model',
        ownerOnly: false,
      },
      {
        key: 'sales-estimations',
        title: 'Estimations / Kaccha Bill Report',
        description: 'Tracker of Pending, Converted to Invoice, and Expired customer quotations',
        ownerOnly: false,
      },
    ],
  },
  STOCK: {
    label: 'Stock & Inventory',
    reports: [
      {
        key: 'stock-valuation',
        title: 'Current Stock Valuation',
        description: 'Available cycles grouped by Brand/Model with Cost, MRP & Expected Margin',
        ownerOnly: true,
      },
      {
        key: 'stock-aging',
        title: 'Stock Aging Report',
        description: 'Unsold cycles in 0–30, 31–60, 61–90 & 90+ Days buckets with Blocked Capital',
        ownerOnly: false,
      },
      {
        key: 'ecycle-warranty-register',
        title: 'E-Cycle Component & Warranty Register',
        description: 'Frame No, Battery, Motor & Charger serials with Sale Date & Warranty status',
        ownerOnly: false,
      },
      {
        key: 'stock-low-alert',
        title: 'Low Stock Alert',
        description: 'Variants at or below minimum stock alert',
        ownerOnly: false,
      },
      {
        key: 'stock-damaged-returned',
        title: 'Damaged & Returned Units',
        description: 'Non-sellable cycle units',
        ownerOnly: false,
      },
      {
        key: 'stock-adjustments',
        title: 'Stock Adjustment Log',
        description: 'Audit trail of status changes & approvals',
        ownerOnly: false,
      },
    ],
  },
  PURCHASE: {
    label: 'Purchase',
    reports: [
      {
        key: 'purchase-register',
        title: 'Purchase Register',
        description: 'Multi-variant tax invoices, due dates & payment status',
        ownerOnly: false,
      },
      {
        key: 'purchase-supplier-wise',
        title: 'Supplier-Wise Purchases',
        description: 'Bill count & total purchase per supplier',
        ownerOnly: false,
      },
      {
        key: 'purchase-short-received',
        title: 'Short-Received Register',
        description: 'Invoiced vs received cycle shortages',
        ownerOnly: false,
      },
      {
        key: 'purchase-transport-pod',
        title: 'Transport / GCN & POD',
        description: 'LR/GCN tracking and POD status',
        ownerOnly: false,
      },
      {
        key: 'purchase-returns',
        title: 'Purchase Returns & CN',
        description: 'Returned cycle units & credit notes',
        ownerOnly: false,
      },
      {
        key: 'purchase-due-msme',
        title: 'MSME 45-Day Due Bills',
        description: 'Unpaid supplier bills & overdue days',
        ownerOnly: false,
      },
    ],
  },
  ACCOUNTS_FINANCE: {
    label: 'Accounts & Finance',
    reports: [
      {
        key: 'daily-cashbook',
        title: 'Daily Cashbook / Daybook',
        description: 'Actual Cash/UPI receipts, Udhar recoveries, supplier payments & expenses',
        ownerOnly: false,
      },
      {
        key: 'profit-loss',
        title: 'Profit & Loss (P&L) Statement',
        description: 'Net Sales Revenue − COGS (Sold Cycle Cost) = Gross Profit − Expenses = Net Profit',
        ownerOnly: true,
      },
      {
        key: 'customer-receivables',
        title: 'Customer Receivables (Udhar Ageing)',
        description: 'Customers with pending Udhar balance, last payment date & overdue days',
        ownerOnly: false,
      },
      {
        key: 'supplier-payables',
        title: 'Supplier Payables',
        description: 'Distributors/suppliers with pending purchase balances & unpaid bill counts',
        ownerOnly: false,
      },
      {
        key: 'expense-summary',
        title: 'Expense Category Summary',
        description: 'Shop expenses grouped by category',
        ownerOnly: false,
      },
    ],
  },
  GST: {
    label: 'GST Compliance',
    reports: [
      {
        key: 'gstr1-outward',
        title: 'GSTR-1 (Outward Supplies)',
        description: 'Split into B2B Invoices (valid GSTIN) and B2C Summary with CGST/SGST/IGST',
        ownerOnly: false,
      },
      {
        key: 'gstr2-itc',
        title: 'GSTR-2 / Purchase ITC Register',
        description: 'Supplier tax invoices with GSTIN and eligible Input Tax Credit',
        ownerOnly: false,
      },
      {
        key: 'hsn-summary',
        title: 'HSN-Wise GST Summary',
        description: 'Outward supplies grouped by HSN Code (8712, 8711, 8507) with Qty & GST',
        ownerOnly: false,
      },
      {
        key: 'gstr3b-net-liability',
        title: 'GSTR-3B Net Tax Liability',
        description: 'Total Output GST (Sales) minus Total Input ITC (Purchases) = Net Payable',
        ownerOnly: false,
      },
    ],
  },
};

const CUSTOM_DATA_SOURCES = {
  SALES: {
    from: `sales_invoices si LEFT JOIN customers c ON c.id = si.customer_id`,
    shopCol: 'si.shop_id',
    dateCol: 'si.invoice_date',
    stateCol: 'c.state',
    statusCol: 'si.payment_status',
    columns: {
      invoice_number: { sql: 'COALESCE(si.invoice_no, si.invoice_number)', label: 'Invoice No', numeric: false },
      invoice_date: { sql: 'si.invoice_date', label: 'Invoice Date', numeric: false },
      customer_name: { sql: 'COALESCE(c.full_name, c.name, \'Walk-in Customer\')', label: 'Customer', numeric: false },
      gst_mode: { sql: 'COALESCE(si.gst_mode, si.billing_mode)', label: 'GST Mode', numeric: false },
      subtotal: { sql: 'COALESCE(si.taxable_amount, si.subtotal, 0)', label: 'Taxable (₹)', numeric: true },
      total_amount: { sql: 'COALESCE(si.grand_total, si.total_amount, 0)', label: 'Total (₹)', numeric: true },
      paid_amount: { sql: 'COALESCE(si.paid_amount, 0)', label: 'Paid (₹)', numeric: true },
      payment_status: { sql: 'si.payment_status', label: 'Status', numeric: false },
    },
  },
  PURCHASES: {
    from: `purchases p JOIN suppliers s ON s.id = p.supplier_id`,
    shopCol: 'p.shop_id',
    dateCol: 'p.invoice_date',
    stateCol: 's.state',
    statusCol: 'p.payment_status',
    columns: {
      internal_pur_no: { sql: 'p.internal_pur_no', label: 'PUR No', numeric: false },
      invoice_number: { sql: 'p.invoice_number', label: 'Supplier Inv', numeric: false },
      invoice_date: { sql: 'p.invoice_date', label: 'Invoice Date', numeric: false },
      supplier_name: { sql: 's.name', label: 'Supplier', numeric: false },
      supplier_state: { sql: 's.state', label: 'State', numeric: false },
      subtotal: { sql: 'p.subtotal', label: 'Taxable (₹)', numeric: true },
      gst_total: { sql: 'p.gst_total', label: 'GST (₹)', numeric: true },
      total_amount: { sql: 'p.total_amount', label: 'Total (₹)', numeric: true },
      payment_status: { sql: 'p.payment_status', label: 'Status', numeric: false },
    },
  },
  STOCK: {
    from: `v_stock_ageing_report v`,
    shopCol: 'v.shop_id',
    dateCol: 'v.created_at::date',
    stateCol: null,
    statusCol: 'v.status',
    columns: {
      frame_number: { sql: 'v.frame_number', label: 'Frame No', numeric: false },
      model_name: { sql: 'v.model_name', label: 'Model', numeric: false },
      brand_name: { sql: 'v.brand_name', label: 'Brand', numeric: false },
      size: { sql: 'v.size', label: 'Size', numeric: false },
      color: { sql: 'v.color', label: 'Color', numeric: false },
      age_bucket: { sql: 'v.age_bucket', label: 'Age Bucket', numeric: false },
      age_days: { sql: 'v.age_days', label: 'Age (Days)', numeric: true },
      landing_cost: { sql: 'v.landing_cost', label: 'Landing Cost (₹)', numeric: true },
      selling_price: { sql: 'v.selling_price', label: 'Selling Price (₹)', numeric: true },
      estimated_profit: { sql: 'v.estimated_profit', label: 'Est. Profit (₹)', numeric: true },
      status: { sql: 'v.status', label: 'Status', numeric: false },
    },
  },
  CUSTOMERS: {
    from: `customers c`,
    shopCol: 'c.shop_id',
    dateCol: 'c.created_at::date',
    stateCol: 'c.state',
    statusCol: null,
    columns: {
      customer_code: { sql: 'c.customer_code', label: 'Code', numeric: false },
      full_name: { sql: 'COALESCE(c.full_name, c.name)', label: 'Customer Name', numeric: false },
      mobile: { sql: 'COALESCE(c.mobile, c.phone)', label: 'Mobile', numeric: false },
      village_city: { sql: 'COALESCE(c.village_city, c.city)', label: 'City', numeric: false },
      state: { sql: 'c.state', label: 'State', numeric: false },
      current_balance: { sql: 'c.current_balance', label: 'Udhar (₹)', numeric: true },
      advance_balance: { sql: 'c.advance_balance', label: 'Advance (₹)', numeric: true },
    },
  },
  SUPPLIERS: {
    from: `suppliers s`,
    shopCol: 's.shop_id',
    dateCol: 's.created_at::date',
    stateCol: 's.state',
    statusCol: 's.supplier_type',
    columns: {
      name: { sql: 's.name', label: 'Supplier Name', numeric: false },
      branch_name: { sql: 's.branch_name', label: 'Branch', numeric: false },
      supplier_type: { sql: 's.supplier_type', label: 'Type', numeric: false },
      state: { sql: 's.state', label: 'State', numeric: false },
      gstin: { sql: 's.gstin', label: 'GSTIN', numeric: false },
      credit_days: { sql: 's.credit_days', label: 'Credit Days', numeric: true },
      current_balance: { sql: 's.current_balance', label: 'Payable (₹)', numeric: true },
    },
  },
  LEDGER: {
    from: `ledger_entries le`,
    shopCol: 'le.shop_id',
    dateCol: 'le.entry_date',
    stateCol: null,
    statusCol: 'le.reference_type',
    columns: {
      entry_date: { sql: 'le.entry_date', label: 'Date', numeric: false },
      reference_type: { sql: 'le.reference_type', label: 'Type', numeric: false },
      description: { sql: 'le.description', label: 'Particulars', numeric: false },
      debit_amount: { sql: 'le.debit_amount', label: 'Debit (₹)', numeric: true },
      credit_amount: { sql: 'le.credit_amount', label: 'Credit (₹)', numeric: true },
    },
  },
};

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function getPermissionFlags(client, user) {
  if (user.role === 'OWNER') {
    return { canViewCost: true, canViewProfit: true };
  }
  const r = await client.query(
    `SELECT COALESCE(r.permissions, '{}'::jsonb) AS role_perms,
            COALESCE(usa.custom_permissions, '{}'::jsonb) AS custom_perms
     FROM users u
     JOIN roles r ON r.id = u.role_id
     LEFT JOIN user_shop_access usa ON usa.user_id = u.id AND usa.shop_id = $2
     WHERE u.id = $1
     LIMIT 1`,
    [user.user_id, user.shop_id]
  );
  const perms = {
    ...(r.rows[0]?.role_perms || {}),
    ...(r.rows[0]?.custom_perms || {}),
  };
  return {
    canViewCost: Boolean(perms.all || perms.view_purchase_price || perms.purchase_price),
    canViewProfit: Boolean(perms.all || perms.view_profit || perms.profit),
  };
}

function applyColumnMasking(reportPayload, flags) {
  const maskCost = !flags.canViewCost;
  const maskProfit = !flags.canViewProfit;
  if (!maskCost && !maskProfit) return reportPayload;

  const isRestrictedKey = (key) => {
    if (
      maskCost &&
      [
        'purchase_price',
        'purchase_rate',
        'landing_cost',
        'stock_valuation',
        'total_purchase_cost',
        'total_purchase_value',
        'cogs',
        'blocked_capital',
      ].includes(key)
    ) {
      return true;
    }
    if (
      maskProfit &&
      ['estimated_profit', 'gross_profit', 'net_profit', 'gross_margin', 'gross_margin_pct', 'expected_margin'].includes(key)
    ) {
      return true;
    }
    return false;
  };

  const columns = (reportPayload.columns || []).filter((c) => !isRestrictedKey(c.key));
  const rows = (reportPayload.rows || []).map((row) => {
    const clean = { ...row };
    for (const k of MASKED_COST_PROFIT_KEYS) {
      if (isRestrictedKey(k) && k in clean) {
        delete clean[k];
      }
    }
    return clean;
  });

  const summary_kpis = { ...(reportPayload.summary_kpis || {}) };
  for (const k of Object.keys(summary_kpis)) {
    if (isRestrictedKey(k)) delete summary_kpis[k];
  }

  let totals_row = reportPayload.totals_row ? { ...reportPayload.totals_row } : null;
  if (totals_row) {
    for (const k of Object.keys(totals_row)) {
      if (isRestrictedKey(k)) delete totals_row[k];
    }
  }

  return { ...reportPayload, summary_kpis, columns, rows, totals_row };
}

function computeTotalsRow(columns, rows, explicitTotals = null) {
  if (!Array.isArray(columns) || columns.length === 0 || !Array.isArray(rows) || rows.length === 0) {
    return null;
  }
  const totals = {};
  columns.forEach((col, idx) => {
    if (explicitTotals && Object.prototype.hasOwnProperty.call(explicitTotals, col.key)) {
      totals[col.key] = explicitTotals[col.key];
      return;
    }
    if (idx === 0) {
      totals[col.key] = 'Total';
      return;
    }
    if (NON_SUMMABLE_NUMERIC_KEYS.has(col.key)) {
      totals[col.key] = '';
      return;
    }
    const isNumericCol =
      col.numeric === true ||
      rows.every((r) => r[col.key] === null || r[col.key] === undefined || typeof r[col.key] === 'number' || (/^-?\d+(\.\d+)?$/.test(String(r[col.key]).trim()) && !col.key.includes('date') && !col.key.includes('mobile') && !col.key.includes('code') && !col.key.includes('hsn') && !col.key.includes('gstin') && !col.key.includes('no') && !col.key.includes('serial')));

    if (isNumericCol) {
      const sum = rows.reduce((acc, r) => acc + (Number(r[col.key]) || 0), 0);
      totals[col.key] = round2(sum);
    } else {
      totals[col.key] = '';
    }
  });
  return totals;
}

async function getCatalog(_req, res) {
  return res.json({ categories: REPORT_CATALOG, custom_sources: CUSTOM_DATA_SOURCES });
}

async function runCoreReport(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const { category, reportKey } = req.params;
  const fromDate = req.query.from_date || '2020-01-01';
  const toDate = req.query.to_date || '2099-12-31';
  const firmId = req.query.firm_id || req.user.firm_id || null;
  const scope = req.query.scope === 'ALL_SHOPS' ? 'ALL_SHOPS' : 'SINGLE_SHOP';
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
  const offset = Math.max(0, Number(req.query.offset) || 0);

  try {
    const result = await withShopRls(shopId, async (client) => {
      const flags = await getPermissionFlags(client, req.user);
      let shopIds = [shopId];
      if (scope === 'ALL_SHOPS' && ownerId) {
        const sRes = await client.query(`SELECT id FROM shops WHERE owner_id = $1`, [ownerId]);
        if (sRes.rows.length > 0) shopIds = sRes.rows.map((s) => s.id);
      }

      let payload = {
        summary_kpis: {},
        columns: [],
        rows: [],
        totals_row: null,
      };

      // =====================================================================
      // A. SALES REPORTS
      // =====================================================================
      if (reportKey === 'sales-register') {
        const r = await client.query(
          `WITH inv_items AS (
             SELECT COALESCE(sitem.sales_invoice_id, sitem.invoice_id) AS inv_id,
                    STRING_AGG(
                      DISTINCT TRIM(CONCAT(COALESCE(cm.name, 'Bicycle'), CASE WHEN COALESCE(sitem.frame_number_snapshot, cu.frame_number, '') <> '' THEN ' [' || COALESCE(sitem.frame_number_snapshot, cu.frame_number) || ']' ELSE '' END)),
                      ', '
                    ) AS cycles_frames
             FROM sales_items sitem
             LEFT JOIN cycle_units cu ON cu.id = sitem.cycle_unit_id
             LEFT JOIN cycle_variants cv ON cv.id = COALESCE(sitem.variant_id, cu.variant_id)
             LEFT JOIN cycle_models cm ON cm.id = cv.model_id
             WHERE sitem.shop_id = ANY($1::uuid[]) AND COALESCE(sitem.is_active, TRUE) = TRUE
             GROUP BY COALESCE(sitem.sales_invoice_id, sitem.invoice_id)
           ),
           inv_pay AS (
             SELECT COALESCE(p.sales_invoice_id, p.reference_id) AS inv_id,
                    COUNT(DISTINCT p.payment_mode)::int AS mode_count,
                    MIN(p.payment_mode) AS single_mode
             FROM payments p
             WHERE p.shop_id = ANY($1::uuid[]) AND COALESCE(p.is_active, TRUE) = TRUE
               AND COALESCE(p.sales_invoice_id, p.reference_id) IS NOT NULL
             GROUP BY COALESCE(p.sales_invoice_id, p.reference_id)
           )
           SELECT COALESCE(si.invoice_no, si.invoice_number) AS invoice_no,
                  si.invoice_date::date::text AS invoice_date,
                  TRIM(CONCAT(COALESCE(c.full_name, c.name, 'Walk-in Customer'), CASE WHEN COALESCE(c.mobile, c.phone, '') <> '' THEN ' (' || COALESCE(c.mobile, c.phone) || ')' ELSE '' END)) AS customer_display,
                  COALESCE(ii.cycles_frames, 'Cycle Sale') AS cycles_frames,
                  CASE
                    WHEN COALESCE(si.paid_amount, 0) <= 0 THEN 'CREDIT'
                    WHEN COALESCE(ip.mode_count, 0) > 1 THEN 'SPLIT'
                    WHEN COALESCE(ip.single_mode, '') <> '' THEN ip.single_mode
                    WHEN COALESCE(si.balance_amount, 0) > 0 THEN 'PARTIAL'
                    ELSE 'CASH'
                  END AS payment_mode,
                  ROUND(COALESCE(si.taxable_amount, si.subtotal, 0)::numeric, 2)::float8 AS taxable_amount,
                  ROUND((COALESCE(si.cgst_amount, 0) + COALESCE(si.sgst_amount, 0) + COALESCE(si.igst_amount, 0))::numeric, 2)::float8 AS gst_amount,
                  ROUND(COALESCE(si.grand_total, si.total_amount, 0)::numeric, 2)::float8 AS grand_total
           FROM sales_invoices si
           LEFT JOIN customers c ON c.id = si.customer_id
           LEFT JOIN inv_items ii ON ii.inv_id = si.id
           LEFT JOIN inv_pay ip ON ip.inv_id = si.id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
             AND COALESCE(si.is_active, TRUE) = TRUE
             AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
           ORDER BY si.invoice_date DESC, si.created_at DESC
           LIMIT $5 OFFSET $6`,
          [shopIds, fromDate, toDate, firmId, limit, offset]
        );
        const totalTaxable = round2(r.rows.reduce((a, row) => a + Number(row.taxable_amount || 0), 0));
        const totalGst = round2(r.rows.reduce((a, row) => a + Number(row.gst_amount || 0), 0));
        const totalGrand = round2(r.rows.reduce((a, row) => a + Number(row.grand_total || 0), 0));
        const cols = [
          { key: 'invoice_no', label: 'Invoice No' },
          { key: 'invoice_date', label: 'Date' },
          { key: 'customer_display', label: 'Customer & Mobile' },
          { key: 'cycles_frames', label: 'Cycle Model / Frame No' },
          { key: 'payment_mode', label: 'Payment Mode' },
          { key: 'taxable_amount', label: 'Taxable (₹)', numeric: true },
          { key: 'gst_amount', label: 'GST (₹)', numeric: true },
          { key: 'grand_total', label: 'Grand Total (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: {
            total_invoices: r.rows.length,
            total_taxable: totalTaxable,
            total_gst: totalGst,
            total_sales: totalGrand,
          },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'sales-model-analysis') {
        const r = await client.query(
          `SELECT COALESCE(b.name, 'Unbranded') AS brand_name,
                  COALESCE(cm.name, 'Standard Cycle') AS model_name,
                  SUM(COALESCE(sitem.quantity, sitem.qty, 1))::int AS units_sold,
                  ROUND(SUM(COALESCE(sitem.line_total, sitem.total_amount, 0))::numeric, 2)::float8 AS total_revenue,
                  ROUND(SUM(COALESCE(cu.landing_cost, cu.purchase_price, 0) * COALESCE(sitem.quantity, sitem.qty, 1))::numeric, 2)::float8 AS total_purchase_cost,
                  ROUND((SUM(COALESCE(sitem.line_total, sitem.total_amount, 0)) - SUM(COALESCE(cu.landing_cost, cu.purchase_price, 0) * COALESCE(sitem.quantity, sitem.qty, 1)))::numeric, 2)::float8 AS gross_margin,
                  CASE
                    WHEN SUM(COALESCE(sitem.line_total, sitem.total_amount, 0)) > 0
                    THEN ROUND(((SUM(COALESCE(sitem.line_total, sitem.total_amount, 0)) - SUM(COALESCE(cu.landing_cost, cu.purchase_price, 0) * COALESCE(sitem.quantity, sitem.qty, 1))) * 100.0 / SUM(COALESCE(sitem.line_total, sitem.total_amount, 0)))::numeric, 2)::float8
                    ELSE 0
                  END AS gross_margin_pct
           FROM sales_items sitem
           JOIN sales_invoices si ON si.id = COALESCE(sitem.sales_invoice_id, sitem.invoice_id)
           LEFT JOIN cycle_units cu ON cu.id = sitem.cycle_unit_id
           LEFT JOIN cycle_variants cv ON cv.id = COALESCE(sitem.variant_id, cu.variant_id)
           LEFT JOIN cycle_models cm ON cm.id = cv.model_id
           LEFT JOIN brands b ON b.id = cm.brand_id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
             AND COALESCE(si.is_active, TRUE) = TRUE
             AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
             AND COALESCE(sitem.is_active, TRUE) = TRUE
           GROUP BY COALESCE(b.name, 'Unbranded'), COALESCE(cm.name, 'Standard Cycle')
           ORDER BY units_sold DESC, total_revenue DESC`,
          [shopIds, fromDate, toDate, firmId]
        );
        const totalUnits = r.rows.reduce((a, row) => a + Number(row.units_sold || 0), 0);
        const totalRev = round2(r.rows.reduce((a, row) => a + Number(row.total_revenue || 0), 0));
        const totalCost = round2(r.rows.reduce((a, row) => a + Number(row.total_purchase_cost || 0), 0));
        const totalMargin = round2(totalRev - totalCost);
        const marginPct = totalRev > 0 ? round2((totalMargin * 100) / totalRev) : 0;
        const cols = [
          { key: 'brand_name', label: 'Brand' },
          { key: 'model_name', label: 'Cycle Model' },
          { key: 'units_sold', label: 'Units Sold (PCS)', numeric: true },
          { key: 'total_revenue', label: 'Total Revenue (₹)', numeric: true },
          { key: 'total_purchase_cost', label: 'Purchase Cost (₹)', numeric: true },
          { key: 'gross_margin', label: 'Gross Margin (₹)', numeric: true },
          { key: 'gross_margin_pct', label: 'Margin (%)', numeric: true },
        ];
        payload = {
          summary_kpis: {
            models_sold: r.rows.length,
            total_units_pcs: totalUnits,
            total_revenue: totalRev,
            gross_profit: totalMargin,
          },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows, { gross_margin_pct: marginPct }),
        };
      } else if (reportKey === 'sales-estimations') {
        const r = await client.query(
          `SELECT e.estimate_no,
                  e.estimate_date::date::text AS estimate_date,
                  e.valid_until::date::text AS valid_until,
                  TRIM(CONCAT(COALESCE(e.customer_name, 'Walk-in'), CASE WHEN COALESCE(e.customer_mobile, '') <> '' THEN ' (' || e.customer_mobile || ')' ELSE '' END)) AS customer_display,
                  ROUND(COALESCE(e.grand_total, 0)::numeric, 2)::float8 AS grand_total,
                  CASE
                    WHEN e.status = 'CONVERTED' THEN 'CONVERTED'
                    WHEN e.valid_until IS NOT NULL AND e.valid_until < CURRENT_DATE THEN 'EXPIRED'
                    ELSE COALESCE(e.status, 'OPEN')
                  END AS effective_status,
                  COALESCE(si.invoice_no, si.invoice_number, '—') AS converted_invoice_no
           FROM estimations e
           LEFT JOIN sales_invoices si ON si.id = e.converted_invoice_id
           WHERE e.shop_id = ANY($1::uuid[])
             AND e.estimate_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR e.firm_id = $4::uuid)
           ORDER BY e.estimate_date DESC, e.created_at DESC
           LIMIT $5 OFFSET $6`,
          [shopIds, fromDate, toDate, firmId, limit, offset]
        );
        const pendingCnt = r.rows.filter((x) => x.effective_status === 'OPEN').length;
        const convertedCnt = r.rows.filter((x) => x.effective_status === 'CONVERTED').length;
        const expiredCnt = r.rows.filter((x) => x.effective_status === 'EXPIRED').length;
        const totalEstAmt = round2(r.rows.reduce((a, row) => a + Number(row.grand_total || 0), 0));
        const cols = [
          { key: 'estimate_no', label: 'Estimate No' },
          { key: 'estimate_date', label: 'Date' },
          { key: 'valid_until', label: 'Valid Until' },
          { key: 'customer_display', label: 'Customer & Mobile' },
          { key: 'grand_total', label: 'Estimate Total (₹)', numeric: true },
          { key: 'effective_status', label: 'Status' },
          { key: 'converted_invoice_no', label: 'Converted Invoice' },
        ];
        payload = {
          summary_kpis: {
            total_estimations: r.rows.length,
            pending_count: pendingCnt,
            converted_count: convertedCnt,
            expired_count: expiredCnt,
            total_value: totalEstAmt,
          },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      }

      // =====================================================================
      // B. STOCK & INVENTORY REPORTS
      // =====================================================================
      else if (reportKey === 'stock-valuation') {
        const r = await client.query(
          `SELECT b.name AS brand_name,
                  cm.name AS model_name,
                  COUNT(cu.id)::int AS available_qty,
                  ROUND(SUM(COALESCE(cu.landing_cost, cu.purchase_price, 0))::numeric, 2)::float8 AS total_purchase_value,
                  ROUND(SUM(COALESCE(NULLIF(cu.mrp, 0), cu.selling_price, 0))::numeric, 2)::float8 AS total_mrp_value,
                  ROUND((SUM(COALESCE(NULLIF(cu.selling_price, 0), cu.mrp, 0)) - SUM(COALESCE(cu.landing_cost, cu.purchase_price, 0)))::numeric, 2)::float8 AS expected_margin
           FROM cycle_units cu
           JOIN cycle_variants cv ON cv.id = cu.variant_id
           JOIN cycle_models cm ON cm.id = cv.model_id
           JOIN brands b ON b.id = cm.brand_id
           WHERE cu.shop_id = ANY($1::uuid[])
             AND ($2::uuid IS NULL OR cu.firm_id = $2::uuid)
             AND cu.status = 'AVAILABLE'
           GROUP BY b.name, cm.name
           ORDER BY available_qty DESC, total_purchase_value DESC`,
          [shopIds, firmId]
        );
        const totalQty = r.rows.reduce((a, row) => a + Number(row.available_qty || 0), 0);
        const totalCost = round2(r.rows.reduce((a, row) => a + Number(row.total_purchase_value || 0), 0));
        const totalMrp = round2(r.rows.reduce((a, row) => a + Number(row.total_mrp_value || 0), 0));
        const totalExpMargin = round2(r.rows.reduce((a, row) => a + Number(row.expected_margin || 0), 0));
        const cols = [
          { key: 'brand_name', label: 'Brand' },
          { key: 'model_name', label: 'Cycle Model' },
          { key: 'available_qty', label: 'Available Qty (PCS)', numeric: true },
          { key: 'total_purchase_value', label: 'Purchase Value / Cost (₹)', numeric: true },
          { key: 'total_mrp_value', label: 'Total MRP Value (₹)', numeric: true },
          { key: 'expected_margin', label: 'Expected Margin (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: {
            available_pcs: totalQty,
            stock_valuation: totalCost,
            total_mrp_value: totalMrp,
            estimated_profit: totalExpMargin,
          },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'stock-aging') {
        const r = await client.query(
          `SELECT cu.frame_number,
                  CONCAT(b.name, ' ', cm.name) AS brand_model,
                  cu.created_at::date::text AS arrival_date,
                  GREATEST(0, EXTRACT(DAY FROM NOW() - cu.created_at))::int AS age_days,
                  CASE
                    WHEN EXTRACT(DAY FROM NOW() - cu.created_at) <= 30 THEN '0-30 Days'
                    WHEN EXTRACT(DAY FROM NOW() - cu.created_at) <= 60 THEN '31-60 Days'
                    WHEN EXTRACT(DAY FROM NOW() - cu.created_at) <= 90 THEN '61-90 Days'
                    ELSE '90+ Days (Slow-Moving)'
                  END AS age_bucket,
                  ROUND(COALESCE(cu.landing_cost, cu.purchase_price, 0)::numeric, 2)::float8 AS blocked_capital
           FROM cycle_units cu
           JOIN cycle_variants cv ON cv.id = cu.variant_id
           JOIN cycle_models cm ON cm.id = cv.model_id
           JOIN brands b ON b.id = cm.brand_id
           WHERE cu.shop_id = ANY($1::uuid[])
             AND ($2::uuid IS NULL OR cu.firm_id = $2::uuid)
             AND cu.status = 'AVAILABLE'
           ORDER BY age_days DESC, cu.created_at ASC
           LIMIT $3 OFFSET $4`,
          [shopIds, firmId, limit, offset]
        );
        const b0 = r.rows.filter((x) => x.age_days <= 30).length;
        const b31 = r.rows.filter((x) => x.age_days > 30 && x.age_days <= 60).length;
        const b61 = r.rows.filter((x) => x.age_days > 60 && x.age_days <= 90).length;
        const b90 = r.rows.filter((x) => x.age_days > 90).length;
        const blockedCap = round2(r.rows.reduce((a, row) => a + Number(row.blocked_capital || 0), 0));
        const cols = [
          { key: 'frame_number', label: 'Frame No' },
          { key: 'brand_model', label: 'Brand & Model' },
          { key: 'arrival_date', label: 'Arrival Date' },
          { key: 'age_days', label: 'Days in Shop', numeric: true },
          { key: 'age_bucket', label: 'Age Bucket' },
          { key: 'blocked_capital', label: 'Blocked Capital (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: {
            bucket_0_30_pcs: b0,
            bucket_31_60_pcs: b31,
            bucket_61_90_pcs: b61,
            bucket_90_plus_pcs: b90,
            blocked_capital: blockedCap,
          },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'ecycle-warranty-register') {
        const r = await client.query(
          `SELECT cu.frame_number,
                  CONCAT(b.name, ' ', cm.name) AS model_name,
                  COALESCE(NULLIF(cu.battery_serial, ''), cu.battery_no, '—') AS battery_serial,
                  COALESCE(NULLIF(cu.motor_serial, ''), cu.motor_no, '—') AS motor_serial,
                  COALESCE(NULLIF(cu.charger_serial, ''), cu.charger_no, '—') AS charger_serial,
                  COALESCE(cu.sold_at::date::text, 'In Stock') AS sale_date,
                  CASE
                    WHEN cu.status NOT IN ('SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE') OR cu.sold_at IS NULL THEN 'IN STOCK'
                    WHEN (cu.sold_at + (COALESCE(cm.warranty_months, 12) || ' months')::interval) >= NOW()
                      THEN 'ACTIVE (Exp ' || TO_CHAR(cu.sold_at + (COALESCE(cm.warranty_months, 12) || ' months')::interval, 'YYYY-MM-DD') || ')'
                    ELSE 'EXPIRED'
                  END AS warranty_status
           FROM cycle_units cu
           JOIN cycle_variants cv ON cv.id = cu.variant_id
           JOIN cycle_models cm ON cm.id = cv.model_id
           JOIN brands b ON b.id = cm.brand_id
           WHERE cu.shop_id = ANY($1::uuid[])
             AND ($2::uuid IS NULL OR cu.firm_id = $2::uuid)
             AND (
               COALESCE(cm.is_electric, cm.is_e_cycle, FALSE) = TRUE
               OR COALESCE(cu.battery_serial, cu.battery_no, '') <> ''
               OR COALESCE(cu.motor_serial, cu.motor_no, '') <> ''
               OR COALESCE(cu.charger_serial, cu.charger_no, '') <> ''
             )
           ORDER BY cu.sold_at DESC NULLS LAST, cu.created_at DESC
           LIMIT $3 OFFSET $4`,
          [shopIds, firmId, limit, offset]
        );
        const cols = [
          { key: 'frame_number', label: 'Frame No' },
          { key: 'model_name', label: 'E-Cycle Model' },
          { key: 'battery_serial', label: 'Battery Serial' },
          { key: 'motor_serial', label: 'Motor Serial' },
          { key: 'charger_serial', label: 'Charger Serial' },
          { key: 'sale_date', label: 'Sale Date' },
          { key: 'warranty_status', label: 'Warranty Expiry Status' },
        ];
        payload = {
          summary_kpis: { ecycle_units_count: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: null,
        };
      } else if (reportKey === 'stock-low-alert') {
        const r = await client.query(
          `SELECT m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color,
                  v.min_stock_alert, COUNT(cu.id)::int AS available_pcs
           FROM cycle_variants v
           JOIN cycle_models m ON m.id = v.model_id
           LEFT JOIN cycle_units cu ON cu.variant_id = v.id AND cu.status = 'AVAILABLE'
           WHERE v.shop_id = ANY($1::uuid[]) AND v.is_active = TRUE
           GROUP BY v.id, m.name
           HAVING COUNT(cu.id) <= v.min_stock_alert`,
          [shopIds]
        );
        const cols = [
          { key: 'model_name', label: 'Model' },
          { key: 'size', label: 'Size' },
          { key: 'color', label: 'Color' },
          { key: 'min_stock_alert', label: 'Min Alert', numeric: true },
          { key: 'available_pcs', label: 'Available (PCS)', numeric: true },
        ];
        payload = {
          summary_kpis: { low_stock_variants: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'stock-damaged-returned') {
        const r = await client.query(
          `SELECT frame_number, model_name, size, color, status,
                  ROUND(COALESCE(landing_cost, 0)::numeric, 2)::float8 AS landing_cost
           FROM v_stock_ageing_report
           WHERE shop_id = ANY($1::uuid[]) AND status IN ('DAMAGED', 'RETURNED')`,
          [shopIds]
        );
        const cols = [
          { key: 'frame_number', label: 'Frame No' },
          { key: 'model_name', label: 'Model' },
          { key: 'size', label: 'Size' },
          { key: 'status', label: 'Status' },
          { key: 'landing_cost', label: 'Cost (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: { non_sellable_pcs: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'stock-adjustments') {
        const r = await client.query(
          `SELECT sa.created_at::date::text AS adj_date, cu.frame_number, sa.adjustment_type,
                  sa.new_status, sa.reason, sa.approval_status
           FROM stock_adjustments sa
           JOIN cycle_units cu ON cu.id = sa.cycle_unit_id
           WHERE sa.shop_id = ANY($1::uuid[])
             AND sa.created_at::date BETWEEN $2::date AND $3::date
           ORDER BY sa.created_at DESC`,
          [shopIds, fromDate, toDate]
        );
        const cols = [
          { key: 'adj_date', label: 'Date' },
          { key: 'frame_number', label: 'Frame No' },
          { key: 'adjustment_type', label: 'Type' },
          { key: 'new_status', label: 'New Status' },
          { key: 'reason', label: 'Reason' },
          { key: 'approval_status', label: 'Approval' },
        ];
        payload = {
          summary_kpis: { total_adjustments: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: null,
        };
      }

      // =====================================================================
      // C. PURCHASE REPORTS
      // =====================================================================
      else if (reportKey === 'purchase-register') {
        const r = await client.query(
          `SELECT p.internal_pur_no, p.invoice_number, p.invoice_date::date::text AS invoice_date, s.name AS supplier_name,
                  ROUND(COALESCE(p.subtotal, 0)::numeric, 2)::float8 AS subtotal,
                  ROUND(COALESCE(p.gst_total, 0)::numeric, 2)::float8 AS gst_total,
                  ROUND(COALESCE(p.total_amount, 0)::numeric, 2)::float8 AS total_amount,
                  p.payment_status
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.shop_id = ANY($1::uuid[])
             AND p.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR p.firm_id = $4::uuid)
           ORDER BY p.invoice_date DESC, p.created_at DESC
           LIMIT $5 OFFSET $6`,
          [shopIds, fromDate, toDate, firmId, limit, offset]
        );
        const totalAmt = round2(r.rows.reduce((acc, row) => acc + Number(row.total_amount || 0), 0));
        const totalGst = round2(r.rows.reduce((acc, row) => acc + Number(row.gst_total || 0), 0));
        const cols = [
          { key: 'internal_pur_no', label: 'PUR No' },
          { key: 'invoice_number', label: 'Supplier Inv' },
          { key: 'invoice_date', label: 'Date' },
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'subtotal', label: 'Taxable (₹)', numeric: true },
          { key: 'gst_total', label: 'GST (₹)', numeric: true },
          { key: 'total_amount', label: 'Total (₹)', numeric: true },
          { key: 'payment_status', label: 'Status' },
        ];
        payload = {
          summary_kpis: { total_invoices: r.rows.length, total_gst: totalGst, total_amount: totalAmt },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'purchase-supplier-wise') {
        const r = await client.query(
          `SELECT s.name AS supplier_name, s.state, COUNT(p.id)::int AS bill_count,
                  ROUND(COALESCE(SUM(p.total_amount), 0)::numeric, 2)::float8 AS total_amount
           FROM suppliers s
           LEFT JOIN purchases p ON p.supplier_id = s.id AND p.invoice_date::date BETWEEN $2::date AND $3::date
           WHERE s.shop_id = ANY($1::uuid[])
           GROUP BY s.id
           ORDER BY total_amount DESC`,
          [shopIds, fromDate, toDate]
        );
        const cols = [
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'state', label: 'State' },
          { key: 'bill_count', label: 'Bills', numeric: true },
          { key: 'total_amount', label: 'Total Purchases (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: { suppliers_count: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'purchase-short-received') {
        const r = await client.query(
          `SELECT p.internal_pur_no, s.name AS supplier_name, m.name AS model_name,
                  pi.invoiced_qty, pi.received_qty, pi.short_qty
           FROM purchase_items pi
           JOIN purchases p ON p.id = pi.purchase_id
           JOIN suppliers s ON s.id = p.supplier_id
           JOIN cycle_variants v ON v.id = pi.variant_id
           JOIN cycle_models m ON m.id = v.model_id
           WHERE pi.shop_id = ANY($1::uuid[])
             AND p.invoice_date::date BETWEEN $2::date AND $3::date
             AND pi.invoiced_qty > pi.received_qty`,
          [shopIds, fromDate, toDate]
        );
        const cols = [
          { key: 'internal_pur_no', label: 'PUR No' },
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'model_name', label: 'Model' },
          { key: 'invoiced_qty', label: 'Invoiced', numeric: true },
          { key: 'received_qty', label: 'Received', numeric: true },
          { key: 'short_qty', label: 'Short (PCS)', numeric: true },
        ];
        payload = {
          summary_kpis: { short_items: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'purchase-transport-pod') {
        const r = await client.query(
          `SELECT p.internal_pur_no, td.transporter_name, td.gr_rr_gcn_no, td.nag_packages,
                  td.charged_weight, td.pod_status
           FROM transport_details td
           JOIN purchases p ON p.id = td.purchase_id
           WHERE td.shop_id = ANY($1::uuid[])
             AND p.invoice_date::date BETWEEN $2::date AND $3::date
           ORDER BY td.created_at DESC`,
          [shopIds, fromDate, toDate]
        );
        const cols = [
          { key: 'internal_pur_no', label: 'PUR No' },
          { key: 'transporter_name', label: 'Transporter' },
          { key: 'gr_rr_gcn_no', label: 'GCN / LR No' },
          { key: 'nag_packages', label: 'NAG', numeric: true },
          { key: 'charged_weight', label: 'Weight (kg)', numeric: true },
          { key: 'pod_status', label: 'POD Status' },
        ];
        payload = {
          summary_kpis: { total_shipments: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'purchase-returns') {
        const r = await client.query(
          `SELECT pr.return_no, pr.return_date::date::text AS return_date, s.name AS supplier_name,
                  cu.frame_number, ROUND(COALESCE(pr.return_amount, 0)::numeric, 2)::float8 AS return_amount, pr.status
           FROM purchase_returns pr
           JOIN suppliers s ON s.id = pr.supplier_id
           JOIN cycle_units cu ON cu.id = pr.cycle_unit_id
           WHERE pr.shop_id = ANY($1::uuid[])
             AND pr.return_date::date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const cols = [
          { key: 'return_no', label: 'Return No' },
          { key: 'return_date', label: 'Date' },
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'frame_number', label: 'Frame No' },
          { key: 'return_amount', label: 'Amount (₹)', numeric: true },
          { key: 'status', label: 'Status' },
        ];
        payload = {
          summary_kpis: { total_returns: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'purchase-due-msme') {
        const r = await client.query(
          `SELECT p.internal_pur_no, s.name AS supplier_name, p.due_date::date::text AS due_date,
                  ROUND((p.total_amount - COALESCE(p.paid_amount, 0))::numeric, 2)::float8 AS pending_amount,
                  GREATEST(0, (CURRENT_DATE - p.due_date::date))::int AS days_overdue
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.shop_id = ANY($1::uuid[]) AND p.payment_status != 'PAID'
           ORDER BY p.due_date ASC`,
          [shopIds]
        );
        const cols = [
          { key: 'internal_pur_no', label: 'PUR No' },
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'due_date', label: 'Due Date' },
          { key: 'pending_amount', label: 'Pending (₹)', numeric: true },
          { key: 'days_overdue', label: 'Days Overdue', numeric: true },
        ];
        payload = {
          summary_kpis: { unpaid_bills: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      }

      // =====================================================================
      // D. ACCOUNTS & FINANCE REPORTS
      // =====================================================================
      else if (reportKey === 'daily-cashbook') {
        // Opening balances from accounts table
        const accRes = await client.query(
          `SELECT COALESCE(SUM(opening_balance), 0) AS total_opening,
                  COALESCE(SUM(CASE WHEN UPPER(COALESCE(account_type, 'CASH')) = 'CASH' THEN current_balance ELSE 0 END), 0) AS cash_bal,
                  COALESCE(SUM(CASE WHEN UPPER(COALESCE(account_type, 'CASH')) <> 'CASH' THEN current_balance ELSE 0 END), 0) AS bank_upi_bal
           FROM accounts
           WHERE shop_id = ANY($1::uuid[]) AND COALESCE(is_active, TRUE) = TRUE`,
          [shopIds]
        );
        const openingBal = round2(accRes.rows[0]?.total_opening || 0);
        const closingCash = round2(accRes.rows[0]?.cash_bal || 0);
        const closingBankUpi = round2(accRes.rows[0]?.bank_upi_bal || 0);

        // Actual money movements only (never unpaid credit sales!)
        const txRes = await client.query(
          `SELECT * FROM (
             SELECT p.payment_date::date::text AS tx_date,
                    p.created_at,
                    COALESCE(p.payment_no, p.reference_number, 'PAY') AS voucher_no,
                    CASE
                      WHEN p.party_type = 'CUSTOMER' AND COALESCE(p.sales_invoice_id, p.reference_id) IS NOT NULL THEN 'CASH/UPI SALE RECEIPT'
                      WHEN p.party_type = 'CUSTOMER' THEN 'UDHAR RECOVERY'
                      WHEN p.party_type = 'SUPPLIER' THEN 'SUPPLIER PAYMENT'
                      ELSE COALESCE(p.payment_type, 'PAYMENT')
                    END AS tx_type,
                    COALESCE(c.full_name, c.name, s.name, p.notes, 'Party Payment') AS particulars,
                    COALESCE(p.payment_mode, 'CASH') AS payment_mode,
                    CASE WHEN p.party_type = 'CUSTOMER' OR UPPER(COALESCE(p.payment_type, '')) IN ('IN', 'RECEIPT') THEN ROUND(p.amount::numeric, 2)::float8 ELSE 0 END AS inflow,
                    CASE WHEN p.party_type = 'SUPPLIER' OR UPPER(COALESCE(p.payment_type, '')) IN ('OUT', 'PAYMENT') THEN ROUND(p.amount::numeric, 2)::float8 ELSE 0 END AS outflow
             FROM payments p
             LEFT JOIN customers c ON c.id = p.customer_id
             LEFT JOIN suppliers s ON s.id = p.supplier_id
             WHERE p.shop_id = ANY($1::uuid[])
               AND p.payment_date::date BETWEEN $2::date AND $3::date
               AND COALESCE(p.is_active, TRUE) = TRUE
               AND UPPER(COALESCE(p.payment_mode, 'CASH')) <> 'CREDIT'
             UNION ALL
             SELECT e.expense_date::date::text AS tx_date,
                    e.created_at,
                    'EXP' AS voucher_no,
                    'SHOP EXPENSE' AS tx_type,
                    CONCAT(COALESCE(e.category, 'Expense'), CASE WHEN COALESCE(e.description, e.remarks, '') <> '' THEN ' - ' || COALESCE(e.description, e.remarks) ELSE '' END) AS particulars,
                    COALESCE(e.payment_mode, 'CASH') AS payment_mode,
                    0::float8 AS inflow,
                    ROUND(e.amount::numeric, 2)::float8 AS outflow
             FROM expenses e
             WHERE e.shop_id = ANY($1::uuid[])
               AND e.expense_date::date BETWEEN $2::date AND $3::date
               AND COALESCE(e.is_active, TRUE) = TRUE
           ) t
           ORDER BY tx_date ASC, created_at ASC
           LIMIT $4 OFFSET $5`,
          [shopIds, fromDate, toDate, limit, offset]
        );

        let salesReceipts = 0;
        let udharRecoveries = 0;
        let supplierPayments = 0;
        let shopExpenses = 0;
        for (const row of txRes.rows) {
          if (row.tx_type === 'CASH/UPI SALE RECEIPT') salesReceipts += Number(row.inflow || 0);
          else if (row.tx_type === 'UDHAR RECOVERY') udharRecoveries += Number(row.inflow || 0);
          else if (row.tx_type === 'SUPPLIER PAYMENT') supplierPayments += Number(row.outflow || 0);
          else if (row.tx_type === 'SHOP EXPENSE') shopExpenses += Number(row.outflow || 0);
        }

        const cols = [
          { key: 'tx_date', label: 'Date' },
          { key: 'voucher_no', label: 'Voucher' },
          { key: 'tx_type', label: 'Transaction Type' },
          { key: 'particulars', label: 'Particulars' },
          { key: 'payment_mode', label: 'Mode' },
          { key: 'inflow', label: 'Inflow (₹)', numeric: true },
          { key: 'outflow', label: 'Outflow (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: {
            opening_balance: openingBal,
            sales_receipts: round2(salesReceipts),
            udhar_recoveries: round2(udharRecoveries),
            supplier_payments: round2(supplierPayments),
            shop_expenses: round2(shopExpenses),
            closing_cash_balance: closingCash,
            closing_bank_upi_balance: closingBankUpi,
          },
          columns: cols,
          rows: txRes.rows,
          totals_row: computeTotalsRow(cols, txRes.rows),
        };
      } else if (reportKey === 'profit-loss') {
        const salesSum = await client.query(
          `SELECT COALESCE(SUM(COALESCE(taxable_amount, subtotal, 0)), 0) AS net_sales
           FROM sales_invoices
           WHERE shop_id = ANY($1::uuid[])
             AND invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR firm_id = $4::uuid)
             AND COALESCE(is_active, TRUE) = TRUE
             AND COALESCE(status, 'ISSUED') <> 'CANCELLED'`,
          [shopIds, fromDate, toDate, firmId]
        );
        const cogsSum = await client.query(
          `SELECT COALESCE(SUM(COALESCE(NULLIF(cu.landing_cost, 0), NULLIF(cu.purchase_price, 0), 0) * COALESCE(sitem.quantity, sitem.qty, 1)), 0) AS total_cogs
           FROM sales_items sitem
           JOIN sales_invoices si ON si.id = COALESCE(sitem.sales_invoice_id, sitem.invoice_id)
           LEFT JOIN cycle_units cu ON cu.id = sitem.cycle_unit_id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
             AND COALESCE(si.is_active, TRUE) = TRUE
             AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
             AND COALESCE(sitem.is_active, TRUE) = TRUE`,
          [shopIds, fromDate, toDate, firmId]
        );
        const expSum = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS total_expenses
           FROM expenses
           WHERE shop_id = ANY($1::uuid[])
             AND expense_date::date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const netSales = round2(salesSum.rows[0]?.net_sales || 0);
        const cogs = round2(cogsSum.rows[0]?.total_cogs || 0);
        const grossProfit = round2(netSales - cogs);
        const expenses = round2(expSum.rows[0]?.total_expenses || 0);
        const netProfit = round2(grossProfit - expenses);

        const cols = [
          { key: 'line_item', label: 'Profit & Loss Statement Item' },
          { key: 'amount', label: 'Amount (₹)', numeric: true },
        ];
        const rows = [
          { line_item: 'Net Sales Revenue (Taxable)', amount: netSales },
          { line_item: 'Less: Cost of Goods Sold (COGS from Sold Cycles)', amount: -cogs },
          { line_item: 'Gross Profit', amount: grossProfit },
          { line_item: 'Less: Operating & Shop Expenses', amount: -expenses },
          { line_item: 'Net Profit / (Loss)', amount: netProfit },
        ];
        payload = {
          summary_kpis: {
            net_sales: netSales,
            cogs,
            gross_profit: grossProfit,
            total_expenses: expenses,
            net_profit: netProfit,
          },
          columns: cols,
          rows,
          totals_row: { line_item: 'Net Profit / (Loss)', amount: netProfit },
        };
      } else if (reportKey === 'customer-receivables') {
        const r = await client.query(
          `WITH cust_sales AS (
             SELECT si.customer_id,
                    COALESCE(SUM(COALESCE(si.grand_total, si.total_amount, 0)), 0) AS total_billed,
                    COALESCE(SUM(COALESCE(si.paid_amount, 0)), 0) AS total_paid,
                    MIN(CASE WHEN COALESCE(si.balance_amount, 0) > 0 THEN si.invoice_date::date END) AS oldest_unpaid_date
             FROM sales_invoices si
             WHERE si.shop_id = ANY($1::uuid[])
               AND COALESCE(si.is_active, TRUE) = TRUE
               AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
             GROUP BY si.customer_id
           ),
           cust_pay AS (
             SELECT p.customer_id, MAX(p.payment_date::date) AS last_payment_date
             FROM payments p
             WHERE p.shop_id = ANY($1::uuid[]) AND p.customer_id IS NOT NULL AND COALESCE(p.is_active, TRUE) = TRUE
             GROUP BY p.customer_id
           )
           SELECT c.customer_code,
                  COALESCE(c.full_name, c.name) AS customer_name,
                  COALESCE(c.mobile, c.phone, '—') AS mobile,
                  ROUND(COALESCE(cs.total_billed, c.current_balance)::numeric, 2)::float8 AS total_billed,
                  ROUND(COALESCE(cs.total_paid, 0)::numeric, 2)::float8 AS total_paid,
                  ROUND(COALESCE(c.current_balance, 0)::numeric, 2)::float8 AS pending_balance,
                  COALESCE(cp.last_payment_date::text, '—') AS last_payment_date,
                  GREATEST(0, (CURRENT_DATE - COALESCE(cp.last_payment_date, cs.oldest_unpaid_date, c.created_at::date)))::int AS overdue_days
           FROM customers c
           LEFT JOIN cust_sales cs ON cs.customer_id = c.id
           LEFT JOIN cust_pay cp ON cp.customer_id = c.id
           WHERE c.shop_id = ANY($1::uuid[]) AND COALESCE(c.current_balance, 0) > 0
           ORDER BY c.current_balance DESC`,
          [shopIds]
        );
        const totalPending = round2(r.rows.reduce((a, row) => a + Number(row.pending_balance || 0), 0));
        const cols = [
          { key: 'customer_code', label: 'Code' },
          { key: 'customer_name', label: 'Customer' },
          { key: 'mobile', label: 'Mobile' },
          { key: 'total_billed', label: 'Total Billed (₹)', numeric: true },
          { key: 'total_paid', label: 'Paid (₹)', numeric: true },
          { key: 'pending_balance', label: 'Pending Balance (₹)', numeric: true },
          { key: 'last_payment_date', label: 'Last Payment Date' },
          { key: 'overdue_days', label: 'Overdue Days', numeric: true },
        ];
        payload = {
          summary_kpis: { udhar_customers_count: r.rows.length, total_receivables: totalPending },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'supplier-payables') {
        const r = await client.query(
          `WITH sup_bills AS (
             SELECT p.supplier_id,
                    COUNT(p.id)::int AS unpaid_bills,
                    COALESCE(SUM(p.total_amount - COALESCE(p.paid_amount, 0)), 0) AS bill_pending
             FROM purchases p
             WHERE p.shop_id = ANY($1::uuid[]) AND p.payment_status <> 'PAID'
             GROUP BY p.supplier_id
           )
           SELECT s.name AS supplier_name,
                  COALESCE(s.branch_name, 'Main') AS branch_name,
                  COALESCE(sb.unpaid_bills, 0)::int AS unpaid_bills,
                  COALESCE(s.credit_days, 30)::int AS credit_days,
                  ROUND(GREATEST(COALESCE(s.current_balance, 0), COALESCE(sb.bill_pending, 0))::numeric, 2)::float8 AS pending_payable
           FROM suppliers s
           LEFT JOIN sup_bills sb ON sb.supplier_id = s.id
           WHERE s.shop_id = ANY($1::uuid[])
             AND (COALESCE(s.current_balance, 0) > 0 OR COALESCE(sb.bill_pending, 0) > 0)
           ORDER BY pending_payable DESC`,
          [shopIds]
        );
        const totalPay = round2(r.rows.reduce((a, row) => a + Number(row.pending_payable || 0), 0));
        const cols = [
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'branch_name', label: 'Branch' },
          { key: 'unpaid_bills', label: 'Unpaid Bills', numeric: true },
          { key: 'credit_days', label: 'Credit Days', numeric: true },
          { key: 'pending_payable', label: 'Pending Payable (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: { payable_suppliers_count: r.rows.length, total_payables: totalPay },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'expense-summary') {
        const r = await client.query(
          `SELECT COALESCE(category, 'General') AS category,
                  COUNT(*)::int AS entry_count,
                  ROUND(SUM(amount)::numeric, 2)::float8 AS total_amount
           FROM expenses
           WHERE shop_id = ANY($1::uuid[]) AND expense_date::date BETWEEN $2::date AND $3::date
           GROUP BY COALESCE(category, 'General')
           ORDER BY total_amount DESC`,
          [shopIds, fromDate, toDate]
        );
        const totalExp = round2(r.rows.reduce((acc, row) => acc + Number(row.total_amount || 0), 0));
        const cols = [
          { key: 'category', label: 'Expense Category' },
          { key: 'entry_count', label: 'Entries', numeric: true },
          { key: 'total_amount', label: 'Total Amount (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: { categories_count: r.rows.length, total_expenses: totalExp },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      }

      // =====================================================================
      // E. INDIAN GST COMPLIANCE REPORTS
      // =====================================================================
      else if (reportKey === 'gstr1-outward') {
        const b2bRes = await client.query(
          `SELECT 'B2B' AS supply_type,
                  COALESCE(c.full_name, c.name) AS customer_segment,
                  UPPER(TRIM(c.gstin)) AS gstin,
                  COUNT(si.id)::int AS invoice_count,
                  ROUND(SUM(COALESCE(si.taxable_amount, si.subtotal, 0))::numeric, 2)::float8 AS taxable_value,
                  ROUND(SUM(COALESCE(si.cgst_amount, 0))::numeric, 2)::float8 AS cgst_amount,
                  ROUND(SUM(COALESCE(si.sgst_amount, 0))::numeric, 2)::float8 AS sgst_amount,
                  ROUND(SUM(COALESCE(si.igst_amount, 0))::numeric, 2)::float8 AS igst_amount,
                  ROUND(SUM(COALESCE(si.grand_total, si.total_amount, 0))::numeric, 2)::float8 AS total_invoice_value
           FROM sales_invoices si
           JOIN customers c ON c.id = si.customer_id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
             AND COALESCE(si.is_active, TRUE) = TRUE
             AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
             AND UPPER(TRIM(COALESCE(c.gstin, ''))) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
           GROUP BY COALESCE(c.full_name, c.name), UPPER(TRIM(c.gstin))`,
          [shopIds, fromDate, toDate, firmId]
        );
        const b2cRes = await client.query(
          `SELECT 'B2C' AS supply_type,
                  'Unregistered Retail (B2C Consolidated)' AS customer_segment,
                  'UNREGISTERED' AS gstin,
                  COUNT(si.id)::int AS invoice_count,
                  ROUND(COALESCE(SUM(COALESCE(si.taxable_amount, si.subtotal, 0)), 0)::numeric, 2)::float8 AS taxable_value,
                  ROUND(COALESCE(SUM(COALESCE(si.cgst_amount, 0)), 0)::numeric, 2)::float8 AS cgst_amount,
                  ROUND(COALESCE(SUM(COALESCE(si.sgst_amount, 0)), 0)::numeric, 2)::float8 AS sgst_amount,
                  ROUND(COALESCE(SUM(COALESCE(si.igst_amount, 0)), 0)::numeric, 2)::float8 AS igst_amount,
                  ROUND(COALESCE(SUM(COALESCE(si.grand_total, si.total_amount, 0)), 0)::numeric, 2)::float8 AS total_invoice_value
           FROM sales_invoices si
           LEFT JOIN customers c ON c.id = si.customer_id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
             AND COALESCE(si.is_active, TRUE) = TRUE
             AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
             AND NOT (UPPER(TRIM(COALESCE(c.gstin, ''))) ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$')`,
          [shopIds, fromDate, toDate, firmId]
        );
        const allRows = [
          ...b2bRes.rows,
          ...(Number(b2cRes.rows[0]?.invoice_count || 0) > 0 ? b2cRes.rows : []),
        ];
        const totalTaxable = round2(allRows.reduce((a, row) => a + Number(row.taxable_value || 0), 0));
        const totalOutGst = round2(
          allRows.reduce(
            (a, row) => a + Number(row.cgst_amount || 0) + Number(row.sgst_amount || 0) + Number(row.igst_amount || 0),
            0
          )
        );
        const cols = [
          { key: 'supply_type', label: 'Type' },
          { key: 'customer_segment', label: 'Customer / Segment' },
          { key: 'gstin', label: 'GSTIN' },
          { key: 'invoice_count', label: 'Invoices', numeric: true },
          { key: 'taxable_value', label: 'Taxable Value (₹)', numeric: true },
          { key: 'cgst_amount', label: 'CGST (₹)', numeric: true },
          { key: 'sgst_amount', label: 'SGST (₹)', numeric: true },
          { key: 'igst_amount', label: 'IGST (₹)', numeric: true },
          { key: 'total_invoice_value', label: 'Total Invoice Value (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: {
            b2b_parties_count: b2bRes.rows.length,
            b2c_invoices_count: Number(b2cRes.rows[0]?.invoice_count || 0),
            total_taxable_value: totalTaxable,
            total_output_gst: totalOutGst,
          },
          columns: cols,
          rows: allRows,
          totals_row: computeTotalsRow(cols, allRows),
        };
      } else if (reportKey === 'gstr2-itc') {
        const r = await client.query(
          `SELECT COALESCE(s.gstin, 'UNREGISTERED') AS supplier_gstin,
                  s.name AS supplier_name,
                  p.invoice_number AS bill_no,
                  p.invoice_date::date::text AS bill_date,
                  ROUND(COALESCE(p.subtotal, 0)::numeric, 2)::float8 AS taxable_value,
                  ROUND(COALESCE(p.cgst_total, 0)::numeric, 2)::float8 AS cgst_itc,
                  ROUND(COALESCE(p.sgst_total, 0)::numeric, 2)::float8 AS sgst_itc,
                  ROUND(COALESCE(p.igst_total, 0)::numeric, 2)::float8 AS igst_itc,
                  ROUND(COALESCE(p.gst_total, 0)::numeric, 2)::float8 AS total_itc
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.shop_id = ANY($1::uuid[])
             AND p.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR p.firm_id = $4::uuid)
           ORDER BY p.invoice_date DESC`,
          [shopIds, fromDate, toDate, firmId]
        );
        const totalItc = round2(r.rows.reduce((a, row) => a + Number(row.total_itc || 0), 0));
        const cols = [
          { key: 'supplier_gstin', label: 'Supplier GSTIN' },
          { key: 'supplier_name', label: 'Supplier' },
          { key: 'bill_no', label: 'Bill No' },
          { key: 'bill_date', label: 'Bill Date' },
          { key: 'taxable_value', label: 'Taxable Value (₹)', numeric: true },
          { key: 'cgst_itc', label: 'CGST ITC (₹)', numeric: true },
          { key: 'sgst_itc', label: 'SGST ITC (₹)', numeric: true },
          { key: 'igst_itc', label: 'IGST ITC (₹)', numeric: true },
          { key: 'total_itc', label: 'Total ITC (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: { inward_invoices: r.rows.length, total_eligible_itc: totalItc },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'hsn-summary') {
        const r = await client.query(
          `SELECT COALESCE(NULLIF(sitem.hsn_code, ''), cm.hsn_code, '87120010') AS hsn_code,
                  CASE
                    WHEN COALESCE(NULLIF(sitem.hsn_code, ''), cm.hsn_code, '87120010') LIKE '8711%' THEN 'E-Cycles / Electric Vehicles'
                    WHEN COALESCE(NULLIF(sitem.hsn_code, ''), cm.hsn_code, '87120010') LIKE '8507%' THEN 'Lithium Batteries'
                    ELSE 'Bicycles (Complete)'
                  END AS hsn_description,
                  SUM(COALESCE(sitem.quantity, sitem.qty, 1))::int AS total_qty,
                  ROUND(COALESCE(sitem.gst_rate, 12)::numeric, 2)::float8 AS tax_rate_pct,
                  ROUND(SUM(COALESCE(sitem.line_total, sitem.total_amount, 0) - COALESCE(sitem.gst_amount, 0))::numeric, 2)::float8 AS taxable_value,
                  ROUND(SUM(CASE WHEN COALESCE(si.igst_amount, 0) = 0 THEN COALESCE(sitem.gst_amount, 0) / 2.0 ELSE 0 END)::numeric, 2)::float8 AS cgst_amount,
                  ROUND(SUM(CASE WHEN COALESCE(si.igst_amount, 0) = 0 THEN COALESCE(sitem.gst_amount, 0) / 2.0 ELSE 0 END)::numeric, 2)::float8 AS sgst_amount,
                  ROUND(SUM(CASE WHEN COALESCE(si.igst_amount, 0) > 0 THEN COALESCE(sitem.gst_amount, 0) ELSE 0 END)::numeric, 2)::float8 AS igst_amount
           FROM sales_items sitem
           JOIN sales_invoices si ON si.id = COALESCE(sitem.sales_invoice_id, sitem.invoice_id)
           LEFT JOIN cycle_units cu ON cu.id = sitem.cycle_unit_id
           LEFT JOIN cycle_variants cv ON cv.id = COALESCE(sitem.variant_id, cu.variant_id)
           LEFT JOIN cycle_models cm ON cm.id = cv.model_id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
             AND COALESCE(si.is_active, TRUE) = TRUE
             AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
             AND COALESCE(sitem.is_active, TRUE) = TRUE
           GROUP BY 1, 2, 4
           ORDER BY total_qty DESC`,
          [shopIds, fromDate, toDate, firmId]
        );
        const cols = [
          { key: 'hsn_code', label: 'HSN Code' },
          { key: 'hsn_description', label: 'Description' },
          { key: 'total_qty', label: 'Total Qty (PCS)', numeric: true },
          { key: 'tax_rate_pct', label: 'Tax Rate %', numeric: true },
          { key: 'taxable_value', label: 'Taxable Value (₹)', numeric: true },
          { key: 'cgst_amount', label: 'CGST (₹)', numeric: true },
          { key: 'sgst_amount', label: 'SGST (₹)', numeric: true },
          { key: 'igst_amount', label: 'IGST (₹)', numeric: true },
        ];
        payload = {
          summary_kpis: { hsn_groups_count: r.rows.length },
          columns: cols,
          rows: r.rows,
          totals_row: computeTotalsRow(cols, r.rows),
        };
      } else if (reportKey === 'gstr3b-net-liability') {
        const outRes = await client.query(
          `SELECT COALESCE(SUM(cgst_amount), 0) AS out_cgst,
                  COALESCE(SUM(sgst_amount), 0) AS out_sgst,
                  COALESCE(SUM(igst_amount), 0) AS out_igst
           FROM sales_invoices
           WHERE shop_id = ANY($1::uuid[])
             AND invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR firm_id = $4::uuid)
             AND COALESCE(is_active, TRUE) = TRUE
             AND COALESCE(status, 'ISSUED') <> 'CANCELLED'`,
          [shopIds, fromDate, toDate, firmId]
        );
        const inRes = await client.query(
          `SELECT COALESCE(SUM(cgst_total), 0) AS in_cgst,
                  COALESCE(SUM(sgst_total), 0) AS in_sgst,
                  COALESCE(SUM(igst_total), 0) AS in_igst
           FROM purchases
           WHERE shop_id = ANY($1::uuid[])
             AND invoice_date::date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR firm_id = $4::uuid)`,
          [shopIds, fromDate, toDate, firmId]
        );
        const outC = round2(outRes.rows[0]?.out_cgst || 0);
        const outS = round2(outRes.rows[0]?.out_sgst || 0);
        const outI = round2(outRes.rows[0]?.out_igst || 0);
        const inC = round2(inRes.rows[0]?.in_cgst || 0);
        const inS = round2(inRes.rows[0]?.in_sgst || 0);
        const inI = round2(inRes.rows[0]?.in_igst || 0);
        const outTotal = round2(outC + outS + outI);
        const inTotal = round2(inC + inS + inI);
        const netPayable = round2(outTotal - inTotal);

        const cols = [
          { key: 'tax_head', label: 'GST Head' },
          { key: 'output_gst', label: 'Output GST (Sales) (₹)', numeric: true },
          { key: 'input_itc', label: 'Input ITC (Purchases) (₹)', numeric: true },
          { key: 'net_liability', label: 'Net Payable / (ITC Carry-Fwd) (₹)', numeric: true },
        ];
        const rows = [
          { tax_head: 'CGST', output_gst: outC, input_itc: inC, net_liability: round2(outC - inC) },
          { tax_head: 'SGST', output_gst: outS, input_itc: inS, net_liability: round2(outS - inS) },
          { tax_head: 'IGST', output_gst: outI, input_itc: inI, net_liability: round2(outI - inI) },
        ];
        payload = {
          summary_kpis: { output_gst: outTotal, input_itc: inTotal, net_payable: netPayable },
          columns: cols,
          rows,
          totals_row: {
            tax_head: 'Total GST',
            output_gst: outTotal,
            input_itc: inTotal,
            net_liability: netPayable,
          },
        };
      } else {
        const err = new Error(`Unknown report key: ${reportKey}`);
        err.statusCode = 404;
        throw err;
      }

      const masked = applyColumnMasking(payload, flags);
      return {
        ...masked,
        meta: {
          category,
          report_key: reportKey,
          scope,
          is_offline_snapshot: scope === 'ALL_SHOPS',
          last_synced_at: new Date().toISOString(),
          can_view_cost: flags.canViewCost,
          can_view_profit: flags.canViewProfit,
        },
      };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('runCoreReport error:', err);
    return res.status(500).json({ error: 'Failed to run report' });
  }
}

// ----------------------------------------------------------------------------
// 2. Dynamic Custom Report Builder (Strict Whitelist, Zero SQL Injection)
// ----------------------------------------------------------------------------

async function runCustomReport(req, res) {
  const { shop_id: shopId } = req.user;
  const {
    data_source = 'STOCK',
    columns = [],
    from_date = '',
    to_date = '',
    status = '',
    state = '',
    group_by = '',
    agg_func = 'COUNT',
    agg_column = '',
  } = req.body || {};

  const sourceCfg = CUSTOM_DATA_SOURCES[data_source];
  if (!sourceCfg) {
    return res.status(400).json({ error: 'Invalid data_source' });
  }

  const validCols = (Array.isArray(columns) ? columns : []).filter(
    (c) => Boolean(sourceCfg.columns[c])
  );
  if (validCols.length === 0) {
    return res.status(400).json({ error: 'Select at least one valid column' });
  }

  try {
    const data = await withShopRls(shopId, async (client) => {
      const flags = await getPermissionFlags(client, req.user);

      const params = [shopId];
      const whereParts = [`${sourceCfg.shopCol} = $1`];

      if (from_date && sourceCfg.dateCol) {
        params.push(from_date);
        whereParts.push(`${sourceCfg.dateCol} >= $${params.length}::date`);
      }
      if (to_date && sourceCfg.dateCol) {
        params.push(to_date);
        whereParts.push(`${sourceCfg.dateCol} <= $${params.length}::date`);
      }
      if (status && sourceCfg.statusCol) {
        params.push(status);
        whereParts.push(`${sourceCfg.statusCol} = $${params.length}`);
      }
      if (state && sourceCfg.stateCol) {
        params.push(state);
        whereParts.push(`${sourceCfg.stateCol} ILIKE $${params.length}`);
      }

      const whereSql = whereParts.join(' AND ');
      let selectCols = [];
      let outputColumns = [];
      let sql = '';

      if (group_by && sourceCfg.columns[group_by]) {
        const grpDef = sourceCfg.columns[group_by];
        const safeAgg = ['COUNT', 'SUM', 'AVG'].includes(agg_func) ? agg_func : 'COUNT';
        const targetAggCol =
          agg_column && sourceCfg.columns[agg_column]?.numeric ? agg_column : null;
        const aggExpr =
          safeAgg === 'COUNT' || !targetAggCol
            ? `COUNT(*)::int AS metric_value`
            : `${safeAgg}(${sourceCfg.columns[targetAggCol].sql})::numeric(14,2) AS metric_value`;

        sql = `SELECT ${grpDef.sql} AS ${group_by}, ${aggExpr}
               FROM ${sourceCfg.from}
               WHERE ${whereSql}
               GROUP BY ${grpDef.sql}
               ORDER BY metric_value DESC
               LIMIT 200`;

        outputColumns = [
          { key: group_by, label: grpDef.label },
          {
            key: 'metric_value',
            label: targetAggCol ? `${safeAgg}(${sourceCfg.columns[targetAggCol].label})` : 'Count',
            numeric: true,
          },
        ];
      } else {
        selectCols = validCols.map((k) => `${sourceCfg.columns[k].sql} AS ${k}`);
        outputColumns = validCols.map((k) => ({
          key: k,
          label: sourceCfg.columns[k].label,
          numeric: sourceCfg.columns[k].numeric,
        }));
        sql = `SELECT ${selectCols.join(', ')}
               FROM ${sourceCfg.from}
               WHERE ${whereSql}
               LIMIT 200`;
      }

      const r = await client.query(sql, params);
      const totalsRow = computeTotalsRow(outputColumns, r.rows);
      return applyColumnMasking(
        {
          summary_kpis: { row_count: r.rows.length },
          columns: outputColumns,
          rows: r.rows,
          totals_row: totalsRow,
        },
        flags
      );
    });

    return res.json(data);
  } catch (err) {
    console.error('runCustomReport error:', err);
    return res.status(500).json({ error: 'Failed to execute custom report' });
  }
}

// ----------------------------------------------------------------------------
// 3. Saved Report Templates
// ----------------------------------------------------------------------------

async function listTemplates(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const templates = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT * FROM saved_report_templates WHERE shop_id = $1 ORDER BY created_at DESC`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ templates });
  } catch (err) {
    console.error('listTemplates error:', err);
    return res.status(500).json({ error: 'Failed to load saved templates' });
  }
}

async function saveTemplate(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: firmId } = req.user;
  const { template_name, data_source, config_json = {}, is_shared = true } = req.body || {};

  if (!String(template_name || '').trim() || !CUSTOM_DATA_SOURCES[data_source]) {
    return res.status(400).json({ error: 'template_name and valid data_source are required' });
  }

  const id = crypto.randomUUID();
  try {
    const template = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO saved_report_templates (id, shop_id, firm_id, created_by, template_name, data_source, config_json, is_shared, sync_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, 'PENDING')
         RETURNING *`,
        [
          id,
          shopId,
          firmId || null,
          userId,
          String(template_name).trim(),
          data_source,
          JSON.stringify(config_json),
          Boolean(is_shared),
        ]
      );
      await enqueueSync(client, shopId, 'saved_report_templates', id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });
    return res.status(201).json({ template });
  } catch (err) {
    console.error('saveTemplate error:', err);
    return res.status(500).json({ error: 'Failed to save report template' });
  }
}

async function deleteTemplate(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    await withShopRls(shopId, async (client) => {
      await client.query(`DELETE FROM saved_report_templates WHERE id = $1 AND shop_id = $2`, [
        id,
        shopId,
      ]);
      await enqueueSync(client, shopId, 'saved_report_templates', id, 'DELETE', { id });
    });
    return res.json({ success: true });
  } catch (err) {
    console.error('deleteTemplate error:', err);
    return res.status(500).json({ error: 'Failed to delete template' });
  }
}

// ----------------------------------------------------------------------------
// 4. Export (CSV / JSON / PRINT_HTML) + Audit Log
// ----------------------------------------------------------------------------

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeCsvCell(val) {
  const str = String(val ?? '');
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

async function exportReport(req, res) {
  const { shop_id: shopId, user_id: userId, full_name: userName } = req.user;
  const { format = 'CSV', title = 'CyclePro Report', columns = [], rows = [], totals_row = null } = req.body || {};

  try {
    const exported = await withShopRls(shopId, async (client) => {
      const flags = await getPermissionFlags(client, req.user);
      const masked = applyColumnMasking({ columns, rows, totals_row }, flags);

      await client.query(
        `INSERT INTO audit_logs (
           id, shop_id, user_id, user_name_snapshot, module_name, action_type, record_id, new_value_json, ip_address
         )
         VALUES ($1, $2, $3, $4, 'REPORTS', 'EXPORT_REPORT', $1, $5::jsonb, $6)`,
        [
          crypto.randomUUID(),
          shopId,
          userId || null,
          userName || 'User',
          JSON.stringify({ format, title, row_count: masked.rows.length }),
          req.ip || '127.0.0.1',
        ]
      );

      if (format === 'JSON') {
        return {
          contentType: 'application/json',
          filename: 'report.json',
          body: JSON.stringify(
            { title, columns: masked.columns, rows: masked.rows, totals_row: masked.totals_row },
            null,
            2
          ),
        };
      }

      if (format === 'PRINT_HTML') {
        const safeTitle = escapeHtml(title);
        const ths = masked.columns.map((c) => `<th>${escapeHtml(c.label)}</th>`).join('');
        const trs = masked.rows
          .map(
            (r) =>
              `<tr>${masked.columns
                .map((c) => `<td>${escapeHtml(r[c.key] ?? '')}</td>`)
                .join('')}</tr>`
          )
          .join('');
        const tfoot = masked.totals_row
          ? `<tfoot><tr>${masked.columns
              .map((c) => `<td><strong>${escapeHtml(masked.totals_row[c.key] ?? '')}</strong></td>`)
              .join('')}</tr></tfoot>`
          : '';
        const html = `<!doctype html><html><head><title>${safeTitle}</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#0f172a;background:#fff}h2{margin:0 0 4px 0}p{margin:0 0 16px 0;color:#475569;font-size:12px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f8fafc;font-weight:700}tfoot td{background:#f1f5f9;border-top:2px solid #94a3b8}</style></head><body><h2>${safeTitle}</h2><p>Generated: ${escapeHtml(new Date().toLocaleString())}</p><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody>${tfoot}</table></body></html>`;
        return { contentType: 'text/html', filename: 'report.html', body: html };
      }

      const header = masked.columns.map((c) => sanitizeCsvCell(c.label)).join(',');
      const lines = masked.rows.map((r) =>
        masked.columns.map((c) => sanitizeCsvCell(r[c.key] ?? '')).join(',')
      );
      if (masked.totals_row) {
        lines.push(
          masked.columns.map((c) => sanitizeCsvCell(masked.totals_row[c.key] ?? '')).join(',')
        );
      }
      return {
        contentType: 'text/csv',
        filename: 'report.csv',
        body: [header, ...lines].join('\n'),
      };
    });

    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    return res.send(exported.body);
  } catch (err) {
    console.error('exportReport error:', err);
    return res.status(500).json({ error: 'Failed to export report' });
  }
}

async function runAllShopCycleOverview(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const fromDate = req.query.from_date || '2020-01-01';
  const toDate = req.query.to_date || '2099-12-31';
  const firmId = req.query.firm_id || req.user.firm_id || null;
  const scope = req.query.scope === 'ALL_SHOPS' ? 'ALL_SHOPS' : 'SINGLE_SHOP';
  const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();
  const search = String(req.query.search || '').trim();

  try {
    const result = await withShopRls(shopId, async (client) => {
      const flags = await getPermissionFlags(client, req.user);
      let shopIds = [shopId];
      if (scope === 'ALL_SHOPS' && ownerId) {
        const sRes = await client.query(`SELECT id FROM shops WHERE owner_id = $1`, [ownerId]);
        if (sRes.rows.length > 0) shopIds = sRes.rows.map((s) => s.id);
      }

      const r = await client.query(
        `WITH unit_lifecycle AS (
           SELECT cu.id,
                  cu.frame_number AS frame_no,
                  CONCAT(b.name, ' ', cm.name, CASE WHEN COALESCE(cv.size, cv.wheel_size, '') <> '' THEN ' (' || COALESCE(cv.size, cv.wheel_size) || ')' ELSE '' END) AS brand_model,
                  COALESCE(sup.name, 'Opening / Direct Stock') AS source_supplier,
                  COALESCE(p.internal_pur_no, p.invoice_number, '—') AS purchase_bill_no,
                  COALESCE(p.invoice_date::date, cu.created_at::date)::text AS purchase_date,
                  ROUND(COALESCE(NULLIF(cu.landing_cost, 0), cu.purchase_price, 0)::numeric, 2)::float8 AS purchase_cost,
                  CASE
                    WHEN cu.status IN ('SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE') OR sale.invoice_id IS NOT NULL THEN 'SOLD'
                    WHEN cu.status = 'AVAILABLE' THEN 'IN_STOCK'
                    ELSE cu.status
                  END AS lifecycle_status,
                  GREATEST(0, EXTRACT(DAY FROM (COALESCE(sale.sale_date_ts, cu.sold_at, NOW()) - COALESCE(p.invoice_date::timestamp, cu.created_at))))::int AS days_in_shop,
                  COALESCE(sale.customer_name, '—') AS destination_customer,
                  COALESCE(sale.customer_mobile, '—') AS customer_mobile,
                  COALESCE(sale.sale_invoice_no, '—') AS sale_invoice_no,
                  COALESCE(sale.sale_date, '—') AS sale_date,
                  COALESCE(sale.payment_mode, '—') AS payment_mode,
                  CASE
                    WHEN cu.status IN ('SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE') OR sale.invoice_id IS NOT NULL
                      THEN ROUND(COALESCE(sale.sold_price, cu.selling_price, 0)::numeric, 2)::float8
                    ELSE NULL
                  END AS selling_price,
                  ROUND(COALESCE(NULLIF(cu.mrp, 0), cu.selling_price, 0)::numeric, 2)::float8 AS expected_mrp,
                  COALESCE(sale.sale_date::date, p.invoice_date::date, cu.created_at::date) AS filter_date
           FROM cycle_units cu
           JOIN cycle_variants cv ON cv.id = cu.variant_id
           JOIN cycle_models cm ON cm.id = cv.model_id
           JOIN brands b ON b.id = cm.brand_id
           LEFT JOIN purchase_items pi ON pi.id = cu.purchase_item_id
           LEFT JOIN purchases p ON p.id = COALESCE(cu.purchase_id, pi.purchase_id)
           LEFT JOIN suppliers sup ON sup.id = p.supplier_id
           LEFT JOIN LATERAL (
             SELECT si.id AS invoice_id,
                    COALESCE(si.invoice_no, si.invoice_number) AS sale_invoice_no,
                    si.invoice_date::date::text AS sale_date,
                    si.invoice_date::timestamp AS sale_date_ts,
                    COALESCE(c.full_name, c.name, 'Walk-in Customer') AS customer_name,
                    COALESCE(c.mobile, c.phone, '—') AS customer_mobile,
                    COALESCE(sitem.line_total, sitem.total_amount, sitem.selling_price, sitem.unit_price, 0) AS sold_price,
                    CASE
                      WHEN COALESCE(si.paid_amount, 0) <= 0 THEN 'CREDIT'
                      WHEN (SELECT COUNT(DISTINCT pay.payment_mode) FROM payments pay WHERE pay.shop_id = si.shop_id AND COALESCE(pay.sales_invoice_id, pay.reference_id) = si.id AND COALESCE(pay.is_active, TRUE) = TRUE) > 1 THEN 'SPLIT'
                      ELSE COALESCE((SELECT pay.payment_mode FROM payments pay WHERE pay.shop_id = si.shop_id AND COALESCE(pay.sales_invoice_id, pay.reference_id) = si.id AND COALESCE(pay.is_active, TRUE) = TRUE LIMIT 1), 'CASH')
                    END AS payment_mode
             FROM sales_items sitem
             JOIN sales_invoices si ON si.id = COALESCE(sitem.sales_invoice_id, sitem.invoice_id)
             LEFT JOIN customers c ON c.id = si.customer_id
             WHERE sitem.cycle_unit_id = cu.id
               AND COALESCE(si.is_active, TRUE) = TRUE
               AND COALESCE(si.status, 'ISSUED') <> 'CANCELLED'
               AND COALESCE(sitem.is_active, TRUE) = TRUE
             ORDER BY si.invoice_date DESC, si.created_at DESC
             LIMIT 1
           ) sale ON TRUE
           WHERE cu.shop_id = ANY($1::uuid[])
             AND ($2::uuid IS NULL OR cu.firm_id = $2::uuid)
         )
         SELECT frame_no, brand_model, source_supplier, purchase_bill_no, purchase_date, purchase_cost,
                lifecycle_status AS status, days_in_shop, destination_customer, customer_mobile,
                sale_invoice_no, sale_date, payment_mode, selling_price, expected_mrp,
                CASE
                  WHEN lifecycle_status = 'SOLD' AND selling_price IS NOT NULL
                    THEN ROUND((selling_price - purchase_cost)::numeric, 2)::float8
                  ELSE NULL
                END AS net_profit,
                CASE
                  WHEN lifecycle_status = 'SOLD' AND selling_price IS NOT NULL AND selling_price > 0
                    THEN ROUND((((selling_price - purchase_cost) * 100.0) / selling_price)::numeric, 2)::float8
                  ELSE NULL
                END AS margin_percent
         FROM unit_lifecycle
         WHERE filter_date BETWEEN $3::date AND $4::date
           AND (
             $5 = ''
             OR frame_no ILIKE '%' || $5 || '%'
             OR brand_model ILIKE '%' || $5 || '%'
             OR source_supplier ILIKE '%' || $5 || '%'
             OR destination_customer ILIKE '%' || $5 || '%'
           )
         ORDER BY purchase_date DESC, frame_no ASC`,
        [shopIds, firmId, fromDate, toDate, search]
      );

      const allRows = r.rows;
      const soldAll = allRows.filter((x) => x.status === 'SOLD');
      const inStockAll = allRows.filter((x) => x.status === 'IN_STOCK');

      const totalPurchasedQty = allRows.length;
      const totalPurchaseCost = round2(allRows.reduce((a, x) => a + Number(x.purchase_cost || 0), 0));
      const totalSoldQty = soldAll.length;
      const totalSellingRevenue = round2(soldAll.reduce((a, x) => a + Number(x.selling_price || 0), 0));
      const soldPurchaseCost = round2(soldAll.reduce((a, x) => a + Number(x.purchase_cost || 0), 0));
      const inStockQty = inStockAll.length;
      const inStockBlockedCost = round2(inStockAll.reduce((a, x) => a + Number(x.purchase_cost || 0), 0));
      const realizedProfitAmount = round2(totalSellingRevenue - soldPurchaseCost);
      const realizedProfitPercent =
        totalSellingRevenue > 0 ? round2((realizedProfitAmount * 100) / totalSellingRevenue) : 0;

      const overview_cards = {
        total_purchased_qty: totalPurchasedQty,
        total_purchase_cost: totalPurchaseCost,
        total_sold_qty: totalSoldQty,
        total_selling_revenue: totalSellingRevenue,
        in_stock_qty: inStockQty,
        in_stock_blocked_cost: inStockBlockedCost,
        realized_profit_amount: realizedProfitAmount,
        realized_profit_percent: realizedProfitPercent,
      };

      let filteredRows = allRows;
      if (statusFilter === 'SOLD') {
        filteredRows = allRows.filter((x) => x.status === 'SOLD');
      } else if (statusFilter === 'IN_STOCK') {
        filteredRows = allRows.filter((x) => x.status === 'IN_STOCK');
      } else if (statusFilter === 'LOSS') {
        filteredRows = allRows.filter((x) => x.status === 'SOLD' && Number(x.net_profit || 0) < 0);
      }

      const columns = [
        { key: 'frame_no', label: 'Frame No' },
        { key: 'brand_model', label: 'Brand & Model' },
        { key: 'source_supplier', label: 'Source Supplier' },
        { key: 'purchase_bill_no', label: 'Purchase Bill No' },
        { key: 'purchase_date', label: 'Purchase Date' },
        { key: 'purchase_cost', label: 'Purchase Cost (₹)', numeric: true },
        { key: 'status', label: 'Status' },
        { key: 'days_in_shop', label: 'Days in Shop', numeric: true },
        { key: 'destination_customer', label: 'Destination Customer' },
        { key: 'customer_mobile', label: 'Mobile' },
        { key: 'sale_invoice_no', label: 'Sale Invoice No' },
        { key: 'sale_date', label: 'Sale Date' },
        { key: 'payment_mode', label: 'Payment Mode' },
        { key: 'selling_price', label: 'Selling Price (₹)', numeric: true },
        { key: 'net_profit', label: 'Net Profit (₹)', numeric: true },
        { key: 'margin_percent', label: 'Margin (%)', numeric: true },
      ];

      const totPurchaseCost = round2(filteredRows.reduce((a, x) => a + Number(x.purchase_cost || 0), 0));
      const totSellingPrice = round2(
        filteredRows
          .filter((x) => x.status === 'SOLD')
          .reduce((a, x) => a + Number(x.selling_price || 0), 0)
      );
      const totNetProfit = round2(
        filteredRows
          .filter((x) => x.status === 'SOLD')
          .reduce((a, x) => a + Number(x.net_profit || 0), 0)
      );

      const totals_row = {
        frame_no: 'Total',
        brand_model: `${filteredRows.length} Cycles`,
        source_supplier: '',
        purchase_bill_no: '',
        purchase_date: '',
        purchase_cost: totPurchaseCost,
        status: '',
        days_in_shop: '',
        destination_customer: '',
        customer_mobile: '',
        sale_invoice_no: '',
        sale_date: '',
        payment_mode: '',
        selling_price: totSellingPrice,
        net_profit: totNetProfit,
        margin_percent: totSellingPrice > 0 ? round2((totNetProfit * 100) / totSellingPrice) : '',
      };

      const masked = applyColumnMasking(
        { summary_kpis: {}, columns, rows: filteredRows, totals_row },
        flags
      );

      return {
        ...masked,
        overview_cards: flags.canViewCost && flags.canViewProfit
          ? overview_cards
          : {
              total_purchased_qty: totalPurchasedQty,
              total_sold_qty: totalSoldQty,
              total_selling_revenue: totalSellingRevenue,
              in_stock_qty: inStockQty,
            },
        meta: {
          report_key: 'all-shop-cycle-overview',
          scope,
          is_offline_snapshot: scope === 'ALL_SHOPS',
          last_synced_at: new Date().toISOString(),
          can_view_cost: flags.canViewCost,
          can_view_profit: flags.canViewProfit,
        },
      };
    });

    return res.json(result);
  } catch (err) {
    console.error('runAllShopCycleOverview error:', err);
    return res.status(500).json({ error: 'Failed to load All-Shop Cycle Overview report' });
  }
}

module.exports = {
  getCatalog,
  runCoreReport,
  runAllShopCycleOverview,
  runCustomReport,
  listTemplates,
  saveTemplate,
  deleteTemplate,
  exportReport,
};
