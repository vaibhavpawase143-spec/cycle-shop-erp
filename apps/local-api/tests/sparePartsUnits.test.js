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

async function createTempShopAndTokens(suffix) {
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const empRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)<>'OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [`SP Owner ${suffix}`, `sp-owner-${suffix}@example.com`, `91000000${suffix.slice(0, 2)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ownerId, `SP Shop ${suffix}`, `TMP-SP-${suffix}`, `91000000${suffix.slice(0, 2)}`, `sp-${suffix}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner','owner_sp',$4,'9100000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `sp-owner-${suffix}@example.com`]
    )
  ).rows[0].id;
  const empUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Staff','staff_sp',$4,'9100000002','x') RETURNING id",
      [shopId, ownerId, empRole, `sp-staff-${suffix}@example.com`]
    )
  ).rows[0].id;

  const ownerToken = jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, role: 'OWNER' }, JWT_SECRET);
  const empToken = jwt.sign({ user_id: empUserId, owner_id: ownerId, shop_id: shopId, role: 'EMPLOYEE' }, JWT_SECRET);
  return { shopId, ownerToken, empToken };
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
    await pool.query('DELETE FROM spare_part_movements WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM spare_parts WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM users WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM shops WHERE id = $1', [sid]);
  }
  for (const oid of createdOwnerIds) {
    await pool.query('DELETE FROM owners WHERE id = $1', [oid]);
  }
  if (server) server.close();
  await pool.end();
});

test('Positive: create PC & PR parts, split 1 PC from PR, idempotent replay, OWNER sees purchase_price', async () => {
  const { ownerToken } = await createTempShopAndTokens('11A');

  const pcRes = await reqJson('POST', '/api/spare-parts', ownerToken, {
    sku: 'SP-BEL-01',
    name: 'Cycle Bell',
    unit_code: 'PC',
    purchase_price: 45,
    selling_price: 80,
    stock_qty: 10,
  });
  assert.equal(pcRes.status, 201);
  assert.equal(pcRes.data.item.unit_code, 'PC');
  assert.equal(pcRes.data.item.purchase_price, 45);

  const prRes = await reqJson('POST', '/api/spare-parts', ownerToken, {
    sku: 'SP-PED-PR',
    name: 'Alloy Pedal Pair',
    unit_code: 'PR',
    allow_pair_split: true,
    purchase_price: 180,
    selling_price: 300,
    stock_qty: 4,
  });
  assert.equal(prRes.status, 201);
  assert.equal(prRes.data.item.pack_qty, 2);
  const prId = prRes.data.item.id;

  const idempKey = `split-${crypto.randomUUID()}`;
  const split1 = await reqJson('POST', `/api/spare-parts/${prId}/split-pair`, ownerToken, {
    qty: 1,
    unit_mode: 'PC',
    idempotency_key: idempKey,
    reason: 'Single pedal replacement',
  });
  assert.equal(split1.status, 200);
  assert.equal(split1.data.idempotent_replay, false);
  assert.equal(split1.data.deducted_base_qty, 1);
  assert.equal(split1.data.part.stock_qty, 3);
  assert.equal(split1.data.part.purchase_price, 180);

  const splitReplay = await reqJson('POST', `/api/spare-parts/${prId}/split-pair`, ownerToken, {
    qty: 1,
    unit_mode: 'PC',
    idempotency_key: idempKey,
  });
  assert.equal(splitReplay.status, 200);
  assert.equal(splitReplay.data.idempotent_replay, true);
  assert.equal(splitReplay.data.part.stock_qty, 3);
});

test('Negative: EMPLOYEE gets 403 on create & masked cost fields, bad unit/qty 400, low stock 409, cross-shop blocked', async () => {
  const shopA = await createTempShopAndTokens('22B');
  const shopB = await createTempShopAndTokens('33C');

  const createRes = await reqJson('POST', '/api/spare-parts', shopA.ownerToken, {
    sku: 'SP-GRIP-PR',
    name: 'Handlebar Grip Pair',
    unit_code: 'PR',
    allow_pair_split: true,
    purchase_price: 90,
    selling_price: 160,
    stock_qty: 2,
  });
  assert.equal(createRes.status, 201);
  const partId = createRes.data.item.id;

  const empCreate = await reqJson('POST', '/api/spare-parts', shopA.empToken, {
    sku: 'SP-NOPE',
    name: 'Blocked',
    unit_code: 'PC',
  });
  assert.equal(empCreate.status, 403);

  const empList = await reqJson('GET', '/api/spare-parts', shopA.empToken);
  assert.equal(empList.status, 200);
  assert.equal('purchase_price' in empList.data.items[0], false);
  assert.equal('cost_snapshot' in empList.data.items[0], false);
  assert.equal('margin' in empList.data.items[0], false);

  const badUnit = await reqJson('POST', '/api/spare-parts', shopA.ownerToken, {
    sku: 'SP-BAD',
    name: 'Bad Unit',
    unit_code: 'BOX',
  });
  assert.equal(badUnit.status, 400);

  const zeroSplit = await reqJson('POST', `/api/spare-parts/${partId}/split-pair`, shopA.empToken, {
    qty: 0,
    unit_mode: 'PC',
  });
  assert.equal(zeroSplit.status, 400);

  const lowStock = await reqJson('POST', `/api/spare-parts/${partId}/split-pair`, shopA.empToken, {
    qty: 2,
    unit_mode: 'PR',
  });
  assert.equal(lowStock.status, 409);

  const crossShop = await reqJson('POST', `/api/spare-parts/${partId}/split-pair`, shopB.ownerToken, {
    qty: 1,
    unit_mode: 'PC',
  });
  assert.equal(crossShop.status, 404);
});

test('Positive & Negative: ST (Set) and UNIT store pack_qty=1, issue without 2-PC split, reject PR mode', async () => {
  const { ownerToken } = await createTempShopAndTokens('44D');

  const stRes = await reqJson('POST', '/api/spare-parts', ownerToken, {
    sku: 'SP-CABLE-ST',
    name: 'Brake Cable Set',
    unit_code: 'ST',
    purchase_price: 120,
    selling_price: 220,
    stock_qty: 5,
  });
  assert.equal(stRes.status, 201);
  assert.equal(stRes.data.item.unit_code, 'ST');
  assert.equal(stRes.data.item.pack_qty, 1);
  assert.equal(stRes.data.item.allow_pair_split, false);

  const unitRes = await reqJson('POST', '/api/spare-parts', ownerToken, {
    sku: 'SP-PATCH-UNIT',
    name: 'Puncture Kit Box',
    unit_code: 'UNIT',
    purchase_price: 60,
    selling_price: 110,
    stock_qty: 8,
  });
  assert.equal(unitRes.status, 201);
  assert.equal(unitRes.data.item.unit_code, 'UNIT');
  assert.equal(unitRes.data.item.pack_qty, 1);

  const issueSt = await reqJson('POST', `/api/spare-parts/${stRes.data.item.id}/split-pair`, ownerToken, {
    qty: 2,
    unit_mode: 'ST',
    idempotency_key: `st-${crypto.randomUUID()}`,
  });
  assert.equal(issueSt.status, 200);
  assert.equal(issueSt.data.deducted_base_qty, 2);
  assert.equal(issueSt.data.part.stock_qty, 3);

  const badPrMode = await reqJson('POST', `/api/spare-parts/${unitRes.data.item.id}/split-pair`, ownerToken, {
    qty: 1,
    unit_mode: 'PR',
  });
  assert.equal(badPrMode.status, 400);
});
