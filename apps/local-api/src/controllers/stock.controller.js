const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { generateSequentialFrames } = require('../utils/frameNumbers');

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function canViewCost(client, user) {
  if (user.role === 'OWNER') return true;
  const r = await client.query(
    `SELECT r.permissions_json
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = $1
     LIMIT 1`,
    [user.user_id]
  );
  const perms = r.rows[0]?.permissions_json || {};
  return Boolean(perms.view_cost || perms.reports?.landing_cost);
}

function maskUnitCosts(unit) {
  const {
    purchase_price,
    gst_amount,
    transport_cost,
    fitting_cost,
    lock_bell_cost,
    accessories_cost,
    landing_cost,
    ...rest
  } = unit;
  return rest;
}

async function resolveDefaultFirmId(client, shopId, tokenFirmId) {
  if (tokenFirmId) return tokenFirmId;
  const res = await client.query(
    `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY is_default DESC LIMIT 1`,
    [shopId]
  );
  return res.rows[0]?.firm_id || null;
}

// ----------------------------------------------------------------------------
// 1. Available Stock Summary + Ageing + Valuation
// ----------------------------------------------------------------------------

async function getAvailableStock(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const showCost = await canViewCost(client, req.user);

      const summaryRes = await client.query(
        `SELECT v.id AS variant_id,
                COALESCE(v.sku_code, v.sku) AS sku_code,
                COALESCE(v.size, v.wheel_size) AS size,
                v.color,
                v.min_stock_alert,
                COALESCE(v.bulk_qty, 0)::int AS bulk_qty,
                COALESCE(v.default_selling_price, v.mrp) AS default_selling_price,
                m.id AS model_id,
                m.name AS model_name,
                m.is_electric,
                b.name AS brand_name,
                c.name AS category_name,
                COUNT(cu.id)::int AS available_frames,
                (COUNT(cu.id)::int + COALESCE(v.bulk_qty, 0)::int) AS available_count,
                (COUNT(cu.id)::int + COALESCE(v.bulk_qty, 0)::int) AS total_available,
                COUNT(cu.id) FILTER (WHERE NOW() - cu.created_at <= INTERVAL '30 days')::int AS age_0_30,
                COUNT(cu.id) FILTER (WHERE NOW() - cu.created_at > INTERVAL '30 days' AND NOW() - cu.created_at <= INTERVAL '60 days')::int AS age_31_60,
                COUNT(cu.id) FILTER (WHERE NOW() - cu.created_at > INTERVAL '60 days' AND NOW() - cu.created_at <= INTERVAL '90 days')::int AS age_61_90,
                COUNT(cu.id) FILTER (WHERE NOW() - cu.created_at > INTERVAL '90 days')::int AS age_90_plus,
                COALESCE(SUM(cu.landing_cost), 0)::numeric(14,2) AS variant_valuation
         FROM cycle_variants v
         JOIN cycle_models m ON m.id = v.model_id
         LEFT JOIN brands b ON b.id = m.brand_id
         LEFT JOIN categories c ON c.id = m.category_id
         LEFT JOIN cycle_units cu ON cu.variant_id = v.id AND cu.shop_id = $1 AND ($2::uuid IS NULL OR cu.firm_id = $2::uuid) AND UPPER(COALESCE(cu.status, 'AVAILABLE')) IN ('AVAILABLE', 'IN_STOCK')
         WHERE v.shop_id = $1 AND v.is_active = TRUE
         GROUP BY v.id, m.id, b.name, c.name
         ORDER BY available_count DESC, m.name ASC`,
        [shopId, firmId]
      );

      let totalAvailablePcs = 0;
      let lowStockVariants = 0;
      let ageing60Plus = 0;
      let totalValuation = 0;

      const variants = summaryRes.rows.map((row) => {
        totalAvailablePcs += row.available_count;
        const lowStock = row.available_count <= (row.min_stock_alert || 0);
        if (lowStock) lowStockVariants += 1;
        ageing60Plus += row.age_61_90 + row.age_90_plus;
        totalValuation += Number(row.variant_valuation || 0);

        const item = {
          ...row,
          low_stock: lowStock,
        };
        if (!showCost) {
          delete item.variant_valuation;
        }
        return item;
      });

      const kpis = {
        total_available_pcs: totalAvailablePcs,
        low_stock_variants: lowStockVariants,
        ageing_60_plus: ageing60Plus,
      };
      if (showCost) {
        kpis.total_valuation = Number(totalValuation.toFixed(2));
      }

      const unitsRes = await client.query(
        `SELECT cu.*,
                COALESCE(cv.sku_code, cv.sku) AS sku,
                COALESCE(cv.size, cv.wheel_size) AS size,
                cv.color,
                cm.name AS model_name,
                COALESCE(cm.is_electric, cm.is_e_cycle) AS is_electric,
                cm.hsn_code,
                b.name AS brand_name,
                c.name AS category_name
         FROM cycle_units cu
         LEFT JOIN cycle_variants cv ON cv.id = cu.variant_id
         LEFT JOIN cycle_models cm ON cm.id = cv.model_id
         LEFT JOIN brands b ON b.id = cm.brand_id
         LEFT JOIN categories c ON c.id = cm.category_id
         WHERE cu.shop_id = $1 AND UPPER(COALESCE(cu.status, 'AVAILABLE')) IN ('AVAILABLE', 'IN_STOCK')
         ORDER BY cu.created_at DESC
         LIMIT 500`,
        [shopId]
      );
      const units = showCost ? unitsRes.rows : unitsRes.rows.map(maskUnitCosts);

      return { can_view_cost: showCost, kpis, variants, units };
    });

    return res.json(data);
  } catch (err) {
    console.error('getAvailableStock error:', err);
    return res.status(500).json({ error: 'Failed to load available stock summary' });
  }
}

// ----------------------------------------------------------------------------
// 2. Physical Cycle Units Search & Update
// ----------------------------------------------------------------------------

function extractFrameFromQrOrRaw(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^CP\|/i.test(trimmed)) {
    const parts = trimmed.split('|');
    if (parts.length >= 3) {
      return parts.slice(2).join('|').trim();
    }
  }
  if (/^CYC:/i.test(trimmed)) {
    return trimmed.slice(4).trim();
  }
  return trimmed;
}

async function listUnits(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  const search = extractFrameFromQrOrRaw(req.query.search || '');
  const status = String(req.query.status || '').trim();
  const variantId = String(req.query.variant_id || '').trim() || null;
  const ageing = String(req.query.ageing || '').trim();

  try {
    const data = await withShopRls(shopId, async (client) => {
      const showCost = await canViewCost(client, req.user);

      let ageingClause = '';
      if (ageing === '0-30') ageingClause = `AND NOW() - cu.created_at <= INTERVAL '30 days'`;
      else if (ageing === '31-60')
        ageingClause = `AND NOW() - cu.created_at > INTERVAL '30 days' AND NOW() - cu.created_at <= INTERVAL '60 days'`;
      else if (ageing === '61-90')
        ageingClause = `AND NOW() - cu.created_at > INTERVAL '60 days' AND NOW() - cu.created_at <= INTERVAL '90 days'`;
      else if (ageing === '90+') ageingClause = `AND NOW() - cu.created_at > INTERVAL '90 days'`;

      const statusList = status
        ? status.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean)
        : null;

      const r = await client.query(
        `SELECT cu.*,
                COALESCE(cu.hsn_code, m.hsn_code, '87120010') AS hsn_code,
                EXTRACT(DAY FROM NOW() - cu.created_at)::int AS age_days,
                COALESCE(v.size, v.wheel_size, m.variant_size) AS size,
                COALESCE(v.color, m.variant_color) AS color,
                m.gear_type,
                COALESCE(v.sku_code, v.sku) AS sku_code,
                m.name AS model_name,
                m.is_electric,
                b.name AS brand_name,
                p.internal_pur_no
         FROM cycle_units cu
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         JOIN brands b ON b.id = m.brand_id
         LEFT JOIN purchases p ON p.id = cu.purchase_id
         WHERE cu.shop_id = $1
           AND ($5::uuid IS NULL OR cu.firm_id = $5::uuid)
           AND ($2::uuid IS NULL OR cu.variant_id = $2::uuid)
           AND ($3::text[] IS NULL OR cu.status = ANY($3::text[]))
           AND (
             $4 = ''
             OR cu.frame_number ILIKE '%' || $4 || '%'
             OR COALESCE(m.name, '') ILIKE '%' || $4 || '%'
             OR COALESCE(b.name, '') ILIKE '%' || $4 || '%'
             OR COALESCE(v.sku_code, v.sku, '') ILIKE '%' || $4 || '%'
             OR COALESCE(v.size, v.wheel_size, '') ILIKE '%' || $4 || '%'
             OR COALESCE(v.color, '') ILIKE '%' || $4 || '%'
             OR COALESCE(cu.battery_no, cu.battery_serial, '') ILIKE '%' || $4 || '%'
             OR COALESCE(cu.motor_no, cu.motor_serial, '') ILIKE '%' || $4 || '%'
             OR COALESCE(cu.charger_no, cu.charger_serial, '') ILIKE '%' || $4 || '%'
             OR COALESCE(cu.controller_no, '') ILIKE '%' || $4 || '%'
           )
           ${ageingClause}
         ORDER BY cu.created_at DESC`,
        [shopId, variantId, statusList, search, firmId]
      );

      const units = showCost ? r.rows : r.rows.map(maskUnitCosts);
      return { can_view_cost: showCost, units };
    });

    return res.json(data);
  } catch (err) {
    console.error('listUnits error:', err);
    return res.status(500).json({ error: 'Failed to load cycle units' });
  }
}

async function updateUnit(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { selling_price, hsn_code, battery_no, charger_no, motor_no, controller_no, notes } = req.body || {};

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const cleanBat = battery_no !== undefined ? String(battery_no || '').trim() || null : null;
      const cleanChg = charger_no !== undefined ? String(charger_no || '').trim() || null : null;
      const cleanMot = motor_no !== undefined ? String(motor_no || '').trim() || null : null;
      const cleanCtrl = controller_no !== undefined ? String(controller_no || '').trim() || null : null;
      const r = await client.query(
        `UPDATE cycle_units
         SET selling_price = COALESCE($1, selling_price),
             hsn_code = COALESCE($2, hsn_code),
             battery_no = COALESCE($3, battery_no),
             battery_serial = COALESCE($3, battery_serial),
             charger_no = COALESCE($4, charger_no),
             charger_serial = COALESCE($4, charger_serial),
             motor_no = COALESCE($5, motor_no),
             motor_serial = COALESCE($5, motor_serial),
             controller_no = COALESCE($6, controller_no),
             notes = COALESCE($7, notes),
             updated_at = NOW()
         WHERE id = $8 AND shop_id = $9
         RETURNING *`,
        [
          selling_price !== undefined ? Number(selling_price) : null,
          hsn_code !== undefined ? String(hsn_code || '87120010').trim() : null,
          cleanBat,
          cleanChg,
          cleanMot,
          cleanCtrl,
          notes !== undefined ? String(notes || '').trim() || null : null,
          id,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'cycle_units', id, 'UPDATE', r.rows[0]);
      const showCost = await canViewCost(client, req.user);
      return showCost ? r.rows[0] : maskUnitCosts(r.rows[0]);
    });

    if (!updated) return res.status(404).json({ error: 'Cycle unit not found' });
    return res.json({ unit: updated });
  } catch (err) {
    console.error('updateUnit error:', err);
    return res.status(500).json({ error: 'Failed to update cycle unit' });
  }
}

// ----------------------------------------------------------------------------
// 3. Opening Stock
// ----------------------------------------------------------------------------

async function addOpeningStock(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const {
    variant_id,
    frame_number,
    frame_numbers: rawFrameNumbers,
    frame_prefix,
    quantity = 1,
    hsn_code = '87120010',
    battery_no = null,
    charger_no = null,
    motor_no = null,
    controller_no = null,
    purchase_price = 0,
    gst_amount = 0,
    transport_cost = 0,
    fitting_cost = 0,
    accessories_cost = 0,
    selling_price = 0,
    mrp = 0,
    condition = 'NEW',
    notes = '',
  } = req.body || {};

  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
    return res.status(400).json({ error: 'Maximum 200 units can be added at once.' });
  }

  const cleanFrame = String(frame_number || '').trim().toUpperCase();
  const explicitFrames = rawFrameNumbers === undefined || rawFrameNumbers === null
    ? (cleanFrame ? [cleanFrame] : [])
    : (Array.isArray(rawFrameNumbers) ? rawFrameNumbers : String(rawFrameNumbers).split(/[\r\n,;]+/))
      .map((frame) => String(frame || '').trim().toUpperCase())
      .filter(Boolean);
  if (explicitFrames.length > 200) {
    return res.status(400).json({ error: 'Maximum 200 units can be added at once.' });
  }
  if (!variant_id || (explicitFrames.length === 0 && !frame_prefix && qty === 1)) {
    return res.status(400).json({ error: 'variant_id and frame_number or a positive quantity are required' });
  }

  const accCost = Number(accessories_cost) || 0;
  const cleanBat = String(battery_no || '').trim() || null;
  const cleanChg = String(charger_no || '').trim() || null;
  const cleanMot = String(motor_no || '').trim() || null;
  const cleanCtrl = String(controller_no || '').trim() || null;

  if (String(req.body?.stock_mode || '').toUpperCase() === 'BULK' && variant_id && qty >= 1) {
    try {
      const bulkResult = await withShopRls(shopId, async (client) => {
        const up = await client.query(
          `UPDATE cycle_variants
           SET bulk_qty = COALESCE(bulk_qty, 0) + $1,
               default_selling_price = CASE WHEN $2 > 0 THEN $2 ELSE default_selling_price END,
               mrp = CASE WHEN $3 > 0 THEN $3 ELSE mrp END,
               updated_at = NOW()
           WHERE id = $4 AND shop_id = $5
           RETURNING id, COALESCE(sku_code, sku) AS sku, COALESCE(bulk_qty, 0)::int AS bulk_qty`,
          [qty, Number(selling_price) || 0, Number(mrp) || 0, variant_id, shopId]
        );
        if (up.rows.length === 0) {
          const err = new Error('Cycle variant not found');
          err.statusCode = 404;
          throw err;
        }
        return up.rows[0];
      });
      return res.status(201).json({
        stock_mode: 'BULK',
        added_bulk_qty: qty,
        variant: bulkResult,
      });
    } catch (err) {
      return res.status(err.statusCode || 500).json({ error: err.message || 'Failed to add bulk stock' });
    }
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const firmId = await resolveDefaultFirmId(client, shopId, tokenFirmId);
      let framesToInsert = explicitFrames;
      if (framesToInsert.length === 0 || (qty > 1 && rawFrameNumbers == null)) {
        let prefix = String(frame_prefix || '').trim();
        if (!prefix) {
          const vr = await client.query(
            `SELECT COALESCE(cv.sku_code, cv.sku) AS sku_code, cm.name AS model_name
             FROM cycle_variants cv
             JOIN cycle_models cm ON cm.id = cv.model_id
             WHERE cv.id = $1 AND cv.shop_id = $2`,
            [variant_id, shopId]
          );
          prefix = vr.rows[0]?.sku_code || vr.rows[0]?.model_name || 'CYC';
        }
        framesToInsert = await generateSequentialFrames(client, shopId, prefix, qty);
      }

      const uniqueFrames = [];
      const seenFrames = new Set();
      const skippedDuplicates = [];
      for (const frame of framesToInsert) {
        if (seenFrames.has(frame)) skippedDuplicates.push(frame);
        else {
          seenFrames.add(frame);
          uniqueFrames.push(frame);
        }
      }
      const existingRes = await client.query(
        `SELECT UPPER(frame_number) AS frame_number
         FROM cycle_units
         WHERE shop_id = $1 AND UPPER(frame_number) = ANY($2::text[])`,
        [shopId, uniqueFrames]
      );
      const existingFrames = new Set(existingRes.rows.map((row) => row.frame_number));
      const framesToKeep = uniqueFrames.filter((frame) => {
        if (!existingFrames.has(frame)) return true;
        skippedDuplicates.push(frame);
        return false;
      });
      const shopRes = await client.query('SELECT code AS shop_code FROM shops WHERE id = $1', [shopId]);
      const shopCode = shopRes.rows[0]?.shop_code || '';
      const insertedUnits = [];
      for (const frameNo of framesToKeep) {
        const unitId = crypto.randomUUID();
        const r = await client.query(
          `INSERT INTO cycle_units (
             id, shop_id, firm_id, variant_id, frame_number, hsn_code,
             battery_no, charger_no, motor_no, controller_no,
             battery_serial, charger_serial, motor_serial,
             purchase_price, gst_amount, transport_cost, fitting_cost,
             lock_bell_cost, accessories_cost, mrp, selling_price,
             condition, status, notes
           )
           VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $19,
             $7, $8, $9,
             $10, $11, $12, $13,
             $14, $14, $15, $16,
             $17, 'AVAILABLE', $18
           )
           RETURNING *`,
          [
            unitId,
            shopId,
            firmId,
            variant_id,
            frameNo,
            String(hsn_code || '87120010').trim(),
            cleanBat,
            cleanChg,
            cleanMot,
            Number(purchase_price) || Number(req.body?.landing_cost) || 0,
            Number(gst_amount) || 0,
            Number(transport_cost) || 0,
            Number(fitting_cost) || 0,
            accCost,
            Number(mrp) || Number(selling_price) || 0,
            Number(selling_price) || 0,
            String(condition || 'NEW').trim().toUpperCase(),
            String(notes || '').trim() || 'Opening Stock',
            cleanCtrl,
          ]
        );
        await enqueueSync(client, shopId, 'cycle_units', unitId, 'INSERT', r.rows[0]);
        insertedUnits.push({
          ...r.rows[0],
          qr_payload: `CP|${shopCode}|${r.rows[0].frame_number}`,
        });
      }
      return {
        units: insertedUnits,
        inserted_count: insertedUnits.length,
        skipped_duplicates: [...new Set(skippedDuplicates)],
      };
    });

    return res.status(201).json({
      unit: result.units[0] || null,
      ...result,
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({
        error: `Frame number "${cleanFrame}" already exists`,
        inserted_count: 0,
        skipped_duplicates: cleanFrame ? [cleanFrame] : [],
      });
    }
    console.error('addOpeningStock error:', err);
    return res.status(500).json({ error: 'Failed to add opening stock' });
  }
}

// ----------------------------------------------------------------------------
// 4. Stock Adjustments (ACID + Approval Rules)
// ----------------------------------------------------------------------------

async function listAdjustments(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const adjustments = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT sa.*, cu.frame_number, m.name AS model_name,
                u.full_name AS adjusted_by_name
         FROM stock_adjustments sa
         JOIN cycle_units cu ON cu.id = sa.cycle_unit_id
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         LEFT JOIN users u ON u.id = sa.adjusted_by
         WHERE sa.shop_id = $1
         ORDER BY sa.created_at DESC`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ adjustments });
  } catch (err) {
    console.error('listAdjustments error:', err);
    return res.status(500).json({ error: 'Failed to load stock adjustments' });
  }
}

async function adjustStock(req, res) {
  const { shop_id: shopId, user_id: userId, role } = req.user;
  const { cycle_unit_id, adjustment_type, new_status, reason } = req.body || {};

  if (!cycle_unit_id || !adjustment_type || !new_status || !String(reason || '').trim()) {
    return res.status(400).json({
      error: 'cycle_unit_id, adjustment_type, new_status, and reason are required',
    });
  }

  const adjId = crypto.randomUUID();
  try {
    const result = await withShopRls(shopId, async (client) => {
      const unitRes = await client.query(
        `SELECT * FROM cycle_units WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [cycle_unit_id, shopId]
      );
      if (unitRes.rows.length === 0) {
        const err = new Error('Cycle unit not found');
        err.statusCode = 404;
        throw err;
      }
      const unit = unitRes.rows[0];
      if (unit.status === 'SOLD') {
        const err = new Error('Cannot adjust a SOLD cycle unit');
        err.statusCode = 409;
        throw err;
      }

      const shopRes = await client.query(
        `SELECT approval_rules_json FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      );
      const requiresOwner =
        shopRes.rows[0]?.approval_rules_json?.stock_adjustment_requires_owner !== false;
      const isApproved = role === 'OWNER' || !requiresOwner;
      const approvalStatus = isApproved ? 'APPROVED' : 'PENDING';

      if (isApproved) {
        await client.query(
          `UPDATE cycle_units SET status = $1, updated_at = NOW() WHERE id = $2`,
          [new_status, cycle_unit_id]
        );
      }

      const adjRes = await client.query(
        `INSERT INTO stock_adjustments (
           id, shop_id, cycle_unit_id, adjustment_type, previous_status, new_status,
           reason, adjusted_by, approved_by, approval_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          adjId,
          shopId,
          cycle_unit_id,
          adjustment_type,
          unit.status,
          new_status,
          String(reason).trim(),
          userId,
          isApproved ? userId : null,
          approvalStatus,
        ]
      );

      await enqueueSync(client, shopId, 'stock_adjustments', adjId, 'INSERT', adjRes.rows[0]);
      return adjRes.rows[0];
    });

    return res.status(201).json({ adjustment: result });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('adjustStock error:', err);
    return res.status(500).json({ error: 'Failed to adjust stock' });
  }
}

// ----------------------------------------------------------------------------
// 5. Physical Reconciliation
// ----------------------------------------------------------------------------

async function reconcileStock(req, res) {
  const { shop_id: shopId } = req.user;
  const rawList = Array.isArray(req.body?.frame_numbers) ? req.body.frame_numbers : [];
  const scannedFrames = [
    ...new Set(rawList.map((f) => String(f || '').trim().toUpperCase()).filter(Boolean)),
  ];

  try {
    const report = await withShopRls(shopId, async (client) => {
      const unitsRes = await client.query(
        `SELECT cu.id, cu.frame_number, cu.status, m.name AS model_name,
                COALESCE(v.size, v.wheel_size) AS size, v.color
         FROM cycle_units cu
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         WHERE cu.shop_id = $1`,
        [shopId]
      );

      const availableMap = new Map();
      const allMap = new Map();
      for (const u of unitsRes.rows) {
        allMap.set(u.frame_number.toUpperCase(), u);
        if (u.status === 'AVAILABLE') {
          availableMap.set(u.frame_number.toUpperCase(), u);
        }
      }

      const matched = [];
      const unrecorded = [];
      const scannedSet = new Set(scannedFrames);

      for (const frame of scannedFrames) {
        if (availableMap.has(frame)) {
          matched.push(availableMap.get(frame));
        } else {
          const existing = allMap.get(frame);
          unrecorded.push({
            frame_number: frame,
            system_status: existing ? existing.status : 'NOT_IN_SYSTEM',
          });
        }
      }

      const missingInShop = [];
      for (const [frame, unit] of availableMap.entries()) {
        if (!scannedSet.has(frame)) {
          missingInShop.push(unit);
        }
      }

      return {
        scanned_count: scannedFrames.length,
        system_available_count: availableMap.size,
        matched,
        missing_in_shop: missingInShop,
        unrecorded,
      };
    });

    return res.json(report);
  } catch (err) {
    console.error('reconcileStock error:', err);
    return res.status(500).json({ error: 'Failed to run physical reconciliation' });
  }
}

// ----------------------------------------------------------------------------
// 6. Bulk Import Opening Stock
// ----------------------------------------------------------------------------

function normalizeBulkImportRow(sourceRow) {
  const aliases = {
    cycle_model_or_sku: 'cycle_model_or_sku',
    variant_id: 'variant_id',
    sku: 'sku',
    sku_code: 'sku_code',
    model_name: 'model_name',
    model: 'model',
    frame_number: 'frame_number',
    frame_no: 'frame_number',
    quantity: 'quantity',
    frame_prefix: 'frame_prefix',
    buy_price_total: 'buy_price_total',
    purchase_price: 'purchase_price',
    gst_amount: 'gst_amount',
    transport_cost: 'transport_cost',
    fitting_cost: 'fitting_cost',
    accessories_cost: 'accessories_cost',
    lock_bell_cost: 'lock_bell_cost',
    customer_selling_price: 'selling_price',
    selling_price: 'selling_price',
    mrp: 'mrp',
    e_cycle_battery_no: 'battery_no',
    battery_no: 'battery_no',
    battery_serial: 'battery_serial',
    e_cycle_motor_no: 'motor_no',
    motor_no: 'motor_no',
    motor_serial: 'motor_serial',
    e_cycle_charger_no: 'charger_no',
    charger_no: 'charger_no',
    charger_serial: 'charger_serial',
    hsn_code: 'hsn_code',
  };
  const normalized = {};

  for (const [rawHeader, rawValue] of Object.entries(sourceRow || {})) {
    const header = String(rawHeader || '')
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
      .replace(/_+/g, '_');
    const field = Object.prototype.hasOwnProperty.call(aliases, header) ? aliases[header] : null;
    if (!field) continue;

    const value = typeof rawValue === 'string' ? rawValue.trim() : rawValue;
    if (value !== undefined && value !== null && String(value).trim() !== '') {
      normalized[field] = value;
    }
  }

  return normalized;
}

function parseBulkImportAmount(value, fieldName, rowNumber, errors) {
  if (value === undefined || value === null || String(value).trim() === '') return 0;
  const normalized = String(value).replace(/[₹,\s]/g, '');
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0) {
    errors.push(`Row ${rowNumber}: ${fieldName} must be a non-negative number`);
    return null;
  }
  return amount;
}

async function importBulkStock(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const autoCreateMissing = Boolean(req.body?.auto_create_missing);

  if (rows.length === 0) {
    return res.status(400).json({ error: 'No rows provided for import' });
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  try {
    const summary = await withShopRls(shopId, async (client) => {
      const firmId = await resolveDefaultFirmId(client, shopId, tokenFirmId);
      let insertedCount = 0;
      let autoCreatedCount = 0;
      const skippedDuplicates = [];
      const errors = [];
      const rowResults = [];
      const batchSeenFrames = new Set();
      let cachedSampleSkus = null;

      async function getSampleSkus() {
        if (cachedSampleSkus !== null) return cachedSampleSkus;
        const sRes = await client.query(
          `SELECT COALESCE(NULLIF(cv.sku_code, ''), NULLIF(cv.sku, ''), cm.name) AS label
           FROM cycle_variants cv
           JOIN cycle_models cm ON cm.id = cv.model_id
           WHERE cv.shop_id = $1
           ORDER BY cv.created_at ASC
           LIMIT 3`,
          [shopId]
        );
        cachedSampleSkus = sRes.rows.map((r) => r.label).filter(Boolean);
        return cachedSampleSkus;
      }

      async function autoCreateVariantForRow(inputLabel, row) {
        const cleanLabel = String(inputLabel || '').trim();
        if (!cleanLabel) return null;

        let catRes = await client.query(
          `SELECT id FROM categories WHERE shop_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [shopId]
        );
        let categoryId = catRes.rows[0]?.id;
        if (!categoryId) {
          categoryId = crypto.randomUUID();
          await client.query(
            `INSERT INTO categories (id, shop_id, name) VALUES ($1, $2, 'General Cycles')`,
            [categoryId, shopId]
          );
        }

        let compRes = await client.query(
          `SELECT id FROM companies WHERE shop_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [shopId]
        );
        let companyId = compRes.rows[0]?.id;
        if (!companyId) {
          companyId = crypto.randomUUID();
          await client.query(
            `INSERT INTO companies (id, shop_id, name) VALUES ($1, $2, 'Showroom Catalog')`,
            [companyId, shopId]
          );
        }

        let brandRes = await client.query(
          `SELECT id FROM brands WHERE shop_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [shopId]
        );
        let brandId = brandRes.rows[0]?.id;
        if (!brandId) {
          brandId = crypto.randomUUID();
          await client.query(
            `INSERT INTO brands (id, shop_id, company_id, name) VALUES ($1, $2, $3, 'General')`,
            [brandId, shopId, companyId]
          );
        }

        const isElectric = Boolean(row.battery_no || row.battery_serial || row.motor_no || row.motor_serial || row.charger_no || row.charger_serial);
        const hsn = String(row.hsn_code || (isElectric ? '87116010' : '87120010')).trim();
        const modelId = crypto.randomUUID();
        await client.query(
          `INSERT INTO cycle_models (id, shop_id, brand_id, category_id, name, is_electric, is_e_cycle, hsn_code)
           VALUES ($1, $2, $3, $4, $5, $6, $6, $7)`,
          [modelId, shopId, brandId, categoryId, cleanLabel, isElectric, hsn]
        );

        const skuVal = cleanLabel.toUpperCase().replace(/\s+/g, '-').slice(0, 60);
        const varId = crypto.randomUUID();
        const sellPrice = Number(String(row.selling_price ?? 0).replace(/[₹,\s]/g, '')) || 0;
        const mrpVal = Number(String(row.mrp ?? sellPrice).replace(/[₹,\s]/g, '')) || sellPrice;

        await client.query(
          `INSERT INTO cycle_variants (
             id, shop_id, model_id, sku_code, sku, size, wheel_size, color,
             default_selling_price, mrp
           )
           VALUES ($1, $2, $3, $4, $4, 'STD', 'STD', 'Standard', $5, $6)`,
          [varId, shopId, modelId, skuVal, sellPrice, mrpVal]
        );
        autoCreatedCount += 1;
        cachedSampleSkus = null;
        return { id: varId, sku_code: skuVal, auto_created: true };
      }

      async function resolveVariantForRow(row) {
        const cycleModelOrSku = String(row.cycle_model_or_sku || '').trim();
        const rawVariantId = String(row.variant_id || (uuidRegex.test(cycleModelOrSku) ? cycleModelOrSku : '')).trim();
        if (uuidRegex.test(rawVariantId)) {
          const r = await client.query(
            `SELECT id, COALESCE(sku_code, sku) AS sku_code FROM cycle_variants WHERE id = $1 AND shop_id = $2 LIMIT 1`,
            [rawVariantId, shopId]
          );
          if (r.rows.length > 0) return r.rows[0];
        }

        const rawSku = String(row.sku || row.sku_code || (!uuidRegex.test(cycleModelOrSku) ? cycleModelOrSku : '')).trim();
        if (rawSku) {
          const r = await client.query(
            `SELECT id, COALESCE(sku_code, sku) AS sku_code FROM cycle_variants
             WHERE shop_id = $1 AND (
               LOWER(TRIM(COALESCE(sku_code, ''))) = LOWER($2)
               OR LOWER(TRIM(COALESCE(sku, ''))) = LOWER($2)
               OR REGEXP_REPLACE(LOWER(COALESCE(sku_code, '')), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
               OR REGEXP_REPLACE(LOWER(COALESCE(sku, '')), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
             )
             LIMIT 1`,
            [shopId, rawSku]
          );
          if (r.rows.length > 0) return r.rows[0];
        }

        const rawModel = String(row.model_name || row.model || (!uuidRegex.test(cycleModelOrSku) ? cycleModelOrSku : '')).trim();
        if (rawModel) {
          const r = await client.query(
            `SELECT cv.id, COALESCE(cv.sku_code, cv.sku) AS sku_code
             FROM cycle_variants cv
             JOIN cycle_models cm ON cm.id = cv.model_id
             LEFT JOIN brands b ON b.id = cm.brand_id
             WHERE cv.shop_id = $1 AND (
               LOWER(TRIM(cm.name)) = LOWER($2)
               OR LOWER(TRIM(CONCAT_WS(' ', b.name, cm.name))) = LOWER($2)
               OR REGEXP_REPLACE(LOWER(cm.name), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
               OR REGEXP_REPLACE(LOWER(CONCAT_WS('', b.name, cm.name)), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
             )
             ORDER BY cv.created_at ASC LIMIT 1`,
            [shopId, rawModel]
          );
          if (r.rows.length > 0) return r.rows[0];
        }

        if (autoCreateMissing && (rawSku || rawModel)) {
          return autoCreateVariantForRow(rawSku || rawModel, row);
        }
        return null;
      }

      for (let i = 0; i < rows.length; i += 1) {
        const row = normalizeBulkImportRow(rows[i]);
        const skuInput = String(row.cycle_model_or_sku || row.sku || row.sku_code || row.model_name || row.model || row.variant_id || '').trim();
        const rawFrameInput = String(row.frame_number || '').trim().toUpperCase();
        const rawQtyVal = String(row.quantity ?? '').trim() ? Number(row.quantity) : 1;
        const variant = await resolveVariantForRow(row);
        if (!variant) {
          const samples = await getSampleSkus();
          const hint = samples.length > 0
            ? ` Available shop SKUs include: ${samples.join(', ')}.`
            : ' Please add/load cycle models in Masters first, or enable "Auto-create missing Model/SKU".';
          const msg = `Row ${i + 1}: could not match '${skuInput || '(blank)'}'.${hint}`;
          errors.push(msg);
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrameInput || (Number.isInteger(rawQtyVal) && rawQtyVal > 0 ? `Auto-Serial (Qty ${rawQtyVal})` : '—'),
            sku_input: skuInput || '(blank)',
            matched_sku: null,
            qty: Number.isFinite(rawQtyVal) ? rawQtyVal : 1,
            buy_price: Number(String(row.buy_price_total ?? row.purchase_price ?? 0).replace(/[₹,\s]/g, '')) || 0,
            selling_price: Number(String(row.selling_price ?? 0).replace(/[₹,\s]/g, '')) || 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: msg,
          });
          continue;
        }

        const qty = String(row.quantity ?? '').trim() ? Number(row.quantity) : 1;
        if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
          const msg = `Row ${i + 1}: quantity must be a whole number between 1 and 200`;
          errors.push(msg);
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrameInput || '—',
            sku_input: skuInput || variant.sku_code,
            matched_sku: variant.sku_code,
            qty: Number.isFinite(qty) ? qty : 0,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: msg,
          });
          continue;
        }
        const rawFrame = rawFrameInput;
        if (qty > 1 && rawFrame) {
          const msg = `Row ${i + 1}: leave Frame_Number blank when Quantity is greater than 1 to generate serial numbers`;
          errors.push(msg);
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrame,
            sku_input: skuInput || variant.sku_code,
            matched_sku: variant.sku_code,
            qty,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: msg,
          });
          continue;
        }

        let framesForRow = [];
        if (!rawFrame) {
          const prefix = String(
            row.frame_prefix || variant.sku_code || row.sku || row.sku_code || row.cycle_model_or_sku || row.model_name || row.model || 'CYC'
          ).trim();
          framesForRow = await generateSequentialFrames(client, shopId, prefix, qty, batchSeenFrames);
        } else {
          framesForRow = [rawFrame];
        }

        const hasBuyPriceTotal = row.buy_price_total !== undefined;
        const rowErrStart = errors.length;
        const purchasePrice = parseBulkImportAmount(
          hasBuyPriceTotal ? row.buy_price_total : row.purchase_price,
          hasBuyPriceTotal ? 'Buy_Price_Total' : 'purchase_price',
          i + 1,
          errors
        );
        const gstAmount = hasBuyPriceTotal ? 0 : parseBulkImportAmount(row.gst_amount, 'gst_amount', i + 1, errors);
        const transportCost = hasBuyPriceTotal ? 0 : parseBulkImportAmount(row.transport_cost, 'transport_cost', i + 1, errors);
        const fittingCost = hasBuyPriceTotal ? 0 : parseBulkImportAmount(row.fitting_cost, 'fitting_cost', i + 1, errors);
        const accessoriesCost = hasBuyPriceTotal ? 0 : parseBulkImportAmount(
          row.accessories_cost ?? row.lock_bell_cost,
          'accessories_cost',
          i + 1,
          errors
        );
        const sellingPrice = parseBulkImportAmount(row.selling_price, 'Customer_Selling_Price', i + 1, errors);
        const mrp = parseBulkImportAmount(row.mrp, 'mrp', i + 1, errors);
        if ([purchasePrice, gstAmount, transportCost, fittingCost, accessoriesCost, sellingPrice, mrp].includes(null)) {
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrame || `Auto-Serial (Qty ${qty})`,
            sku_input: skuInput || variant.sku_code,
            matched_sku: variant.sku_code,
            qty,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: errors.slice(rowErrStart).join('; ') || 'Invalid numeric amount',
          });
          continue;
        }

        let rowInserted = 0;
        let rowSkipped = 0;
        const insertedFramesForRow = [];
        for (const frame of framesForRow) {
          if (batchSeenFrames.has(frame)) {
            skippedDuplicates.push(frame);
            rowSkipped += 1;
            continue;
          }
          const dupCheck = await client.query(
            `SELECT id FROM cycle_units WHERE shop_id = $1 AND UPPER(frame_number) = $2 LIMIT 1`,
            [shopId, frame]
          );
          if (dupCheck.rows.length > 0) {
            skippedDuplicates.push(frame);
            rowSkipped += 1;
            continue;
          }
          batchSeenFrames.add(frame);

          const unitId = crypto.randomUUID();
          const bat = String(row.battery_no || row.battery_serial || '').trim() || null;
          const chg = String(row.charger_no || row.charger_serial || '').trim() || null;
          const mot = String(row.motor_no || row.motor_serial || '').trim() || null;
          const hsn = String(row.hsn_code || '87120010').trim();

          const unitRes = await client.query(
            `INSERT INTO cycle_units (
               id, shop_id, firm_id, variant_id, frame_number, hsn_code,
               battery_no, charger_no, motor_no,
               battery_serial, charger_serial, motor_serial,
               purchase_price, gst_amount, transport_cost, fitting_cost,
               lock_bell_cost, accessories_cost, mrp, selling_price,
               condition, status, notes
             )
             VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, $8, $9,
               $7, $8, $9,
               $10, $11, $12, $13,
               $14, $14, $15, $16,
               'NEW', 'AVAILABLE', 'Bulk Opening Import'
             )
             RETURNING *`,
            [
              unitId,
              shopId,
              firmId,
              variant.id,
              frame,
              hsn,
              bat,
              chg,
              mot,
              purchasePrice,
              gstAmount,
              transportCost,
              fittingCost,
              accessoriesCost,
              mrp || sellingPrice,
              sellingPrice,
            ]
          );
          await enqueueSync(client, shopId, 'cycle_units', unitId, 'INSERT', unitRes.rows[0]);
          insertedCount += 1;
          rowInserted += 1;
          insertedFramesForRow.push(frame);
        }

        rowResults.push({
          row_number: i + 1,
          frame_number: insertedFramesForRow.length === 1
            ? insertedFramesForRow[0]
            : rawFrame || (insertedFramesForRow.length > 0 ? `${insertedFramesForRow[0]} .. (${insertedFramesForRow.length})` : '—'),
          sku_input: skuInput || variant.sku_code,
          matched_sku: variant.sku_code,
          qty,
          buy_price: purchasePrice,
          selling_price: sellingPrice,
          target_action: rowInserted > 0 ? (variant.auto_created ? 'AUTO_CREATED + INSERTED' : 'INSERTED') : 'SKIP_DUPLICATE',
          status: rowInserted > 0 ? 'IMPORTED' : 'SKIPPED',
          message: rowInserted > 0
            ? `Imported ${rowInserted} unit(s)${variant.auto_created ? ' (auto-created SKU)' : ''}${rowSkipped > 0 ? `, skipped ${rowSkipped} duplicate` : ''}`
            : `Skipped duplicate frame '${rawFrame || framesForRow[0]}'`,
        });
      }

      return {
        inserted_count: insertedCount,
        auto_created_count: autoCreatedCount,
        skipped_duplicates: skippedDuplicates,
        errors,
        row_results: rowResults,
      };
    });

    return res.status(201).json(summary);
  } catch (err) {
    console.error('importBulkStock error:', err);
    return res.status(500).json({ error: 'Bulk import failed' });
  }
}

async function validateBulkImport(req, res) {
  const { shop_id: shopId } = req.user;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const autoCreateMissing = Boolean(req.body?.auto_create_missing);

  if (rows.length === 0) {
    return res.status(400).json({ error: 'No rows provided for validation' });
  }

  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  try {
    const result = await withShopRls(shopId, async (client) => {
      const batchSeenFrames = new Set();
      const rowResults = [];
      const counts = { new: 0, auto_create: 0, skipped: 0, warnings: 0, errors: 0 };

      const sRes = await client.query(
        `SELECT COALESCE(NULLIF(cv.sku_code, ''), NULLIF(cv.sku, ''), cm.name) AS label
         FROM cycle_variants cv
         JOIN cycle_models cm ON cm.id = cv.model_id
         WHERE cv.shop_id = $1
         ORDER BY cv.created_at ASC
         LIMIT 3`,
        [shopId]
      );
      const sampleSkus = sRes.rows.map((r) => r.label).filter(Boolean);

      for (let i = 0; i < rows.length; i += 1) {
        const row = normalizeBulkImportRow(rows[i]);
        const skuInput = String(row.cycle_model_or_sku || row.sku || row.sku_code || row.model_name || row.model || row.variant_id || '').trim();
        const rawFrame = String(row.frame_number || '').trim().toUpperCase();
        const qty = String(row.quantity ?? '').trim() ? Number(row.quantity) : 1;

        let variant = null;
        const rawVariantId = String(row.variant_id || (uuidRegex.test(skuInput) ? skuInput : '')).trim();
        if (uuidRegex.test(rawVariantId)) {
          const r = await client.query(
            `SELECT id, COALESCE(sku_code, sku) AS sku_code FROM cycle_variants WHERE id = $1 AND shop_id = $2 LIMIT 1`,
            [rawVariantId, shopId]
          );
          if (r.rows.length > 0) variant = r.rows[0];
        }
        if (!variant && skuInput && !uuidRegex.test(skuInput)) {
          const r = await client.query(
            `SELECT id, COALESCE(sku_code, sku) AS sku_code FROM cycle_variants
             WHERE shop_id = $1 AND (
               LOWER(TRIM(COALESCE(sku_code, ''))) = LOWER($2)
               OR LOWER(TRIM(COALESCE(sku, ''))) = LOWER($2)
               OR REGEXP_REPLACE(LOWER(COALESCE(sku_code, '')), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
               OR REGEXP_REPLACE(LOWER(COALESCE(sku, '')), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
             )
             LIMIT 1`,
            [shopId, skuInput]
          );
          if (r.rows.length > 0) variant = r.rows[0];
        }
        if (!variant && skuInput && !uuidRegex.test(skuInput)) {
          const r = await client.query(
            `SELECT cv.id, COALESCE(cv.sku_code, cv.sku) AS sku_code
             FROM cycle_variants cv
             JOIN cycle_models cm ON cm.id = cv.model_id
             LEFT JOIN brands b ON b.id = cm.brand_id
             WHERE cv.shop_id = $1 AND (
               LOWER(TRIM(cm.name)) = LOWER($2)
               OR LOWER(TRIM(CONCAT_WS(' ', b.name, cm.name))) = LOWER($2)
               OR REGEXP_REPLACE(LOWER(cm.name), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
               OR REGEXP_REPLACE(LOWER(CONCAT_WS('', b.name, cm.name)), '[^a-z0-9]', '', 'g') = REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', '', 'g')
             )
             ORDER BY cv.created_at ASC LIMIT 1`,
            [shopId, skuInput]
          );
          if (r.rows.length > 0) variant = r.rows[0];
        }

        const willAutoCreate = !variant && autoCreateMissing && Boolean(skuInput);
        if (!variant && !willAutoCreate) {
          const hint = sampleSkus.length > 0
            ? ` Available SKUs: ${sampleSkus.join(', ')}.`
            : ' Enable Auto-create or add models in Masters.';
          counts.errors += 1;
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrame || (Number.isInteger(qty) && qty > 0 ? `Auto-Serial (Qty ${qty})` : '—'),
            sku_input: skuInput || '(blank)',
            matched_sku: null,
            qty: Number.isFinite(qty) ? qty : 1,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: `Could not match '${skuInput || '(blank)'}'.${hint}`,
          });
          continue;
        }

        if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
          counts.errors += 1;
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrame || '—',
            sku_input: skuInput,
            matched_sku: variant?.sku_code || skuInput,
            qty: Number.isFinite(qty) ? qty : 0,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: 'Quantity must be a whole number between 1 and 200',
          });
          continue;
        }

        if (qty > 1 && rawFrame) {
          counts.errors += 1;
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrame,
            sku_input: skuInput,
            matched_sku: variant?.sku_code || skuInput,
            qty,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: 'Leave Frame_Number blank when Quantity > 1 to auto-generate serials',
          });
          continue;
        }

        const rowErrs = [];
        const hasBuyPriceTotal = row.buy_price_total !== undefined;
        const purchasePrice = parseBulkImportAmount(
          hasBuyPriceTotal ? row.buy_price_total : row.purchase_price,
          hasBuyPriceTotal ? 'Buy_Price_Total' : 'purchase_price',
          i + 1,
          rowErrs
        );
        const sellingPrice = parseBulkImportAmount(row.selling_price, 'Customer_Selling_Price', i + 1, rowErrs);
        if (purchasePrice === null || sellingPrice === null) {
          counts.errors += 1;
          rowResults.push({
            row_number: i + 1,
            frame_number: rawFrame || `Auto-Serial (Qty ${qty})`,
            sku_input: skuInput,
            matched_sku: variant?.sku_code || skuInput,
            qty,
            buy_price: 0,
            selling_price: 0,
            target_action: 'BLOCK',
            status: 'ERROR',
            message: rowErrs.join('; '),
          });
          continue;
        }

        if (rawFrame) {
          let isDup = batchSeenFrames.has(rawFrame);
          let dupReason = 'Duplicate Frame_Number inside this file';
          if (!isDup) {
            const dupCheck = await client.query(
              `SELECT id FROM cycle_units WHERE shop_id = $1 AND UPPER(frame_number) = $2 LIMIT 1`,
              [shopId, rawFrame]
            );
            if (dupCheck.rows.length > 0) {
              isDup = true;
              dupReason = 'Frame_Number already exists in shop database';
            }
          }
          if (isDup) {
            counts.skipped += 1;
            rowResults.push({
              row_number: i + 1,
              frame_number: rawFrame,
              sku_input: skuInput,
              matched_sku: variant?.sku_code || skuInput,
              qty,
              buy_price: purchasePrice,
              selling_price: sellingPrice,
              target_action: 'SKIP_DUPLICATE',
              status: 'SKIPPED',
              message: dupReason,
            });
            continue;
          }
          batchSeenFrames.add(rawFrame);
        }

        const hasPriceWarning = sellingPrice > 0 && purchasePrice > sellingPrice;
        if (hasPriceWarning) counts.warnings += 1;
        if (willAutoCreate) {
          counts.auto_create += 1;
        } else {
          counts.new += qty;
        }

        rowResults.push({
          row_number: i + 1,
          frame_number: rawFrame || `Auto-Serial (Qty ${qty})`,
          sku_input: skuInput,
          matched_sku: variant?.sku_code || `${skuInput} (New)`,
          qty,
          buy_price: purchasePrice,
          selling_price: sellingPrice,
          target_action: willAutoCreate ? 'AUTO_CREATE + INSERT' : 'INSERT',
          status: hasPriceWarning ? 'WARNING' : 'NEW',
          message: hasPriceWarning
            ? `Buy price (₹${purchasePrice}) exceeds Selling price (₹${sellingPrice})`
            : willAutoCreate
              ? `Will auto-create SKU in Masters & insert ${qty} unit(s)`
              : rawFrame
                ? 'Ready to insert 1 cycle unit'
                : `Ready to auto-generate & insert ${qty} serial unit(s)`,
        });
      }

      return {
        database_checked: true,
        counts,
        row_results: rowResults,
      };
    });

    return res.json(result);
  } catch (err) {
    console.error('validateBulkImport error:', err);
    return res.status(500).json({ error: 'Bulk validation failed' });
  }
}

async function listUnitReplacements(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const replacements = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT epr.*, u.full_name AS replaced_by_name
         FROM ecycle_part_replacements epr
         LEFT JOIN users u ON u.id = epr.replaced_by
         WHERE epr.shop_id = $1 AND epr.cycle_unit_id = $2
         ORDER BY epr.created_at DESC`,
        [shopId, id]
      );
      return r.rows;
    });
    return res.json({ replacements });
  } catch (err) {
    console.error('listUnitReplacements error:', err);
    return res.status(500).json({ error: 'Failed to load part replacement history' });
  }
}

async function replaceEcyclePart(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const { id } = req.params;
  const partType = String(req.body?.part_type || '').trim().toUpperCase();
  const newSerial = String(req.body?.new_serial || '').trim().toUpperCase();
  const replacementDate = req.body?.replacement_date || new Date().toISOString().slice(0, 10);
  const reason = String(req.body?.reason || '').trim() || 'Warranty / Service Replacement';

  if (!['BATTERY', 'MOTOR', 'CHARGER'].includes(partType)) {
    return res.status(400).json({ error: 'part_type must be BATTERY, MOTOR, or CHARGER' });
  }
  if (!newSerial) {
    return res.status(400).json({ error: 'new_serial is required' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const unitRes = await client.query(
        `SELECT * FROM cycle_units WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [id, shopId]
      );
      if (unitRes.rows.length === 0) {
        const err = new Error('Cycle unit not found');
        err.statusCode = 404;
        throw err;
      }
      const unit = unitRes.rows[0];
      const oldSerial =
        partType === 'BATTERY'
          ? unit.battery_serial || unit.battery_no || null
          : partType === 'MOTOR'
            ? unit.motor_serial || unit.motor_no || null
            : unit.charger_serial || unit.charger_no || null;

      const updateColSql =
        partType === 'BATTERY'
          ? 'battery_no = $1, battery_serial = $1'
          : partType === 'MOTOR'
            ? 'motor_no = $1, motor_serial = $1'
            : 'charger_no = $1, charger_serial = $1';

      const updUnit = await client.query(
        `UPDATE cycle_units
         SET ${updateColSql}, updated_at = NOW()
         WHERE id = $2 AND shop_id = $3
         RETURNING *`,
        [newSerial, id, shopId]
      );

      const repId = crypto.randomUUID();
      const repRes = await client.query(
        `INSERT INTO ecycle_part_replacements (
           id, shop_id, cycle_unit_id, part_type, old_serial, new_serial, replacement_date, reason, replaced_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8, $9)
         RETURNING *`,
        [repId, shopId, id, partType, oldSerial, newSerial, replacementDate, reason, userId]
      );

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await client.query(
        `INSERT INTO audit_logs (
           id, shop_id, user_id, user_name_snapshot, module_name, action_type, record_id, old_value_json, new_value_json, ip_address
         )
         VALUES ($1, $2, $3, $4, 'STOCK', 'ECYCLE_PART_REPLACED', $5, $6::jsonb, $7::jsonb, $8)`,
        [
          crypto.randomUUID(),
          shopId,
          userId,
          userRes.rows[0]?.full_name || 'Staff',
          id,
          JSON.stringify({ part_type: partType, old_serial: oldSerial }),
          JSON.stringify({ part_type: partType, new_serial: newSerial, reason }),
          req.ip || '127.0.0.1',
        ]
      );

      await enqueueSync(client, shopId, 'ecycle_part_replacements', repId, 'INSERT', repRes.rows[0]);
      await enqueueSync(client, shopId, 'cycle_units', id, 'UPDATE', updUnit.rows[0]);

      const showCost = await canViewCost(client, req.user);
      return {
        unit: showCost ? updUnit.rows[0] : maskUnitCosts(updUnit.rows[0]),
        replacement: repRes.rows[0],
      };
    });

    return res.status(201).json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('replaceEcyclePart error:', err);
    return res.status(500).json({ error: 'Failed to record part replacement' });
  }
}

async function bulkAddStock(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId, user_id: userId, full_name: userName } = req.user;
  const {
    model_id: rawModelId,
    variant_id: rawVariantId,
    firm_id: requestedFirmId,
    purchase_price = 0,
    landing_cost = 0,
    gst_amount = 0,
    transport_cost = 0,
    fitting_cost = 0,
    accessories_cost = 0,
    selling_price = 0,
    mrp = 0,
    hsn_code,
    units: rawUnitsInput,
    items: rawItemsInput,
    frame_numbers: rawFrameNumbers,
    quantity: rawQuantity,
    frame_prefix: rawFramePrefix,
    skip_duplicates: skipDuplicatesFlag = false,
  } = req.body || {};

  // Support structured units/items array OR frame_numbers (array or newline/comma-separated string) OR quantity + frame_prefix
  let rawUnits = Array.isArray(rawUnitsInput)
    ? rawUnitsInput
    : Array.isArray(rawItemsInput)
    ? rawItemsInput
    : [];

  if (rawUnits.length === 0 && rawFrameNumbers !== undefined && rawFrameNumbers !== null) {
    const frameList = Array.isArray(rawFrameNumbers)
      ? rawFrameNumbers
      : String(rawFrameNumbers).split(/[\r\n,;]+/);
    rawUnits = frameList
      .map((f) => String(f || '').trim())
      .filter(Boolean)
      .map((frame_number) => ({ frame_number }));
  }

  const autoQty = rawUnits.length === 0 ? Number(rawQuantity) : 0;

  if (rawUnits.length === 0 && (!Number.isInteger(autoQty) || autoQty <= 0)) {
    return res.status(400).json({ error: 'At least 1 cycle unit or positive quantity is required for bulk entry.' });
  }
  if (rawUnits.length > 200 || autoQty > 200) {
    return res.status(400).json({ error: 'Maximum 200 cycle units can be added per batch.' });
  }
  if (!rawModelId && !rawVariantId) {
    return res.status(400).json({ error: 'model_id or variant_id is required.' });
  }

  let normalizedUnits = rawUnits
    .map((u, idx) => ({
      index: idx,
      frame_number: String(u?.frame_number || '').trim().toUpperCase(),
      battery_serial: String(u?.battery_serial || u?.battery_no || '').trim() || null,
      motor_serial: String(u?.motor_serial || u?.motor_no || '').trim() || null,
      charger_serial: String(u?.charger_serial || u?.charger_no || '').trim() || null,
      controller_no: String(u?.controller_no || '').trim() || null,
      color: String(u?.color || '').trim() || null,
    }))
    .filter((u) => u.frame_number.length > 0);

  if (autoQty === 0 && normalizedUnits.length === 0) {
    return res.status(400).json({ error: 'At least 1 valid non-empty Frame Number is required.' });
  }

  const seenFrames = new Set();
  const payloadDuplicates = [];
  const dedupedUnits = [];
  for (const u of normalizedUnits) {
    if (seenFrames.has(u.frame_number)) {
      if (!payloadDuplicates.includes(u.frame_number)) payloadDuplicates.push(u.frame_number);
    } else {
      seenFrames.add(u.frame_number);
      dedupedUnits.push(u);
    }
  }
  if (payloadDuplicates.length > 0 && !skipDuplicatesFlag) {
    return res.status(409).json({
      error: `Duplicate frame number(s) in batch: ${payloadDuplicates.join(', ')}`,
      duplicate_frames: payloadDuplicates,
      inserted_count: 0,
      skipped_duplicates: payloadDuplicates,
    });
  }
  normalizedUnits = dedupedUnits;

  const purPrice = Number(purchase_price) || Number(landing_cost) || 0;
  const gstAmt = Number(gst_amount) || 0;
  const transCost = Number(transport_cost) || 0;
  const fitCost = Number(fitting_cost) || 0;
  const accCost = Number(accessories_cost) || 0;
  const sellPrice = Number(selling_price) || 0;
  const mrpVal = Number(mrp) || sellPrice;
  if (purPrice < 0 || gstAmt < 0 || transCost < 0 || fitCost < 0 || accCost < 0 || sellPrice < 0 || mrpVal < 0) {
    return res.status(400).json({ error: 'Purchase price, costs, selling price, and MRP cannot be negative.' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const shopRes = await client.query(`SELECT code AS shop_code, name AS shop_name FROM shops WHERE id = $1`, [shopId]);
      const shopRow = shopRes.rows[0] || {};
      const firmId = requestedFirmId || (await resolveDefaultFirmId(client, shopId, tokenFirmId));

      let modelId = rawModelId || null;
      let baseVariantId = rawVariantId || null;

      if (baseVariantId && !modelId) {
        const vr = await client.query(
          `SELECT id, model_id FROM cycle_variants WHERE id = $1 AND shop_id = $2`,
          [baseVariantId, shopId]
        );
        if (!vr.rows.length) {
          const err = new Error('Selected cycle variant not found');
          err.statusCode = 404;
          throw err;
        }
        modelId = vr.rows[0].model_id;
      }

      const modelRes = await client.query(
        `SELECT cm.id, cm.name, cm.is_electric, cm.hsn_code, cm.variant_size, cm.variant_color,
                COALESCE(b.name, '') AS brand_name
         FROM cycle_models cm
         LEFT JOIN brands b ON b.id = cm.brand_id
         WHERE cm.id = $1 AND cm.shop_id = $2`,
        [modelId, shopId]
      );
      if (!modelRes.rows.length) {
        const err = new Error('Selected cycle model not found');
        err.statusCode = 404;
        throw err;
      }
      const model = modelRes.rows[0];
      const finalHsn = String(hsn_code || model.hsn_code || '87120010').trim();

      if (autoQty > 0) {
        const prefix = String(rawFramePrefix || model.name || 'CYC').trim();
        const generatedFrames = await generateSequentialFrames(client, shopId, prefix, autoQty);
        normalizedUnits = generatedFrames.map((frame_number) => ({
          index: 0,
          frame_number,
          battery_serial: null,
          motor_serial: null,
          charger_serial: null,
          color: null,
        }));
      }

      const allFrames = normalizedUnits.map((u) => u.frame_number);
      const existingRes = await client.query(
        `SELECT UPPER(frame_number) AS frame_number
         FROM cycle_units
         WHERE shop_id = $1 AND UPPER(frame_number) = ANY($2::text[])`,
        [shopId, allFrames]
      );
      if (existingRes.rows.length > 0) {
        const existingFrames = existingRes.rows.map((r) => r.frame_number);
        const err = new Error(`Frame number(s) already exist in stock: ${existingFrames.join(', ')}`);
        err.statusCode = 409;
        err.duplicate_frames = existingFrames;
        err.skipped_duplicates = existingFrames;
        throw err;
      }

      const variantCache = new Map();
      async function resolveVariantForColor(rowColor) {
        const desiredColor = rowColor || model.variant_color || 'Standard';
        const cacheKey = `${baseVariantId || 'MODEL'}::${desiredColor.toUpperCase()}`;
        if (variantCache.has(cacheKey)) return variantCache.get(cacheKey);

        if (baseVariantId && !rowColor) {
          variantCache.set(cacheKey, baseVariantId);
          return baseVariantId;
        }

        const existingVar = await client.query(
          `SELECT id FROM cycle_variants
           WHERE shop_id = $1 AND model_id = $2
             AND LOWER(COALESCE(color, '')) = LOWER($3)
           ORDER BY created_at ASC LIMIT 1`,
          [shopId, modelId, desiredColor]
        );
        if (existingVar.rows.length > 0) {
          variantCache.set(cacheKey, existingVar.rows[0].id);
          return existingVar.rows[0].id;
        }

        if (!rowColor) {
          const anyVar = await client.query(
            `SELECT id FROM cycle_variants WHERE shop_id = $1 AND model_id = $2 ORDER BY created_at ASC LIMIT 1`,
            [shopId, modelId]
          );
          if (anyVar.rows.length > 0) {
            variantCache.set(cacheKey, anyVar.rows[0].id);
            return anyVar.rows[0].id;
          }
        }

        const newVarId = crypto.randomUUID();
        const sizeVal = model.variant_size || 'STD';
        const skuVal = `BULK-${String(model.name || 'CYC').replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase()}-${newVarId.slice(0, 4).toUpperCase()}`;
        await client.query(
          `INSERT INTO cycle_variants (
             id, shop_id, model_id, sku_code, sku, size, wheel_size, color,
             default_purchase_price, default_selling_price, mrp
           )
           VALUES ($1, $2, $3, $4, $4, $5, $5, $6, $7, $8, $9)`,
          [newVarId, shopId, modelId, skuVal, sizeVal, desiredColor, purPrice, sellPrice, mrpVal]
        );
        variantCache.set(cacheKey, newVarId);
        return newVarId;
      }

      const insertedUnits = [];
      for (const u of normalizedUnits) {
        const resolvedVariantId = await resolveVariantForColor(u.color);
        const unitId = crypto.randomUUID();
        const ins = await client.query(
          `INSERT INTO cycle_units (
             id, shop_id, firm_id, variant_id, frame_number, hsn_code,
             battery_no, charger_no, motor_no, controller_no,
             battery_serial, charger_serial, motor_serial,
             purchase_price, gst_amount, transport_cost, fitting_cost,
             lock_bell_cost, accessories_cost, mrp, selling_price,
             condition, status, notes
           )
           VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $17,
             $7, $8, $9,
             $10, $11, $12, $13,
             $14, $14, $15, $16,
             'NEW', 'AVAILABLE', 'Bulk stock entry'
           )
           RETURNING *`,
          [
            unitId,
            shopId,
            firmId,
            resolvedVariantId,
            u.frame_number,
            finalHsn,
            u.battery_serial,
            u.charger_serial,
            u.motor_serial,
            purPrice,
            gstAmt,
            transCost,
            fitCost,
            accCost,
            mrpVal,
            sellPrice,
            u.controller_no,
          ]
        );
        const row = ins.rows[0];
        await enqueueSync(client, shopId, 'cycle_units', unitId, 'INSERT', row);
        insertedUnits.push({
          ...row,
          qr_payload: `CP|${shopRow.shop_code || ''}|${row.frame_number}`,
          model_name: model.name,
          brand_name: model.brand_name,
          size: model.variant_size || 'STD',
          color: u.color || model.variant_color || 'Standard',
          is_electric: model.is_electric,
          shop_code: shopRow.shop_code || '',
          shop_name: shopRow.shop_name || '',
        });
      }

      await client.query(
        `INSERT INTO audit_logs (
           id, shop_id, user_id, user_name_snapshot, module_name, action_type,
           record_id, old_value_json, new_value_json, ip_address
         )
         VALUES ($1, $2, $3, $4, 'STOCK', 'BULK_STOCK_ADDED', $5, NULL, $6, $7)`,
        [
          crypto.randomUUID(),
          shopId,
          userId || null,
          userName || 'Owner',
          insertedUnits[0]?.id || modelId,
          JSON.stringify({
            model_id: modelId,
            model_name: model.name,
            created_count: insertedUnits.length,
            frame_numbers: allFrames,
          }),
          req.ip || '127.0.0.1',
        ]
      );

      const showCost = await canViewCost(client, req.user);
      return {
        created_count: insertedUnits.length,
        inserted_count: insertedUnits.length,
        skipped_duplicates: payloadDuplicates,
        shop_code: shopRow.shop_code || '',
        units: showCost ? insertedUnits : insertedUnits.map(maskUnitCosts),
      };
    });

    return res.status(201).json(result);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        error: err.message,
        ...(err.duplicate_frames ? { duplicate_frames: err.duplicate_frames } : {}),
        inserted_count: 0,
        skipped_duplicates: err.skipped_duplicates || err.duplicate_frames || [],
      });
    }
    if (err.code === '23505') {
      return res.status(409).json({
        error: `Duplicate frame number already exists in stock (${err.detail || 'unique constraint'})`,
        inserted_count: 0,
        skipped_duplicates: [],
      });
    }
    console.error('bulkAddStock error:', err);
    return res.status(500).json({ error: 'Failed to add bulk cycle stock' });
  }
}

async function convertBulkUnit(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const { variant_id, frame_number, selling_price, mrp, hsn_code } = req.body || {};
  const cleanFrame = String(frame_number || '').trim().toUpperCase();
  if (!variant_id || !cleanFrame) {
    return res.status(400).json({ error: 'variant_id and frame_number are required' });
  }
  try {
    const result = await withShopRls(shopId, async (client) => {
      const firmId = await resolveDefaultFirmId(client, shopId, tokenFirmId);
      const vRes = await client.query(
        `UPDATE cycle_variants
         SET bulk_qty = COALESCE(bulk_qty, 0) - 1, updated_at = NOW()
         WHERE id = $1 AND shop_id = $2 AND COALESCE(bulk_qty, 0) >= 1
         RETURNING id, default_selling_price, mrp, COALESCE(bulk_qty, 0)::int AS remaining_bulk_qty`,
        [variant_id, shopId]
      );
      if (vRes.rows.length === 0) {
        const err = new Error('No bulk stock available to convert for this variant');
        err.statusCode = 400;
        throw err;
      }
      const v = vRes.rows[0];
      const hsnRes = await client.query(
        `SELECT COALESCE(NULLIF(m.hsn_code, ''), CASE WHEN COALESCE(m.is_electric, m.is_e_cycle, FALSE) THEN '87116010' ELSE '87120010' END) AS resolved_hsn
         FROM cycle_variants cv JOIN cycle_models m ON m.id = cv.model_id
         WHERE cv.id = $1 LIMIT 1`,
        [variant_id]
      );
      const resolvedHsn = hsnRes.rows[0]?.resolved_hsn || '87120010';
      const dup = await client.query(
        `SELECT id FROM cycle_units WHERE shop_id = $1 AND UPPER(frame_number) = $2 LIMIT 1`,
        [shopId, cleanFrame]
      );
      if (dup.rows.length > 0) {
        const err = new Error(`Frame number ${cleanFrame} already exists`);
        err.statusCode = 409;
        throw err;
      }
      const unitId = crypto.randomUUID();
      const ins = await client.query(
        `INSERT INTO cycle_units (
           id, shop_id, firm_id, variant_id, frame_number, hsn_code,
           purchase_price, selling_price, mrp, status, sync_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'AVAILABLE', 'PENDING')
         RETURNING *`,
        [
          unitId,
          shopId,
          firmId,
          variant_id,
          cleanFrame,
          resolvedHsn,
          0,
          Number(selling_price ?? v.default_selling_price ?? v.mrp ?? 0),
          Number(mrp ?? v.mrp ?? 0),
        ]
      );
      return { unit: ins.rows[0], remaining_bulk_qty: v.remaining_bulk_qty };
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Failed to convert bulk unit' });
  }
}

async function generateSerialsFromBulk(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const { variant_id, count: rawCount, prefix: rawPrefix = '' } = req.body || {};
  const count = Number(rawCount);
  if (!variant_id || !Number.isInteger(count) || count < 1 || count > 200) {
    return res.status(400).json({ error: 'variant_id and whole-number count (1-200) are required' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const firmId = await resolveDefaultFirmId(client, shopId, tokenFirmId);
      const shopRes = await client.query(`SELECT code AS shop_code FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
      const shopCode = shopRes.rows[0]?.shop_code || 'SHOP';

      const vRes = await client.query(
        `SELECT v.id, COALESCE(v.sku_code, v.sku) AS sku,
                COALESCE(v.size, v.wheel_size) AS size, v.color,
                v.default_selling_price, v.mrp,
                COALESCE(v.bulk_qty, 0)::int AS bulk_qty,
                m.name AS model_name, b.name AS brand_name,
                COALESCE(NULLIF(m.hsn_code, ''), CASE WHEN COALESCE(m.is_electric, m.is_e_cycle, FALSE) THEN '87116010' ELSE '87120010' END) AS resolved_hsn
         FROM cycle_variants v
         JOIN cycle_models m ON m.id = v.model_id
         LEFT JOIN brands b ON b.id = m.brand_id
         WHERE v.id = $1 AND v.shop_id = $2
         FOR UPDATE OF v`,
        [variant_id, shopId]
      );
      if (vRes.rows.length === 0) {
        const err = new Error('Cycle variant not found');
        err.statusCode = 404;
        throw err;
      }
      const v = vRes.rows[0];
      if (count > v.bulk_qty) {
        const err = new Error(`Insufficient bulk stock: requested ${count}, available ${v.bulk_qty}`);
        err.statusCode = 400;
        throw err;
      }

      const upRes = await client.query(
        `UPDATE cycle_variants
         SET bulk_qty = COALESCE(bulk_qty, 0) - $1, updated_at = NOW()
         WHERE id = $2 AND shop_id = $3
         RETURNING COALESCE(bulk_qty, 0)::int AS remaining_bulk_qty`,
        [count, variant_id, shopId]
      );
      const remainingBulkQty = upRes.rows[0]?.remaining_bulk_qty ?? 0;

      const shortModel = String(v.model_name || 'CYC')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '')
        .slice(0, 8) || 'CYC';
      const yy = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).slice(2, 4);
      const defaultPrefix = `CP-${shortModel}-${yy}`;
      const frames = await generateSequentialFrames(client, shopId, String(rawPrefix || '').trim() || defaultPrefix, count);

      const sellingPrice = Number(v.default_selling_price ?? v.mrp ?? 0);
      const mrp = Number(v.mrp ?? 0);
      const targetFirmId = firmId;
      const insertedUnits = [];

      for (const frameNo of frames) {
        const unitId = crypto.randomUUID();
        const ins = await client.query(
          `INSERT INTO cycle_units (
             id, shop_id, firm_id, variant_id, frame_number, hsn_code,
             purchase_price, selling_price, mrp, status, sync_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'AVAILABLE', 'PENDING')
           RETURNING *`,
          [unitId, shopId, targetFirmId, variant_id, frameNo, v.resolved_hsn || '87120010', 0, sellingPrice, mrp]
        );
        insertedUnits.push({
          ...ins.rows[0],
          brand_name: v.brand_name,
          model_name: v.model_name,
          sku: v.sku,
          size: v.size,
          color: v.color,
          qr_payload: `CP|${shopCode}|${frameNo}`,
        });
      }

      return {
        generated_count: insertedUnits.length,
        remaining_bulk_qty: remainingBulkQty,
        shop_code: shopCode,
        units: insertedUnits,
      };
    });
    return res.status(201).json(result);
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message || 'Failed to generate serials from bulk stock' });
  }
}

async function getUnitByFrame(req, res) {
  const { shop_id: shopId } = req.user;
  const rawParam = decodeURIComponent(String(req.params.frameNo || ''));
  const frameNo = extractFrameFromQrOrRaw(rawParam);
  if (!frameNo) {
    return res.status(400).json({ error: 'frameNo parameter is required' });
  }

  try {
    const data = await withShopRls(shopId, async (client) => {
      const showCost = await canViewCost(client, req.user);
      const r = await client.query(
        `SELECT cu.*,
                COALESCE(cu.hsn_code, m.hsn_code, '87120010') AS hsn_code,
                COALESCE(cu.battery_no, cu.battery_serial) AS battery_no,
                COALESCE(cu.charger_no, cu.charger_serial) AS charger_no,
                COALESCE(cu.motor_no, cu.motor_serial) AS motor_no,
                COALESCE(v.size, v.wheel_size, m.variant_size) AS size,
                COALESCE(v.color, m.variant_color) AS color,
                COALESCE(v.sku_code, v.sku) AS sku_code,
                COALESCE(m.gst_rate, v.default_gst_rate, 5.00) AS gst_rate,
                FALSE AS tax_inclusive,
                v.bulk_qty,
                m.id AS model_id,
                m.name AS model_name,
                COALESCE(m.is_e_cycle, m.is_electric, FALSE) AS is_e_cycle,
                b.name AS brand_name,
                c.name AS category_name,
                p.supplier_id,
                sup.name AS supplier_name,
                si.invoice_id AS sold_invoice_id,
                inv.invoice_no AS sold_invoice_no
         FROM cycle_units cu
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         JOIN brands b ON b.id = m.brand_id
         LEFT JOIN categories c ON c.id = m.category_id
         LEFT JOIN purchases p ON p.id = cu.purchase_id
         LEFT JOIN suppliers sup ON sup.id = p.supplier_id
         LEFT JOIN LATERAL (
           SELECT s_item.invoice_id
           FROM sales_items s_item
           WHERE s_item.cycle_unit_id = cu.id AND s_item.is_active = TRUE
           ORDER BY s_item.created_at DESC
           LIMIT 1
         ) si ON TRUE
         LEFT JOIN sales_invoices inv ON inv.id = si.invoice_id
         WHERE cu.shop_id = $1
           AND (
             LOWER(cu.frame_number) = LOWER($2)
             OR LOWER(COALESCE(cu.qr_payload, '')) = LOWER($3)
           )
         LIMIT 1`,
        [shopId, frameNo, rawParam.trim()]
      );

      if (r.rows.length === 0) {
        return null;
      }

      const row = r.rows[0];
      if (!showCost) {
        const masked = maskUnitCosts(row);
        delete masked.supplier_id;
        delete masked.supplier_name;
        return { can_view_cost: false, unit: masked };
      }

      const landing = Number(row.landing_cost || row.purchase_price || 0);
      const selling = Number(row.selling_price || row.mrp || 0);
      row.profit = Number((selling - landing).toFixed(2));
      row.profit_margin = selling > 0 ? Number((((selling - landing) / selling) * 100).toFixed(2)) : 0;
      return { can_view_cost: true, unit: row };
    });

    if (!data) {
      return res.status(404).json({ error: `Cycle frame '${frameNo}' not found` });
    }
    return res.json(data);
  } catch (err) {
    console.error('getUnitByFrame error:', err);
    return res.status(500).json({ error: 'Failed to look up cycle unit by frame number' });
  }
}

module.exports = {
  generateSequentialFrames,
  getAvailableStock,
  listUnits,
  getUnitByFrame,
  updateUnit,
  addOpeningStock,
  bulkAddStock,
  listAdjustments,
  adjustStock,
  reconcileStock,
  importBulkStock,
  validateBulkImport,
  listUnitReplacements,
  replaceEcyclePart,
  convertBulkUnit,
  generateSerialsFromBulk,
};
