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
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const empRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)<>'OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [`ST Owner ${suffix}`, `st-owner-${suffix}@example.com`, `92000000${suffix.slice(0, 2)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ownerId, `ST Shop ${suffix}`, `TMP-ST-${suffix}`, `92000000${suffix.slice(0, 2)}`, `st-${suffix}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner','owner_st',$4,'9200000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `st-owner-${suffix}@example.com`]
    )
  ).rows[0].id;
  const empUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Staff','staff_st',$4,'9200000002','x') RETURNING id",
      [shopId, ownerId, empRole, `st-staff-${suffix}@example.com`]
    )
  ).rows[0].id;

  return {
    shopId,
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
    await pool.query('DELETE FROM shop_plan_entitlements WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM spare_part_stocktake_items WHERE shop_id = $1', [sid]);
    await pool.query('DELETE FROM spare_part_stocktakes WHERE shop_id = $1', [sid]);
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

test('Positive: stocktake submit, OWNER approve updates stock & logs movement once, idempotent replay, EMPLOYEE cost hidden', async () => {
  const shop = await createTempShop('11A');
  const partRes = await reqJson('POST', '/api/spare-parts', shop.ownerToken, {
    sku: 'SP-CHAIN-01',
    name: 'Cycle Chain',
    unit_code: 'PC',
    purchase_price: 120,
    selling_price: 200,
    stock_qty: 10,
  });
  const partId = partRes.data.item.id;

  const stCreate = await reqJson('POST', '/api/spare-parts/stocktakes', shop.empToken);
  assert.equal(stCreate.status, 201);
  const stId = stCreate.data.stocktake.id;

  const stSub = await reqJson('POST', `/api/spare-parts/stocktakes/${stId}/submit`, shop.empToken, {
    items: [{ spare_part_id: partId, first_count_qty: 8, reason: '2 damaged chains discarded' }],
  });
  assert.equal(stSub.status, 200);
  assert.equal(stSub.data.stocktake.status, 'PENDING_APPROVAL');
  assert.equal(stSub.data.items[0].variance_qty, -2);
  assert.equal('purchase_price' in stSub.data.items[0], false);
  assert.equal('margin' in stSub.data.items[0], false);

  const idempKey = `st-app-${crypto.randomUUID()}`;
  const stApp = await reqJson('POST', `/api/spare-parts/stocktakes/${stId}/approve`, shop.ownerToken, {
    idempotency_key: idempKey,
  });
  assert.equal(stApp.status, 200);
  assert.equal(stApp.data.idempotent_replay, false);
  assert.equal(stApp.data.stocktake.status, 'APPROVED');

  const partsAfter = await reqJson('GET', '/api/spare-parts', shop.empToken);
  assert.equal(partsAfter.data.items[0].stock_qty, 8);
  assert.equal('purchase_price' in partsAfter.data.items[0], false);

  const movRes = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM spare_part_movements WHERE shop_id = $1 AND spare_part_id = $2`,
    [shop.shopId, partId]
  );
  assert.equal(movRes.rows[0].cnt, 1);

  const stReplay = await reqJson('POST', `/api/spare-parts/stocktakes/${stId}/approve`, shop.ownerToken, {
    idempotency_key: idempKey,
  });
  assert.equal(stReplay.status, 200);
  assert.equal(stReplay.data.idempotent_replay, true);

  const partsAfterReplay = await reqJson('GET', '/api/spare-parts', shop.ownerToken);
  assert.equal(partsAfterReplay.data.items[0].stock_qty, 8);
});

test('Negative: EMPLOYEE approve 403, missing reason/negative count 400, already approved/rejected 409, cross-shop blocked', async () => {
  const shopA = await createTempShop('22B');
  const shopB = await createTempShop('33C');
  const partRes = await reqJson('POST', '/api/spare-parts', shopA.ownerToken, {
    sku: 'SP-TUBE-01',
    name: '26T Tube',
    unit_code: 'PC',
    purchase_price: 70,
    selling_price: 130,
    stock_qty: 5,
  });
  const partId = partRes.data.item.id;

  const st1 = (await reqJson('POST', '/api/spare-parts/stocktakes', shopA.empToken)).data.stocktake.id;

  const negCount = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/submit`, shopA.empToken, {
    items: [{ spare_part_id: partId, first_count_qty: -1, reason: 'Bad' }],
  });
  assert.equal(negCount.status, 400);

  const missingReason = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/submit`, shopA.empToken, {
    items: [{ spare_part_id: partId, first_count_qty: 4 }],
  });
  assert.equal(missingReason.status, 400);

  const okSub = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/submit`, shopA.empToken, {
    items: [{ spare_part_id: partId, first_count_qty: 4, reason: '1 missing' }],
  });
  assert.equal(okSub.status, 200);

  const empApprove = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/approve`, shopA.empToken, {});
  assert.equal(empApprove.status, 403);

  const crossShop = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/approve`, shopB.ownerToken, {});
  assert.equal(crossShop.status, 404);

  const rejRes = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/reject`, shopA.ownerToken, {});
  assert.equal(rejRes.status, 200);
  assert.equal(rejRes.data.stocktake.status, 'REJECTED');

  const approveRejected = await reqJson('POST', `/api/spare-parts/stocktakes/${st1}/approve`, shopA.ownerToken, {});
  assert.equal(approveRejected.status, 409);

  const partsUnchanged = await reqJson('GET', '/api/spare-parts', shopA.ownerToken);
  assert.equal(partsUnchanged.data.items[0].stock_qty, 5);
});

test('GET /api/spare-parts/stocktakes: RLS isolation, ?status= filter, plan gating, and EMPLOYEE safe response', async () => {
  const shopA = await createTempShop('44D');
  const shopB = await createTempShop('55E');

  const stA = (await reqJson('POST', '/api/spare-parts/stocktakes', shopA.empToken)).data.stocktake.id;
  await reqJson('POST', '/api/spare-parts/stocktakes', shopB.empToken);

  const listAll = await reqJson('GET', '/api/spare-parts/stocktakes', shopA.empToken);
  assert.equal(listAll.status, 200);
  assert.equal(listAll.data.stocktakes.length, 1);
  assert.equal(listAll.data.stocktakes[0].id, stA);
  assert.equal('purchase_price' in listAll.data.stocktakes[0], false);

  const listOpen = await reqJson('GET', '/api/spare-parts/stocktakes?status=OPEN', shopA.ownerToken);
  assert.equal(listOpen.status, 200);
  assert.equal(listOpen.data.stocktakes.length, 1);

  const listPending = await reqJson('GET', '/api/spare-parts/stocktakes?status=PENDING_APPROVAL', shopA.ownerToken);
  assert.equal(listPending.status, 200);
  assert.equal(listPending.data.stocktakes.length, 0);

  const badStatus = await reqJson('GET', '/api/spare-parts/stocktakes?status=BOGUS', shopA.ownerToken);
  assert.equal(badStatus.status, 400);

  await pool.query(
    `INSERT INTO shop_plan_entitlements (shop_id, plan_code, annual_price_inr, mobile_app_enabled, spare_parts_enabled)
     VALUES ($1, 'CYCLE_ONLY', 3000, FALSE, FALSE)`,
    [shopA.shopId]
  );
  const gated = await reqJson('GET', '/api/spare-parts/stocktakes', shopA.ownerToken);
  assert.equal(gated.status, 403);
  assert.equal(gated.data.code, 'PLAN_UPGRADE_REQUIRED');
});
