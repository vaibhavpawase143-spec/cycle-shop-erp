const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { withShopRls } = require('../middleware/authRls');
const { normalizeIndianMobile } = require('../utils/phoneNormalizer');
const sparePartsGrnService = require('./sparePartsGrn.service');

const VALID_SCOPES = new Set(['CYCLE', 'SPARE_PARTS', 'BOTH']);
const VALID_GST_MODES = new Set(['REGULAR', 'COMPOSITION', 'NON_GST']);
const VALID_UNITS = new Set(['PC', 'PR', 'ST', 'UNIT']);

function makeError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function buildPoTextMessage(po, items, shopName) {
  const lines = [
    `*Purchase Order: ${po.po_no}*`,
    `From: ${shopName || 'CyclePro Showroom'}`,
    `Supplier: ${po.supplier_name || 'Supplier'}`,
    `Status: ${po.status} | GST Mode: ${po.gst_mode}`,
    '',
    'Items:',
  ];
  items.forEach((it, idx) => {
    const unitLabel = it.unit_code === 'PR' ? `PR (${it.ordered_qty * 2} PC)` : it.unit_code;
    lines.push(
      `${idx + 1}. ${it.item_name}${it.sku ? ` [${it.sku}]` : ''} - ${it.ordered_qty} ${unitLabel} @ Rs.${Number(it.unit_rate || 0).toFixed(2)} (GST ${Number(it.gst_rate || 0)}%)`
    );
  });
  lines.push('');
  lines.push(`Subtotal: Rs.${Number(po.subtotal || 0).toFixed(2)}`);
  lines.push(`GST Total: Rs.${Number(po.gst_total || 0).toFixed(2)}`);
  lines.push(`*Total: Rs.${Number(po.total_amount || 0).toFixed(2)}*`);
  if (po.notes) lines.push(`Notes: ${po.notes}`);
  return lines.join('\n');
}

async function fetchPoWithItems(client, shopId, firmId, poId) {
  const poRes = await client.query(
    `SELECT po.*,
            COALESCE(s.supplier_name, s.name) AS supplier_name,
            COALESCE(s.supply_scope, 'CYCLE') AS supplier_supply_scope,
            f.legal_name AS firm_legal_name
     FROM purchase_orders po
     JOIN suppliers s ON s.id = po.supplier_id
     LEFT JOIN firms f ON f.id = po.firm_id
     WHERE po.shop_id = $1
       AND po.id = $2
       AND ($3::uuid IS NULL OR po.firm_id IS NULL OR po.firm_id = $3::uuid)
     LIMIT 1`,
    [shopId, poId, firmId || null]
  );
  if (poRes.rows.length === 0) return null;
  const itemsRes = await client.query(
    `SELECT poi.*, sp.sku AS linked_sku, sp.name AS linked_part_name
     FROM purchase_order_items poi
     LEFT JOIN spare_parts sp ON sp.id = poi.spare_part_id
     WHERE poi.shop_id = $1 AND poi.po_id = $2
     ORDER BY poi.created_at ASC`,
    [shopId, poId]
  );
  return { po: poRes.rows[0], items: itemsRes.rows };
}

async function listPurchaseOrders({ shopId, firmId = null, status = null }) {
  return withShopRls(shopId, async (client) => {
    const cleanStatus = status ? String(status).trim().toUpperCase() : null;
    const poRes = await client.query(
      `SELECT po.*,
              COALESCE(s.supplier_name, s.name) AS supplier_name,
              COALESCE(s.supply_scope, 'CYCLE') AS supplier_supply_scope,
              f.legal_name AS firm_legal_name,
              (SELECT COALESCE(json_agg(poi ORDER BY poi.created_at ASC), '[]'::json)
               FROM purchase_order_items poi
               WHERE poi.po_id = po.id AND poi.shop_id = po.shop_id) AS items
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       LEFT JOIN firms f ON f.id = po.firm_id
       WHERE po.shop_id = $1
         AND ($2::uuid IS NULL OR po.firm_id IS NULL OR po.firm_id = $2::uuid)
         AND ($3::text IS NULL OR po.status = $3::text)
       ORDER BY po.created_at DESC
       LIMIT 100`,
      [shopId, firmId || null, cleanStatus || null]
    );
    return poRes.rows;
  });
}

async function createPurchaseOrder({ shopId, firmId = null, userId, payload }) {
  const supplierId = String(payload?.supplier_id || '').trim();
  const scope = String(payload?.scope || 'BOTH').trim().toUpperCase();
  const status = String(payload?.status || 'DRAFT').trim().toUpperCase();
  const gstMode = String(payload?.gst_mode || 'REGULAR').trim().toUpperCase();
  const notes = String(payload?.notes || '').trim().slice(0, 1000) || null;
  const items = Array.isArray(payload?.items) ? payload.items : [];

  if (!supplierId) throw makeError('supplier_id is required', 400);
  if (!VALID_SCOPES.has(scope)) throw makeError('scope must be CYCLE, SPARE_PARTS, or BOTH', 400);
  if (!['DRAFT', 'SENT'].includes(status)) throw makeError('Initial PO status must be DRAFT or SENT', 400);
  if (!VALID_GST_MODES.has(gstMode)) throw makeError('gst_mode must be REGULAR, COMPOSITION, or NON_GST', 400);
  if (items.length === 0) throw makeError('At least one PO line item is required', 400);

  let subtotal = 0;
  let gstTotal = 0;
  const normalizedItems = items.map((it, i) => {
    const itemScope = String(it?.item_scope || (scope === 'CYCLE' ? 'CYCLE' : 'SPARE_PARTS')).trim().toUpperCase();
    const itemName = String(it?.item_name || '').trim();
    const unitCode = String(it?.unit_code || 'PC').trim().toUpperCase();
    const orderedQty = Number(it?.ordered_qty);
    const unitRate = Number(it?.unit_rate ?? 0);
    const gstRate = gstMode === 'REGULAR' ? Number(it?.gst_rate ?? 0) : 0;
    const sellingPrice = Number(it?.selling_price ?? 0);

    if (!['CYCLE', 'SPARE_PARTS'].includes(itemScope)) {
      throw makeError(`Item ${i + 1}: item_scope must be CYCLE or SPARE_PARTS`, 400);
    }
    if (!itemName) throw makeError(`Item ${i + 1}: item_name is required`, 400);
    if (!VALID_UNITS.has(unitCode)) throw makeError(`Item ${i + 1}: unit_code must be PC, PR, ST, or UNIT`, 400);
    if (!Number.isInteger(orderedQty) || orderedQty <= 0) {
      throw makeError(`Item ${i + 1}: ordered_qty must be a positive integer`, 400);
    }
    if (!Number.isFinite(unitRate) || unitRate < 0) {
      throw makeError(`Item ${i + 1}: unit_rate must be non-negative`, 400);
    }
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      throw makeError(`Item ${i + 1}: gst_rate must be between 0 and 100`, 400);
    }

    const lineSub = round2(orderedQty * unitRate);
    const lineGst = round2((lineSub * gstRate) / 100);
    subtotal = round2(subtotal + lineSub);
    gstTotal = round2(gstTotal + lineGst);

    return {
      id: crypto.randomUUID(),
      item_scope: itemScope,
      spare_part_id: it?.spare_part_id || null,
      variant_id: it?.variant_id || null,
      sku: String(it?.sku || '').trim() || null,
      item_name: itemName,
      hsn_code: String(it?.hsn_code || '').trim() || null,
      unit_code: unitCode,
      ordered_qty: orderedQty,
      unit_rate: round2(unitRate),
      gst_rate: round2(gstRate),
      selling_price: round2(Math.max(0, sellingPrice)),
    };
  });

  const totalAmount = round2(subtotal + gstTotal);

  return withShopRls(shopId, async (client) => {
    const supRes = await client.query(
      `SELECT id, COALESCE(supplier_name, name) AS supplier_name, COALESCE(supply_scope, 'CYCLE') AS supply_scope, phone, email
       FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (supRes.rows.length === 0) throw makeError('Supplier not found', 404);
    const supplier = supRes.rows[0];
    const currentScope = String(supplier.supply_scope || 'CYCLE').toUpperCase();
    const needsSpareScope = scope !== 'CYCLE' || normalizedItems.some((it) => it.item_scope === 'SPARE_PARTS');
    const enableBoth = Boolean(payload?.enable_supplier_both);

    if (needsSpareScope && !['SPARE_PARTS', 'BOTH'].includes(currentScope)) {
      if (enableBoth) {
        await client.query(
          `UPDATE suppliers SET supply_scope = 'BOTH', updated_at = NOW() WHERE id = $1 AND shop_id = $2`,
          [supplierId, shopId]
        );
      } else {
        throw makeError(
          `Supplier "${supplier.supplier_name}" is currently set to CYCLE-only. Enable BOTH scope on this supplier before creating a SPARE_PARTS PO.`,
          400,
          'SUPPLIER_SCOPE_MISMATCH'
        );
      }
    }

    const phone = String(payload?.supplier_phone || supplier.phone || '').trim() || null;
    const email = String(payload?.supplier_email || supplier.email || '').trim() || null;
    const year = new Date().getFullYear();
    const seqRes = await client.query(
      `SELECT COUNT(*)::int AS cnt FROM purchase_orders WHERE shop_id = $1`,
      [shopId]
    );
    const poNo =
      String(payload?.po_no || '').trim() ||
      `PO-${year}-${String((seqRes.rows[0]?.cnt || 0) + 1).padStart(4, '0')}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

    const poId = crypto.randomUUID();
    await client.query(
      `INSERT INTO purchase_orders (
         id, shop_id, firm_id, supplier_id, po_no, scope, status,
         supplier_phone, supplier_email, gst_mode, notes,
         subtotal, gst_total, total_amount, dispatch_logs, created_by
       ) VALUES (
         $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'[]'::jsonb,$15
       )`,
      [
        poId, shopId, firmId || null, supplierId, poNo, scope, status,
        phone, email, gstMode, notes, subtotal, gstTotal, totalAmount, userId || null,
      ]
    );

    for (const it of normalizedItems) {
      await client.query(
        `INSERT INTO purchase_order_items (
           id, shop_id, po_id, item_scope, spare_part_id, variant_id, sku,
           item_name, hsn_code, unit_code, ordered_qty, unit_rate, gst_rate, selling_price
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          it.id, shopId, poId, it.item_scope, it.spare_part_id, it.variant_id, it.sku,
          it.item_name, it.hsn_code, it.unit_code, it.ordered_qty, it.unit_rate, it.gst_rate, it.selling_price,
        ]
      );
    }

    const full = await fetchPoWithItems(client, shopId, firmId, poId);
    return { ...full.po, items: full.items };
  });
}

async function dispatchPurchaseOrder({ shopId, firmId = null, poId, channel, toOverride = null, note = null }) {
  const ch = String(channel || '').trim().toUpperCase();
  if (!['WHATSAPP', 'EMAIL'].includes(ch)) {
    throw makeError('channel must be WHATSAPP or EMAIL', 400);
  }

  const loaded = await withShopRls(shopId, async (client) => {
    const full = await fetchPoWithItems(client, shopId, firmId, poId);
    if (!full) return null;
    const shopRes = await client.query(`SELECT name FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
    return { ...full, shopName: shopRes.rows[0]?.name || 'CyclePro Showroom' };
  });
  if (!loaded) throw makeError('Purchase order not found', 404);

  const messageText = buildPoTextMessage(loaded.po, loaded.items, loaded.shopName);
  const subject = `Purchase Order ${loaded.po.po_no} - ${loaded.shopName}`;
  let dispatchResult = {};
  let logEntry = null;

  if (ch === 'WHATSAPP') {
    const rawPhone = toOverride || loaded.po.supplier_phone || '';
    const norm = normalizeIndianMobile(rawPhone);
    if (!norm) {
      throw makeError('Valid 10-digit supplier mobile number is required for WhatsApp dispatch', 400, 'INVALID_MOBILE');
    }
    const waUrl = `https://wa.me/${norm.waPhone}?text=${encodeURIComponent(messageText)}`;
    logEntry = {
      channel: 'WHATSAPP',
      to: norm.display,
      mode: 'WA_LINK',
      status: 'READY_TO_SEND',
      note: note || null,
      at: new Date().toISOString(),
    };
    dispatchResult = { ok: true, mode: 'WA_LINK', wa_url: waUrl, message: messageText, to: norm.waPhone };
  } else {
    const email = String(toOverride || loaded.po.supplier_email || '').trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw makeError('Valid supplier email address is required for Email dispatch', 400, 'INVALID_EMAIL');
    }
    const smtpUser = String(process.env.SMTP_USER || '').trim();
    const smtpPass = String(process.env.SMTP_PASS || '').trim();
    const smtpHost = String(process.env.SMTP_HOST || '').trim() || 'smtp.gmail.com';
    const smtpPort = Number(process.env.SMTP_PORT || 465);

    if (smtpUser && smtpPass) {
      try {
        const transporter = nodemailer.createTransport({
          host: smtpHost,
          port: smtpPort,
          secure: smtpPort === 465,
          auth: { user: smtpUser, pass: smtpPass },
          connectionTimeout: 10000,
          socketTimeout: 12000,
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || smtpUser,
          to: email,
          subject,
          text: messageText,
        });
        logEntry = { channel: 'EMAIL', to: email, mode: 'SMTP', status: 'SENT', note: note || null, at: new Date().toISOString() };
        dispatchResult = { ok: true, mode: 'SMTP', to: email, subject, message: messageText };
      } catch (mailErr) {
        const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
        logEntry = {
          channel: 'EMAIL',
          to: email,
          mode: 'MAILTO_FALLBACK',
          status: 'SMTP_FAILED_FALLBACK',
          note: String(mailErr.message || 'SMTP unavailable').slice(0, 180),
          at: new Date().toISOString(),
        };
        dispatchResult = { ok: true, mode: 'MAILTO_FALLBACK', mailto_url: mailtoUrl, to: email, subject, message: messageText };
      }
    } else {
      const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
      logEntry = { channel: 'EMAIL', to: email, mode: 'MAILTO_FALLBACK', status: 'READY_TO_SEND', note: note || null, at: new Date().toISOString() };
      dispatchResult = { ok: true, mode: 'MAILTO_FALLBACK', mailto_url: mailtoUrl, to: email, subject, message: messageText };
    }
  }

  const updated = await withShopRls(shopId, async (client) => {
    const r = await client.query(
      `UPDATE purchase_orders
       SET status = CASE WHEN status = 'DRAFT' THEN 'SENT' ELSE status END,
           dispatch_logs = COALESCE(dispatch_logs, '[]'::jsonb) || $3::jsonb,
           updated_at = NOW()
       WHERE shop_id = $1 AND id = $2
       RETURNING id, status, dispatch_logs`,
      [shopId, poId, JSON.stringify([logEntry])]
    );
    return r.rows[0];
  });

  return { ...dispatchResult, po_status: updated.status, dispatch_logs: updated.dispatch_logs };
}

async function receivePurchaseOrder({ shopId, firmId = null, userId, role, poId, payload }) {
  const idempotencyKey = String(payload?.idempotency_key || '').trim();
  const invoiceNumber = String(payload?.invoice_number || '').trim();
  const receivedLines = Array.isArray(payload?.items) ? payload.items : [];
  if (!idempotencyKey) throw makeError('idempotency_key is required for GRN stock-in', 400);
  if (receivedLines.length === 0) throw makeError('At least one line item is required to receive PO', 400);

  const loaded = await withShopRls(shopId, async (client) => {
    return fetchPoWithItems(client, shopId, firmId, poId);
  });
  if (!loaded) throw makeError('Purchase order not found', 404);
  if (loaded.po.status === 'CANCELLED') throw makeError('Cancelled PO cannot be received', 409);

  if (loaded.po.grn_idempotency_key && loaded.po.grn_idempotency_key === idempotencyKey) {
    return {
      ok: true,
      idempotent_replay: true,
      po: { ...loaded.po, items: loaded.items },
      grn: null,
    };
  }

  const itemMap = new Map(loaded.items.map((it) => [String(it.id), it]));
  const spareGrnItems = [];
  const itemUpdates = [];

  for (let i = 0; i < receivedLines.length; i += 1) {
    const line = receivedLines[i] || {};
    const poItem = itemMap.get(String(line.po_item_id || line.id || ''));
    if (!poItem) throw makeError(`Line ${i + 1}: matching PO item not found`, 400);

    const recQty = Number(line.received_qty ?? 0);
    const dmgQty = Number(line.damaged_qty ?? 0);
    const unitRate = Number(line.unit_rate ?? poItem.unit_rate ?? 0);
    const gstRate = loaded.po.gst_mode === 'REGULAR' ? Number(line.gst_rate ?? poItem.gst_rate ?? 0) : 0;
    const sellingPrice = Number(line.selling_price ?? poItem.selling_price ?? 0);
    const unitCode = String(line.unit_code || poItem.unit_code || 'PC').trim().toUpperCase();
    const sku = String(line.sku ?? poItem.sku ?? '').trim() || null;

    if (!Number.isInteger(recQty) || recQty < 0 || !Number.isInteger(dmgQty) || dmgQty < 0) {
      throw makeError(`Line ${i + 1}: received_qty and damaged_qty must be non-negative integers`, 400);
    }
    if (!VALID_UNITS.has(unitCode)) throw makeError(`Line ${i + 1}: invalid unit_code`, 400);
    if (!Number.isFinite(unitRate) || unitRate < 0) throw makeError(`Line ${i + 1}: invalid unit_rate`, 400);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      throw makeError(`Line ${i + 1}: gst_rate must be between 0 and 100`, 400);
    }

    let sparePartId = line.spare_part_id || poItem.spare_part_id || null;

    if (poItem.item_scope === 'SPARE_PARTS' && recQty > 0) {
      if (!sparePartId && sku) {
        sparePartId = await withShopRls(shopId, async (client) => {
          const existing = await client.query(
            `SELECT id FROM spare_parts WHERE shop_id = $1 AND LOWER(sku) = LOWER($2) LIMIT 1`,
            [shopId, sku]
          );
          if (existing.rows[0]?.id) return existing.rows[0].id;
          const createdId = crypto.randomUUID();
          await client.query(
            `INSERT INTO spare_parts (
               id, shop_id, firm_id, supplier_id, sku, name, hsn_code, gst_rate,
               unit_code, pack_qty, allow_pair_split, purchase_price, selling_price, stock_qty, active
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,0,TRUE)`,
            [
              createdId,
              shopId,
              loaded.po.firm_id || firmId || null,
              loaded.po.supplier_id,
              sku,
              poItem.item_name,
              poItem.hsn_code || '8714',
              round2(gstRate),
              unitCode,
              unitCode === 'PR' ? 2 : 1,
              unitCode === 'PR',
              round2(unitRate),
              round2(sellingPrice > 0 ? sellingPrice : unitRate),
            ]
          );
          return createdId;
        });
      }
      if (!sparePartId) {
        throw makeError(
          `Line ${i + 1} (${poItem.item_name}): select a Spare Part or provide SKU to stock in`,
          400
        );
      }
      spareGrnItems.push({
        spare_part_id: sparePartId,
        unit_code: unitCode,
        qty: recQty,
        free_qty: 0,
        purchase_price: round2(unitRate),
        discount_amount: 0,
        gst_rate: round2(gstRate),
        hsn_code: poItem.hsn_code || null,
      });
    }

    itemUpdates.push({
      id: poItem.id,
      spare_part_id: sparePartId,
      sku,
      unit_code: unitCode,
      received_qty: recQty,
      damaged_qty: dmgQty,
      unit_rate: round2(unitRate),
      gst_rate: round2(gstRate),
      selling_price: round2(sellingPrice),
    });
  }

  let grnResult = null;
  if (spareGrnItems.length > 0) {
    const supScope = String(loaded.po.supplier_supply_scope || 'CYCLE').toUpperCase();
    const isDemoSupplier = String(loaded.po.supplier_name || '').toLowerCase().includes('(demo)');
    const allowUpgradeScope = Boolean(payload?.enable_supplier_both) || (isDemoSupplier && supScope === 'CYCLE');

    if (!['SPARE_PARTS', 'BOTH'].includes(supScope)) {
      if (allowUpgradeScope) {
        await withShopRls(shopId, async (client) => {
          await client.query(
            `UPDATE suppliers SET supply_scope = 'BOTH', updated_at = NOW() WHERE id = $1 AND shop_id = $2`,
            [loaded.po.supplier_id, shopId]
          );
        });
      } else {
        throw makeError(
          `Supplier "${loaded.po.supplier_name}" is CYCLE-only. Check "Enable BOTH scope for this supplier" to post this SPARE_PARTS GRN.`,
          400,
          'SUPPLIER_SCOPE_MISMATCH'
        );
      }
    }

    grnResult = await sparePartsGrnService.createGrn({
      shopId,
      firmId: loaded.po.firm_id || firmId || null,
      userId,
      role,
      payload: {
        supplier_id: loaded.po.supplier_id,
        invoice_number: invoiceNumber || `${loaded.po.po_no}-GRN`,
        idempotency_key: idempotencyKey,
        gst_mode: loaded.po.gst_mode,
        freight_total: Number(payload?.freight_total || 0),
        paid_amount: Number(payload?.paid_amount || 0),
        notes: payload?.notes || `GRN received against ${loaded.po.po_no}`,
        items: spareGrnItems,
      },
    });
  }

  const finalPo = await withShopRls(shopId, async (client) => {
    for (const u of itemUpdates) {
      await client.query(
        `UPDATE purchase_order_items
         SET spare_part_id = COALESCE($3, spare_part_id),
             sku = COALESCE($4, sku),
             unit_code = $5,
             received_qty = received_qty + $6,
             damaged_qty = damaged_qty + $7,
             unit_rate = $8,
             gst_rate = $9,
             selling_price = $10
         WHERE shop_id = $1 AND id = $2`,
        [shopId, u.id, u.spare_part_id, u.sku, u.unit_code, u.received_qty, u.damaged_qty, u.unit_rate, u.gst_rate, u.selling_price]
      );
    }

    const chkRes = await client.query(
      `SELECT ordered_qty, received_qty, damaged_qty FROM purchase_order_items WHERE shop_id = $1 AND po_id = $2`,
      [shopId, poId]
    );
    const allDone = chkRes.rows.every((r) => Number(r.received_qty) + Number(r.damaged_qty) >= Number(r.ordered_qty));
    const nextStatus = allDone ? 'RECEIVED' : 'PARTIAL';

    await client.query(
      `UPDATE purchase_orders
       SET status = $3,
           grn_idempotency_key = $4,
           grn_received_at = NOW(),
           updated_at = NOW()
       WHERE shop_id = $1 AND id = $2`,
      [shopId, poId, nextStatus, idempotencyKey]
    );

    const full = await fetchPoWithItems(client, shopId, firmId, poId);
    return { ...full.po, items: full.items };
  });

  return {
    ok: true,
    idempotent_replay: Boolean(grnResult?.idempotent_replay),
    po: finalPo,
    grn: grnResult?.grn || null,
  };
}

module.exports = {
  listPurchaseOrders,
  createPurchaseOrder,
  dispatchPurchaseOrder,
  receivePurchaseOrder,
};
