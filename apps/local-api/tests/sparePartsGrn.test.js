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
const suppliersRoutes = require('../src/routes/suppliers.routes');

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
      [`GRN Owner ${uniq}`, `grn-owner-${uniq}@example.com`, `98${Math.floor(10000000 + Math.random() * 89999999)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email) VALUES ($1,$2,$3,'9800000001',$4) RETURNING id",
      [ownerId, `GRN Shop ${uniq}`, `TMP-GRN-${uniq}`, `grn-shop-${uniq}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner','owner_grn',$4,'9800000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `grn-owner-${uniq}@example.com`]
    )
  ).rows[0].id;
  const empUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Staff','staff_grn',$4,'9800000002','x') RETURNING id",
      [shopId, ownerId, empRole, `grn-staff-${uniq}@example.com`]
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
  app.use('/api/suppliers', suppliersRoutes);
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
      await pool.query('DELETE FROM spare_part_grn_items WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM spare_part_grns WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM spare_part_movements WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM spare_parts WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM suppliers WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM users WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM shops WHERE id = $1', [sid]).catch(() => {});
    }
    for (const oid of createdOwnerIds) {
      await pool.query('DELETE FROM owners WHERE id = $1', [oid]).catch(() => {});
    }
  } finally {
    if (server) {
      server.closeAllConnections?.();
      server.close();
    }
    await pool.end();
  }
});

function validSupplierPayload(name, supplyScope, mobile = '9876543210') {
  return {
    supplier_name: name,
    supply_scope: supplyScope,
    credit_days: 30,
    gstin: '27AAXPT1234A1Z5',
    msme_udyam_no: 'UDYAM-MH-26-0098112',
    state: 'Maharashtra',
    city: 'Pune',
    mobile,
    bank_name: 'HDFC Bank',
    account_no: '123456789012',
    ifsc_code: 'HDFC0000123',
    upi_id: 'spares@hdfcbank',
  };
}

test('Positive: SPARE_PARTS & BOTH supplier filter, GRN increments stock once, idempotent replay, PURCHASE_IN logged', async () => {
  const shop = await createTempShop('11A');

  const supSp = await reqJson('POST', '/api/suppliers', shop.ownerToken, validSupplierPayload('Pune Spares Co', 'SPARE_PARTS', '9876543210'));
  assert.equal(supSp.status, 201);
  assert.equal(supSp.data.supplier.supply_scope, 'SPARE_PARTS');

  const supBoth = await reqJson('POST', '/api/suppliers', shop.ownerToken, validSupplierPayload('All Cycle & Parts', 'BOTH', '9876543211'));
  assert.equal(supBoth.status, 201);

  const spList = await reqJson('GET', '/api/suppliers?type=SPARE_PARTS', shop.ownerToken);
  assert.equal(spList.status, 200);
  assert.equal(spList.data.suppliers.length, 2);

  const cycList = await reqJson('GET', '/api/suppliers?type=CYCLE', shop.ownerToken);
  assert.equal(cycList.data.suppliers.length, 1);
  assert.equal(cycList.data.suppliers[0].supply_scope, 'BOTH');

  // PUT /api/suppliers/:id updates supply_scope, preserves when omitted, rejects invalid
  const updScope = await reqJson('PUT', `/api/suppliers/${supSp.data.supplier.id}`, shop.ownerToken, {
    supply_scope: 'BOTH',
  });
  assert.equal(updScope.status, 200);
  assert.equal(updScope.data.supplier.supply_scope, 'BOTH');

  const updOmit = await reqJson('PUT', `/api/suppliers/${supSp.data.supplier.id}`, shop.ownerToken, {
    city: 'Nashik',
  });
  assert.equal(updOmit.status, 200);
  assert.equal(updOmit.data.supplier.supply_scope, 'BOTH');

  const updBad = await reqJson('PUT', `/api/suppliers/${supSp.data.supplier.id}`, shop.ownerToken, {
    supply_scope: 'INVALID_SCOPE',
  });
  assert.equal(updBad.status, 400);

  const partRes = await reqJson('POST', '/api/spare-parts', shop.ownerToken, {
    sku: 'GRN-PAD-01',
    name: 'Brake Pad',
    unit_code: 'PC',
    purchase_price: 40,
    selling_price: 80,
    stock_qty: 2,
  });
  const partId = partRes.data.item.id;

  const idempKey = `grn-${crypto.randomUUID()}`;
  const g1 = await reqJson('POST', '/api/spare-parts/grns', shop.ownerToken, {
    supplier_id: supSp.data.supplier.id,
    invoice_number: 'SUP-INV-101',
    idempotency_key: idempKey,
    items: [{ spare_part_id: partId, unit_code: 'PC', qty: 5, free_qty: 1, purchase_price: 42, gst_rate: 18 }],
  });
  assert.equal(g1.status, 201);
  assert.equal(g1.data.idempotent_replay, false);
  assert.equal(g1.data.grn.total_amount > 0, true);

  const replay = await reqJson('POST', '/api/spare-parts/grns', shop.ownerToken, {
    supplier_id: supSp.data.supplier.id,
    invoice_number: 'SUP-INV-101',
    idempotency_key: idempKey,
    items: [{ spare_part_id: partId, unit_code: 'PC', qty: 5, free_qty: 1, purchase_price: 42, gst_rate: 18 }],
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.data.idempotent_replay, true);
  assert.equal(replay.data.grn.id, g1.data.grn.id);

  const partsAfter = await reqJson('GET', '/api/spare-parts', shop.ownerToken);
  assert.equal(partsAfter.data.items[0].stock_qty, 8);

  const movRes = await pool.query(
    `SELECT movement_type, delta_qty FROM spare_part_movements WHERE shop_id = $1 AND spare_part_id = $2`,
    [shop.shopId, partId]
  );
  assert.equal(movRes.rows.length, 1);
  assert.equal(movRes.rows[0].movement_type, 'PURCHASE_IN');
  assert.equal(movRes.rows[0].delta_qty, 6);
});

test('Negative: CYCLE-only supplier 400, cross-shop 404, EMPLOYEE post 403 & cost fields stripped, bad qty/price 400', async () => {
  const shopA = await createTempShop('22B');
  const shopB = await createTempShop('33C');

  const supCycle = await reqJson('POST', '/api/suppliers', shopA.ownerToken, validSupplierPayload('Cycles Only Co', 'CYCLE', '9876543220'));
  const supSp = await reqJson('POST', '/api/suppliers', shopA.ownerToken, validSupplierPayload('Spares Co A', 'SPARE_PARTS', '9876543221'));
  const partA = (await reqJson('POST', '/api/spare-parts', shopA.ownerToken, {
    sku: 'GRN-CHAIN-01',
    name: 'Chain',
    unit_code: 'PC',
    purchase_price: 90,
    selling_price: 150,
    stock_qty: 1,
  })).data.item.id;

  const badSup = await reqJson('POST', '/api/spare-parts/grns', shopA.ownerToken, {
    supplier_id: supCycle.data.supplier.id,
    invoice_number: 'INV-CYC',
    idempotency_key: `k1-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 2, purchase_price: 90 }],
  });
  assert.equal(badSup.status, 400);

  const empPost = await reqJson('POST', '/api/spare-parts/grns', shopA.empToken, {
    supplier_id: supSp.data.supplier.id,
    invoice_number: 'INV-EMP',
    idempotency_key: `k2-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 2, purchase_price: 90 }],
  });
  assert.equal(empPost.status, 403);

  const badQty = await reqJson('POST', '/api/spare-parts/grns', shopA.ownerToken, {
    supplier_id: supSp.data.supplier.id,
    invoice_number: 'INV-BADQ',
    idempotency_key: `k3-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 0, purchase_price: -5 }],
  });
  assert.equal(badQty.status, 400);

  const crossShop = await reqJson('POST', '/api/spare-parts/grns', shopB.ownerToken, {
    supplier_id: supSp.data.supplier.id,
    invoice_number: 'INV-X',
    idempotency_key: `k4-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 1, purchase_price: 90 }],
  });
  assert.equal(crossShop.status, 404);

  const okGrn = await reqJson('POST', '/api/spare-parts/grns', shopA.ownerToken, {
    supplier_id: supSp.data.supplier.id,
    invoice_number: 'INV-OK',
    idempotency_key: `k5-${crypto.randomUUID()}`,
    items: [{ spare_part_id: partA, qty: 2, purchase_price: 90 }],
  });
  assert.equal(okGrn.status, 201);

  const empGet = await reqJson('GET', `/api/spare-parts/grns/${okGrn.data.grn.id}`, shopA.empToken);
  assert.equal(empGet.status, 200);
  assert.equal('total_amount' in empGet.data.grn, false);
  assert.equal('subtotal' in empGet.data.grn, false);
  assert.equal('purchase_price' in empGet.data.items[0], false);
});
