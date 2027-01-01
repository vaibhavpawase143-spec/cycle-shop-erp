const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const jwt = require('jsonwebtoken');

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const pool = require('../src/db/pool');
const { runAutoMigrations } = require('../src/db/autoMigrate');
const { JWT_SECRET } = require('../src/utils/jwtConfig');
const { normalizeIndianMobile } = require('../src/utils/phoneNormalizer');

let app;
let server;
let baseUrl;
const createdOwnerIds = [];

async function apiReq(path, { method = 'GET', token, firmId, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (firmId) headers['X-Firm-Id'] = firmId;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/pdf')) {
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, buffer: buf, contentType: ct };
  }
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, json, text };
}

async function seedShop(tag) {
  const ownerId = crypto.randomUUID();
  const shopId = crypto.randomUUID();
  const firmAId = crypto.randomUUID();
  const firmBId = crypto.randomUUID();
  const ownerUserId = crypto.randomUUID();
  const staffUserId = crypto.randomUUID();
  createdOwnerIds.push(ownerId);

  const ownerRoleId = (await pool.query(`SELECT id FROM roles WHERE UPPER(name) = 'OWNER' LIMIT 1`)).rows[0].id;
  const staffRoleId = (await pool.query(`SELECT id FROM roles WHERE UPPER(name) <> 'OWNER' LIMIT 1`)).rows[0].id;

  await pool.query(
    `INSERT INTO owners (id, full_name, email, phone, password_hash) VALUES ($1,$2,$3,$4,'hash')`,
    [ownerId, `PO Owner ${tag}`, `po-${tag}-${Date.now()}@example.test`, `9${String(Math.floor(100000000 + Math.random() * 899999999))}`]
  );
  await pool.query(
    `INSERT INTO shops (id, owner_id, name, code, state, state_code) VALUES ($1,$2,$3,$4,'Maharashtra','27')`,
    [shopId, ownerId, `PO Shop ${tag}`, `PO-${tag}-${Date.now().toString().slice(-4)}`]
  );
  for (const [fId, fName, isDef] of [[firmAId, `Firm A ${tag}`, true], [firmBId, `Firm B ${tag}`, false]]) {
    await pool.query(
      `INSERT INTO firms (id, owner_id, legal_name, trade_name, gst_registration_type, state, state_code, address, is_active)
       VALUES ($1,$2,$3,$3,'REGULAR','Maharashtra','27','Pune',TRUE)`,
      [fId, ownerId, fName]
    );
    await pool.query(
      `INSERT INTO shop_firm_map (shop_id, firm_id, is_default) VALUES ($1,$2,$3)`,
      [shopId, fId, isDef]
    );
  }
  await pool.query(
    `INSERT INTO licenses (id, owner_id, shop_id, plan_name, status, max_devices, trial_starts_at, trial_ends_at)
     VALUES ($1,$2,$3,'PRO_ANNUAL','ACTIVE',5,NOW(),NOW() + INTERVAL '365 days')`,
    [crypto.randomUUID(), ownerId, shopId]
  );
  await pool.query(
    `INSERT INTO users (id, shop_id, owner_id, role_id, full_name, username, email, phone, password_hash, is_active)
     VALUES ($1,$2,$3,$4,'Owner',$5,$6,'9811122233','hash',TRUE),
            ($7,$2,$3,$8,'Staff',$9,$10,'9811122244','hash',TRUE)`,
    [ownerUserId, shopId, ownerId, ownerRoleId, `own-${tag}-${Date.now()}`, `own-${tag}-${Date.now()}@t.test`, staffUserId, staffRoleId, `stf-${tag}-${Date.now()}`, `stf-${tag}-${Date.now()}@t.test`]
  );

  const ownerToken = jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmAId, role: 'OWNER' }, JWT_SECRET, { expiresIn: '1h' });
  const staffToken = jwt.sign({ user_id: staffUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmAId, role: 'EMPLOYEE' }, JWT_SECRET, { expiresIn: '1h' });
  return { shopId, ownerId, firmAId, firmBId, ownerUserId, staffUserId, ownerToken, staffToken };
}

before(async () => {
  await runAutoMigrations();
  app = require('../src/server');
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  for (const oid of createdOwnerIds) {
    await pool.query(`DELETE FROM owners WHERE id = $1`, [oid]).catch(() => {});
  }
  await pool.end();
});

test('Track A: approval-status user_id mismatch returns 401 & invalid UUIDs return 400', async () => {
  const s = await seedShop('TA');
  const devId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO user_devices (id, user_id, shop_id, device_name, is_active, approval_status)
     VALUES ($1,$2,$3,'Mobile Test',TRUE,'APPROVED')`,
    [devId, s.staffUserId, s.shopId]
  );
  const badPollToken = jwt.sign(
    { user_id: s.ownerUserId, shop_id: s.shopId, device_id: devId, purpose: 'mobile_approval_poll' },
    JWT_SECRET,
    { expiresIn: '10m' }
  );
  const mismatch = await apiReq('/api/mobile/approval-status', { method: 'POST', body: { pending_token: badPollToken } });
  assert.equal(mismatch.status, 401);

  assert.equal((await apiReq('/api/mobile/devices/not-a-uuid/report', { token: s.ownerToken })).status, 400);
  assert.equal((await apiReq('/api/mobile/devices/approve', { method: 'POST', token: s.ownerToken, body: { device_id: 'bad-id' } })).status, 400);
  assert.equal((await apiReq('/api/mobile/devices/reject', { method: 'POST', token: s.ownerToken, body: { device_id: 'bad-id' } })).status, 400);
  assert.equal((await apiReq('/api/staff/not-a-uuid/discount-settings', { method: 'PUT', token: s.ownerToken, body: { discount_limit_type: 'PERCENT', discount_limit_value: 15 } })).status, 400);
});

test('Track B: PO -> Dispatch -> GRN validation (zero stock on PO, PR=2 PC rule, idempotency, RBAC, cross-shop)', async () => {
  const s1 = await seedShop('PO1');
  const s2 = await seedShop('PO2');

  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, email, state, supply_scope)
       VALUES ($1,$2,$3,'Alpha Spares','Alpha Spares','9822334455','alpha@spares.test','Maharashtra','BOTH') RETURNING id`,
      [crypto.randomUUID(), s1.shopId, s1.firmAId]
    )
  ).rows[0].id;

  const partId = (
    await pool.query(
      `INSERT INTO spare_parts (id, shop_id, firm_id, supplier_id, sku, name, unit_code, pack_qty, allow_pair_split, purchase_price, selling_price, stock_qty, active)
       VALUES ($1,$2,$3,$4,'PED-PR-1','Pedal Pair','PR',2,TRUE,120,200,0,TRUE) RETURNING id`,
      [crypto.randomUUID(), s1.shopId, s1.firmAId, supId]
    )
  ).rows[0].id;

  // Create PO as DRAFT
  const createRes = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      supplier_id: supId,
      scope: 'SPARE_PARTS',
      status: 'DRAFT',
      gst_mode: 'REGULAR',
      notes: 'Urgent order',
      items: [
        { item_scope: 'SPARE_PARTS', spare_part_id: partId, sku: 'PED-PR-1', item_name: 'Pedal Pair', unit_code: 'PR', ordered_qty: 5, unit_rate: 120, gst_rate: 18, selling_price: 200 },
      ],
    },
  });
  assert.equal(createRes.status, 201);
  const po = createRes.json.purchase_order;
  assert.equal(po.status, 'DRAFT');
  assert.equal(po.supplier_phone, '9822334455');
  assert.equal(po.supplier_email, 'alpha@spares.test');

  // Verify zero stock change on PO save
  const stockAfterPo = (await pool.query(`SELECT stock_qty FROM spare_parts WHERE id = $1`, [partId])).rows[0].stock_qty;
  assert.equal(Number(stockAfterPo), 0);

  // Dispatch WhatsApp + Email fallback (status -> SENT, logs appended)
  const waRes = await apiReq(`/api/purchases/orders/${po.id}/dispatch`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: { channel: 'WHATSAPP' },
  });
  assert.equal(waRes.status, 200);
  assert.ok(waRes.json.wa_url.startsWith('https://wa.me/919822334455?text='));
  assert.equal(waRes.json.po_status, 'SENT');

  const stockAfterDispatch = (await pool.query(`SELECT stock_qty FROM spare_parts WHERE id = $1`, [partId])).rows[0].stock_qty;
  assert.equal(Number(stockAfterDispatch), 0);

  // RBAC & cross-shop & bad UUID
  assert.equal((await apiReq('/api/purchases/orders', { token: s1.staffToken })).status, 403);
  assert.equal((await apiReq(`/api/purchases/orders/${po.id}/dispatch`, { method: 'POST', token: s2.ownerToken, body: { channel: 'WHATSAPP' } })).status, 404);
  assert.equal((await apiReq('/api/purchases/orders/not-uuid/receive', { method: 'POST', token: s1.ownerToken, body: { idempotency_key: 'k', items: [] } })).status, 400);

  // Receive partial GRN: 3 PR received (+ 1 damaged, 1 short) => 3 * 2 = 6 base PCs stocked in!
  const idempKey = `po-grn-test-${Date.now()}`;
  const recRes = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: idempKey,
      invoice_number: 'SUP-INV-101',
      items: [
        { po_item_id: po.items[0].id, spare_part_id: partId, unit_code: 'PR', received_qty: 3, damaged_qty: 1, unit_rate: 125, gst_rate: 18, selling_price: 200 },
      ],
    },
  });
  assert.equal(recRes.status, 201);
  assert.equal(recRes.json.po.status, 'PARTIAL');
  const stockAfterGrn = (await pool.query(`SELECT stock_qty FROM spare_parts WHERE id = $1`, [partId])).rows[0].stock_qty;
  assert.equal(Number(stockAfterGrn), 6);

  // Idempotent replay does NOT double-stock
  const replayRes = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: idempKey,
      invoice_number: 'SUP-INV-101',
      items: [
        { po_item_id: po.items[0].id, spare_part_id: partId, unit_code: 'PR', received_qty: 3, damaged_qty: 1, unit_rate: 125, gst_rate: 18, selling_price: 200 },
      ],
    },
  });
  assert.equal(replayRes.status, 200);
  assert.equal(replayRes.json.idempotent_replay, true);
  const stockAfterReplay = (await pool.query(`SELECT stock_qty FROM spare_parts WHERE id = $1`, [partId])).rows[0].stock_qty;
  assert.equal(Number(stockAfterReplay), 6);

  // CYCLE-only supplier blocked without enable_supplier_both, allowed & upgraded with enable_supplier_both: true
  const cycSupId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,$3,'Cycle Only Co','Cycle Only Co','9833445566','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s1.shopId, s1.firmAId]
    )
  ).rows[0].id;
  const blockedPo = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      supplier_id: cycSupId,
      scope: 'SPARE_PARTS',
      items: [{ item_scope: 'SPARE_PARTS', spare_part_id: partId, sku: 'PED-PR-1', item_name: 'Pedal Pair', unit_code: 'PR', ordered_qty: 1, unit_rate: 120, gst_rate: 18 }],
    },
  });
  assert.equal(blockedPo.status, 400);
  assert.equal(blockedPo.json.code, 'SUPPLIER_SCOPE_MISMATCH');

  const upgradedPo = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      supplier_id: cycSupId,
      scope: 'SPARE_PARTS',
      enable_supplier_both: true,
      items: [{ item_scope: 'SPARE_PARTS', spare_part_id: partId, sku: 'PED-PR-1', item_name: 'Pedal Pair', unit_code: 'PR', ordered_qty: 1, unit_rate: 120, gst_rate: 18 }],
    },
  });
  assert.equal(upgradedPo.status, 201);
  const newScope = (await pool.query(`SELECT supply_scope FROM suppliers WHERE id = $1`, [cycSupId])).rows[0].supply_scope;
  assert.equal(newScope, 'BOTH');
});

test('Track C: +91 normalization, invoice PDF download, WhatsApp fallback, and firm isolation', async () => {
  assert.equal(normalizeIndianMobile('+91 98765 43210').waPhone, '919876543210');
  assert.equal(normalizeIndianMobile('09876543210').waPhone, '919876543210');
  assert.equal(normalizeIndianMobile('9876543210').e164, '+919876543210');
  assert.equal(normalizeIndianMobile('0000000000'), null);
  assert.equal(normalizeIndianMobile('12345'), null);

  const s = await seedShop('TC');
  const custId = crypto.randomUUID();
  const invId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO customers (id, shop_id, name, full_name, phone, mobile) VALUES ($1,$2,'Test Buyer','Test Buyer','9876543210','9876543210')`,
    [custId, s.shopId]
  );
  await pool.query(
    `INSERT INTO sales_invoices (id, shop_id, firm_id, customer_id, invoice_no, invoice_number, invoice_date, invoice_type, billing_mode, subtotal, grand_total, paid_amount, balance_amount, payment_status, created_by)
     VALUES ($1,$2,$3,$4,'INV-TC-001','INV-TC-001',NOW(),'RETAIL','GST',1000,1050,1050,0,'PAID',$5)`,
    [invId, s.shopId, s.firmAId, custId, s.ownerUserId]
  );

  // PDF works for Firm A and matches Classic Boxed GST A4 layout + CyclePro_<SAFE_NO>.pdf naming
  const pdfRes = await apiReq(`/api/sales/invoices/${invId}/pdf`, { token: s.ownerToken, firmId: s.firmAId });
  assert.equal(pdfRes.status, 200);
  const pdfText = pdfRes.buffer.toString('utf8');
  assert.ok(pdfText.startsWith('%PDF-1.4'));
  assert.ok(pdfText.includes('TAX INVOICE'));
  assert.ok(pdfText.includes('BILL TO \\(BUYER DETAILS\\)'));
  assert.ok(pdfText.includes('BICYCLE / E-CYCLE'));
  assert.ok(pdfText.includes('FRAME /'));
  assert.ok(pdfText.includes('BATTERY /'));
  assert.ok(pdfText.includes('TAXABLE'));
  assert.ok(pdfText.includes('HSN SUMMARY'));
  assert.ok(pdfText.includes('GRAND TOTAL'));
  assert.ok(pdfText.includes('AMOUNT CHARGEABLE \\(IN WORDS\\)'));
  assert.ok(pdfText.includes('Paid / Received'));
  assert.ok(pdfText.includes('Due'));

  // Cross-firm blocked for Firm B (404)
  const firmBToken = jwt.sign({ user_id: s.ownerUserId, owner_id: s.ownerId, shop_id: s.shopId, firm_id: s.firmBId, role: 'OWNER' }, JWT_SECRET, { expiresIn: '1h' });
  const crossFirm = await apiReq(`/api/sales/invoices/${invId}/pdf`, { token: firmBToken, firmId: s.firmBId });
  assert.equal(crossFirm.status, 404);

  // Invalid mobile override returns 400
  const badMob = await apiReq(`/api/sales/invoices/${invId}/send-whatsapp`, {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { mobile: '12345' },
  });
  assert.equal(badMob.status, 400);

  // Valid +91 mobile returns fallback payload cleanly with CyclePro_<INV_NO>.pdf naming
  const waOk = await apiReq(`/api/sales/invoices/${invId}/send-whatsapp`, {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { mobile: '+91 98765 43210' },
  });
  assert.equal(waOk.status, 200);
  assert.equal(waOk.json.ok, true);
  assert.equal(waOk.json.filename, 'CyclePro_INV-TC-001.pdf');
  assert.equal(waOk.json.normalized_mobile, '919876543210');
  assert.ok(waOk.json.wa_url.startsWith('https://wa.me/919876543210?text='));
  assert.equal(waOk.json.pdf_url, `/api/sales/invoices/${invId}/pdf`);

  // Verify RET/26-27/0001 -> CyclePro_RET_26-27_0001.pdf
  const { getInvoicePdfFilename } = require('../src/utils/invoicePdfGenerator');
  assert.equal(getInvoicePdfFilename({ invoice_no: 'RET/26-27/0001' }), 'CyclePro_RET_26-27_0001.pdf');
});

test('Cycle PO -> Edit totals -> GRN validation -> AVAILABLE cycle_units & transport/POD & idempotency', async () => {
  const s1 = await seedShop('CYC1');
  const s2 = await seedShop('CYC2');

  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,$3,'Hero Cycle Corp','Hero Cycle Corp','9844556677','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s1.shopId, s1.firmAId]
    )
  ).rows[0].id;

  const varRes = await apiReq('/api/masters/variants', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      model_name: 'E-Sprint Pro',
      brand_name: 'Hero',
      category_name: 'E-Cycle',
      hsn_code: '87116010',
      gst_rate: 5,
      size: '27.5T',
      color: 'Matte Blue',
      mrp: 32000,
      default_selling_price: 29500,
      is_electric: true,
    },
  });
  assert.equal(varRes.status, 201);
  const variantId = varRes.json.variant.id;

  // Create CYCLE PO using `rate` alias — totals must never be 0.00
  const poCreate = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      status: 'DRAFT',
      gst_mode: 'REGULAR',
      items: [
        {
          item_scope: 'CYCLE',
          variant_id: variantId,
          item_name: 'Hero E-Sprint Pro 27.5T Matte Blue',
          unit_code: 'PC',
          ordered_qty: 2,
          rate: 8000,
          gst_rate: 5,
          selling_price: 29500,
        },
      ],
    },
  });
  assert.equal(poCreate.status, 201);
  const po = poCreate.json.purchase_order;
  assert.equal(Number(po.subtotal), 16000);
  assert.equal(Number(po.gst_total), 800);
  assert.equal(Number(po.total_amount), 16800);
  assert.equal(Number(po.items[0].unit_rate), 8000);

  // Edit PO rate via PATCH and verify total recomputed
  const poEdit = await apiReq(`/api/purchases/orders/${po.id}`, {
    method: 'PATCH',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      items: [
        {
          id: po.items[0].id,
          item_scope: 'CYCLE',
          variant_id: variantId,
          item_name: 'Hero E-Sprint Pro 27.5T Matte Blue',
          unit_code: 'PC',
          ordered_qty: 2,
          unit_rate: 8500,
          gst_rate: 5,
          selling_price: 29500,
        },
      ],
    },
  });
  assert.equal(poEdit.status, 200);
  assert.equal(Number(poEdit.json.purchase_order.subtotal), 17000);
  assert.equal(Number(poEdit.json.purchase_order.gst_total), 850);
  assert.equal(Number(poEdit.json.purchase_order.total_amount), 17850);

  // RBAC & cross-shop on PATCH
  assert.equal((await apiReq(`/api/purchases/orders/${po.id}`, { method: 'PATCH', token: s1.staffToken, body: { notes: 'x' } })).status, 403);
  assert.equal((await apiReq(`/api/purchases/orders/${po.id}`, { method: 'PATCH', token: s2.ownerToken, body: { notes: 'x' } })).status, 404);

  // Zero stock before GRN
  assert.equal(Number((await pool.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [s1.shopId])).rows[0].cnt), 0);

  // Missing frame numbers -> 400 FRAME_NUMBERS_REQUIRED
  const badFrames = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: `cyc-bad-${Date.now()}`,
      invoice_number: 'CYC-INV-BAD',
      items: [{ po_item_id: po.items[0].id, variant_id: variantId, received_qty: 2, damaged_qty: 0, unit_rate: 8500, gst_rate: 5, units: [] }],
    },
  });
  assert.equal(badFrames.status, 400);
  assert.equal(badFrames.json.code, 'FRAME_NUMBERS_REQUIRED');

  // Duplicate frame numbers in payload -> 409 DUPLICATE_FRAME
  const dupPayload = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: `cyc-dup-${Date.now()}`,
      invoice_number: 'CYC-INV-DUP',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 8500,
          gst_rate: 5,
          units: [{ frame_number: 'FRM-DUP-1' }, { frame_number: 'frm-dup-1' }],
        },
      ],
    },
  });
  assert.equal(dupPayload.status, 409);
  assert.equal(dupPayload.json.code, 'DUPLICATE_FRAME');

  // Still zero stock after rejected GRNs
  assert.equal(Number((await pool.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [s1.shopId])).rows[0].cnt), 0);

  // E-Cycle missing battery_no / motor_no -> 400 ECYCLE_SERIALS_REQUIRED
  const missingBat = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: `cyc-nobat-${Date.now()}`,
      invoice_number: 'CYC-INV-NOBAT',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 8500,
          gst_rate: 5,
          units: [
            { frame_number: 'FRM-NB-1', motor_no: 'MOT-NB-1' },
            { frame_number: 'FRM-NB-2', battery_no: 'BAT-NB-2', motor_no: 'MOT-NB-2' },
          ],
        },
      ],
    },
  });
  assert.equal(missingBat.status, 400);
  assert.equal(missingBat.json.code, 'ECYCLE_SERIALS_REQUIRED');

  // E-Cycle duplicate battery_no in payload -> 409 DUPLICATE_BATTERY_NO
  const dupBat = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: `cyc-dupbat-${Date.now()}`,
      invoice_number: 'CYC-INV-DUPBAT',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 8500,
          gst_rate: 5,
          units: [
            { frame_number: 'FRM-DB-1', battery_no: 'BAT-DUP-1', motor_no: 'MOT-DB-1' },
            { frame_number: 'FRM-DB-2', battery_no: 'bat-dup-1', motor_no: 'MOT-DB-2' },
          ],
        },
      ],
    },
  });
  assert.equal(dupBat.status, 409);
  assert.equal(dupBat.json.code, 'DUPLICATE_BATTERY_NO');

  // E-Cycle duplicate motor_no in payload -> 409 DUPLICATE_MOTOR_NO
  const dupMot = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: `cyc-dupmot-${Date.now()}`,
      invoice_number: 'CYC-INV-DUPMOT',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 8500,
          gst_rate: 5,
          units: [
            { frame_number: 'FRM-DM-1', battery_no: 'BAT-DM-1', motor_no: 'MOT-DUP-1' },
            { frame_number: 'FRM-DM-2', battery_no: 'BAT-DM-2', motor_no: 'mot-dup-1' },
          ],
        },
      ],
    },
  });
  assert.equal(dupMot.status, 409);
  assert.equal(dupMot.json.code, 'DUPLICATE_MOTOR_NO');

  // Still zero stock after E-Cycle rejected GRNs
  assert.equal(Number((await pool.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [s1.shopId])).rows[0].cnt), 0);

  // Confirm valid Cycle GRN with E-Cycle serials + landing costs + transport/LR/POD
  const f1 = `FRM-PO-${Date.now()}-1`;
  const f2 = `FRM-PO-${Date.now()}-2`;
  const grnKey = `cyc-grn-ok-${Date.now()}`;
  const grnRes = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: grnKey,
      invoice_number: 'HERO-INV-2026-01',
      notes: 'All checked OK',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 8500,
          gst_rate: 5,
          selling_price: 29500,
          mrp: 32000,
          transport_cost_per_unit: 200,
          fitting_cost_per_unit: 150,
          accessories_cost_per_unit: 100,
          units: [
            { frame_number: f1, battery_no: 'BAT-101', motor_no: 'MOT-101', charger_no: 'CHG-101' },
            { frame_number: f2, battery_no: 'BAT-102', motor_no: 'MOT-102', charger_no: 'CHG-102' },
          ],
        },
      ],
      transport: {
        transporter_name: 'VRL Logistics',
        gr_rr_gcn_no: 'LR-998877',
        vehicle_no: 'MH12AB1234',
        origin_city: 'Ludhiana',
        destination_city: 'Pune',
        freight_amount: 400,
        freight_mode: 'TO_PAY',
        pod_status: 'PENDING',
      },
    },
  });
  assert.equal(grnRes.status, 201);
  assert.equal(grnRes.json.po.status, 'RECEIVED');
  assert.equal(grnRes.json.cycle_units.length, 2);
  assert.ok(grnRes.json.cycle_purchase?.id);
  assert.equal(grnRes.json.transport?.gr_rr_gcn_no, 'LR-998877');

  // Verify DB cycle_units rows are AVAILABLE with E-Cycle serials and landing_cost = 8500 + 425 + 200 + 150 + 100 = 9375
  const unitsDb = (
    await pool.query(
      `SELECT frame_number, status, firm_id, variant_id, battery_no, motor_no, charger_no, selling_price, landing_cost
       FROM cycle_units WHERE shop_id = $1 ORDER BY frame_number ASC`,
      [s1.shopId]
    )
  ).rows;
  assert.equal(unitsDb.length, 2);
  assert.equal(unitsDb[0].frame_number, f1);
  assert.equal(unitsDb[0].status, 'AVAILABLE');
  assert.equal(unitsDb[0].firm_id, s1.firmAId);
  assert.equal(unitsDb[0].variant_id, variantId);
  assert.equal(unitsDb[0].battery_no, 'BAT-101');
  assert.equal(unitsDb[0].motor_no, 'MOT-101');
  assert.equal(unitsDb[0].charger_no, 'CHG-101');
  assert.equal(Number(unitsDb[0].selling_price), 29500);
  assert.equal(Number(unitsDb[0].landing_cost), 9375);

  // Verify Stock & Frame No. API exposes the 2 AVAILABLE cycles under Firm A, NOT Firm B
  const stockA = await apiReq('/api/stock/available', { token: s1.ownerToken, firmId: s1.firmAId });
  assert.equal(stockA.status, 200);
  const vRowA = stockA.json.variants.find((v) => v.variant_id === variantId);
  assert.equal(Number(vRowA?.available_frames), 2);

  const firmBToken = jwt.sign({ user_id: s1.ownerUserId, owner_id: s1.ownerId, shop_id: s1.shopId, firm_id: s1.firmBId, role: 'OWNER' }, JWT_SECRET, { expiresIn: '1h' });
  const stockB = await apiReq('/api/stock/available', { token: firmBToken, firmId: s1.firmBId });
  assert.equal(stockB.status, 200);
  const vRowB = stockB.json.variants.find((v) => v.variant_id === variantId);
  assert.equal(Number(vRowB?.available_frames || 0), 0);

  // Verify Transport & POD register includes LR-998877
  const tdRes = await apiReq('/api/purchases/transport', { token: s1.ownerToken, firmId: s1.firmAId });
  assert.equal(tdRes.status, 200);
  assert.ok(tdRes.json.transport.some((t) => t.gr_rr_gcn_no === 'LR-998877' && t.transporter_name === 'VRL Logistics'));

  // Verify invoice PDF renders E-Cycle Battery & Motor serials
  const { buildClassicBoxedHtml, buildInvoicePdfBuffer } = require('../src/utils/invoicePdfGenerator');
  const eCycleInvSample = {
    invoice_no: 'ECY-26-27-0001',
    invoice_date: '2026-12-31',
    invoice_type: 'RETAIL',
    billing_mode: 'GST',
    payment_status: 'PAID',
    subtotal: 28095.24,
    grand_total: 29500,
    paid_amount: 29500,
    balance_amount: 0,
    items: [
      {
        brand_name: 'Hero',
        model_name: 'E-Sprint Pro',
        hsn_code: '87116010',
        frame_number: f1,
        qty: 1,
        selling_price: 29500,
        gst_rate: 5,
        e_cycle_serials_json: { battery_no: 'BAT-101', motor_no: 'MOT-101', charger_no: 'CHG-101' },
      },
    ],
  };
  const eHtml = buildClassicBoxedHtml(eCycleInvSample, { legal_name: 'Firm A', state: 'Maharashtra', state_code: '27' });
  assert.ok(eHtml.includes('Bat: BAT-101'));
  assert.ok(eHtml.includes('Mot: MOT-101'));
  const ePdf = buildInvoicePdfBuffer(eCycleInvSample, { legal_name: 'Firm A', state: 'Maharashtra', state_code: '27' }).toString('utf8');
  assert.ok(ePdf.includes('B:BAT-101'));
  assert.ok(ePdf.includes('M:MOT-101'));

  // Idempotent replay returns 200 and does NOT duplicate cycle_units or purchases
  const replay = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: grnKey,
      invoice_number: 'HERO-INV-2026-01',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 8500,
          gst_rate: 5,
          units: [{ frame_number: f1 }, { frame_number: f2 }],
        },
      ],
    },
  });
  assert.equal(replay.status, 200);
  assert.equal(replay.json.idempotent_replay, true);
  assert.equal(Number((await pool.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [s1.shopId])).rows[0].cnt), 2);
  assert.equal(Number((await pool.query(`SELECT COUNT(*)::int AS cnt FROM purchases WHERE shop_id = $1`, [s1.shopId])).rows[0].cnt), 1);
});

test('NORMAL Cycle PO GRN allows blank frame_number and auto-generates CP-QR fallback with is_auto_serial=true', async () => {
  const s1 = await seedShop('NORM');
  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,$3,'Normal Cycle Co','Normal Cycle Co','9855667788','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s1.shopId, s1.firmAId]
    )
  ).rows[0].id;

  const varRes = await apiReq('/api/masters/variants', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      model_name: 'Bad Attitude',
      brand_name: 'Firefox',
      category_name: 'Cycles',
      hsn_code: '87120010',
      gst_rate: 5,
      size: '27.5T',
      color: 'Red',
      mrp: 15000,
      default_selling_price: 13500,
      is_electric: false,
    },
  });
  assert.equal(varRes.status, 201);
  assert.equal(varRes.json.variant.brand_name, 'Firefox');
  const variantId = varRes.json.variant.id;

  const poCreate = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      status: 'DRAFT',
      gst_mode: 'REGULAR',
      items: [
        {
          item_scope: 'CYCLE',
          variant_id: variantId,
          item_name: 'Firefox Bad Attitude 27.5T Red',
          unit_code: 'PC',
          ordered_qty: 2,
          unit_rate: 9000,
          gst_rate: 5,
        },
      ],
    },
  });
  assert.equal(poCreate.status, 201);
  const po = poCreate.json.purchase_order;

  // Receive with blank frame_number entries — must succeed and auto-generate CP-QR-... fallbacks
  const grnRes = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: {
      idempotency_key: `norm-auto-${Date.now()}`,
      invoice_number: 'FF-INV-001',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 2,
          damaged_qty: 0,
          unit_rate: 9000,
          gst_rate: 5,
          units: [{ frame_number: '' }, { frame_number: '' }],
        },
      ],
    },
  });
  assert.equal(grnRes.status, 201);
  assert.equal(grnRes.json.po.status, 'RECEIVED');
  assert.equal(grnRes.json.cycle_units.length, 2);

  const unitsDb = (
    await pool.query(
      `SELECT frame_number, is_auto_serial, status FROM cycle_units WHERE shop_id = $1 ORDER BY frame_number ASC`,
      [s1.shopId]
    )
  ).rows;
  assert.equal(unitsDb.length, 2);
  assert.ok(unitsDb[0].frame_number.startsWith('CP-QR-'));
  assert.ok(unitsDb[1].frame_number.startsWith('CP-QR-'));
  assert.notEqual(unitsDb[0].frame_number, unitsDb[1].frame_number);
  assert.equal(unitsDb[0].is_auto_serial, true);
  assert.equal(unitsDb[1].is_auto_serial, true);
  assert.equal(unitsDb[0].status, 'AVAILABLE');
});

test('Supplier email optional + meta auto-fill + all 4 Purchase tabs under firm isolation', async () => {
  const s = await seedShop('TABS');
  const firmBToken = jwt.sign(
    { user_id: s.ownerUserId, owner_id: s.ownerId, shop_id: s.shopId, firm_id: s.firmBId, role: 'OWNER' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  // Create supplier WITHOUT email (must succeed) and supplier WITH email
  const supNoEmailRes = await apiReq('/api/purchases/suppliers', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { name: 'No Email Sup', phone: '9876500001', state: 'Maharashtra', supply_scope: 'CYCLE' },
  });
  assert.equal(supNoEmailRes.status, 201);
  assert.equal(supNoEmailRes.json.supplier.email, null);

  const supEmailRes = await apiReq('/api/purchases/suppliers', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { name: 'With Email Sup', phone: '9876500002', email: 'orders@withemail.test', state: 'Maharashtra', supply_scope: 'CYCLE' },
  });
  assert.equal(supEmailRes.status, 201);
  assert.equal(supEmailRes.json.supplier.email, 'orders@withemail.test');

  // Verify /api/purchases/meta exposes both phone/mobile and email for PO auto-fill
  const metaRes = await apiReq('/api/purchases/meta', { token: s.ownerToken, firmId: s.firmAId });
  assert.equal(metaRes.status, 200);
  const mNoEmail = metaRes.json.suppliers.find((x) => x.id === supNoEmailRes.json.supplier.id);
  const mWithEmail = metaRes.json.suppliers.find((x) => x.id === supEmailRes.json.supplier.id);
  assert.equal(mNoEmail.email, null);
  assert.equal(mNoEmail.phone, '9876500001');
  assert.equal(mWithEmail.email, 'orders@withemail.test');

  // Create variant & purchase with short-received (invoiced 2, received 1) + transport
  const varRes = await apiReq('/api/masters/variants', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      model_name: 'TabCheck Bike',
      brand_name: 'Hero',
      category_name: 'Cycles',
      size: '26T',
      color: 'Black',
      mrp: 12000,
      default_selling_price: 10500,
    },
  });
  assert.equal(varRes.status, 201);
  const variantId = varRes.json.variant.id;

  const purRes = await apiReq('/api/purchases', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supEmailRes.json.supplier.id,
      invoice_number: `TAB-INV-${Date.now()}`,
      invoice_date: '2026-12-31',
      credit_days: 30,
      items: [
        {
          variant_id: variantId,
          invoiced_qty: 2,
          received_qty: 1,
          unit_price: 7000,
          gst_rate: 5,
          units: [{ frame_number: `TAB-FRM-${Date.now()}` }],
        },
      ],
      transport: {
        transporter_name: 'BlueDart Test',
        gr_rr_gcn_no: 'LR-TAB-001',
        vehicle_no: 'MH14XY9999',
        freight_amount: 250,
      },
    },
  });
  assert.equal(purRes.status, 201);
  const unitId = purRes.json.cycle_units[0].id;
  const transportId = purRes.json.transport.id;

  // 1) Purchase Register: Firm A sees it, Firm B does not
  const regA = await apiReq('/api/purchases', { token: s.ownerToken, firmId: s.firmAId });
  const regB = await apiReq('/api/purchases', { token: firmBToken, firmId: s.firmBId });
  assert.equal(regA.status, 200);
  assert.equal(regA.json.purchases.length, 1);
  assert.equal(regB.status, 200);
  assert.equal(regB.json.purchases.length, 0);

  // 2) Short Received: Firm A sees 1 short row, Firm B sees 0
  const shortA = await apiReq('/api/purchases/short-received', { token: s.ownerToken, firmId: s.firmAId });
  const shortB = await apiReq('/api/purchases/short-received', { token: firmBToken, firmId: s.firmBId });
  assert.equal(shortA.status, 200);
  assert.equal(shortA.json.short_received.length, 1);
  assert.equal(Number(shortA.json.short_received[0].short_qty), 1);
  assert.equal(shortB.status, 200);
  assert.equal(shortB.json.short_received.length, 0);

  // 3) Transport & POD: Firm A sees row & marks POD RECEIVED, Firm B sees 0
  const tdA = await apiReq('/api/purchases/transport', { token: s.ownerToken, firmId: s.firmAId });
  const tdB = await apiReq('/api/purchases/transport', { token: firmBToken, firmId: s.firmBId });
  assert.equal(tdA.status, 200);
  assert.equal(tdA.json.transport.length, 1);
  assert.equal(tdB.status, 200);
  assert.equal(tdB.json.transport.length, 0);

  const podRes = await apiReq(`/api/purchases/transport/${transportId}/pod`, {
    method: 'PATCH',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { pod_date: '2026-12-31' },
  });
  assert.equal(podRes.status, 200);
  assert.equal(podRes.json.transport.pod_status, 'RECEIVED');

  // 4) Purchase Returns: Firm A creates & lists return, Firm B sees 0
  const retCreate = await apiReq('/api/purchases/returns', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { cycle_unit_id: unitId, reason: 'Paint scratch on transit', return_amount: 7350, credit_note_no: 'CN-TAB-01' },
  });
  assert.equal(retCreate.status, 201);

  const retA = await apiReq('/api/purchases/returns', { token: s.ownerToken, firmId: s.firmAId });
  const retB = await apiReq('/api/purchases/returns', { token: firmBToken, firmId: s.firmBId });
  assert.equal(retA.status, 200);
  assert.equal(retA.json.returns.length, 1);
  assert.equal(retA.json.returns[0].credit_note_no, 'CN-TAB-01');
  assert.equal(retB.status, 200);
  assert.equal(retB.json.returns.length, 0);
});

test('PO Email: clean HTML table + plain-text fallback (no asterisks) + shop owner replyTo/from routing', async () => {
  const { buildPoTextMessage, buildPoHtmlMessage, resolvePoSenderInfo } = require('../src/services/purchaseOrders.service');

  const poSample = {
    po_no: 'PO-2026-0099',
    status: 'SENT',
    gst_mode: 'REGULAR',
    supplier_name: 'Apex Bikes <Demo>',
    supplier_phone: '9822001122',
    supplier_email: 'sales@apex.test',
    supplier_state: 'Maharashtra',
    subtotal: 1200,
    gst_total: 216,
    total_amount: 1416,
    notes: 'Deliver before 5 PM & share LR',
  };
  const itemsSample = [
    { item_name: 'Pedal Pair', sku: 'PED-PR-9', hsn_code: '87149990', item_scope: 'SPARE_PARTS', unit_code: 'PR', ordered_qty: 10, unit_rate: 120, gst_rate: 18 },
  ];
  const firmSample = { legal_name: 'Pawar Cycle Works', gstin: '27ABCDE1234F1Z5', address: 'MG Road, Pune' };
  const shopSample = { name: 'Pawar Shop', phone: '9811002233', email: 'owner@pawarcycle.test' };

  const text = buildPoTextMessage(poSample, itemsSample, shopSample.name, firmSample, shopSample.email);
  assert.ok(!text.includes('*'), 'Plain-text email must not contain raw markdown asterisks');
  assert.ok(text.includes('Purchase Order: PO-2026-0099'));
  assert.ok(text.includes('Pawar Cycle Works'));
  assert.ok(text.includes('Reply-To: owner@pawarcycle.test'));
  assert.ok(text.includes('10 PR (20 PC)'));
  assert.ok(text.includes('Total Amount: Rs.1416.00'));

  const html = buildPoHtmlMessage(poSample, itemsSample, shopSample, firmSample, shopSample.email);
  assert.ok(html.includes('<table'));
  assert.ok(html.includes('Pawar Cycle Works'));
  assert.ok(html.includes('27ABCDE1234F1Z5'));
  assert.ok(html.includes('PO-2026-0099'));
  assert.ok(html.includes('Apex Bikes &lt;Demo&gt;'), 'Must escape HTML in supplier name');
  assert.ok(html.includes('Deliver before 5 PM &amp; share LR'));
  assert.ok(html.includes('10 PR (20 PC)'));
  assert.ok(html.includes('Rs.1416.00'));
  assert.ok(html.includes('owner@pawarcycle.test'));

  // DMARC/SPF-safe default: replyTo is owner, from stays configured SMTP sender with firm display name
  const safeSender = resolvePoSenderInfo({
    shop: shopSample,
    firm: firmSample,
    ownerEmail: 'owner@pawarcycle.test',
    smtpFrom: 'noreply@anvisoftwaresolutions.in',
    allowOwnerFrom: false,
  });
  assert.equal(safeSender.from, '"Pawar Cycle Works" <noreply@anvisoftwaresolutions.in>');
  assert.equal(safeSender.replyTo, '"Pawar Cycle Works" <owner@pawarcycle.test>');

  // Explicit opt-in allows owner email as From
  const directSender = resolvePoSenderInfo({
    shop: shopSample,
    firm: firmSample,
    ownerEmail: 'owner@pawarcycle.test',
    smtpFrom: 'noreply@anvisoftwaresolutions.in',
    allowOwnerFrom: true,
  });
  assert.equal(directSender.from, '"Pawar Cycle Works" <owner@pawarcycle.test>');
  assert.equal(directSender.replyTo, '"Pawar Cycle Works" <owner@pawarcycle.test>');

  // End-to-end dispatch endpoint returns clean text, HTML, and owner reply_to
  const s = await seedShop('MAIL');
  await pool.query(`UPDATE shops SET email = 'shopowner-mail@cyclepro.test' WHERE id = $1`, [s.shopId]);
  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, email, state, supply_scope)
       VALUES ($1,$2,$3,'Mail Sup','Mail Sup','9812345678','vendor@mail.test','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s.shopId, s.firmAId]
    )
  ).rows[0].id;
  const poRes = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      items: [{ item_scope: 'CYCLE', item_name: 'City Bike', unit_code: 'PC', ordered_qty: 2, unit_rate: 5000, gst_rate: 5 }],
    },
  });
  assert.equal(poRes.status, 201);
  const mailRes = await apiReq(`/api/purchases/orders/${poRes.json.purchase_order.id}/dispatch`, {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { channel: 'EMAIL' },
  });
  assert.equal(mailRes.status, 200);
  assert.ok(mailRes.json.reply_to.includes('shopowner-mail@cyclepro.test'));
  assert.ok(!mailRes.json.message.includes('*'));
  assert.ok(mailRes.json.html.includes('<table'));
  assert.ok(mailRes.json.html.includes('shopowner-mail@cyclepro.test'));
  assert.equal(mailRes.json.dispatch_logs[0].reply_to, 'shopowner-mail@cyclepro.test');
});

test('PO WhatsApp: clean message (no asterisks), owner contact, WA_LINK/RELAY/META_CLOUD & firm isolation', async () => {
  const { buildPoWhatsAppMessage } = require('../src/services/purchaseOrders.service');

  const poSample = {
    po_no: 'PO-WA-2026-01',
    status: 'SENT',
    gst_mode: 'REGULAR',
    supplier_name: 'Hero *Distributors*',
    supplier_phone: '9822112233',
    supplier_email: 'hero@dist.test',
    subtotal: 10000,
    gst_total: 500,
    total_amount: 10500,
    notes: 'Urgent *dispatch*',
  };
  const itemsSample = [
    { item_name: 'Pedal Pair', sku: 'PED-2', item_scope: 'SPARE_PARTS', unit_code: 'PR', ordered_qty: 2, unit_rate: 500, gst_rate: 18 },
  ];
  const firmSample = { legal_name: 'Pawar Cycle Works', gstin: '27ABCDE1234F1Z5', address: 'MG Road, Pune' };
  const shopSample = { name: 'Pawar Shop', phone: '9811002233', email: 'owner@pawar.test' };

  const waMsg = buildPoWhatsAppMessage(poSample, itemsSample, shopSample, firmSample, shopSample.email, shopSample.phone);
  assert.ok(!waMsg.includes('*'), 'WhatsApp message must not contain stray/malformed asterisks');
  assert.ok(waMsg.includes('Purchase Order: PO-WA-2026-01'));
  assert.ok(waMsg.includes('Date: '));
  assert.ok(waMsg.includes('--------------------'));
  assert.ok(waMsg.includes('Pawar Cycle Works'));
  assert.ok(waMsg.includes('27ABCDE1234F1Z5'));
  assert.ok(waMsg.includes('MG Road, Pune'));
  assert.ok(waMsg.includes('Contact Phone: 9811002233'));
  assert.ok(waMsg.includes('Reply-To: owner@pawar.test'));
  assert.ok(waMsg.includes('2 PR (4 PC)'));
  assert.ok(waMsg.includes('Total Amount: Rs.10500.00'));
  assert.ok(waMsg.includes('Please confirm availability & dispatch. Reply to: 9811002233 | owner@pawar.test'));

  // Partial PO context includes Received | Damaged | Pending
  const partialWa = buildPoWhatsAppMessage(
    { ...poSample, status: 'PARTIAL', created_at: '2026-12-31T10:00:00Z' },
    [{ ...itemsSample[0], ordered_qty: 5, received_qty: 2, damaged_qty: 1 }],
    shopSample,
    firmSample,
    shopSample.email,
    shopSample.phone
  );
  assert.ok(partialWa.includes('Date: 2026-12-31'));
  assert.ok(partialWa.includes('Received: 2 | Damaged: 1 | Pending: 2'));
  assert.ok(!partialWa.includes('*'));

  const s = await seedShop('WA');
  await pool.query(`UPDATE shops SET email = 'wa-owner@cyclepro.test', phone = '9898001122' WHERE id = $1`, [s.shopId]);
  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, email, state, supply_scope)
       VALUES ($1,$2,$3,'WA Sup','WA Sup','+91 98234 56789','wa@sup.test','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s.shopId, s.firmAId]
    )
  ).rows[0].id;
  const poRes = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      items: [{ item_scope: 'CYCLE', item_name: 'Roadster 26T', unit_code: 'PC', ordered_qty: 1, unit_rate: 6000, gst_rate: 5 }],
    },
  });
  assert.equal(poRes.status, 201);
  const poId = poRes.json.purchase_order.id;

  // Firm B isolation: 404
  const firmBToken = jwt.sign(
    { user_id: s.ownerUserId, owner_id: s.ownerId, shop_id: s.shopId, firm_id: s.firmBId, role: 'OWNER' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
  const crossFirm = await apiReq(`/api/purchases/orders/${poId}/dispatch`, {
    method: 'POST',
    token: firmBToken,
    firmId: s.firmBId,
    body: { channel: 'WHATSAPP' },
  });
  assert.equal(crossFirm.status, 404);

  const origFetch = global.fetch;
  const origEnv = {
    cloudId: process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID,
    cloudTok: process.env.WHATSAPP_CLOUD_ACCESS_TOKEN,
    relayUrl: process.env.WHATSAPP_RELAY_URL,
    relayTok: process.env.WHATSAPP_RELAY_TOKEN,
  };
  try {
    // 1) WA_LINK fallback (no Cloud/Relay env)
    delete process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID;
    delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
    delete process.env.WHATSAPP_RELAY_URL;
    delete process.env.WHATSAPP_RELAY_TOKEN;

    const waFallback = await apiReq(`/api/purchases/orders/${poId}/dispatch`, {
      method: 'POST',
      token: s.ownerToken,
      firmId: s.firmAId,
      body: { channel: 'WHATSAPP' },
    });
    assert.equal(waFallback.status, 200);
    assert.equal(waFallback.json.mode, 'WA_LINK');
    assert.equal(waFallback.json.to, '919823456789');
    assert.equal(waFallback.json.owner_email, 'wa-owner@cyclepro.test');
    assert.equal(waFallback.json.owner_phone, '9898001122');
    assert.ok(waFallback.json.wa_url.startsWith('https://wa.me/919823456789?text='));
    assert.ok(!waFallback.json.message.includes('*'));
    const log1 = waFallback.json.dispatch_logs[waFallback.json.dispatch_logs.length - 1];
    assert.equal(log1.mode, 'WA_LINK');
    assert.equal(log1.owner_email, 'wa-owner@cyclepro.test');
    assert.equal(log1.owner_phone, '9898001122');
    assert.ok(log1.message.includes('Roadster 26T'));

    // 2) RELAY path (mocked fetch)
    process.env.WHATSAPP_RELAY_URL = 'https://relay.example.test/send';
    process.env.WHATSAPP_RELAY_TOKEN = 'test-relay-token';
    let relayPayload = null;
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://relay.example.test/')) {
        relayPayload = JSON.parse(opts.body);
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return origFetch(url, opts);
    };
    const waRelay = await apiReq(`/api/purchases/orders/${poId}/dispatch`, {
      method: 'POST',
      token: s.ownerToken,
      firmId: s.firmAId,
      body: { channel: 'WHATSAPP' },
    });
    assert.equal(waRelay.status, 200);
    assert.equal(waRelay.json.mode, 'RELAY');
    assert.equal(relayPayload.to, '919823456789');
    assert.equal(relayPayload.owner_email, 'wa-owner@cyclepro.test');
    assert.equal(relayPayload.owner_phone, '9898001122');

    // 3) META_CLOUD path (mocked fetch)
    process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID = '123456789';
    process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = 'test-cloud-token';
    let metaPayload = null;
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://graph.facebook.com/')) {
        metaPayload = JSON.parse(opts.body);
        return { ok: true, status: 200, json: async () => ({ messages: [{ id: 'wamid.1' }] }) };
      }
      return origFetch(url, opts);
    };
    const waMeta = await apiReq(`/api/purchases/orders/${poId}/dispatch`, {
      method: 'POST',
      token: s.ownerToken,
      firmId: s.firmAId,
      body: { channel: 'WHATSAPP' },
    });
    assert.equal(waMeta.status, 200);
    assert.equal(waMeta.json.mode, 'META_CLOUD');
    assert.equal(metaPayload.messaging_product, 'whatsapp');
    assert.equal(metaPayload.to, '919823456789');
    assert.ok(!metaPayload.text.body.includes('*'));
  } finally {
    global.fetch = origFetch;
    if (origEnv.cloudId === undefined) delete process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID; else process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID = origEnv.cloudId;
    if (origEnv.cloudTok === undefined) delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN; else process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = origEnv.cloudTok;
    if (origEnv.relayUrl === undefined) delete process.env.WHATSAPP_RELAY_URL; else process.env.WHATSAPP_RELAY_URL = origEnv.relayUrl;
    if (origEnv.relayTok === undefined) delete process.env.WHATSAPP_RELAY_TOKEN; else process.env.WHATSAPP_RELAY_TOKEN = origEnv.relayTok;
  }
});

test('PO Cancel & Draft Delete: RBAC 403, cross-shop/firm 404, RECEIVED 409, SENT delete 409', async () => {
  const s1 = await seedShop('CNL1');
  const s2 = await seedShop('CNL2');
  const firmBToken = jwt.sign(
    { user_id: s1.ownerUserId, owner_id: s1.ownerId, shop_id: s1.shopId, firm_id: s1.firmBId, role: 'OWNER' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,$3,'Cancel Sup','Cancel Sup','9811223344','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s1.shopId, s1.firmAId]
    )
  ).rows[0].id;

  const makePo = async (status = 'DRAFT') => {
    const r = await apiReq('/api/purchases/orders', {
      method: 'POST',
      token: s1.ownerToken,
      firmId: s1.firmAId,
      body: {
        supplier_id: supId,
        scope: 'CYCLE',
        status,
        items: [{ item_scope: 'CYCLE', item_name: 'Test Cycle', unit_code: 'PC', ordered_qty: 1, unit_rate: 5000, gst_rate: 5 }],
      },
    });
    assert.equal(r.status, 201);
    return r.json.purchase_order;
  };

  const draftPo = await makePo('DRAFT');
  const sentPo = await makePo('SENT');
  const recPo = await makePo('SENT');

  // Force recPo status to RECEIVED for guard verification
  await pool.query(`UPDATE purchase_orders SET status = 'RECEIVED' WHERE id = $1`, [recPo.id]);

  // Invalid UUID -> 400
  assert.equal((await apiReq('/api/purchases/orders/not-uuid/cancel', { method: 'POST', token: s1.ownerToken })).status, 400);
  assert.equal((await apiReq('/api/purchases/orders/not-uuid', { method: 'DELETE', token: s1.ownerToken })).status, 400);

  // EMPLOYEE RBAC -> 403
  assert.equal((await apiReq(`/api/purchases/orders/${draftPo.id}/cancel`, { method: 'POST', token: s1.staffToken, body: { reason: 'nope' } })).status, 403);
  assert.equal((await apiReq(`/api/purchases/orders/${draftPo.id}`, { method: 'DELETE', token: s1.staffToken })).status, 403);

  // Cross-shop / cross-firm -> 404
  assert.equal((await apiReq(`/api/purchases/orders/${draftPo.id}/cancel`, { method: 'POST', token: s2.ownerToken, body: { reason: 'x' } })).status, 404);
  assert.equal((await apiReq(`/api/purchases/orders/${draftPo.id}`, { method: 'DELETE', token: s2.ownerToken })).status, 404);
  assert.equal((await apiReq(`/api/purchases/orders/${draftPo.id}/cancel`, { method: 'POST', token: firmBToken, firmId: s1.firmBId, body: { reason: 'x' } })).status, 404);
  assert.equal((await apiReq(`/api/purchases/orders/${draftPo.id}`, { method: 'DELETE', token: firmBToken, firmId: s1.firmBId })).status, 404);

  // RECEIVED PO -> 409 on both cancel and delete
  const cnlRec = await apiReq(`/api/purchases/orders/${recPo.id}/cancel`, { method: 'POST', token: s1.ownerToken, firmId: s1.firmAId, body: { reason: 'try' } });
  assert.equal(cnlRec.status, 409);
  const delRec = await apiReq(`/api/purchases/orders/${recPo.id}`, { method: 'DELETE', token: s1.ownerToken, firmId: s1.firmAId });
  assert.equal(delRec.status, 409);

  // SENT PO -> delete rejected (409), cancel succeeds (200) with reason logged
  assert.equal((await apiReq(`/api/purchases/orders/${sentPo.id}`, { method: 'DELETE', token: s1.ownerToken, firmId: s1.firmAId })).status, 409);
  const cnlSent = await apiReq(`/api/purchases/orders/${sentPo.id}/cancel`, {
    method: 'POST',
    token: s1.ownerToken,
    firmId: s1.firmAId,
    body: { reason: 'Supplier out of stock' },
  });
  assert.equal(cnlSent.status, 200);
  assert.equal(cnlSent.json.purchase_order.status, 'CANCELLED');
  assert.ok(cnlSent.json.purchase_order.notes.includes('Supplier out of stock'));
  assert.ok(cnlSent.json.purchase_order.dispatch_logs.some((l) => l.action === 'CANCELLED' && l.reason === 'Supplier out of stock'));

  // DRAFT PO -> delete succeeds (200) and row is gone
  const delDraft = await apiReq(`/api/purchases/orders/${draftPo.id}`, { method: 'DELETE', token: s1.ownerToken, firmId: s1.firmAId });
  assert.equal(delDraft.status, 200);
  assert.equal(delDraft.json.deleted_id, draftPo.id);
  const left = (await pool.query(`SELECT COUNT(*)::int AS cnt FROM purchase_orders WHERE id = $1`, [draftPo.id])).rows[0].cnt;
  assert.equal(left, 0);
});

test('CYCLE PO GRN short/damaged receipt populates GET /api/purchases/short-received with Firm A/B isolation', async () => {
  const s = await seedShop('SHRT');
  const firmBToken = jwt.sign(
    { user_id: s.ownerUserId, owner_id: s.ownerId, shop_id: s.shopId, firm_id: s.firmBId, role: 'OWNER' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,$3,'Short Sup','Short Sup','9866778899','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s.shopId, s.firmAId]
    )
  ).rows[0].id;

  const varRes = await apiReq('/api/masters/variants', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      model_name: 'ShortTest Bike',
      brand_name: 'Hero',
      category_name: 'Cycles',
      size: '26T',
      color: 'Blue',
      mrp: 11000,
      default_selling_price: 9800,
    },
  });
  assert.equal(varRes.status, 201);
  const variantId = varRes.json.variant.id;

  const poRes = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      items: [{ item_scope: 'CYCLE', variant_id: variantId, item_name: 'Hero ShortTest 26T Blue', unit_code: 'PC', ordered_qty: 3, unit_rate: 7000, gst_rate: 5 }],
    },
  });
  assert.equal(poRes.status, 201);
  const po = poRes.json.purchase_order;

  // Receive 1 good + 1 damaged (1 short) -> purchase_items.invoiced_qty=3, received_qty=1, short_qty=2
  const grnRes = await apiReq(`/api/purchases/orders/${po.id}/receive`, {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      idempotency_key: `po-short-${Date.now()}`,
      invoice_number: 'SHORT-PO-INV-1',
      items: [
        {
          po_item_id: po.items[0].id,
          variant_id: variantId,
          received_qty: 1,
          damaged_qty: 1,
          unit_rate: 7000,
          gst_rate: 5,
          units: [{ frame_number: `SHRT-FRM-${Date.now()}` }],
        },
      ],
    },
  });
  assert.equal(grnRes.status, 201);
  assert.equal(grnRes.json.po.status, 'PARTIAL');
  assert.equal(grnRes.json.cycle_units.length, 1);

  const shortA = await apiReq('/api/purchases/short-received', { token: s.ownerToken, firmId: s.firmAId });
  assert.equal(shortA.status, 200);
  assert.equal(shortA.json.short_received.length, 1);
  assert.equal(Number(shortA.json.short_received[0].invoiced_qty), 3);
  assert.equal(Number(shortA.json.short_received[0].received_qty), 1);
  assert.equal(Number(shortA.json.short_received[0].short_qty), 2);

  const shortB = await apiReq('/api/purchases/short-received', { token: firmBToken, firmId: s.firmBId });
  assert.equal(shortB.status, 200);
  assert.equal(shortB.json.short_received.length, 0);

  // Zero-received CYCLE PO GRN (e.g. ordered 1, received 0, damaged 0) still appears in short-received
  const zeroPoRes = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      items: [{ item_scope: 'CYCLE', variant_id: variantId, item_name: 'sert', unit_code: 'PC', ordered_qty: 1, unit_rate: 7000, gst_rate: 5 }],
    },
  });
  assert.equal(zeroPoRes.status, 201);
  const zeroPo = zeroPoRes.json.purchase_order;

  const zeroGrnRes = await apiReq(`/api/purchases/orders/${zeroPo.id}/receive`, {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      idempotency_key: `po-zero-short-${Date.now()}`,
      items: [
        {
          po_item_id: zeroPo.items[0].id,
          variant_id: variantId,
          received_qty: 0,
          damaged_qty: 0,
          unit_rate: 7000,
          gst_rate: 5,
        },
      ],
    },
  });
  assert.equal(zeroGrnRes.status, 201);
  assert.equal(zeroGrnRes.json.po.status, 'PARTIAL');

  const shortA2 = await apiReq('/api/purchases/short-received', { token: s.ownerToken, firmId: s.firmAId });
  assert.equal(shortA2.status, 200);
  // 1 existing partial PURCHASE row (not double-counted) + 1 new zero-received PO row
  assert.equal(shortA2.json.short_received.length, 2);
  const zeroRow = shortA2.json.short_received.find((r) => r.po_id === zeroPo.id);
  assert.ok(zeroRow, 'Zero-received PO item must appear in short-received register');
  assert.equal(zeroRow.source_type, 'PO');
  assert.equal(Number(zeroRow.invoiced_qty), 1);
  assert.equal(Number(zeroRow.received_qty), 0);
  assert.equal(Number(zeroRow.short_qty), 1);

  const shortB2 = await apiReq('/api/purchases/short-received', { token: firmBToken, firmId: s.firmBId });
  assert.equal(shortB2.status, 200);
  assert.equal(shortB2.json.short_received.length, 0);
});

test('Direct-stock Purchase Return resolves default supplier + Transport & POD validation/firm isolation', async () => {
  const s = await seedShop('RET');
  const firmBToken = jwt.sign(
    { user_id: s.ownerUserId, owner_id: s.ownerId, shop_id: s.shopId, firm_id: s.firmBId, role: 'OWNER' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );

  // Shop with no suppliers -> direct unit return fails cleanly with 400
  const varRes = await apiReq('/api/masters/variants', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      model_name: 'DirectRet Bike',
      brand_name: 'Hero',
      category_name: 'Cycles',
      size: '26T',
      color: 'Green',
      mrp: 10000,
      default_selling_price: 9000,
    },
  });
  assert.equal(varRes.status, 201);
  const variantId = varRes.json.variant.id;

  const directUnitId = crypto.randomUUID();
  await pool.query(
    `INSERT INTO cycle_units (id, shop_id, firm_id, variant_id, frame_number, purchase_price, selling_price, mrp, status)
     VALUES ($1,$2,$3,$4,$5,6000,9000,10000,'AVAILABLE')`,
    [directUnitId, s.shopId, s.firmAId, variantId, `DIR-RET-${Date.now()}`]
  );

  const noSupRet = await apiReq('/api/purchases/returns', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { cycle_unit_id: directUnitId, reason: 'Defective frame', return_amount: 6000 },
  });
  assert.equal(noSupRet.status, 400);

  // Add default supplier for Firm A -> direct return auto-resolves it and succeeds (201)
  const supId = (
    await pool.query(
      `INSERT INTO suppliers (id, shop_id, firm_id, name, supplier_name, phone, state, supply_scope)
       VALUES ($1,$2,$3,'Default Ret Sup','Default Ret Sup','9811998877','Maharashtra','CYCLE') RETURNING id`,
      [crypto.randomUUID(), s.shopId, s.firmAId]
    )
  ).rows[0].id;

  const okRet = await apiReq('/api/purchases/returns', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: { cycle_unit_id: directUnitId, reason: 'Defective frame', return_amount: 6000, credit_note_no: 'CN-DIR-1' },
  });
  assert.equal(okRet.status, 201);
  assert.equal(okRet.json.purchase_return.supplier_id, supId);

  // Firm A sees the return, Firm B sees 0
  const retA = await apiReq('/api/purchases/returns', { token: s.ownerToken, firmId: s.firmAId });
  const retB = await apiReq('/api/purchases/returns', { token: firmBToken, firmId: s.firmBId });
  assert.equal(retA.json.returns.length, 1);
  assert.equal(retB.json.returns.length, 0);

  // Transport & POD guards: bad UUID (400), bad date (400), Firm B cross-firm (404)
  assert.equal((await apiReq('/api/purchases/transport/not-a-uuid/pod', { method: 'PATCH', token: s.ownerToken, firmId: s.firmAId })).status, 400);
  const purRes = await apiReq('/api/purchases', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supId,
      invoice_number: `TD-INV-${Date.now()}`,
      invoice_date: '2026-12-31',
      items: [{ variant_id: variantId, invoiced_qty: 1, received_qty: 1, unit_price: 6000, gst_rate: 5, units: [{ frame_number: `TD-FRM-${Date.now()}` }] }],
      transport: { transporter_name: 'SafeXpress', gr_rr_gcn_no: 'LR-SX-1', freight_amount: 200 },
    },
  });
  assert.equal(purRes.status, 201);
  const tdId = purRes.json.transport.id;

  assert.equal(
    (await apiReq(`/api/purchases/transport/${tdId}/pod`, { method: 'PATCH', token: s.ownerToken, firmId: s.firmAId, body: { pod_date: '31-12-2026' } })).status,
    400
  );
  assert.equal(
    (await apiReq(`/api/purchases/transport/${tdId}/pod`, { method: 'PATCH', token: firmBToken, firmId: s.firmBId, body: { pod_date: '2026-12-31' } })).status,
    404
  );
  const podOk = await apiReq(`/api/purchases/transport/${tdId}/pod`, { method: 'PATCH', token: s.ownerToken, firmId: s.firmAId, body: { pod_date: '2026-12-31' } });
  assert.equal(podOk.status, 200);
  assert.equal(podOk.json.transport.pod_status, 'RECEIVED');

  // PO GRN transport rejects invalid gr_rr_date with 400 instead of 500
  const poRes = await apiReq('/api/purchases/orders', {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      supplier_id: supId,
      scope: 'CYCLE',
      items: [{ item_scope: 'CYCLE', variant_id: variantId, item_name: 'Hero DirectRet', unit_code: 'PC', ordered_qty: 1, unit_rate: 6000, gst_rate: 5 }],
    },
  });
  assert.equal(poRes.status, 201);
  const badDateGrn = await apiReq(`/api/purchases/orders/${poRes.json.purchase_order.id}/receive`, {
    method: 'POST',
    token: s.ownerToken,
    firmId: s.firmAId,
    body: {
      idempotency_key: `bad-td-${Date.now()}`,
      items: [{ po_item_id: poRes.json.purchase_order.items[0].id, variant_id: variantId, received_qty: 1, unit_rate: 6000, gst_rate: 5, units: [{ frame_number: '' }] }],
      transport: { transporter_name: 'TCI', gr_rr_date: 'not-a-date' },
    },
  });
  assert.equal(badDateGrn.status, 400);
});
