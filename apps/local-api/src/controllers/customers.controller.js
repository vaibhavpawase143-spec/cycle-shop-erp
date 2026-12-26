const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

const MOBILE_REGEX = /^[6-9]\d{9}$/;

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

async function generateCustomerCode(client, shopId) {
  const res = await client.query(
    `SELECT COUNT(*)::int AS cnt FROM customers WHERE shop_id = $1`,
    [shopId]
  );
  const nextNum = (res.rows[0]?.cnt || 0) + 1;
  return `CUS-${String(nextNum).padStart(6, '0')}`;
}

// ----------------------------------------------------------------------------
// 1. Directory, Create, Update, Soft-Delete
// ----------------------------------------------------------------------------

async function listCustomers(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const firmId = req.query.firm_id || tokenFirmId || null;
  const search = String(req.query.search || '').trim();

  try {
    const customers = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT id, shop_id, firm_id, customer_code,
                COALESCE(full_name, name) AS full_name,
                COALESCE(mobile, phone) AS mobile,
                whatsapp_no, email, gstin, address,
                COALESCE(village_city, city) AS village_city,
                state, credit_limit, is_walkin,
                opening_balance, current_balance, advance_balance,
                notes, is_active, created_at
         FROM customers
         WHERE shop_id = $1
           AND ($3::uuid IS NULL OR firm_id = $3::uuid OR firm_id IS NULL)
           AND (
             $2 = ''
             OR COALESCE(full_name, name) ILIKE '%' || $2 || '%'
             OR COALESCE(mobile, phone) ILIKE '%' || $2 || '%'
             OR COALESCE(customer_code, '') ILIKE '%' || $2 || '%'
             OR COALESCE(village_city, city, '') ILIKE '%' || $2 || '%'
           )
         ORDER BY is_active DESC, created_at DESC`,
        [shopId, search, firmId]
      );
      return r.rows;
    });
    return res.json({ customers });
  } catch (err) {
    console.error('listCustomers error:', err);
    return res.status(500).json({ error: 'Failed to load customers' });
  }
}

async function createCustomer(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const {
    full_name,
    mobile,
    whatsapp_no = '',
    email = '',
    gstin = '',
    address = '',
    village_city = '',
    state = 'Maharashtra',
    credit_limit = 0,
    opening_balance = 0,
    is_walkin = false,
    notes = '',
  } = req.body || {};

  const cleanName = String(full_name || '').trim();
  const cleanMobile = String(mobile || '').trim();
  if (!cleanName || !MOBILE_REGEX.test(cleanMobile)) {
    return res.status(400).json({ error: 'Full name and valid 10-digit mobile number are required' });
  }

  const custId = crypto.randomUUID();
  const openBal = Number(opening_balance) || 0;

  try {
    const customer = await withShopRls(shopId, async (client) => {
      const firmId = await resolveActiveFirmId(client, shopId, tokenFirmId);
      const customerCode = await generateCustomerCode(client, shopId);

      const r = await client.query(
        `INSERT INTO customers (
           id, shop_id, firm_id, customer_code, name, full_name, phone, mobile,
           whatsapp_no, email, gstin, address, city, village_city, state,
           credit_limit, opening_balance, current_balance, advance_balance,
           is_walkin, notes, is_active
         )
         VALUES (
           $1, $2, $3, $4, $5, $5, $6, $6,
           $7, $8, $9, $10, $11, $11, $12,
           $13, $14, $14, 0,
           $15, $16, TRUE
         )
         RETURNING *, COALESCE(full_name, name) AS full_name, COALESCE(mobile, phone) AS mobile, COALESCE(village_city, city) AS village_city`,
        [
          custId,
          shopId,
          firmId,
          customerCode,
          cleanName,
          cleanMobile,
          String(whatsapp_no || cleanMobile).trim(),
          String(email || '').trim() || null,
          String(gstin || '').trim().toUpperCase() || null,
          String(address || '').trim() || null,
          String(village_city || '').trim() || null,
          String(state || 'Maharashtra').trim(),
          Number(credit_limit) || 0,
          openBal.toFixed(2),
          Boolean(is_walkin),
          String(notes || '').trim() || null,
        ]
      );

      if (openBal > 0 && firmId) {
        const accRes = await client.query(
          `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
          [shopId, firmId]
        );
        if (accRes.rows[0]?.id) {
          const now = new Date();
          const fyStart = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
          const fy = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
          const openDesc = `Opening Udhar Balance (${cleanName})`;
          await client.query(
            `INSERT INTO ledger_entries (
               id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
               entry_date, reference_type, reference_id, debit_amount, credit_amount, description, narration
             )
             VALUES ($1, $2, $3, $4, $5, 'CUSTOMER', $6, CURRENT_DATE, 'CUSTOMER_OPENING', $6, $7, 0, $8, $8)`,
            [
              crypto.randomUUID(),
              shopId,
              firmId,
              accRes.rows[0].id,
              fy,
              custId,
              openBal.toFixed(2),
              openDesc,
            ]
          );
        }
      }

      await enqueueSync(client, shopId, 'customers', custId, 'INSERT', r.rows[0]);
      return r.rows[0];
    });

    return res.status(201).json({ customer });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'A customer with this mobile number already exists' });
    }
    console.error('createCustomer error:', err);
    return res.status(500).json({ error: 'Failed to create customer' });
  }
}

async function updateCustomer(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const body = req.body || {};

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const existing = await client.query(
        `SELECT * FROM customers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (existing.rows.length === 0) return null;
      const curr = existing.rows[0];

      const nextName = body.full_name !== undefined ? String(body.full_name).trim() : curr.full_name || curr.name;
      const nextMobile = body.mobile !== undefined ? String(body.mobile).trim() : curr.mobile || curr.phone;
      const nextCity =
        body.village_city !== undefined
          ? String(body.village_city || '').trim() || null
          : curr.village_city || curr.city;

      const r = await client.query(
        `UPDATE customers
         SET name = $1, full_name = $1,
             phone = $2, mobile = $2,
             whatsapp_no = $3,
             email = $4,
             gstin = $5,
             address = $6,
             city = $7, village_city = $7,
             state = $8,
             credit_limit = $9,
             notes = $10,
             updated_at = NOW()
         WHERE id = $11 AND shop_id = $12
         RETURNING *, COALESCE(full_name, name) AS full_name, COALESCE(mobile, phone) AS mobile, COALESCE(village_city, city) AS village_city`,
        [
          nextName,
          nextMobile,
          body.whatsapp_no !== undefined ? String(body.whatsapp_no || nextMobile).trim() : curr.whatsapp_no,
          body.email !== undefined ? String(body.email || '').trim() || null : curr.email,
          body.gstin !== undefined ? String(body.gstin || '').trim().toUpperCase() || null : curr.gstin,
          body.address !== undefined ? String(body.address || '').trim() || null : curr.address,
          nextCity,
          body.state !== undefined ? String(body.state).trim() : curr.state,
          body.credit_limit !== undefined ? Number(body.credit_limit) : curr.credit_limit,
          body.notes !== undefined ? String(body.notes || '').trim() || null : curr.notes,
          id,
          shopId,
        ]
      );
      await enqueueSync(client, shopId, 'customers', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'Customer not found' });
    return res.json({ customer: updated });
  } catch (err) {
    console.error('updateCustomer error:', err);
    return res.status(500).json({ error: 'Failed to update customer' });
  }
}

async function toggleCustomerStatus(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  const { is_active } = req.body || {};

  try {
    const customer = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE customers
         SET is_active = COALESCE($1, NOT is_active), updated_at = NOW()
         WHERE id = $2 AND shop_id = $3
         RETURNING id, full_name, is_active`,
        [typeof is_active === 'boolean' ? is_active : null, id, shopId]
      );
      if (r.rows.length === 0) return null;
      await enqueueSync(client, shopId, 'customers', id, 'UPDATE', r.rows[0]);
      return r.rows[0];
    });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });
    return res.json({ customer });
  } catch (err) {
    console.error('toggleCustomerStatus error:', err);
    return res.status(500).json({ error: 'Failed to update customer status' });
  }
}

// ----------------------------------------------------------------------------
// 2. Ledger & Udhar Ageing
// ----------------------------------------------------------------------------

async function getCustomerLedger(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;

  try {
    const data = await withShopRls(shopId, async (client) => {
      const custRes = await client.query(
        `SELECT id, opening_balance, current_balance, advance_balance, created_at
         FROM customers WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (custRes.rows.length === 0) return null;
      const cust = custRes.rows[0];

      const entriesRes = await client.query(
        `SELECT le.id, le.entry_date, le.reference_type, le.reference_id,
                le.debit_amount, le.credit_amount, le.description, le.created_at
         FROM ledger_entries le
         WHERE le.shop_id = $1
           AND (
             (le.reference_type IN ('CUSTOMER_OPENING', 'CUSTOMER_ADVANCE', 'CUSTOMER_REFUND') AND le.reference_id = $2)
             OR (le.reference_type = 'SALES_INVOICE' AND le.reference_id IN (SELECT id FROM sales_invoices WHERE customer_id = $2))
             OR (le.reference_type = 'PAYMENT' AND le.reference_id IN (SELECT id FROM payments WHERE customer_id = $2))
           )
         ORDER BY le.entry_date ASC, le.created_at ASC`,
        [shopId, id]
      );

      let running = 0;
      const entries = entriesRes.rows.map((row) => {
        running += Number(row.debit_amount || 0) - Number(row.credit_amount || 0);
        return { ...row, running_balance: Number(running.toFixed(2)) };
      });

      const invRes = await client.query(
        `SELECT (total_amount - paid_amount) AS pending,
                EXTRACT(DAY FROM NOW() - invoice_date::timestamp)::int AS age_days
         FROM sales_invoices
         WHERE shop_id = $1 AND customer_id = $2 AND payment_status != 'PAID' AND total_amount > paid_amount`,
        [shopId, id]
      );

      const ageing = { bucket_0_30: 0, bucket_31_60: 0, bucket_61_90: 0, bucket_90_plus: 0 };
      for (const inv of invRes.rows) {
        const amt = Number(inv.pending || 0);
        const days = inv.age_days || 0;
        if (days <= 30) ageing.bucket_0_30 += amt;
        else if (days <= 60) ageing.bucket_31_60 += amt;
        else if (days <= 90) ageing.bucket_61_90 += amt;
        else ageing.bucket_90_plus += amt;
      }

      // Include opening balance in ageing if still unpaid
      const openAmt = Number(cust.opening_balance || 0);
      if (openAmt > 0 && invRes.rows.length === 0 && Number(cust.current_balance || 0) > 0) {
        const ageDays = Math.floor(
          (Date.now() - new Date(cust.created_at).getTime()) / (1000 * 60 * 60 * 24)
        );
        const amt = Math.min(openAmt, Number(cust.current_balance || 0));
        if (ageDays <= 30) ageing.bucket_0_30 += amt;
        else if (ageDays <= 60) ageing.bucket_31_60 += amt;
        else if (ageDays <= 90) ageing.bucket_61_90 += amt;
        else ageing.bucket_90_plus += amt;
      }

      return { entries, ageing };
    });

    if (!data) return res.status(404).json({ error: 'Customer not found' });
    return res.json(data);
  } catch (err) {
    console.error('getCustomerLedger error:', err);
    return res.status(500).json({ error: 'Failed to load customer ledger' });
  }
}

// ----------------------------------------------------------------------------
// 3. Advance & Refund
// ----------------------------------------------------------------------------

async function handleCustomerAdvance(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: tokenFirmId } = req.user;
  const { id } = req.params;
  const {
    action = 'ADD_ADVANCE',
    amount,
    payment_mode = 'CASH',
    reference_number = '',
    notes = '',
  } = req.body || {};

  const amt = Number(amount) || 0;
  if (amt <= 0) {
    return res.status(400).json({ error: 'Amount must be greater than 0' });
  }
  if (!['ADD_ADVANCE', 'REFUND_ADVANCE'].includes(action)) {
    return res.status(400).json({ error: 'action must be ADD_ADVANCE or REFUND_ADVANCE' });
  }
  if (!['CASH', 'UPI', 'BANK_TRANSFER', 'CARD'].includes(payment_mode)) {
    return res.status(400).json({ error: 'Invalid payment_mode' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const custRes = await client.query(
        `SELECT * FROM customers WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [id, shopId]
      );
      if (custRes.rows.length === 0) {
        const err = new Error('Customer not found');
        err.statusCode = 404;
        throw err;
      }
      const cust = custRes.rows[0];
      const currentAdv = Number(cust.advance_balance || 0);

      if (action === 'REFUND_ADVANCE' && currentAdv < amt) {
        const err = new Error(`Insufficient advance balance (available: ₹${currentAdv})`);
        err.statusCode = 400;
        throw err;
      }

      const firmId = await resolveActiveFirmId(client, shopId, tokenFirmId);
      const accRes = await client.query(
        `SELECT id FROM accounts WHERE shop_id = $1 AND firm_id = $2 ORDER BY created_at ASC LIMIT 1`,
        [shopId, firmId]
      );
      let accountId = accRes.rows[0]?.id;
      if (!accountId && firmId) {
        accountId = crypto.randomUUID();
        await client.query(
          `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance, is_default)
           VALUES ($1, $2, $3, 'Main Cash Counter', 'Main Cash Counter', 'CASH', 0, 0, TRUE)`,
          [accountId, shopId, firmId]
        );
      }

      const delta = action === 'ADD_ADVANCE' ? amt : -amt;
      const updatedCustRes = await client.query(
        `UPDATE customers
         SET advance_balance = advance_balance + $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *, COALESCE(full_name, name) AS full_name, COALESCE(mobile, phone) AS mobile`,
        [delta.toFixed(2), id]
      );

      if (accountId && firmId) {
        await client.query(
          `UPDATE accounts SET current_balance = current_balance + $1, updated_at = NOW() WHERE id = $2`,
          [delta.toFixed(2), accountId]
        );

        const paymentId = crypto.randomUUID();
        const now = new Date();
        const dateStamp = now.toISOString().slice(0, 10).replace(/-/g, '');
        const fyStart = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
        const fy = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
        const payNo = `${action === 'ADD_ADVANCE' ? 'REC' : 'PAY'}-${dateStamp}-${paymentId.slice(0, 6).toUpperCase()}`;

        await client.query(
          `INSERT INTO payments (
             id, shop_id, firm_id, account_id, payment_no, payment_type,
             party_type, party_id, customer_id, payment_date, payment_mode, amount, reference_number, notes, created_by
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'CUSTOMER', $7, $7, CURRENT_DATE, $8, $9, $10, $11, $12)`,
          [
            paymentId,
            shopId,
            firmId,
            accountId,
            payNo,
            action === 'ADD_ADVANCE' ? 'ADVANCE' : 'REFUND',
            id,
            payment_mode,
            amt.toFixed(2),
            String(reference_number || '').trim() || null,
            notes || (action === 'ADD_ADVANCE' ? 'Customer Advance Received' : 'Customer Advance Refunded'),
            userId,
          ]
        );

        const desc = `${action === 'ADD_ADVANCE' ? 'Advance Received' : 'Advance Refunded'} (${payment_mode})`;
        await client.query(
          `INSERT INTO ledger_entries (
             id, shop_id, firm_id, account_id, financial_year, party_type, party_id,
             entry_date, reference_type, reference_id, debit_amount, credit_amount, description, narration
           )
           VALUES ($1, $2, $3, $4, $5, 'CUSTOMER', $6, CURRENT_DATE, $7, $8, $9, $10, $11, $11)`,
          [
            crypto.randomUUID(),
            shopId,
            firmId,
            accountId,
            fy,
            id,
            action === 'ADD_ADVANCE' ? 'CUSTOMER_ADVANCE' : 'CUSTOMER_REFUND',
            id,
            action === 'REFUND_ADVANCE' ? amt.toFixed(2) : 0,
            action === 'ADD_ADVANCE' ? amt.toFixed(2) : 0,
            desc,
          ]
        );
      }

      await enqueueSync(client, shopId, 'customers', id, 'UPDATE', updatedCustRes.rows[0]);
      return updatedCustRes.rows[0];
    });

    return res.json({ customer: result });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('handleCustomerAdvance error:', err);
    return res.status(500).json({ error: 'Failed to process advance/refund' });
  }
}

// ----------------------------------------------------------------------------
// 4. Warranty History & Customer Merge
// ----------------------------------------------------------------------------

async function getCustomerWarranties(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;
  try {
    const warranties = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT wr.*, cu.frame_number, cu.battery_no, cu.motor_no,
                m.name AS model_name, COALESCE(v.size, v.wheel_size) AS size, v.color
         FROM warranty_records wr
         JOIN cycle_units cu ON cu.id = wr.cycle_unit_id
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         WHERE wr.shop_id = $1 AND wr.customer_id = $2
         ORDER BY wr.start_date DESC`,
        [shopId, id]
      );
      return r.rows;
    });
    return res.json({ warranties });
  } catch (err) {
    console.error('getCustomerWarranties error:', err);
    return res.status(500).json({ error: 'Failed to load warranty history' });
  }
}

async function mergeCustomers(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const { source_customer_id, target_customer_id } = req.body || {};

  if (!source_customer_id || !target_customer_id || source_customer_id === target_customer_id) {
    return res.status(400).json({ error: 'Select two distinct customers to merge' });
  }

  try {
    const merged = await withShopRls(shopId, async (client) => {
      const srcRes = await client.query(
        `SELECT * FROM customers WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [source_customer_id, shopId]
      );
      const tgtRes = await client.query(
        `SELECT * FROM customers WHERE id = $1 AND shop_id = $2 FOR UPDATE`,
        [target_customer_id, shopId]
      );

      if (srcRes.rows.length === 0 || tgtRes.rows.length === 0) {
        const err = new Error('Source or target customer not found');
        err.statusCode = 404;
        throw err;
      }

      const src = srcRes.rows[0];

      // Reassign transactional & warranty records
      await client.query(`UPDATE sales_invoices SET customer_id = $1 WHERE customer_id = $2 AND shop_id = $3`, [
        target_customer_id,
        source_customer_id,
        shopId,
      ]);
      await client.query(`UPDATE warranty_records SET customer_id = $1 WHERE customer_id = $2 AND shop_id = $3`, [
        target_customer_id,
        source_customer_id,
        shopId,
      ]);
      await client.query(`UPDATE payments SET customer_id = $1 WHERE customer_id = $2 AND shop_id = $3`, [
        target_customer_id,
        source_customer_id,
        shopId,
      ]);
      await client.query(
        `UPDATE ledger_entries
         SET reference_id = $1
         WHERE shop_id = $3
           AND reference_type IN ('CUSTOMER_OPENING', 'CUSTOMER_ADVANCE', 'CUSTOMER_REFUND')
           AND reference_id = $2`,
        [target_customer_id, source_customer_id, shopId]
      );

      // Reassign quotations if table exists (Module 9)
      const qCheck = await client.query(`SELECT to_regclass('public.quotations') AS tbl`);
      if (qCheck.rows[0]?.tbl) {
        await client.query(`UPDATE quotations SET customer_id = $1 WHERE customer_id = $2 AND shop_id = $3`, [
          target_customer_id,
          source_customer_id,
          shopId,
        ]);
      }

      const updatedTarget = await client.query(
        `UPDATE customers
         SET current_balance = current_balance + $1,
             advance_balance = advance_balance + $2,
             opening_balance = opening_balance + $3,
             updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [src.current_balance || 0, src.advance_balance || 0, src.opening_balance || 0, target_customer_id]
      );

      const mergedPhone = `${src.phone}_MERGED_${src.id.slice(0, 6)}`;
      await client.query(
        `UPDATE customers
         SET is_active = FALSE,
             current_balance = 0,
             advance_balance = 0,
             phone = $1,
             mobile = $1,
             updated_at = NOW()
         WHERE id = $2`,
        [mergedPhone, source_customer_id]
      );

      const mergeId = crypto.randomUUID();
      await client.query(
        `INSERT INTO customer_merges (id, shop_id, primary_customer_id, merged_customer_id, merged_customer_snapshot, merged_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [mergeId, shopId, target_customer_id, source_customer_id, JSON.stringify(src), userId]
      );

      await enqueueSync(client, shopId, 'customer_merges', mergeId, 'INSERT', {
        primary_customer_id: target_customer_id,
        merged_customer_id: source_customer_id,
      });

      return updatedTarget.rows[0];
    });

    return res.json({ customer: merged });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('mergeCustomers error:', err);
    return res.status(500).json({ error: 'Failed to merge customers' });
  }
}

// ----------------------------------------------------------------------------
// 5. Bulk CSV Import & Export
// ----------------------------------------------------------------------------

async function importBulkCustomers(req, res) {
  const { shop_id: shopId, firm_id: tokenFirmId } = req.user;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) return res.status(400).json({ error: 'No rows provided' });

  try {
    const summary = await withShopRls(shopId, async (client) => {
      const firmId = await resolveActiveFirmId(client, shopId, tokenFirmId);
      let insertedCount = 0;
      const skipped = [];

      for (const row of rows) {
        const cleanName = String(row.full_name || row.name || '').trim();
        const cleanMobile = String(row.mobile || row.phone || '').trim();
        if (!cleanName || !MOBILE_REGEX.test(cleanMobile)) {
          skipped.push(cleanMobile || cleanName || 'INVALID');
          continue;
        }
        const exists = await client.query(
          `SELECT id FROM customers WHERE shop_id = $1 AND phone = $2 LIMIT 1`,
          [shopId, cleanMobile]
        );
        if (exists.rows.length > 0) {
          skipped.push(cleanMobile);
          continue;
        }

        const custId = crypto.randomUUID();
        const code = await generateCustomerCode(client, shopId);
        const city = String(row.village_city || row.city || '').trim() || null;
        await client.query(
          `INSERT INTO customers (id, shop_id, firm_id, customer_code, name, full_name, phone, mobile, whatsapp_no, city, village_city, state, is_active)
           VALUES ($1, $2, $3, $4, $5, $5, $6, $6, $6, $7, $7, $8, TRUE)`,
          [custId, shopId, firmId, code, cleanName, cleanMobile, city, String(row.state || 'Maharashtra').trim()]
        );
        await enqueueSync(client, shopId, 'customers', custId, 'INSERT', { id: custId, customer_code: code });
        insertedCount += 1;
      }

      return { inserted_count: insertedCount, skipped };
    });

    return res.status(201).json(summary);
  } catch (err) {
    console.error('importBulkCustomers error:', err);
    return res.status(500).json({ error: 'Bulk customer import failed' });
  }
}

async function exportCustomersCsv(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const rows = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT customer_code, COALESCE(full_name, name) AS full_name,
                COALESCE(mobile, phone) AS mobile,
                COALESCE(village_city, city, '') AS village_city,
                COALESCE(state, '') AS state,
                current_balance, advance_balance
         FROM customers
         WHERE shop_id = $1 AND is_active = TRUE
         ORDER BY customer_code ASC`,
        [shopId]
      );
      return r.rows;
    });

    const safeCsv = (v) => {
      const s = String(v ?? '');
      const clean = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${clean.replace(/"/g, '""')}"`;
    };
    const header = 'customer_code,full_name,mobile,village_city,state,current_balance,advance_balance';
    const lines = rows.map((r) =>
      [
        r.customer_code,
        r.full_name || '',
        r.mobile || '',
        r.village_city || '',
        r.state || '',
        r.current_balance ?? 0,
        r.advance_balance ?? 0,
      ]
        .map(safeCsv)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="customers_export.csv"');
    return res.send([header, ...lines].join('\n'));
  } catch (err) {
    console.error('exportCustomersCsv error:', err);
    return res.status(500).json({ error: 'Failed to export customers' });
  }
}

module.exports = {
  listCustomers,
  createCustomer,
  updateCustomer,
  toggleCustomerStatus,
  getCustomerLedger,
  handleCustomerAdvance,
  getCustomerWarranties,
  mergeCustomers,
  importBulkCustomers,
  exportCustomersCsv,
};
