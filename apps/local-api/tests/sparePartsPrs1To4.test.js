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
const salesRoutes = require('../src/routes/sales.routes');
const bulkImportService = require('../src/services/bulkImport.service');
const { createGrn } = require('../src/services/sparePartsGrn.service');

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
      [`SP4 Owner ${suffix}`, `sp4-owner-${suffix}@example.com`, `94000000${suffix.slice(0, 2)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email, state) VALUES ($1,$2,$3,$4,$5,'Maharashtra') RETURNING id",
      [ownerId, `SP4 Shop ${suffix}`, `SP4-${suffix}`, `94000000${suffix.slice(0, 2)}`, `sp4-${suffix}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const firmId = (
    await pool.query(
      "INSERT INTO firms (owner_id, legal_name, gst_registration_type, address, state, state_code) VALUES ($1,$2,'REGULAR','Pune','Maharashtra','27') RETURNING id",
      [ownerId, `SP4 Firm ${suffix}`]
    )
  ).rows[0].id;
  await pool.query(
    'INSERT INTO shop_firm_map (shop_id, firm_id, is_default) VALUES ($1,$2,TRUE)',
    [shopId, firmId]
  );

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner',$4,$5,'9400000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `sp4own_${suffix}`, `sp4-own-${suffix}@example.com`]
    )
  ).rows[0].id;
  const empUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Staff',$4,$5,'9400000002','x') RETURNING id",
      [shopId, ownerId, empRole, `sp4emp_${suffix}`, `sp4-emp-${suffix}@example.com`]
    )
  ).rows[0].id;

  const ownerToken = jwt.sign({ user_id: ownerUserId, shop_id: shopId, firm_id: firmId, role: 'OWNER' }, JWT_SECRET);
  const empToken = jwt.sign({ user_id: empUserId, shop_id: shopId, firm_id: firmId, role: 'EMPLOYEE' }, JWT_SECRET);
  return { shopId, firmId, ownerUserId, ownerToken, empToken };
}

test.before(async () => {
  await runAutoMigrations();
  const app = express();
  app.use(express.json());
  app.use('/api/spare-parts', authenticateJwt, sparePartsRoutes);
  app.use('/api/sales', authenticateJwt, salesRoutes);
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
      await pool.query('DELETE FROM import_batches WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM spare_parts WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM customers WHERE shop_id = $1', [sid]).catch(() => {});
      await pool.query('DELETE FROM suppliers WHERE shop_id = $1', [sid]).catch(() => {});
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

test('PR 1: PATCH /api/spare-parts/:id updates catalogue fields & GRN PC-on-PR normalizes purchase_price', async () => {
  const s = await createTempShopAndTokens(crypto.randomBytes(3).toString('hex'));

  const createRes = await reqJson('POST', '/api/spare-parts', s.ownerToken, {
    sku: 'SP-PR-COST-01',
    name: 'Alloy Pedal Pair',
    unit_code: 'PR',
    allow_pair_split: true,
    purchase_price: 100,
    selling_price: 180,
    stock_qty: 4,
    category: 'Pedals',
    hsn_code: '87149600',
    gst_rate: 12,
    mrp: 200,
    reorder_level: 2,
  });
  assert.equal(createRes.status, 201);
  const partId = createRes.data.item.id;

  // EMPLOYEE blocked from PATCH
  const empPatch = await reqJson('PATCH', `/api/spare-parts/${partId}`, s.empToken, { selling_price: 999 });
  assert.equal(empPatch.status, 403);

  // OWNER updates catalogue fields
  const ownPatch = await reqJson('PATCH', `/api/spare-parts/${partId}`, s.ownerToken, {
    selling_price: 190,
    gst_rate: 18,
    reorder_level: 5,
  });
  assert.equal(ownPatch.status, 200);
  assert.equal(ownPatch.data.item.selling_price, 190);
  assert.equal(ownPatch.data.item.gst_rate, 18);
  assert.equal(ownPatch.data.item.reorder_level, 5);

  // GRN receiving PR part in PC units (55/PC) should store pair purchase_price = 110 (not 55!)
  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,'Test SP Supplier','Test SP Supplier','9811111111','Maharashtra','SPARE_PARTS') RETURNING id`,
      [crypto.randomUUID(), s.shopId]
    )
  ).rows[0].id;
  await createGrn({
    shopId: s.shopId,
    userId: s.ownerUserId,
    role: 'OWNER',
    payload: {
      supplier_id: supId,
      invoice_number: 'INV-GRN-PC-1',
      idempotency_key: `grn-pc-${crypto.randomUUID()}`,
      items: [{ spare_part_id: partId, unit_code: 'PC', qty: 4, purchase_price: 55 }],
    },
  });

  const listAfter = await reqJson('GET', '/api/spare-parts?search=SP-PR-COST-01', s.ownerToken);
  assert.equal(listAfter.status, 200);
  assert.equal(listAfter.data.items[0].purchase_price, 110);
  assert.equal(listAfter.data.items[0].stock_qty, 8);
});

test('PR 2 & PR 4: SPARE_PARTS bulk import template/commit + GST/split spare-parts sale & Sales Register hydration', async () => {
  const s = await createTempShopAndTokens(crypto.randomBytes(3).toString('hex'));

  // PR 2: Template generation
  const { workbook } = await bulkImportService.generateTemplateWorkbook(s.shopId, s.firmId, 'SPARE_PARTS');
  const buf = await workbook.xlsx.writeBuffer();
  assert.ok(buf.byteLength > 1000);

  // Preview + Commit via CSV buffer
  const csv = [
    'sku,name,category,unit_code,qty,purchase_price,selling_price,gst_rate,hsn_code,mrp,alias,reorder_level',
    'SP-IMP-01,Brass Bell,Accessories,PC,12,40,80,18,87149990,100,bell,3',
    'SP-IMP-BAD,Bad Unit,Misc,INVALID,5,10,20,0,,,',
  ].join('\n');

  const preview = await bulkImportService.previewBulkImport(s.shopId, s.firmId, 'SPARE_PARTS', {
    buffer: Buffer.from(csv, 'utf8'),
    originalName: 'spare_parts.csv',
  });
  assert.equal(preview.counts.valid, 1);
  assert.equal(preview.counts.error, 1);

  const commit = await bulkImportService.commitBulkImport(s.shopId, s.firmId, s.ownerUserId, 'SPARE_PARTS', {
    rows: preview.rows.filter((r) => r.status === 'VALID'),
    duplicateStrategy: 'SKIP',
  });
  assert.equal(commit.inserted_count, 1);

  const listRes = await reqJson('GET', '/api/spare-parts?search=SP-IMP-01', s.ownerToken);
  assert.equal(listRes.status, 200);
  const importedPart = listRes.data.items[0];
  assert.equal(importedPart.stock_qty, 12);
  assert.equal(importedPart.gst_rate, 18);

  // PR 4: Create GST Spare Parts Sale with split payment
  const saleRes = await reqJson('POST', '/api/spare-parts/sales', s.ownerToken, {
    customer_mobile: '9876543210',
    customer_name: 'Ramesh Cycle Buyer',
    billing_mode: 'GST',
    split_payments: { cash_amount: 100, upi_amount: 88.8 },
    idempotency_key: `sp-sale-${crypto.randomUUID()}`,
    items: [{ spare_part_id: importedPart.id, qty: 2, unit_mode: 'PC', selling_price: 80, gst_rate: 18 }],
  });
  assert.equal(saleRes.status, 201);
  assert.equal(saleRes.data.invoice.billing_mode, 'GST');
  assert.equal(saleRes.data.invoice.grand_total, 188.8);
  assert.equal(saleRes.data.invoice.payment_status, 'PAID');

  // Verify Sales Register list & detail hydration
  const invListRes = await reqJson('GET', '/api/sales/invoices', s.ownerToken);
  assert.equal(invListRes.status, 200);
  const spInv = invListRes.data.invoices.find((i) => i.id === saleRes.data.invoice.id);
  assert.ok(spInv);
  assert.equal(spInv.units_count, 1);
  assert.ok(spInv.frames.includes('SP-IMP-01'));

  const invDetailRes = await reqJson('GET', `/api/sales/invoices/${saleRes.data.invoice.id}`, s.ownerToken);
  assert.equal(invDetailRes.status, 200);
  assert.equal(invDetailRes.data.invoice.items.length, 1);
  assert.equal(invDetailRes.data.invoice.items[0].frame_number_snapshot, 'SP-IMP-01');
  assert.equal(invDetailRes.data.invoice.payments.length, 2);
});
