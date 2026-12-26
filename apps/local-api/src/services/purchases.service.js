const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const { getExistingTables, getUserAccessContext } = require('../utils/schemaHelpers');
const { generateSequentialFrames } = require('../utils/frameNumbers');
const { resolveActiveFinancialYear } = require('./financialYears.service');

const VALID_PURCHASE_STATUSES = ['Draft', 'Confirmed', 'Partially Returned', 'Returned', 'Cancelled', 'DRAFT', 'CONFIRMED', 'PARTIALLY_RETURNED', 'RETURNED', 'CANCELLED'];
const VALID_POD_STATUSES = ['PENDING', 'RECEIVED', 'DISPUTED', 'Pending', 'Received', 'Disputed'];

function toNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function normalizeStateName(s) {
  return String(s || '').trim().toLowerCase();
}

function isIntraStateSupply(shopState, placeOfSupply) {
  if (!shopState || !placeOfSupply) return true;
  return normalizeStateName(shopState) === normalizeStateName(placeOfSupply);
}

async function resolveFirmId(client, shopId, preferredFirmId) {
  if (preferredFirmId) return preferredFirmId;
  const res = await client.query(
    `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY is_default DESC, created_at ASC LIMIT 1`,
    [shopId]
  );
  return res.rows[0]?.firm_id || null;
}

async function generateNextPurNo(client, shopId, dateInput) {
  const dateStr =
    dateInput && /^\d{4}-\d{2}-\d{2}$/.test(String(dateInput).trim())
      ? String(dateInput).trim()
      : new Date().toISOString().slice(0, 10);
  const compact = dateStr.replace(/-/g, '');
  const prefix = `PUR-${compact}-`;

  const res = await client.query(
    `SELECT internal_pur_no
     FROM purchases
     WHERE shop_id = $1 AND internal_pur_no LIKE $2
     ORDER BY internal_pur_no DESC
     LIMIT 1`,
    [shopId, `${prefix}%`]
  );

  let nextSeq = 1;
  if (res.rows.length > 0) {
    const tail = String(res.rows[0].internal_pur_no || '').slice(prefix.length);
    const parsed = parseInt(tail, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(3, '0')}`;
}

function maskPurchaseRow(row, canViewPurchasePrice) {
  if (canViewPurchasePrice) {
    return { ...row, price_restricted: false };
  }

  const maskedItems = Array.isArray(row.items)
    ? row.items.map((it) => ({
        ...it,
        list_price: null,
        purchase_rate: null,
        unit_price: null,
        gst_amount: null,
        line_total: null,
        total_amount: null,
      }))
    : undefined;

  const maskedUnits = Array.isArray(row.units)
    ? row.units.map((u) => ({
        ...u,
        purchase_price: null,
        gst_amount: null,
        transport_cost: null,
        fitting_cost: null,
        lock_bell_cost: null,
        accessories_cost: null,
        landing_cost: null,
      }))
    : undefined;

  const maskedReturns = Array.isArray(row.returns)
    ? row.returns.map((r) => ({ ...r, return_amount: null, total_amount: null }))
    : undefined;

  const out = {
    ...row,
    subtotal: null,
    discount_amount: null,
    freight_forwarding_charges: null,
    transport_total: null,
    taxable_amount: null,
    cgst_amount: null,
    sgst_amount: null,
    igst_amount: null,
    gst_total: null,
    round_off: null,
    grand_total: null,
    total_amount: null,
    paid_amount: null,
    balance_amount: null,
    price_restricted: true,
  };
  if (maskedItems !== undefined) out.items = maskedItems;
  if (maskedUnits !== undefined) out.units = maskedUnits;
  if (maskedReturns !== undefined) out.returns = maskedReturns;
  return out;
}

async function getNextPurchaseNumber({ shopId, date = null }) {
  return withShopRls(shopId, async (client) => {
    const [nextNo, shopRes] = await Promise.all([
      generateNextPurNo(client, shopId, date),
      client.query(`SELECT state, state_code FROM shops WHERE id = $1 LIMIT 1`, [shopId]),
    ]);
    return {
      internal_pur_no: nextNo,
      shop_state: shopRes.rows[0]?.state || 'Maharashtra',
      shop_state_code: shopRes.rows[0]?.state_code || '27',
    };
  });
}

async function listPurchases({
  shopId,
  userId,
  q = '',
  supplierId = '',
  from = '',
  to = '',
  status = '',
  podStatus = '',
  shortOnly = false,
  cursor = null,
  limit = 25,
}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canSeePrice = access.canViewPurchasePrice || access.isOwner;

    const conditions = ['p.shop_id = $1', 'COALESCE(p.is_active, TRUE) = TRUE'];
    const params = [shopId];

    if (supplierId) {
      params.push(supplierId);
      conditions.push(`p.supplier_id = $${params.length}`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`COALESCE(p.invoice_date, p.purchase_date) >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`COALESCE(p.invoice_date, p.purchase_date) <= $${params.length}::date`);
    }
    if (status && status !== 'ALL') {
      params.push(status.toUpperCase());
      conditions.push(`UPPER(p.status) = $${params.length}`);
    }
    if (podStatus && podStatus !== 'ALL') {
      params.push(podStatus.toUpperCase());
      conditions.push(`UPPER(COALESCE(td.pod_status, 'PENDING')) = $${params.length}`);
    }
    if (shortOnly) {
      conditions.push(
        `EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.purchase_id = p.id AND pi.shop_id = $1 AND pi.invoiced_qty > pi.received_qty)`
      );
    }

    const cleanQ = String(q || '').trim();
    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      const pIdx = params.length;
      conditions.push(`(
        p.internal_pur_no ILIKE $${pIdx}
        OR COALESCE(p.supplier_invoice_no, p.invoice_number, '') ILIKE $${pIdx}
        OR COALESCE(p.eway_bill_no, '') ILIKE $${pIdx}
        OR COALESCE(td.gr_rr_gcn_no, td.lr_gr_number, '') ILIKE $${pIdx}
        OR COALESCE(s.supplier_name, s.name, '') ILIKE $${pIdx}
        OR EXISTS (
          SELECT 1 FROM cycle_units cu
          WHERE cu.shop_id = $1 AND cu.purchase_id = p.id
            AND (cu.frame_number ILIKE $${pIdx} OR COALESCE(cu.battery_no, '') ILIKE $${pIdx})
        )
      )`);
    }

    if (cursor) {
      try {
        const decoded = Buffer.from(String(cursor), 'base64').toString('utf8');
        const [cursorDate, cursorId] = decoded.split('|');
        if (cursorDate && cursorId) {
          params.push(cursorDate, cursorId);
          conditions.push(
            `(COALESCE(p.invoice_date, p.purchase_date), p.id) < ($${params.length - 1}::date, $${params.length}::uuid)`
          );
        }
      } catch (_err) {
        // Ignore invalid cursor
      }
    }

    params.push(safeLimit + 1);
    const listRes = await client.query(
      `SELECT p.*,
              COALESCE(p.invoice_date, p.purchase_date) AS effective_invoice_date,
              COALESCE(s.supplier_name, s.name) AS supplier_name,
              s.state AS supplier_state,
              s.gstin AS supplier_gstin,
              COALESCE(td.pod_status, 'PENDING') AS pod_status,
              td.pod_date,
              COALESCE(td.gr_rr_gcn_no, td.lr_gr_number) AS gr_rr_gcn_no,
              td.transporter_name,
              COALESCE(qty_agg.total_invoiced_qty, 0)::int AS total_invoiced_qty,
              COALESCE(qty_agg.total_received_qty, 0)::int AS total_received_qty,
              COALESCE(qty_agg.total_short_qty, 0)::int AS total_short_qty,
              COALESCE(unit_agg.registered_units_count, 0)::int AS registered_units_count
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       LEFT JOIN LATERAL (
         SELECT transporter_name, lr_gr_number, gr_rr_gcn_no, pod_status, pod_date
         FROM transport_details
         WHERE purchase_id = p.id AND shop_id = $1
         ORDER BY created_at DESC
         LIMIT 1
       ) td ON TRUE
       LEFT JOIN LATERAL (
         SELECT COALESCE(SUM(invoiced_qty), 0) AS total_invoiced_qty,
                COALESCE(SUM(received_qty), 0) AS total_received_qty,
                COALESCE(SUM(invoiced_qty - received_qty), 0) AS total_short_qty
         FROM purchase_items
         WHERE purchase_id = p.id AND shop_id = $1
       ) qty_agg ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS registered_units_count
         FROM cycle_units
         WHERE purchase_id = p.id AND shop_id = $1
       ) unit_agg ON TRUE
       WHERE ${conditions.join(' AND ')}
       ORDER BY COALESCE(p.invoice_date, p.purchase_date) DESC, p.id DESC
       LIMIT $${params.length}`,
      params
    );

    const hasMore = listRes.rows.length > safeLimit;
    const rows = hasMore ? listRes.rows.slice(0, safeLimit) : listRes.rows;

    // KPI aggregate across active non-cancelled purchases
    const kpiRes = await client.query(
      `SELECT COUNT(*)::int AS total_bills_count,
              COALESCE(SUM(COALESCE(grand_total, total_amount)), 0) AS total_purchases_amount,
              COALESCE(SUM(cgst_amount + sgst_amount + igst_amount), 0) AS total_gst_itc,
              COALESCE(SUM(balance_amount), 0) AS pending_payable,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM purchase_items pi
                WHERE pi.purchase_id = p.id AND pi.shop_id = $1 AND pi.invoiced_qty > pi.received_qty
              ))::int AS short_received_count,
              COUNT(*) FILTER (WHERE EXISTS (
                SELECT 1 FROM transport_details td2
                WHERE td2.purchase_id = p.id AND td2.shop_id = $1 AND UPPER(COALESCE(td2.pod_status, 'PENDING')) = 'PENDING'
              ))::int AS pending_pod_count
       FROM purchases p
       WHERE p.shop_id = $1
         AND COALESCE(p.is_active, TRUE) = TRUE
         AND UPPER(COALESCE(p.status, 'CONFIRMED')) <> 'CANCELLED'`,
      [shopId]
    );
    const kpiRow = kpiRes.rows[0] || {};

    let nextCursor = null;
    if (hasMore && rows.length > 0) {
      const last = rows[rows.length - 1];
      const dStr = new Date(last.effective_invoice_date).toISOString().slice(0, 10);
      nextCursor = Buffer.from(`${dStr}|${last.id}`).toString('base64');
    }

    return {
      purchases: rows.map((r) => maskPurchaseRow(r, canSeePrice)),
      kpis: {
        total_bills_count: kpiRow.total_bills_count || 0,
        total_purchases_amount: canSeePrice ? toNumber(kpiRow.total_purchases_amount) : null,
        total_gst_itc: canSeePrice ? toNumber(kpiRow.total_gst_itc) : null,
        pending_payable: canSeePrice ? toNumber(kpiRow.pending_payable) : null,
        short_received_count: kpiRow.short_received_count || 0,
        pending_pod_count: kpiRow.pending_pod_count || 0,
        price_restricted: !canSeePrice,
      },
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  });
}

async function getPurchaseById({ shopId, userId, purchaseId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canSeePrice = access.canViewPurchasePrice || access.isOwner;

    // Single query using JOIN + correlated json_agg (zero N+1 queries)
    const res = await client.query(
      `SELECT p.*,
              COALESCE(s.supplier_name, s.name) AS supplier_name,
              s.state AS supplier_state,
              s.gstin AS supplier_gstin,
              s.mobile AS supplier_mobile,
              s.address AS supplier_address,
              sh.state AS shop_state,
              f.legal_name AS firm_legal_name,
              f.gstin AS firm_gstin,
              (
                SELECT row_to_json(td_row)
                FROM (
                  SELECT td.*
                  FROM transport_details td
                  WHERE td.purchase_id = p.id AND td.shop_id = $2
                  ORDER BY td.created_at DESC
                  LIMIT 1
                ) td_row
              ) AS transport,
              (
                SELECT COALESCE(json_agg(item_row ORDER BY item_row.created_at ASC), '[]'::json)
                FROM (
                  SELECT pi.*,
                         COALESCE(cv.sku_code, cv.sku) AS sku,
                         COALESCE(cv.size, cv.wheel_size) AS size,
                         cv.color,
                         cm.name AS model_name,
                         cm.is_electric,
                         b.name AS brand_name,
                         co.name AS company_name
                  FROM purchase_items pi
                  JOIN cycle_variants cv ON cv.id = pi.variant_id
                  JOIN cycle_models cm ON cm.id = cv.model_id
                  JOIN brands b ON b.id = cm.brand_id
                  LEFT JOIN companies co ON co.id = COALESCE(cm.company_id, b.company_id)
                  WHERE pi.purchase_id = p.id AND pi.shop_id = $2
                ) item_row
              ) AS items,
              (
                SELECT COALESCE(json_agg(unit_row ORDER BY unit_row.created_at ASC), '[]'::json)
                FROM (
                  SELECT cu.*,
                         COALESCE(cv.sku_code, cv.sku) AS sku,
                         cv.color,
                         cm.name AS model_name,
                         cm.is_electric
                  FROM cycle_units cu
                  JOIN cycle_variants cv ON cv.id = cu.variant_id
                  JOIN cycle_models cm ON cm.id = cv.model_id
                  WHERE cu.purchase_id = p.id AND cu.shop_id = $2
                ) unit_row
              ) AS units,
              (
                SELECT COALESCE(json_agg(ret_row ORDER BY ret_row.return_date DESC), '[]'::json)
                FROM (
                  SELECT pr.*, cu.frame_number, cm.name AS model_name
                  FROM purchase_returns pr
                  JOIN cycle_units cu ON cu.id = pr.cycle_unit_id
                  JOIN cycle_variants cv ON cv.id = cu.variant_id
                  JOIN cycle_models cm ON cm.id = cv.model_id
                  WHERE pr.purchase_id = p.id AND pr.shop_id = $2
                ) ret_row
              ) AS returns
       FROM purchases p
       JOIN suppliers s ON s.id = p.supplier_id
       JOIN shops sh ON sh.id = p.shop_id
       JOIN firms f ON f.id = p.firm_id
       WHERE p.id = $1 AND p.shop_id = $2
       LIMIT 1`,
      [purchaseId, shopId]
    );

    if (res.rows.length === 0) return null;
    return { purchase: maskPurchaseRow(res.rows[0], canSeePrice) };
  });
}

function validateAndComputePurchaseTotals({
  items,
  shopState,
  placeOfSupply,
  discountAmount,
  freightCharges,
  roundOff,
  paidAmount,
  autoGenerateQuantity = true,
}) {
  if (!Array.isArray(items) || items.length === 0) {
    const err = new Error('At least one cycle line item is required');
    err.statusCode = 400;
    throw err;
  }

  const intraState = isIntraStateSupply(shopState, placeOfSupply);
  let subtotal = 0;
  let totalItemGst = 0;

  const computedItems = items.map((item, idx) => {
    if (!item?.variant_id) {
      const err = new Error(`Line item ${idx + 1}: variant_id is required`);
      err.statusCode = 400;
      throw err;
    }

    const invoicedQty = parseInt(item.invoiced_qty ?? item.quantity, 10) || 0;
    const receivedQty = parseInt(item.received_qty ?? invoicedQty, 10);
    if (invoicedQty <= 0 || !Number.isFinite(receivedQty) || receivedQty < 0) {
      const err = new Error(`Line item ${idx + 1}: invoiced_qty must be > 0 and received_qty >= 0`);
      err.statusCode = 400;
      throw err;
    }

    const listPrice = Math.max(0, toNumber(item.list_price ?? item.purchase_rate));
    const discountPct = Math.min(100, Math.max(0, toNumber(item.discount_percent || 0)));
    const purchaseRate =
      item.purchase_rate !== undefined && item.purchase_rate !== ''
        ? Math.max(0, toNumber(item.purchase_rate))
        : toNumber(listPrice * (1 - discountPct / 100));
    const gstRate = Math.max(0, toNumber(item.gst_rate ?? 5));

    // GST & taxable amount computed on received_qty (or invoiced_qty if received=0 only as bill ref)
    const billQty = receivedQty;
    const baseAmount = toNumber(billQty * purchaseRate);
    const gstAmount = toNumber((baseAmount * gstRate) / 100);
    const lineTotal = toNumber(baseAmount + gstAmount);

    subtotal = toNumber(subtotal + baseAmount);
    totalItemGst = toNumber(totalItemGst + gstAmount);

    let units = Array.isArray(item.units) ? item.units : [];
    const isExplicitBulk = Boolean(item.is_bulk) || item.stock_mode === 'BULK';
    if (autoGenerateQuantity && units.length === 0 && receivedQty > 0 && !isExplicitBulk) {
      units = Array.from({ length: receivedQty }, () => ({}));
    } else if (autoGenerateQuantity && units.length > 0 && units.length < receivedQty) {
      units = units.concat(Array.from({ length: receivedQty - units.length }, () => ({})));
    }
    if (units.length > receivedQty) {
      const err = new Error(`Line item ${idx + 1}: frame units count (${units.length}) exceeds received_qty (${receivedQty})`);
      err.statusCode = 400;
      throw err;
    }

    return {
      variant_id: item.variant_id,
      hsn_code: String(item.hsn_code || '87120010').trim(),
      supplier_item_id: item.supplier_item_id ? String(item.supplier_item_id).trim() : null,
      pack_qty: item.pack_qty !== undefined && item.pack_qty !== '' ? toNumber(item.pack_qty) : null,
      pack_unit: item.pack_unit ? String(item.pack_unit).trim() : null,
      invoiced_qty: invoicedQty,
      received_qty: receivedQty,
      list_price: listPrice,
      discount_percent: discountPct,
      purchase_rate: purchaseRate,
      gst_rate: gstRate,
      gst_amount: gstAmount,
      line_total: lineTotal,
      units,
    };
  });

  const billDiscount = Math.max(0, toNumber(discountAmount || 0));
  const freight = Math.max(0, toNumber(freightCharges || 0));
  const freightGstRate = Math.max(0, toNumber(arguments[0]?.freightGstRate || 0));
  const freightGst = toNumber((freight * freightGstRate) / 100);
  const taxableAmount = toNumber(Math.max(0, subtotal - billDiscount) + freight);

  // Proportionally scale GST if bill-level discount was applied
  const discountRatio = subtotal > 0 ? Math.max(0, subtotal - billDiscount) / subtotal : 1;
  const effectiveGst = toNumber(totalItemGst * discountRatio + freightGst);

  const cgstAmount = intraState ? toNumber(effectiveGst / 2) : 0;
  const sgstAmount = intraState ? toNumber(effectiveGst - cgstAmount) : 0;
  const igstAmount = intraState ? 0 : effectiveGst;
  const gstTotal = toNumber(cgstAmount + sgstAmount + igstAmount);

  const roundOffVal = toNumber(roundOff || 0);
  const grandTotal = toNumber(taxableAmount + gstTotal + roundOffVal);
  const paid = Math.min(grandTotal, Math.max(0, toNumber(paidAmount || 0)));
  const balance = toNumber(Math.max(0, grandTotal - paid));
  const paymentStatus = paid >= grandTotal && grandTotal > 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';

  return {
    intraState,
    computedItems,
    subtotal,
    discount_amount: billDiscount,
    freight_forwarding_charges: freight,
    freight_gst_rate: freightGstRate,
    taxable_amount: taxableAmount,
    cgst_amount: cgstAmount,
    sgst_amount: sgstAmount,
    igst_amount: igstAmount,
    gst_total: gstTotal,
    round_off: roundOffVal,
    grand_total: grandTotal,
    paid_amount: paid,
    balance_amount: balance,
    payment_status: paymentStatus,
  };
}

async function createPurchase({ shopId, userId, firmId, payload, ipAddress, deviceId }) {
  const supplierId = payload.supplier_id;
  const supplierInvoiceNo = String(payload.supplier_invoice_no || payload.invoice_number || '').trim();
  const invoiceDate = String(payload.invoice_date || new Date().toISOString().slice(0, 10)).trim();

  if (!supplierId || !supplierInvoiceNo) {
    const err = new Error('supplier_id and supplier_invoice_no are required');
    err.statusCode = 400;
    throw err;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(invoiceDate)) {
    const err = new Error('invoice_date must be in YYYY-MM-DD format');
    err.statusCode = 400;
    throw err;
  }

  const status = payload.status && VALID_PURCHASE_STATUSES.includes(payload.status) ? payload.status : 'CONFIRMED';

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const resolvedFirmId = await resolveFirmId(client, shopId, payload.firm_id || firmId);
    if (!resolvedFirmId) {
      const err = new Error('Active firm context not found for this shop');
      err.statusCode = 400;
      throw err;
    }

    const [shopRes, supRes] = await Promise.all([
      client.query(`SELECT id, state, code AS shop_code FROM shops WHERE id = $1 LIMIT 1`, [shopId]),
      client.query(`SELECT id, state, credit_days FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`, [supplierId, shopId]),
    ]);

    if (supRes.rows.length === 0) {
      const err = new Error('Selected supplier not found for this shop');
      err.statusCode = 404;
      throw err;
    }

    const shopState = shopRes.rows[0]?.state || 'Maharashtra';
    const shopCode = shopRes.rows[0]?.shop_code || 'SHOP';
    const placeOfSupply = String(payload.place_of_supply || supRes.rows[0].state || shopState).trim();

    const calc = validateAndComputePurchaseTotals({
      items: payload.items,
      shopState,
      placeOfSupply,
      discountAmount: payload.discount_amount,
      freightCharges: payload.freight_forwarding_charges ?? payload.freight_amount,
      freightGstRate: payload.freight_gst_rate,
      roundOff: payload.round_off,
      paidAmount: payload.paid_amount,
      autoGenerateQuantity: String(status).toUpperCase() !== 'DRAFT',
    });

    const activeFy = await resolveActiveFinancialYear(client, shopId);
    const financialYearId = payload.financial_year_id || activeFy?.id || null;
    const cdDays = payload.cd_days !== undefined && payload.cd_days !== '' ? parseInt(payload.cd_days, 10) || 0 : null;
    const cdSlabNote = payload.cd_slab_note ? String(payload.cd_slab_note).trim() : null;

    const purchaseId = crypto.randomUUID();
    const internalPurNo = payload.internal_pur_no
      ? String(payload.internal_pur_no).trim()
      : await generateNextPurNo(client, shopId, invoiceDate);

    const creditDays = parseInt(payload.credit_days ?? supRes.rows[0].credit_days ?? 0, 10) || 0;
    const dueDateObj = new Date(invoiceDate);
    dueDateObj.setDate(dueDateObj.getDate() + creditDays);
    const dueDate = payload.due_date || dueDateObj.toISOString().slice(0, 10);

    const purRes = await client.query(
      `INSERT INTO purchases (
         id, shop_id, firm_id, supplier_id, financial_year_id,
         invoice_number, supplier_invoice_no, internal_pur_no,
         purchase_date, invoice_date, credit_days, due_date, cd_days, cd_slab_note,
         place_of_supply, reverse_charge, irn, ack_no, ack_date, eway_bill_no,
         gst_mode, subtotal, discount_amount, freight_forwarding_charges, freight_gst_rate, transport_total,
         taxable_amount, cgst_amount, sgst_amount, igst_amount, gst_total,
         round_off, grand_total, total_amount, payment_terms, paid_amount, balance_amount,
         payment_status, status, notes, created_by, is_active, sync_status
       )
       VALUES (
         $1, $2, $3, $4, $34,
         $5, $5, $6,
         $7, $7, $8, $9, $35, $36,
         $10, $11, $12, $13, $14, $15,
         $16, $17, $18, $19, $37, $19,
         $20, $21, $22, $23, $24,
         $25, $26, $26, $27, $28, $29,
         $30, $31, $32, $33, TRUE, 'PENDING'
       )
       RETURNING *`,
      [
        purchaseId,
        shopId,
        resolvedFirmId,
        supplierId,
        supplierInvoiceNo,
        internalPurNo,
        invoiceDate,
        creditDays,
        dueDate,
        placeOfSupply,
        Boolean(payload.reverse_charge),
        payload.irn ? String(payload.irn).trim() : null,
        payload.ack_no ? String(payload.ack_no).trim() : null,
        payload.ack_date || null,
        payload.eway_bill_no ? String(payload.eway_bill_no).trim() : null,
        payload.gst_mode || 'REGULAR',
        calc.subtotal,
        calc.discount_amount,
        calc.freight_forwarding_charges,
        calc.taxable_amount,
        calc.cgst_amount,
        calc.sgst_amount,
        calc.igst_amount,
        calc.gst_total,
        calc.round_off,
        calc.grand_total,
        String(payload.payment_terms || 'Credit').trim(),
        calc.paid_amount,
        calc.balance_amount,
        calc.payment_status,
        status,
        payload.notes ? String(payload.notes).trim() : null,
        userId,
        financialYearId,
        cdDays,
        cdSlabNote,
        calc.freight_gst_rate,
      ]
    );
    const createdPurchase = purRes.rows[0];

    if (payload.bill_doc_id) {
      await client.query(
        `UPDATE supplier_documents
         SET entity_type = 'PURCHASE', entity_id = $1, supplier_id = COALESCE(supplier_id, $2)
         WHERE id = $3 AND shop_id = $4`,
        [purchaseId, supplierId, payload.bill_doc_id, shopId]
      );
    }

    const totalReceivedUnits = calc.computedItems.reduce((sum, it) => sum + it.received_qty, 0);
    const defaultPerUnitFreight =
      totalReceivedUnits > 0 ? toNumber(calc.freight_forwarding_charges / totalReceivedUnits) : 0;

    const insertedItems = [];
    const insertedUnits = [];
    const reservedFrameNumbers = new Set();
    for (const item of calc.computedItems) {
      for (const unit of item.units) {
        const frameNumber = String(unit.frame_number || '').trim().toUpperCase();
        if (frameNumber) reservedFrameNumbers.add(frameNumber);
      }
    }

    for (const item of calc.computedItems) {
      const itemId = crypto.randomUUID();
      const piRes = await client.query(
        `INSERT INTO purchase_items (
           id, shop_id, purchase_id, variant_id, hsn_code, unit_uqc,
           supplier_item_id, pack_qty, pack_unit,
           quantity, invoiced_qty, received_qty,
           list_price, discount_percent, purchase_rate, unit_price,
           gst_rate, gst_amount, line_total, total_amount, sync_status
         )
         VALUES (
           $1, $2, $3, $4, $5, 'PCS',
           $15, $16, $17,
           $6, $7, $8,
           $9, $10, $11, $11,
           $12, $13, $14, $14, 'PENDING'
         )
         RETURNING *`,
        [
          itemId,
          shopId,
          purchaseId,
          item.variant_id,
          item.hsn_code,
          Math.max(item.invoiced_qty, 1),
          item.invoiced_qty,
          item.received_qty,
          item.list_price,
          item.discount_percent,
          item.purchase_rate,
          item.gst_rate,
          item.gst_amount,
          item.line_total,
          item.supplier_item_id,
          item.pack_qty,
          item.pack_unit,
        ]
      );
      insertedItems.push(piRes.rows[0]);

      if (item.units.length === 0 && item.received_qty > 0 && String(status).toUpperCase() !== 'DRAFT') {
        await client.query(
          `UPDATE cycle_variants
           SET bulk_qty = COALESCE(bulk_qty, 0) + $1, updated_at = NOW()
           WHERE id = $2 AND shop_id = $3`,
          [item.received_qty, item.variant_id, shopId]
        );
      }

      if (item.units.length > 0) {
        const vRes = await client.query(
          `SELECT mrp, COALESCE(default_selling_price, mrp) AS selling_price FROM cycle_variants WHERE id = $1 AND shop_id = $2 LIMIT 1`,
          [item.variant_id, shopId]
        );
        const variantMrp = toNumber(vRes.rows[0]?.mrp || 0);
        const variantSell = toNumber(vRes.rows[0]?.selling_price || variantMrp);
        const perUnitGst = item.received_qty > 0 ? toNumber(item.gst_amount / item.received_qty) : 0;
        const missingFrameCount = item.units.filter((u) => !String(u.frame_number || '').trim()).length;
        const generatedFrames = missingFrameCount
          ? await generateSequentialFrames(
              client,
              shopId,
              `CP-QR-${shopCode}`,
              missingFrameCount,
              reservedFrameNumbers
            )
          : [];
        let generatedFrameIndex = 0;

        for (const u of item.units) {
          const suppliedFrameNumber = String(u.frame_number || '').trim().toUpperCase();
          const isAutoSerial = u.is_auto_serial === true || !suppliedFrameNumber;
          const frameNo = suppliedFrameNumber || generatedFrames[generatedFrameIndex++];
          reservedFrameNumbers.add(frameNo);

          const unitId = crypto.randomUUID();
          const transportCost = u.transport_cost !== undefined ? toNumber(u.transport_cost) : defaultPerUnitFreight;
          const fittingCost = toNumber(u.fitting_cost || 0);
          const accessoriesCost = toNumber(u.accessories_cost ?? u.lock_bell_cost ?? 0);

          const uRes = await client.query(
            `INSERT INTO cycle_units (
               id, shop_id, firm_id, supplier_id, variant_id, purchase_id, purchase_item_id,
                 frame_number, is_auto_serial, battery_no, charger_no, motor_no,
               purchase_price, gst_amount, transport_cost, fitting_cost, lock_bell_cost, accessories_cost,
               mrp, selling_price, status, sync_status
             )
             VALUES (
               $1, $2, $3, $4, $5, $6, $7,
                 $8, $9, $10, $11, $12,
                 $13, $14, $15, $16, $17, $17,
                 $18, $19, 'AVAILABLE', 'PENDING'
             )
             RETURNING *`,
            [
              unitId,
              shopId,
              resolvedFirmId,
              supplierId,
              item.variant_id,
              purchaseId,
              itemId,
              frameNo,
              isAutoSerial,
              u.battery_no ? String(u.battery_no).trim() : null,
              u.charger_no ? String(u.charger_no).trim() : null,
              u.motor_no ? String(u.motor_no).trim() : null,
              item.purchase_rate,
              perUnitGst,
              transportCost,
              fittingCost,
              accessoriesCost,
              u.mrp !== undefined ? toNumber(u.mrp) : variantMrp,
              u.selling_price !== undefined ? toNumber(u.selling_price) : variantSell,
            ]
          );
          insertedUnits.push(uRes.rows[0]);
        }
      }
    }

    // Insert Transport / GCN details if provided
    let createdTransport = null;
    if (payload.transport && typeof payload.transport === 'object') {
      const td = payload.transport;
      const tdId = crypto.randomUUID();
      const gcn = td.gr_rr_gcn_no ? String(td.gr_rr_gcn_no).trim() : null;
      const veh = td.vehicle_no ? String(td.vehicle_no).trim().toUpperCase() : null;
      const podStat = td.pod_status && VALID_POD_STATUSES.includes(td.pod_status) ? td.pod_status.toUpperCase() : 'PENDING';

      const tdRes = await client.query(
        `INSERT INTO transport_details (
           id, shop_id, purchase_id,
           transporter_name, lr_gr_number, gr_rr_gcn_no, order_id, booking_id,
           vehicle_number, vehicle_no, destination_city, station,
           pvt_marka, nag_packages, actual_weight, volumetric_weight, charged_weight,
           freight_amount, freight_mode, pod_status, pod_date, sync_status
         )
         VALUES (
           $1, $2, $3,
           $4, $5, $5, $6, $6,
           $7, $7, $8, $8,
           $9, $10, $11, $12, $13,
           $14, $15, $16, $17, 'PENDING'
         )
         RETURNING *`,
        [
          tdId,
          shopId,
          purchaseId,
          td.transporter_name ? String(td.transporter_name).trim() : null,
          gcn,
          td.booking_id ? String(td.booking_id).trim() : null,
          veh,
          td.station ? String(td.station).trim() : null,
          td.pvt_marka ? String(td.pvt_marka).trim() : null,
          td.nag_packages ? parseInt(td.nag_packages, 10) : null,
          td.actual_weight !== undefined && td.actual_weight !== '' ? toNumber(td.actual_weight) : null,
          td.volumetric_weight !== undefined && td.volumetric_weight !== '' ? toNumber(td.volumetric_weight) : null,
          td.charged_weight !== undefined && td.charged_weight !== '' ? toNumber(td.charged_weight) : null,
          calc.freight_forwarding_charges,
          td.freight_mode === 'Paid' ? 'Paid' : 'To-Pay',
          podStat,
          td.pod_date || null,
        ]
      );
      createdTransport = tdRes.rows[0];
    }

    // Update daily_shop_summaries & initial payment/ledger safely if confirmed
    if (String(status).toUpperCase() !== 'DRAFT') {
      const tables = await getExistingTables(client, ['daily_shop_summaries', 'accounts', 'payments', 'ledger_entries']);
      if (tables.daily_shop_summaries) {
        await client.query(
          `INSERT INTO daily_shop_summaries (
             id, shop_id, firm_id, summary_date, total_purchases, total_gst, sync_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
           ON CONFLICT (shop_id, firm_id, summary_date)
           DO UPDATE SET
             total_purchases = daily_shop_summaries.total_purchases + EXCLUDED.total_purchases,
             total_gst = daily_shop_summaries.total_gst + EXCLUDED.total_gst,
             updated_at = NOW(),
             sync_status = 'PENDING'`,
          [crypto.randomUUID(), shopId, resolvedFirmId, invoiceDate, calc.grand_total, calc.gst_total]
        );
      }

      if (calc.paid_amount > 0 && tables.accounts && tables.payments) {
        const accRes = await client.query(
          `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 AND is_active = TRUE ORDER BY (account_type = 'CASH') DESC LIMIT 1`,
          [shopId, resolvedFirmId]
        );
        const accountId = accRes.rows[0]?.id;
        if (accountId) {
          const payId = crypto.randomUUID();
          await client.query(
            `INSERT INTO payments (
               id, shop_id, firm_id, account_id, party_type, supplier_id, purchase_id,
               payment_date, payment_mode, amount, reference_number, notes, created_by
             )
             VALUES ($1, $2, $3, $4, 'SUPPLIER', $5, $6, $7, 'CASH', $8, $9, 'Initial purchase payment', $10)`,
            [payId, shopId, resolvedFirmId, accountId, supplierId, purchaseId, invoiceDate, calc.paid_amount, internalPurNo, userId]
          );
          await client.query(
            `UPDATE accounts SET current_balance = current_balance - $1, updated_at = NOW() WHERE id = $2`,
            [calc.paid_amount, accountId]
          );
          if (tables.ledger_entries) {
            await client.query(
              `INSERT INTO ledger_entries (
                 id, shop_id, firm_id, account_id, entry_date, reference_type, reference_id,
                 debit_amount, credit_amount, description
               )
               VALUES ($1, $2, $3, $4, $5, 'PURCHASE_PAYMENT', $6, 0, $7, $8)`,
              [crypto.randomUUID(), shopId, resolvedFirmId, accountId, invoiceDate, purchaseId, calc.paid_amount, `Payment against ${internalPurNo}`]
            );
          }
        }
      }
    }

    // Cross-sync: record spare-part lines received under a cycle supplier purchase (idempotent)
    const syncedSpareMovements = [];
    const spareLines = Array.isArray(payload.spare_part_items) ? payload.spare_part_items : [];
    const syncRefKey = String(payload.idempotency_key || purchaseId).trim();
    for (let sIdx = 0; sIdx < spareLines.length; sIdx += 1) {
      const spLine = spareLines[sIdx] || {};
      const spId = spLine.spare_part_id;
      const spQty = Number(spLine.qty || 0);
      if (!spId || !Number.isInteger(spQty) || spQty <= 0) continue;
      const partRes = await client.query(
        `SELECT id, sku, unit_code, pack_qty FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [spId, shopId]
      );
      if (partRes.rows.length === 0) continue;
      const part = partRes.rows[0];
      const spUnit = String(spLine.unit_code || part.unit_code || 'PC').trim().toUpperCase();
      const addQty = spUnit === 'PR' && part.unit_code === 'PR' ? spQty * Number(part.pack_qty || 2) : spQty;
      const movUuid = `purchase:${syncRefKey}:${part.id}:${sIdx}`;
      const existingMov = await client.query(
        `SELECT id FROM spare_part_movements WHERE movement_uuid = $1 LIMIT 1`,
        [movUuid]
      );
      if (existingMov.rows.length > 0) continue;

      const spHsn = spLine.hsn_code ? String(spLine.hsn_code).trim() : '';
      const spGst = spLine.gst_rate !== undefined && spLine.gst_rate !== '' ? Math.max(0, Number(spLine.gst_rate)) : 0;
      const spRate = spLine.purchase_price !== undefined ? Math.max(0, Number(spLine.purchase_price)) : 0;
      const normRate =
        spRate <= 0 ? 0 : part.unit_code === 'PR' && spUnit !== 'PR' ? spRate * Number(part.pack_qty || 2) : spRate;

      await client.query(
        `UPDATE spare_parts
         SET stock_qty = stock_qty + $1,
             purchase_price = CASE WHEN $2 > 0 THEN $2 ELSE purchase_price END,
             hsn_code = COALESCE(NULLIF($3, ''), hsn_code),
             gst_rate = CASE WHEN $4 > 0 THEN $4 ELSE gst_rate END,
             supplier_id = COALESCE(supplier_id, $5::uuid),
             firm_id = COALESCE(firm_id, $6::uuid),
             updated_at = NOW()
         WHERE id = $7 AND shop_id = $8`,
        [addQty, normRate, spHsn, spGst, supplierId, resolvedFirmId, part.id, shopId]
      );

      const movIns = await client.query(
        `INSERT INTO spare_part_movements (
           id, movement_uuid, shop_id, firm_id, spare_part_id, delta_qty,
           movement_type, reason, source_reference, actor_role
         ) VALUES ($1,$2,$3,$4,$5,$6,'PURCHASE_IN',$7,$8,$9)
         ON CONFLICT (movement_uuid) DO NOTHING
         RETURNING id, movement_uuid, delta_qty, source_reference`,
        [
          crypto.randomUUID(),
          movUuid,
          shopId,
          resolvedFirmId,
          part.id,
          addQty,
          `Cycle Purchase ${internalPurNo}`,
          internalPurNo,
          access.isOwner ? 'OWNER' : 'EMPLOYEE',
        ]
      );
      if (movIns.rows[0]) syncedSpareMovements.push(movIns.rows[0]);
    }

    const fullPayload = {
      ...createdPurchase,
      items: insertedItems,
      transport: createdTransport,
      units: insertedUnits,
      synced_spare_movements: syncedSpareMovements,
    };

    await enqueueSync(client, {
      shopId,
      entityType: 'purchases',
      entityId: purchaseId,
      operation: 'INSERT',
      payload: fullPayload,
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'PURCHASES',
      actionType: 'CREATE',
      recordId: purchaseId,
      newValue: fullPayload,
      ipAddress,
      deviceId,
    });

    const canSeePrice = access.canViewPurchasePrice || access.isOwner;
    return maskPurchaseRow(fullPayload, canSeePrice);
  });
}

async function updatePurchase({ shopId, userId, purchaseId, payload, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canEdit = access.isOwner || access.permissions?.purchases?.edit === true;
    if (!canEdit) {
      const err = new Error('Forbidden: you do not have permission to edit purchase bills');
      err.statusCode = 403;
      throw err;
    }

    const prevRes = await client.query(
      `SELECT * FROM purchases WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [purchaseId, shopId]
    );
    if (prevRes.rows.length === 0) return null;
    const prev = prevRes.rows[0];

    const shopRes = await client.query(`SELECT state FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
    const shopState = shopRes.rows[0]?.state || 'Maharashtra';
    const placeOfSupply = String(payload.place_of_supply || prev.place_of_supply || shopState).trim();

    let updatedRow;
    if (Array.isArray(payload.items) && payload.items.length > 0) {
      const calc = validateAndComputePurchaseTotals({
        items: payload.items,
        shopState,
        placeOfSupply,
        discountAmount: payload.discount_amount ?? prev.discount_amount,
        freightCharges: payload.freight_forwarding_charges ?? prev.freight_forwarding_charges,
        roundOff: payload.round_off ?? prev.round_off,
        paidAmount: payload.paid_amount ?? prev.paid_amount,
        autoGenerateQuantity: false,
      });

      const updRes = await client.query(
        `UPDATE purchases
         SET supplier_invoice_no = COALESCE($1, supplier_invoice_no),
             invoice_number = COALESCE($1, invoice_number),
             invoice_date = COALESCE($2, invoice_date),
             purchase_date = COALESCE($2, purchase_date),
             place_of_supply = $3,
             reverse_charge = COALESCE($4, reverse_charge),
             irn = $5,
             ack_no = $6,
             ack_date = $7,
             eway_bill_no = $8,
             subtotal = $9,
             discount_amount = $10,
             freight_forwarding_charges = $11,
             transport_total = $11,
             taxable_amount = $12,
             cgst_amount = $13,
             sgst_amount = $14,
             igst_amount = $15,
             gst_total = $16,
             round_off = $17,
             grand_total = $18,
             total_amount = $18,
             payment_terms = COALESCE($19, payment_terms),
             paid_amount = $20,
             balance_amount = $21,
             payment_status = $22,
             status = COALESCE($23, status),
             notes = $24,
             updated_at = NOW(),
             sync_status = 'PENDING'
         WHERE id = $25 AND shop_id = $26
         RETURNING *`,
        [
          payload.supplier_invoice_no ? String(payload.supplier_invoice_no).trim() : null,
          payload.invoice_date || null,
          placeOfSupply,
          typeof payload.reverse_charge === 'boolean' ? payload.reverse_charge : null,
          payload.irn !== undefined ? payload.irn || null : prev.irn,
          payload.ack_no !== undefined ? payload.ack_no || null : prev.ack_no,
          payload.ack_date !== undefined ? payload.ack_date || null : prev.ack_date,
          payload.eway_bill_no !== undefined ? payload.eway_bill_no || null : prev.eway_bill_no,
          calc.subtotal,
          calc.discount_amount,
          calc.freight_forwarding_charges,
          calc.taxable_amount,
          calc.cgst_amount,
          calc.sgst_amount,
          calc.igst_amount,
          calc.gst_total,
          calc.round_off,
          calc.grand_total,
          payload.payment_terms || null,
          calc.paid_amount,
          calc.balance_amount,
          calc.payment_status,
          payload.status || null,
          payload.notes !== undefined ? payload.notes || null : prev.notes,
          purchaseId,
          shopId,
        ]
      );
      updatedRow = updRes.rows[0];

      // Replace line items safely only if no cycle_units are linked to old purchase_items
      const linkedUnits = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1 AND purchase_id = $2`,
        [shopId, purchaseId]
      );
      if ((linkedUnits.rows[0]?.cnt || 0) === 0) {
        await client.query(`DELETE FROM purchase_items WHERE purchase_id = $1 AND shop_id = $2`, [purchaseId, shopId]);
        for (const item of calc.computedItems) {
          await client.query(
            `INSERT INTO purchase_items (
               id, shop_id, purchase_id, variant_id, hsn_code, unit_uqc,
               quantity, invoiced_qty, received_qty,
               list_price, discount_percent, purchase_rate, unit_price,
               gst_rate, gst_amount, line_total, total_amount, sync_status
             )
             VALUES ($1, $2, $3, $4, $5, 'PCS', $6, $7, $8, $9, $10, $11, $11, $12, $13, $14, $14, 'PENDING')`,
            [
              crypto.randomUUID(),
              shopId,
              purchaseId,
              item.variant_id,
              item.hsn_code,
              Math.max(item.invoiced_qty, 1),
              item.invoiced_qty,
              item.received_qty,
              item.list_price,
              item.discount_percent,
              item.purchase_rate,
              item.gst_rate,
              item.gst_amount,
              item.line_total,
            ]
          );
        }
      }
    } else {
      const updRes = await client.query(
        `UPDATE purchases
         SET eway_bill_no = COALESCE($1, eway_bill_no),
             irn = COALESCE($2, irn),
             ack_no = COALESCE($3, ack_no),
             notes = COALESCE($4, notes),
             status = COALESCE($5, status),
             updated_at = NOW(),
             sync_status = 'PENDING'
         WHERE id = $6 AND shop_id = $7
         RETURNING *`,
        [
          payload.eway_bill_no !== undefined ? payload.eway_bill_no : null,
          payload.irn !== undefined ? payload.irn : null,
          payload.ack_no !== undefined ? payload.ack_no : null,
          payload.notes !== undefined ? payload.notes : null,
          payload.status || null,
          purchaseId,
          shopId,
        ]
      );
      updatedRow = updRes.rows[0];
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'purchases',
      entityId: purchaseId,
      operation: 'UPDATE',
      payload: updatedRow,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'PURCHASES',
      actionType: 'UPDATE',
      recordId: purchaseId,
      oldValue: prev,
      newValue: updatedRow,
      ipAddress,
      deviceId,
    });

    const canSeePrice = access.canViewPurchasePrice || access.isOwner;
    return maskPurchaseRow(updatedRow, canSeePrice);
  });
}

async function updatePodStatus({ shopId, userId, purchaseId, podStatus, podDate = null, ipAddress, deviceId }) {
  const cleanPod = String(podStatus || '').trim().toUpperCase();
  if (!['PENDING', 'RECEIVED', 'DISPUTED'].includes(cleanPod)) {
    const err = new Error('pod_status must be PENDING, RECEIVED, or DISPUTED');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const pRes = await client.query(
      `SELECT id FROM purchases WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [purchaseId, shopId]
    );
    if (pRes.rows.length === 0) return null;

    const existingTd = await client.query(
      `SELECT * FROM transport_details WHERE purchase_id = $1 AND shop_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [purchaseId, shopId]
    );

    const effectiveDate = podDate || (cleanPod === 'RECEIVED' ? new Date().toISOString().slice(0, 10) : null);
    let updatedTd;
    let prevTd = existingTd.rows[0] || null;

    if (existingTd.rows.length > 0) {
      const updRes = await client.query(
        `UPDATE transport_details
         SET pod_status = $1, pod_date = $2, updated_at = NOW(), sync_status = 'PENDING'
         WHERE id = $3 AND shop_id = $4
         RETURNING *`,
        [cleanPod, effectiveDate, existingTd.rows[0].id, shopId]
      );
      updatedTd = updRes.rows[0];
    } else {
      const insRes = await client.query(
        `INSERT INTO transport_details (id, shop_id, purchase_id, pod_status, pod_date, sync_status)
         VALUES ($1, $2, $3, $4, $5, 'PENDING')
         RETURNING *`,
        [crypto.randomUUID(), shopId, purchaseId, cleanPod, effectiveDate]
      );
      updatedTd = insRes.rows[0];
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'transport_details',
      entityId: updatedTd.id,
      operation: prevTd ? 'UPDATE' : 'INSERT',
      payload: updatedTd,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'PURCHASES',
      actionType: 'UPDATE_POD',
      recordId: purchaseId,
      oldValue: prevTd ? { pod_status: prevTd.pod_status, pod_date: prevTd.pod_date } : null,
      newValue: { pod_status: updatedTd.pod_status, pod_date: updatedTd.pod_date },
      ipAddress,
      deviceId,
    });

    return updatedTd;
  });
}

async function createPurchaseReturn({ shopId, userId, purchaseId, payload, ipAddress, deviceId }) {
  const cycleUnitId = payload.cycle_unit_id;
  const reason = String(payload.reason || '').trim();
  const returnDate = String(payload.return_date || new Date().toISOString().slice(0, 10)).trim();

  if (!cycleUnitId || !reason) {
    const err = new Error('cycle_unit_id and reason are required');
    err.statusCode = 400;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);

    const purRes = await client.query(
      `SELECT * FROM purchases WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [purchaseId, shopId]
    );
    if (purRes.rows.length === 0) return null;
    const purchase = purRes.rows[0];

    const unitRes = await client.query(
      `SELECT * FROM cycle_units WHERE id = $1 AND purchase_id = $2 AND shop_id = $3 FOR UPDATE`,
      [cycleUnitId, purchaseId, shopId]
    );
    if (unitRes.rows.length === 0) {
      const err = new Error('Cycle unit not found for this purchase');
      err.statusCode = 404;
      throw err;
    }
    const unit = unitRes.rows[0];
    if (unit.status !== 'AVAILABLE') {
      const err = new Error(`Cannot return cycle unit ${unit.frame_number}; current status is ${unit.status}`);
      err.statusCode = 409;
      throw err;
    }

    const returnAmount =
      payload.return_amount !== undefined && payload.return_amount !== ''
        ? Math.max(0, toNumber(payload.return_amount))
        : toNumber(unit.purchase_price + unit.gst_amount);

    const creditNoteNo =
      payload.credit_note_no && String(payload.credit_note_no).trim()
        ? String(payload.credit_note_no).trim()
        : `CN-${returnDate.replace(/-/g, '')}-${String(Math.floor(100 + Math.random() * 900))}`;

    const returnId = crypto.randomUUID();
    const retRes = await client.query(
      `INSERT INTO purchase_returns (
         id, shop_id, purchase_id, supplier_id, cycle_unit_id,
         return_date, reason, return_amount, credit_note_no, status, created_by, sync_status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'COMPLETED', $10, 'PENDING')
       RETURNING *`,
      [
        returnId,
        shopId,
        purchaseId,
        purchase.supplier_id,
        cycleUnitId,
        returnDate,
        reason,
        returnAmount,
        creditNoteNo,
        userId,
      ]
    );
    const createdReturn = retRes.rows[0];

    await client.query(
      `UPDATE cycle_units SET status = 'RETURNED', updated_at = NOW(), sync_status = 'PENDING' WHERE id = $1 AND shop_id = $2`,
      [cycleUnitId, shopId]
    );

    // Check remaining AVAILABLE units on this purchase to set Partially Returned vs Returned
    const remRes = await client.query(
      `SELECT COUNT(*) FILTER (WHERE status = 'AVAILABLE')::int AS avail_cnt,
              COUNT(*)::int AS total_cnt
       FROM cycle_units
       WHERE purchase_id = $1 AND shop_id = $2`,
      [purchaseId, shopId]
    );
    const availCnt = remRes.rows[0]?.avail_cnt || 0;
    const totalCnt = remRes.rows[0]?.total_cnt || 0;
    const nextPurchaseStatus = totalCnt > 0 && availCnt === 0 ? 'Returned' : 'Partially Returned';
    const nextBalance = toNumber(Math.max(0, toNumber(purchase.balance_amount) - returnAmount));

    const updPurRes = await client.query(
      `UPDATE purchases
       SET balance_amount = $1,
           status = $2,
           payment_status = CASE WHEN $1 = 0 THEN 'PAID' ELSE payment_status END,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $3 AND shop_id = $4
       RETURNING *`,
      [nextBalance, nextPurchaseStatus, purchaseId, shopId]
    );

    await enqueueSync(client, {
      shopId,
      entityType: 'purchase_returns',
      entityId: returnId,
      operation: 'INSERT',
      payload: createdReturn,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'PURCHASES',
      actionType: 'PURCHASE_RETURN',
      recordId: purchaseId,
      oldValue: { unit_status: unit.status, balance_amount: purchase.balance_amount, status: purchase.status },
      newValue: { return: createdReturn, unit_status: 'RETURNED', balance_amount: nextBalance, status: nextPurchaseStatus },
      ipAddress,
      deviceId,
    });

    const canSeePrice = access.canViewPurchasePrice || access.isOwner;
    return {
      purchase_return: canSeePrice ? createdReturn : { ...createdReturn, return_amount: null, total_amount: null },
      purchase: maskPurchaseRow(updPurRes.rows[0], canSeePrice),
    };
  });
}

async function listPurchaseReturns({ shopId, userId, supplierId = '', from = '', to = '' }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const canSeePrice = access.canViewPurchasePrice || access.isOwner;

    const conditions = ['pr.shop_id = $1'];
    const params = [shopId];

    if (supplierId) {
      params.push(supplierId);
      conditions.push(`pr.supplier_id = $${params.length}`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`pr.return_date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`pr.return_date <= $${params.length}::date`);
    }

    const res = await client.query(
      `SELECT pr.*,
              p.internal_pur_no,
              COALESCE(p.supplier_invoice_no, p.invoice_number) AS supplier_invoice_no,
              COALESCE(s.supplier_name, s.name) AS supplier_name,
              cu.frame_number,
              cm.name AS model_name,
              COALESCE(cv.sku_code, cv.sku) AS sku
       FROM purchase_returns pr
       JOIN purchases p ON p.id = pr.purchase_id
       JOIN suppliers s ON s.id = pr.supplier_id
       JOIN cycle_units cu ON cu.id = pr.cycle_unit_id
       JOIN cycle_variants cv ON cv.id = cu.variant_id
       JOIN cycle_models cm ON cm.id = cv.model_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY pr.return_date DESC, pr.created_at DESC
       LIMIT 100`,
      params
    );

    return {
      returns: res.rows.map((r) =>
        canSeePrice ? r : { ...r, return_amount: null, total_amount: null, price_restricted: true }
      ),
      price_restricted: !canSeePrice,
    };
  });
}

module.exports = {
  getNextPurchaseNumber,
  listPurchases,
  getPurchaseById,
  createPurchase,
  updatePurchase,
  updatePodStatus,
  createPurchaseReturn,
  listPurchaseReturns,
  validateAndComputePurchaseTotals,
};
