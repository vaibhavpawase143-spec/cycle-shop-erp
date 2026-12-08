const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const MASKED_COST_PROFIT_KEYS = new Set([
  'purchase_price',
  'purchase_rate',
  'landing_cost',
  'stock_valuation',
  'estimated_profit',
  'gross_profit',
]);

const REPORT_CATALOG = {
  SALES: {
    label: 'Sales',
    reports: [
      { key: 'sales-register', title: 'Sales Invoice Register', description: 'Invoice-wise retail & wholesale cycle sales', ownerOnly: false },
      { key: 'sales-model-wise', title: 'Model-Wise Sales (PCS)', description: 'Units sold and revenue per cycle model', ownerOnly: false },
      { key: 'sales-e-cycle', title: 'E-Cycle Sales & Serials', description: 'Electric cycle sales with battery/motor tracking', ownerOnly: false },
      { key: 'sales-customer-wise', title: 'Customer-Wise Sales', description: 'Total billed & paid per customer', ownerOnly: false },
      { key: 'sales-payment-modes', title: 'Payment Mode Collection', description: 'Cash, UPI, Card & Bank collections', ownerOnly: false },
      { key: 'sales-profit-margin', title: 'Sales Margin & Profit', description: 'Selling price vs landing cost margin', ownerOnly: true },
    ],
  },
  PURCHASE: {
    label: 'Purchase',
    reports: [
      { key: 'purchase-register', title: 'Purchase Register', description: 'Multi-variant tax invoices, due dates & status', ownerOnly: false },
      { key: 'purchase-supplier-wise', title: 'Supplier-Wise Purchases', description: 'Bill count & total purchase per supplier', ownerOnly: false },
      { key: 'purchase-short-received', title: 'Short-Received Register', description: 'Invoiced vs received cycle shortages', ownerOnly: false },
      { key: 'purchase-transport-pod', title: 'Transport / GCN & POD', description: 'LR/GCN tracking and POD status', ownerOnly: false },
      { key: 'purchase-returns', title: 'Purchase Returns & CN', description: 'Returned cycle units & credit notes', ownerOnly: false },
      { key: 'purchase-due-msme', title: 'MSME 45-Day Due Bills', description: 'Unpaid supplier bills & overdue days', ownerOnly: false },
    ],
  },
  STOCK: {
    label: 'Stock & Ageing',
    reports: [
      { key: 'stock-ageing-valuation', title: 'Stock Ageing & Valuation', description: 'Available units with ageing buckets & valuation', ownerOnly: true },
      { key: 'stock-variant-summary', title: 'Variant Stock Summary (PCS)', description: 'Available PCS per model, size & color', ownerOnly: false },
      { key: 'stock-frame-tracker', title: 'Frame & E-Cycle Register', description: 'All physical units by frame & battery serial', ownerOnly: false },
      { key: 'stock-low-alert', title: 'Low Stock Alert', description: 'Variants at or below minimum stock alert', ownerOnly: false },
      { key: 'stock-damaged-returned', title: 'Damaged & Returned Units', description: 'Non-sellable cycle units', ownerOnly: false },
      { key: 'stock-adjustments', title: 'Stock Adjustment Log', description: 'Audit trail of status changes & approvals', ownerOnly: false },
    ],
  },
  LEDGER_PNL: {
    label: 'Ledger & P&L',
    reports: [
      { key: 'party-outstanding', title: 'Party Outstanding', description: 'All customer Udhar & supplier payables', ownerOnly: false },
      { key: 'customer-udhar-ageing', title: 'Customer Udhar Balances', description: 'Customers with pending Udhar balance', ownerOnly: false },
      { key: 'customer-advances', title: 'Customer Advance Balances', description: 'Advance deposits held per customer', ownerOnly: false },
      { key: 'supplier-balances', title: 'Supplier Payable Balances', description: 'Current payable balances & credit days', ownerOnly: false },
      { key: 'expense-summary', title: 'Expense Category Summary', description: 'Shop expenses grouped by category', ownerOnly: false },
      { key: 'gross-pnl', title: 'Gross Profit & Loss', description: 'Sales vs Purchases + Expenses summary', ownerOnly: true },
    ],
  },
  GST: {
    label: 'GST Summary',
    reports: [
      { key: 'gstr1-sales', title: 'GSTR-1 Outward Supplies', description: 'Taxable value, CGST, SGST, IGST on sales', ownerOnly: false },
      { key: 'gstr2-purchases', title: 'GSTR-2 Inward ITC', description: 'Input tax credit from supplier tax invoices', ownerOnly: false },
      { key: 'hsn-summary', title: 'HSN Summary (87120010)', description: 'HSN-wise PCS quantity & tax summary', ownerOnly: false },
      { key: 'gst-net-liability', title: 'Net GST Liability', description: 'Output GST minus Input ITC', ownerOnly: false },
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
      invoice_number: { sql: 'si.invoice_number', label: 'Invoice No', numeric: false },
      invoice_date: { sql: 'si.invoice_date', label: 'Invoice Date', numeric: false },
      customer_name: { sql: 'COALESCE(c.full_name, c.name)', label: 'Customer', numeric: false },
      gst_mode: { sql: 'si.gst_mode', label: 'GST Mode', numeric: false },
      subtotal: { sql: 'si.subtotal', label: 'Subtotal (₹)', numeric: true },
      total_amount: { sql: 'si.total_amount', label: 'Total (₹)', numeric: true },
      paid_amount: { sql: 'si.paid_amount', label: 'Paid (₹)', numeric: true },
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
    `SELECT r.permissions_json FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 LIMIT 1`,
    [user.user_id]
  );
  const perms = r.rows[0]?.permissions_json || {};
  return {
    canViewCost: Boolean(perms.view_cost || perms.reports?.landing_cost),
    canViewProfit: Boolean(perms.view_profit || perms.reports?.profit),
  };
}

function applyColumnMasking({ summary_kpis = {}, columns = [], rows = [] }, flags) {
  if (flags.canViewCost && flags.canViewProfit) {
    return { summary_kpis, columns, rows };
  }
  const filteredCols = columns.filter((col) => !MASKED_COST_PROFIT_KEYS.has(col.key));
  const filteredRows = rows.map((row) => {
    const copy = { ...row };
    for (const k of MASKED_COST_PROFIT_KEYS) {
      delete copy[k];
    }
    return copy;
  });
  const filteredKpis = { ...summary_kpis };
  for (const k of MASKED_COST_PROFIT_KEYS) {
    delete filteredKpis[k];
  }
  return { summary_kpis: filteredKpis, columns: filteredCols, rows: filteredRows };
}

// ----------------------------------------------------------------------------
// 1. Catalog & Run Any of 28 Core Reports
// ----------------------------------------------------------------------------

async function getCatalog(req, res) {
  return res.json({ categories: REPORT_CATALOG, custom_sources: CUSTOM_DATA_SOURCES });
}

async function runCoreReport(req, res) {
  const { shop_id: shopId, owner_id: ownerId } = req.user;
  const { category, reportKey } = req.params;
  const fromDate = req.query.from_date || '2020-01-01';
  const toDate = req.query.to_date || '2099-12-31';
  const firmId = req.query.firm_id || null;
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
      };

      // --- PURCHASE REPORTS ---
      if (reportKey === 'purchase-register') {
        const r = await client.query(
          `SELECT p.internal_pur_no, p.invoice_number, p.invoice_date::text, s.name AS supplier_name,
                  p.subtotal, p.gst_total, p.total_amount, p.payment_status, p.due_date::text
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.shop_id = ANY($1::uuid[])
             AND p.invoice_date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR p.firm_id = $4::uuid)
           ORDER BY p.invoice_date DESC, p.created_at DESC
           LIMIT $5 OFFSET $6`,
          [shopIds, fromDate, toDate, firmId, limit, offset]
        );
        const totalAmt = r.rows.reduce((acc, row) => acc + Number(row.total_amount || 0), 0);
        const totalGst = r.rows.reduce((acc, row) => acc + Number(row.gst_total || 0), 0);
        payload = {
          summary_kpis: { total_invoices: r.rows.length, total_gst: totalGst, total_amount: totalAmt },
          columns: [
            { key: 'internal_pur_no', label: 'PUR No' },
            { key: 'invoice_number', label: 'Supplier Inv' },
            { key: 'invoice_date', label: 'Date' },
            { key: 'supplier_name', label: 'Supplier' },
            { key: 'subtotal', label: 'Taxable (₹)' },
            { key: 'gst_total', label: 'GST (₹)' },
            { key: 'total_amount', label: 'Total (₹)' },
            { key: 'payment_status', label: 'Status' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'purchase-supplier-wise') {
        const r = await client.query(
          `SELECT s.name AS supplier_name, s.state, COUNT(p.id)::int AS bill_count,
                  COALESCE(SUM(p.total_amount), 0) AS total_amount
           FROM suppliers s
           LEFT JOIN purchases p ON p.supplier_id = s.id AND p.invoice_date BETWEEN $2::date AND $3::date
           WHERE s.shop_id = ANY($1::uuid[])
           GROUP BY s.id
           ORDER BY total_amount DESC`,
          [shopIds, fromDate, toDate]
        );
        payload = {
          summary_kpis: { suppliers_count: r.rows.length },
          columns: [
            { key: 'supplier_name', label: 'Supplier' },
            { key: 'state', label: 'State' },
            { key: 'bill_count', label: 'Bills' },
            { key: 'total_amount', label: 'Total Purchases (₹)' },
          ],
          rows: r.rows,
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
           WHERE pi.shop_id = ANY($1::uuid[]) AND pi.invoiced_qty > pi.received_qty`,
          [shopIds]
        );
        payload = {
          summary_kpis: { short_items: r.rows.length },
          columns: [
            { key: 'internal_pur_no', label: 'PUR No' },
            { key: 'supplier_name', label: 'Supplier' },
            { key: 'model_name', label: 'Model' },
            { key: 'invoiced_qty', label: 'Invoiced' },
            { key: 'received_qty', label: 'Received' },
            { key: 'short_qty', label: 'Short (PCS)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'purchase-transport-pod') {
        const r = await client.query(
          `SELECT p.internal_pur_no, td.transporter_name, td.gr_rr_gcn_no, td.nag_packages,
                  td.charged_weight, td.pod_status
           FROM transport_details td
           JOIN purchases p ON p.id = td.purchase_id
           WHERE td.shop_id = ANY($1::uuid[])
           ORDER BY td.created_at DESC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { total_shipments: r.rows.length },
          columns: [
            { key: 'internal_pur_no', label: 'PUR No' },
            { key: 'transporter_name', label: 'Transporter' },
            { key: 'gr_rr_gcn_no', label: 'GCN / LR No' },
            { key: 'nag_packages', label: 'NAG' },
            { key: 'charged_weight', label: 'Weight (kg)' },
            { key: 'pod_status', label: 'POD Status' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'purchase-returns') {
        const r = await client.query(
          `SELECT pr.return_no, pr.return_date::text, s.name AS supplier_name, cu.frame_number,
                  pr.return_amount, pr.status
           FROM purchase_returns pr
           JOIN suppliers s ON s.id = pr.supplier_id
           JOIN cycle_units cu ON cu.id = pr.cycle_unit_id
           WHERE pr.shop_id = ANY($1::uuid[])`,
          [shopIds]
        );
        payload = {
          summary_kpis: { total_returns: r.rows.length },
          columns: [
            { key: 'return_no', label: 'Return No' },
            { key: 'return_date', label: 'Date' },
            { key: 'supplier_name', label: 'Supplier' },
            { key: 'frame_number', label: 'Frame No' },
            { key: 'return_amount', label: 'Amount (₹)' },
            { key: 'status', label: 'Status' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'purchase-due-msme') {
        const r = await client.query(
          `SELECT p.internal_pur_no, s.name AS supplier_name, p.due_date::text,
                  p.total_amount, p.paid_amount, (p.total_amount - p.paid_amount) AS pending_amount,
                  GREATEST(0, (CURRENT_DATE - p.due_date))::int AS days_overdue
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.shop_id = ANY($1::uuid[]) AND p.payment_status != 'PAID'
           ORDER BY p.due_date ASC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { unpaid_bills: r.rows.length },
          columns: [
            { key: 'internal_pur_no', label: 'PUR No' },
            { key: 'supplier_name', label: 'Supplier' },
            { key: 'due_date', label: 'Due Date' },
            { key: 'pending_amount', label: 'Pending (₹)' },
            { key: 'days_overdue', label: 'Days Overdue' },
          ],
          rows: r.rows,
        };
      }

      // --- STOCK & AGEING REPORTS ---
      else if (reportKey === 'stock-ageing-valuation') {
        const r = await client.query(
          `SELECT frame_number, model_name, brand_name, size, color, age_days, age_bucket,
                  landing_cost, selling_price, estimated_profit, status
           FROM v_stock_ageing_report
           WHERE shop_id = ANY($1::uuid[]) AND status = 'AVAILABLE'
           ORDER BY age_days DESC, created_at DESC
           LIMIT $2 OFFSET $3`,
          [shopIds, limit, offset]
        );
        const totalVal = r.rows.reduce((acc, row) => acc + Number(row.landing_cost || 0), 0);
        const totalSell = r.rows.reduce((acc, row) => acc + Number(row.selling_price || 0), 0);
        payload = {
          summary_kpis: {
            available_pcs: r.rows.length,
            stock_valuation: totalVal,
            potential_revenue: totalSell,
          },
          columns: [
            { key: 'frame_number', label: 'Frame No' },
            { key: 'model_name', label: 'Model' },
            { key: 'size', label: 'Size' },
            { key: 'color', label: 'Color' },
            { key: 'age_days', label: 'Age (Days)' },
            { key: 'age_bucket', label: 'Age Bucket' },
            { key: 'landing_cost', label: 'Landing Cost (₹)' },
            { key: 'selling_price', label: 'Selling Price (₹)' },
            { key: 'estimated_profit', label: 'Est. Profit (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'stock-variant-summary') {
        const r = await client.query(
          `SELECT model_name, brand_name, size, color, sku_code,
                  COUNT(*)::int AS available_pcs,
                  SUM(landing_cost) AS stock_valuation
           FROM v_stock_ageing_report
           WHERE shop_id = ANY($1::uuid[]) AND status = 'AVAILABLE'
           GROUP BY model_name, brand_name, size, color, sku_code
           ORDER BY available_pcs DESC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { variants_in_stock: r.rows.length },
          columns: [
            { key: 'model_name', label: 'Model' },
            { key: 'brand_name', label: 'Brand' },
            { key: 'size', label: 'Size' },
            { key: 'color', label: 'Color' },
            { key: 'sku_code', label: 'SKU' },
            { key: 'available_pcs', label: 'Available (PCS)' },
            { key: 'stock_valuation', label: 'Valuation (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'stock-frame-tracker') {
        const r = await client.query(
          `SELECT frame_number, battery_no, motor_no, model_name, size, color, status, landing_cost, selling_price
           FROM v_stock_ageing_report
           WHERE shop_id = ANY($1::uuid[])
           ORDER BY created_at DESC
           LIMIT $2 OFFSET $3`,
          [shopIds, limit, offset]
        );
        payload = {
          summary_kpis: { total_units: r.rows.length },
          columns: [
            { key: 'frame_number', label: 'Frame No' },
            { key: 'model_name', label: 'Model' },
            { key: 'battery_no', label: 'Battery No' },
            { key: 'status', label: 'Status' },
            { key: 'landing_cost', label: 'Landing Cost (₹)' },
            { key: 'selling_price', label: 'Selling Price (₹)' },
          ],
          rows: r.rows,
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
        payload = {
          summary_kpis: { low_stock_variants: r.rows.length },
          columns: [
            { key: 'model_name', label: 'Model' },
            { key: 'size', label: 'Size' },
            { key: 'color', label: 'Color' },
            { key: 'min_stock_alert', label: 'Min Alert' },
            { key: 'available_pcs', label: 'Available (PCS)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'stock-damaged-returned') {
        const r = await client.query(
          `SELECT frame_number, model_name, size, color, status, landing_cost
           FROM v_stock_ageing_report
           WHERE shop_id = ANY($1::uuid[]) AND status IN ('DAMAGED', 'RETURNED')`,
          [shopIds]
        );
        payload = {
          summary_kpis: { non_sellable_pcs: r.rows.length },
          columns: [
            { key: 'frame_number', label: 'Frame No' },
            { key: 'model_name', label: 'Model' },
            { key: 'size', label: 'Size' },
            { key: 'status', label: 'Status' },
            { key: 'landing_cost', label: 'Cost (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'stock-adjustments') {
        const r = await client.query(
          `SELECT cu.frame_number, sa.adjustment_type, sa.previous_status, sa.new_status,
                  sa.reason, sa.approval_status, sa.created_at::date::text AS adj_date
           FROM stock_adjustments sa
           JOIN cycle_units cu ON cu.id = sa.cycle_unit_id
           WHERE sa.shop_id = ANY($1::uuid[])
           ORDER BY sa.created_at DESC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { total_adjustments: r.rows.length },
          columns: [
            { key: 'adj_date', label: 'Date' },
            { key: 'frame_number', label: 'Frame No' },
            { key: 'adjustment_type', label: 'Type' },
            { key: 'new_status', label: 'New Status' },
            { key: 'reason', label: 'Reason' },
            { key: 'approval_status', label: 'Approval' },
          ],
          rows: r.rows,
        };
      }

      // --- LEDGER & P&L REPORTS ---
      else if (reportKey === 'party-outstanding') {
        const r = await client.query(
          `SELECT party_type, party_code, party_name, mobile, state, outstanding_amount, advance_amount
           FROM v_party_outstanding_report
           WHERE shop_id = ANY($1::uuid[]) AND (outstanding_amount != 0 OR advance_amount != 0)
           ORDER BY outstanding_amount DESC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { parties_with_balance: r.rows.length },
          columns: [
            { key: 'party_type', label: 'Party Type' },
            { key: 'party_code', label: 'Code / Branch' },
            { key: 'party_name', label: 'Party Name' },
            { key: 'mobile', label: 'Mobile' },
            { key: 'outstanding_amount', label: 'Outstanding (₹)' },
            { key: 'advance_amount', label: 'Advance (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'customer-udhar-ageing') {
        const r = await client.query(
          `SELECT customer_code, COALESCE(full_name, name) AS full_name,
                  COALESCE(mobile, phone) AS mobile, current_balance, credit_limit
           FROM customers
           WHERE shop_id = ANY($1::uuid[]) AND current_balance > 0
           ORDER BY current_balance DESC`,
          [shopIds]
        );
        const totalUdhar = r.rows.reduce((acc, row) => acc + Number(row.current_balance || 0), 0);
        payload = {
          summary_kpis: { udhar_customers: r.rows.length, total_udhar: totalUdhar },
          columns: [
            { key: 'customer_code', label: 'Code' },
            { key: 'full_name', label: 'Customer' },
            { key: 'mobile', label: 'Mobile' },
            { key: 'current_balance', label: 'Udhar (₹)' },
            { key: 'credit_limit', label: 'Credit Limit (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'customer-advances') {
        const r = await client.query(
          `SELECT customer_code, COALESCE(full_name, name) AS full_name,
                  COALESCE(mobile, phone) AS mobile, advance_balance
           FROM customers
           WHERE shop_id = ANY($1::uuid[]) AND advance_balance > 0
           ORDER BY advance_balance DESC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { advance_customers: r.rows.length },
          columns: [
            { key: 'customer_code', label: 'Code' },
            { key: 'full_name', label: 'Customer' },
            { key: 'mobile', label: 'Mobile' },
            { key: 'advance_balance', label: 'Advance (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'supplier-balances') {
        const r = await client.query(
          `SELECT name, branch_name, state, credit_days, current_balance
           FROM suppliers
           WHERE shop_id = ANY($1::uuid[]) AND is_active = TRUE
           ORDER BY current_balance DESC`,
          [shopIds]
        );
        payload = {
          summary_kpis: { active_suppliers: r.rows.length },
          columns: [
            { key: 'name', label: 'Supplier' },
            { key: 'branch_name', label: 'Branch' },
            { key: 'state', label: 'State' },
            { key: 'credit_days', label: 'Credit Days' },
            { key: 'current_balance', label: 'Payable (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'expense-summary') {
        const r = await client.query(
          `SELECT category, COUNT(*)::int AS entry_count, SUM(amount) AS total_amount
           FROM expenses
           WHERE shop_id = ANY($1::uuid[]) AND expense_date BETWEEN $2::date AND $3::date
           GROUP BY category
           ORDER BY total_amount DESC`,
          [shopIds, fromDate, toDate]
        );
        const totalExp = r.rows.reduce((acc, row) => acc + Number(row.total_amount || 0), 0);
        payload = {
          summary_kpis: { categories: r.rows.length, total_expenses: totalExp },
          columns: [
            { key: 'category', label: 'Expense Category' },
            { key: 'entry_count', label: 'Entries' },
            { key: 'total_amount', label: 'Total Amount (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'gross-pnl') {
        const salesSum = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS total_sales FROM sales_invoices
           WHERE shop_id = ANY($1::uuid[]) AND invoice_date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const purSum = await client.query(
          `SELECT COALESCE(SUM(total_amount), 0) AS total_purchases FROM purchases
           WHERE shop_id = ANY($1::uuid[]) AND invoice_date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const expSum = await client.query(
          `SELECT COALESCE(SUM(amount), 0) AS total_expenses FROM expenses
           WHERE shop_id = ANY($1::uuid[]) AND expense_date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const sTotal = Number(salesSum.rows[0]?.total_sales || 0);
        const pTotal = Number(purSum.rows[0]?.total_purchases || 0);
        const eTotal = Number(expSum.rows[0]?.total_expenses || 0);
        const grossProfit = sTotal - pTotal - eTotal;
        payload = {
          summary_kpis: {
            total_sales: sTotal,
            total_purchases: pTotal,
            total_expenses: eTotal,
            gross_profit: grossProfit,
          },
          columns: [
            { key: 'metric', label: 'P&L Line Item' },
            { key: 'amount', label: 'Amount (₹)' },
          ],
          rows: [
            { metric: 'Total Sales Revenue', amount: sTotal },
            { metric: 'Total Purchases', amount: pTotal },
            { metric: 'Total Operating & Salary Expenses', amount: eTotal },
            { metric: 'Net Cash Position (Sales - Purchases - Expenses)', amount: grossProfit },
          ],
        };
      }

      // --- GST REPORTS ---
      else if (reportKey === 'gstr2-purchases') {
        const r = await client.query(
          `SELECT p.internal_pur_no, p.invoice_number, p.invoice_date::text, s.name AS supplier_name,
                  s.gstin, p.subtotal, p.cgst_total, p.sgst_total, p.igst_total, p.gst_total
           FROM purchases p
           JOIN suppliers s ON s.id = p.supplier_id
           WHERE p.shop_id = ANY($1::uuid[]) AND p.invoice_date BETWEEN $2::date AND $3::date
           ORDER BY p.invoice_date DESC`,
          [shopIds, fromDate, toDate]
        );
        payload = {
          summary_kpis: { inward_invoices: r.rows.length },
          columns: [
            { key: 'internal_pur_no', label: 'PUR No' },
            { key: 'invoice_number', label: 'Supplier Inv' },
            { key: 'supplier_name', label: 'Supplier' },
            { key: 'gstin', label: 'GSTIN' },
            { key: 'subtotal', label: 'Taxable (₹)' },
            { key: 'cgst_total', label: 'CGST (₹)' },
            { key: 'sgst_total', label: 'SGST (₹)' },
            { key: 'igst_total', label: 'IGST (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'hsn-summary') {
        const r = await client.query(
          `SELECT hsn_code, 'PCS'::text AS uqc, SUM(invoiced_qty)::int AS total_qty,
                  SUM(unit_price * invoiced_qty) AS taxable_value, SUM(gst_amount) AS total_gst
           FROM purchase_items
           WHERE shop_id = ANY($1::uuid[])
           GROUP BY hsn_code`,
          [shopIds]
        );
        payload = {
          summary_kpis: { hsn_codes: r.rows.length },
          columns: [
            { key: 'hsn_code', label: 'HSN Code' },
            { key: 'uqc', label: 'UQC' },
            { key: 'total_qty', label: 'Qty (PCS)' },
            { key: 'taxable_value', label: 'Taxable Value (₹)' },
            { key: 'total_gst', label: 'GST (₹)' },
          ],
          rows: r.rows,
        };
      } else if (reportKey === 'gst-net-liability') {
        const outRes = await client.query(
          `SELECT COALESCE(SUM(cgst_amount + sgst_amount + igst_amount), 0) AS output_gst
           FROM sales_invoices
           WHERE shop_id = ANY($1::uuid[]) AND invoice_date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const inRes = await client.query(
          `SELECT COALESCE(SUM(gst_total), 0) AS input_itc
           FROM purchases
           WHERE shop_id = ANY($1::uuid[]) AND invoice_date BETWEEN $2::date AND $3::date`,
          [shopIds, fromDate, toDate]
        );
        const outGst = Number(outRes.rows[0]?.output_gst || 0);
        const inItc = Number(inRes.rows[0]?.input_itc || 0);
        payload = {
          summary_kpis: { output_gst: outGst, input_itc: inItc, net_payable: outGst - inItc },
          columns: [
            { key: 'component', label: 'GST Component' },
            { key: 'amount', label: 'Amount (₹)' },
          ],
          rows: [
            { component: 'Output GST (Sales)', amount: outGst },
            { component: 'Input Tax Credit (Purchases)', amount: inItc },
            { component: 'Net GST Liability', amount: outGst - inItc },
          ],
        };
      }

      // --- SALES REPORTS (and fallback for sales/gstr1) ---
      else {
        const r = await client.query(
          `SELECT si.invoice_number, si.invoice_date::text,
                  COALESCE(c.full_name, c.name) AS customer_name,
                  si.gst_mode, si.subtotal, si.cgst_amount, si.sgst_amount, si.igst_amount,
                  si.total_amount, si.paid_amount, si.payment_status
           FROM sales_invoices si
           LEFT JOIN customers c ON c.id = si.customer_id
           WHERE si.shop_id = ANY($1::uuid[])
             AND si.invoice_date BETWEEN $2::date AND $3::date
             AND ($4::uuid IS NULL OR si.firm_id = $4::uuid)
           ORDER BY si.invoice_date DESC
           LIMIT $5 OFFSET $6`,
          [shopIds, fromDate, toDate, firmId, limit, offset]
        );
        payload = {
          summary_kpis: { total_invoices: r.rows.length },
          columns: [
            { key: 'invoice_number', label: 'Invoice No' },
            { key: 'invoice_date', label: 'Date' },
            { key: 'customer_name', label: 'Customer' },
            { key: 'gst_mode', label: 'GST Mode' },
            { key: 'total_amount', label: 'Total (₹)' },
            { key: 'payment_status', label: 'Status' },
          ],
          rows: r.rows,
        };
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
          },
        ];
      } else {
        selectCols = validCols.map((k) => `${sourceCfg.columns[k].sql} AS ${k}`);
        outputColumns = validCols.map((k) => ({ key: k, label: sourceCfg.columns[k].label }));
        sql = `SELECT ${selectCols.join(', ')}
               FROM ${sourceCfg.from}
               WHERE ${whereSql}
               LIMIT 200`;
      }

      const r = await client.query(sql, params);
      const masked = applyColumnMasking(
        {
          summary_kpis: { row_count: r.rows.length },
          columns: outputColumns,
          rows: r.rows,
        },
        flags
      );

      return masked;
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

async function exportReport(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const { format = 'CSV', title = 'CyclePro Report', columns = [], rows = [] } = req.body || {};

  try {
    const exported = await withShopRls(shopId, async (client) => {
      const flags = await getPermissionFlags(client, req.user);
      const masked = applyColumnMasking({ columns, rows }, flags);

      await client.query(
        `INSERT INTO audit_logs (id, shop_id, user_id, action, entity_type, new_values)
         VALUES ($1, $2, $3, 'EXPORT_REPORT', 'reports', $4::jsonb)`,
        [
          crypto.randomUUID(),
          shopId,
          userId,
          JSON.stringify({ format, title, row_count: masked.rows.length }),
        ]
      );

      if (format === 'JSON') {
        return {
          contentType: 'application/json',
          filename: 'report.json',
          body: JSON.stringify({ title, columns: masked.columns, rows: masked.rows }, null, 2),
        };
      }

      if (format === 'PRINT_HTML') {
        const ths = masked.columns.map((c) => `<th>${c.label}</th>`).join('');
        const trs = masked.rows
          .map(
            (r) =>
              `<tr>${masked.columns
                .map((c) => `<td>${r[c.key] ?? ''}</td>`)
                .join('')}</tr>`
          )
          .join('');
        const html = `<!doctype html><html><head><title>${title}</title><style>body{font-family:sans-serif;padding:24px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left}th{background:#f1f5f9}</style></head><body><h2>${title}</h2><p>Generated: ${new Date().toLocaleString()}</p><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></body></html>`;
        return { contentType: 'text/html', filename: 'report.html', body: html };
      }

      const header = masked.columns.map((c) => `"${String(c.label).replace(/"/g, '""')}"`).join(',');
      const lines = masked.rows.map((r) =>
        masked.columns
          .map((c) => `"${String(r[c.key] ?? '').replace(/"/g, '""')}"`)
          .join(',')
      );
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

module.exports = {
  getCatalog,
  runCoreReport,
  runCustomReport,
  listTemplates,
  saveTemplate,
  deleteTemplate,
  exportReport,
};
