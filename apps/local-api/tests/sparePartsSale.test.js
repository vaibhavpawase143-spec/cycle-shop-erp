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

async function createTempShop(suffix) {
  const uniq = `${suffix}-${Math.random().toString(36).slice(2, 7)}`;
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const empRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)<>'OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [`Sale Owner ${uniq}`, `sale-owner-${uniq}@example.com`, `96${Math.floor(10000000 + Math.random() * 89999999)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ownerId, `Sale Shop ${uniq}`, `TMP-SL-${uniq}`, '9600000001', `sale-${uniq}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const firmId = (
    await pool.query(
      "INSERT INTO firms (owner_id, legal_name, gst_registration_type, state, state_code, address) VALUES ($1,'Sale Firm','NON_GST','Maharashtra','27','Pune') RETURNING id",
      [ownerId]
    )
  ).rows[0].id;

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner','owner_sl',$4,'9600000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `sale-owner-${uniq}@example.com`]
    )
  ).rows[0].id;
  const empUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Staff','staff_sl',$4,'9600000002','x') RETURNING id",
      [shopId, ownerId, empRole, `sale-staff-${uniq}@example.com`]
    )
  ).rows[0].id;

  return {
    shopId,
    firmId,
    ownerToken: jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmId, role: 'OWNER' }, JWT_SECRET),
    empToken: jwt.sign({ user_id: empUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmId, role: 'EMPLOYEE' }, JWT_SECRET),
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
  try {
    for (const sid of createdShopIds) {
      await pool.query('DELETE FROM spare_part_movements WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM spare_parts WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM sales_invoices WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM customers WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM users WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM shops WHERE id = $1', [sid]);
    }
    for (const oid of createdOwnerIds) {
      await pool.query('DELETE FROM firms WHERE owner_id = $1', [oid]);
      await pool.query('DELETE FROM owners WHERE id = $1', [oid]);
    }
  } finally {
    if (server) {
      server.closeAllConnections?.();
      server.close();
    }
    await pool.end();
  }
});

test('Positive: valid 10-digit mobile sale deducts stock once, idempotent retry returns same bill, OWNER sees cost fields', async () => {
  const shop = await createTempShop('11A');
  const partRes = await reqJson('POST', '/api/spare-parts', shop.ownerToken, {
    sku: 'SP-LOCK-01',
    name: 'Cable Lock',
    unit_code: 'PC',
    purchase_price: 110,
    selling_price: 200,
    stock_qty: 6,
  });
  const partId = partRes.data.item.id;

  const idempKey = `sale-${crypto.randomUUID()}`;
  const s1 = await reqJson('POST', '/api/spare-parts/sales', shop.ownerToken, {
    customer_mobile: '9876543210',
    customer_name: 'Suresh Patil',
    idempotency_key: idempKey,
    items: [{ spare_part_id: partId, qty: 2, unit_mode: 'PC' }],
  });
  assert.equal(s1.status, 201);
  assert.equal(s1.data.idempotent_replay, false);
  assert.equal(s1.data.items[0].remaining_stock_qty, 4);
  assert.equal(s1.data.items[0].purchase_price, 110);
  assert.equal(s1.data.invoice.total_cost, 220);
  assert.equal(s1.data.invoice.estimated_profit, 180);

  const retry = await reqJson('POST', '/api/spare-parts/sales', shop.ownerToken, {
    customer_mobile: '9876543210',
    idempotency_key: idempKey,
    items: [{ spare_part_id: partId, qty: 2, unit_mode: 'PC' }],
  });
  assert.equal(retry.status, 200);
  assert.equal(retry.data.idempotent_replay, true);
  assert.equal(retry.data.invoice.id, s1.data.invoice.id);
  assert.equal(retry.data.items[0].remaining_stock_qty, 4);
});

test('Negative: missing/0000000000/bad mobile 400, low stock 409, EMPLOYEE cost leak blocked, cross-shop blocked', async () => {
  const shopA = await createTempShop('22B');
  const shopB = await createTempShop('33C');
  const partA = (await reqJson('POST', '/api/spare-parts', shopA.ownerToken, {
    sku: 'SP-BELL-99',
    name: 'Brass Bell',
    unit_code: 'PC',
    purchase_price: 50,
    selling_price: 100,
    stock_qty: 3,
  })).data.item.id;

  for (const badMobile of ['', '0000000000', '12345']) {
    const r = await reqJson('POST', '/api/spare-parts/sales', shopA.empToken, {
      customer_mobile: badMobile,
      items: [{ spare_part_id: partA, qty: 1, unit_mode: 'PC' }],
    });
    assert.equal(r.status, 400);
  }

  const lowStock = await reqJson('POST', '/api/spare-parts/sales', shopA.empToken, {
    customer_mobile: '9876543211',
    items: [{ spare_part_id: partA, qty: 5, unit_mode: 'PC' }],
  });
  assert.equal(lowStock.status, 409);

  const empSale = await reqJson('POST', '/api/spare-parts/sales', shopA.empToken, {
    customer_mobile: '9876543211',
    items: [{ spare_part_id: partA, qty: 1, unit_mode: 'PC' }],
  });
  assert.equal(empSale.status, 201);
  assert.equal('purchase_price' in empSale.data.items[0], false);
  assert.equal('cost_snapshot' in empSale.data.items[0], false);
  assert.equal('margin' in empSale.data.items[0], false);
  assert.equal('total_cost' in empSale.data.invoice, false);
  assert.equal('estimated_profit' in empSale.data.invoice, false);

  const crossShop = await reqJson('POST', '/api/spare-parts/sales', shopB.ownerToken, {
    customer_mobile: '9876543212',
    items: [{ spare_part_id: partA, qty: 1, unit_mode: 'PC' }],
  });
  assert.equal(crossShop.status, 404);
});
