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
const mastersRoutes = require('../src/routes/masters.routes');
const suppliersRoutes = require('../src/routes/suppliers.routes');
const sparePartsRoutes = require('../src/routes/spareParts.routes');
const salesRoutes = require('../src/routes/sales.routes');
const purchasesRoutes = require('../src/routes/purchases.routes');
const stockRoutes = require('../src/routes/stock.routes');
const dashboardRoutes = require('../src/routes/dashboard.routes');
const firmsRoutes = require('../src/routes/firms.routes');

let server;
let baseUrl;
const createdOwnerIds = [];
const createdShopIds = [];

async function reqJson(method, path, token, body, extraHeaders = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json();
  return { status: res.status, data };
}

async function createMultiFirmShop(suffix) {
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [`MF Owner ${suffix}`, `mf-owner-${suffix}@example.com`, `95000000${suffix.slice(0, 2)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email, state) VALUES ($1,$2,$3,$4,$5,'Maharashtra') RETURNING id",
      [ownerId, `MF Shop ${suffix}`, `MF-${suffix}`, `95000000${suffix.slice(0, 2)}`, `mf-${suffix}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const firmAId = (
    await pool.query(
      "INSERT INTO firms (owner_id, legal_name, gst_registration_type, address, state, state_code, is_default) VALUES ($1,$2,'REGULAR','Pune','Maharashtra','27',TRUE) RETURNING id",
      [ownerId, `Firm A ${suffix}`]
    )
  ).rows[0].id;
  const firmBId = (
    await pool.query(
      "INSERT INTO firms (owner_id, legal_name, gst_registration_type, address, state, state_code, is_default) VALUES ($1,$2,'NON_GST','Mumbai','Maharashtra','27',FALSE) RETURNING id",
      [ownerId, `Firm B ${suffix}`]
    )
  ).rows[0].id;

  await pool.query(
    'INSERT INTO shop_firm_map (shop_id, firm_id, is_default) VALUES ($1,$2,TRUE), ($1,$3,FALSE)',
    [shopId, firmAId, firmBId]
  );

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner',$4,$5,'9500000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `mfown_${suffix}`, `mf-own-${suffix}@example.com`]
    )
  ).rows[0].id;

  const tokenA = jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmAId, role: 'OWNER' }, JWT_SECRET);
  const tokenB = jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmBId, role: 'OWNER' }, JWT_SECRET);
  return { shopId, ownerId, ownerUserId, firmAId, firmBId, tokenA, tokenB };
}

test.before(async () => {
  await runAutoMigrations();
  const app = express();
  app.use(express.json());
  app.use('/api/masters', authenticateJwt, mastersRoutes);
  app.use('/api/suppliers', authenticateJwt, suppliersRoutes);
  app.use('/api/spare-parts', authenticateJwt, sparePartsRoutes);
  app.use('/api/sales', authenticateJwt, salesRoutes);
  app.use('/api/purchases', authenticateJwt, purchasesRoutes);
  app.use('/api/stock', authenticateJwt, stockRoutes);
  app.use('/api/dashboard', authenticateJwt, dashboardRoutes);
  app.use('/api/firms', authenticateJwt, firmsRoutes);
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
      await pool.query('DELETE FROM spare_part_grn_items WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM spare_part_grns WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM spare_part_movements WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM sales_invoices WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM spare_parts WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM customers WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM suppliers WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM cycle_variants WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM cycle_models WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM brands WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM companies WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM categories WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM sync_queue WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM users WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM shop_firm_map WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM shops WHERE id = $1', [sid]).catch(() => {});
    }
    for (const oid of createdOwnerIds) {
      await pool.query('DELETE FROM firms WHERE owner_id = $1', [oid]).catch(() => {});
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

test('1 & 2 & 3: Free-type custom variant+model in Masters, optional GSTIN/Udyam/UPI supplier, spare part supplier+HSN+GST & GRN', async () => {
  const s = await createMultiFirmShop(crypto.randomBytes(3).toString('hex'));

  // 1. Free-type new Cycle Model + Variant with HSN & GST from /purchases path
  const varRes = await reqJson('POST', '/api/masters/variants', s.tokenA, {
    model_name: 'Atlas Gold Custom',
    brand_name: 'Atlas',
    category_name: 'Roadster',
    hsn_code: '87120010',
    gst_rate: 5,
    size: '26T',
    color: 'Forest Green',
    mrp: 6500,
    default_selling_price: 5900,
  });
  assert.equal(varRes.status, 201);
  assert.equal(varRes.data.model_created, true);
  assert.equal(varRes.data.variant.hsn_code, '87120010');

  const modelsList = await reqJson('GET', '/api/masters/models', s.tokenA);
  assert.ok(modelsList.data.models.some((m) => m.name === 'Atlas Gold Custom'));
  const variantsList = await reqJson('GET', '/api/masters/variants', s.tokenA);
  assert.ok(variantsList.data.variants.some((v) => v.id === varRes.data.variant.id));

  // 3. Supplier creation with blank GSTIN, Udyam, UPI, and bank details
  const supRes = await reqJson('POST', '/api/suppliers', s.tokenA, {
    name: 'Mahajan Spare Traders',
    supply_scope: 'BOTH',
    state: 'Punjab',
    bank_name: 'State Bank of India (SBI)',
    gstin: '',
    msme_udyam_no: '',
    upi_id: '',
    account_no: '',
    ifsc_code: '',
  });
  assert.equal(supRes.status, 201, JSON.stringify(supRes.data));
  const supId = supRes.data.supplier.id;

  // 2. Spare part with supplier_id, HSN 87149510, GST 18%
  const spRes = await reqJson('POST', '/api/spare-parts', s.tokenA, {
    sku: 'SP-MAH-01',
    name: 'Steel Mudguard Set',
    unit_code: 'ST',
    supplier_id: supId,
    hsn_code: '87149510',
    gst_rate: 18,
    purchase_price: 120,
    selling_price: 200,
    stock_qty: 5,
  });
  assert.equal(spRes.status, 201);
  assert.equal(spRes.data.item.hsn_code, '87149510');
  assert.equal(spRes.data.item.gst_rate, 18);
  assert.equal(spRes.data.item.supplier_id, supId);

  const listSp = await reqJson('GET', '/api/spare-parts', s.tokenA);
  assert.equal(listSp.data.items[0].supplier_name, 'Mahajan Spare Traders');

  // GRN stock-in preserves HSN/GST & source_reference
  const grnRes = await reqJson('POST', '/api/spare-parts/grns', s.tokenA, {
    supplier_id: supId,
    invoice_number: 'MAH-INV-101',
    idempotency_key: `grn-mah-${crypto.randomUUID()}`,
    items: [
      {
        spare_part_id: spRes.data.item.id,
        unit_code: 'ST',
        qty: 3,
        purchase_price: 125,
        hsn_code: '87149510',
        gst_rate: 18,
      },
    ],
  });
  assert.equal(grnRes.status, 201);
  const movCheck = await pool.query(
    `SELECT movement_type, source_reference, delta_qty FROM spare_part_movements WHERE shop_id = $1 AND spare_part_id = $2`,
    [s.shopId, spRes.data.item.id]
  );
  assert.equal(movCheck.rows[0].movement_type, 'PURCHASE_IN');
  assert.equal(movCheck.rows[0].source_reference, 'MAH-INV-101');
  assert.equal(movCheck.rows[0].delta_qty, 3);
});

test('4: Strict firm isolation between Firm A and Firm B + unmapped X-Firm-Id rejected with 403', async () => {
  const s = await createMultiFirmShop(crypto.randomBytes(3).toString('hex'));

  // Create Firm A supplier & spare part & sale
  const supA = await reqJson('POST', '/api/suppliers', s.tokenA, {
    name: 'Firm A Exclusive Supplier',
    supply_scope: 'BOTH',
    state: 'Maharashtra',
  });
  assert.equal(supA.status, 201);

  const spA = await reqJson('POST', '/api/spare-parts', s.tokenA, {
    sku: 'FIRM-A-SKU',
    name: 'Firm A Only Brake',
    unit_code: 'PC',
    supplier_id: supA.data.supplier.id,
    selling_price: 150,
    stock_qty: 10,
  });
  assert.equal(spA.status, 201);

  const saleA = await reqJson('POST', '/api/spare-parts/sales', s.tokenA, {
    customer_mobile: '9876543210',
    customer_name: 'Firm A Buyer',
    billing_mode: 'NON_GST',
    idempotency_key: `fa-sale-${crypto.randomUUID()}`,
    items: [{ spare_part_id: spA.data.item.id, qty: 1, unit_mode: 'PC', selling_price: 150 }],
  });
  assert.equal(saleA.status, 201);

  // Switch to Firm B -> Firm B must NOT see Firm A's supplier, spare part, or invoice
  const supB = await reqJson('GET', '/api/suppliers', s.tokenB);
  assert.equal(supB.status, 200);
  assert.equal(supB.data.suppliers.length, 0);

  const spB = await reqJson('GET', '/api/spare-parts', s.tokenB);
  assert.equal(spB.status, 200);
  assert.equal(spB.data.items.length, 0);

  const salesB = await reqJson('GET', '/api/sales/invoices', s.tokenB);
  assert.equal(salesB.status, 200);
  assert.equal(salesB.data.invoices.length, 0);

  const purB = await reqJson('GET', '/api/purchases', s.tokenB);
  assert.equal(purB.status, 200);
  assert.equal(purB.data.purchases.length, 0);

  const unitsB = await reqJson('GET', '/api/stock/units', s.tokenB);
  assert.equal(unitsB.status, 200);
  assert.equal(unitsB.data.units.length, 0);

  const dashB = await reqJson('GET', '/api/dashboard/overview', s.tokenB);
  assert.equal(dashB.status, 200);

  // Spoofed unmapped X-Firm-Id rejected with 403
  const fakeFirmId = crypto.randomUUID();
  const badHeader = await reqJson('GET', '/api/spare-parts', s.tokenA, undefined, { 'X-Firm-Id': fakeFirmId });
  assert.equal(badHeader.status, 403);
});

test('5: Firm switch round-trip (Firm A <-> Firm B), stale X-Firm-Id recovery, and clear 400/403 errors', async () => {
  const s = await createMultiFirmShop(crypto.randomBytes(3).toString('hex'));

  // Seed one spare part exclusively under Firm A
  const spA = await reqJson('POST', '/api/spare-parts', s.tokenA, {
    sku: 'SWITCH-A-SKU',
    name: 'Switch Firm A Bell',
    unit_code: 'PC',
    selling_price: 90,
    stock_qty: 5,
  });
  assert.equal(spA.status, 201);

  // Switch Firm A -> Firm B (even with a stale/unmapped X-Firm-Id header from another session)
  const staleFirmId = crypto.randomUUID();
  const toB = await reqJson(
    'POST',
    '/api/firms/switch',
    s.tokenA,
    { firm_id: s.firmBId },
    { 'X-Firm-Id': staleFirmId }
  );
  assert.equal(toB.status, 200);
  assert.equal(toB.data.active_firm_id, s.firmBId);
  assert.ok(toB.data.token);

  const listAfterB = await reqJson('GET', '/api/firms', toB.data.token, undefined, { 'X-Firm-Id': s.firmBId });
  assert.equal(listAfterB.status, 200);
  assert.equal(listAfterB.data.active_firm_id, s.firmBId);

  const spInB = await reqJson('GET', '/api/spare-parts', toB.data.token, undefined, { 'X-Firm-Id': s.firmBId });
  assert.equal(spInB.status, 200);
  assert.equal(spInB.data.items.length, 0);

  // Switch back Firm B -> Firm A
  const toA = await reqJson(
    'POST',
    '/api/firms/switch',
    toB.data.token,
    { firm_id: s.firmAId },
    { 'X-Firm-Id': s.firmBId }
  );
  assert.equal(toA.status, 200);
  assert.equal(toA.data.active_firm_id, s.firmAId);

  const spInA = await reqJson('GET', '/api/spare-parts', toA.data.token, undefined, { 'X-Firm-Id': s.firmAId });
  assert.equal(spInA.status, 200);
  assert.equal(spInA.data.items.length, 1);
  assert.equal(spInA.data.items[0].sku, 'SWITCH-A-SKU');

  // Clear 400/403 responses for missing, malformed, and unmapped firm_id
  const missingRes = await reqJson('POST', '/api/firms/switch', toA.data.token, {});
  assert.equal(missingRes.status, 400);

  const badUuidRes = await reqJson('POST', '/api/firms/switch', toA.data.token, { firm_id: 'not-a-uuid' });
  assert.equal(badUuidRes.status, 400);

  const unmappedRes = await reqJson('POST', '/api/firms/switch', toA.data.token, { firm_id: staleFirmId });
  assert.equal(unmappedRes.status, 403);
});
