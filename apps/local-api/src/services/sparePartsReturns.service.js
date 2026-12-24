const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const VALID_DISPOSITIONS = new Set(['RESTOCK', 'QUARANTINE', 'DAMAGED', 'SCRAP', 'REPAIR']);
const MOBILE_REGEX = /^[6-9]\d{9}$/;

function makeError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function sanitizeReturnItem(row) {
  return {
    id: row.id,
    return_id: row.return_id,
    spare_part_id: row.spare_part_id,
    qty: Number(row.qty),
    disposition: row.disposition,
    movement_uuid: row.movement_uuid || null,
    refund_amount: Number(row.refund_amount || 0),
  };
}

async function createSparePartReturn({ shopId, userId, role, payload }) {
  const originalInvoiceId = payload?.original_invoice_id;
  const reason = String(payload?.reason || '').trim();
  const idempotencyKey = String(payload?.idempotency_key || '').trim();
  const items = Array.isArray(payload?.items) ? payload.items : [];
  const overrideByOwner = Boolean(payload?.override_by_owner);
  const overrideReason = String(payload?.override_reason || '').trim();

  if (!originalInvoiceId || !reason || !idempotencyKey || items.length === 0) {
    throw makeError('original_invoice_id, reason, idempotency_key, and items are required', 400);
  }

  for (let i = 0; i < items.length; i += 1) {
    const it = items[i] || {};
    const qty = Number(it.qty);
    const disp = String(it.disposition || '').trim().toUpperCase();
    if (!it.spare_part_id || !Number.isInteger(qty) || qty <= 0) {
      throw makeError(`Item ${i + 1}: valid spare_part_id and positive integer qty are required`, 400);
    }
    if (!VALID_DISPOSITIONS.has(disp)) {
      throw makeError(`Item ${i + 1}: invalid disposition '${disp}'`, 400);
    }
  }

  return withShopRls(shopId, async (client) => {
    const replayRes = await client.query(
      `SELECT * FROM spare_part_returns WHERE shop_id = $1 AND idempotency_key = $2 LIMIT 1`,
      [shopId, idempotencyKey]
    );
    if (replayRes.rows.length > 0) {
      const ret = replayRes.rows[0];
      const retItems = await client.query(
        `SELECT * FROM spare_part_return_items WHERE return_id = $1 AND shop_id = $2`,
        [ret.id, shopId]
      );
      return {
        idempotent_replay: true,
        sales_return: ret,
        items: retItems.rows.map(sanitizeReturnItem),
      };
    }

    const invRes = await client.query(
      `SELECT si.id, si.customer_id, si.invoice_date, si.created_at, c.phone, c.mobile
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       WHERE si.id = $1 AND si.shop_id = $2
       FOR UPDATE OF si`,
      [originalInvoiceId, shopId]
    );
    if (invRes.rows.length === 0) throw makeError('Original invoice not found', 404);
    const inv = invRes.rows[0];

    const resolvedMobile = String(payload?.customer_mobile || inv.mobile || inv.phone || '').trim();
    if (!MOBILE_REGEX.test(resolvedMobile)) {
      throw makeError('Valid 10-digit Indian customer mobile number is required for return', 400);
    }

    const settingsRes = await client.query(
      `SELECT return_window_days FROM shop_settings WHERE shop_id = $1 LIMIT 1`,
      [shopId]
    );
    const windowDays =
      settingsRes.rows[0]?.return_window_days !== undefined
        ? Number(settingsRes.rows[0].return_window_days)
        : 7;

    const returnDateStr = payload?.return_date || new Date().toISOString().slice(0, 10);
    const invDateMs = new Date(inv.invoice_date || inv.created_at).setHours(0, 0, 0, 0);
    const retDateMs = new Date(returnDateStr).setHours(0, 0, 0, 0);
    const ageDays = Math.floor((retDateMs - invDateMs) / (1000 * 60 * 60 * 24));

    const isOwner = String(role || '').toUpperCase() === 'OWNER';
    if (ageDays > windowDays) {
      if (!isOwner) {
        throw makeError(`Return window of ${windowDays} day(s) expired; Owner override required`, 403);
      }
      if (!overrideByOwner || !overrideReason) {
        throw makeError('Expired return requires override_by_owner=true and override_reason', 400);
      }
    }

    const returnId = crypto.randomUUID();
    const retRes = await client.query(
      `INSERT INTO spare_part_returns (
         id, shop_id, original_invoice_id, customer_id, customer_mobile, return_date,
         reason, idempotency_key, override_by_owner, override_reason, created_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        returnId,
        shopId,
        originalInvoiceId,
        inv.customer_id,
        resolvedMobile,
        returnDateStr,
        reason,
        idempotencyKey,
        ageDays > windowDays && isOwner ? overrideByOwner : false,
        ageDays > windowDays && isOwner ? overrideReason : null,
        userId || null,
      ]
    );

    const savedItems = [];
    for (const it of items) {
      const partRes = await client.query(
        `SELECT id FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [it.spare_part_id, shopId]
      );
      if (partRes.rows.length === 0) throw makeError('Spare part not found', 404);

      const qty = Number(it.qty);
      const disp = String(it.disposition).trim().toUpperCase();
      const movUuid = `${idempotencyKey}:${it.spare_part_id}`;

      if (disp === 'RESTOCK') {
        await client.query(
          `UPDATE spare_parts SET stock_qty = stock_qty + $1, updated_at = NOW()
           WHERE id = $2 AND shop_id = $3`,
          [qty, it.spare_part_id, shopId]
        );
        await client.query(
          `INSERT INTO spare_part_movements (
             id, movement_uuid, shop_id, spare_part_id, delta_qty, movement_type, reason, actor_role
           ) VALUES ($1,$2,$3,$4,$5,'RETURN_RESTOCK',$6,$7)
           ON CONFLICT (movement_uuid) DO NOTHING`,
          [crypto.randomUUID(), movUuid, shopId, it.spare_part_id, qty, reason, String(role || 'EMPLOYEE').toUpperCase()]
        );
      }

      const itemIns = await client.query(
        `INSERT INTO spare_part_return_items (
           id, shop_id, return_id, spare_part_id, sales_item_id, qty, disposition, movement_uuid, refund_amount
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          crypto.randomUUID(),
          shopId,
          returnId,
          it.spare_part_id,
          it.sales_item_id || null,
          qty,
          disp,
          disp === 'RESTOCK' ? movUuid : null,
          Math.max(0, Number(it.refund_amount || 0)),
        ]
      );
      savedItems.push(sanitizeReturnItem(itemIns.rows[0]));
    }

    return {
      idempotent_replay: false,
      sales_return: retRes.rows[0],
      items: savedItems,
    };
  });
}

async function listSparePartReturns({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT * FROM spare_part_returns WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [shopId]
    );
    return res.rows;
  });
}

module.exports = {
  createSparePartReturn,
  listSparePartReturns,
};
