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

async function listSpareParts({ shopId, role, search }) {
  return withShopRls(shopId, async (client) => {
    const q = String(search || '').trim();
    const res = await client.query(
      `SELECT * FROM spare_parts
       WHERE shop_id = $1 AND active = TRUE
         AND ($2 = '' OR sku ILIKE $3 OR name ILIKE $3 OR COALESCE(alias, '') ILIKE $3)
       ORDER BY name ASC`,
      [shopId, q, `%${q}%`]
    );
    return res.rows.map((r) => sanitizeSparePart(r, role));
  });
}

async function createSparePart({ shopId, role, payload }) {
  const sku = String(payload?.sku || '').trim();
  const name = String(payload?.name || '').trim();
  const unitCode = String(payload?.unit_code || 'PC').trim().toUpperCase();
  if (!sku || !name) throw makeError('sku and name are required', 400);
  if (!VALID_UNITS.has(unitCode)) throw makeError('unit_code must be PC, PR, ST, or UNIT', 400);

  const packQty = unitCode === 'PR' ? 2 : 1;
  const allowPairSplit = unitCode === 'PR' ? Boolean(payload?.allow_pair_split) : false;
  const purchasePrice = Number(payload?.purchase_price ?? 0);
  const sellingPrice = Number(payload?.selling_price ?? 0);
  const stockQty = Number(payload?.stock_qty ?? 0);
  if (purchasePrice < 0 || sellingPrice < 0 || stockQty < 0 || !Number.isInteger(stockQty)) {
    throw makeError('Prices and integer stock_qty must be non-negative', 400);
  }

  return withShopRls(shopId, async (client) => {
    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO spare_parts (
         id, shop_id, sku, name, alias, unit_code, pack_qty, allow_pair_split,
         pair_split_mode, track_serial, has_warranty, warranty_months,
         purchase_price, selling_price, stock_qty
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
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
        stockQty,
      ]
    );
    return sanitizeSparePart(res.rows[0], role);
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
  splitPairOrIssue,
  sanitizeSparePart,
};
