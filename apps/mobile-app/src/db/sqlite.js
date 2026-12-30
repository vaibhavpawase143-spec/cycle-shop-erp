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
      default_gst_rate REAL DEFAULT 5,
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
      gst_rate REAL DEFAULT 5,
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
      subtotal REAL DEFAULT 0,
      discount_amount REAL DEFAULT 0,
      additional_charges REAL DEFAULT 0,
      taxable_amount REAL DEFAULT 0,
      cgst_amount REAL DEFAULT 0,
      sgst_amount REAL DEFAULT 0,
      igst_amount REAL DEFAULT 0,
      round_off REAL DEFAULT 0,
      terms_snapshot TEXT,
      delivery_note TEXT,
      grand_total REAL DEFAULT 0,
      paid_amount REAL DEFAULT 0,
      balance_amount REAL DEFAULT 0,
      payment_status TEXT DEFAULT 'PAID',
      status TEXT DEFAULT 'CONFIRMED',
      customer_name TEXT,
      customer_id TEXT,
      customer_phone TEXT,
      customer_address TEXT,
      customer_city TEXT,
      customer_state TEXT,
      customer_state_code TEXT,
      customer_gstin TEXT,
      customer_current_balance REAL DEFAULT 0,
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

    CREATE TABLE IF NOT EXISTS sales_items_cache (
      id TEXT PRIMARY KEY,
      invoice_id TEXT,
      cycle_unit_id TEXT,
      variant_id TEXT,
      frame_number TEXT,
      hsn_code TEXT DEFAULT '87120010',
      e_cycle_serials_json TEXT,
      mrp REAL DEFAULT 0,
      size TEXT,
      color TEXT,
      sku TEXT,
      qty INTEGER DEFAULT 1,
      selling_price REAL DEFAULT 0,
      discount_amount REAL DEFAULT 0,
      gst_rate REAL DEFAULT 0,
      gst_amount REAL DEFAULT 0,
      line_total REAL DEFAULT 0,
      cost_price REAL DEFAULT 0,
      model_name TEXT,
      brand_name TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS accounts_cache (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      account_type TEXT DEFAULT 'CASH',
      opening_balance REAL DEFAULT 0,
      current_balance REAL DEFAULT 0,
      bank_name TEXT,
      upi_id TEXT,
      is_default INTEGER DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS payments_cache (
      id TEXT PRIMARY KEY,
      payment_no TEXT,
      payment_date TEXT,
      payment_type TEXT DEFAULT 'RECEIPT',
      payment_mode TEXT DEFAULT 'CASH',
      party_type TEXT DEFAULT 'CUSTOMER',
      customer_id TEXT,
      supplier_id TEXT,
      sales_invoice_id TEXT,
      account_id TEXT,
      amount REAL DEFAULT 0,
      notes TEXT,
      party_name TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS ledger_entries_cache (
      id TEXT PRIMARY KEY,
      account_id TEXT,
      account_name TEXT,
      account_type TEXT,
      entry_date TEXT,
      reference_type TEXT,
      reference_id TEXT,
      party_type TEXT,
      party_id TEXT,
      party_name TEXT,
      debit_amount REAL DEFAULT 0,
      credit_amount REAL DEFAULT 0,
      balance_after REAL DEFAULT 0,
      description TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS expenses_cache (
      id TEXT PRIMARY KEY,
      account_id TEXT,
      expense_date TEXT,
      category TEXT,
      payment_mode TEXT,
      amount REAL DEFAULT 0,
      description TEXT,
      invoice_ref TEXT,
      updated_at TEXT
    );
  `);

  // Safe schema upgrades for existing installed phones
  const migrations = [
    `ALTER TABLE sales_invoices ADD COLUMN customer_id TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_phone TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN subtotal REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN discount_amount REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN additional_charges REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN taxable_amount REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN cgst_amount REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN sgst_amount REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN igst_amount REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN round_off REAL DEFAULT 0`,
    `ALTER TABLE sales_invoices ADD COLUMN terms_snapshot TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN delivery_note TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_address TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_city TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_state TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_state_code TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_gstin TEXT`,
    `ALTER TABLE sales_invoices ADD COLUMN customer_current_balance REAL DEFAULT 0`,
    `ALTER TABLE sales_items_cache ADD COLUMN hsn_code TEXT DEFAULT '87120010'`,
    `ALTER TABLE sales_items_cache ADD COLUMN e_cycle_serials_json TEXT`,
    `ALTER TABLE sales_items_cache ADD COLUMN mrp REAL DEFAULT 0`,
    `ALTER TABLE sales_items_cache ADD COLUMN size TEXT`,
    `ALTER TABLE sales_items_cache ADD COLUMN color TEXT`,
    `ALTER TABLE sales_items_cache ADD COLUMN sku TEXT`,
  ];
  for (const stmt of migrations) {
    try {
      await db.execAsync(stmt);
    } catch {
      // column already exists
    }
  }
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

function toSafeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function toSafeGstRate(val, fallback = 5) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function toSafeStr(val, fallback = '') {
  if (val == null) return fallback;
  return String(val);
}

export async function getCachedCounts() {
  const db = await getDb();
  const [u, v, m, c, i, si, ac, py, le, ex] = await Promise.all([
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM cycle_units`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM cycle_variants`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM cycle_models`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM customers`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM sales_invoices`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM sales_items_cache`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM accounts_cache`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM payments_cache`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM ledger_entries_cache`),
    db.getFirstAsync(`SELECT COUNT(*) AS cnt FROM expenses_cache`),
  ]);
  return {
    units: toSafeNum(u?.cnt, 0),
    variants: toSafeNum(v?.cnt, 0),
    models: toSafeNum(m?.cnt, 0),
    customers: toSafeNum(c?.cnt, 0),
    invoices: toSafeNum(i?.cnt, 0),
    salesItems: toSafeNum(si?.cnt, 0),
    accounts: toSafeNum(ac?.cnt, 0),
    payments: toSafeNum(py?.cnt, 0),
    ledgerEntries: toSafeNum(le?.cnt, 0),
    expenses: toSafeNum(ex?.cnt, 0),
  };
}

export async function clearShopCache() {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync(`DELETE FROM cycle_units`);
    await db.runAsync(`DELETE FROM cycle_variants`);
    await db.runAsync(`DELETE FROM cycle_models`);
    await db.runAsync(`DELETE FROM customers`);
    await db.runAsync(`DELETE FROM sales_invoices`);
    await db.runAsync(`DELETE FROM sales_items_cache`);
    await db.runAsync(`DELETE FROM accounts_cache`);
    await db.runAsync(`DELETE FROM payments_cache`);
    await db.runAsync(`DELETE FROM ledger_entries_cache`);
    await db.runAsync(`DELETE FROM expenses_cache`);
    await db.runAsync(`DELETE FROM suppliers_cache`);
    await db.runAsync(`DELETE FROM conflicts_cache`);
    await db.runAsync(
      `DELETE FROM sync_meta WHERE key IN ('last_synced_at', 'last_synced_shop_id', 'last_sync_error', 'today_cash', 'today_upi', 'today_bank', 'invoice_templates_json')`
    );
  });
}

export async function upsertSyncPullData(data, isOwner) {
  const db = await getDb();
  const skipped = [];
  await db.withTransactionAsync(async () => {
    for (const m of data.cycle_models || []) {
      if (!m?.id) continue;
      await db.runAsync(
        `INSERT INTO cycle_models (id, name, brand_name, category_name, hsn_code, is_e_cycle)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name=excluded.name, brand_name=excluded.brand_name, category_name=excluded.category_name,
           hsn_code=excluded.hsn_code, is_e_cycle=excluded.is_e_cycle`,
        [
          toSafeStr(m.id),
          toSafeStr(m.name, 'Model'),
          toSafeStr(m.brand_name),
          toSafeStr(m.category_name),
          toSafeStr(m.hsn_code, '87120010'),
          m.is_e_cycle ? 1 : 0,
        ]
      );
    }

    for (const v of data.cycle_variants || []) {
      if (!v?.id) continue;
      await db.runAsync(
        `INSERT INTO cycle_variants (id, model_id, sku, size, color, mrp, default_gst_rate, bulk_qty, model_name, brand_name)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           sku=excluded.sku, size=excluded.size, color=excluded.color, mrp=excluded.mrp,
           default_gst_rate=excluded.default_gst_rate, bulk_qty=excluded.bulk_qty,
           model_name=excluded.model_name, brand_name=excluded.brand_name`,
        [
          toSafeStr(v.id),
          toSafeStr(v.model_id),
          toSafeStr(v.sku),
          toSafeStr(v.size),
          toSafeStr(v.color),
          toSafeNum(v.mrp, 0),
          toSafeGstRate(v.default_gst_rate, 5),
          toSafeNum(v.bulk_qty, 0),
          toSafeStr(v.model_name),
          toSafeStr(v.brand_name),
        ]
      );
    }

    for (const u of data.cycle_units || []) {
      const unitId = toSafeStr(u?.id).trim();
      const frameNo = toSafeStr(u?.frame_number).trim();
      if (!unitId || !frameNo) {
        skipped.push(`unit missing id/frame_number`);
        continue;
      }
      // Guard against UNIQUE(frame_number) collision when server recreated a frame under a new UUID
      await db.runAsync(
        `DELETE FROM cycle_units WHERE LOWER(frame_number) = LOWER(?) AND id <> ?`,
        [frameNo, unitId]
      );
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
          unitId,
          toSafeStr(u.variant_id),
          frameNo,
          toSafeStr(u.qr_payload),
          u.battery_no ? toSafeStr(u.battery_no) : null,
          u.charger_no ? toSafeStr(u.charger_no) : null,
          u.motor_no ? toSafeStr(u.motor_no) : null,
          toSafeNum(u.mrp, 0),
          toSafeNum(u.selling_price, 0),
          isOwner && u.purchase_price != null ? toSafeNum(u.purchase_price, 0) : null,
          isOwner && u.landing_cost != null ? toSafeNum(u.landing_cost, 0) : null,
          toSafeStr(u.status, 'AVAILABLE'),
          toSafeStr(u.model_name),
          toSafeStr(u.brand_name),
          toSafeStr(u.size),
          toSafeStr(u.color),
          toSafeStr(u.sku),
          toSafeStr(u.hsn_code, '87120010'),
          toSafeGstRate(u.gst_rate, 5),
          u.is_e_cycle ? 1 : 0,
          u.updated_at ? toSafeStr(u.updated_at) : new Date().toISOString(),
        ]
      );
    }

    for (const c of data.customers || []) {
      if (!c?.id) continue;
      await db.runAsync(
        `INSERT INTO customers (id, customer_code, name, phone, whatsapp_no, city, current_balance, credit_limit, is_walkin, ageing_days)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           customer_code=excluded.customer_code, name=excluded.name, phone=excluded.phone,
           whatsapp_no=excluded.whatsapp_no, city=excluded.city,
           current_balance=excluded.current_balance, credit_limit=excluded.credit_limit,
           is_walkin=excluded.is_walkin, ageing_days=excluded.ageing_days`,
        [
          toSafeStr(c.id),
          toSafeStr(c.customer_code),
          toSafeStr(c.name, 'Customer'),
          toSafeStr(c.phone),
          toSafeStr(c.whatsapp_no || c.phone),
          toSafeStr(c.city),
          toSafeNum(c.current_balance, 0),
          toSafeNum(c.credit_limit, 0),
          c.is_walkin ? 1 : 0,
          toSafeNum(c.ageing_days, 0),
        ]
      );
    }

    for (const inv of data.recent_invoices || []) {
      if (!inv?.id || !inv?.invoice_no) continue;
      const deliveryNote =
        inv.delivery_details_json && typeof inv.delivery_details_json === 'object'
          ? toSafeStr(inv.delivery_details_json.note)
          : '';
      await db.runAsync(
        `INSERT INTO sales_invoices (
           id, invoice_no, invoice_date, invoice_type, billing_mode,
           subtotal, discount_amount, additional_charges, taxable_amount,
           cgst_amount, sgst_amount, igst_amount, round_off, terms_snapshot, delivery_note,
           grand_total, paid_amount, balance_amount, payment_status, status,
           customer_name, customer_id, customer_phone, customer_address, customer_city,
           customer_state, customer_state_code, customer_gstin, customer_current_balance,
           created_by, staff_name, is_offline_draft
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
         ON CONFLICT(id) DO UPDATE SET
           invoice_no=excluded.invoice_no, subtotal=excluded.subtotal,
           discount_amount=excluded.discount_amount, additional_charges=excluded.additional_charges,
           taxable_amount=excluded.taxable_amount, cgst_amount=excluded.cgst_amount,
           sgst_amount=excluded.sgst_amount, igst_amount=excluded.igst_amount,
           round_off=excluded.round_off, terms_snapshot=excluded.terms_snapshot,
           delivery_note=excluded.delivery_note, grand_total=excluded.grand_total,
           paid_amount=excluded.paid_amount, balance_amount=excluded.balance_amount,
           payment_status=excluded.payment_status, status=excluded.status,
           customer_name=excluded.customer_name, customer_id=excluded.customer_id,
           customer_phone=excluded.customer_phone, customer_address=excluded.customer_address,
           customer_city=excluded.customer_city, customer_state=excluded.customer_state,
           customer_state_code=excluded.customer_state_code, customer_gstin=excluded.customer_gstin,
           customer_current_balance=excluded.customer_current_balance,
           staff_name=excluded.staff_name, is_offline_draft=0`,
        [
          toSafeStr(inv.id),
          toSafeStr(inv.invoice_no),
          inv.invoice_date ? toSafeStr(inv.invoice_date) : new Date().toISOString(),
          toSafeStr(inv.invoice_type, 'RETAIL'),
          toSafeStr(inv.billing_mode, 'GST'),
          toSafeNum(inv.subtotal, 0),
          toSafeNum(inv.discount_amount, 0),
          toSafeNum(inv.additional_charges, 0),
          toSafeNum(inv.taxable_amount, 0),
          toSafeNum(inv.cgst_amount, 0),
          toSafeNum(inv.sgst_amount, 0),
          toSafeNum(inv.igst_amount, 0),
          toSafeNum(inv.round_off, 0),
          toSafeStr(inv.terms_snapshot),
          deliveryNote,
          toSafeNum(inv.grand_total, 0),
          toSafeNum(inv.paid_amount, 0),
          toSafeNum(inv.balance_amount, 0),
          toSafeStr(inv.payment_status, 'PAID'),
          toSafeStr(inv.status, 'CONFIRMED'),
          toSafeStr(inv.customer_name, 'Walk-in'),
          toSafeStr(inv.customer_id),
          toSafeStr(inv.customer_phone),
          toSafeStr(inv.customer_address),
          toSafeStr(inv.customer_city),
          toSafeStr(inv.customer_state),
          toSafeStr(inv.customer_state_code),
          toSafeStr(inv.customer_gstin),
          toSafeNum(inv.customer_current_balance, 0),
          toSafeStr(inv.created_by),
          toSafeStr(inv.staff_name),
        ]
      );
    }

    if (isOwner && Array.isArray(data.conflicts)) {
      const openIds = data.conflicts.map((cf) => cf?.id).filter(Boolean).map((id) => toSafeStr(id));
      if (openIds.length === 0) {
        await db.runAsync(`UPDATE conflicts_cache SET status = 'RESOLVED' WHERE status = 'OPEN'`);
      } else {
        const placeholders = openIds.map(() => '?').join(',');
        await db.runAsync(
          `UPDATE conflicts_cache SET status = 'RESOLVED' WHERE status = 'OPEN' AND id NOT IN (${placeholders})`,
          openIds
        );
      }
      for (const cf of data.conflicts) {
        if (!cf?.id) continue;
        await db.runAsync(
          `INSERT INTO conflicts_cache (id, client_tx_id, tx_type, frame_number, local_ref_no, reason, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status=excluded.status, reason=excluded.reason`,
          [
            toSafeStr(cf.id),
            toSafeStr(cf.client_tx_id),
            toSafeStr(cf.tx_type),
            toSafeStr(cf.frame_number),
            toSafeStr(cf.local_ref_no),
            toSafeStr(cf.reason),
            toSafeStr(cf.status, 'OPEN'),
            cf.created_at ? toSafeStr(cf.created_at) : new Date().toISOString(),
          ]
        );
      }
    }

    if (isOwner && Array.isArray(data.suppliers)) {
      for (const s of data.suppliers) {
        if (!s?.id) continue;
        await db.runAsync(
          `INSERT INTO suppliers_cache (id, name, state, credit_days)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name=excluded.name, state=excluded.state, credit_days=excluded.credit_days`,
          [toSafeStr(s.id), toSafeStr(s.name, 'Supplier'), toSafeStr(s.state), toSafeNum(s.credit_days, 0)]
        );
      }
    }

    if (data.shop_profile && typeof data.shop_profile === 'object') {
      await db.runAsync(
        `INSERT INTO sync_meta (key, value) VALUES ('shop_profile_json', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(data.shop_profile)]
      );
    }

    if (Array.isArray(data.invoice_templates)) {
      await db.runAsync(
        `INSERT INTO sync_meta (key, value) VALUES ('invoice_templates_json', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(data.invoice_templates)]
      );
    }

    if (Array.isArray(data.payment_accounts)) {
      await db.runAsync(
        `INSERT INTO sync_meta (key, value) VALUES ('payment_accounts_json', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [JSON.stringify(data.payment_accounts)]
      );
    }

    if (isOwner && data.today_split) {
      await db.runAsync(
        `INSERT INTO sync_meta (key, value) VALUES ('today_cash', ?), ('today_upi', ?), ('today_bank', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [
          String(toSafeNum(data.today_split.cash, 0)),
          String(toSafeNum(data.today_split.upi, 0)),
          String(toSafeNum(data.today_split.bank, 0)),
        ]
      );
    }

    if (isOwner && Array.isArray(data.sales_items)) {
      for (const it of data.sales_items) {
        if (!it?.id) continue;
        const serialsJson =
          it.e_cycle_serials_json && typeof it.e_cycle_serials_json === 'object'
            ? JSON.stringify(it.e_cycle_serials_json)
            : typeof it.e_cycle_serials_json === 'string'
            ? it.e_cycle_serials_json
            : null;
        await db.runAsync(
          `INSERT INTO sales_items_cache (
             id, invoice_id, cycle_unit_id, variant_id, frame_number,
             hsn_code, e_cycle_serials_json, mrp, size, color, sku, qty,
             selling_price, discount_amount, gst_rate, gst_amount, line_total,
             cost_price, model_name, brand_name, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             invoice_id=excluded.invoice_id, frame_number=excluded.frame_number,
             hsn_code=excluded.hsn_code, e_cycle_serials_json=excluded.e_cycle_serials_json,
             mrp=excluded.mrp, size=excluded.size, color=excluded.color, sku=excluded.sku,
             qty=excluded.qty, selling_price=excluded.selling_price,
             discount_amount=excluded.discount_amount, gst_rate=excluded.gst_rate,
             gst_amount=excluded.gst_amount, line_total=excluded.line_total,
             cost_price=excluded.cost_price, model_name=excluded.model_name,
             brand_name=excluded.brand_name, updated_at=excluded.updated_at`,
          [
            toSafeStr(it.id),
            toSafeStr(it.invoice_id),
            toSafeStr(it.cycle_unit_id),
            toSafeStr(it.variant_id),
            toSafeStr(it.frame_number),
            toSafeStr(it.hsn_code, '87120010'),
            serialsJson,
            toSafeNum(it.mrp, 0),
            toSafeStr(it.size),
            toSafeStr(it.color),
            toSafeStr(it.sku),
            toSafeNum(it.qty, 1),
            toSafeNum(it.selling_price, 0),
            toSafeNum(it.discount_amount, 0),
            toSafeNum(it.gst_rate, 0),
            toSafeNum(it.gst_amount, 0),
            toSafeNum(it.line_total, 0),
            toSafeNum(it.cost_price, 0),
            toSafeStr(it.model_name),
            toSafeStr(it.brand_name),
            it.updated_at ? toSafeStr(it.updated_at) : new Date().toISOString(),
          ]
        );
      }
    }

    if (isOwner && Array.isArray(data.accounts)) {
      for (const a of data.accounts) {
        if (!a?.id) continue;
        await db.runAsync(
          `INSERT INTO accounts_cache (id, name, account_type, opening_balance, current_balance, bank_name, upi_id, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             name=excluded.name, account_type=excluded.account_type,
             opening_balance=excluded.opening_balance, current_balance=excluded.current_balance,
             bank_name=excluded.bank_name, upi_id=excluded.upi_id, is_default=excluded.is_default`,
          [
            toSafeStr(a.id),
            toSafeStr(a.name, 'Account'),
            toSafeStr(a.account_type, 'CASH'),
            toSafeNum(a.opening_balance, 0),
            toSafeNum(a.current_balance, 0),
            toSafeStr(a.bank_name),
            toSafeStr(a.upi_id),
            a.is_default ? 1 : 0,
          ]
        );
      }
    }

    if (isOwner && Array.isArray(data.payments)) {
      for (const p of data.payments) {
        if (!p?.id) continue;
        await db.runAsync(
          `INSERT INTO payments_cache (
             id, payment_no, payment_date, payment_type, payment_mode, party_type,
             customer_id, supplier_id, sales_invoice_id, account_id, amount, notes, party_name, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             payment_date=excluded.payment_date, payment_type=excluded.payment_type,
             payment_mode=excluded.payment_mode, party_type=excluded.party_type,
             sales_invoice_id=excluded.sales_invoice_id, amount=excluded.amount,
             notes=excluded.notes, party_name=excluded.party_name, updated_at=excluded.updated_at`,
          [
            toSafeStr(p.id),
            toSafeStr(p.payment_no),
            toSafeStr(p.payment_date),
            toSafeStr(p.payment_type, 'RECEIPT'),
            toSafeStr(p.payment_mode, 'CASH'),
            toSafeStr(p.party_type, 'CUSTOMER'),
            toSafeStr(p.customer_id),
            toSafeStr(p.supplier_id),
            toSafeStr(p.sales_invoice_id),
            toSafeStr(p.account_id),
            toSafeNum(p.amount, 0),
            toSafeStr(p.notes),
            toSafeStr(p.party_name),
            p.updated_at ? toSafeStr(p.updated_at) : new Date().toISOString(),
          ]
        );
      }
    }

    if (isOwner && Array.isArray(data.ledger_entries)) {
      for (const le of data.ledger_entries) {
        if (!le?.id) continue;
        await db.runAsync(
          `INSERT INTO ledger_entries_cache (
             id, account_id, account_name, account_type, entry_date, reference_type, reference_id,
             party_type, party_id, party_name, debit_amount, credit_amount, balance_after, description, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             account_name=excluded.account_name, account_type=excluded.account_type,
             entry_date=excluded.entry_date, reference_type=excluded.reference_type,
             party_type=excluded.party_type, party_name=excluded.party_name,
             debit_amount=excluded.debit_amount, credit_amount=excluded.credit_amount,
             balance_after=excluded.balance_after, description=excluded.description, updated_at=excluded.updated_at`,
          [
            toSafeStr(le.id),
            toSafeStr(le.account_id),
            toSafeStr(le.account_name),
            toSafeStr(le.account_type),
            toSafeStr(le.entry_date),
            toSafeStr(le.reference_type),
            toSafeStr(le.reference_id),
            toSafeStr(le.party_type, 'ACCOUNT'),
            toSafeStr(le.party_id),
            toSafeStr(le.party_name),
            toSafeNum(le.debit_amount, 0),
            toSafeNum(le.credit_amount, 0),
            toSafeNum(le.balance_after, 0),
            toSafeStr(le.description),
            le.updated_at ? toSafeStr(le.updated_at) : new Date().toISOString(),
          ]
        );
      }
    }

    if (isOwner && Array.isArray(data.expenses)) {
      for (const ex of data.expenses) {
        if (!ex?.id) continue;
        await db.runAsync(
          `INSERT INTO expenses_cache (id, account_id, expense_date, category, payment_mode, amount, description, invoice_ref, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             expense_date=excluded.expense_date, category=excluded.category,
             payment_mode=excluded.payment_mode, amount=excluded.amount,
             description=excluded.description, invoice_ref=excluded.invoice_ref, updated_at=excluded.updated_at`,
          [
            toSafeStr(ex.id),
            toSafeStr(ex.account_id),
            toSafeStr(ex.expense_date),
            toSafeStr(ex.category, 'Expense'),
            toSafeStr(ex.payment_mode, 'CASH'),
            toSafeNum(ex.amount, 0),
            toSafeStr(ex.description),
            toSafeStr(ex.invoice_ref),
            ex.updated_at ? toSafeStr(ex.updated_at) : new Date().toISOString(),
          ]
        );
      }
    }
  });
  return { skippedCount: skipped.length, skipped };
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
  } else if (statusFilter === 'DAMAGED') {
    sql += ` AND status IN ('DAMAGED', 'RETURNED', 'REPAIR')`;
  }
  sql += ` ORDER BY updated_at DESC LIMIT 1000`;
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

export async function releaseLocalUnit(frameNumber) {
  if (!frameNumber) return;
  const db = await getDb();
  await db.runAsync(
    `UPDATE cycle_units SET status = 'AVAILABLE', updated_at = ?
     WHERE LOWER(frame_number) = LOWER(?) AND status = 'RESERVED'`,
    [new Date().toISOString(), frameNumber]
  );
}

export async function deleteLocalDraftInvoice(localRefNo) {
  if (!localRefNo) return;
  const db = await getDb();
  await db.runAsync(
    `DELETE FROM sales_invoices WHERE (local_ref_no = ? OR invoice_no = ?) AND is_offline_draft = 1`,
    [localRefNo, localRefNo]
  );
}

export async function updateLocalDraftInvoiceTotals(localRefNo, { grand_total, paid_amount, balance_amount }) {
  if (!localRefNo) return;
  const db = await getDb();
  const status =
    Number(balance_amount || 0) <= 0 ? 'PAID' : Number(paid_amount || 0) > 0 ? 'PARTIAL' : 'UNPAID';
  await db.runAsync(
    `UPDATE sales_invoices
     SET grand_total = ?, paid_amount = ?, balance_amount = ?, payment_status = ?
     WHERE (local_ref_no = ? OR invoice_no = ?) AND is_offline_draft = 1`,
    [
      Number(grand_total || 0),
      Number(paid_amount || 0),
      Number(balance_amount || 0),
      status,
      localRefNo,
      localRefNo,
    ]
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

export async function listCachedInvoices({ createdBy = null, limit = 300 } = {}) {
  const db = await getDb();
  if (createdBy) {
    return db.getAllAsync(
      `SELECT * FROM sales_invoices WHERE created_by = ? ORDER BY invoice_date DESC LIMIT ?`,
      [createdBy, limit]
    );
  }
  return db.getAllAsync(`SELECT * FROM sales_invoices ORDER BY invoice_date DESC LIMIT ?`, [limit]);
}

export async function listCachedSalesItems(invoiceId = null) {
  const db = await getDb();
  if (invoiceId) {
    return db.getAllAsync(`SELECT * FROM sales_items_cache WHERE invoice_id = ?`, [invoiceId]);
  }
  return db.getAllAsync(`SELECT * FROM sales_items_cache ORDER BY updated_at DESC LIMIT 600`);
}

export async function listCachedAccounts() {
  const db = await getDb();
  return db.getAllAsync(`SELECT * FROM accounts_cache ORDER BY is_default DESC, name ASC`);
}

export async function getCachedShopProfile() {
  const raw = await getMeta('shop_profile_json');
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function getCachedInvoiceTemplates() {
  const raw = await getMeta('invoice_templates_json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function getCachedPaymentAccounts() {
  const raw = await getMeta('payment_accounts_json');
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall through
    }
  }
  return listCachedAccounts();
}

export async function listCachedPayments(limit = 500) {
  const db = await getDb();
  return db.getAllAsync(`SELECT * FROM payments_cache ORDER BY payment_date DESC, updated_at DESC LIMIT ?`, [limit]);
}

export async function listCachedLedgerEntries(limit = 500) {
  const db = await getDb();
  return db.getAllAsync(`SELECT * FROM ledger_entries_cache ORDER BY entry_date DESC, updated_at DESC LIMIT ?`, [limit]);
}

export async function listCachedExpenses(limit = 300) {
  const db = await getDb();
  return db.getAllAsync(`SELECT * FROM expenses_cache ORDER BY expense_date DESC, updated_at DESC LIMIT ?`, [limit]);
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
  if (serverInvoice.id) {
    // Remove temporary local UUID draft row so subsequent syncPull (which keys by server id) never creates a duplicate
    await db.runAsync(
      `DELETE FROM sales_invoices WHERE (local_ref_no = ? OR invoice_no = ?) AND id <> ?`,
      [localRefNo, localRefNo, serverInvoice.id]
    );
    await db.runAsync(
      `INSERT INTO sales_invoices (
         id, invoice_no, local_ref_no, invoice_date, invoice_type, billing_mode,
         grand_total, paid_amount, balance_amount, payment_status, status,
         customer_name, created_by, staff_name, is_offline_draft
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
       ON CONFLICT(id) DO UPDATE SET
         invoice_no=excluded.invoice_no, local_ref_no=excluded.local_ref_no,
         grand_total=excluded.grand_total, paid_amount=excluded.paid_amount,
         balance_amount=excluded.balance_amount, payment_status=excluded.payment_status,
         status=excluded.status, is_offline_draft=0`,
      [
        serverInvoice.id,
        serverInvoice.invoice_no,
        localRefNo,
        serverInvoice.invoice_date || new Date().toISOString(),
        serverInvoice.invoice_type || 'RETAIL',
        serverInvoice.billing_mode || 'GST',
        Number(serverInvoice.grand_total || 0),
        Number(serverInvoice.paid_amount || 0),
        Number(serverInvoice.balance_amount || 0),
        serverInvoice.payment_status || 'PAID',
        serverInvoice.status || 'CONFIRMED',
        serverInvoice.customer_name || 'Walk-in',
        serverInvoice.created_by || '',
        serverInvoice.staff_name || '',
      ]
    );
    return;
  }
  await db.runAsync(
    `UPDATE sales_invoices
     SET invoice_no = ?, is_offline_draft = 0, status = COALESCE(?, status)
     WHERE local_ref_no = ? OR invoice_no = ?`,
    [serverInvoice.invoice_no, serverInvoice.status || 'CONFIRMED', localRefNo, localRefNo]
  );
}
