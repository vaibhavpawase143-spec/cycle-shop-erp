const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const VALID_UNITS = new Set(['PC', 'PR', 'ST', 'UNIT']);

function makeError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isOwnerRole(role) {
  return String(role || '').toUpperCase() === 'OWNER';
}

function sanitizeSparePart(row, role) {
  const selling = Number(row.selling_price || 0);
  const base = {
    id: row.id,
    shop_id: row.shop_id,
    sku: row.sku,
    name: row.name,
    alias: row.alias || null,
    unit_code: row.unit_code,
    pack_qty: Number(row.pack_qty || 1),
    allow_pair_split: Boolean(row.allow_pair_split),
    pair_split_mode: row.pair_split_mode || 'HALF_RATE',
    track_serial: Boolean(row.track_serial),
    has_warranty: Boolean(row.has_warranty),
    warranty_months: Number(row.warranty_months || 0),
    selling_price: selling,
    mrp: Number(row.mrp || 0),
    gst_rate: Number(row.gst_rate || 0),
    hsn_code: row.hsn_code || null,
    category: row.category || null,
    reorder_level: Number(row.reorder_level || 0),
    supplier_id: row.supplier_id || null,
    supplier_name: row.supplier_name || null,
    firm_id: row.firm_id || null,
    stock_qty: Number(row.stock_qty || 0),
    active: Boolean(row.active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (isOwnerRole(role)) {
    const purchase = Number(row.purchase_price || 0);
    base.purchase_price = purchase;
    base.cost_snapshot = purchase;
    base.margin = Number((selling - purchase).toFixed(2));
  }
  return base;
}

async function listSpareParts({ shopId, firmId = null, role, search }) {
  return withShopRls(shopId, async (client) => {
    const q = String(search || '').trim();
    const res = await client.query(
      `SELECT sp.*, sup.name AS supplier_name
       FROM spare_parts sp
       LEFT JOIN suppliers sup ON sup.id = sp.supplier_id
       WHERE sp.shop_id = $1 AND sp.active = TRUE
         AND ($4::uuid IS NULL OR sp.firm_id = $4::uuid OR sp.firm_id IS NULL)
         AND ($2 = '' OR sp.sku ILIKE $3 OR sp.name ILIKE $3 OR COALESCE(sp.alias, '') ILIKE $3 OR COALESCE(sp.hsn_code, '') ILIKE $3 OR COALESCE(sup.name, '') ILIKE $3)
       ORDER BY sp.name ASC`,
      [shopId, q, `%${q}%`, firmId || null]
    );
    return res.rows.map((r) => sanitizeSparePart(r, role));
  });
}

async function createSparePart({ shopId, firmId = null, role, payload }) {
  const sku = String(payload?.sku || '').trim();
  const name = String(payload?.name || '').trim();
  const unitCode = String(payload?.unit_code || 'PC').trim().toUpperCase();
  if (!sku || !name) throw makeError('sku and name are required', 400);
  if (!VALID_UNITS.has(unitCode)) throw makeError('unit_code must be PC, PR, ST, or UNIT', 400);

  const packQty = unitCode === 'PR' ? 2 : 1;
  const allowPairSplit = unitCode === 'PR' ? Boolean(payload?.allow_pair_split) : false;
  const purchasePrice = Number(payload?.purchase_price ?? 0);
  const sellingPrice = Number(payload?.selling_price ?? 0);
  const mrp = Number(payload?.mrp ?? 0);
  const gstRate = Number(payload?.gst_rate ?? 0);
  const reorderLevel = Number(payload?.reorder_level ?? 0);
  const stockQty = Number(payload?.stock_qty ?? 0);
  if (
    purchasePrice < 0 ||
    sellingPrice < 0 ||
    mrp < 0 ||
    gstRate < 0 ||
    reorderLevel < 0 ||
    !Number.isInteger(reorderLevel) ||
    stockQty < 0 ||
    !Number.isInteger(stockQty)
  ) {
    throw makeError('Prices, gst_rate, reorder_level, and integer stock_qty must be non-negative', 400);
  }

  return withShopRls(shopId, async (client) => {
    const supplierId = payload?.supplier_id ? String(payload.supplier_id).trim() : null;
    if (supplierId) {
      const supCheck = await client.query(
        `SELECT id FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [supplierId, shopId]
      );
      if (supCheck.rows.length === 0) throw makeError('Selected supplier not found for this shop', 404);
    }

    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO spare_parts (
         id, shop_id, firm_id, supplier_id, sku, name, alias, unit_code, pack_qty, allow_pair_split,
         pair_split_mode, track_serial, has_warranty, warranty_months,
         purchase_price, selling_price, mrp, gst_rate, hsn_code, category, reorder_level, stock_qty
       ) VALUES ($1,$2,$21,$22,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       RETURNING *`,
      [
        id,
        shopId,
        sku,
        name,
        payload?.alias ? String(payload.alias).trim() : null,
        unitCode,
        packQty,
        allowPairSplit,
        String(payload?.pair_split_mode || 'HALF_RATE'),
        Boolean(payload?.track_serial),
        Boolean(payload?.has_warranty),
        Math.max(0, Number.parseInt(payload?.warranty_months || 0, 10) || 0),
        purchasePrice,
        sellingPrice,
        mrp,
        gstRate,
        payload?.hsn_code ? String(payload.hsn_code).trim() : null,
        payload?.category ? String(payload.category).trim() : null,
        reorderLevel,
        stockQty,
        firmId || null,
        supplierId || null,
      ]
    );
    return sanitizeSparePart(res.rows[0], role);
  });
}

async function updateSparePart({ shopId, role, sparePartId, payload }) {
  return withShopRls(shopId, async (client) => {
    const existingRes = await client.query(
      `SELECT * FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [sparePartId, shopId]
    );
    if (existingRes.rows.length === 0) throw makeError('Spare part not found', 404);
    const prev = existingRes.rows[0];

    const name = payload?.name !== undefined ? String(payload.name || '').trim() : prev.name;
    if (!name) throw makeError('name cannot be empty', 400);

    const unitCode =
      payload?.unit_code !== undefined
        ? String(payload.unit_code || '').trim().toUpperCase()
        : prev.unit_code;
    if (!VALID_UNITS.has(unitCode)) {
      throw makeError('unit_code must be PC, PR, ST, or UNIT', 400);
    }

    const packQty = unitCode === 'PR' ? 2 : 1;
    const allowPairSplit =
      unitCode === 'PR'
        ? payload?.allow_pair_split !== undefined
          ? Boolean(payload.allow_pair_split)
          : Boolean(prev.allow_pair_split)
        : false;

    const purchasePrice =
      payload?.purchase_price !== undefined ? Number(payload.purchase_price) : Number(prev.purchase_price || 0);
    const sellingPrice =
      payload?.selling_price !== undefined ? Number(payload.selling_price) : Number(prev.selling_price || 0);
    const mrp = payload?.mrp !== undefined ? Number(payload.mrp) : Number(prev.mrp || 0);
    const gstRate = payload?.gst_rate !== undefined ? Number(payload.gst_rate) : Number(prev.gst_rate || 0);
    const reorderLevel =
      payload?.reorder_level !== undefined ? Number(payload.reorder_level) : Number(prev.reorder_level || 0);

    if (
      !Number.isFinite(purchasePrice) || purchasePrice < 0 ||
      !Number.isFinite(sellingPrice) || sellingPrice < 0 ||
      !Number.isFinite(mrp) || mrp < 0 ||
      !Number.isFinite(gstRate) || gstRate < 0 ||
      !Number.isInteger(reorderLevel) || reorderLevel < 0
    ) {
      throw makeError('Prices, gst_rate, and integer reorder_level must be non-negative', 400);
    }

    const alias =
      payload?.alias !== undefined ? (payload.alias ? String(payload.alias).trim() : null) : prev.alias;
    const hsnCode =
      payload?.hsn_code !== undefined ? (payload.hsn_code ? String(payload.hsn_code).trim() : null) : prev.hsn_code;
    const category =
      payload?.category !== undefined ? (payload.category ? String(payload.category).trim() : null) : prev.category;
    const supplierId =
      payload?.supplier_id !== undefined ? (payload.supplier_id ? String(payload.supplier_id).trim() : null) : prev.supplier_id;
    const active = payload?.active !== undefined ? Boolean(payload.active) : Boolean(prev.active);

    if (supplierId) {
      const supCheck = await client.query(
        `SELECT id FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [supplierId, shopId]
      );
      if (supCheck.rows.length === 0) throw makeError('Selected supplier not found for this shop', 404);
    }

    const updRes = await client.query(
      `UPDATE spare_parts
       SET name = $1,
           alias = $2,
           unit_code = $3,
           pack_qty = $4,
           allow_pair_split = $5,
           category = $6,
           hsn_code = $7,
           gst_rate = $8,
           mrp = $9,
           purchase_price = $10,
           selling_price = $11,
           reorder_level = $12,
           active = $13,
           supplier_id = $16::uuid,
           updated_at = NOW()
       WHERE id = $14 AND shop_id = $15
       RETURNING *`,
      [
        name,
        alias,
        unitCode,
        packQty,
        allowPairSplit,
        category,
        hsnCode,
        gstRate,
        mrp,
        purchasePrice,
        sellingPrice,
        reorderLevel,
        active,
        sparePartId,
        shopId,
        supplierId || null,
      ]
    );
    return sanitizeSparePart(updRes.rows[0], role);
  });
}

async function splitPairOrIssue({ shopId, role, sparePartId, payload }) {
  const qty = Number(payload?.qty);
  const unitMode = String(payload?.unit_mode || 'PC').trim().toUpperCase();
  const movementUuid = String(payload?.idempotency_key || payload?.movement_uuid || '').trim();
  if (!Number.isInteger(qty) || qty <= 0) {
    throw makeError('qty must be a positive integer', 400);
  }
  if (!VALID_UNITS.has(unitMode)) {
    throw makeError('unit_mode must be PC, PR, ST, or UNIT', 400);
  }

  return withShopRls(shopId, async (client) => {
    if (movementUuid) {
      const existingMov = await client.query(
        `SELECT * FROM spare_part_movements WHERE shop_id = $1 AND movement_uuid = $2 LIMIT 1`,
        [shopId, movementUuid]
      );
      if (existingMov.rows.length > 0) {
        const partRes = await client.query(
          `SELECT * FROM spare_parts WHERE id = $1 AND shop_id = $2 LIMIT 1`,
          [sparePartId, shopId]
        );
        return {
          idempotent_replay: true,
          deducted_base_qty: Math.abs(Number(existingMov.rows[0].delta_qty)),
          part: partRes.rows[0] ? sanitizeSparePart(partRes.rows[0], role) : null,
          movement: existingMov.rows[0],
        };
      }
    }

    const partRes = await client.query(
      `SELECT * FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [sparePartId, shopId]
    );
    if (partRes.rows.length === 0) throw makeError('Spare part not found', 404);
    const part = partRes.rows[0];

    if (part.unit_code === 'PR' && unitMode === 'PC' && !part.allow_pair_split) {
      throw makeError('Pair splitting is disabled for this spare part', 400);
    }
    if (part.unit_code !== 'PR' && unitMode === 'PR') {
      throw makeError(`Cannot issue PR from ${part.unit_code} spare part`, 400);
    }

    const deductBaseQty = part.unit_code === 'PR' && unitMode === 'PR' ? qty * Number(part.pack_qty || 2) : qty;
    if (Number(part.stock_qty) < deductBaseQty) {
      throw makeError(`Insufficient stock: available ${part.stock_qty}, requested ${deductBaseQty}`, 409);
    }

    const updRes = await client.query(
      `UPDATE spare_parts SET stock_qty = stock_qty - $1, updated_at = NOW()
       WHERE id = $2 AND shop_id = $3 RETURNING *`,
      [deductBaseQty, sparePartId, shopId]
    );

    const finalMovementUuid = movementUuid || crypto.randomUUID();
    const movRes = await client.query(
      `INSERT INTO spare_part_movements (
         id, movement_uuid, shop_id, spare_part_id, delta_qty, movement_type, reason, actor_role
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        crypto.randomUUID(),
        finalMovementUuid,
        shopId,
        sparePartId,
        -deductBaseQty,
        unitMode === 'PC' && part.unit_code === 'PR' ? 'PAIR_SPLIT_ISSUE' : 'ISSUE',
        String(payload?.reason || 'Counter issue').trim(),
        String(role || 'EMPLOYEE').toUpperCase(),
      ]
    );

    const unitPrice =
      part.unit_code === 'PR' && unitMode === 'PC'
        ? Number((Number(part.selling_price) / Number(part.pack_qty || 2)).toFixed(2))
        : Number(part.selling_price);

    return {
      idempotent_replay: false,
      deducted_base_qty: deductBaseQty,
      unit_price: unitPrice,
      part: sanitizeSparePart(updRes.rows[0], role),
      movement: movRes.rows[0],
    };
  });
}

module.exports = {
  listSpareParts,
  createSparePart,
  updateSparePart,
  splitPairOrIssue,
  sanitizeSparePart,
};
