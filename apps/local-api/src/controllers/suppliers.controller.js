const fs = require('fs');
const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const {
  saveSupplierDocFile,
  resolveSafeSupplierDocPath,
  deleteSupplierDocFile,
} = require('../utils/supplierDocUpload');
const { resolveActiveFinancialYear } = require('../services/financialYears.service');
const { validateStrictSupplier } = require('../utils/supplierValidator');

function normalizeSupplierType(raw) {
  const upper = String(raw || 'Distributor').trim().toUpperCase();
  if (upper === 'MANUFACTURER') return 'Manufacturer';
  if (upper === 'WHOLESALER') return 'Wholesaler';
  if (upper === 'IMPORTER') return 'Importer';
  if (upper === 'OTHER') return 'Other';
  return 'Distributor';
}

function currentIndianFy() {
  const now = new Date();
  const start = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function resolveActiveFirmId(client, shopId, tokenFirmId) {
  if (tokenFirmId) return tokenFirmId;
  const r = await client.query(
    `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 ORDER BY is_default DESC LIMIT 1`,
    [shopId]
  );
  return r.rows[0]?.firm_id || null;
}

async function canViewCost(client, user) {
  if (user.role === 'OWNER') return true;
  const r = await client.query(
    `SELECT r.permissions_json FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 LIMIT 1`,
    [user.user_id]
  );
  const perms = r.rows[0]?.permissions_json || {};
  return Boolean(perms.view_cost || perms.reports?.landing_cost);
}

// ----------------------------------------------------------------------------
// 1. Suppliers List, Create, Update & Soft-Delete
// ----------------------------------------------------------------------------

async function listSuppliers(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  const search = String(req.query.search || '').trim();
  const typeFilter = String(req.query.type || '').trim().toUpperCase();
  const validScopeFilter = ['CYCLE', 'SPARE_PARTS', 'BOTH'].includes(typeFilter) ? typeFilter : '';

  try {
    const suppliers = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT s.*,
                ps.name AS parent_supplier_name,
                COALESCE(ov.overdue_invoice_count, 0)::int AS overdue_invoice_count
         FROM suppliers s
         LEFT JOIN suppliers ps ON ps.id = s.parent_supplier_id
         LEFT JOIN (
           SELECT supplier_id, COUNT(*) AS overdue_invoice_count
           FROM purchases
           WHERE shop_id = $1 AND payment_status != 'PAID' AND due_date < CURRENT_DATE
           GROUP BY supplier_id
         ) ov ON ov.supplier_id = s.id
         WHERE s.shop_id = $1
           AND ($4::uuid IS NULL OR s.firm_id = $4::uuid OR s.firm_id IS NULL)
           AND (
             $2 = ''
             OR s.name ILIKE '%' || $2 || '%'
             OR COALESCE(s.branch_name, '') ILIKE '%' || $2 || '%'
             OR COALESCE(s.gstin, '') ILIKE '%' || $2 || '%'
             OR COALESCE(s.state, '') ILIKE '%' || $2 || '%'
             OR COALESCE(s.city, '') ILIKE '%' || $2 || '%'
           )
           AND (
             $3 = ''
             OR ($3 = 'BOTH' AND COALESCE(s.supply_scope, 'CYCLE') = 'BOTH')
             OR ($3 IN ('CYCLE', 'SPARE_PARTS') AND COALESCE(s.supply_scope, 'CYCLE') IN ($3, 'BOTH'))
           )
         ORDER BY s.is_active DESC, s.name ASC, s.branch_name ASC`,
        [shopId, search, validScopeFilter, firmId]
      );
      return r.rows;
    });
    return res.json({ suppliers });
  } catch (err) {
    console.error('listSuppliers error:', err);
    return res.status(500).json({ error: 'Failed to load suppliers' });
  }
}

async function createSupplier(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const body = req.body || {};
  const {
    parent_supplier_id = null,
    name,
    supplier_name,
    branch_name = '',
    supplier_type = 'Distributor',
    contact_person = '',
    gstin = '',
    pan = '',
    msme_udyam_no = '',
    state = 'Maharashtra',
    city = '',
    pincode = '',
    phone = '',
    mobile = '',
    whatsapp = '',
    email = '',
    address = '',
    credit_days = 45,
    bank_name = '',
    account_no = '',
    ifsc_code = '',
    upi_id = '',
    bank_details_json = {},
    opening_balance = 0,
    balance_type = 'PAYABLE',
  } = body;

  const validation = validateStrictSupplier(body);
  if (!validation.valid) {
    return res.status(400).json({ error: validation.errors[0], errors: validation.errors });
  }
  const norm = validation.normalized;
  const cleanName = norm.supplier_name;
  const cleanGstin = norm.gstin;
  const normalizedType = normalizeSupplierType(supplier_type);
  const hasScope = body.supply_scope !== undefined && body.supply_scope !== null && String(body.supply_scope).trim() !== '';
  const rawScope = String(body.supply_scope || '').trim().toUpperCase();
  if (hasScope && !['CYCLE', 'SPARE_PARTS', 'BOTH'].includes(rawScope)) {
    return res.status(400).json({ error: 'supply_scope must be CYCLE, SPARE_PARTS, or BOTH' });
  }
  const supplyScope = hasScope ? rawScope : 'CYCLE';
  const cleanPhone = norm.mobile || null;
  const cleanBank = {
    bank_name: norm.bank_name,
    account_holder: String(bank_details_json?.account_holder || cleanName).trim(),
    account_no: norm.account_no,
    ifsc_code: norm.ifsc_code,
    branch: String(bank_details_json?.branch || '').trim(),
    upi_id: norm.upi_id,
  };

  const supplierId = crypto.randomUUID();
  const openBal = norm.opening_balance;
  const balType = String(balance_type || 'PAYABLE').toUpperCase() === 'ADVANCE' ? 'ADVANCE' : 'PAYABLE';

  try {
    const supplier = await withShopRls(shopId, async (client) => {
      const firmId = await resolveActiveFirmId(client, shopId, tokenFirmId);
      const r = await client.query(
        `INSERT INTO suppliers (
           id, shop_id, firm_id, parent_supplier_id, name, supplier_name, branch_name, supplier_type, supply_scope,
           gstin, pan, msme_udyam_no, state, city,
           phone, mobile, email, address, credit_days,
           bank_name, account_no, ifsc_code, upi_id, bank_details_json,
           opening_balance, current_balance, is_active
         )
         VALUES (
           $1, $2, $23, $3, $4, $4, $5, $6, $22,
           $7, $8, $9, $10, $11,
           $12, $12, $13, $14, $15,
           $16, $17, $18, $19, $21::jsonb,
           $20, $20, TRUE
         )
         RETURNING *`,
        [
          supplierId,
          shopId,
          parent_supplier_id || null,
          cleanName,
          norm.branch_name,
          normalizedType,
          cleanGstin || null,
          String(pan || '').trim().toUpperCase() || (cleanGstin ? cleanGstin.slice(2, 12) : ''),
          norm.msme_udyam_no || null,
          norm.state,
          norm.city,
          cleanPhone,
          String(email || '').trim() || null,
          norm.address,
          norm.credit_days,
          cleanBank.bank_name || null,
          cleanBank.account_no || null,
          cleanBank.ifsc_code || null,
          cleanBank.upi_id || null,
          openBal.toFixed(2),
          JSON.stringify(cleanBank),
          supplyScope,
          firmId,
        ]
      );

      if (openBal > 0) {
        const firmId = await resolveActiveFirmId(client, shopId, tokenFirmId);
        if (firmId) {
          const accRes = await client.query(
            `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
            [shopId, firmId]
          );
          if (accRes.rows[0]?.id) {
            const desc = `Opening Balance (${cleanName})`;
            await client.query(
              `INSERT INTO ledger_entries (
                 id, shop_id, firm_id, account_id, financial_year,
                 party_type, party_id, entry_date, reference_type, reference_id,
                 debit_amount, credit_amount, description, narration
               )
               VALUES ($1, $2, $3, $4, $5, 'SUPPLIER', $6, CURRENT_DATE, 'SUPPLIER_OPENING', $6, $7, $8, $9, $9)`,
              [
                crypto.randomUUID(),
                shopId,
                firmId,
                accRes.rows[0].id,
                currentIndianFy(),
                supplierId,
                balType === 'ADVANCE' ? openBal.toFixed(2) : '0.00',
                balType === 'PAYABLE' ? openBal.toFixed(2) : '0.00',
                desc,
              ]
            );
          }
        }
      }

      await enqueueSync(client, shopId, 'suppliers', supplierId, 'INSERT', r.rows[0]);
      return r.rows[0];
    });

    return res.status(201).json({ supplier });
  } catch (err) {
    console.error('createSupplier error:', err);
    return res.status(500).json({ error: err.message || 'Failed to create supplier' });
  }
}

async function updateSupplier(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const body = req.body || {};

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const existing = await client.query(
        `SELECT * FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (existing.rows.length === 0) return null;
      const curr = existing.rows[0];
      const mergedForValidation = {
        ...curr,
        ...body,
        supplier_name: body.supplier_name ?? body.name ?? curr.supplier_name ?? curr.name,
        branch_name: body.branch_name !== undefined ? body.branch_name : curr.branch_name,
        credit_days: body.credit_days !== undefined ? body.credit_days : curr.credit_days,
        gstin: body.gstin !== undefined ? body.gstin : curr.gstin,
        msme_udyam_no: body.msme_udyam_no !== undefined ? body.msme_udyam_no : curr.msme_udyam_no,
        bank_name: body.bank_name ?? body.bank_details_json?.bank_name ?? curr.bank_name,
        account_no: body.account_no ?? body.bank_details_json?.account_no ?? curr.account_no,
        ifsc_code: body.ifsc_code ?? body.bank_details_json?.ifsc_code ?? curr.ifsc_code,
        upi_id: body.upi_id ?? body.bank_details_json?.upi_id ?? curr.upi_id,
      };
      const validation = validateStrictSupplier(mergedForValidation);
      if (!validation.valid) {
        const err = new Error(validation.errors[0]);
        err.statusCode = 400;
        throw err;
      }
      const norm = validation.normalized;
      const cleanName = norm.supplier_name;
      const cleanPhone = norm.mobile || null;
      const normalizedType = normalizeSupplierType(body.supplier_type || curr.supplier_type);
      const hasScope = body.supply_scope !== undefined && body.supply_scope !== null && String(body.supply_scope).trim() !== '';
      const rawScope = String(body.supply_scope || '').trim().toUpperCase();
      if (hasScope && !['CYCLE', 'SPARE_PARTS', 'BOTH'].includes(rawScope)) {
        const err = new Error('supply_scope must be CYCLE, SPARE_PARTS, or BOTH');
        err.statusCode = 400;
        throw err;
      }
      const nextSupplyScope = hasScope ? rawScope : curr.supply_scope || 'CYCLE';

      const r = await client.query(
        `UPDATE suppliers
         SET parent_supplier_id = $1,
             name = $2,
             supplier_name = $2,
             branch_name = $3,
             supplier_type = $4,
             supply_scope = $20,
             gstin = $5,
             pan = $6,
             msme_udyam_no = $7,
             state = $8,
             city = $9,
             phone = $10,
             mobile = $10,
             email = $11,
             address = $12,
             credit_days = $13,
             bank_name = $14,
             account_no = $15,
             ifsc_code = $16,
             upi_id = $17,
             updated_at = NOW()
         WHERE id = $18 AND shop_id = $19
         RETURNING *`,
        [
          body.parent_supplier_id !== undefined ? body.parent_supplier_id || null : curr.parent_supplier_id,
          cleanName,
          norm.branch_name,
          normalizedType,
          norm.gstin,
          body.pan !== undefined ? String(body.pan || '').trim().toUpperCase() || null : curr.pan || norm.gstin.slice(2, 12),
          norm.msme_udyam_no,
          norm.state,
          norm.city,
          cleanPhone,
          body.email !== undefined ? String(body.email || '').trim() || null : curr.email,
          norm.address,
          norm.credit_days,
          norm.bank_name,
          norm.account_no,
          norm.ifsc_code,
          norm.upi_id,
          id,
          shopId,
          nextSupplyScope,
        ]
      );
      await enqueueSync(client, shopId, 'suppliers', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'Supplier not found' });
    return res.json({ supplier: updated });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('updateSupplier error:', err);
    return res.status(500).json({ error: 'Failed to update supplier' });
  }
}

async function toggleSupplierStatus(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { is_active } = req.body || {};

  try {
    const supplier = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE suppliers
         SET is_active = COALESCE($1, NOT is_active), updated_at = NOW()
         WHERE id = $2 AND shop_id = $3
         RETURNING id, name, is_active`,
        [typeof is_active === 'boolean' ? is_active : null, id, shopId]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'suppliers', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
    return res.json({ supplier });
  } catch (err) {
    console.error('toggleSupplierStatus error:', err);
    return res.status(500).json({ error: 'Failed to update supplier status' });
  }
}

// ----------------------------------------------------------------------------
// 2. Brand Mapping
// ----------------------------------------------------------------------------

async function getSupplierBrands(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const mappings = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT sbm.id, sbm.supplier_id, sbm.company_id, sbm.brand_id,
                c.name AS company_name, b.name AS brand_name
         FROM supplier_brand_map sbm
         JOIN brands b ON b.id = sbm.brand_id
         LEFT JOIN companies c ON c.id = COALESCE(sbm.company_id, b.company_id)
         WHERE sbm.shop_id = $1 AND sbm.supplier_id = $2
         ORDER BY b.name ASC`,
        [shopId, id]
      );
      return r.rows;
    });
    return res.json({ mappings });
  } catch (err) {
    console.error('getSupplierBrands error:', err);
    return res.status(500).json({ error: 'Failed to load supplier brand mappings' });
  }
}

async function mapSupplierBrand(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { company_id, brand_id } = req.body || {};

  if (!brand_id) {
    return res.status(400).json({ error: 'brand_id is required' });
  }

  const mapId = crypto.randomUUID();
  try {
    const mapping = await withShopRls(shopId, async (client) => {
      let resolvedCompanyId = company_id || null;
      if (!resolvedCompanyId) {
        const bRes = await client.query(`SELECT company_id FROM brands WHERE id = $1`, [brand_id]);
        resolvedCompanyId = bRes.rows[0]?.company_id || null;
      }
      if (!resolvedCompanyId) {
        const err = new Error('Selected brand or company not found');
        err.statusCode = 404;
        throw err;
      }

      const r = await client.query(
        `INSERT INTO supplier_brand_map (id, shop_id, supplier_id, company_id, brand_id, is_active)
         VALUES ($1, $2, $3, $4, $5, TRUE)
         ON CONFLICT (shop_id, supplier_id, company_id, brand_id) DO UPDATE SET is_active = TRUE, updated_at = NOW()
         RETURNING *`,
        [mapId, shopId, id, resolvedCompanyId, brand_id]
      );
      await enqueueSync(client, shopId, 'supplier_brand_map', r.rows[0].id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });
    return res.status(201).json({ mapping });
  } catch (err) {
    console.error('mapSupplierBrand error:', err);
    return res.status(500).json({ error: 'Failed to map brand to supplier' });
  }
}

async function unmapSupplierBrand(req, res) {
  const { shop_id: shopId } = req.user;
  const { id, mapId } = req.params;
  try {
    await withShopRls(shopId, async (client) => {
      await client.query(
        `DELETE FROM supplier_brand_map WHERE id = $1 AND supplier_id = $2 AND shop_id = $3`,
        [mapId, id, shopId]
      );
      await enqueueSync(client, shopId, 'supplier_brand_map', mapId, 'DELETE', { id: mapId, supplier_id: id });
    });
    return res.json({ success: true });
  } catch (err) {
    console.error('unmapSupplierBrand error:', err);
    return res.status(500).json({ error: 'Failed to unmap brand' });
  }
}

// ----------------------------------------------------------------------------
// 3. Rate History, Frame History & Ledger
// ----------------------------------------------------------------------------

async function getSupplierRateHistory(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const history = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT pi.id, pi.unit_price, pi.discount_percent, pi.gst_rate, pi.invoiced_qty, pi.received_qty,
                p.internal_pur_no, p.invoice_number, p.invoice_date,
                m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color,
                COALESCE(v.sku_code, v.sku) AS sku_code
         FROM purchase_items pi
         JOIN purchases p ON p.id = pi.purchase_id
         JOIN cycle_variants v ON v.id = pi.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         WHERE pi.shop_id = $1 AND p.supplier_id = $2
         ORDER BY p.invoice_date DESC, pi.created_at DESC`,
        [shopId, id]
      );
      return r.rows;
    });
    return res.json({ rate_history: history });
  } catch (err) {
    console.error('getSupplierRateHistory error:', err);
    return res.status(500).json({ error: 'Failed to load rate history' });
  }
}

async function getSupplierFrames(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const showCost = await canViewCost(client, req.user);
      const r = await client.query(
        `SELECT cu.id, cu.frame_number, cu.battery_no, cu.charger_no, cu.motor_no,
                cu.landing_cost, cu.selling_price, cu.status, cu.created_at,
                p.internal_pur_no, p.invoice_number,
                m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color
         FROM cycle_units cu
         JOIN purchases p ON p.id = cu.purchase_id
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         WHERE cu.shop_id = $1 AND p.supplier_id = $2
         ORDER BY cu.created_at DESC`,
        [shopId, id]
      );
      const frames = r.rows.map((row) => {
        if (!showCost) {
          const { landing_cost, ...rest } = row;
          return rest;
        }
        return row;
      });
      return { can_view_cost: showCost, frames };
    });
    return res.json(data);
  } catch (err) {
    console.error('getSupplierFrames error:', err);
    return res.status(500).json({ error: 'Failed to load supplier frames' });
  }
}

async function getSupplierLedger(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const supRes = await client.query(
        `SELECT id, COALESCE(supplier_name, name) AS name, COALESCE(opening_balance, 0)::numeric(14,2) AS opening_balance
         FROM suppliers
         WHERE id = $1 AND shop_id = $2
         LIMIT 1`,
        [id, shopId]
      );
      if (supRes.rows.length === 0) {
        return null;
      }
      const supplierRow = supRes.rows[0];
      const openingBalance = Number(supplierRow.opening_balance || 0);

      const [entriesRes, purRes, payRes, unpaidRes] = await Promise.all([
        client.query(
          `SELECT le.id, le.entry_date, le.reference_type, le.reference_id,
                  le.debit_amount, le.credit_amount, le.description, le.created_at
           FROM ledger_entries le
           WHERE le.shop_id = $1
             AND (
               (le.reference_type = 'SUPPLIER_OPENING' AND le.reference_id = $2)
               OR (le.reference_type = 'PURCHASE' AND le.reference_id IN (SELECT id FROM purchases WHERE supplier_id = $2))
               OR (le.reference_type = 'PURCHASE_RETURN' AND le.reference_id IN (SELECT id FROM purchase_returns WHERE supplier_id = $2))
               OR (le.reference_type = 'PAYMENT' AND le.reference_id IN (SELECT id FROM payments WHERE supplier_id = $2 OR party_id = $2))
             )
           ORDER BY le.entry_date ASC, le.created_at ASC`,
          [shopId, id]
        ),
        client.query(
          `SELECT p.id, COALESCE(p.invoice_number, p.internal_pur_no) AS reference_no,
                  p.internal_pur_no, p.invoice_number,
                  COALESCE(p.invoice_date, p.purchase_date::date) AS entry_date,
                  p.due_date, p.credit_days, p.cd_days, p.cd_slab_note,
                  p.total_amount, COALESCE(p.paid_amount, 0) AS paid_amount,
                  COALESCE(p.balance_amount, GREATEST(p.total_amount - COALESCE(p.paid_amount, 0), 0)) AS balance_amount,
                  p.payment_status, p.notes, p.created_at,
                  (SELECT sd.id FROM supplier_documents sd
                   WHERE sd.shop_id = $1 AND sd.entity_type = 'PURCHASE' AND sd.entity_id = p.id AND sd.doc_type = 'SUPPLIER_BILL'
                   ORDER BY sd.uploaded_at DESC LIMIT 1) AS bill_doc_id
           FROM purchases p
           WHERE p.shop_id = $1 AND p.supplier_id = $2
           ORDER BY COALESCE(p.invoice_date, p.purchase_date::date) ASC, p.created_at ASC`,
          [shopId, id]
        ),
        client.query(
          `SELECT pay.id, COALESCE(pay.payment_no, pay.reference_number) AS reference_no,
                  pay.payment_date AS entry_date, pay.payment_mode, pay.amount,
                  COALESCE(pay.rrn_utr_no, pay.transaction_ref_no) AS rrn_utr_no,
                  pay.notes, pay.created_at,
                  (SELECT sd.id FROM supplier_documents sd
                   WHERE sd.shop_id = $1 AND sd.entity_type = 'PAYMENT' AND sd.entity_id = pay.id AND sd.doc_type = 'PAYMENT_RECEIPT'
                   ORDER BY sd.uploaded_at DESC LIMIT 1) AS receipt_doc_id
           FROM payments pay
           WHERE pay.shop_id = $1
             AND (pay.supplier_id = $2 OR (pay.party_type = 'SUPPLIER' AND pay.party_id = $2))
           ORDER BY pay.payment_date ASC, pay.created_at ASC`,
          [shopId, id]
        ),
        client.query(
          `SELECT id, internal_pur_no, invoice_number, invoice_date, credit_days, due_date, cd_days, cd_slab_note,
                  total_amount, paid_amount, payment_status,
                  (due_date < CURRENT_DATE) AS is_overdue,
                  GREATEST(0, (CURRENT_DATE - due_date))::int AS days_overdue
           FROM purchases
           WHERE shop_id = $1 AND supplier_id = $2 AND payment_status != 'PAID'
           ORDER BY due_date ASC`,
          [shopId, id]
        ),
      ]);

      let running = 0;
      const entries = entriesRes.rows.map((row) => {
        running += Number(row.credit_amount || 0) - Number(row.debit_amount || 0);
        return { ...row, running_balance: Number(running.toFixed(2)) };
      });

      const totalBilled = Number(
        purRes.rows.reduce((sum, p) => sum + Number(p.total_amount || 0), 0).toFixed(2)
      );
      const totalPaid = Number(
        payRes.rows.reduce((sum, p) => sum + Number(p.amount || 0), 0).toFixed(2)
      );
      const currentDue = Number((openingBalance + totalBilled - totalPaid).toFixed(2));

      const rawHistory = [
        ...purRes.rows.map((p) => ({
          id: p.id,
          entry_type: 'PURCHASE',
          date: p.entry_date,
          due_date: p.due_date,
          cd_days: p.cd_days,
          cd_slab_note: p.cd_slab_note,
          payment_status: p.payment_status,
          reference_no: p.reference_no || 'PURCHASE',
          payment_mode: 'CREDIT_BILL',
          billed_amount: Number(p.total_amount || 0),
          paid_amount: 0,
          bill_paid_amount: Number(p.paid_amount || 0),
          bill_balance_amount: Number(p.balance_amount || 0),
          bill_doc_id: p.bill_doc_id || null,
          receipt_doc_id: null,
          missing_photo: !p.bill_doc_id,
          remarks: p.notes || 'Purchase Bill',
          created_at: p.created_at,
        })),
        ...payRes.rows.map((p) => ({
          id: p.id,
          entry_type: 'PAYMENT',
          date: p.entry_date,
          reference_no: p.reference_no || 'PAYMENT',
          payment_mode: p.payment_mode || 'CASH',
          rrn_utr_no: p.rrn_utr_no || null,
          billed_amount: 0,
          paid_amount: Number(p.amount || 0),
          bill_doc_id: null,
          receipt_doc_id: p.receipt_doc_id || null,
          missing_photo: !p.receipt_doc_id,
          remarks: p.notes || 'Supplier Payment',
          created_at: p.created_at,
        })),
      ].sort((a, b) => {
        const dDiff = new Date(a.date || a.created_at).getTime() - new Date(b.date || b.created_at).getTime();
        if (dDiff !== 0) return dDiff;
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      });

      let histRunning = openingBalance;
      const history = rawHistory.map((item) => {
        histRunning = Number((histRunning + item.billed_amount - item.paid_amount).toFixed(2));
        return { ...item, running_balance: histRunning };
      });
      if (openingBalance !== 0) {
        history.unshift({
          id: `opening-${supplierRow.id}`,
          entry_type: 'OPENING_BALANCE',
          date: null,
          reference_no: 'OPENING',
          payment_mode: 'OPENING',
          billed_amount: openingBalance > 0 ? openingBalance : 0,
          paid_amount: openingBalance < 0 ? Math.abs(openingBalance) : 0,
          remarks: 'Opening Balance',
          running_balance: openingBalance,
        });
      }

      return {
        supplier: supplierRow,
        opening_balance: openingBalance,
        total_billed: totalBilled,
        total_paid: totalPaid,
        current_due: currentDue,
        history,
        entries,
        unpaid_invoices: unpaidRes.rows,
        overdue_count: unpaidRes.rows.filter((inv) => inv.is_overdue).length,
      };
    });
    if (!data) return res.status(404).json({ error: 'Supplier not found' });
    return res.json(data);
  } catch (err) {
    console.error('getSupplierLedger error:', err);
    return res.status(500).json({ error: 'Failed to load supplier ledger' });
  }
}

async function uploadSupplierDoc(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const file = req.file;
  if (!file) {
    return res.status(400).json({ error: 'Please select an image (JPG/PNG/WEBP) or PDF file.' });
  }
  const supplierId = req.body?.supplier_id || null;
  const purchaseId = req.body?.purchase_id || null;
  const paymentId = req.body?.payment_id || null;
  const docType = String(req.body?.doc_type || 'SUPPLIER_BILL').trim().toUpperCase();
  if (!['SUPPLIER_BILL', 'PAYMENT_RECEIPT'].includes(docType)) {
    return res.status(400).json({ error: 'doc_type must be SUPPLIER_BILL or PAYMENT_RECEIPT' });
  }

  try {
    const doc = await withShopRls(shopId, async (client) => {
      let supplierCode = 'general';
      if (supplierId) {
        const supRes = await client.query(
          `SELECT id, COALESCE(name, supplier_name, id::text) AS code_label FROM suppliers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
          [supplierId, shopId]
        );
        if (supRes.rows.length === 0) {
          const err = new Error('Supplier not found');
          err.statusCode = 404;
          throw err;
        }
        supplierCode = supRes.rows[0].code_label;
      }
      const activeFy = await resolveActiveFinancialYear(client, shopId);
      const fyCode = activeFy?.fy_code || currentIndianFy();
      const fyId = req.body?.financial_year_id || activeFy?.id || null;

      const saved = saveSupplierDocFile({
        fyCode,
        supplierCode,
        docType,
        originalName: file.originalname,
        buffer: file.buffer,
        mimeType: file.mimetype,
      });

      const docId = crypto.randomUUID();
      const entityType = purchaseId ? 'PURCHASE' : paymentId ? 'PAYMENT' : docType === 'SUPPLIER_BILL' ? 'PURCHASE' : 'PAYMENT';
      const entityId = purchaseId || paymentId || docId;
      const ins = await client.query(
        `INSERT INTO supplier_documents (
           id, shop_id, financial_year_id, supplier_id,
           doc_type, entity_type, entity_id, file_path, original_name, mime_type, file_size, uploaded_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         RETURNING id, shop_id, financial_year_id, supplier_id, entity_type, entity_id,
                   doc_type, original_name AS file_name, mime_type, file_size AS file_size_bytes, uploaded_at AS created_at`,
        [
          docId,
          shopId,
          fyId,
          supplierId,
          docType,
          entityType,
          entityId,
          saved.filePath,
          saved.fileName,
          saved.mimeType,
          saved.fileSizeBytes,
          userId,
        ]
      );
      return ins.rows[0];
    });
    return res.status(201).json({ doc });
  } catch (err) {
    console.error('uploadSupplierDoc error:', err);
    return res.status(err.statusCode || 500).json({ error: err.message || 'Failed to upload supplier document' });
  }
}

async function getSupplierDocFile(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const doc = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT id, file_path, original_name AS file_name, mime_type FROM supplier_documents WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      return r.rows[0] || null;
    });
    if (!doc) return res.status(404).json({ error: 'Document not found' });

    const absPath = resolveSafeSupplierDocPath(doc.file_path);
    if (!absPath || !fs.existsSync(absPath)) {
      return res.status(404).json({ error: 'Document file missing on disk' });
    }
    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${String(doc.file_name || 'document').replace(/"/g, '')}"`);
    return res.sendFile(absPath);
  } catch (err) {
    console.error('getSupplierDocFile error:', err);
    return res.status(500).json({ error: 'Failed to load document' });
  }
}

async function deleteSupplierDoc(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const deleted = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `DELETE FROM supplier_documents WHERE id = $1 AND shop_id = $2 RETURNING file_path`,
        [id, shopId]
      );
      return r.rows[0] || null;
    });
    if (!deleted) return res.status(404).json({ error: 'Document not found' });
    deleteSupplierDocFile(deleted.file_path);
    return res.json({ success: true });
  } catch (err) {
    console.error('deleteSupplierDoc error:', err);
    return res.status(500).json({ error: 'Failed to delete document' });
  }
}

module.exports = {
  listSuppliers,
  createSupplier,
  updateSupplier,
  toggleSupplierStatus,
  getSupplierBrands,
  mapSupplierBrand,
  unmapSupplierBrand,
  getSupplierRateHistory,
  getSupplierFrames,
  getSupplierLedger,
  uploadSupplierDoc,
  getSupplierDocFile,
  deleteSupplierDoc,
};
