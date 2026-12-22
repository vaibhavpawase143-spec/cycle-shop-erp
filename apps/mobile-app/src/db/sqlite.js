import * as SQLite from 'expo-sqlite';
import { extractFrameNumber } from '../utils/format';

let dbPromise = null;

export async function getDb() {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('cyclepro_mobile.db');
  }
  return dbPromise;
}

export async function initDatabase() {
  const db = await getDb();
  await db.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS sync_meta (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS cycle_models (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      brand_name TEXT,
      category_name TEXT,
      hsn_code TEXT DEFAULT '87120010',
      is_e_cycle INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS cycle_variants (
      id TEXT PRIMARY KEY,
      model_id TEXT,
      sku TEXT,
      size TEXT,
      color TEXT,
      mrp REAL DEFAULT 0,
      default_gst_rate REAL DEFAULT 12,
      bulk_qty INTEGER DEFAULT 0,
      model_name TEXT,
      brand_name TEXT
    );

    CREATE TABLE IF NOT EXISTS cycle_units (
      id TEXT PRIMARY KEY,
      variant_id TEXT,
      frame_number TEXT UNIQUE NOT NULL,
      qr_payload TEXT,
      battery_no TEXT,
      charger_no TEXT,
      motor_no TEXT,
      mrp REAL DEFAULT 0,
      selling_price REAL DEFAULT 0,
      purchase_price REAL,
      landing_cost REAL,
      status TEXT DEFAULT 'AVAILABLE',
      model_name TEXT,
      brand_name TEXT,
      size TEXT,
      color TEXT,
      sku TEXT,
      hsn_code TEXT DEFAULT '87120010',
      gst_rate REAL DEFAULT 12,
      is_e_cycle INTEGER DEFAULT 0,
      sold_invoice_no TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      customer_code TEXT,
      name TEXT NOT NULL,
      phone TEXT,
      whatsapp_no TEXT,
      city TEXT,
      current_balance REAL DEFAULT 0,
      credit_limit REAL DEFAULT 0,
      is_walkin INTEGER DEFAULT 0,
      ageing_days INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sales_invoices (
      id TEXT PRIMARY KEY,
      invoice_no TEXT NOT NULL,
      local_ref_no TEXT,
      invoice_date TEXT,
      invoice_type TEXT DEFAULT 'RETAIL',
      billing_mode TEXT DEFAULT 'GST',
      grand_total REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      balance_amount REAL DEFAULT 0,
      payment_status TEXT DEFAULT 'PAID',
      status TEXT DEFAULT 'CONFIRMED',
      customer_name TEXT,
      created_by TEXT,
      staff_name TEXT,
      is_offline_draft INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS pending_sync (
      id TEXT PRIMARY KEY,
      client_tx_id TEXT UNIQUE NOT NULL,
      tx_type TEXT NOT NULL,
      local_ref_no TEXT,
      payload_json TEXT NOT NULL,
      status TEXT DEFAULT 'PENDING',
      retry_count INTEGER DEFAULT 0,
      last_error TEXT,
      server_ref_no TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS suppliers_cache (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      state TEXT,
      credit_days INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS conflicts_cache (
      id TEXT PRIMARY KEY,
      client_tx_id TEXT,
      tx_type TEXT,
      frame_number TEXT,
      local_ref_no TEXT,
      reason TEXT,
      status TEXT DEFAULT 'OPEN',
      created_at TEXT
    );
  `);
}

export async function getMeta(key) {
  const db = await getDb();
  const row = await db.getFirstAsync(`SELECT value FROM sync_meta WHERE key = ?`, [key]);
  return row?.value || null;
}

export async function setMeta(key, value) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sync_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value == null ? null : String(value)]
  );
}

export async function upsertSyncPullData(data, isOwner) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const m of data.cycle_models || []) {
      await db.runAsync(
        `INSERT INTO cycle_models (id, name, brand_name, category_name, hsn_code, is_e_cycle)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, brand_name=excluded.brand_name, category_name=excluded.category_name,
           hsn_code=excluded.hsn_code, is_e_cycle=excluded.is_e_cycle`,
        [m.id, m.name, m.brand_name || '', m.category_name || '', m.hsn_code || '87120010', m.is_e_cycle ? 1 : 0]
      );
    }

    for (const v of data.cycle_variants || []) {
      await db.runAsync(
        `INSERT INTO cycle_variants (id, model_id, sku, size, color, mrp, default_gst_rate, bulk_qty, model_name, brand_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           sku=excluded.sku, size=excluded.size, color=excluded.color, mrp=excluded.mrp,
           default_gst_rate=excluded.default_gst_rate, bulk_qty=excluded.bulk_qty,
           model_name=excluded.model_name, brand_name=excluded.brand_name`,
        [
          v.id,
          v.model_id || '',
          v.sku || '',
          v.size || '',
          v.color || '',
          Number(v.mrp || 0),
          Number(v.default_gst_rate || 12),
          Number(v.bulk_qty || 0),
          v.model_name || '',
          v.brand_name || '',
        ]
      );
    }

    for (const u of data.cycle_units || []) {
      await db.runAsync(
        `INSERT INTO cycle_units (
           id, variant_id, frame_number, qr_payload, battery_no, charger_no, motor_no,
           mrp, selling_price, purchase_price, landing_cost, status,
           model_name, brand_name, size, color, sku, hsn_code, gst_rate, is_e_cycle, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           frame_number=excluded.frame_number, qr_payload=excluded.qr_payload,
           battery_no=excluded.battery_no, charger_no=excluded.charger_no, motor_no=excluded.motor_no,
           mrp=excluded.mrp, selling_price=excluded.selling_price,
           purchase_price=excluded.purchase_price, landing_cost=excluded.landing_cost,
           status=excluded.status, model_name=excluded.model_name, brand_name=excluded.brand_name,
           size=excluded.size, color=excluded.color, sku=excluded.sku, hsn_code=excluded.hsn_code,
           gst_rate=excluded.gst_rate, is_e_cycle=excluded.is_e_cycle, updated_at=excluded.updated_at`,
        [
          u.id,
          u.variant_id || '',
          u.frame_number,
          u.qr_payload || '',
          u.battery_no || null,
          u.charger_no || null,
          u.motor_no || null,
          Number(u.mrp || 0),
          Number(u.selling_price || 0),
          isOwner && u.purchase_price != null ? Number(u.purchase_price) : null,
          isOwner && u.landing_cost != null ? Number(u.landing_cost) : null,
          u.status || 'AVAILABLE',
          u.model_name || '',
          u.brand_name || '',
          u.size || '',
          u.color || '',
          u.sku || '',
          u.hsn_code || '87120010',
          Number(u.gst_rate || 12),
          u.is_e_cycle ? 1 : 0,
          u.updated_at || new Date().toISOString(),
        ]
      );
    }

    for (const c of data.customers || []) {
      await db.runAsync(
        `INSERT INTO customers (id, customer_code, name, phone, whatsapp_no, city, current_balance, credit_limit, is_walkin, ageing_days)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           customer_code=excluded.customer_code, name=excluded.name, phone=excluded.phone,
           whatsapp_no=excluded.whatsapp_no, city=excluded.city,
           current_balance=excluded.current_balance, credit_limit=excluded.credit_limit,
           is_walkin=excluded.is_walkin, ageing_days=excluded.ageing_days`,
        [
          c.id,
          c.customer_code || '',
          c.name || 'Customer',
          c.phone || '',
          c.whatsapp_no || c.phone || '',
          c.city || '',
          Number(c.current_balance || 0),
          Number(c.credit_limit || 0),
          c.is_walkin ? 1 : 0,
          Number(c.ageing_days || 0),
        ]
      );
    }

    for (const inv of data.recent_invoices || []) {
      await db.runAsync(
        `INSERT INTO sales_invoices (
           id, invoice_no, invoice_date, invoice_type, billing_mode,
           grand_total, paid_amount, balance_amount, payment_status, status,
           customer_name, created_by, staff_name, is_offline_draft
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET
           invoice_no=excluded.invoice_no, grand_total=excluded.grand_total,
           paid_amount=excluded.paid_amount, balance_amount=excluded.balance_amount,
           payment_status=excluded.payment_status, status=excluded.status,
           customer_name=excluded.customer_name, staff_name=excluded.staff_name,
           is_offline_draft=0`,
        [
          inv.id,
          inv.invoice_no,
          inv.invoice_date,
          inv.invoice_type || 'RETAIL',
          inv.billing_mode || 'GST',
          Number(inv.grand_total || 0),
          Number(inv.paid_amount || 0),
          Number(inv.balance_amount || 0),
          inv.payment_status || 'PAID',
          inv.status || 'CONFIRMED',
          inv.customer_name || 'Walk-in',
          inv.created_by || '',
          inv.staff_name || '',
        ]
      );
    }

    if (Array.isArray(data.conflicts)) {
      for (const cf of data.conflicts) {
        await db.runAsync(
          `INSERT INTO conflicts_cache (id, client_tx_id, tx_type, frame_number, local_ref_no, reason, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status=excluded.status, reason=excluded.reason`,
          [cf.id, cf.client_tx_id, cf.tx_type, cf.frame_number, cf.local_ref_no, cf.reason, cf.status, cf.created_at]
        );
      }
    }

    if (isOwner && Array.isArray(data.suppliers)) {
      for (const s of data.suppliers) {
        await db.runAsync(
          `INSERT INTO suppliers_cache (id, name, state, credit_days)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name=excluded.name, state=excluded.state, credit_days=excluded.credit_days`,
          [s.id, s.name || 'Supplier', s.state || '', Number(s.credit_days || 0)]
        );
      }
    }

    if (isOwner && data.today_split) {
      await db.runAsync(
        `INSERT INTO sync_meta (key, value) VALUES ('today_cash', ?), ('today_upi', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [String(Number(data.today_split.cash || 0)), String(Number(data.today_split.upi || 0))]
      );
    }
  });
}

function sanitizeUnitRow(row, isOwner) {
  if (!row) return null;
  if (isOwner) return row;
  const { purchase_price, landing_cost, ...safe } = row;
  return safe;
}

export async function findUnitByFrameLocal(rawInput, isOwner = false) {
  const db = await getDb();
  const frameNo = extractFrameNumber(rawInput);
  if (!frameNo) return null;

  const exact = await db.getFirstAsync(
    `SELECT * FROM cycle_units WHERE LOWER(frame_number) = LOWER(?) OR LOWER(qr_payload) = LOWER(?) LIMIT 1`,
    [frameNo, String(rawInput || '').trim()]
  );
  if (exact) return sanitizeUnitRow(exact, isOwner);

  // Fallback for last 4-5 digits search
  if (frameNo.length >= 4) {
    const partial = await db.getFirstAsync(
      `SELECT * FROM cycle_units WHERE LOWER(frame_number) LIKE LOWER(?) ORDER BY updated_at DESC LIMIT 1`,
      [`%${frameNo}`]
    );
    if (partial) return sanitizeUnitRow(partial, isOwner);
  }
  return null;
}

export async function listCachedUnits({ search = '', statusFilter = 'ALL', isOwner = false } = {}) {
  const db = await getDb();
  const q = `%${String(search || '').trim()}%`;
  let sql = `SELECT * FROM cycle_units WHERE (frame_number LIKE ? OR model_name LIKE ? OR brand_name LIKE ?)`;
  const params = [q, q, q];
  if (statusFilter === 'AVAILABLE') {
    sql += ` AND status IN ('AVAILABLE', 'IN_STOCK')`;
  } else if (statusFilter === 'SOLD') {
    sql += ` AND status IN ('SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE')`;
  }
  sql += ` ORDER BY updated_at DESC LIMIT 200`;
  const rows = await db.getAllAsync(sql, params);
  return rows.map((r) => sanitizeUnitRow(r, isOwner));
}

export async function reserveLocalUnit(frameNumber) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE cycle_units SET status = 'RESERVED', updated_at = ? WHERE LOWER(frame_number) = LOWER(?)`,
    [new Date().toISOString(), frameNumber]
  );
}

export async function listCachedCustomers(search = '') {
  const db = await getDb();
  const q = `%${String(search || '').trim()}%`;
  return db.getAllAsync(
    `SELECT * FROM customers
     WHERE name LIKE ? OR phone LIKE ? OR customer_code LIKE ?
     ORDER BY current_balance DESC, name ASC LIMIT 200`,
    [q, q, q]
  );
}

export async function applyLocalCustomerPayment(customerId, amount) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE customers SET current_balance = MAX(0, current_balance - ?) WHERE id = ?`,
    [Number(amount || 0), customerId]
  );
}

export async function listCachedVariants() {
  const db = await getDb();
  return db.getAllAsync(`SELECT * FROM cycle_variants ORDER BY model_name ASC LIMIT 300`);
}

export async function listCachedSuppliers() {
  const db = await getDb();
  return db.getAllAsync(`SELECT * FROM suppliers_cache ORDER BY name ASC LIMIT 200`);
}

export async function listCachedInvoices({ createdBy = null, limit = 100 } = {}) {
  const db = await getDb();
  if (createdBy) {
    return db.getAllAsync(
      `SELECT * FROM sales_invoices WHERE created_by = ? ORDER BY invoice_date DESC LIMIT ?`,
      [createdBy, limit]
    );
  }
  return db.getAllAsync(`SELECT * FROM sales_invoices ORDER BY invoice_date DESC LIMIT ?`, [limit]);
}

export async function saveLocalDraftInvoice(draft) {
  const db = await getDb();
  await db.runAsync(
    `INSERT INTO sales_invoices (
       id, invoice_no, local_ref_no, invoice_date, invoice_type, billing_mode,
       grand_total, paid_amount, balance_amount, payment_status, status,
       customer_name, created_by, staff_name, is_offline_draft
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', ?, ?, ?, 1)`,
    [
      draft.id,
      draft.local_ref_no,
      draft.local_ref_no,
      draft.invoice_date || new Date().toISOString(),
      draft.invoice_type || 'RETAIL',
      draft.billing_mode || 'GST',
      Number(draft.grand_total || 0),
      Number(draft.paid_amount || 0),
      Number(draft.balance_amount || 0),
      Number(draft.balance_amount || 0) <= 0 ? 'PAID' : Number(draft.paid_amount || 0) > 0 ? 'PARTIAL' : 'UNPAID',
      draft.customer_name || 'Walk-in',
      draft.created_by || '',
      draft.staff_name || '',
    ]
  );
}

export async function updateLocalDraftToServerInvoice(localRefNo, serverInvoice) {
  const db = await getDb();
  if (!localRefNo || !serverInvoice?.invoice_no) return;
  await db.runAsync(
    `UPDATE sales_invoices
     SET invoice_no = ?, is_offline_draft = 0, status = COALESCE(?, status)
     WHERE local_ref_no = ? OR invoice_no = ?`,
    [serverInvoice.invoice_no, serverInvoice.status || 'CONFIRMED', localRefNo, localRefNo]
  );
}
