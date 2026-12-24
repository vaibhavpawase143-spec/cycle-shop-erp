const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const VALID_STOCKTAKE_STATUSES = new Set(['OPEN', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED']);

function makeError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function sanitizeStocktakeItem(row) {
  return {
    id: row.id,
    stocktake_id: row.stocktake_id,
    spare_part_id: row.spare_part_id,
    sku: row.sku || undefined,
    name: row.name || undefined,
    system_qty: Number(row.system_qty),
    first_count_qty: Number(row.first_count_qty),
    recount_qty: row.recount_qty !== null && row.recount_qty !== undefined ? Number(row.recount_qty) : null,
    variance_qty: Number(row.variance_qty),
    reason: row.reason || null,
    movement_uuid: row.movement_uuid || null,
  };
}

async function createStocktake({ shopId, userId }) {
  return withShopRls(shopId, async (client) => {
    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO spare_part_stocktakes (id, shop_id, status, created_by)
       VALUES ($1, $2, 'OPEN', $3)
       RETURNING id, shop_id, status, created_by, approved_by, approved_at, created_at`,
      [id, shopId, userId || null]
    );
    return res.rows[0];
  });
}

async function submitStocktakeCounts({ shopId, stocktakeId, items }) {
  if (!Array.isArray(items) || items.length === 0) {
    throw makeError('At least one counted item is required', 400);
  }

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i] || {};
    const first = Number(it.first_count_qty);
    const recount = it.recount_qty !== undefined && it.recount_qty !== null ? Number(it.recount_qty) : null;
    if (!it.spare_part_id) throw makeError(`Item ${i + 1}: spare_part_id is required`, 400);
    if (!Number.isInteger(first) || first < 0) {
      throw makeError(`Item ${i + 1}: first_count_qty must be a non-negative integer`, 400);
    }
    if (recount !== null && (!Number.isInteger(recount) || recount < 0)) {
      throw makeError(`Item ${i + 1}: recount_qty must be a non-negative integer`, 400);
    }
  }

  return withShopRls(shopId, async (client) => {
    const stRes = await client.query(
      `SELECT * FROM spare_part_stocktakes WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [stocktakeId, shopId]
    );
    if (stRes.rows.length === 0) throw makeError('Stocktake not found', 404);
    const st = stRes.rows[0];
    if (st.status !== 'OPEN') {
      throw makeError(`Cannot submit counts for stocktake in status ${st.status}`, 409);
    }

    const savedItems = [];
    for (const it of items) {
      const partRes = await client.query(
        `SELECT id, sku, name, stock_qty FROM spare_parts WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [it.spare_part_id, shopId]
      );
      if (partRes.rows.length === 0) throw makeError(`Spare part ${it.spare_part_id} not found`, 404);
      const part = partRes.rows[0];

      const systemQty = Number(part.stock_qty || 0);
      const firstCount = Number(it.first_count_qty);
      const recount = it.recount_qty !== undefined && it.recount_qty !== null ? Number(it.recount_qty) : null;
      const effectiveCount = recount !== null ? recount : firstCount;
      const variance = effectiveCount - systemQty;
      const reason = String(it.reason || '').trim();

      if (variance !== 0 && !reason) {
        throw makeError(`Variance reason is required for ${part.sku}`, 400);
      }

      const upRes = await client.query(
        `INSERT INTO spare_part_stocktake_items (
           id, shop_id, stocktake_id, spare_part_id, system_qty, first_count_qty, recount_qty, variance_qty, reason
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (stocktake_id, spare_part_id)
         DO UPDATE SET
           system_qty = EXCLUDED.system_qty,
           first_count_qty = EXCLUDED.first_count_qty,
           recount_qty = EXCLUDED.recount_qty,
           variance_qty = EXCLUDED.variance_qty,
           reason = EXCLUDED.reason
         RETURNING *`,
        [crypto.randomUUID(), shopId, stocktakeId, part.id, systemQty, firstCount, recount, variance, reason || null]
      );
      savedItems.push(sanitizeStocktakeItem({ ...upRes.rows[0], sku: part.sku, name: part.name }));
    }

    const updSt = await client.query(
      `UPDATE spare_part_stocktakes SET status = 'PENDING_APPROVAL'
       WHERE id = $1 AND shop_id = $2 RETURNING *`,
      [stocktakeId, shopId]
    );
    return { stocktake: updSt.rows[0], items: savedItems };
  });
}

async function approveStocktake({ shopId, userId, role, stocktakeId, idempotencyKey }) {
  const cleanKey = String(idempotencyKey || '').trim();

  return withShopRls(shopId, async (client) => {
    const stRes = await client.query(
      `SELECT * FROM spare_part_stocktakes WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [stocktakeId, shopId]
    );
    if (stRes.rows.length === 0) throw makeError('Stocktake not found', 404);
    const st = stRes.rows[0];

    if (st.status === 'APPROVED' && cleanKey) {
      const existingItems = await client.query(
        `SELECT * FROM spare_part_stocktake_items WHERE stocktake_id = $1 AND shop_id = $2`,
        [stocktakeId, shopId]
      );
      const matched = existingItems.rows.some((r) => String(r.movement_uuid || '').startsWith(`${cleanKey}:`));
      if (matched) {
        return {
          idempotent_replay: true,
          stocktake: st,
          items: existingItems.rows.map(sanitizeStocktakeItem),
        };
      }
    }

    if (st.status !== 'PENDING_APPROVAL') {
      throw makeError(`Stocktake cannot be approved in status ${st.status}`, 409);
    }

    const itemsRes = await client.query(
      `SELECT * FROM spare_part_stocktake_items WHERE stocktake_id = $1 AND shop_id = $2 FOR UPDATE`,
      [stocktakeId, shopId]
    );
    if (itemsRes.rows.length === 0) {
      throw makeError('Stocktake has no submitted items', 400);
    }

    const updatedItems = [];
    for (const item of itemsRes.rows) {
      const variance = Number(item.variance_qty || 0);
      const movUuid = cleanKey
        ? `${cleanKey}:${item.spare_part_id}`
        : `st-${stocktakeId}:${item.spare_part_id}`;

      if (variance !== 0) {
        const partRes = await client.query(
          `SELECT id, stock_qty FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
          [item.spare_part_id, shopId]
        );
        if (partRes.rows.length === 0) throw makeError('Spare part not found', 404);
        const nextQty = Number(partRes.rows[0].stock_qty) + variance;
        if (nextQty < 0) {
          throw makeError('Stocktake adjustment would result in negative stock', 409);
        }

        await client.query(
          `UPDATE spare_parts SET stock_qty = $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
          [nextQty, item.spare_part_id, shopId]
        );

        await client.query(
          `INSERT INTO spare_part_movements (
             id, movement_uuid, shop_id, spare_part_id, delta_qty, movement_type, reason, actor_role
           ) VALUES ($1,$2,$3,$4,$5,'STOCKTAKE_VARIANCE',$6,$7)
           ON CONFLICT (movement_uuid) DO NOTHING`,
          [
            crypto.randomUUID(),
            movUuid,
            shopId,
            item.spare_part_id,
            variance,
            item.reason || 'Stocktake variance approved',
            String(role || 'OWNER').toUpperCase(),
          ]
        );

        const updItem = await client.query(
          `UPDATE spare_part_stocktake_items SET movement_uuid = $1 WHERE id = $2 RETURNING *`,
          [movUuid, item.id]
        );
        updatedItems.push(sanitizeStocktakeItem(updItem.rows[0]));
      } else {
        updatedItems.push(sanitizeStocktakeItem(item));
      }
    }

    const updSt = await client.query(
      `UPDATE spare_part_stocktakes
       SET status = 'APPROVED', approved_by = $1, approved_at = NOW()
       WHERE id = $2 AND shop_id = $3
       RETURNING *`,
      [userId || null, stocktakeId, shopId]
    );
    return { idempotent_replay: false, stocktake: updSt.rows[0], items: updatedItems };
  });
}

async function rejectStocktake({ shopId, userId, stocktakeId }) {
  return withShopRls(shopId, async (client) => {
    const stRes = await client.query(
      `SELECT * FROM spare_part_stocktakes WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
      [stocktakeId, shopId]
    );
    if (stRes.rows.length === 0) throw makeError('Stocktake not found', 404);
    const st = stRes.rows[0];
    if (!['OPEN', 'PENDING_APPROVAL'].includes(st.status)) {
      throw makeError(`Stocktake cannot be rejected in status ${st.status}`, 409);
    }

    const updSt = await client.query(
      `UPDATE spare_part_stocktakes
       SET status = 'REJECTED', approved_by = $1, approved_at = NOW()
       WHERE id = $2 AND shop_id = $3
       RETURNING *`,
      [userId || null, stocktakeId, shopId]
    );
    return { stocktake: updSt.rows[0] };
  });
}

async function listStocktakes({ shopId, status, limit = 50 }) {
  const statusFilter = String(status || '').trim().toUpperCase();
  if (statusFilter && !VALID_STOCKTAKE_STATUSES.has(statusFilter)) {
    throw makeError('status must be OPEN, PENDING_APPROVAL, APPROVED, or REJECTED', 400);
  }
  const safeLimit = Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 50));

  return withShopRls(shopId, async (client) => {
    const stRes = await client.query(
      `SELECT st.id, st.shop_id, st.status, st.created_by, st.approved_by, st.approved_at, st.created_at,
              COUNT(sti.id)::int AS items_count,
              COUNT(sti.id) FILTER (WHERE sti.variance_qty <> 0)::int AS variance_items_count
       FROM spare_part_stocktakes st
       LEFT JOIN spare_part_stocktake_items sti ON sti.stocktake_id = st.id AND sti.shop_id = st.shop_id
       WHERE st.shop_id = $1
         AND ($2 = '' OR st.status = $2)
       GROUP BY st.id
       ORDER BY st.created_at DESC
       LIMIT $3`,
      [shopId, statusFilter, safeLimit]
    );
    return stRes.rows;
  });
}

module.exports = {
  createStocktake,
  submitStocktakeCounts,
  approveStocktake,
  rejectStocktake,
  listStocktakes,
};
