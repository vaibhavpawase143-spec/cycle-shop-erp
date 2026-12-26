const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const VALID_UNITS = new Set(['PC', 'PR', 'ST', 'UNIT']);

function makeError(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

function isOwnerRole(role) {
  return String(role || '').toUpperCase() === 'OWNER';
}

function sanitizeSaleItem(item, role) {
  const out = {
    spare_part_id: item.spare_part_id,
    sku: item.sku,
    name: item.name,
    unit_mode: item.unit_mode,
    qty: item.qty,
    deducted_base_qty: item.deducted_base_qty,
    unit_price: item.unit_price,
    line_total: item.line_total,
    remaining_stock_qty: item.remaining_stock_qty,
  };
  if (isOwnerRole(role)) {
    out.purchase_price = item.purchase_price;
    out.cost_snapshot = item.cost_snapshot;
    out.margin = item.margin;
  }
  return out;
}

function sanitizeInvoiceResponse(invoice, items, role) {
  const inv = {
    id: invoice.id,
    shop_id: invoice.shop_id,
    invoice_no: invoice.invoice_no,
    invoice_date: invoice.invoice_date,
    customer_id: invoice.customer_id,
    billing_mode: invoice.billing_mode || 'NON_GST',
    subtotal: Number(invoice.subtotal || 0),
    discount_amount: Number(invoice.discount_amount || 0),
    taxable_amount: Number(invoice.taxable_amount || 0),
    cgst_amount: Number(invoice.cgst_amount || 0),
    sgst_amount: Number(invoice.sgst_amount || 0),
    grand_total: Number(invoice.grand_total || 0),
    paid_amount: Number(invoice.paid_amount ?? invoice.grand_total ?? 0),
    balance_amount: Number(invoice.balance_amount || 0),
    payment_status: invoice.payment_status,
  };
  if (isOwnerRole(role)) {
    const totalCost = items.reduce((s, it) => s + Number(it.cost_snapshot || 0), 0);
    inv.total_cost = Number(totalCost.toFixed(2));
    inv.estimated_profit = Number((inv.grand_total - totalCost).toFixed(2));
  }
  return inv;
}

async function createSparePartsSale({ shopId, userId, firmId, role, payload }) {
  const rawMobile = String(
    payload?.customer_mobile || payload?.new_customer?.mobile || payload?.phone || ''
  ).trim();
  if (!MOBILE_REGEX.test(rawMobile)) {
    throw makeError('Valid 10-digit Indian customer mobile number is compulsory', 400);
  }

  const rawItems = Array.isArray(payload?.items) ? payload.items : [];
  if (rawItems.length === 0) {
    throw makeError('At least one spare part item is required', 400);
  }

  for (let i = 0; i < rawItems.length; i += 1) {
    const it = rawItems[i] || {};
    const qty = Number(it.qty);
    const unitMode = String(it.unit_mode || 'PC').trim().toUpperCase();
    if (!it.spare_part_id || !Number.isInteger(qty) || qty <= 0) {
      throw makeError(`Item ${i + 1}: valid spare_part_id and positive integer qty are required`, 400);
    }
    if (!VALID_UNITS.has(unitMode)) {
      throw makeError(`Item ${i + 1}: unit_mode must be PC, PR, ST, or UNIT`, 400);
    }
  }

  const idempotencyKey = String(payload?.idempotency_key || '').trim() || crypto.randomUUID();
  const customerName = String(payload?.customer_name || payload?.new_customer?.full_name || '').trim() || `Customer (${rawMobile})`;

  return withShopRls(shopId, async (client) => {
    const replayRes = await client.query(
      `SELECT * FROM sales_invoices
       WHERE shop_id = $1 AND custom_field_values->>'idempotency_key' = $2
       LIMIT 1`,
      [shopId, idempotencyKey]
    );
    if (replayRes.rows.length > 0) {
      const existingInv = replayRes.rows[0];
      const storedItems = Array.isArray(existingInv.custom_field_values?.spare_part_items)
        ? existingInv.custom_field_values.spare_part_items
        : [];
      return {
        idempotent_replay: true,
        invoice: sanitizeInvoiceResponse(existingInv, storedItems, role),
        items: storedItems.map((it) => sanitizeSaleItem(it, role)),
      };
    }

    let resolvedFirmId = firmId || payload?.firm_id || null;
    if (!resolvedFirmId) {
      const firmRes = await client.query(
        `SELECT sfm.firm_id FROM shop_firm_map sfm WHERE sfm.shop_id = $1 ORDER BY sfm.is_default DESC LIMIT 1`,
        [shopId]
      );
      resolvedFirmId = firmRes.rows[0]?.firm_id || null;
    }
    if (!resolvedFirmId) {
      const f2 = await client.query(
        `SELECT f.id FROM firms f JOIN shops s ON s.owner_id = f.owner_id WHERE s.id = $1 LIMIT 1`,
        [shopId]
      );
      resolvedFirmId = f2.rows[0]?.id || null;
    }
    if (!resolvedFirmId) {
      throw makeError('Active firm context is required', 400);
    }

    let customerId = null;
    const custRes = await client.query(
      `SELECT id FROM customers WHERE shop_id = $1 AND (phone = $2 OR mobile = $2) LIMIT 1`,
      [shopId, rawMobile]
    );
    if (custRes.rows.length > 0) {
      customerId = custRes.rows[0].id;
    } else {
      customerId = crypto.randomUUID();
      await client.query(
        `INSERT INTO customers (id, shop_id, firm_id, name, full_name, phone, mobile, is_walkin, is_active)
         VALUES ($1,$2,$3,$4,$4,$5,$5,FALSE,TRUE)`,
        [customerId, shopId, resolvedFirmId, customerName, rawMobile]
      );
    }

    const billingMode = String(payload?.billing_mode || 'NON_GST').trim().toUpperCase() === 'GST' ? 'GST' : 'NON_GST';
    const discountType = String(payload?.discount_type || 'FLAT').trim().toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FLAT';
    const discountValue = Math.max(0, Number(payload?.discount_value || 0));
    const additionalCharges = Math.max(0, Number(payload?.additional_charges || 0));
    const roundOff = Number(payload?.round_off || 0) || 0;

    const processedItems = [];
    let subtotal = 0;
    let rawGstTotal = 0;

    for (const it of rawItems) {
      const partRes = await client.query(
        `SELECT * FROM spare_parts WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [it.spare_part_id, shopId]
      );
      if (partRes.rows.length === 0) throw makeError('Spare part not found', 404);
      const part = partRes.rows[0];

      const qty = Number(it.qty);
      const unitMode = String(it.unit_mode || 'PC').trim().toUpperCase();
      if (part.unit_code === 'PR' && unitMode === 'PC' && !part.allow_pair_split) {
        throw makeError(`Pair splitting is disabled for ${part.sku}`, 400);
      }
      if (part.unit_code !== 'PR' && unitMode === 'PR') {
        throw makeError(`Cannot sell PR from ${part.unit_code} spare part ${part.sku}`, 400);
      }

      const deductBaseQty = part.unit_code === 'PR' && unitMode === 'PR' ? qty * Number(part.pack_qty || 2) : qty;
      if (Number(part.stock_qty) < deductBaseQty) {
        throw makeError(`Insufficient stock for ${part.sku}`, 409);
      }

      const updPart = await client.query(
        `UPDATE spare_parts SET stock_qty = stock_qty - $1, updated_at = NOW()
         WHERE id = $2 AND shop_id = $3 RETURNING stock_qty`,
        [deductBaseQty, part.id, shopId]
      );

      await client.query(
        `INSERT INTO spare_part_movements (
           id, movement_uuid, shop_id, firm_id, spare_part_id, delta_qty, movement_type, reason, actor_role
         ) VALUES ($1,$2,$3,$4,$5,$6,'SALE_ISSUE','Counter spare-parts sale',$7)`,
        [
          crypto.randomUUID(),
          `${idempotencyKey}:${part.id}`,
          shopId,
          resolvedFirmId,
          part.id,
          -deductBaseQty,
          String(role || 'EMPLOYEE').toUpperCase(),
        ]
      );

      const defaultUnitPrice =
        part.unit_code === 'PR' && unitMode === 'PC'
          ? Number((Number(part.selling_price) / Number(part.pack_qty || 2)).toFixed(2))
          : Number(part.selling_price);
      const unitPrice = it.selling_price !== undefined ? Math.max(0, Number(it.selling_price)) : defaultUnitPrice;
      const lineTaxable = Number((unitPrice * qty).toFixed(2));
      const itemGstRate = billingMode === 'GST' ? Math.max(0, Number(it.gst_rate ?? part.gst_rate ?? 0)) : 0;
      const itemGstAmount = Number(((lineTaxable * itemGstRate) / 100).toFixed(2));
      const lineTotal = Number((lineTaxable + itemGstAmount).toFixed(2));
      subtotal = Number((subtotal + lineTaxable).toFixed(2));
      rawGstTotal = Number((rawGstTotal + itemGstAmount).toFixed(2));

      const basePurchase =
        part.unit_code === 'PR'
          ? Number(part.purchase_price || 0) / Number(part.pack_qty || 2)
          : Number(part.purchase_price || 0);
      const costSnapshot = Number((basePurchase * deductBaseQty).toFixed(2));

      processedItems.push({
        spare_part_id: part.id,
        supplier_id: part.supplier_id || null,
        firm_id: resolvedFirmId,
        sku: part.sku,
        name: part.name,
        hsn_code: part.hsn_code || '8714',
        unit_mode: unitMode,
        qty,
        deducted_base_qty: deductBaseQty,
        unit_price: unitPrice,
        gst_rate: itemGstRate,
        gst_amount: itemGstAmount,
        line_total: lineTotal,
        remaining_stock_qty: Number(updPart.rows[0].stock_qty),
        purchase_price: Number(part.purchase_price || 0),
        cost_snapshot: costSnapshot,
        margin: Number((lineTaxable - costSnapshot).toFixed(2)),
      });
    }

    const discountAmount =
      discountType === 'PERCENT'
        ? Number(((subtotal * Math.min(100, discountValue)) / 100).toFixed(2))
        : Number(Math.min(subtotal, discountValue).toFixed(2));
    const taxableAmount = Number((Math.max(0, subtotal - discountAmount) + additionalCharges).toFixed(2));
    const discRatio = subtotal > 0 ? Math.max(0, subtotal - discountAmount) / subtotal : 1;
    const gstTotal = billingMode === 'GST' ? Number((rawGstTotal * discRatio).toFixed(2)) : 0;
    const cgstAmt = Number((gstTotal / 2).toFixed(2));
    const sgstAmt = Number((gstTotal - cgstAmt).toFixed(2));
    const grandTotal = Math.max(0, Number((taxableAmount + gstTotal + roundOff).toFixed(2)));

    const sp = payload?.split_payments;
    const hasSplit = sp && (
      sp.cash_amount !== undefined ||
      sp.upi_amount !== undefined ||
      sp.bank_amount !== undefined ||
      sp.card_amount !== undefined ||
      payload?.advance_adjusted !== undefined
    );
    const paidAmount = hasSplit
      ? Number(
          (
            Math.max(0, Number(sp?.cash_amount || 0)) +
            Math.max(0, Number(sp?.upi_amount || 0)) +
            Math.max(0, Number(sp?.bank_amount || 0)) +
            Math.max(0, Number(sp?.card_amount || 0)) +
            Math.max(0, Number(payload?.advance_adjusted || 0))
          ).toFixed(2)
        )
      : grandTotal;
    const balanceAmount = Math.max(0, Number((grandTotal - paidAmount).toFixed(2)));
    const paymentStatus = balanceAmount <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID';

    const invoiceId = crypto.randomUUID();
    const invoiceNo = `SP-${Date.now().toString().slice(-6)}-${invoiceId.slice(0, 4).toUpperCase()}`;
    const invRes = await client.query(
      `INSERT INTO sales_invoices (
         id, shop_id, firm_id, customer_id, invoice_number, invoice_no, invoice_date,
         invoice_type, billing_mode, subtotal, discount_type, discount_value, discount_amount,
         additional_charges, taxable_amount, cgst_amount, sgst_amount, igst_amount,
         round_off, grand_total, total_amount, paid_amount, balance_amount,
         payment_status, status, custom_field_values, created_by, is_active
       ) VALUES (
         $1,$2,$3,$4,$5,$5,CURRENT_DATE,
         'RETAIL',$6,$7,$8,$9,$10,
         $11,$12,$13,$14,0,
         $15,$16,$16,$17,$18,
         $19,'CONFIRMED',$20::jsonb,$21,TRUE
       )
       RETURNING *`,
      [
        invoiceId,
        shopId,
        resolvedFirmId,
        customerId,
        invoiceNo,
        billingMode,
        subtotal,
        discountType,
        discountValue,
        discountAmount,
        additionalCharges,
        taxableAmount,
        cgstAmt,
        sgstAmt,
        roundOff,
        grandTotal,
        paidAmount,
        balanceAmount,
        paymentStatus,
        JSON.stringify({
          idempotency_key: idempotencyKey,
          spare_part_items: processedItems,
          split_payments: hasSplit ? sp : { cash_amount: grandTotal },
        }),
        userId || null,
      ]
    );

    return {
      idempotent_replay: false,
      invoice: sanitizeInvoiceResponse(invRes.rows[0], processedItems, role),
      items: processedItems.map((it) => sanitizeSaleItem(it, role)),
    };
  });
}

module.exports = {
  createSparePartsSale,
};
