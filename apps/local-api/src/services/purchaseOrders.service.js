const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { withShopRls } = require('../middleware/authRls');
const { normalizeIndianMobile } = require('../utils/phoneNormalizer');
const { UUID_REGEX } = require('../utils/schemaHelpers');
const { generateSequentialFrames } = require('../utils/frameNumbers');
const { resolveActiveFinancialYear } = require('./financialYears.service');
const sparePartsGrnService = require('./sparePartsGrn.service');

const VALID_SCOPES = new Set(['CYCLE', 'SPARE_PARTS', 'BOTH']);
const VALID_GST_MODES = new Set(['REGULAR', 'COMPOSITION', 'NON_GST']);
const VALID_UNITS = new Set(['PC', 'PR', 'ST', 'UNIT']);
const VALID_POD_STATUS = new Set(['PENDING', 'RECEIVED', 'DISPUTED']);

function makeError(message, statusCode, code) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getIndianFy(dateStr) {
  const d = dateStr ? new Date(dateStr) : new Date();
  const start = d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function extractUnitRate(item) {
  const raw = item?.unit_rate ?? item?.rate ?? item?.purchase_rate ?? item?.unit_price;
  if (raw === undefined || raw === null || raw === '') return 0;
  return Number(raw);
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function resolveActiveFirm(client, shopId, preferredFirmId) {
  if (preferredFirmId && UUID_REGEX.test(String(preferredFirmId))) {
    const mappedRes = await client.query(
      `SELECT f.*
       FROM shop_firm_map sfm
       JOIN firms f ON f.id = sfm.firm_id
       WHERE sfm.shop_id = $1 AND sfm.firm_id = $2
       LIMIT 1`,
      [shopId, preferredFirmId]
    );
    if (mappedRes.rows[0]) return mappedRes.rows[0];
  }
  const mapRes = await client.query(
    `SELECT f.*
     FROM shop_firm_map sfm
     JOIN firms f ON f.id = sfm.firm_id
     WHERE sfm.shop_id = $1
     ORDER BY sfm.is_default DESC, f.created_at ASC
     LIMIT 1`,
    [shopId]
  );
  return mapRes.rows[0] || null;
}

async function recomputeAndPersistPoTotals(client, shopId, poId, gstMode) {
  const itemsRes = await client.query(
    `SELECT ordered_qty, unit_rate, gst_rate
     FROM purchase_order_items
     WHERE shop_id = $1 AND po_id = $2`,
    [shopId, poId]
  );
  let subtotal = 0;
  let gstTotal = 0;
  const useGst = String(gstMode || 'REGULAR').toUpperCase() === 'REGULAR';
  for (const row of itemsRes.rows) {
    const qty = Number(row.ordered_qty || 0);
    const rate = Number(row.unit_rate || 0);
    const gst = useGst ? Number(row.gst_rate || 0) : 0;
    const lineSub = round2(qty * rate);
    const lineGst = round2((lineSub * gst) / 100);
    subtotal = round2(subtotal + lineSub);
    gstTotal = round2(gstTotal + lineGst);
  }
  const totalAmount = round2(subtotal + gstTotal);
  await client.query(
    `UPDATE purchase_orders
     SET subtotal = $3, gst_total = $4, total_amount = $5, updated_at = NOW()
     WHERE shop_id = $1 AND id = $2`,
    [shopId, poId, subtotal, gstTotal, totalAmount]
  );
  return { subtotal, gstTotal, totalAmount };
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(val) {
  const s = String(val || '').trim();
  return Boolean(s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

function resolvePoSenderInfo({ shop = null, firm = null, ownerEmail = null, smtpFrom = '', smtpUser = '', allowOwnerFrom = false }) {
  const displayName = String(firm?.legal_name || firm?.trade_name || shop?.name || 'CyclePro Showroom').trim();
  const safeDisplayName = displayName.replace(/["<>]/g, '').trim() || 'CyclePro Showroom';
  const cleanOwnerEmail = isValidEmail(ownerEmail) ? String(ownerEmail).trim() : null;
  const configuredSender = String(smtpFrom || smtpUser || '').trim();
  const hasAngleAddr = /<[^>]+>/.test(configuredSender);

  let fromHeader = configuredSender || cleanOwnerEmail || null;
  if (allowOwnerFrom && cleanOwnerEmail) {
    fromHeader = `"${safeDisplayName}" <${cleanOwnerEmail}>`;
  } else if (configuredSender) {
    fromHeader = hasAngleAddr ? configuredSender : `"${safeDisplayName}" <${configuredSender}>`;
  }

  const replyToHeader = cleanOwnerEmail ? `"${safeDisplayName}" <${cleanOwnerEmail}>` : null;

  return {
    displayName: safeDisplayName,
    ownerEmail: cleanOwnerEmail,
    from: fromHeader,
    replyTo: replyToHeader,
  };
}

function buildPoTextMessage(po, items, shopName, firmInfo = null, ownerEmail = null, ownerPhone = null) {
  const senderName = firmInfo?.legal_name || firmInfo?.trade_name || shopName || 'CyclePro Showroom';
  const lines = [
    `Purchase Order: ${po.po_no}`,
    `From: ${senderName}`,
  ];
  if (firmInfo?.gstin) lines.push(`GSTIN: ${firmInfo.gstin}`);
  if (firmInfo?.address) lines.push(`Address: ${firmInfo.address}`);
  if (ownerPhone) lines.push(`Contact Phone: ${ownerPhone}`);
  if (ownerEmail) lines.push(`Reply-To: ${ownerEmail}`);
  lines.push(`Supplier: ${po.supplier_name || 'Supplier'}`);
  if (po.supplier_phone) lines.push(`Supplier Phone: ${po.supplier_phone}`);
  if (po.supplier_email) lines.push(`Supplier Email: ${po.supplier_email}`);
  lines.push(`Status: ${po.status} | GST Mode: ${po.gst_mode}`);
  lines.push('');
  lines.push('Items:');
  (Array.isArray(items) ? items : []).forEach((it, idx) => {
    const unitLabel = it.unit_code === 'PR' ? `PR (${Number(it.ordered_qty || 0) * 2} PC)` : it.unit_code || 'PC';
    const rate = Number(it.unit_rate || 0);
    const gst = po.gst_mode === 'REGULAR' ? Number(it.gst_rate || 0) : 0;
    const lineSub = round2(Number(it.ordered_qty || 0) * rate);
    const lineTotal = round2(lineSub + (lineSub * gst) / 100);
    lines.push(
      `${idx + 1}. ${it.item_name}${it.sku ? ` [${it.sku}]` : ''} (${it.item_scope || 'ITEM'}) - ${it.ordered_qty} ${unitLabel} @ Rs.${rate.toFixed(2)} (GST ${gst}%) = Rs.${lineTotal.toFixed(2)}`
    );
  });
  lines.push('');
  lines.push(`Subtotal: Rs.${Number(po.subtotal || 0).toFixed(2)}`);
  lines.push(`GST Total: Rs.${Number(po.gst_total || 0).toFixed(2)}`);
  lines.push(`Total Amount: Rs.${Number(po.total_amount || 0).toFixed(2)}`);
  if (po.notes) lines.push(`Notes: ${po.notes}`);
  return lines.join('\n').replace(/\*/g, '');
}

function formatPoDate(val) {
  if (!val) return new Date().toISOString().slice(0, 10);
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function buildPoWhatsAppMessage(po, items, shopInfo = null, firmInfo = null, ownerEmail = null, ownerPhone = null) {
  const senderName = firmInfo?.legal_name || firmInfo?.trade_name || shopInfo?.name || 'CyclePro Showroom';
  const senderAddr = firmInfo?.address || [shopInfo?.address, shopInfo?.city, shopInfo?.state, shopInfo?.pincode].filter(Boolean).join(', ');
  const resolvedPhone = String(ownerPhone || shopInfo?.phone || '').trim() || null;
  const resolvedEmail = isValidEmail(ownerEmail) ? String(ownerEmail).trim() : null;
  const useGst = String(po.gst_mode || 'REGULAR').toUpperCase() === 'REGULAR';
  const isPartial = String(po.status || '').toUpperCase() === 'PARTIAL';
  const sep = '--------------------';

  const headerLines = [
    `Purchase Order: ${po.po_no}`,
    `Status: ${po.status || 'DRAFT'} | GST Mode: ${po.gst_mode || 'REGULAR'} | Date: ${formatPoDate(po.created_at)}`,
  ];

  const fromLines = [`From: ${senderName}`];
  if (firmInfo?.gstin) fromLines.push(`GSTIN: ${firmInfo.gstin}`);
  if (senderAddr) fromLines.push(`Address: ${senderAddr}`);
  if (resolvedPhone) fromLines.push(`Contact Phone: ${resolvedPhone}`);
  if (resolvedEmail) fromLines.push(`Reply-To: ${resolvedEmail}`);

  const supplierLines = [`Supplier: ${po.supplier_name || 'Supplier'}`];
  if (po.supplier_phone) supplierLines.push(`Supplier Phone: ${po.supplier_phone}`);
  if (po.supplier_email) supplierLines.push(`Supplier Email: ${po.supplier_email}`);

  const itemLines = ['Items:'];
  (Array.isArray(items) ? items : []).forEach((it, idx) => {
    const ordered = Number(it.ordered_qty || 0);
    const received = Number(it.received_qty || 0);
    const damaged = Number(it.damaged_qty || 0);
    const pending = Math.max(0, ordered - received - damaged);
    const unitLabel = it.unit_code === 'PR' ? `PR (${ordered * 2} PC)` : it.unit_code || 'PC';
    const rate = Number(it.unit_rate || 0);
    const gst = useGst ? Number(it.gst_rate || 0) : 0;
    const lineSub = round2(ordered * rate);
    const lineTotal = round2(lineSub + (lineSub * gst) / 100);
    itemLines.push(
      `${idx + 1}. ${it.item_name}${it.sku ? ` [${it.sku}]` : ''} (${it.item_scope || 'ITEM'}) - ${ordered} ${unitLabel} @ Rs.${rate.toFixed(2)} (GST ${gst}%) = Rs.${lineTotal.toFixed(2)}`
    );
    if (isPartial || (received > 0 && pending > 0) || (damaged > 0 && pending > 0)) {
      itemLines.push(
        `   Received: ${received} | Damaged: ${damaged} | Pending: ${pending}`
      );
    }
  });

  const totalLines = [
    `Subtotal: Rs.${Number(po.subtotal || 0).toFixed(2)}`,
    `GST Total: Rs.${Number(po.gst_total || 0).toFixed(2)}`,
    `Total Amount: Rs.${Number(po.total_amount || 0).toFixed(2)}`,
  ];
  if (po.notes) totalLines.push(`Notes: ${po.notes}`);

  const replyParts = [resolvedPhone, resolvedEmail].filter(Boolean);
  const closingLine =
    replyParts.length > 0
      ? `Please confirm availability & dispatch. Reply to: ${replyParts.join(' | ')}`
      : 'Please confirm availability & dispatch.';

  return [
    headerLines.join('\n'),
    sep,
    fromLines.join('\n'),
    '',
    supplierLines.join('\n'),
    sep,
    itemLines.join('\n'),
    sep,
    totalLines.join('\n'),
    '',
    closingLine,
  ]
    .join('\n')
    .replace(/\*/g, '');
}

function buildPoHtmlMessage(po, items, shopInfo = null, firmInfo = null, ownerEmail = null) {
  const senderName = firmInfo?.legal_name || firmInfo?.trade_name || shopInfo?.name || 'CyclePro Showroom';
  const senderAddr = firmInfo?.address || [shopInfo?.address, shopInfo?.city, shopInfo?.state, shopInfo?.pincode].filter(Boolean).join(', ');
  const senderGstin = firmInfo?.gstin || '';
  const senderPhone = shopInfo?.phone || '';
  const useGst = String(po.gst_mode || 'REGULAR').toUpperCase() === 'REGULAR';

  const rowsHtml = (Array.isArray(items) ? items : [])
    .map((it, idx) => {
      const qty = Number(it.ordered_qty || 0);
      const rate = Number(it.unit_rate || 0);
      const gst = useGst ? Number(it.gst_rate || 0) : 0;
      const lineSub = round2(qty * rate);
      const lineGst = round2((lineSub * gst) / 100);
      const lineTot = round2(lineSub + lineGst);
      const unitLabel = it.unit_code === 'PR' ? `PR (${qty * 2} PC)` : it.unit_code || 'PC';
      return `<tr style="border-bottom:1px solid #e2e8f0;background:${idx % 2 === 1 ? '#f8fafc' : '#ffffff'};">
        <td style="padding:8px 10px;text-align:center;color:#475569;">${idx + 1}</td>
        <td style="padding:8px 10px;color:#0f172a;">
          <strong>${escapeHtml(it.item_name || 'Item')}</strong>
          ${it.sku ? `<div style="font-size:11px;color:#64748b;font-family:monospace;">SKU: ${escapeHtml(it.sku)}</div>` : ''}
        </td>
        <td style="padding:8px 10px;text-align:center;color:#334155;font-family:monospace;font-size:12px;">${escapeHtml(it.hsn_code || '-')}</td>
        <td style="padding:8px 10px;text-align:center;font-size:11px;color:#334155;">${escapeHtml(it.item_scope || 'ITEM')}</td>
        <td style="padding:8px 10px;text-align:center;color:#0f172a;">${escapeHtml(qty)} ${escapeHtml(unitLabel)}</td>
        <td style="padding:8px 10px;text-align:right;color:#0f172a;">Rs.${rate.toFixed(2)}</td>
        <td style="padding:8px 10px;text-align:center;color:#334155;">${gst.toFixed(1)}%</td>
        <td style="padding:8px 10px;text-align:right;font-weight:700;color:#0f172a;">Rs.${lineTot.toFixed(2)}</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Purchase Order ${escapeHtml(po.po_no)}</title></head>
<body style="margin:0;padding:16px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <div style="max-width:740px;margin:0 auto;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
    <div style="background:#0F3D91;color:#ffffff;padding:18px 22px;">
      <table style="width:100%;border-collapse:collapse;">
        <tr>
          <td style="vertical-align:top;">
            <div style="font-size:18px;font-weight:700;">${escapeHtml(senderName)}</div>
            ${senderAddr ? `<div style="font-size:12px;color:#dbeafe;margin-top:4px;">${escapeHtml(senderAddr)}</div>` : ''}
            <div style="font-size:12px;color:#dbeafe;margin-top:2px;">
              ${[senderGstin ? `GSTIN: ${escapeHtml(senderGstin)}` : '', senderPhone ? `Ph: ${escapeHtml(senderPhone)}` : '', ownerEmail ? `Email: ${escapeHtml(ownerEmail)}` : ''].filter(Boolean).join(' &nbsp;|&nbsp; ')}
            </div>
          </td>
          <td style="text-align:right;vertical-align:top;white-space:nowrap;">
            <div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#bfdbfe;">Purchase Order</div>
            <div style="font-size:18px;font-weight:700;margin-top:2px;font-family:monospace;">${escapeHtml(po.po_no)}</div>
            <div style="font-size:11px;margin-top:4px;">
              <span style="background:#ffffff;color:#0F3D91;padding:2px 8px;border-radius:999px;font-weight:700;">${escapeHtml(po.status || 'DRAFT')}</span>
              <span style="margin-left:6px;color:#dbeafe;">GST: ${escapeHtml(po.gst_mode || 'REGULAR')}</span>
            </div>
          </td>
        </tr>
      </table>
    </div>

    <div style="padding:18px 22px;">
      <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px 14px;margin-bottom:16px;">
        <div style="font-size:11px;text-transform:uppercase;color:#64748b;font-weight:700;margin-bottom:4px;">Supplier Details</div>
        <div style="font-size:14px;font-weight:700;color:#0f172a;">${escapeHtml(po.supplier_name || 'Supplier')}</div>
        <div style="font-size:12px;color:#475569;margin-top:2px;">
          ${[po.supplier_phone ? `Phone: ${escapeHtml(po.supplier_phone)}` : '', po.supplier_email ? `Email: ${escapeHtml(po.supplier_email)}` : '', po.supplier_state ? `State: ${escapeHtml(po.supplier_state)}` : ''].filter(Boolean).join(' &nbsp;|&nbsp; ') || '-'}
        </div>
      </div>

      <table style="width:100%;border-collapse:collapse;border:1px solid #cbd5e1;font-size:12px;">
        <thead>
          <tr style="background:#eff6ff;border-bottom:2px solid #cbd5e1;color:#1e3a8a;">
            <th style="padding:8px 10px;text-align:center;width:36px;">#</th>
            <th style="padding:8px 10px;text-align:left;">Item / SKU</th>
            <th style="padding:8px 10px;text-align:center;">HSN</th>
            <th style="padding:8px 10px;text-align:center;">Type</th>
            <th style="padding:8px 10px;text-align:center;">Qty / Unit</th>
            <th style="padding:8px 10px;text-align:right;">Rate</th>
            <th style="padding:8px 10px;text-align:center;">GST</th>
            <th style="padding:8px 10px;text-align:right;">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="8" style="padding:12px;text-align:center;color:#64748b;">No line items</td></tr>`}
        </tbody>
      </table>

      <table style="width:280px;margin:14px 0 0 auto;border-collapse:collapse;font-size:13px;">
        <tr>
          <td style="padding:4px 8px;color:#475569;">Subtotal</td>
          <td style="padding:4px 8px;text-align:right;color:#0f172a;">Rs.${Number(po.subtotal || 0).toFixed(2)}</td>
        </tr>
        <tr>
          <td style="padding:4px 8px;color:#475569;">GST Total</td>
          <td style="padding:4px 8px;text-align:right;color:#0f172a;">Rs.${Number(po.gst_total || 0).toFixed(2)}</td>
        </tr>
        <tr style="border-top:2px solid #0F3D91;background:#eff6ff;">
          <td style="padding:8px;font-weight:700;color:#0F3D91;">Grand Total</td>
          <td style="padding:8px;text-align:right;font-weight:700;color:#0F3D91;">Rs.${Number(po.total_amount || 0).toFixed(2)}</td>
        </tr>
      </table>

      ${po.notes ? `<div style="margin-top:16px;padding:10px 12px;border-left:3px solid #0F3D91;background:#f8fafc;font-size:12px;color:#334155;"><strong>Notes:</strong> ${escapeHtml(po.notes)}</div>` : ''}

      <div style="margin-top:18px;padding-top:12px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
        Please confirm availability and expected dispatch date${ownerEmail ? ` by replying to <a href="mailto:${escapeHtml(ownerEmail)}" style="color:#0F3D91;">${escapeHtml(ownerEmail)}</a>` : ''}.
      </div>
    </div>
  </div>
</body>
</html>`;
}

async function fetchPoWithItems(client, shopId, firmId, poId) {
  const poRes = await client.query(
    `SELECT po.*,
            COALESCE(s.supplier_name, s.name) AS supplier_name,
            COALESCE(s.supply_scope, 'CYCLE') AS supplier_supply_scope,
            s.state AS supplier_state,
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
    `SELECT poi.*,
            sp.sku AS linked_sku,
            sp.name AS linked_part_name,
            COALESCE(cv.sku_code, cv.sku) AS variant_sku,
            COALESCE(cv.size, cv.wheel_size) AS variant_size,
            cv.color AS variant_color,
            cv.mrp AS variant_mrp,
            COALESCE(cv.default_selling_price, cv.mrp) AS variant_selling_price,
            cm.name AS model_name,
            cm.is_electric,
            b.name AS brand_name
     FROM purchase_order_items poi
     LEFT JOIN spare_parts sp ON sp.id = poi.spare_part_id
     LEFT JOIN cycle_variants cv ON cv.id = poi.variant_id AND cv.shop_id = poi.shop_id
     LEFT JOIN cycle_models cm ON cm.id = cv.model_id
     LEFT JOIN brands b ON b.id = cm.brand_id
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
              (SELECT COALESCE(json_agg(item_row ORDER BY item_row.created_at ASC), '[]'::json)
               FROM (
                 SELECT poi.*,
                        cm.name AS model_name,
                        cm.is_electric,
                        b.name AS brand_name,
                        COALESCE(cv.size, cv.wheel_size) AS variant_size,
                        cv.color AS variant_color,
                        COALESCE(cv.sku_code, cv.sku) AS variant_sku
                 FROM purchase_order_items poi
                 LEFT JOIN cycle_variants cv ON cv.id = poi.variant_id AND cv.shop_id = poi.shop_id
                 LEFT JOIN cycle_models cm ON cm.id = cv.model_id
                 LEFT JOIN brands b ON b.id = cm.brand_id
                 WHERE poi.po_id = po.id AND poi.shop_id = po.shop_id
               ) item_row) AS items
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

function normalizePoLine(it, i, scope, gstMode) {
  const itemScope = String(it?.item_scope || (scope === 'CYCLE' ? 'CYCLE' : 'SPARE_PARTS')).trim().toUpperCase();
  const itemName = String(it?.item_name || '').trim();
  const unitCode = String(it?.unit_code || 'PC').trim().toUpperCase();
  const orderedQty = Number(it?.ordered_qty ?? it?.qty ?? it?.quantity);
  const unitRate = extractUnitRate(it);
  const gstRate = gstMode === 'REGULAR' ? Number(it?.gst_rate ?? 0) : 0;
  const sellingPrice = it?.selling_price === undefined || it?.selling_price === null || it?.selling_price === '' ? 0 : Number(it.selling_price);
  const variantId = it?.variant_id ? String(it.variant_id).trim() : null;
  const sparePartId = it?.spare_part_id ? String(it.spare_part_id).trim() : null;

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
  if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
    throw makeError(`Item ${i + 1}: selling_price must be non-negative`, 400);
  }
  if (variantId && !UUID_REGEX.test(variantId)) {
    throw makeError(`Item ${i + 1}: invalid variant_id`, 400);
  }
  if (sparePartId && !UUID_REGEX.test(sparePartId)) {
    throw makeError(`Item ${i + 1}: invalid spare_part_id`, 400);
  }

  const lineSub = round2(orderedQty * unitRate);
  const lineGst = round2((lineSub * gstRate) / 100);

  return {
    id: it?.id && UUID_REGEX.test(String(it.id)) ? String(it.id) : null,
    item_scope: itemScope,
    spare_part_id: itemScope === 'SPARE_PARTS' ? sparePartId : null,
    variant_id: itemScope === 'CYCLE' ? variantId : null,
    sku: String(it?.sku || '').trim() || null,
    item_name: itemName,
    hsn_code: String(it?.hsn_code || '').trim() || (itemScope === 'CYCLE' ? '87120010' : '87149990'),
    unit_code: unitCode,
    ordered_qty: orderedQty,
    unit_rate: round2(unitRate),
    gst_rate: round2(gstRate),
    selling_price: round2(sellingPrice),
    lineSub,
    lineGst,
  };
}

async function validateVariantIdsForShop(client, shopId, normalizedItems) {
  const variantIds = [...new Set(normalizedItems.map((it) => it.variant_id).filter(Boolean))];
  if (variantIds.length === 0) return;
  const vRes = await client.query(
    `SELECT id FROM cycle_variants WHERE shop_id = $1 AND id = ANY($2::uuid[])`,
    [shopId, variantIds]
  );
  const found = new Set(vRes.rows.map((r) => String(r.id)));
  for (const vid of variantIds) {
    if (!found.has(String(vid))) {
      throw makeError(`Cycle variant not found for this shop: ${vid}`, 400);
    }
  }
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
    const line = normalizePoLine(it, i, scope, gstMode);
    subtotal = round2(subtotal + line.lineSub);
    gstTotal = round2(gstTotal + line.lineGst);
    return { ...line, id: crypto.randomUUID() };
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

    await validateVariantIdsForShop(client, shopId, normalizedItems);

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

async function updatePurchaseOrder({ shopId, firmId = null, poId, payload }) {
  return withShopRls(shopId, async (client) => {
    const lockRes = await client.query(
      `SELECT id FROM purchase_orders
       WHERE shop_id = $1 AND id = $2
         AND ($3::uuid IS NULL OR firm_id IS NULL OR firm_id = $3::uuid)
       FOR UPDATE`,
      [shopId, poId, firmId || null]
    );
    if (lockRes.rows.length === 0) throw makeError('Purchase order not found', 404);

    const existing = await fetchPoWithItems(client, shopId, firmId, poId);
    if (!existing) throw makeError('Purchase order not found', 404);
    if (['RECEIVED', 'CANCELLED'].includes(existing.po.status)) {
      throw makeError(`PO in status ${existing.po.status} cannot be edited`, 409);
    }

    const nextScope = payload?.scope ? String(payload.scope).trim().toUpperCase() : existing.po.scope;
    const nextGstMode = payload?.gst_mode ? String(payload.gst_mode).trim().toUpperCase() : existing.po.gst_mode;
    const nextStatus = payload?.status ? String(payload.status).trim().toUpperCase() : existing.po.status;
    if (!VALID_SCOPES.has(nextScope)) throw makeError('scope must be CYCLE, SPARE_PARTS, or BOTH', 400);
    if (!VALID_GST_MODES.has(nextGstMode)) throw makeError('gst_mode must be REGULAR, COMPOSITION, or NON_GST', 400);
    if (!['DRAFT', 'SENT', 'PARTIAL'].includes(nextStatus)) {
      throw makeError('Edited PO status must be DRAFT, SENT, or PARTIAL', 400);
    }

    const nextPhone = payload?.supplier_phone !== undefined ? (String(payload.supplier_phone || '').trim() || null) : existing.po.supplier_phone;
    const nextEmail = payload?.supplier_email !== undefined ? (String(payload.supplier_email || '').trim() || null) : existing.po.supplier_email;
    const nextNotes = payload?.notes !== undefined ? (String(payload.notes || '').trim().slice(0, 1000) || null) : existing.po.notes;

    const existingById = new Map(existing.items.map((it) => [String(it.id), it]));

    if (Array.isArray(payload?.items)) {
      if (payload.items.length === 0) throw makeError('At least one PO line item is required', 400);
      const normalized = payload.items.map((it, i) => normalizePoLine(it, i, nextScope, nextGstMode));

      const needsSpareScope = nextScope !== 'CYCLE' || normalized.some((it) => it.item_scope === 'SPARE_PARTS');
      const currentSupScope = String(existing.po.supplier_supply_scope || 'CYCLE').toUpperCase();
      if (needsSpareScope && !['SPARE_PARTS', 'BOTH'].includes(currentSupScope)) {
        if (payload?.enable_supplier_both) {
          await client.query(
            `UPDATE suppliers SET supply_scope = 'BOTH', updated_at = NOW() WHERE id = $1 AND shop_id = $2`,
            [existing.po.supplier_id, shopId]
          );
        } else {
          throw makeError(
            `Supplier "${existing.po.supplier_name}" is CYCLE-only. Enable BOTH scope to save SPARE_PARTS items.`,
            400,
            'SUPPLIER_SCOPE_MISMATCH'
          );
        }
      }

      await validateVariantIdsForShop(client, shopId, normalized);

      const keptIds = new Set();
      for (const it of normalized) {
        if (it.id && existingById.has(it.id)) {
          const prev = existingById.get(it.id);
          const alreadyProcessed = Number(prev.received_qty || 0) + Number(prev.damaged_qty || 0);
          if (it.ordered_qty < alreadyProcessed) {
            throw makeError(
              `Item "${it.item_name}": ordered_qty (${it.ordered_qty}) cannot be less than already received/damaged (${alreadyProcessed})`,
              400
            );
          }
          keptIds.add(it.id);
          await client.query(
            `UPDATE purchase_order_items
             SET item_scope = $3, spare_part_id = $4, variant_id = $5, sku = $6,
                 item_name = $7, hsn_code = $8, unit_code = $9, ordered_qty = $10,
                 unit_rate = $11, gst_rate = $12, selling_price = $13
             WHERE shop_id = $1 AND id = $2`,
            [
              shopId, it.id, it.item_scope, it.spare_part_id, it.variant_id, it.sku,
              it.item_name, it.hsn_code, it.unit_code, it.ordered_qty,
              it.unit_rate, it.gst_rate, it.selling_price,
            ]
          );
        } else {
          const newId = crypto.randomUUID();
          keptIds.add(newId);
          await client.query(
            `INSERT INTO purchase_order_items (
               id, shop_id, po_id, item_scope, spare_part_id, variant_id, sku,
               item_name, hsn_code, unit_code, ordered_qty, unit_rate, gst_rate, selling_price
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [
              newId, shopId, poId, it.item_scope, it.spare_part_id, it.variant_id, it.sku,
              it.item_name, it.hsn_code, it.unit_code, it.ordered_qty,
              it.unit_rate, it.gst_rate, it.selling_price,
            ]
          );
        }
      }

      for (const prev of existing.items) {
        if (!keptIds.has(String(prev.id))) {
          const alreadyProcessed = Number(prev.received_qty || 0) + Number(prev.damaged_qty || 0);
          if (alreadyProcessed > 0) {
            throw makeError(
              `Cannot remove item "${prev.item_name}" because ${alreadyProcessed} unit(s) were already received/damaged`,
              400
            );
          }
          await client.query(`DELETE FROM purchase_order_items WHERE shop_id = $1 AND id = $2`, [shopId, prev.id]);
        }
      }
    }

    await client.query(
      `UPDATE purchase_orders
       SET scope = $3, gst_mode = $4, status = $5, supplier_phone = $6, supplier_email = $7, notes = $8, updated_at = NOW()
       WHERE shop_id = $1 AND id = $2`,
      [shopId, poId, nextScope, nextGstMode, nextStatus, nextPhone, nextEmail, nextNotes]
    );

    await recomputeAndPersistPoTotals(client, shopId, poId, nextGstMode);
    const updated = await fetchPoWithItems(client, shopId, firmId, poId);
    return { ...updated.po, items: updated.items };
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
    const shopRes = await client.query(
      `SELECT s.id, s.name, s.phone, s.email, s.address, s.city, s.state, s.pincode,
              o.email AS owner_email, o.phone AS owner_phone, o.full_name AS owner_name
       FROM shops s
       LEFT JOIN owners o ON o.id = s.owner_id
       WHERE s.id = $1
       LIMIT 1`,
      [shopId]
    );
    const shopRow = shopRes.rows[0] || null;
    const firmRow = await resolveActiveFirm(client, shopId, full.po.firm_id || firmId);
    let resolvedOwnerEmail =
      (isValidEmail(shopRow?.email) ? shopRow.email.trim() : null) ||
      (isValidEmail(shopRow?.owner_email) ? shopRow.owner_email.trim() : null);
    let resolvedOwnerPhone =
      String(shopRow?.phone || '').trim() || String(shopRow?.owner_phone || '').trim() || null;

    if (!resolvedOwnerEmail) {
      const ownerUserRes = await client.query(
        `SELECT u.email, u.phone
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.shop_id = $1 AND UPPER(r.name) = 'OWNER' AND u.email IS NOT NULL AND TRIM(u.email) <> ''
         ORDER BY u.created_at ASC
         LIMIT 1`,
        [shopId]
      );
      if (isValidEmail(ownerUserRes.rows[0]?.email)) {
        resolvedOwnerEmail = ownerUserRes.rows[0].email.trim();
      }
      if (!resolvedOwnerPhone && ownerUserRes.rows[0]?.phone) {
        resolvedOwnerPhone = String(ownerUserRes.rows[0].phone).trim() || null;
      }
    }

    return {
      ...full,
      shop: shopRow,
      firm: firmRow,
      shopName: firmRow?.legal_name || firmRow?.trade_name || shopRow?.name || 'CyclePro Showroom',
      ownerEmail: resolvedOwnerEmail,
      ownerPhone: resolvedOwnerPhone,
    };
  });
  if (!loaded) throw makeError('Purchase order not found', 404);

  const messageText = buildPoTextMessage(loaded.po, loaded.items, loaded.shopName, loaded.firm, loaded.ownerEmail, loaded.ownerPhone);
  const waMessageText = buildPoWhatsAppMessage(loaded.po, loaded.items, loaded.shop, loaded.firm, loaded.ownerEmail, loaded.ownerPhone);
  const messageHtml = buildPoHtmlMessage(loaded.po, loaded.items, loaded.shop, loaded.firm, loaded.ownerEmail);
  const subject = `Purchase Order ${loaded.po.po_no} - ${loaded.shopName}`;
  let dispatchResult = {};
  let logEntry = null;

  if (ch === 'WHATSAPP') {
    const rawPhone = toOverride || loaded.po.supplier_phone || '';
    const norm = normalizeIndianMobile(rawPhone);
    if (!norm) {
      throw makeError('Valid 10-digit supplier mobile number is required for WhatsApp dispatch', 400, 'INVALID_MOBILE');
    }
    const waUrl = `https://wa.me/${norm.waPhone}?text=${encodeURIComponent(waMessageText)}`;
    const cloudPhoneNumberId = String(process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID || '').trim();
    const cloudAccessToken = String(process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || '').trim();
    const relayUrl = String(process.env.WHATSAPP_RELAY_URL || '').trim();
    const relayToken = String(process.env.WHATSAPP_RELAY_TOKEN || '').trim();

    let sentMode = 'WA_LINK';
    let sentStatus = 'READY_TO_SEND';
    let providerNote = note || null;

    if (cloudPhoneNumberId && cloudAccessToken && typeof fetch === 'function') {
      try {
        const metaResp = await fetch(`https://graph.facebook.com/v20.0/${cloudPhoneNumberId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cloudAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: norm.waPhone,
            type: 'text',
            text: { body: waMessageText },
          }),
        });
        if (metaResp.ok) {
          sentMode = 'META_CLOUD';
          sentStatus = 'SENT';
        } else {
          sentStatus = 'CLOUD_FAILED_FALLBACK';
          providerNote = `Meta Cloud HTTP ${metaResp.status}`;
        }
      } catch (err) {
        sentStatus = 'CLOUD_FAILED_FALLBACK';
        providerNote = String(err.message || 'Meta Cloud unavailable').slice(0, 180);
      }
    } else if (relayUrl && typeof fetch === 'function') {
      try {
        const relayResp = await fetch(relayUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(relayToken ? { Authorization: `Bearer ${relayToken}` } : {}),
          },
          body: JSON.stringify({
            to: norm.waPhone,
            message: waMessageText,
            po_no: loaded.po.po_no,
            shop_name: loaded.shopName,
            owner_email: loaded.ownerEmail || null,
            owner_phone: loaded.ownerPhone || null,
          }),
        });
        if (relayResp.ok) {
          sentMode = 'RELAY';
          sentStatus = 'SENT';
        } else {
          sentStatus = 'RELAY_FAILED_FALLBACK';
          providerNote = `Relay HTTP ${relayResp.status}`;
        }
      } catch (err) {
        sentStatus = 'RELAY_FAILED_FALLBACK';
        providerNote = String(err.message || 'Relay unavailable').slice(0, 180);
      }
    }

    logEntry = {
      channel: 'WHATSAPP',
      to: norm.display,
      owner_email: loaded.ownerEmail || null,
      owner_phone: loaded.ownerPhone || null,
      message: waMessageText,
      mode: sentMode,
      status: sentStatus,
      note: providerNote,
      at: new Date().toISOString(),
    };
    dispatchResult = {
      ok: true,
      mode: sentMode,
      status: sentStatus,
      wa_url: waUrl,
      message: waMessageText,
      to: norm.waPhone,
      owner_email: loaded.ownerEmail || null,
      owner_phone: loaded.ownerPhone || null,
    };
  } else {
    const email = String(toOverride || loaded.po.supplier_email || '').trim();
    if (!isValidEmail(email)) {
      throw makeError('Valid supplier email address is required for Email dispatch', 400, 'INVALID_EMAIL');
    }
    const smtpUser = String(process.env.SMTP_USER || '').trim();
    const smtpPass = String(process.env.SMTP_PASS || '').trim();
    const smtpHost = String(process.env.SMTP_HOST || '').trim() || 'smtp.gmail.com';
    const smtpPort = Number(process.env.SMTP_PORT || 465);
    const senderInfo = resolvePoSenderInfo({
      shop: loaded.shop,
      firm: loaded.firm,
      ownerEmail: loaded.ownerEmail,
      smtpFrom: process.env.SMTP_FROM || '',
      smtpUser,
      allowOwnerFrom: String(process.env.SMTP_ALLOW_OWNER_FROM || '').trim().toLowerCase() === 'true',
    });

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
          from: senderInfo.from,
          ...(senderInfo.replyTo ? { replyTo: senderInfo.replyTo } : {}),
          to: email,
          subject,
          text: messageText,
          html: messageHtml,
        });
        logEntry = {
          channel: 'EMAIL',
          to: email,
          reply_to: senderInfo.ownerEmail || null,
          mode: 'SMTP',
          status: 'SENT',
          note: note || null,
          at: new Date().toISOString(),
        };
        dispatchResult = {
          ok: true,
          mode: 'SMTP',
          to: email,
          from: senderInfo.from,
          reply_to: senderInfo.replyTo,
          subject,
          message: messageText,
          html: messageHtml,
        };
      } catch (mailErr) {
        const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
        logEntry = {
          channel: 'EMAIL',
          to: email,
          reply_to: senderInfo.ownerEmail || null,
          mode: 'MAILTO_FALLBACK',
          status: 'SMTP_FAILED_FALLBACK',
          note: String(mailErr.message || 'SMTP unavailable').slice(0, 180),
          at: new Date().toISOString(),
        };
        dispatchResult = {
          ok: true,
          mode: 'MAILTO_FALLBACK',
          mailto_url: mailtoUrl,
          to: email,
          from: senderInfo.from,
          reply_to: senderInfo.replyTo,
          subject,
          message: messageText,
          html: messageHtml,
        };
      }
    } else {
      const mailtoUrl = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(messageText)}`;
      logEntry = {
        channel: 'EMAIL',
        to: email,
        reply_to: senderInfo.ownerEmail || null,
        mode: 'MAILTO_FALLBACK',
        status: 'READY_TO_SEND',
        note: note || null,
        at: new Date().toISOString(),
      };
      dispatchResult = {
        ok: true,
        mode: 'MAILTO_FALLBACK',
        mailto_url: mailtoUrl,
        to: email,
        from: senderInfo.from,
        reply_to: senderInfo.replyTo,
        subject,
        message: messageText,
        html: messageHtml,
      };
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

function normalizeCycleUnitsInput(line) {
  if (Array.isArray(line.units) && line.units.length > 0) {
    return line.units;
  }
  if (Array.isArray(line.frame_numbers) && line.frame_numbers.length > 0) {
    return line.frame_numbers.map((fn) => ({ frame_number: fn }));
  }
  if (typeof line.frame_numbers === 'string' && line.frame_numbers.trim()) {
    return line.frame_numbers
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((fn) => ({ frame_number: fn }));
  }
  return [];
}

function parseOptionalPositiveNum(val) {
  if (val === '' || val === undefined || val === null) return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function normalizeIsoDate(val, fieldName) {
  const s = String(val || '').trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    throw makeError(`Transport ${fieldName} must be in YYYY-MM-DD format`, 400);
  }
  return s;
}

function normalizeTransportPayload(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const podStatusRaw = String(raw.pod_status || 'PENDING').trim().toUpperCase();
  const podStatus = VALID_POD_STATUS.has(podStatusRaw) ? podStatusRaw : 'PENDING';
  const freightAmount = raw.freight_amount === '' || raw.freight_amount === undefined || raw.freight_amount === null
    ? 0
    : Number(raw.freight_amount);
  if (!Number.isFinite(freightAmount) || freightAmount < 0) {
    throw makeError('Transport freight_amount must be non-negative', 400);
  }

  const normalized = {
    transporter_name: String(raw.transporter_name || '').trim() || null,
    gr_rr_gcn_no: String(raw.gr_rr_gcn_no || raw.lr_gr_number || '').trim() || null,
    gr_rr_date: normalizeIsoDate(raw.gr_rr_date, 'gr_rr_date'),
    booking_id: String(raw.booking_id || raw.order_id || '').trim() || null,
    origin_city: String(raw.origin_city || '').trim() || null,
    destination_city: String(raw.destination_city || '').trim() || null,
    transit_risk: String(raw.transit_risk || '').trim() || null,
    dimensions_lbh: String(raw.dimensions_lbh || '').trim() || null,
    vehicle_no: String(raw.vehicle_no || raw.vehicle_number || '').trim().toUpperCase() || null,
    station: String(raw.station || '').trim() || null,
    pvt_marka: String(raw.pvt_marka || '').trim() || null,
    nag_packages: parseOptionalPositiveNum(raw.nag_packages),
    actual_weight: parseOptionalPositiveNum(raw.actual_weight),
    volumetric_weight: parseOptionalPositiveNum(raw.volumetric_weight),
    charged_weight: parseOptionalPositiveNum(raw.charged_weight),
    freight_mode: String(raw.freight_mode || 'TO_PAY').trim() || 'TO_PAY',
    freight_amount: round2(freightAmount),
    pod_status: podStatus,
    pod_date: normalizeIsoDate(raw.pod_date, 'pod_date'),
  };

  const hasData = Boolean(
    normalized.transporter_name ||
      normalized.gr_rr_gcn_no ||
      normalized.booking_id ||
      normalized.origin_city ||
      normalized.destination_city ||
      normalized.vehicle_no ||
      normalized.station ||
      normalized.pvt_marka ||
      normalized.nag_packages ||
      normalized.charged_weight ||
      normalized.dimensions_lbh ||
      normalized.freight_amount > 0 ||
      normalized.pod_status !== 'PENDING'
  );
  return hasData ? normalized : null;
}

async function receivePurchaseOrder({ shopId, firmId = null, userId, role, poId, payload }) {
  const idempotencyKey = String(payload?.idempotency_key || '').trim();
  const invoiceNumber = String(payload?.invoice_number || '').trim();
  const receivedLines = Array.isArray(payload?.items) ? payload.items : [];
  if (!idempotencyKey) throw makeError('idempotency_key is required for GRN stock-in', 400);
  if (receivedLines.length === 0) throw makeError('At least one line item is required to receive PO', 400);

  const transportData = normalizeTransportPayload(payload?.transport);
  const invDate = String(payload?.invoice_date || payload?.received_date || '').trim() || new Date().toISOString().slice(0, 10);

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
      cycle_purchase: null,
      cycle_units: [],
      transport: null,
    };
  }

  const itemMap = new Map(loaded.items.map((it) => [String(it.id), it]));
  const spareGrnItems = [];
  const cycleGrnLines = [];
  const itemUpdates = [];
  const seenFrames = new Set();

  // Pass 1: Validate all lines (both SPARE_PARTS and CYCLE) before mutating any DB table
  for (let i = 0; i < receivedLines.length; i += 1) {
    const line = receivedLines[i] || {};
    const poItem = itemMap.get(String(line.po_item_id || line.id || ''));
    if (!poItem) throw makeError(`Line ${i + 1}: matching PO item not found`, 400);

    const recQty = Number(line.received_qty ?? 0);
    const dmgQty = Number(line.damaged_qty ?? 0);
    const unitRate = extractUnitRate(line.unit_rate !== undefined || line.rate !== undefined ? line : poItem);
    const gstRate = loaded.po.gst_mode === 'REGULAR' ? Number(line.gst_rate ?? poItem.gst_rate ?? 0) : 0;
    const sellingPrice = Number(line.selling_price ?? poItem.selling_price ?? 0);
    const mrp = line.mrp === undefined || line.mrp === null || line.mrp === '' ? null : Number(line.mrp);
    const transportPerUnit = Number(line.transport_cost_per_unit ?? 0);
    const fittingPerUnit = Number(line.fitting_cost_per_unit ?? 0);
    const accPerUnit = Number(line.accessories_cost_per_unit ?? 0);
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
    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      throw makeError(`Line ${i + 1}: selling_price must be non-negative`, 400);
    }
    if (mrp !== null && (!Number.isFinite(mrp) || mrp < 0)) {
      throw makeError(`Line ${i + 1}: mrp must be non-negative`, 400);
    }
    if (
      !Number.isFinite(transportPerUnit) || transportPerUnit < 0 ||
      !Number.isFinite(fittingPerUnit) || fittingPerUnit < 0 ||
      !Number.isFinite(accPerUnit) || accPerUnit < 0
    ) {
      throw makeError(`Line ${i + 1}: landing cost add-ons must be non-negative`, 400);
    }

    let sparePartId = line.spare_part_id || poItem.spare_part_id || null;
    let variantId = line.variant_id || poItem.variant_id || null;

    if (poItem.item_scope === 'CYCLE' && recQty > 0) {
      if (!variantId || !UUID_REGEX.test(String(variantId))) {
        throw makeError(
          `Line ${i + 1} (${poItem.item_name}): select a Cycle Variant before confirming stock-in`,
          400
        );
      }
      const rawUnits = normalizeCycleUnitsInput(line);
      if (rawUnits.length > 0 && rawUnits.length !== recQty) {
        throw makeError(
          `Line ${i + 1} (${poItem.item_name}): expected ${recQty} unit entries (got ${rawUnits.length})`,
          400,
          'FRAME_NUMBERS_REQUIRED'
        );
      }
      const unitEntries =
        rawUnits.length === recQty
          ? rawUnits
          : Array.from({ length: recQty }, () => ({ frame_number: '' }));
      const preparedUnits = unitEntries.map((u) => {
        const frameNumber = String(u?.frame_number || '').trim().toUpperCase();
        if (frameNumber) {
          if (seenFrames.has(frameNumber)) {
            throw makeError(
              `Duplicate Frame / Chassis No. in GRN payload: ${frameNumber}`,
              409,
              'DUPLICATE_FRAME'
            );
          }
          seenFrames.add(frameNumber);
        }
        return {
          id: crypto.randomUUID(),
          frame_number: frameNumber || null,
          is_auto_serial: !frameNumber,
          battery_no: String(u?.battery_no || u?.battery_serial || '').trim() || null,
          charger_no: String(u?.charger_no || u?.charger_serial || '').trim() || null,
          motor_no: String(u?.motor_no || u?.motor_serial || '').trim() || null,
          mrp: u?.mrp !== undefined && u?.mrp !== '' ? Number(u.mrp) : mrp,
          selling_price: u?.selling_price !== undefined && u?.selling_price !== '' ? Number(u.selling_price) : null,
        };
      });

      const remainingOrdered = Math.max(
        recQty,
        Number(poItem.ordered_qty || 0) - Number(poItem.received_qty || 0) - Number(poItem.damaged_qty || 0)
      );
      cycleGrnLines.push({
        po_item_id: poItem.id,
        item_name: poItem.item_name,
        variant_id: variantId,
        hsn_code: String(line.hsn_code || poItem.hsn_code || '87120010').trim() || '87120010',
        invoiced_qty: remainingOrdered,
        received_qty: recQty,
        unit_rate: round2(unitRate),
        gst_rate: round2(gstRate),
        selling_price: round2(sellingPrice),
        mrp: mrp !== null ? round2(mrp) : null,
        transport_cost_per_unit: round2(transportPerUnit),
        fitting_cost_per_unit: round2(fittingPerUnit),
        accessories_cost_per_unit: round2(accPerUnit),
        units: preparedUnits,
      });
    }

    if (poItem.item_scope === 'SPARE_PARTS' && recQty > 0) {
      if (!sparePartId && !sku) {
        throw makeError(
          `Line ${i + 1} (${poItem.item_name}): select a Spare Part or provide SKU to stock in`,
          400
        );
      }
      spareGrnItems.push({
        po_item_id: poItem.id,
        po_item_name: poItem.item_name,
        po_item_hsn: poItem.hsn_code,
        spare_part_id: sparePartId,
        sku,
        unit_code: unitCode,
        qty: recQty,
        free_qty: 0,
        purchase_price: round2(unitRate),
        discount_amount: 0,
        gst_rate: round2(gstRate),
        selling_price: round2(sellingPrice),
        hsn_code: poItem.hsn_code || null,
      });
    }

    itemUpdates.push({
      id: poItem.id,
      spare_part_id: sparePartId,
      variant_id: poItem.item_scope === 'CYCLE' ? variantId : poItem.variant_id,
      sku,
      unit_code: unitCode,
      received_qty: recQty,
      damaged_qty: dmgQty,
      unit_rate: round2(unitRate),
      gst_rate: round2(gstRate),
      selling_price: round2(sellingPrice),
    });
  }

  // Pre-check cycle variants, E-Cycle required serials, and duplicate frame/battery/motor serials in DB
  if (cycleGrnLines.length > 0) {
    await withShopRls(shopId, async (client) => {
      await validateVariantIdsForShop(client, shopId, cycleGrnLines);

      const variantIds = [...new Set(cycleGrnLines.map((cl) => cl.variant_id))];
      const vMetaRes = await client.query(
        `SELECT v.id, COALESCE(m.is_electric, m.is_e_cycle, FALSE) AS is_electric, m.hsn_code
         FROM cycle_variants v
         JOIN cycle_models m ON m.id = v.model_id
         WHERE v.shop_id = $1 AND v.id = ANY($2::uuid[])`,
        [shopId, variantIds]
      );
      const vMetaMap = new Map(vMetaRes.rows.map((r) => [String(r.id), r]));

      const seenBatteries = new Set();
      const seenMotors = new Set();
      for (let idx = 0; idx < cycleGrnLines.length; idx += 1) {
        const cl = cycleGrnLines[idx];
        const vMeta = vMetaMap.get(String(cl.variant_id));
        const isElectric = Boolean(vMeta?.is_electric);
        cl.is_electric = isElectric;
        if (!cl.hsn_code || (isElectric && cl.hsn_code === '87120010')) {
          cl.hsn_code = vMeta?.hsn_code || (isElectric ? '87116010' : '87120010');
        }

        for (let uIdx = 0; uIdx < cl.units.length; uIdx += 1) {
          const u = cl.units[uIdx];
          if (isElectric && !u.frame_number) {
            throw makeError(
              `E-Cycle line (${cl.item_name}) unit ${uIdx + 1}: Frame / Chassis No. is required`,
              400,
              'FRAME_NUMBERS_REQUIRED'
            );
          }
          const bat = String(u.battery_no || '').trim().toUpperCase();
          const mot = String(u.motor_no || '').trim().toUpperCase();
          if (isElectric && !bat) {
            throw makeError(
              `E-Cycle line (${cl.item_name}) unit ${uIdx + 1}: Battery No. is required`,
              400,
              'ECYCLE_SERIALS_REQUIRED'
            );
          }
          if (isElectric && !mot) {
            throw makeError(
              `E-Cycle line (${cl.item_name}) unit ${uIdx + 1}: Motor No. is required`,
              400,
              'ECYCLE_SERIALS_REQUIRED'
            );
          }
          if (bat) {
            if (seenBatteries.has(bat)) {
              throw makeError(`Duplicate Battery No. in GRN payload: ${bat}`, 409, 'DUPLICATE_BATTERY_NO');
            }
            seenBatteries.add(bat);
            u.battery_no = bat;
          }
          if (mot) {
            if (seenMotors.has(mot)) {
              throw makeError(`Duplicate Motor No. in GRN payload: ${mot}`, 409, 'DUPLICATE_MOTOR_NO');
            }
            seenMotors.add(mot);
            u.motor_no = mot;
          }
        }
      }

      const allFrames = [...seenFrames];
      if (allFrames.length > 0) {
        const dupRes = await client.query(
          `SELECT UPPER(frame_number) AS frame_number
           FROM cycle_units
           WHERE shop_id = $1 AND UPPER(frame_number) = ANY($2::text[])`,
          [shopId, allFrames]
        );
        if (dupRes.rows.length > 0) {
          throw makeError(
            `Frame / Chassis No. already exists in stock: ${dupRes.rows.map((r) => r.frame_number).join(', ')}`,
            409,
            'DUPLICATE_FRAME'
          );
        }
      }

      if (seenBatteries.size > 0) {
        const dupBatRes = await client.query(
          `SELECT UPPER(COALESCE(NULLIF(battery_no, ''), battery_serial)) AS battery_no
           FROM cycle_units
           WHERE shop_id = $1
             AND (UPPER(COALESCE(battery_no, '')) = ANY($2::text[]) OR UPPER(COALESCE(battery_serial, '')) = ANY($2::text[]))`,
          [shopId, [...seenBatteries]]
        );
        if (dupBatRes.rows.length > 0) {
          throw makeError(
            `Battery No. already exists in stock: ${dupBatRes.rows.map((r) => r.battery_no).join(', ')}`,
            409,
            'DUPLICATE_BATTERY_NO'
          );
        }
      }

      if (seenMotors.size > 0) {
        const dupMotRes = await client.query(
          `SELECT UPPER(COALESCE(NULLIF(motor_no, ''), motor_serial)) AS motor_no
           FROM cycle_units
           WHERE shop_id = $1
             AND (UPPER(COALESCE(motor_no, '')) = ANY($2::text[]) OR UPPER(COALESCE(motor_serial, '')) = ANY($2::text[]))`,
          [shopId, [...seenMotors]]
        );
        if (dupMotRes.rows.length > 0) {
          throw makeError(
            `Motor No. already exists in stock: ${dupMotRes.rows.map((r) => r.motor_no).join(', ')}`,
            409,
            'DUPLICATE_MOTOR_NO'
          );
        }
      }
    });
  }

  // Resolve/create missing spare parts by SKU only after all validations pass
  let resolvedSpareGrnItems = [];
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

    resolvedSpareGrnItems = await withShopRls(shopId, async (client) => {
      const out = [];
      for (const sp of spareGrnItems) {
        let partId = sp.spare_part_id;
        if (!partId && sp.sku) {
          const existing = await client.query(
            `SELECT id FROM spare_parts WHERE shop_id = $1 AND LOWER(sku) = LOWER($2) LIMIT 1`,
            [shopId, sp.sku]
          );
          if (existing.rows[0]?.id) {
            partId = existing.rows[0].id;
          } else {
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
                sp.sku,
                sp.po_item_name,
                sp.po_item_hsn || '8714',
                sp.gst_rate,
                sp.unit_code,
                sp.unit_code === 'PR' ? 2 : 1,
                sp.unit_code === 'PR',
                sp.purchase_price,
                sp.selling_price > 0 ? sp.selling_price : sp.purchase_price,
              ]
            );
            partId = createdId;
          }
        }
        const upd = itemUpdates.find((u) => u.id === sp.po_item_id);
        if (upd) upd.spare_part_id = partId;
        out.push({
          spare_part_id: partId,
          unit_code: sp.unit_code,
          qty: sp.qty,
          free_qty: 0,
          purchase_price: sp.purchase_price,
          discount_amount: 0,
          gst_rate: sp.gst_rate,
          hsn_code: sp.hsn_code,
        });
      }
      return out;
    });
  }

  let grnResult = null;
  if (resolvedSpareGrnItems.length > 0) {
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
        freight_total: Number(payload?.freight_total ?? transportData?.freight_amount ?? 0),
        paid_amount: Number(payload?.paid_amount || 0),
        notes: payload?.notes || `GRN received against ${loaded.po.po_no}`,
        items: resolvedSpareGrnItems,
      },
    });
  }

  // Atomic transaction for Cycle purchase + cycle_units + transport_details + PO item/total/status updates
  let txResult;
  try {
    txResult = await withShopRls(shopId, async (client) => {
      const lockRes = await client.query(
        `SELECT status, grn_idempotency_key, firm_id, supplier_id, po_no, gst_mode
         FROM purchase_orders
         WHERE shop_id = $1 AND id = $2
         FOR UPDATE`,
        [shopId, poId]
      );
      const lockedPo = lockRes.rows[0];
      if (!lockedPo) throw makeError('Purchase order not found', 404);
      if (lockedPo.grn_idempotency_key && lockedPo.grn_idempotency_key === idempotencyKey) {
        const fullReplay = await fetchPoWithItems(client, shopId, firmId, poId);
        return {
          replay: true,
          po: { ...fullReplay.po, items: fullReplay.items },
          cycle_purchase: null,
          cycle_units: [],
          transport: null,
        };
      }

      let cyclePurchase = null;
      const createdCycleUnits = [];
      let transportRow = null;

      if (cycleGrnLines.length > 0) {
        const firm = await resolveActiveFirm(client, shopId, lockedPo.firm_id || firmId);
        if (!firm) throw makeError('No active firm mapped to this shop', 400);

        const supRes = await client.query(`SELECT * FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`, [
          lockedPo.supplier_id,
          shopId,
        ]);
        const supplier = supRes.rows[0];
        if (!supplier) throw makeError('Supplier not found', 404);

        const shopRes = await client.query(`SELECT code AS shop_code, name AS shop_name FROM shops WHERE id = $1`, [shopId]);
        const shopCode = shopRes.rows[0]?.shop_code || 'SHOP';
        const shopName = shopRes.rows[0]?.shop_name || '';

        const isIntraState =
          (supplier.state || '').trim().toLowerCase() === (firm.state || '').trim().toLowerCase();

        let subtotal = 0;
        let cgstTotal = 0;
        let sgstTotal = 0;
        let igstTotal = 0;
        const transportTotal = Number(transportData?.freight_amount || 0);

        const preparedLines = cycleGrnLines.map((cl) => {
          const lineTaxable = round2(cl.unit_rate * cl.received_qty);
          const lineGst = round2((lineTaxable * cl.gst_rate) / 100);
          const cgst = isIntraState ? round2(lineGst / 2) : 0;
          const sgst = isIntraState ? round2(lineGst - cgst) : 0;
          const igst = isIntraState ? 0 : lineGst;
          subtotal = round2(subtotal + lineTaxable);
          cgstTotal = round2(cgstTotal + cgst);
          sgstTotal = round2(sgstTotal + sgst);
          igstTotal = round2(igstTotal + igst);
          return {
            ...cl,
            lineTaxable,
            lineGst,
            cgst,
            sgst,
            igst,
            lineTotal: round2(lineTaxable + lineGst),
          };
        });

        const gstTotal = round2(cgstTotal + sgstTotal + igstTotal);
        const totalAmount = round2(subtotal + gstTotal + transportTotal);
        const paidAmt = Math.min(totalAmount, Math.max(0, Number(payload?.paid_amount || 0)));
        const balanceAmt = round2(Math.max(0, totalAmount - paidAmt));
        const paymentStatus = paidAmt <= 0 ? 'UNPAID' : paidAmt >= totalAmount ? 'PAID' : 'PARTIAL';

        const creditDays = Number(supplier.credit_days || 45);
        const dueDateObj = new Date(`${invDate}T00:00:00Z`);
        dueDateObj.setUTCDate(dueDateObj.getUTCDate() + (Number.isFinite(creditDays) && creditDays >= 0 ? creditDays : 45));
        const dueDate = dueDateObj.toISOString().slice(0, 10);

        const dateStamp = invDate.replace(/-/g, '');
        const prefix = firm.purchase_prefix || 'PUR-';
        const internalPurNo = `${prefix}${dateStamp}-PO${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const purchaseId = crypto.randomUUID();
        const cycleInvNo = invoiceNumber || `${lockedPo.po_no}-GRN-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

        const activeFy = await resolveActiveFinancialYear(client, shopId);
        const resolvedFyId = activeFy?.id || null;

        const pRes = await client.query(
          `INSERT INTO purchases (
             id, shop_id, firm_id, supplier_id, financial_year_id, internal_pur_no, invoice_number, supplier_invoice_no,
             purchase_date, invoice_date, credit_days, due_date, place_of_supply,
             gst_mode, subtotal, gst_total, cgst_total, sgst_total, igst_total,
             cgst_amount, sgst_amount, igst_amount,
             transport_total, freight_forwarding_charges, freight_gst_rate, freight_gst_amount, round_off,
             total_amount, grand_total, paid_amount, balance_amount,
             payment_status, notes, created_by
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7, $7,
             $8::date, $8::date, $9, $10::date, $11,
             $12, $13, $14, $15, $16, $17,
             $15, $16, $17,
             $18, 0, 0, 0, 0,
             $19, $19, $20, $21,
             $22, $23, $24
           )
           RETURNING *`,
          [
            purchaseId, shopId, firm.id, lockedPo.supplier_id, resolvedFyId, internalPurNo, cycleInvNo,
            invDate, creditDays, dueDate, String(supplier.state || firm.state || 'Maharashtra').trim(),
            lockedPo.gst_mode || firm.gst_registration_type || 'REGULAR',
            subtotal.toFixed(2), gstTotal.toFixed(2), cgstTotal.toFixed(2), sgstTotal.toFixed(2), igstTotal.toFixed(2),
            transportTotal.toFixed(2), totalAmount.toFixed(2), paidAmt.toFixed(2), balanceAmt.toFixed(2),
            paymentStatus,
            payload?.notes ? `${payload.notes} (PO: ${lockedPo.po_no})` : `GRN received against ${lockedPo.po_no}`,
            userId || null,
          ]
        );
        cyclePurchase = pRes.rows[0];

        // Generate sequential fallback frame identifiers for NORMAL cycles received with blank frame_number
        const suppliedFrames = preparedLines.flatMap((cl) => cl.units.map((u) => u.frame_number).filter(Boolean));
        const missingCount = preparedLines.reduce(
          (acc, cl) => acc + cl.units.filter((u) => !u.frame_number).length,
          0
        );
        if (missingCount > 0) {
          const generatedFrames = await generateSequentialFrames(
            client,
            shopId,
            `CP-QR-${shopCode}`,
            missingCount,
            new Set(suppliedFrames)
          );
          let genIdx = 0;
          for (const cl of preparedLines) {
            for (const u of cl.units) {
              if (!u.frame_number) {
                u.frame_number = generatedFrames[genIdx++];
                u.is_auto_serial = true;
              }
            }
          }
        }

        // Double-check frame / battery / motor uniqueness inside locked transaction
        const allFrames = preparedLines.flatMap((cl) => cl.units.map((u) => u.frame_number));
        const dupChk = await client.query(
          `SELECT UPPER(frame_number) AS frame_number
           FROM cycle_units
           WHERE shop_id = $1 AND UPPER(frame_number) = ANY($2::text[])`,
          [shopId, allFrames]
        );
        if (dupChk.rows.length > 0) {
          throw makeError(
            `Frame / Chassis No. already exists in stock: ${dupChk.rows.map((r) => r.frame_number).join(', ')}`,
            409,
            'DUPLICATE_FRAME'
          );
        }
        const allBatteries = preparedLines.flatMap((cl) => cl.units.map((u) => u.battery_no).filter(Boolean));
        if (allBatteries.length > 0) {
          const dupBatChk = await client.query(
            `SELECT UPPER(COALESCE(NULLIF(battery_no, ''), battery_serial)) AS battery_no
             FROM cycle_units
             WHERE shop_id = $1
               AND (UPPER(COALESCE(battery_no, '')) = ANY($2::text[]) OR UPPER(COALESCE(battery_serial, '')) = ANY($2::text[]))`,
            [shopId, allBatteries]
          );
          if (dupBatChk.rows.length > 0) {
            throw makeError(
              `Battery No. already exists in stock: ${dupBatChk.rows.map((r) => r.battery_no).join(', ')}`,
              409,
              'DUPLICATE_BATTERY_NO'
            );
          }
        }
        const allMotors = preparedLines.flatMap((cl) => cl.units.map((u) => u.motor_no).filter(Boolean));
        if (allMotors.length > 0) {
          const dupMotChk = await client.query(
            `SELECT UPPER(COALESCE(NULLIF(motor_no, ''), motor_serial)) AS motor_no
             FROM cycle_units
             WHERE shop_id = $1
               AND (UPPER(COALESCE(motor_no, '')) = ANY($2::text[]) OR UPPER(COALESCE(motor_serial, '')) = ANY($2::text[]))`,
            [shopId, allMotors]
          );
          if (dupMotChk.rows.length > 0) {
            throw makeError(
              `Motor No. already exists in stock: ${dupMotChk.rows.map((r) => r.motor_no).join(', ')}`,
              409,
              'DUPLICATE_MOTOR_NO'
            );
          }
        }

        for (const cl of preparedLines) {
          const purchaseItemId = crypto.randomUUID();
          const variantRes = await client.query(
            `SELECT v.mrp, COALESCE(v.default_selling_price, v.mrp) AS selling_price, m.hsn_code,
                    COALESCE(v.sku_code, v.sku) AS sku_code, m.name AS model_name,
                    COALESCE(v.size, v.wheel_size) AS size, v.color, COALESCE(b.name, '') AS brand_name
             FROM cycle_variants v
             JOIN cycle_models m ON m.id = v.model_id
             LEFT JOIN brands b ON b.id = m.brand_id
             WHERE v.id = $1 AND v.shop_id = $2
             LIMIT 1`,
            [cl.variant_id, shopId]
          );
          const vInfo = variantRes.rows[0] || { mrp: 0, selling_price: 0, hsn_code: '87120010' };
          const hsn = cl.hsn_code || vInfo.hsn_code || '87120010';

          await client.query(
            `INSERT INTO purchase_items (
               id, shop_id, purchase_id, variant_id, hsn_code, unit_uqc,
               quantity, invoiced_qty, received_qty, unit_price, purchase_rate, discount_percent,
               gst_rate, gst_amount, cgst_amount, sgst_amount, igst_amount,
               transport_cost_per_unit, fitting_cost_per_unit, accessories_cost_per_unit, total_amount, line_total
             )
             VALUES (
               $1,$2,$3,$4,$5,'PCS',
               $6,$6,$7,$8,$8,0,
               $9,$10,$11,$12,$13,
               $14,$15,$16,$17,$17
             )`,
            [
              purchaseItemId, shopId, purchaseId, cl.variant_id, hsn,
              cl.invoiced_qty, cl.received_qty, cl.unit_rate.toFixed(2),
              cl.gst_rate, cl.lineGst.toFixed(2), cl.cgst.toFixed(2), cl.sgst.toFixed(2), cl.igst.toFixed(2),
              cl.transport_cost_per_unit, cl.fitting_cost_per_unit, cl.accessories_cost_per_unit, cl.lineTotal.toFixed(2),
            ]
          );

          const perUnitGst = cl.received_qty > 0 ? round2(cl.lineGst / cl.received_qty) : 0;
          for (const u of cl.units) {
            const resolvedMrp = u.mrp !== null && u.mrp !== undefined ? Number(u.mrp) : (cl.mrp !== null ? cl.mrp : Number(vInfo.mrp || 0));
            const resolvedSelling =
              u.selling_price !== null && u.selling_price !== undefined
                ? Number(u.selling_price)
                : cl.selling_price > 0
                  ? cl.selling_price
                  : Number(vInfo.selling_price || 0);

            const unitRes = await client.query(
              `INSERT INTO cycle_units (
                 id, shop_id, firm_id, variant_id, supplier_id, purchase_id, purchase_item_id,
                 frame_number, hsn_code,
                 battery_no, charger_no, motor_no,
                 battery_serial, charger_serial, motor_serial,
                 purchase_price, gst_amount, transport_cost, fitting_cost, lock_bell_cost, accessories_cost,
                 mrp, selling_price, status, is_auto_serial
               )
               VALUES (
                 $1,$2,$3,$4,$5,$6,$7,
                 $8,$9,
                 $10,$11,$12,
                 $10,$11,$12,
                 $13,$14,$15,$16,$17,$17,
                 $18,$19,'AVAILABLE',$20
               )
               RETURNING *`,
              [
                u.id, shopId, firm.id, cl.variant_id, lockedPo.supplier_id, purchaseId, purchaseItemId,
                u.frame_number, hsn,
                u.battery_no, u.charger_no, u.motor_no,
                cl.unit_rate.toFixed(2), perUnitGst.toFixed(2),
                cl.transport_cost_per_unit, cl.fitting_cost_per_unit, cl.accessories_cost_per_unit,
                resolvedMrp, resolvedSelling, Boolean(u.is_auto_serial),
              ]
            );
            const insertedUnit = unitRes.rows[0];
            await enqueueSync(client, shopId, 'cycle_units', insertedUnit.id, 'INSERT', insertedUnit);
            createdCycleUnits.push({
              ...insertedUnit,
              qr_payload: insertedUnit.qr_payload || `CP|${shopCode}|${insertedUnit.frame_number}`,
              shop_code: shopCode,
              shop_name: shopName,
              model_name: vInfo.model_name,
              brand_name: vInfo.brand_name,
              size: vInfo.size,
              color: vInfo.color,
            });
          }
        }

        if (transportData) {
          const tdId = crypto.randomUUID();
          const tdRes = await client.query(
            `INSERT INTO transport_details (
               id, shop_id, purchase_id, transporter_name, lr_gr_number, gr_rr_gcn_no,
               gr_rr_date, order_id, booking_id, origin_city, destination_city,
               transit_risk, dimensions_lbh, vehicle_number, vehicle_no, station,
               pvt_marka, nag_packages, actual_weight, volumetric_weight, charged_weight,
               freight_mode, freight_amount, pod_status, pod_date
             )
             VALUES (
               $1,$2,$3,$4,$5,$5,
               $6::date,$7,$7,$8,$9,
               $10,$11,$12,$12,$13,
               $14,$15,$16,$17,$18,
               $19,$20,$21,$22::date
             )
             RETURNING *`,
            [
              tdId, shopId, purchaseId,
              transportData.transporter_name, transportData.gr_rr_gcn_no,
              transportData.gr_rr_date, transportData.booking_id,
              transportData.origin_city, transportData.destination_city,
              transportData.transit_risk, transportData.dimensions_lbh,
              transportData.vehicle_no, transportData.station,
              transportData.pvt_marka, transportData.nag_packages,
              transportData.actual_weight, transportData.volumetric_weight, transportData.charged_weight,
              transportData.freight_mode, transportData.freight_amount,
              transportData.pod_status,
              transportData.pod_status === 'RECEIVED' ? (transportData.pod_date || invDate) : transportData.pod_date,
            ]
          );
          transportRow = tdRes.rows[0];
          await enqueueSync(client, shopId, 'transport_details', tdId, 'INSERT', transportRow);
        }

        const balanceDelta = round2(totalAmount - paidAmt);
        await client.query(
          `UPDATE suppliers SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2 AND shop_id = $3`,
          [balanceDelta.toFixed(2), lockedPo.supplier_id, shopId]
        );

        const accRes = await client.query(
          `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
          [shopId, firm.id]
        );
        const accountId = accRes.rows[0]?.id;
        if (accountId) {
          const purDesc = `PO GRN ${internalPurNo} / ${lockedPo.po_no} (${supplier.name || supplier.supplier_name})`;
          await client.query(
            `INSERT INTO ledger_entries (
               id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
               entry_date, reference_type, reference_id, debit_amount, credit_amount, description, narration
             )
             VALUES ($1,$2,$3,$4,$5,'SUPPLIER',$6,$7::date,'PURCHASE',$8,0,$9,$10,$10)`,
            [
              crypto.randomUUID(), shopId, firm.id, accountId, getIndianFy(invDate),
              lockedPo.supplier_id, invDate, purchaseId, totalAmount.toFixed(2), purDesc,
            ]
          );
        }

        await enqueueSync(client, shopId, 'purchases', purchaseId, 'INSERT', {
          purchase: cyclePurchase,
          po_no: lockedPo.po_no,
          cycle_units_count: createdCycleUnits.length,
          transport: transportRow,
        });
      }

      for (const u of itemUpdates) {
        await client.query(
          `UPDATE purchase_order_items
           SET spare_part_id = COALESCE($3, spare_part_id),
               variant_id = COALESCE($4, variant_id),
               sku = COALESCE($5, sku),
               unit_code = $6,
               received_qty = received_qty + $7,
               damaged_qty = damaged_qty + $8,
               unit_rate = $9,
               gst_rate = $10,
               selling_price = $11
           WHERE shop_id = $1 AND id = $2`,
          [
            shopId, u.id, u.spare_part_id, u.variant_id, u.sku,
            u.unit_code, u.received_qty, u.damaged_qty, u.unit_rate, u.gst_rate, u.selling_price,
          ]
        );
      }

      await recomputeAndPersistPoTotals(client, shopId, poId, lockedPo.gst_mode);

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
      return {
        replay: false,
        po: { ...full.po, items: full.items },
        cycle_purchase: cyclePurchase,
        cycle_units: createdCycleUnits,
        transport: transportRow,
      };
    });
  } catch (err) {
    if (err.code === '23505') {
      throw makeError('Duplicate invoice number or frame number detected for this firm/supplier', 409, 'DUPLICATE_ENTRY');
    }
    throw err;
  }

  return {
    ok: true,
    idempotent_replay: Boolean(txResult.replay || grnResult?.idempotent_replay),
    po: txResult.po,
    grn: grnResult?.grn || null,
    cycle_purchase: txResult.cycle_purchase || null,
    cycle_units: txResult.cycle_units || [],
    transport: txResult.transport || null,
  };
}

async function cancelPurchaseOrder({ shopId, firmId = null, poId, reason = '' }) {
  const cleanReason = String(reason || '').trim().slice(0, 500) || null;
  return withShopRls(shopId, async (client) => {
    const lockRes = await client.query(
      `SELECT id, status, po_no
       FROM purchase_orders
       WHERE shop_id = $1 AND id = $2
         AND ($3::uuid IS NULL OR firm_id IS NULL OR firm_id = $3::uuid)
       FOR UPDATE`,
      [shopId, poId, firmId || null]
    );
    const locked = lockRes.rows[0];
    if (!locked) throw makeError('Purchase order not found', 404);
    if (locked.status === 'RECEIVED') {
      throw makeError('RECEIVED PO cannot be cancelled — stock and ledger history must be preserved', 409, 'PO_RECEIVED');
    }
    if (locked.status === 'CANCELLED') {
      const full = await fetchPoWithItems(client, shopId, firmId, poId);
      return { ok: true, already_cancelled: true, purchase_order: { ...full.po, items: full.items } };
    }
    const itemsChk = await client.query(
      `SELECT COALESCE(SUM(received_qty), 0)::int AS rec_total
       FROM purchase_order_items
       WHERE shop_id = $1 AND po_id = $2`,
      [shopId, poId]
    );
    if (locked.status === 'PARTIAL' || Number(itemsChk.rows[0]?.rec_total || 0) > 0) {
      throw makeError('PO with received stock cannot be cancelled', 409, 'PO_HAS_RECEIPTS');
    }

    const cancelLog = {
      channel: 'SYSTEM',
      action: 'CANCELLED',
      status: 'CANCELLED',
      reason: cleanReason,
      at: new Date().toISOString(),
    };
    await client.query(
      `UPDATE purchase_orders
       SET status = 'CANCELLED',
           dispatch_logs = COALESCE(dispatch_logs, '[]'::jsonb) || $3::jsonb,
           notes = CASE
             WHEN $4::text IS NULL THEN notes
             WHEN notes IS NULL OR TRIM(notes) = '' THEN 'Cancelled: ' || $4::text
             ELSE notes || E'\nCancelled: ' || $4::text
           END,
           updated_at = NOW()
       WHERE shop_id = $1 AND id = $2`,
      [shopId, poId, JSON.stringify([cancelLog]), cleanReason]
    );
    const full = await fetchPoWithItems(client, shopId, firmId, poId);
    return { ok: true, already_cancelled: false, purchase_order: { ...full.po, items: full.items } };
  });
}

async function deleteDraftPurchaseOrder({ shopId, firmId = null, poId }) {
  return withShopRls(shopId, async (client) => {
    const lockRes = await client.query(
      `SELECT id, status, po_no
       FROM purchase_orders
       WHERE shop_id = $1 AND id = $2
         AND ($3::uuid IS NULL OR firm_id IS NULL OR firm_id = $3::uuid)
       FOR UPDATE`,
      [shopId, poId, firmId || null]
    );
    const locked = lockRes.rows[0];
    if (!locked) throw makeError('Purchase order not found', 404);
    if (locked.status === 'RECEIVED') {
      throw makeError('RECEIVED PO cannot be deleted — stock and ledger history must be preserved', 409, 'PO_RECEIVED');
    }
    if (locked.status !== 'DRAFT') {
      throw makeError(`Only DRAFT purchase orders can be deleted (current status: ${locked.status}). Use Cancel PO instead.`, 409, 'PO_NOT_DRAFT');
    }
    const itemsChk = await client.query(
      `SELECT COALESCE(SUM(received_qty + damaged_qty), 0)::int AS proc_total
       FROM purchase_order_items
       WHERE shop_id = $1 AND po_id = $2`,
      [shopId, poId]
    );
    if (Number(itemsChk.rows[0]?.proc_total || 0) > 0) {
      throw makeError('DRAFT PO with GRN activity cannot be deleted', 409, 'PO_HAS_RECEIPTS');
    }
    await client.query(`DELETE FROM purchase_orders WHERE shop_id = $1 AND id = $2`, [shopId, poId]);
    return { ok: true, deleted_id: poId, po_no: locked.po_no };
  });
}

module.exports = {
  listPurchaseOrders,
  createPurchaseOrder,
  updatePurchaseOrder,
  cancelPurchaseOrder,
  deleteDraftPurchaseOrder,
  dispatchPurchaseOrder,
  receivePurchaseOrder,
  buildPoTextMessage,
  buildPoWhatsAppMessage,
  buildPoHtmlMessage,
  resolvePoSenderInfo,
};
