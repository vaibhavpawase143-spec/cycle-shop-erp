const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const VALID_UNITS = new Set(['PC', 'PR', 'ST', 'UNIT']);
const VALID_GST_MODES = new Set(['REGULAR', 'COMPOSITION', 'NON_GST']);

function makeError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isOwnerRole(role) {
  return String(role || '').toUpperCase() === 'OWNER';
}

function sanitizeGrn(grn, role) {
  const base = {
    id: grn.id,
    shop_id: grn.shop_id,
    supplier_id: grn.supplier_id,
    supplier_name: grn.supplier_name || undefined,
    grn_no: grn.grn_no,
    invoice_number: grn.invoice_number,
    invoice_date: grn.invoice_date,
    received_date: grn.received_date,
    gst_mode: grn.gst_mode,
    payment_status: grn.payment_status,
    status: grn.status,
    idempotency_key: grn.idempotency_key,
    notes: grn.notes || null,
    created_at: grn.created_at,
    updated_at: grn.updated_at,
  };
  if (isOwnerRole(role)) {
    base.subtotal = Number(grn.subtotal || 0);
    base.gst_total = Number(grn.gst_total || 0);
    base.freight_total = Number(grn.freight_total || 0);
    base.total_amount = Number(grn.total_amount || 0);
    base.paid_amount = Number(grn.paid_amount || 0);
  }
  return base;
}

function sanitizeGrnItem(item, role) {
  const base = {
    id: item.id,
    grn_id: item.grn_id,
    spare_part_id: item.spare_part_id,
    sku: item.sku || undefined,
    name: item.name || undefined,
    unit_code: item.unit_code,
    qty: Number(item.qty),
    free_qty: Number(item.free_qty || 0),
    gst_rate: Number(item.gst_rate || 0),
    hsn_code: item.hsn_code || null,
  };
  if (isOwnerRole(role)) {
    base.purchase_price = Number(item.purchase_price || 0);
    base.discount_amount = Number(item.discount_amount || 0);
    base.gst_amount = Number(item.gst_amount || 0);
    base.line_total = Number(item.line_total || 0);
  }
  return base;
}

async function createGrn({ shopId, firmId = null, userId, role, payload }) {
  const supplierId = payload?.supplier_id;
  const invoiceNumber = String(payload?.invoice_number || '').trim();
  const idempotencyKey = String(payload?.idempotency_key || '').trim();
  const gstMode = String(payload?.gst_mode || 'REGULAR').trim().toUpperCase();
  const freightTotal = Number(payload?.freight_total ?? 0);
  const paidAmount = Number(payload?.paid_amount ?? 0);
  const items = Array.isArray(payload?.items) ? payload.items : [];

  if (!supplierId || !invoiceNumber || !idempotencyKey || items.length === 0) {
    throw makeError('supplier_id, invoice_number, idempotency_key, and items are required', 400);
  }
  if (!VALID_GST_MODES.has(gstMode)) {
    throw makeError('gst_mode must be REGULAR, COMPOSITION, or NON_GST', 400);
  }
  if (!Number.isFinite(freightTotal) || freightTotal < 0 || !Number.isFinite(paidAmount) || paidAmount < 0) {
    throw makeError('freight_total and paid_amount must be non-negative', 400);
  }

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i] || {};
    const qty = Number(it.qty);
    const freeQty = Number(it.free_qty ?? 0);
    const purchasePrice = Number(it.purchase_price ?? 0);
    const discountAmount = Number(it.discount_amount ?? 0);
    const gstRate = Number(it.gst_rate ?? 0);
    const unitCode = String(it.unit_code || 'PC').trim().toUpperCase();

    if (!it.spare_part_id || !Number.isInteger(qty) || qty <= 0) {
      throw makeError(`Item ${i + 1}: valid spare_part_id and positive integer qty are required`, 400);
    }
    if (!Number.isInteger(freeQty) || freeQty < 0) {
      throw makeError(`Item ${i + 1}: free_qty must be a non-negative integer`, 400);
    }
    if (!VALID_UNITS.has(unitCode)) {
      throw makeError(`Item ${i + 1}: unit_code must be PC, PR, ST, or UNIT`, 400);
    }
    if (
      !Number.isFinite(purchasePrice) || purchasePrice < 0 ||
      !Number.isFinite(discountAmount) || discountAmount < 0 ||
      !Number.isFinite(gstRate) || gstRate < 0
    ) {
      throw makeError(`Item ${i + 1}: purchase_price, discount_amount, and gst_rate must be non-negative`, 400);
    }
  }

  return withShopRls(shopId, async (client) => {
    const replayRes = await client.query(
      `SELECT g.*, s.name AS supplier_name
       FROM spare_part_grns g
       LEFT JOIN suppliers s ON s.id = g.supplier_id
       WHERE g.shop_id = $1 AND g.idempotency_key = $2
       LIMIT 1`,
      [shopId, idempotencyKey]
    );
    if (replayRes.rows.length > 0) {
      const existing = replayRes.rows[0];
      const existingItems = await client.query(
        `SELECT gi.*, sp.sku, sp.name
         FROM spare_part_grn_items gi
         JOIN spare_parts sp ON sp.id = gi.spare_part_id
         WHERE gi.grn_id = $1 AND gi.shop_id = $2`,
        [existing.id, shopId]
      );
      return {
        idempotent_replay: true,
        grn: sanitizeGrn(existing, role),
        items: existingItems.rows.map((r) => sanitizeGrnItem(r, role)),
      };
    }

    const supRes = await client.query(
      `SELECT id, name, supply_scope FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (supRes.rows.length === 0) {
      throw makeError('Supplier not found for this shop', 404);
    }
    const supplier = supRes.rows[0];
    if (!['SPARE_PARTS', 'BOTH'].includes(String(supplier.supply_scope || 'CYCLE').toUpperCase())) {
      throw makeError('Supplier is not enabled for SPARE_PARTS GRN', 400);
    }

    let subtotal = 0;
    let gstTotal = 0;
    const preparedItems = [];

    for (const it of items) {
      const partRes = await client.query(
        `SELECT id, sku, name, unit_code, pack_qty FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [it.spare_part_id, shopId]
      );
      if (partRes.rows.length === 0) {
        throw makeError('Spare part not found for this shop', 404);
      }
      const part = partRes.rows[0];
      const qty = Number(it.qty);
      const freeQty = Number(it.free_qty ?? 0);
      const unitCode = String(it.unit_code || part.unit_code || 'PC').trim().toUpperCase();
      const purchasePrice = Number(it.purchase_price ?? 0);
      const discountAmount = Number(it.discount_amount ?? 0);
      const gstRate = gstMode === 'NON_GST' ? 0 : Number(it.gst_rate ?? 0);

      const baseTaxable = Math.max(0, Number((qty * purchasePrice - discountAmount).toFixed(2)));
      const gstAmount = Number(((baseTaxable * gstRate) / 100).toFixed(2));
      const lineTotal = Number((baseTaxable + gstAmount).toFixed(2));
      subtotal = Number((subtotal + baseTaxable).toFixed(2));
      gstTotal = Number((gstTotal + gstAmount).toFixed(2));

      const addBaseQty =
        unitCode === 'PR' && part.unit_code === 'PR'
          ? (qty + freeQty) * Number(part.pack_qty || 2)
          : unitCode === 'PR'
            ? (qty + freeQty) * 2
            : qty + freeQty;

      // Normalize purchase_price to the master part's unit_code so receiving a PR item in PC
      // (or vice versa) never halves or doubles the stored unit purchase_price.
      const packQty = Number(part.pack_qty || 2);
      const normalizedPurchasePrice =
        purchasePrice <= 0
          ? 0
          : part.unit_code === 'PR' && unitCode !== 'PR'
            ? Number((purchasePrice * packQty).toFixed(2))
            : part.unit_code !== 'PR' && unitCode === 'PR'
              ? Number((purchasePrice / 2).toFixed(2))
              : purchasePrice;

      await client.query(
        `UPDATE spare_parts
         SET stock_qty = stock_qty + $1,
             purchase_price = CASE WHEN $2 > 0 THEN $2 ELSE purchase_price END,
             hsn_code = COALESCE(NULLIF($5, ''), hsn_code),
             gst_rate = CASE WHEN $6 > 0 THEN $6 ELSE gst_rate END,
             supplier_id = COALESCE(supplier_id, $7::uuid),
             updated_at = NOW()
         WHERE id = $3 AND shop_id = $4`,
        [
          addBaseQty,
          normalizedPurchasePrice,
          part.id,
          shopId,
          it.hsn_code ? String(it.hsn_code).trim() : '',
          gstRate,
          supplierId || null,
        ]
      );

      await client.query(
        `INSERT INTO spare_part_movements (
           id, movement_uuid, shop_id, firm_id, spare_part_id, delta_qty, movement_type, reason, source_reference, actor_role
         ) VALUES ($1,$2,$3,$4,$5,$6,'PURCHASE_IN',$7,$8,$9)`,
        [
          crypto.randomUUID(),
          `grn:${idempotencyKey}:${part.id}:${preparedItems.length}`,
          shopId,
          firmId || null,
          part.id,
          addBaseQty,
          `GRN ${invoiceNumber}`,
          invoiceNumber,
          String(role || 'OWNER').toUpperCase(),
        ]
      );

      preparedItems.push({
        id: crypto.randomUUID(),
        spare_part_id: part.id,
        sku: part.sku,
        name: part.name,
        unit_code: unitCode,
        qty,
        free_qty: freeQty,
        purchase_price: purchasePrice,
        discount_amount: discountAmount,
        gst_rate: gstRate,
        gst_amount: gstAmount,
        line_total: lineTotal,
        hsn_code: it.hsn_code ? String(it.hsn_code).trim() : null,
      });
    }

    const totalAmount = Number((subtotal + gstTotal + freightTotal).toFixed(2));
    const paymentStatus =
      paidAmount <= 0 ? 'UNPAID' : paidAmount >= totalAmount ? 'PAID' : 'PARTIAL';
    const grnId = crypto.randomUUID();
    const grnNo = String(payload?.grn_no || '').trim() || `SPGRN-${Date.now().toString().slice(-6)}-${grnId.slice(0, 4).toUpperCase()}`;

    const grnIns = await client.query(
      `INSERT INTO spare_part_grns (
         id, shop_id, firm_id, supplier_id, grn_no, invoice_number, invoice_date, received_date,
         gst_mode, subtotal, gst_total, freight_total, total_amount, paid_amount,
         payment_status, status, idempotency_key, notes, created_by
       ) VALUES ($1,$2,$18,$3,$4,$5,COALESCE($6::date,CURRENT_DATE),COALESCE($7::date,CURRENT_DATE),$8,$9,$10,$11,$12,$13,$14,'POSTED',$15,$16,$17)
       RETURNING *`,
      [
        grnId,
        shopId,
        supplierId,
        grnNo,
        invoiceNumber,
        payload?.invoice_date || null,
        payload?.received_date || null,
        gstMode,
        subtotal,
        gstTotal,
        freightTotal,
        totalAmount,
        paidAmount,
        paymentStatus,
        idempotencyKey,
        payload?.notes ? String(payload.notes).trim() : null,
        userId || null,
        firmId || null,
      ]
    );

    for (const item of preparedItems) {
      await client.query(
        `INSERT INTO spare_part_grn_items (
           id, shop_id, grn_id, spare_part_id, unit_code, qty, free_qty,
           purchase_price, discount_amount, gst_rate, gst_amount, line_total, hsn_code
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          item.id,
          shopId,
          grnId,
          item.spare_part_id,
          item.unit_code,
          item.qty,
          item.free_qty,
          item.purchase_price,
          item.discount_amount,
          item.gst_rate,
          item.gst_amount,
          item.line_total,
          item.hsn_code,
        ]
      );
    }

    return {
      idempotent_replay: false,
      grn: sanitizeGrn({ ...grnIns.rows[0], supplier_name: supplier.name }, role),
      items: preparedItems.map((r) => sanitizeGrnItem(r, role)),
    };
  });
}

async function listGrns({ shopId, firmId = null, role }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT g.*, s.name AS supplier_name
       FROM spare_part_grns g
       LEFT JOIN suppliers s ON s.id = g.supplier_id
       WHERE g.shop_id = $1
         AND ($2::uuid IS NULL OR g.firm_id = $2::uuid OR g.firm_id IS NULL)
       ORDER BY g.received_date DESC, g.created_at DESC
       LIMIT 100`,
      [shopId, firmId]
    );
    return res.rows.map((r) => sanitizeGrn(r, role));
  });
}

async function getGrnById({ shopId, grnId, role }) {
  return withShopRls(shopId, async (client) => {
    const gRes = await client.query(
      `SELECT g.*, s.name AS supplier_name
       FROM spare_part_grns g
       LEFT JOIN suppliers s ON s.id = g.supplier_id
       WHERE g.id = $1 AND g.shop_id = $2
       LIMIT 1`,
      [grnId, shopId]
    );
    if (gRes.rows.length === 0) return null;

    const iRes = await client.query(
      `SELECT gi.*, sp.sku, sp.name
       FROM spare_part_grn_items gi
       JOIN spare_parts sp ON sp.id = gi.spare_part_id
       WHERE gi.grn_id = $1 AND gi.shop_id = $2
       ORDER BY gi.created_at ASC`,
      [grnId, shopId]
    );
    return {
      grn: sanitizeGrn(gRes.rows[0], role),
      items: iRes.rows.map((r) => sanitizeGrnItem(r, role)),
    };
  });
}

module.exports = {
  createGrn,
  listGrns,
  getGrnById,
};
