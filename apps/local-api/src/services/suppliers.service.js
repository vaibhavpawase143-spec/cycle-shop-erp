const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog, enqueueSync } = require('../utils/auditLogger');
const { getExistingTables, getUserAccessContext } = require('../utils/schemaHelpers');
const {
  PAN_REGEX,
  UDYAM_REGEX,
  IFSC_REGEX,
  PINCODE_REGEX,
  getStateCodeByName,
  parseAndValidateGstin,
  maskSensitiveValue,
} = require('../utils/indianTaxValidators');

const SUPPLIER_TYPES = ['Manufacturer', 'Distributor', 'Wholesaler', 'Importer', 'Other'];
const BALANCE_TYPES = ['PAYABLE', 'ADVANCE'];

function toNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function normalizeBankDetails(raw) {
  const b = raw && typeof raw === 'object' ? raw : {};
  const ifsc = String(b.ifsc_code || '').trim().toUpperCase();
  if (ifsc && !IFSC_REGEX.test(ifsc)) {
    const err = new Error('Invalid IFSC code format (e.g. HDFC0000123)');
    err.statusCode = 400;
    throw err;
  }

  return {
    bank_name: String(b.bank_name || '').trim(),
    account_holder: String(b.account_holder || '').trim(),
    account_no: String(b.account_no || '').trim(),
    ifsc_code: ifsc,
    branch: String(b.branch || '').trim(),
    upi_id: String(b.upi_id || '').trim(),
  };
}

function buildMaskedBank(bankDetails) {
  const b = bankDetails && typeof bankDetails === 'object' ? bankDetails : {};
  return {
    bank_name: b.bank_name || '',
    account_holder: b.account_holder || '',
    account_no_masked: maskSensitiveValue(b.account_no, 4),
    ifsc_code: b.ifsc_code || '',
    branch: b.branch || '',
    upi_id: b.upi_id || '',
  };
}

function validateAndNormalizeSupplierInput(body, current = null) {
  const supplierName =
    body.supplier_name !== undefined
      ? String(body.supplier_name || '').trim()
      : body.name !== undefined
      ? String(body.name || '').trim()
      : current?.supplier_name || current?.name || '';

  if (!supplierName) {
    const err = new Error('supplier_name is required');
    err.statusCode = 400;
    throw err;
  }

  const supplierType =
    body.supplier_type !== undefined
      ? String(body.supplier_type || 'Distributor').trim()
      : current?.supplier_type || 'Distributor';

  if (!SUPPLIER_TYPES.includes(supplierType)) {
    const err = new Error(`Invalid supplier_type. Allowed: ${SUPPLIER_TYPES.join(', ')}`);
    err.statusCode = 400;
    throw err;
  }

  const rawGstin = body.gstin !== undefined ? body.gstin : current?.gstin;
  const gstParsed = parseAndValidateGstin(rawGstin);
  if (!gstParsed.valid) {
    const err = new Error(gstParsed.error);
    err.statusCode = 400;
    throw err;
  }

  const stateInput =
    body.state !== undefined ? String(body.state || '').trim() : current?.state || '';
  const finalState = stateInput || gstParsed.stateName || '';
  if (!finalState) {
    const err = new Error('state is required for GST place-of-supply calculations');
    err.statusCode = 400;
    throw err;
  }

  const finalStateCode = gstParsed.stateCode || getStateCodeByName(finalState) || current?.state_code || null;

  const rawPan =
    body.pan !== undefined
      ? String(body.pan || '').trim().toUpperCase()
      : current?.pan || gstParsed.pan || '';
  if (rawPan && !PAN_REGEX.test(rawPan)) {
    const err = new Error('Invalid 10-character PAN format (e.g. AABCP1234F)');
    err.statusCode = 400;
    throw err;
  }

  const rawUdyam =
    body.msme_udyam_no !== undefined
      ? String(body.msme_udyam_no || '').trim().toUpperCase()
      : current?.msme_udyam_no || '';
  if (rawUdyam && !UDYAM_REGEX.test(rawUdyam)) {
    const err = new Error('Invalid MSME Udyam format (e.g. UDYAM-MH-26-0098112)');
    err.statusCode = 400;
    throw err;
  }

  const rawPincode =
    body.pincode !== undefined ? String(body.pincode || '').trim() : current?.pincode || '';
  if (rawPincode && !PINCODE_REGEX.test(rawPincode)) {
    const err = new Error('Pincode must be a 6-digit number');
    err.statusCode = 400;
    throw err;
  }

  const balanceType =
    body.balance_type !== undefined
      ? String(body.balance_type || 'PAYABLE').trim().toUpperCase()
      : current?.balance_type || 'PAYABLE';
  if (!BALANCE_TYPES.includes(balanceType)) {
    const err = new Error('balance_type must be PAYABLE or ADVANCE');
    err.statusCode = 400;
    throw err;
  }

  const openingBalance =
    body.opening_balance !== undefined
      ? toNumber(body.opening_balance)
      : toNumber(current?.opening_balance || 0);
  if (openingBalance < 0) {
    const err = new Error('opening_balance cannot be negative; use balance_type PAYABLE/ADVANCE');
    err.statusCode = 400;
    throw err;
  }

  const bankDetails =
    body.bank_details_json !== undefined
      ? normalizeBankDetails(body.bank_details_json)
      : normalizeBankDetails(current?.bank_details_json || {});

  const mobile =
    body.mobile !== undefined
      ? String(body.mobile || '').trim() || null
      : body.phone !== undefined
      ? String(body.phone || '').trim() || null
      : current?.mobile || current?.phone || null;

  return {
    parent_supplier_id:
      body.parent_supplier_id !== undefined
        ? body.parent_supplier_id || null
        : current?.parent_supplier_id || null,
    supplier_name: supplierName,
    supplier_type: supplierType,
    branch_name:
      body.branch_name !== undefined
        ? String(body.branch_name || '').trim() || null
        : current?.branch_name || null,
    contact_person:
      body.contact_person !== undefined
        ? String(body.contact_person || '').trim() || null
        : current?.contact_person || null,
    mobile,
    whatsapp:
      body.whatsapp !== undefined
        ? String(body.whatsapp || '').trim() || null
        : current?.whatsapp || null,
    email:
      body.email !== undefined
        ? String(body.email || '').trim() || null
        : current?.email || null,
    address:
      body.address !== undefined
        ? String(body.address || '').trim() || null
        : current?.address || null,
    state: finalState,
    state_code: finalStateCode,
    pincode: rawPincode || null,
    gstin: gstParsed.gstin,
    pan: rawPan || null,
    msme_udyam_no: rawUdyam || null,
    bank_details_json: bankDetails,
    opening_balance: openingBalance,
    balance_type: balanceType,
    credit_days:
      body.credit_days !== undefined
        ? Math.max(0, parseInt(body.credit_days, 10) || 0)
        : current?.credit_days || 0,
  };
}

/**
 * Computes net payable/advance balances per supplier safely (gracefully handles missing future tables).
 */
async function computeSupplierBalancesMap(client, shopId, supplierIds) {
  const balances = new Map();
  if (!supplierIds || supplierIds.length === 0) return balances;

  const tables = await getExistingTables(client, ['purchases', 'payments', 'purchase_returns']);

  let purchasesMap = new Map();
  if (tables.purchases) {
    const pRes = await client.query(
      `SELECT supplier_id, COALESCE(SUM(total_amount), 0) AS total_purchases
       FROM purchases
       WHERE shop_id = $1 AND supplier_id = ANY($2::uuid[])
       GROUP BY supplier_id`,
      [shopId, supplierIds]
    );
    purchasesMap = new Map(pRes.rows.map((r) => [r.supplier_id, toNumber(r.total_purchases)]));
  }

  let paymentsMap = new Map();
  if (tables.payments) {
    const payRes = await client.query(
      `SELECT supplier_id, COALESCE(SUM(amount), 0) AS total_payments
       FROM payments
       WHERE shop_id = $1 AND party_type = 'SUPPLIER' AND supplier_id = ANY($2::uuid[])
       GROUP BY supplier_id`,
      [shopId, supplierIds]
    );
    paymentsMap = new Map(payRes.rows.map((r) => [r.supplier_id, toNumber(r.total_payments)]));
  }

  let returnsMap = new Map();
  if (tables.purchase_returns) {
    const rRes = await client.query(
      `SELECT supplier_id, COALESCE(SUM(total_amount), 0) AS total_returns
       FROM purchase_returns
       WHERE shop_id = $1 AND supplier_id = ANY($2::uuid[])
       GROUP BY supplier_id`,
      [shopId, supplierIds]
    );
    returnsMap = new Map(rRes.rows.map((r) => [r.supplier_id, toNumber(r.total_returns)]));
  }

  for (const id of supplierIds) {
    balances.set(id, {
      total_purchases: purchasesMap.get(id) || 0,
      total_payments: paymentsMap.get(id) || 0,
      total_returns: returnsMap.get(id) || 0,
    });
  }

  return balances;
}

function attachComputedBalance(supplier, txTotals) {
  const openingSigned =
    supplier.balance_type === 'ADVANCE'
      ? -toNumber(supplier.opening_balance)
      : toNumber(supplier.opening_balance);
  const totalPurchases = txTotals?.total_purchases || 0;
  const totalPayments = txTotals?.total_payments || 0;
  const totalReturns = txTotals?.total_returns || 0;

  const netPayable = toNumber(openingSigned + totalPurchases - totalPayments - totalReturns);

  return {
    ...supplier,
    total_purchases: totalPurchases,
    total_payments: totalPayments,
    total_returns: totalReturns,
    current_outstanding: Math.abs(netPayable),
    current_balance_type: netPayable < 0 ? 'ADVANCE' : 'PAYABLE',
    net_signed_balance: netPayable,
  };
}

function sanitizeSupplierForRole(supplier, access) {
  const canViewSensitive =
    access.isOwner ||
    access.permissions?.purchases?.view === true ||
    access.permissions?.accounting?.view === true ||
    access.permissions?.all === true;

  return {
    ...supplier,
    pan_masked: maskSensitiveValue(supplier.pan, 4),
    bank_details_masked: buildMaskedBank(supplier.bank_details_json),
    bank_details_json: canViewSensitive ? supplier.bank_details_json : {},
    pan: canViewSensitive ? supplier.pan : maskSensitiveValue(supplier.pan, 4),
    sensitive_restricted: !canViewSensitive,
  };
}

async function listSuppliers({
  shopId,
  userId,
  q = '',
  state = '',
  supplierType = '',
  companyId = '',
  brandId = '',
  isActive = 'true',
  cursor = null,
  limit = 25,
}) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 25));

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const tables = await getExistingTables(client, ['cycle_units', 'purchases']);

    const conditions = ['s.shop_id = $1'];
    const params = [shopId];

    if (isActive === 'true') {
      conditions.push('s.is_active = TRUE');
    } else if (isActive === 'false') {
      conditions.push('s.is_active = FALSE');
    }

    if (state && state !== 'ALL') {
      params.push(state);
      conditions.push(`s.state = $${params.length}`);
    }

    if (supplierType && supplierType !== 'ALL') {
      params.push(supplierType);
      conditions.push(`s.supplier_type = $${params.length}`);
    }

    if (companyId || brandId) {
      const mapFilters = ['m.shop_id = $1', 'm.supplier_id = s.id', 'm.is_active = TRUE'];
      if (companyId) {
        params.push(companyId);
        mapFilters.push(`m.company_id = $${params.length}`);
      }
      if (brandId) {
        params.push(brandId);
        mapFilters.push(`m.brand_id = $${params.length}`);
      }
      conditions.push(`EXISTS (SELECT 1 FROM supplier_brand_map m WHERE ${mapFilters.join(' AND ')})`);
    }

    const cleanQ = String(q || '').trim();
    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      const pIdx = params.length;
      const frameSearchClause =
        tables.cycle_units && tables.purchases
          ? `OR EXISTS (
               SELECT 1
               FROM cycle_units cu
               JOIN purchases p ON p.id = cu.purchase_id
               WHERE cu.shop_id = $1
                 AND p.supplier_id = s.id
                 AND (cu.frame_number ILIKE $${pIdx} OR COALESCE(cu.battery_no, '') ILIKE $${pIdx})
             )`
          : '';

      conditions.push(`(
        s.supplier_name ILIKE $${pIdx}
        OR COALESCE(s.branch_name, '') ILIKE $${pIdx}
        OR COALESCE(s.mobile, s.phone, '') ILIKE $${pIdx}
        OR COALESCE(s.gstin, '') ILIKE $${pIdx}
        OR COALESCE(s.contact_person, '') ILIKE $${pIdx}
        ${frameSearchClause}
      )`);
    }

    if (cursor) {
      try {
        const decoded = Buffer.from(String(cursor), 'base64').toString('utf8');
        const sepIdx = decoded.lastIndexOf('|');
        if (sepIdx > 0) {
          const cursorName = decoded.slice(0, sepIdx);
          const cursorId = decoded.slice(sepIdx + 1);
          params.push(cursorName, cursorId);
          conditions.push(`(s.supplier_name, s.id) > ($${params.length - 1}, $${params.length}::uuid)`);
        }
      } catch (_err) {
        // Ignore malformed cursor
      }
    }

    params.push(safeLimit + 1);
    const listRes = await client.query(
      `SELECT s.*
       FROM suppliers s
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.supplier_name ASC, s.id ASC
       LIMIT $${params.length}`,
      params
    );

    const hasMore = listRes.rows.length > safeLimit;
    const rows = hasMore ? listRes.rows.slice(0, safeLimit) : listRes.rows;
    const supplierIds = rows.map((r) => r.id);

    let brandMap = {};
    if (supplierIds.length > 0) {
      const bmRes = await client.query(
        `SELECT m.id AS map_id, m.supplier_id, m.company_id, c.name AS company_name,
                m.brand_id, b.name AS brand_name
         FROM supplier_brand_map m
         JOIN companies c ON c.id = m.company_id
         JOIN brands b ON b.id = m.brand_id
         WHERE m.shop_id = $1 AND m.supplier_id = ANY($2::uuid[]) AND m.is_active = TRUE
         ORDER BY c.name ASC, b.name ASC`,
        [shopId, supplierIds]
      );
      for (const row of bmRes.rows) {
        if (!brandMap[row.supplier_id]) brandMap[row.supplier_id] = [];
        brandMap[row.supplier_id].push(row);
      }
    }

    const balancesMap = await computeSupplierBalancesMap(client, shopId, supplierIds);

    // Directory KPIs across all active suppliers in shop
    const kpiRes = await client.query(
      `SELECT COUNT(*) FILTER (WHERE is_active = TRUE)::int AS total_active_suppliers,
              COUNT(*) FILTER (WHERE is_active = TRUE AND msme_udyam_no IS NOT NULL AND msme_udyam_no <> '')::int AS msme_suppliers_count,
              COUNT(DISTINCT state) FILTER (WHERE is_active = TRUE)::int AS states_covered_count
       FROM suppliers
       WHERE shop_id = $1`,
      [shopId]
    );

    const allActiveRes = await client.query(
      `SELECT id, opening_balance, balance_type FROM suppliers WHERE shop_id = $1 AND is_active = TRUE`,
      [shopId]
    );
    const allActiveIds = allActiveRes.rows.map((r) => r.id);
    const allBalancesMap = await computeSupplierBalancesMap(client, shopId, allActiveIds);
    let totalPayableOutstanding = 0;
    for (const s of allActiveRes.rows) {
      const withBal = attachComputedBalance(s, allBalancesMap.get(s.id));
      if (withBal.current_balance_type === 'PAYABLE') {
        totalPayableOutstanding += withBal.current_outstanding;
      }
    }

    const suppliers = rows.map((s) => {
      const withBalance = attachComputedBalance(s, balancesMap.get(s.id));
      return sanitizeSupplierForRole(
        {
          ...withBalance,
          mapped_brands: brandMap[s.id] || [],
        },
        access
      );
    });

    let nextCursor = null;
    if (hasMore && rows.length > 0) {
      const last = rows[rows.length - 1];
      nextCursor = Buffer.from(`${last.supplier_name}|${last.id}`).toString('base64');
    }

    return {
      suppliers,
      kpis: {
        total_active_suppliers: kpiRes.rows[0]?.total_active_suppliers || 0,
        total_payable_outstanding: toNumber(totalPayableOutstanding),
        msme_suppliers_count: kpiRes.rows[0]?.msme_suppliers_count || 0,
        states_covered_count: kpiRes.rows[0]?.states_covered_count || 0,
      },
      next_cursor: nextCursor,
      has_more: hasMore,
    };
  });
}

async function createSupplier({ shopId, userId, payload, ipAddress, deviceId }) {
  const clean = validateAndNormalizeSupplierInput(payload);
  const id = crypto.randomUUID();
  const brandMappings = Array.isArray(payload.brand_mappings) ? payload.brand_mappings : [];

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);

    const res = await client.query(
      `INSERT INTO suppliers (
         id, shop_id, parent_supplier_id, name, supplier_name, supplier_type,
         branch_name, contact_person, phone, mobile, whatsapp, email, address,
         state, state_code, pincode, gstin, pan, msme_udyam_no,
         bank_details_json, opening_balance, balance_type, credit_days,
         is_active, sync_status
       )
       VALUES (
         $1, $2, $3, $4, $4, $5,
         $6, $7, $8, $8, $9, $10, $11,
         $12, $13, $14, $15, $16, $17,
         $18::jsonb, $19, $20, $21,
         TRUE, 'PENDING'
       )
       RETURNING *`,
      [
        id,
        shopId,
        clean.parent_supplier_id,
        clean.supplier_name,
        clean.supplier_type,
        clean.branch_name,
        clean.contact_person,
        clean.mobile,
        clean.whatsapp,
        clean.email,
        clean.address,
        clean.state,
        clean.state_code,
        clean.pincode,
        clean.gstin,
        clean.pan,
        clean.msme_udyam_no,
        JSON.stringify(clean.bank_details_json),
        clean.opening_balance,
        clean.balance_type,
        clean.credit_days,
      ]
    );
    const created = res.rows[0];

    const mappedBrands = [];
    for (const pair of brandMappings) {
      if (!pair?.company_id || !pair?.brand_id) continue;
      const mapId = crypto.randomUUID();
      const mapRes = await client.query(
        `INSERT INTO supplier_brand_map (id, shop_id, supplier_id, company_id, brand_id, is_active, sync_status)
         VALUES ($1, $2, $3, $4, $5, TRUE, 'PENDING')
         ON CONFLICT (shop_id, supplier_id, company_id, brand_id)
         DO UPDATE SET is_active = TRUE, updated_at = NOW(), sync_status = 'PENDING'
         RETURNING *`,
        [mapId, shopId, id, pair.company_id, pair.brand_id]
      );
      mappedBrands.push(mapRes.rows[0]);
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'suppliers',
      entityId: id,
      operation: 'INSERT',
      payload: { ...created, mapped_brands: mappedBrands },
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SUPPLIERS',
      actionType: 'CREATE',
      recordId: id,
      newValue: { ...created, mapped_brands: mappedBrands },
      ipAddress,
      deviceId,
    });

    return sanitizeSupplierForRole(
      attachComputedBalance({ ...created, mapped_brands: mappedBrands }, null),
      access
    );
  });
}

async function getSupplierById({ shopId, supplierId, userId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);

    const supRes = await client.query(
      `SELECT * FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (supRes.rows.length === 0) return null;
    const supplier = supRes.rows[0];

    const rootId = supplier.parent_supplier_id || supplier.id;
    const branchesRes = await client.query(
      `SELECT id, supplier_name, branch_name, state, state_code, gstin, mobile, is_active
       FROM suppliers
       WHERE shop_id = $1 AND (id = $2 OR parent_supplier_id = $2)
       ORDER BY (id = $2) DESC, state ASC`,
      [shopId, rootId]
    );

    const brandsRes = await client.query(
      `SELECT m.id AS map_id, m.company_id, c.name AS company_name,
              m.brand_id, b.name AS brand_name, m.is_active
       FROM supplier_brand_map m
       JOIN companies c ON c.id = m.company_id
       JOIN brands b ON b.id = m.brand_id
       WHERE m.shop_id = $1 AND m.supplier_id = $2 AND m.is_active = TRUE
       ORDER BY c.name ASC, b.name ASC`,
      [shopId, supplierId]
    );

    const balancesMap = await computeSupplierBalancesMap(client, shopId, [supplierId]);
    const withBal = attachComputedBalance(supplier, balancesMap.get(supplierId));

    return {
      supplier: sanitizeSupplierForRole(
        {
          ...withBal,
          mapped_brands: brandsRes.rows,
          branches: branchesRes.rows,
        },
        access
      ),
    };
  });
}

async function updateSupplier({ shopId, userId, supplierId, payload, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);

    const prevRes = await client.query(
      `SELECT * FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (prevRes.rows.length === 0) return null;
    const prev = prevRes.rows[0];

    const clean = validateAndNormalizeSupplierInput(payload, prev);

    const updRes = await client.query(
      `UPDATE suppliers
       SET parent_supplier_id = $1,
           name = $2,
           supplier_name = $2,
           supplier_type = $3,
           branch_name = $4,
           contact_person = $5,
           phone = $6,
           mobile = $6,
           whatsapp = $7,
           email = $8,
           address = $9,
           state = $10,
           state_code = $11,
           pincode = $12,
           gstin = $13,
           pan = $14,
           msme_udyam_no = $15,
           bank_details_json = $16::jsonb,
           opening_balance = $17,
           balance_type = $18,
           credit_days = $19,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $20 AND shop_id = $21
       RETURNING *`,
      [
        clean.parent_supplier_id,
        clean.supplier_name,
        clean.supplier_type,
        clean.branch_name,
        clean.contact_person,
        clean.mobile,
        clean.whatsapp,
        clean.email,
        clean.address,
        clean.state,
        clean.state_code,
        clean.pincode,
        clean.gstin,
        clean.pan,
        clean.msme_udyam_no,
        JSON.stringify(clean.bank_details_json),
        clean.opening_balance,
        clean.balance_type,
        clean.credit_days,
        supplierId,
        shopId,
      ]
    );
    const updated = updRes.rows[0];

    if (Array.isArray(payload.brand_mappings)) {
      await client.query(
        `UPDATE supplier_brand_map SET is_active = FALSE, updated_at = NOW()
         WHERE shop_id = $1 AND supplier_id = $2`,
        [shopId, supplierId]
      );
      for (const pair of payload.brand_mappings) {
        if (!pair?.company_id || !pair?.brand_id) continue;
        await client.query(
          `INSERT INTO supplier_brand_map (id, shop_id, supplier_id, company_id, brand_id, is_active, sync_status)
           VALUES ($1, $2, $3, $4, $5, TRUE, 'PENDING')
           ON CONFLICT (shop_id, supplier_id, company_id, brand_id)
           DO UPDATE SET is_active = TRUE, updated_at = NOW(), sync_status = 'PENDING'`,
          [crypto.randomUUID(), shopId, supplierId, pair.company_id, pair.brand_id]
        );
      }
    }

    await enqueueSync(client, {
      shopId,
      entityType: 'suppliers',
      entityId: supplierId,
      operation: 'UPDATE',
      payload: updated,
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SUPPLIERS',
      actionType: 'UPDATE',
      recordId: supplierId,
      oldValue: prev,
      newValue: updated,
      ipAddress,
      deviceId,
    });

    const balancesMap = await computeSupplierBalancesMap(client, shopId, [supplierId]);
    return sanitizeSupplierForRole(attachComputedBalance(updated, balancesMap.get(supplierId)), access);
  });
}

async function updateSupplierStatus({ shopId, userId, supplierId, isActive, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const prevRes = await client.query(
      `SELECT * FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (prevRes.rows.length === 0) return null;
    const prev = prevRes.rows[0];

    const updRes = await client.query(
      `UPDATE suppliers
       SET is_active = $1,
           updated_at = NOW(),
           sync_status = 'PENDING'
       WHERE id = $2 AND shop_id = $3
       RETURNING *`,
      [Boolean(isActive), supplierId, shopId]
    );
    const updated = updRes.rows[0];

    await enqueueSync(client, {
      shopId,
      entityType: 'suppliers',
      entityId: supplierId,
      operation: 'UPDATE',
      payload: updated,
    });

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SUPPLIERS',
      actionType: Boolean(isActive) ? 'ACTIVATE' : 'DEACTIVATE',
      recordId: supplierId,
      oldValue: { is_active: prev.is_active },
      newValue: { is_active: updated.is_active },
      ipAddress,
      deviceId,
    });

    return updated;
  });
}

async function addSupplierBrandMap({ shopId, userId, supplierId, companyId, brandId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const supCheck = await client.query(
      `SELECT id FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (supCheck.rows.length === 0) {
      const err = new Error('Supplier not found');
      err.statusCode = 404;
      throw err;
    }

    const brandCheck = await client.query(
      `SELECT b.id, b.name AS brand_name, b.company_id, c.name AS company_name
       FROM brands b
       JOIN companies c ON c.id = b.company_id
       WHERE b.id = $1 AND b.shop_id = $2 LIMIT 1`,
      [brandId, shopId]
    );
    if (brandCheck.rows.length === 0) {
      const err = new Error('Brand not found in catalog masters');
      err.statusCode = 404;
      throw err;
    }
    const resolvedCompanyId = companyId || brandCheck.rows[0].company_id;
    if (brandCheck.rows[0].company_id !== resolvedCompanyId) {
      const err = new Error('Selected brand does not belong to the specified company');
      err.statusCode = 400;
      throw err;
    }

    const id = crypto.randomUUID();
    const res = await client.query(
      `INSERT INTO supplier_brand_map (id, shop_id, supplier_id, company_id, brand_id, is_active, sync_status)
       VALUES ($1, $2, $3, $4, $5, TRUE, 'PENDING')
       ON CONFLICT (shop_id, supplier_id, company_id, brand_id)
       DO UPDATE SET is_active = TRUE, updated_at = NOW(), sync_status = 'PENDING'
       RETURNING *`,
      [id, shopId, supplierId, resolvedCompanyId, brandId]
    );
    const mapping = {
      ...res.rows[0],
      company_name: brandCheck.rows[0].company_name,
      brand_name: brandCheck.rows[0].brand_name,
    };

    await enqueueSync(client, {
      shopId,
      entityType: 'supplier_brand_map',
      entityId: mapping.id,
      operation: 'INSERT',
      payload: mapping,
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SUPPLIERS',
      actionType: 'MAP_BRAND',
      recordId: supplierId,
      newValue: mapping,
      ipAddress,
      deviceId,
    });

    return mapping;
  });
}

async function removeSupplierBrandMap({ shopId, userId, supplierId, mapId, ipAddress, deviceId }) {
  return withShopRls(shopId, async (client) => {
    const prevRes = await client.query(
      `SELECT * FROM supplier_brand_map WHERE id = $1 AND supplier_id = $2 AND shop_id = $3 LIMIT 1`,
      [mapId, supplierId, shopId]
    );
    if (prevRes.rows.length === 0) return false;
    const prev = prevRes.rows[0];

    await client.query(
      `UPDATE supplier_brand_map
       SET is_active = FALSE, updated_at = NOW(), sync_status = 'PENDING'
       WHERE id = $1 AND shop_id = $2`,
      [mapId, shopId]
    );

    await enqueueSync(client, {
      shopId,
      entityType: 'supplier_brand_map',
      entityId: mapId,
      operation: 'UPDATE',
      payload: { ...prev, is_active: false },
    });
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'SUPPLIERS',
      actionType: 'UNMAP_BRAND',
      recordId: supplierId,
      oldValue: prev,
      ipAddress,
      deviceId,
    });

    return true;
  });
}

async function findSuppliersByBrand({ shopId, companyId = '', brandId = '' }) {
  return withShopRls(shopId, async (client) => {
    const conditions = ['m.shop_id = $1', 'm.is_active = TRUE', 's.is_active = TRUE'];
    const params = [shopId];

    if (companyId) {
      params.push(companyId);
      conditions.push(`m.company_id = $${params.length}`);
    }
    if (brandId) {
      params.push(brandId);
      conditions.push(`m.brand_id = $${params.length}`);
    }

    const res = await client.query(
      `SELECT DISTINCT s.id, s.supplier_name, s.branch_name, s.state, s.state_code,
              s.gstin, s.mobile, s.credit_days, m.company_id, c.name AS company_name,
              m.brand_id, b.name AS brand_name
       FROM supplier_brand_map m
       JOIN suppliers s ON s.id = m.supplier_id
       JOIN companies c ON c.id = m.company_id
       JOIN brands b ON b.id = m.brand_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY s.supplier_name ASC, s.state ASC`,
      params
    );
    return res.rows;
  });
}

async function getSupplierRateHistory({ shopId, supplierId, userId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const tables = await getExistingTables(client, [
      'purchases',
      'purchase_items',
      'cycle_variants',
      'cycle_models',
      'brands',
      'cycle_units',
    ]);

    if (!tables.purchases || !tables.purchase_items || !tables.cycle_variants || !tables.cycle_models) {
      return { rate_history: [], model_summary: [] };
    }

    const canSeePrice = access.canViewPurchasePrice || access.isOwner;

    const historyRes = await client.query(
      `SELECT p.id AS purchase_id, p.invoice_number, p.purchase_date,
              cm.id AS model_id, cm.name AS model_name,
              COALESCE(b.name, '') AS brand_name,
              cv.id AS variant_id, cv.sku, cv.wheel_size, cv.color,
              pi.quantity, pi.unit_price, pi.gst_rate, pi.gst_amount, pi.total_amount
       FROM purchase_items pi
       JOIN purchases p ON p.id = pi.purchase_id
       JOIN cycle_variants cv ON cv.id = pi.variant_id
       JOIN cycle_models cm ON cm.id = cv.model_id
       LEFT JOIN brands b ON b.id = cm.brand_id
       WHERE pi.shop_id = $1 AND p.supplier_id = $2
       ORDER BY p.purchase_date DESC, pi.created_at DESC
       LIMIT 100`,
      [shopId, supplierId]
    );

    const rateHistory = historyRes.rows.map((r) => ({
      ...r,
      unit_price: canSeePrice ? toNumber(r.unit_price) : null,
      total_amount: canSeePrice ? toNumber(r.total_amount) : null,
    }));

    // Model-wise summary comparing min, max, and latest rate
    const summaryMap = new Map();
    for (const row of rateHistory) {
      const key = row.variant_id;
      if (!summaryMap.has(key)) {
        summaryMap.set(key, {
          variant_id: row.variant_id,
          model_name: row.model_name,
          brand_name: row.brand_name,
          sku: row.sku,
          latest_price: row.unit_price,
          min_price: row.unit_price,
          max_price: row.unit_price,
          latest_date: row.purchase_date,
          total_qty: row.quantity,
        });
      } else {
        const entry = summaryMap.get(key);
        entry.total_qty += row.quantity;
        if (canSeePrice && row.unit_price !== null) {
          entry.min_price = Math.min(entry.min_price, row.unit_price);
          entry.max_price = Math.max(entry.max_price, row.unit_price);
        }
      }
    }

    return {
      rate_history: rateHistory,
      model_summary: Array.from(summaryMap.values()),
      price_restricted: !canSeePrice,
    };
  });
}

async function getSupplierFrames({ shopId, supplierId, q = '', userId }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    const tables = await getExistingTables(client, [
      'cycle_units',
      'purchases',
      'cycle_variants',
      'cycle_models',
      'brands',
    ]);

    if (!tables.cycle_units || !tables.purchases) {
      return { frames: [], status_counts: { AVAILABLE: 0, SOLD: 0, DAMAGED: 0, RETURNED: 0 } };
    }

    const params = [shopId, supplierId];
    let searchFilter = '';
    const cleanQ = String(q || '').trim();
    if (cleanQ) {
      params.push(`%${cleanQ}%`);
      searchFilter = `AND (
        cu.frame_number ILIKE $3
        OR COALESCE(cu.battery_no, '') ILIKE $3
        OR COALESCE(cu.motor_no, '') ILIKE $3
        OR COALESCE(p.invoice_number, '') ILIKE $3
      )`;
    }

    const canSeePrice = access.canViewPurchasePrice || access.isOwner;
    const framesRes = await client.query(
      `SELECT cu.id, cu.frame_number, cu.battery_no, cu.charger_no, cu.motor_no,
              cu.status, cu.purchase_price, cu.landing_cost, cu.selling_price, cu.mrp,
              cu.sold_at, cu.created_at,
              p.invoice_number, p.purchase_date,
              cv.sku, cv.color, cv.wheel_size,
              cm.name AS model_name, b.name AS brand_name
       FROM cycle_units cu
       JOIN purchases p ON p.id = cu.purchase_id
       LEFT JOIN cycle_variants cv ON cv.id = cu.variant_id
       LEFT JOIN cycle_models cm ON cm.id = cv.model_id
       LEFT JOIN brands b ON b.id = cm.brand_id
       WHERE cu.shop_id = $1 AND p.supplier_id = $2 ${searchFilter}
       ORDER BY cu.created_at DESC
       LIMIT 200`,
      params
    );

    const statusCounts = { AVAILABLE: 0, RESERVED: 0, SOLD: 0, RETURNED: 0, DAMAGED: 0 };
    const frames = framesRes.rows.map((r) => {
      if (statusCounts[r.status] !== undefined) statusCounts[r.status] += 1;
      return {
        ...r,
        purchase_price: canSeePrice ? toNumber(r.purchase_price) : null,
        landing_cost: canSeePrice ? toNumber(r.landing_cost) : null,
        selling_price: toNumber(r.selling_price),
        mrp: toNumber(r.mrp),
      };
    });

    return {
      frames,
      status_counts: statusCounts,
      price_restricted: !canSeePrice,
    };
  });
}

async function getSupplierStatement({ shopId, supplierId, from = null, to = null }) {
  return withShopRls(shopId, async (client) => {
    const supRes = await client.query(
      `SELECT id, supplier_name, branch_name, state, gstin, opening_balance, balance_type
       FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [supplierId, shopId]
    );
    if (supRes.rows.length === 0) return null;
    const supplier = supRes.rows[0];

    const tables = await getExistingTables(client, ['purchases', 'payments', 'purchase_returns']);
    const entries = [];

    if (tables.purchases) {
      const pParams = [shopId, supplierId];
      let dateClause = '';
      if (from && to) {
        pParams.push(from, to);
        dateClause = 'AND purchase_date BETWEEN $3 AND $4';
      }
      const pRes = await client.query(
        `SELECT id, invoice_number AS ref_no, purchase_date AS tx_date, total_amount AS amount, payment_status
         FROM purchases
         WHERE shop_id = $1 AND supplier_id = $2 ${dateClause}
         ORDER BY purchase_date ASC`,
        pParams
      );
      for (const r of pRes.rows) {
        entries.push({
          id: r.id,
          date: r.tx_date,
          type: 'PURCHASE',
          reference: r.ref_no,
          debit: 0,
          credit: toNumber(r.amount),
          status: r.payment_status,
        });
      }
    }

    if (tables.payments) {
      const payParams = [shopId, supplierId];
      let dateClause = '';
      if (from && to) {
        payParams.push(from, to);
        dateClause = 'AND payment_date BETWEEN $3 AND $4';
      }
      const payRes = await client.query(
        `SELECT id, reference_number AS ref_no, payment_date AS tx_date, payment_mode, amount
         FROM payments
         WHERE shop_id = $1 AND party_type = 'SUPPLIER' AND supplier_id = $2 ${dateClause}
         ORDER BY payment_date ASC`,
        payParams
      );
      for (const r of payRes.rows) {
        entries.push({
          id: r.id,
          date: r.tx_date,
          type: 'PAYMENT',
          reference: r.ref_no || r.payment_mode,
          debit: toNumber(r.amount),
          credit: 0,
          status: r.payment_mode,
        });
      }
    }

    if (tables.purchase_returns) {
      const retParams = [shopId, supplierId];
      let dateClause = '';
      if (from && to) {
        retParams.push(from, to);
        dateClause = 'AND return_date BETWEEN $3 AND $4';
      }
      const retRes = await client.query(
        `SELECT id, return_number AS ref_no, return_date AS tx_date, total_amount AS amount
         FROM purchase_returns
         WHERE shop_id = $1 AND supplier_id = $2 ${dateClause}
         ORDER BY return_date ASC`,
        retParams
      );
      for (const r of retRes.rows) {
        entries.push({
          id: r.id,
          date: r.tx_date,
          type: 'PURCHASE_RETURN',
          reference: r.ref_no,
          debit: toNumber(r.amount),
          credit: 0,
          status: 'RETURNED',
        });
      }
    }

    entries.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const openingSigned =
      supplier.balance_type === 'ADVANCE'
        ? -toNumber(supplier.opening_balance)
        : toNumber(supplier.opening_balance);

    let running = openingSigned;
    const ledger = entries.map((e) => {
      running = toNumber(running + e.credit - e.debit);
      return {
        ...e,
        running_balance: Math.abs(running),
        running_type: running < 0 ? 'ADVANCE' : 'PAYABLE',
      };
    });

    const totalPurchases = entries.reduce((acc, e) => acc + (e.type === 'PURCHASE' ? e.credit : 0), 0);
    const totalPayments = entries.reduce((acc, e) => acc + (e.type === 'PAYMENT' ? e.debit : 0), 0);
    const totalReturns = entries.reduce((acc, e) => acc + (e.type === 'PURCHASE_RETURN' ? e.debit : 0), 0);

    return {
      supplier,
      summary: {
        opening_balance: toNumber(supplier.opening_balance),
        opening_type: supplier.balance_type,
        total_purchases: toNumber(totalPurchases),
        total_payments: toNumber(totalPayments),
        total_returns: toNumber(totalReturns),
        closing_balance: Math.abs(running),
        closing_type: running < 0 ? 'ADVANCE' : 'PAYABLE',
      },
      ledger,
    };
  });
}

async function getSuppliersOutstandingReport({ shopId }) {
  return withShopRls(shopId, async (client) => {
    const tables = await getExistingTables(client, ['purchases', 'payments']);

    const supRes = await client.query(
      `SELECT id, supplier_name, branch_name, supplier_type, state, gstin, msme_udyam_no,
              opening_balance, balance_type, credit_days, is_active
       FROM suppliers
       WHERE shop_id = $1 AND is_active = TRUE
       ORDER BY supplier_name ASC`,
      [shopId]
    );

    const supplierIds = supRes.rows.map((r) => r.id);
    const balancesMap = await computeSupplierBalancesMap(client, shopId, supplierIds);

    const stateTotals = {};
    const rows = supRes.rows.map((s) => {
      const withBal = attachComputedBalance(s, balancesMap.get(s.id));
      const st = s.state || 'Unknown';
      if (!stateTotals[st]) {
        stateTotals[st] = { state: st, supplier_count: 0, total_payable: 0, total_advance: 0 };
      }
      stateTotals[st].supplier_count += 1;
      if (withBal.current_balance_type === 'PAYABLE') {
        stateTotals[st].total_payable = toNumber(stateTotals[st].total_payable + withBal.current_outstanding);
      } else {
        stateTotals[st].total_advance = toNumber(stateTotals[st].total_advance + withBal.current_outstanding);
      }
      return withBal;
    });

    // Outstanding Ageing buckets (when purchases exist)
    const ageing = { '0-30 Days': 0, '31-60 Days': 0, '61-90 Days': 0, '90+ Days': 0 };
    if (tables.purchases) {
      const payJoin = tables.payments
        ? `LEFT JOIN (
             SELECT purchase_id, COALESCE(SUM(amount), 0) AS paid_amt
             FROM payments
             WHERE shop_id = $1 AND party_type = 'SUPPLIER' AND purchase_id IS NOT NULL
             GROUP BY purchase_id
           ) pay ON pay.purchase_id = p.id`
        : '';
      const paidExpr = tables.payments ? 'COALESCE(pay.paid_amt, 0)' : '0';

      const ageRes = await client.query(
        `SELECT
           CASE
             WHEN (CURRENT_DATE - COALESCE(p.due_date, p.purchase_date)) <= 30 THEN '0-30 Days'
             WHEN (CURRENT_DATE - COALESCE(p.due_date, p.purchase_date)) <= 60 THEN '31-60 Days'
             WHEN (CURRENT_DATE - COALESCE(p.due_date, p.purchase_date)) <= 90 THEN '61-90 Days'
             ELSE '90+ Days'
           END AS bucket,
           COALESCE(SUM(GREATEST(p.total_amount - ${paidExpr}, 0)), 0) AS due_amount
         FROM purchases p
         ${payJoin}
         WHERE p.shop_id = $1 AND p.payment_status IN ('UNPAID', 'PARTIAL')
         GROUP BY bucket`,
        [shopId]
      );
      for (const r of ageRes.rows) {
        if (ageing[r.bucket] !== undefined) ageing[r.bucket] = toNumber(r.due_amount);
      }
    }

    const brandRes = await client.query(
      `SELECT b.id AS brand_id, b.name AS brand_name, c.name AS company_name,
              COUNT(DISTINCT m.supplier_id)::int AS supplier_count
       FROM supplier_brand_map m
       JOIN brands b ON b.id = m.brand_id
       JOIN companies c ON c.id = m.company_id
       JOIN suppliers s ON s.id = m.supplier_id AND s.is_active = TRUE
       WHERE m.shop_id = $1 AND m.is_active = TRUE
       GROUP BY b.id, b.name, c.name
       ORDER BY supplier_count DESC, b.name ASC`,
      [shopId]
    );

    return {
      suppliers_outstanding: rows,
      state_summary: Object.values(stateTotals).sort((a, b) => b.total_payable - a.total_payable),
      brand_summary: brandRes.rows,
      ageing: Object.entries(ageing).map(([bucket, amount]) => ({ bucket, amount })),
    };
  });
}

module.exports = {
  listSuppliers,
  createSupplier,
  getSupplierById,
  updateSupplier,
  updateSupplierStatus,
  addSupplierBrandMap,
  removeSupplierBrandMap,
  findSuppliersByBrand,
  getSupplierRateHistory,
  getSupplierFrames,
  getSupplierStatement,
  getSuppliersOutstandingReport,
};
