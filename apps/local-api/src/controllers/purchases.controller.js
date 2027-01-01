const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { generateSequentialFrames } = require('../utils/frameNumbers');
const { UUID_REGEX } = require('../utils/schemaHelpers');
const { resolveActiveFinancialYear } = require('../services/financialYears.service');

function getIndianFy(dateStr) {
  const d = dateStr ? new Date(dateStr) : new Date();
  const start = d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function resolveActiveFirm(client, shopId, tokenFirmId) {
  if (tokenFirmId) {
    const fRes = await client.query(`SELECT * FROM firms WHERE id = $1 LIMIT 1`, [tokenFirmId]);
    if (fRes.rows[0]) return fRes.rows[0];
  }
  const mapRes = await client.query(
    `SELECT f.* FROM shop_firm_map sfm
     JOIN firms f ON f.id = sfm.firm_id
     WHERE sfm.shop_id = $1
     ORDER BY sfm.is_default DESC, f.created_at ASC
     LIMIT 1`,
    [shopId]
  );
  return mapRes.rows[0] || null;
}

// ----------------------------------------------------------------------------
// Meta & Quick Supplier Creation
// ----------------------------------------------------------------------------

async function getPurchaseMeta(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const firm = await resolveActiveFirm(client, shopId, tokenFirmId);
      const suppliersRes = await client.query(
        `SELECT id, name, branch_name, gstin, state, state_code, phone, mobile, email, address, credit_days, current_balance,
                COALESCE(supply_scope, 'CYCLE') AS supply_scope
         FROM suppliers
         WHERE shop_id = $1 AND is_active = TRUE
           AND ($2::uuid IS NULL OR firm_id = $2::uuid OR firm_id IS NULL)
         ORDER BY name ASC`,
        [shopId, firm?.id || null]
      );
      const variantsRes = await client.query(
        `SELECT v.id, COALESCE(v.sku_code, v.sku) AS sku_code,
                COALESCE(v.size, v.wheel_size) AS size, v.color,
                v.mrp, COALESCE(v.default_selling_price, v.mrp) AS default_selling_price,
                m.id AS model_id, m.name AS model_name, m.hsn_code, m.gst_rate, m.is_electric,
                b.name AS brand_name
         FROM cycle_variants v
         JOIN cycle_models m ON m.id = v.model_id
         JOIN brands b ON b.id = m.brand_id
         WHERE v.shop_id = $1 AND v.is_active = TRUE
         ORDER BY m.name ASC, v.size ASC`,
        [shopId]
      );
      const availableUnitsRes = await client.query(
        `SELECT cu.id, cu.frame_number, cu.landing_cost, cu.purchase_id, cu.variant_id,
                COALESCE(p.supplier_id, cu.supplier_id) AS supplier_id,
                s.name AS supplier_name,
                m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color
         FROM cycle_units cu
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         LEFT JOIN purchases p ON p.id = cu.purchase_id
         LEFT JOIN suppliers s ON s.id = COALESCE(p.supplier_id, cu.supplier_id)
         WHERE cu.shop_id = $1 AND cu.status = 'AVAILABLE'
           AND ($2::uuid IS NULL OR cu.firm_id = $2::uuid)
         ORDER BY cu.created_at DESC`,
        [shopId, firm?.id || null]
      );
      return {
        active_firm: firm,
        suppliers: suppliersRes.rows,
        variants: variantsRes.rows,
        available_units: availableUnitsRes.rows,
      };
    });
    return res.json(data);
  } catch (err) {
    console.error('getPurchaseMeta error:', err);
    return res.status(500).json({ error: 'Failed to load purchase metadata' });
  }
}

async function createSupplier(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const {
    name,
    branch_name = '',
    gstin = '',
    state = 'Maharashtra',
    phone = '',
    email = '',
    address = '',
    credit_days = 45,
    supply_scope = 'CYCLE',
  } = req.body || {};

  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return res.status(400).json({ error: 'Supplier name is required' });
  }
  const cleanScope = String(supply_scope || 'CYCLE').trim().toUpperCase();
  if (!['CYCLE', 'SPARE_PARTS', 'BOTH'].includes(cleanScope)) {
    return res.status(400).json({ error: 'supply_scope must be CYCLE, SPARE_PARTS, or BOTH' });
  }

  const id = crypto.randomUUID();
  try {
    const supplier = await withShopRls(shopId, async (client) => {
      const firm = await resolveActiveFirm(client, shopId, tokenFirmId);
      const r = await client.query(
        `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, branch_name, supplier_type, supply_scope, gstin, state, phone, mobile, email, address, credit_days)
         VALUES ($1, $2, $3, $4, $4, $5, 'Distributor', $6, $7, $8, $9, $9, $10, $11, $12)
         RETURNING *`,
        [
          id,
          shopId,
          firm?.id || null,
          cleanName,
          String(branch_name || '').trim() || null,
          cleanScope,
          String(gstin || '').trim().toUpperCase() || null,
          String(state || 'Maharashtra').trim(),
          String(phone || '').trim() || null,
          String(email || '').trim() || null,
          String(address || '').trim() || null,
          Number(credit_days) || 45,
        ]
      );
      await enqueueSync(client, shopId, 'suppliers', id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });
    return res.status(201).json({ supplier });
  } catch (err) {
    console.error('createSupplier error:', err);
    return res.status(500).json({ error: 'Failed to create supplier' });
  }
}

// ----------------------------------------------------------------------------
// Purchases List, Detail & Create (ACID)
// ----------------------------------------------------------------------------

async function listPurchases(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  const supplierId = req.query.supplier_id || null;

  try {
    const purchases = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT p.*,
                s.name AS supplier_name,
                s.state AS supplier_state,
                f.legal_name AS firm_name,
                COALESCE(items.total_invoiced, 0)::int AS total_invoiced,
                COALESCE(items.total_received, 0)::int AS total_received,
                COALESCE(items.total_short, 0)::int AS total_short,
                td.pod_status,
                td.gr_rr_gcn_no
         FROM purchases p
         JOIN suppliers s ON s.id = p.supplier_id
         JOIN firms f ON f.id = p.firm_id
         LEFT JOIN (
           SELECT purchase_id,
                  SUM(COALESCE(invoiced_qty, quantity)) AS total_invoiced,
                  SUM(COALESCE(received_qty, quantity)) AS total_received,
                  SUM(short_qty) AS total_short
           FROM purchase_items
           GROUP BY purchase_id
         ) items ON items.purchase_id = p.id
         LEFT JOIN transport_details td ON td.purchase_id = p.id
         WHERE p.shop_id = $1
           AND ($2::uuid IS NULL OR p.firm_id = $2::uuid)
           AND ($3::uuid IS NULL OR p.supplier_id = $3::uuid)
         ORDER BY p.invoice_date DESC, p.created_at DESC`,
        [shopId, firmId, supplierId]
      );
      return r.rows;
    });
    return res.json({ purchases });
  } catch (err) {
    console.error('listPurchases error:', err);
    return res.status(500).json({ error: 'Failed to load purchases' });
  }
}

async function getPurchaseById(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;

  try {
    const data = await withShopRls(shopId, async (client) => {
      const pRes = await client.query(
        `SELECT p.*, s.name AS supplier_name, s.gstin AS supplier_gstin, s.state AS supplier_state,
                f.legal_name AS firm_name
         FROM purchases p
         JOIN suppliers s ON s.id = p.supplier_id
         JOIN firms f ON f.id = p.firm_id
         WHERE p.id = $1 AND p.shop_id = $2
         LIMIT 1`,
        [id, shopId]
      );
      if (pRes.rows.length === 0) return null;

      const itemsRes = await client.query(
        `SELECT pi.*, m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color,
                COALESCE(v.sku_code, v.sku) AS sku_code
         FROM purchase_items pi
         JOIN cycle_variants v ON v.id = pi.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         WHERE pi.purchase_id = $1 AND pi.shop_id = $2`,
        [id, shopId]
      );

      const unitsRes = await client.query(
        `SELECT cu.*, m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color
         FROM cycle_units cu
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         WHERE cu.purchase_id = $1 AND cu.shop_id = $2
         ORDER BY cu.created_at ASC`,
        [id, shopId]
      );

      const tdRes = await client.query(
        `SELECT * FROM transport_details WHERE purchase_id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );

      return {
        purchase: pRes.rows[0],
        items: itemsRes.rows,
        cycle_units: unitsRes.rows,
        transport: tdRes.rows[0] || null,
      };
    });

    if (!data) return res.status(404).json({ error: 'Purchase invoice not found' });
    return res.json(data);
  } catch (err) {
    console.error('getPurchaseById error:', err);
    return res.status(500).json({ error: 'Failed to load purchase details' });
  }
}

async function createPurchase(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: tokenFirmId } = req.user;
  const {
    supplier_id,
    invoice_number: rawInvoiceNumber,
    supplier_invoice_no,
    invoice_date,
    credit_days = 45,
    shipped_to_address = '',
    place_of_supply = '',
    reverse_charge = false,
    irn = '',
    ack_no = '',
    ack_date = null,
    eway_bill_no = '',
    freight_forwarding_charges = 0,
    freight_gst_rate = 0,
    round_off = 0,
    cd_days = null,
    cd_slab_note = null,
    bill_doc_id = null,
    financial_year_id = null,
    paid_amount = 0,
    payment_mode = 'BANK_TRANSFER',
    notes = '',
    items = [],
    transport = null,
  } = req.body || {};

  const invoice_number = String(rawInvoiceNumber || supplier_invoice_no || '').trim();
  if (!supplier_id || !invoice_number || !Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      error: 'supplier_id, invoice_number, and at least one cycle line item are required',
    });
  }

  const purchaseId = crypto.randomUUID();
  const invDate = invoice_date || new Date().toISOString().slice(0, 10);
  const creditDaysInt = Number(credit_days) >= 0 ? Number(credit_days) : 45;

  try {
    const result = await withShopRls(shopId, async (client) => {
      const firm = await resolveActiveFirm(client, shopId, tokenFirmId);
      if (!firm) {
        const err = new Error('No active firm mapped to this shop');
        err.statusCode = 400;
        throw err;
      }

      const supRes = await client.query(
        `SELECT * FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [supplier_id, shopId]
      );
      if (supRes.rows.length === 0) {
        const err = new Error('Supplier not found');
        err.statusCode = 404;
        throw err;
      }
      const supplier = supRes.rows[0];

      const isIntraState =
        (supplier.state || '').trim().toLowerCase() === (firm.state || '').trim().toLowerCase();

      // Generate internal_pur_no e.g. PUR-20261207-001
      const dateStamp = invDate.replace(/-/g, '');
      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM purchases WHERE shop_id = $1 AND firm_id = $2`,
        [shopId, firm.id]
      );
      const seq = String((countRes.rows[0]?.cnt || 0) + 1).padStart(3, '0');
      const prefix = firm.purchase_prefix || 'PUR-';
      const internalPurNo = `${prefix}${dateStamp}-${seq}`;

      const shopRes = await client.query(
        'SELECT code AS shop_code, name AS shop_name FROM shops WHERE id = $1',
        [shopId]
      );
      const shopCode = shopRes.rows[0]?.shop_code || 'SHOP';
      const shopName = shopRes.rows[0]?.shop_name || '';

      // Compute due_date = invoice_date + credit_days
      const dueDateObj = new Date(`${invDate}T00:00:00Z`);
      dueDateObj.setUTCDate(dueDateObj.getUTCDate() + creditDaysInt);
      const dueDate = dueDateObj.toISOString().slice(0, 10);

      let subtotal = 0;
      let cgstTotal = 0;
      let sgstTotal = 0;
      let igstTotal = 0;
      let transportTotal = Number(freight_forwarding_charges) || 0;
      if (transport?.freight_amount) {
        transportTotal += Number(transport.freight_amount) || 0;
      }

      const preparedItems = [];
      const reservedFrameNumbers = new Set();
      for (const item of items) {
        const rawFrameNumbers = Array.isArray(item.frame_numbers)
          ? item.frame_numbers
          : typeof item.frame_numbers === 'string'
            ? item.frame_numbers.split(/[\r\n,;]+/)
            : [];
        const rawUnits = Array.isArray(item.units)
          ? item.units
          : rawFrameNumbers.length > 0
            ? rawFrameNumbers.map((frame_number) => ({ frame_number }))
            : [];
        const invoicedQty = Number(item.invoiced_qty ?? item.quantity) || 0;
        const receivedQty = Number(item.received_qty ?? item.quantity ?? rawUnits.length) || 0;
        const isExplicitBulk = Boolean(item.is_bulk) || item.stock_mode === 'BULK';
        const autoQuantity = rawUnits.length === 0 && receivedQty > 0 && !isExplicitBulk;
        const rate = Number(item.unit_price ?? item.purchase_rate) || 0;
        const discountPct = Number(item.discount_percent) || 0;
        const gstRate = Number(item.gst_rate) || 0;
        const transportPerUnit = Number(item.transport_cost_per_unit) || 0;
        const fittingPerUnit = Number(item.fitting_cost_per_unit) || 0;
        const accPerUnit = Number(item.accessories_cost_per_unit) || 0;

        if (invoicedQty <= 0 || receivedQty < 0 || receivedQty > invoicedQty) {
          const err = new Error('received_qty must be between 0 and invoiced_qty');
          err.statusCode = 400;
          throw err;
        }
        let units = rawUnits;
        if (autoQuantity) {
          if (!Number.isInteger(receivedQty) || receivedQty > 200) {
            const err = new Error('Auto-generated purchase quantity must be a whole number between 1 and 200');
            err.statusCode = 400;
            throw err;
          }
          units = Array.from({ length: receivedQty }, () => ({}));
        }
        const isBulkNoFrames =
          rawUnits.length === 0 &&
          !autoQuantity &&
          receivedQty > 0 &&
          isExplicitBulk;
        if (!isBulkNoFrames && units.length !== receivedQty) {
          const err = new Error(
            `Expected ${receivedQty} frame number entries for received cycles, got ${units.length}`
          );
          err.statusCode = 400;
          throw err;
        }
        const missingFrameCount = units.filter((u) => !String(u.frame_number || '').trim()).length;
        const frameGenerationReservations = new Set(reservedFrameNumbers);
        for (const unit of units) {
          const frameNumber = String(unit.frame_number || '').trim().toUpperCase();
          if (frameNumber) frameGenerationReservations.add(frameNumber);
        }
        const generatedFrames = missingFrameCount
          ? await generateSequentialFrames(
              client,
              shopId,
              `CP-QR-${shopCode}`,
              missingFrameCount,
              frameGenerationReservations
            )
          : [];
        let generatedFrameIndex = 0;
        for (const u of units) {
          const suppliedFrameNumber = String(u.frame_number || '').trim().toUpperCase();
          const isAutoSerial = u.is_auto_serial === true || !suppliedFrameNumber;
          const frameNumber = suppliedFrameNumber || generatedFrames[generatedFrameIndex++];
          if (reservedFrameNumbers.has(frameNumber)) {
            const err = new Error(`Duplicate frame number in purchase: ${frameNumber}`);
            err.statusCode = 409;
            err.duplicate_frames = [frameNumber];
            throw err;
          }
          reservedFrameNumbers.add(frameNumber);
          u.id = crypto.randomUUID();
          u.frame_number = frameNumber;
          u.is_auto_serial = isAutoSerial;
        }
        if (units.length > 0) {
          const existingFramesRes = await client.query(
            `SELECT UPPER(frame_number) AS frame_number
             FROM cycle_units
             WHERE shop_id = $1 AND UPPER(frame_number) = ANY($2::text[])`,
            [shopId, units.map((unit) => unit.frame_number)]
          );
          if (existingFramesRes.rows.length > 0) {
            const duplicateFrames = existingFramesRes.rows.map((row) => row.frame_number);
            const err = new Error(`Frame number(s) already exist in stock: ${duplicateFrames.join(', ')}`);
            err.statusCode = 409;
            err.duplicate_frames = duplicateFrames;
            throw err;
          }
        }

        const discountedUnitPrice = rate * (1 - discountPct / 100);
        // Tax & invoice totals are based on invoiced_qty (supplier tax invoice)
        const lineTaxable = discountedUnitPrice * invoicedQty;
        const lineGst = (lineTaxable * gstRate) / 100;
        const cgst = isIntraState ? lineGst / 2 : 0;
        const sgst = isIntraState ? lineGst / 2 : 0;
        const igst = isIntraState ? 0 : lineGst;
        const lineTotal = lineTaxable + lineGst;

        subtotal += lineTaxable;
        cgstTotal += cgst;
        sgstTotal += sgst;
        igstTotal += igst;

        preparedItems.push({
          ...item,
          invoicedQty,
          receivedQty,
          discountedUnitPrice,
          discountPct,
          gstRate,
          lineGst,
          cgst,
          sgst,
          igst,
          lineTotal,
          transportPerUnit,
          fittingPerUnit,
          accPerUnit,
          units,
        });
      }

      const freightGstRateNum = Math.max(0, Number(freight_gst_rate) || 0);
      const freightGstAmt = Number(((transportTotal * freightGstRateNum) / 100).toFixed(2));
      if (freightGstAmt > 0) {
        if (isIntraState) {
          const h = Number((freightGstAmt / 2).toFixed(2));
          cgstTotal += h;
          sgstTotal += freightGstAmt - h;
        } else {
          igstTotal += freightGstAmt;
        }
      }
      const roundOffNum = Number(round_off) || 0;
      const gstTotal = cgstTotal + sgstTotal + igstTotal;
      const totalAmount = Number((subtotal + gstTotal + transportTotal + roundOffNum).toFixed(2));
      const paidAmt = Math.min(totalAmount, Math.max(0, Number(paid_amount) || 0));
      const balanceAmt = Number(Math.max(0, totalAmount - paidAmt).toFixed(2));
      const paymentStatus =
        paidAmt <= 0 ? 'UNPAID' : paidAmt >= totalAmount ? 'PAID' : 'PARTIAL';

      const activeFy = await resolveActiveFinancialYear(client, shopId);
      const resolvedFyId = financial_year_id || activeFy?.id || null;

      // 1. Insert Purchase header
      const pRes = await client.query(
        `INSERT INTO purchases (
           id, shop_id, firm_id, supplier_id, financial_year_id, internal_pur_no, invoice_number, supplier_invoice_no,
           purchase_date, invoice_date, credit_days, due_date, cd_days, cd_slab_note, shipped_to_address,
           place_of_supply, reverse_charge, irn, ack_no, ack_date, eway_bill_no,
           gst_mode, subtotal, gst_total, cgst_total, sgst_total, igst_total,
           cgst_amount, sgst_amount, igst_amount,
           transport_total, freight_forwarding_charges, freight_gst_rate, freight_gst_amount, round_off,
           total_amount, grand_total, paid_amount, balance_amount,
           payment_status, notes, created_by
         )
         VALUES (
           $1, $2, $3, $4, $30, $5, $6, $6,
           $7::date, $7::date, $8, $9::date, $31, $32, $10,
           $11, $12, $13, $14, $15::date, $16,
           $17, $18, $19, $20, $21, $22,
           $20, $21, $22,
           $23, $24, $33, $34, $35,
           $25, $25, $26, $36,
           $27, $28, $29
         )
         RETURNING *`,
        [
          purchaseId,
          shopId,
          firm.id,
          supplier_id,
          internalPurNo,
          String(invoice_number).trim(),
          invDate,
          creditDaysInt,
          dueDate,
          String(shipped_to_address || '').trim() || null,
          String(place_of_supply || supplier.state || firm.state).trim(),
          Boolean(reverse_charge),
          String(irn || '').trim() || null,
          String(ack_no || '').trim() || null,
          ack_date || null,
          String(eway_bill_no || '').trim() || null,
          firm.gst_registration_type || 'REGULAR',
          subtotal.toFixed(2),
          gstTotal.toFixed(2),
          cgstTotal.toFixed(2),
          sgstTotal.toFixed(2),
          igstTotal.toFixed(2),
          transportTotal.toFixed(2),
          Number(freight_forwarding_charges) || 0,
          totalAmount.toFixed(2),
          paidAmt.toFixed(2),
          paymentStatus,
          String(notes || '').trim() || null,
          userId,
          resolvedFyId,
          cd_days !== null && cd_days !== '' ? parseInt(cd_days, 10) : null,
          cd_slab_note ? String(cd_slab_note).trim() : null,
          freightGstRateNum,
          freightGstAmt.toFixed(2),
          roundOffNum.toFixed(2),
          balanceAmt.toFixed(2),
        ]
      );
      const purchase = pRes.rows[0];

      if (bill_doc_id) {
        await client.query(
          `UPDATE supplier_documents
           SET entity_type = 'PURCHASE', entity_id = $1, supplier_id = COALESCE(supplier_id, $2)
           WHERE id = $3 AND shop_id = $4`,
          [purchaseId, supplier_id, bill_doc_id, shopId]
        );
      }

      // 2. Insert Purchase Items & Cycle Units
      const createdUnits = [];
      for (const line of preparedItems) {
        const itemId = crypto.randomUUID();
        const variantRes = await client.query(
          `SELECT v.mrp, COALESCE(v.default_selling_price, v.mrp) AS selling_price, m.hsn_code,
                  COALESCE(v.sku_code, v.sku) AS sku_code, m.name AS model_name,
                  COALESCE(v.size, v.wheel_size, m.variant_size) AS size, v.color,
                  COALESCE(b.name, '') AS brand_name
           FROM cycle_variants v
           JOIN cycle_models m ON m.id = v.model_id
           LEFT JOIN brands b ON b.id = m.brand_id
           WHERE v.id = $1 AND v.shop_id = $2
           LIMIT 1`,
          [line.variant_id, shopId]
        );
        const vInfo = variantRes.rows[0] || { mrp: 0, selling_price: 0, hsn_code: '87120010' };

        await client.query(
          `INSERT INTO purchase_items (
             id, shop_id, purchase_id, variant_id, hsn_code, unit_uqc,
             quantity, invoiced_qty, received_qty, unit_price, purchase_rate, discount_percent,
             gst_rate, gst_amount, cgst_amount, sgst_amount, igst_amount,
             transport_cost_per_unit, fitting_cost_per_unit, accessories_cost_per_unit, total_amount, line_total
           )
           VALUES (
             $1, $2, $3, $4, $5, 'PCS',
             $6, $6, $7, $8, $8, $9,
             $10, $11, $12, $13, $14,
             $15, $16, $17, $18, $18
           )`,
          [
            itemId,
            shopId,
            purchaseId,
            line.variant_id,
            vInfo.hsn_code || '87120010',
            line.invoicedQty,
            line.receivedQty,
            line.discountedUnitPrice.toFixed(2),
            line.discountPct,
            line.gstRate,
            line.lineGst.toFixed(2),
            line.cgst.toFixed(2),
            line.sgst.toFixed(2),
            line.igst.toFixed(2),
            line.transportPerUnit,
            line.fittingPerUnit,
            line.accPerUnit,
            line.lineTotal.toFixed(2),
          ]
        );

        const perUnitGst = line.invoicedQty > 0 ? line.lineGst / line.invoicedQty : 0;
        for (const u of line.units) {
          const unitRes = await client.query(
            `INSERT INTO cycle_units (
               id, shop_id, firm_id, variant_id, purchase_id, purchase_item_id,
               frame_number, hsn_code,
               battery_no, charger_no, motor_no,
               battery_serial, charger_serial, motor_serial,
               purchase_price, gst_amount, transport_cost, fitting_cost, lock_bell_cost,
               mrp, selling_price, status, is_auto_serial
             )
             VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, $8,
               $9, $10, $11,
               $9, $10, $11,
               $12, $13, $14, $15, $16,
               $17, $18, 'AVAILABLE', $19
             )
             RETURNING *`,
            [
              u.id,
              shopId,
              firm.id,
              line.variant_id,
              purchaseId,
              itemId,
              String(u.frame_number).trim().toUpperCase(),
              String(u.hsn_code || line.hsn_code || '87120010').trim(),
              String(u.battery_no || u.battery_serial || '').trim() || null,
              String(u.charger_no || u.charger_serial || '').trim() || null,
              String(u.motor_no || u.motor_serial || '').trim() || null,
              line.discountedUnitPrice.toFixed(2),
              perUnitGst.toFixed(2),
              line.transportPerUnit,
              line.fittingPerUnit,
              line.accPerUnit,
              Number(u.mrp) || Number(vInfo.mrp) || 0,
              Number(u.selling_price) || Number(vInfo.selling_price) || 0,
              Boolean(u.is_auto_serial),
            ]
          );
          const unit = {
            ...unitRes.rows[0],
            qr_payload: unitRes.rows[0].qr_payload || `CP|${shopCode}|${unitRes.rows[0].frame_number}`,
            shop_code: shopCode,
            shop_name: shopName,
            model_name: vInfo.model_name,
            brand_name: vInfo.brand_name,
            size: vInfo.size,
            color: vInfo.color,
          };
          await enqueueSync(client, shopId, 'cycle_units', u.id, 'INSERT', unitRes.rows[0]);
          createdUnits.push(unit);
        }
      }

      // 3. Insert Transport / GCN details if provided
      let transportRow = null;
      if (transport && (transport.transporter_name || transport.gr_rr_gcn_no)) {
        const tdId = crypto.randomUUID();
        const tdRes = await client.query(
          `INSERT INTO transport_details (
             id, shop_id, purchase_id, transporter_name, lr_gr_number, gr_rr_gcn_no,
             gr_rr_date, order_id, booking_id, origin_city, destination_city,
             transit_risk, dimensions_lbh, vehicle_number, vehicle_no, station,
             pvt_marka, nag_packages, actual_weight, volumetric_weight, charged_weight,
             freight_mode, freight_amount, pod_status
           )
           VALUES (
             $1, $2, $3, $4, $5, $5,
             $6::date, $7, $7, $8, $9,
             $10, $11, $12, $12, $13,
             $14, $15, $16, $17, $18,
             $19, $20, 'PENDING'
           )
           RETURNING *`,
          [
            tdId,
            shopId,
            purchaseId,
            String(transport.transporter_name || '').trim() || null,
            String(transport.gr_rr_gcn_no || '').trim() || null,
            transport.gr_rr_date || null,
            String(transport.booking_id || '').trim() || null,
            String(transport.origin_city || '').trim() || null,
            String(transport.destination_city || '').trim() || null,
            String(transport.transit_risk || '').trim() || null,
            String(transport.dimensions_lbh || '').trim() || null,
            String(transport.vehicle_no || '').trim().toUpperCase() || null,
            String(transport.station || '').trim() || null,
            String(transport.pvt_marka || '').trim() || null,
            transport.nag_packages ? Number(transport.nag_packages) : null,
            transport.actual_weight ? Number(transport.actual_weight) : null,
            transport.volumetric_weight ? Number(transport.volumetric_weight) : null,
            transport.charged_weight ? Number(transport.charged_weight) : null,
            String(transport.freight_mode || 'TO_PAY').trim(),
            Number(transport.freight_amount) || 0,
          ]
        );
        transportRow = tdRes.rows[0];
      }

      // 4. Update supplier balance & post ledger entry
      const balanceDelta = totalAmount - paidAmt;
      await client.query(
        `UPDATE suppliers SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2`,
        [balanceDelta.toFixed(2), supplier_id]
      );

      const accRes = await client.query(
        `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
        [shopId, firm.id]
      );
      const accountId = accRes.rows[0]?.id;
      if (accountId) {
        const purDesc = `Purchase ${internalPurNo} (${supplier.name || supplier.supplier_name})`;
        const purFy = getIndianFy(invDate);
        await client.query(
          `INSERT INTO ledger_entries (
             id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
             entry_date, reference_type, reference_id, debit_amount, credit_amount, description, narration
           )
           VALUES ($1, $2, $3, $4, $5, 'SUPPLIER', $6, $7::date, 'PURCHASE', $8, 0, $9, $10, $10)`,
          [
            crypto.randomUUID(),
            shopId,
            firm.id,
            accountId,
            purFy,
            supplier_id,
            invDate,
            purchaseId,
            totalAmount.toFixed(2),
            purDesc,
          ]
        );

        if (paidAmt > 0) {
          const payId = crypto.randomUUID();
          const payNo = `PAY-${invDate.replace(/-/g, '')}-${payId.slice(0, 6).toUpperCase()}`;
          await client.query(
            `INSERT INTO payments (
               id, shop_id, firm_id, account_id, payment_no, payment_type,
               party_type, party_id, supplier_id, purchase_id, payment_date, payment_mode, amount, notes, created_by
             )
             VALUES ($1, $2, $3, $4, $5, 'PAYMENT', 'SUPPLIER', $6, $6, $7, $8::date, $9, $10, $11, $12)`,
            [
              payId,
              shopId,
              firm.id,
              accountId,
              payNo,
              supplier_id,
              purchaseId,
              invDate,
              payment_mode,
              paidAmt.toFixed(2),
              `Advance/Payment on ${internalPurNo}`,
              userId,
            ]
          );
        }
      }

      // 5. Enqueue sync_queue
      await enqueueSync(client, shopId, 'purchases', purchaseId, 'INSERT', {
        purchase,
        cycle_units_count: createdUnits.length,
        transport: transportRow,
      });

      return {
        purchase,
        cycle_units: createdUnits,
        inserted_count: createdUnits.length,
        skipped_duplicates: [],
        transport: transportRow,
      };
    });

    return res.status(201).json(result);
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        error: 'Duplicate invoice number or frame number detected',
        inserted_count: 0,
        skipped_duplicates: [],
      });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        error: err.message,
        inserted_count: 0,
        skipped_duplicates: err.duplicate_frames || [],
      });
    }
    console.error('createPurchase error:', err);
    return res.status(500).json({ error: 'Failed to save purchase invoice' });
  }
}

// ----------------------------------------------------------------------------
// Short-Received, Transport/POD & Purchase Returns
// ----------------------------------------------------------------------------

async function listShortReceived(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  try {
    const items = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT *
         FROM (
           SELECT pi.id,
                  'PURCHASE'::text AS source_type,
                  pi.purchase_id,
                  NULL::uuid AS po_id,
                  pi.invoiced_qty,
                  pi.received_qty,
                  0::int AS damaged_qty,
                  pi.short_qty,
                  pi.unit_price,
                  'PCS'::text AS unit_code,
                  p.internal_pur_no,
                  p.invoice_number,
                  p.invoice_date,
                  s.name AS supplier_name,
                  m.name AS model_name,
                  COALESCE(v.size, v.wheel_size) AS size,
                  v.color
           FROM purchase_items pi
           JOIN purchases p ON p.id = pi.purchase_id
           JOIN suppliers s ON s.id = p.supplier_id
           JOIN cycle_variants v ON v.id = pi.variant_id
           JOIN cycle_models m ON m.id = v.model_id
           WHERE pi.shop_id = $1
             AND pi.invoiced_qty > pi.received_qty
             AND ($2::uuid IS NULL OR p.firm_id = $2::uuid)

           UNION ALL

           SELECT poi.id,
                  'PO'::text AS source_type,
                  NULL::uuid AS purchase_id,
                  po.id AS po_id,
                  poi.ordered_qty AS invoiced_qty,
                  poi.received_qty,
                  COALESCE(poi.damaged_qty, 0)::int AS damaged_qty,
                  (poi.ordered_qty - poi.received_qty) AS short_qty,
                  poi.unit_rate AS unit_price,
                  COALESCE(NULLIF(poi.unit_code, ''), 'PCS') AS unit_code,
                  po.po_no AS internal_pur_no,
                  po.po_no AS invoice_number,
                  COALESCE(po.grn_received_at::date, po.created_at::date) AS invoice_date,
                  s.name AS supplier_name,
                  COALESCE(m.name, poi.item_name) AS model_name,
                  COALESCE(v.size, v.wheel_size, '') AS size,
                  COALESCE(v.color, '') AS color
           FROM purchase_order_items poi
           JOIN purchase_orders po ON po.id = poi.po_id
           JOIN suppliers s ON s.id = po.supplier_id
           LEFT JOIN cycle_variants v ON v.id = poi.variant_id
           LEFT JOIN cycle_models m ON m.id = v.model_id
           WHERE po.shop_id = $1
             AND po.grn_received_at IS NOT NULL
             AND po.status IN ('PARTIAL', 'SENT', 'DRAFT')
             AND poi.ordered_qty > poi.received_qty
             AND ($2::uuid IS NULL OR po.firm_id = $2::uuid)
             AND NOT EXISTS (
               SELECT 1
               FROM purchase_items pi2
               JOIN purchases p2 ON p2.id = pi2.purchase_id
               WHERE p2.shop_id = po.shop_id
                 AND p2.supplier_id = po.supplier_id
                 AND pi2.variant_id = poi.variant_id
                 AND pi2.invoiced_qty > pi2.received_qty
                 AND (
                   p2.notes = 'GRN received against ' || po.po_no
                   OR p2.notes LIKE '%(PO: ' || po.po_no || ')%'
                 )
             )
         ) combined
         ORDER BY combined.invoice_date DESC NULLS LAST, combined.internal_pur_no DESC`,
        [shopId, firmId]
      );
      return r.rows;
    });
    return res.json({ short_received: items });
  } catch (err) {
    console.error('listShortReceived error:', err);
    return res.status(500).json({ error: 'Failed to load short-received register' });
  }
}

async function listTransport(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  try {
    const entries = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT td.*, p.internal_pur_no, p.invoice_number, p.invoice_date, s.name AS supplier_name
         FROM transport_details td
         JOIN purchases p ON p.id = td.purchase_id
         JOIN suppliers s ON s.id = p.supplier_id
         WHERE td.shop_id = $1
           AND ($2::uuid IS NULL OR p.firm_id = $2::uuid)
         ORDER BY td.created_at DESC`,
        [shopId, firmId]
      );
      return r.rows;
    });
    return res.json({ transport: entries });
  } catch (err) {
    console.error('listTransport error:', err);
    return res.status(500).json({ error: 'Failed to load transport register' });
  }
}

async function markPodReceived(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const { id } = req.params;
  const { pod_date } = req.body || {};

  if (!UUID_REGEX.test(String(id || '').trim())) {
    return res.status(400).json({ error: 'Invalid transport record id' });
  }
  const cleanPodDate = pod_date ? String(pod_date).trim() : null;
  if (cleanPodDate && !/^\d{4}-\d{2}-\d{2}$/.test(cleanPodDate)) {
    return res.status(400).json({ error: 'pod_date must be in YYYY-MM-DD format' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE transport_details td
         SET pod_status = 'RECEIVED',
             pod_date = COALESCE($1::date, CURRENT_DATE),
             updated_at = NOW()
         FROM purchases p
         WHERE td.purchase_id = p.id
           AND td.id = $2
           AND td.shop_id = $3
           AND ($4::uuid IS NULL OR p.firm_id = $4::uuid)
         RETURNING td.*`,
        [cleanPodDate, id, shopId, tokenFirmId || null]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'transport_details', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!updated) return res.status(404).json({ error: 'Transport record not found' });
    return res.json({ transport: updated });
  } catch (err) {
    console.error('markPodReceived error:', err);
    return res.status(500).json({ error: 'Failed to mark POD received' });
  }
}

async function listPurchaseReturns(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  try {
    const returns = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT pr.*, s.name AS supplier_name, cu.frame_number,
                m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color,
                p.internal_pur_no, p.invoice_number
         FROM purchase_returns pr
         JOIN suppliers s ON s.id = pr.supplier_id
         JOIN cycle_units cu ON cu.id = pr.cycle_unit_id
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         LEFT JOIN purchases p ON p.id = pr.purchase_id
         WHERE pr.shop_id = $1
           AND ($2::uuid IS NULL OR pr.firm_id = $2::uuid)
         ORDER BY pr.return_date DESC, pr.created_at DESC`,
        [shopId, firmId]
      );
      return r.rows;
    });
    return res.json({ returns });
  } catch (err) {
    console.error('listPurchaseReturns error:', err);
    return res.status(500).json({ error: 'Failed to load purchase returns' });
  }
}

async function createPurchaseReturn(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: tokenFirmId } = req.user;
  const {
    cycle_unit_id,
    supplier_id,
    reason,
    return_amount,
    credit_note_no = '',
    return_date,
  } = req.body || {};

  if (!cycle_unit_id || !String(reason || '').trim()) {
    return res.status(400).json({ error: 'cycle_unit_id and reason are required' });
  }

  const returnId = crypto.randomUUID();
  const retDate = return_date ? String(return_date).trim() : new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(retDate)) {
    return res.status(400).json({ error: 'return_date must be in YYYY-MM-DD format' });
  }

  try {
    const retRecord = await withShopRls(shopId, async (client) => {
      const unitRes = await client.query(
        `SELECT cu.*, p.supplier_id AS pur_supplier_id
         FROM cycle_units cu
         LEFT JOIN purchases p ON p.id = cu.purchase_id
         WHERE cu.id = $1 AND cu.shop_id = $2
         FOR UPDATE OF cu`,
        [cycle_unit_id, shopId]
      );
      if (unitRes.rows.length === 0) {
        const err = new Error('Cycle unit not found');
        err.statusCode = 404;
        throw err;
      }
      const unit = unitRes.rows[0];
      if (unit.status !== 'AVAILABLE') {
        const err = new Error(`Only AVAILABLE cycle units can be returned (current: ${unit.status})`);
        err.statusCode = 409;
        throw err;
      }

      const firm = await resolveActiveFirm(client, shopId, tokenFirmId);
      const explicitSupId = supplier_id ? String(supplier_id).trim() : null;
      if (explicitSupId && !UUID_REGEX.test(explicitSupId)) {
        const err = new Error('Invalid supplier_id');
        err.statusCode = 400;
        throw err;
      }

      let resolvedSupplierId = explicitSupId || unit.pur_supplier_id || unit.supplier_id || null;
      if (!resolvedSupplierId) {
        const defaultSupRes = await client.query(
          `SELECT id
           FROM suppliers
           WHERE shop_id = $1
             AND is_active = TRUE
             AND ($2::uuid IS NULL OR firm_id = $2::uuid OR firm_id IS NULL)
           ORDER BY CASE WHEN firm_id = $2::uuid THEN 0 ELSE 1 END, created_at ASC
           LIMIT 1`,
          [shopId, firm?.id || unit.firm_id || null]
        );
        resolvedSupplierId = defaultSupRes.rows[0]?.id || null;
      }

      if (!resolvedSupplierId) {
        const err = new Error('No supplier found for this cycle unit. Please select a supplier or create one first.');
        err.statusCode = 400;
        throw err;
      }

      const supChk = await client.query(
        `SELECT id FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [resolvedSupplierId, shopId]
      );
      if (supChk.rows.length === 0) {
        const err = new Error('Selected supplier not found for this shop');
        err.statusCode = 404;
        throw err;
      }
      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM purchase_returns WHERE shop_id = $1`,
        [shopId]
      );
      const returnNo = `PR-${retDate.replace(/-/g, '')}-${String((countRes.rows[0]?.cnt || 0) + 1).padStart(3, '0')}`;
      const amount = Number(return_amount) || Number(unit.landing_cost) || 0;

      await client.query(
        `UPDATE cycle_units SET status = 'RETURNED', updated_at = NOW() WHERE id = $1`,
        [cycle_unit_id]
      );

      const prRes = await client.query(
        `INSERT INTO purchase_returns (
           id, shop_id, firm_id, return_no, purchase_id, supplier_id, cycle_unit_id,
           return_date, reason, return_amount, credit_note_no, status, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11, 'COMPLETED', $12)
         RETURNING *`,
        [
          returnId,
          shopId,
          firm?.id || unit.firm_id,
          returnNo,
          unit.purchase_id || null,
          resolvedSupplierId,
          cycle_unit_id,
          retDate,
          String(reason).trim(),
          amount.toFixed(2),
          String(credit_note_no || '').trim() || null,
          userId,
        ]
      );

      await client.query(
        `UPDATE suppliers SET current_balance = current_balance - $1, updated_at = NOW() WHERE id = $2`,
        [amount.toFixed(2), resolvedSupplierId]
      );

      const accRes = await client.query(
        `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
        [shopId, firm?.id || unit.firm_id]
      );
      if (accRes.rows[0]?.id) {
        const retDesc = `Purchase Return ${returnNo} (${unit.frame_number})`;
        await client.query(
          `INSERT INTO ledger_entries (
             id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
             entry_date, reference_type, reference_id, debit_amount, credit_amount, description, narration
           )
           VALUES ($1, $2, $3, $4, $5, 'SUPPLIER', $6, $7::date, 'PURCHASE_RETURN', $8, $9, 0, $10, $10)`,
          [
            crypto.randomUUID(),
            shopId,
            firm?.id || unit.firm_id,
            accRes.rows[0].id,
            getIndianFy(retDate),
            resolvedSupplierId,
            retDate,
            returnId,
            amount.toFixed(2),
            retDesc,
          ]
        );
      }

      await enqueueSync(client, shopId, 'purchase_returns', returnId, 'INSERT', prRes.rows[0]);
      return prRes.rows[0];
    });

    return res.status(201).json({ purchase_return: retRecord });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('createPurchaseReturn error:', err);
    return res.status(500).json({ error: 'Failed to create purchase return' });
  }
}

module.exports = {
  getPurchaseMeta,
  createSupplier,
  listPurchases,
  getPurchaseById,
  createPurchase,
  listShortReceived,
  listTransport,
  markPodReceived,
  listPurchaseReturns,
  createPurchaseReturn,
};
