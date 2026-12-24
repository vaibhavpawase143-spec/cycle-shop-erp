const { loadAppEnv } = require('../src/config/env');
loadAppEnv();

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');

const pool = require('../src/db/pool');
const { runAutoMigrations } = require('../src/db/autoMigrate');
const { authenticateJwt } = require('../src/middleware/authRls');
const { JWT_SECRET } = require('../src/utils/jwtConfig');
const sparePartsRoutes = require('../src/routes/spareParts.routes');

let server;
let baseUrl;
const createdOwnerIds = [];
const createdShopIds = [];

async function reqJson(method, path, token, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function createTempShopWithInvoice(suffix, invoiceDaysAgo = 2) {
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const empRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)<>'OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [`Ret Owner ${suffix}`, `ret-owner-${suffix}@example.com`, `93000000${suffix.slice(0, 2)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ownerId, `Ret Shop ${suffix}`, `TMP-RET-${suffix}`, `93000000${suffix.slice(0, 2)}`, `ret-${suffix}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  await pool.query(
    "INSERT INTO shop_settings (shop_id, return_window_days) VALUES ($1, 7) ON CONFLICT (shop_id) DO UPDATE SET return_window_days = 7",
    [shopId]
  );

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner','owner_ret',$4,'9300000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `ret-owner-${suffix}@example.com`]
    )
  ).rows[0].id;
  const empUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Staff','staff_ret',$4,'9300000002','x') RETURNING id",
      [shopId, ownerId, empRole, `ret-staff-${suffix}@example.com`]
    )
  ).rows[0].id;

  const firmId = (
    await pool.query(
      "INSERT INTO firms (owner_id, legal_name, gst_registration_type, state, state_code, address) VALUES ($1,'Ret Firm','NON_GST','Maharashtra','27','Pune') RETURNING id",
      [ownerId]
    )
  ).rows[0].id;

  const custId = (
    await pool.query(
      "INSERT INTO customers (shop_id, firm_id, name, full_name, phone, mobile) VALUES ($1,$2,'Ramesh','Ramesh','9876543210','9876543210') RETURNING id",
      [shopId, firmId]
    )
  ).rows[0].id;

  const invDate = new Date(Date.now() - invoiceDaysAgo * 86400000).toISOString().slice(0, 10);
  const invId = (
    await pool.query(
      "INSERT INTO sales_invoices (shop_id, firm_id, customer_id, invoice_number, invoice_no, invoice_date, invoice_type, billing_mode, grand_total, created_by) VALUES ($1,$2,$3,$4,$4,$5,'RETAIL','NON_GST',200,$6) RETURNING id",
      [shopId, firmId, custId, `INV-${suffix}`, invDate, ownerUserId]
    )
  ).rows[0].id;

  return {
    shopId,
    invId,
    ownerToken: jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, role: 'OWNER' }, JWT_SECRET),
    empToken: jwt.sign({ user_id: empUserId, owner_id: ownerId, shop_id: shopId, role: 'EMPLOYEE' }, JWT_SECRET),
  };
}

test.before(async () => {
  await runAutoMigrations();
  const app = express();
  app.use(express.json());
  app.use('/api/spare-parts', authenticateJwt, sparePartsRoutes);
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
});

test.after(async () => {
  for (const sid of createdShopIds) {
    await pool.query('DELETE FROM spare_part_return_items WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM spare_part_returns WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM spare_part_movements WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM spare_parts WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM sales_invoices WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM customers WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM shop_settings WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM users WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM shops WHERE id = $1', [sid]);
  }
  for (const oid of createdOwnerIds) {
    await pool.query('DELETE FROM firms WHERE owner_id = $1', [oid]);
    await pool.query('DELETE FROM owners WHERE id = $1', [oid]);
  }
  if (server) server.close();
  await pool.end();
});

test('Positive: return within 7-day window + RESTOCK updates stock once, idempotent replay, expired return with OWNER override', async () => {
  const shop = await createTempShopWithInvoice('11A', 2);
  const partRes = await reqJson('POST', '/api/spare-parts', shop.ownerToken, {
    sku: 'SP-BRAKE-01',
    name: 'Disc Brake Pad',
    unit_code: 'PC',
    purchase_price: 80,
    selling_price: 150,
    stock_qty: 5,
  });
  const partId = partRes.data.item.id;

  const idempKey = `ret-${crypto.randomUUID()}`;
  const r1 = await reqJson('POST', '/api/spare-parts/returns', shop.empToken, {
    original_invoice_id: shop.invId,
    reason: 'Unused item returned',
    idempotency_key: idempKey,
    items: [{ spare_part_id: partId, qty: 2, disposition: 'RESTOCK', refund_amount: 300 }],
  });
  assert.equal(r1.status, 201);
  assert.equal(r1.data.idempotent_replay, false);

  const replay = await reqJson('POST', '/api/spare-parts/returns', shop.empToken, {
    original_invoice_id: shop.invId,
    reason: 'Unused item returned',
    idempotency_key: idempKey,
    items: [{ spare_part_id: partId, qty: 2, disposition: 'RESTOCK', refund_amount: 300 }],
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.idempotent_replay, true);

  const stockAfter = await reqJson('GET', '/api/spare-parts', shop.empToken);
  assert.equal(stockAfter.data.items[0].stock_qty, 7);
  assert.equal('purchase_price' in stockAfter.data.items[0], false);

  const oldShop = await createTempShopWithInvoice('22B', 12);
  const oldPart = (await reqJson('POST', '/api/spare-parts', oldShop.ownerToken, {
    sku: 'SP-SEAT-01',
    name: 'Gel Seat',
    unit_code: 'PC',
    stock_qty: 3,
  })).data.item.id;

  const overrideRes = await reqJson('POST', '/api/spare-parts/returns', oldShop.ownerToken, {
    original_invoice_id: oldShop.invId,
    reason: 'Customer exchange',
    idempotency_key: `ret-ovr-${crypto.randomUUID()}`,
    override_by_owner: true,
    override_reason: 'VIP customer approved by owner',
    items: [{ spare_part_id: oldPart, qty: 1, disposition: 'DAMAGED', refund_amount: 0 }],
  });
  assert.equal(overrideRes.status, 201);
  assert.equal(overrideRes.data.sales_return.override_by_owner, true);

  const damagedStock = await reqJson('GET', '/api/spare-parts', oldShop.ownerToken);
  assert.equal(damagedStock.data.items[0].stock_qty, 3);
});

test('Negative: expired return without OWNER override 403, invalid disposition 400, cross-shop blocked', async () => {
  const shopA = await createTempShopWithInvoice('33C', 10);
  const shopB = await createTempShopWithInvoice('44D', 1);
  const partA = (await reqJson('POST', '/api/spare-parts', shopA.ownerToken, {
    sku: 'SP-MIR-01',
    name: 'Side Mirror',
    unit_code: 'PC',
    stock_qty: 4,
  })).data.item.id;

  const expiredStaff = await reqJson('POST', '/api/spare-parts/returns', shopA.empToken, {
    original_invoice_id: shopA.invId,
    reason: 'Late return',
    idempotency_key: `ret-exp-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 1, disposition: 'RESTOCK' }],
  });
  assert.equal(expiredStaff.status, 403);

  const badDisp = await reqJson('POST', '/api/spare-parts/returns', shopA.ownerToken, {
    original_invoice_id: shopA.invId,
    reason: 'Bad disp',
    idempotency_key: `ret-bad-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 1, disposition: 'FREEBIE' }],
  });
  assert.equal(badDisp.status, 400);

  const crossShop = await reqJson('POST', '/api/spare-parts/returns', shopB.ownerToken, {
    original_invoice_id: shopA.invId,
    reason: 'Cross shop',
    idempotency_key: `ret-x-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 1, disposition: 'RESTOCK' }],
  });
  assert.equal(crossShop.status, 404);
});
