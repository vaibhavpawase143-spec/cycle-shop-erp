/* eslint-disable no-console */
const assert = require('assert');
const http = require('http');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

const API_BASE = process.env.QA_API_BASE || 'http://127.0.0.1:5000/api';

function requestJson(method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${API_BASE}${path}`);
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let data = raw;
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch {
            // non-json
          }
          resolve({ status: res.statusCode, headers: res.headers, data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function getVariantStockCounts(pool, shopId, variantId) {
  const [vRes, uRes] = await Promise.all([
    pool.query(`SELECT COALESCE(bulk_qty, 0)::int AS bulk_qty FROM cycle_variants WHERE id = $1 AND shop_id = $2`, [
      variantId,
      shopId,
    ]),
    pool.query(
      `SELECT UPPER(COALESCE(status, 'AVAILABLE')) AS status, COUNT(*)::int AS cnt
       FROM cycle_units WHERE variant_id = $1 AND shop_id = $2
       GROUP BY UPPER(COALESCE(status, 'AVAILABLE'))`,
      [variantId, shopId]
    ),
  ]);
  const map = Object.fromEntries(uRes.rows.map((r) => [r.status, r.cnt]));
  const bulk = vRes.rows[0]?.bulk_qty || 0;
  const avail = (map.AVAILABLE || 0) + (map.IN_STOCK || 0);
  const soldWho = map.SOLD_WHOLESALE || 0;
  const soldRet = map.SOLD_RETAIL || 0;
  return {
    bulk_qty: bulk,
    AVAILABLE: avail,
    SOLD_WHOLESALE: soldWho,
    SOLD_RETAIL: soldRet,
    total_available: bulk + avail,
  };
}

async function createVariant(auth, { brandId, catId, modelName, sku }) {
  const mRes = await requestJson(
    'POST',
    '/masters/models',
    {
      brand_id: brandId,
      category_id: catId,
      name: modelName,
      hsn_code: '87120010',
      gst_rate: 5,
      warranty_months: 12,
      default_selling_price: 10000,
      mrp: 12000,
    },
    auth
  );
  assert.ok([200, 201].includes(mRes.status), `Model create failed: ${JSON.stringify(mRes.data)}`);
  const modelId = mRes.data.model?.id || mRes.data.id;

  const vRes = await requestJson(
    'POST',
    '/masters/variants',
    {
      model_id: modelId,
      sku,
      size: '26T',
      color: 'Black',
      mrp: 12000,
      default_selling_price: 10000,
      default_gst_rate: 5,
    },
    auth
  );
  assert.ok([200, 201].includes(vRes.status), `Variant create failed: ${JSON.stringify(vRes.data)}`);
  return vRes.data.variant?.id || vRes.data.id;
}

async function run() {
  console.log('Running Unified 10-Cycle Wholesale vs Retail POS Scenarios A-F...');
  const pool = require('../src/db/pool');
  let shopId = null;

  try {
    // Provision isolated trial shop
    const trialRes = await requestJson('POST', '/auth/start-free-trial', {});
    assert.strictEqual(trialRes.status, 201, `Trial failed: ${JSON.stringify(trialRes.data)}`);
    const token = trialRes.data.token;
    shopId = trialRes.data.shop?.id || trialRes.data.user?.shop_id || trialRes.data.shop_id;
    const auth = { Authorization: `Bearer ${token}` };

    // Setup active FY 26-27
    const fyRes = await requestJson(
      'POST',
      '/financial-years/select-active',
      { code: '26-27', fy_code: '26-27', start_date: '2026-04-01', end_date: '2027-03-31' },
      auth
    );
    assert.ok([200, 201].includes(fyRes.status));
    const fy2627Id = (fyRes.data.fy || fyRes.data.financial_year).id;

    // Seed company/brand/category
    const compRes = await requestJson('POST', '/masters/companies', { name: 'Hero Cycles Test' }, auth);
    const compId = compRes.data.company?.id || compRes.data.id;
    const brandRes = await requestJson('POST', '/masters/brands', { name: 'Hero', company_id: compId }, auth);
    const brandId = brandRes.data.brand?.id || brandRes.data.id;
    const catRes = await requestJson('POST', '/masters/categories', { name: 'MTB' }, auth);
    const catId = catRes.data.category?.id || catRes.data.id;

    // Configure firm wholesale prefix = 'WHO' to test Scenario F
    const firmsRes = await requestJson('GET', '/firms', null, auth);
    const firmId = firmsRes.data.firms[0].id;
    await requestJson(
      'PUT',
      `/firms/${firmId}`,
      { invoice_prefix_retail: 'RET', invoice_prefix_wholesale: 'WHO', state: 'Maharashtra' },
      auth
    );

    // -----------------------------------------------------------------------
    // SCENARIO F: Invoice Number Format (RET/26-27/0001 & WHO/26-27/0001)
    // -----------------------------------------------------------------------
    const nextRet = await requestJson('GET', '/sales/next-number?type=RETAIL', null, auth);
    const nextWho = await requestJson('GET', '/sales/next-number?type=WHOLESALE', null, auth);
    assert.strictEqual(nextRet.status, 200);
    assert.strictEqual(nextWho.status, 200);
    assert.strictEqual(nextRet.data.next_number, 'RET/26-27/0001');
    assert.strictEqual(nextWho.data.next_number, 'WHO/26-27/0001');
    assert.ok(nextWho.data.next_number.length <= 16);

    // -----------------------------------------------------------------------
    // SCENARIO A: Mixed Pool (6 Bulk + 4 Serialized Frames = 10 Total)
    // -----------------------------------------------------------------------
    const varA = await createVariant(auth, { brandId, catId, modelName: 'Test Hero Sprint 26T A', sku: 'TEST-SPRINT-A' });
    await requestJson(
      'POST',
      '/stock/opening',
      { variant_id: varA, stock_mode: 'BULK', quantity: 6, purchase_price: 7000, selling_price: 10000, mrp: 12000 },
      auth
    );
    const framesA = ['SCNA-001', 'SCNA-002', 'SCNA-003', 'SCNA-004'];
    await requestJson(
      'POST',
      '/stock/opening',
      { variant_id: varA, frame_numbers: framesA, purchase_price: 7000, selling_price: 10000, mrp: 12000 },
      auth
    );

    const aBefore = await getVariantStockCounts(pool, shopId, varA);
    assert.deepStrictEqual(aBefore, { bulk_qty: 6, AVAILABLE: 4, SOLD_WHOLESALE: 0, SOLD_RETAIL: 0, total_available: 10 });

    // A2. Wholesale QTY = 7 (takes 6 bulk + oldest 1 frame SCNA-001)
    const invAWho = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        billing_mode: 'GST',
        is_walkin: true,
        items: [{ variant_id: varA, qty: 7, selling_price: 10000, gst_rate: 5 }],
      },
      auth
    );
    assert.strictEqual(invAWho.status, 201, `Scenario A WHO failed: ${JSON.stringify(invAWho.data)}`);
    assert.strictEqual(invAWho.data.invoice.invoice_no, 'WHO/26-27/0001');

    const aAfterWho = await getVariantStockCounts(pool, shopId, varA);
    assert.deepStrictEqual(aAfterWho, { bulk_qty: 0, AVAILABLE: 3, SOLD_WHOLESALE: 1, SOLD_RETAIL: 0, total_available: 3 });

    // Confirm 1 frame is SOLD_WHOLESALE and 3 are AVAILABLE
    const uResA = await pool.query(`SELECT id, frame_number, status FROM cycle_units WHERE variant_id = $1 ORDER BY created_at ASC, id ASC`, [varA]);
    const unitA1 = uResA.rows.find((r) => r.status === 'SOLD_WHOLESALE');
    const unitA2 = uResA.rows.find((r) => r.status === 'AVAILABLE');
    assert.ok(unitA1, 'Expected 1 frame to be SOLD_WHOLESALE');
    assert.ok(unitA2, 'Expected 3 frames to be AVAILABLE');

    // A3. Retail bill picking SCNA-002
    const invARet = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'RETAIL',
        billing_mode: 'GST',
        is_walkin: true,
        items: [{ cycle_unit_id: unitA2.id, qty: 1, selling_price: 10000, gst_rate: 5 }],
      },
      auth
    );
    assert.strictEqual(invARet.status, 201);
    assert.strictEqual(invARet.data.invoice.invoice_no, 'RET/26-27/0001');

    const aAfterRet = await getVariantStockCounts(pool, shopId, varA);
    assert.deepStrictEqual(aAfterRet, { bulk_qty: 0, AVAILABLE: 2, SOLD_WHOLESALE: 1, SOLD_RETAIL: 1, total_available: 2 });

    // A4. Re-selling SOLD_WHOLESALE & SOLD_RETAIL must return 409
    const dupWho = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'RETAIL', is_walkin: true, items: [{ cycle_unit_id: unitA1.id, qty: 1, selling_price: 10000 }] },
      auth
    );
    assert.strictEqual(dupWho.status, 409);
    const dupRet = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'RETAIL', is_walkin: true, items: [{ cycle_unit_id: unitA2.id, qty: 1, selling_price: 10000 }] },
      auth
    );
    assert.strictEqual(dupRet.status, 409);

    // A5. Cancel Wholesale invoice -> restores 6 bulk + SCNA-001 (AVAILABLE)
    const cancelA = await requestJson('POST', `/sales/invoices/${invAWho.data.invoice.id}/cancel`, { reason: 'QA cancel check' }, auth);
    assert.strictEqual(cancelA.status, 200);
    const aAfterCancel = await getVariantStockCounts(pool, shopId, varA);
    assert.deepStrictEqual(aAfterCancel, { bulk_qty: 6, AVAILABLE: 3, SOLD_WHOLESALE: 0, SOLD_RETAIL: 1, total_available: 9 });

    // -----------------------------------------------------------------------
    // SCENARIO B: All Bulk (10 Bulk + 0 Frames = 10 Total)
    // -----------------------------------------------------------------------
    const varB = await createVariant(auth, { brandId, catId, modelName: 'Test Hero Sprint 26T B', sku: 'TEST-SPRINT-B' });
    await requestJson(
      'POST',
      '/stock/opening',
      { variant_id: varB, stock_mode: 'BULK', quantity: 10, purchase_price: 7000, selling_price: 10000, mrp: 12000 },
      auth
    );
    const bBefore = await getVariantStockCounts(pool, shopId, varB);
    assert.deepStrictEqual(bBefore, { bulk_qty: 10, AVAILABLE: 0, SOLD_WHOLESALE: 0, SOLD_RETAIL: 0, total_available: 10 });

    const invBWho = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'WHOLESALE', is_walkin: true, items: [{ variant_id: varB, qty: 7, selling_price: 10000, gst_rate: 5 }] },
      auth
    );
    assert.strictEqual(invBWho.status, 201);
    const bAfterWho = await getVariantStockCounts(pool, shopId, varB);
    assert.deepStrictEqual(bAfterWho, { bulk_qty: 3, AVAILABLE: 0, SOLD_WHOLESALE: 0, SOLD_RETAIL: 0, total_available: 3 });

    // B2. Convert 1 bulk -> Retail Frame & sell
    const convB = await requestJson(
      'POST',
      '/stock/convert-bulk-unit',
      { variant_id: varB, frame_number: 'FRM-B-CONV-01', selling_price: 10000, mrp: 12000 },
      auth
    );
    assert.strictEqual(convB.status, 201, `convert-bulk-unit failed: ${JSON.stringify(convB.data)}`);
    assert.strictEqual(convB.data.remaining_bulk_qty, 2);

    const invBRet = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'RETAIL', is_walkin: true, items: [{ cycle_unit_id: convB.data.unit.id, qty: 1, selling_price: 10000, gst_rate: 5 }] },
      auth
    );
    assert.strictEqual(invBRet.status, 201);

    // B3. Duplicate Frame No. on convert-bulk-unit -> 409, bulk_qty stays 2
    const dupConv = await requestJson(
      'POST',
      '/stock/convert-bulk-unit',
      { variant_id: varB, frame_number: 'FRM-B-CONV-01', selling_price: 10000, mrp: 12000 },
      auth
    );
    assert.strictEqual(dupConv.status, 409);
    const bAfterConv = await getVariantStockCounts(pool, shopId, varB);
    assert.deepStrictEqual(bAfterConv, { bulk_qty: 2, AVAILABLE: 0, SOLD_WHOLESALE: 0, SOLD_RETAIL: 1, total_available: 2 });

    // -----------------------------------------------------------------------
    // SCENARIO C: All Serialized Frames (0 Bulk + 10 Frames = 10 Total)
    // -----------------------------------------------------------------------
    const varC = await createVariant(auth, { brandId, catId, modelName: 'Test Hero Sprint 26T C', sku: 'TEST-SPRINT-C' });
    const framesC = Array.from({ length: 10 }, (_, idx) => `SCNC-${String(idx + 1).padStart(3, '0')}`);
    await requestJson(
      'POST',
      '/stock/opening',
      { variant_id: varC, frame_numbers: framesC, purchase_price: 7000, selling_price: 10000, mrp: 12000 },
      auth
    );
    const cBefore = await getVariantStockCounts(pool, shopId, varC);
    assert.deepStrictEqual(cBefore, { bulk_qty: 0, AVAILABLE: 10, SOLD_WHOLESALE: 0, SOLD_RETAIL: 0, total_available: 10 });

    // C1. Wholesale QTY = 7 (Auto-FIFO) -> oldest 7 SOLD_WHOLESALE, newest 3 AVAILABLE
    const invCWho = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'WHOLESALE', is_walkin: true, items: [{ variant_id: varC, qty: 7, selling_price: 10000, gst_rate: 5 }] },
      auth
    );
    assert.strictEqual(invCWho.status, 201);
    const cRemRes = await pool.query(`SELECT id, frame_number, status FROM cycle_units WHERE variant_id = $1 ORDER BY created_at ASC, id ASC`, [varC]);
    const cAvail = cRemRes.rows.filter((r) => r.status === 'AVAILABLE');
    const cSoldWho = cRemRes.rows.filter((r) => r.status === 'SOLD_WHOLESALE');
    assert.strictEqual(cAvail.length, 3);
    assert.strictEqual(cSoldWho.length, 7);

    // C2. Owner frame-swap selection: pick the last 2 available frames explicitly for QTY = 2
    const pickedSwapFrames = [cAvail[1], cAvail[2]];
    const invCSwap = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        items: [
          {
            variant_id: varC,
            qty: 2,
            selected_unit_ids: pickedSwapFrames.map((f) => f.id),
            selling_price: 10000,
            gst_rate: 5,
          },
        ],
      },
      auth
    );
    assert.strictEqual(invCSwap.status, 201);
    const cAfterSwap = await pool.query(`SELECT frame_number, status FROM cycle_units WHERE variant_id = $1 AND status = 'AVAILABLE'`, [varC]);
    assert.strictEqual(cAfterSwap.rows.length, 1);
    assert.strictEqual(cAfterSwap.rows[0].frame_number, cAvail[0].frame_number);

    // -----------------------------------------------------------------------
    // SCENARIO D: Over-Sell Block & Owner Allow Backorder Override
    // -----------------------------------------------------------------------
    // varB currently has 2 bulk + 0 frames = 2 total
    const overBlock = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'WHOLESALE', is_walkin: true, items: [{ variant_id: varB, qty: 5, selling_price: 10000 }] },
      auth
    );
    assert.strictEqual(overBlock.status, 400);
    assert.ok(String(overBlock.data.error).includes('Insufficient stock'));

    // Create Staff user & try allow_backorder: true -> MUST return 403
    const rolesRes = await requestJson('GET', '/staff/roles', null, auth);
    const nonOwnerRole = (rolesRes.data.roles || []).find((r) => String(r.name || r.code || '').toUpperCase() !== 'SHOP_OWNER') || rolesRes.data.roles?.[0];
    assert.ok(nonOwnerRole?.id, `Expected non-owner role in ${JSON.stringify(rolesRes.data)}`);
    const staffEmail = `staff_${Date.now()}@cyclepro.test`;
    const staffPhone = `9${String(Date.now()).slice(-9)}`;
    const staffCreate = await requestJson(
      'POST',
      '/staff',
      { full_name: 'POS Staff', role_id: nonOwnerRole.id, email: staffEmail, password: 'Password@123', phone: staffPhone },
      auth
    );
    assert.ok([200, 201].includes(staffCreate.status), `Staff create failed: ${JSON.stringify(staffCreate.data)}`);
    const staffLogin = await requestJson('POST', '/auth/login', { email: staffEmail, password: 'Password@123' });
    assert.strictEqual(staffLogin.status, 200);
    const staffAuth = { Authorization: `Bearer ${staffLogin.data.token}` };

    const staffBackorder = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        allow_backorder: true,
        items: [{ variant_id: varB, qty: 5, selling_price: 10000 }],
      },
      staffAuth
    );
    assert.strictEqual(staffBackorder.status, 403, `Expected 403 for Staff allow_backorder, got ${staffBackorder.status}`);

    // Owner allow_backorder: true -> 201, bulk_qty stays 0 (no negative stock!)
    const ownerBackorder = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        allow_backorder: true,
        items: [{ variant_id: varB, qty: 5, selling_price: 10000, gst_rate: 5 }],
      },
      auth
    );
    assert.strictEqual(ownerBackorder.status, 201);
    const bAfterBackorder = await getVariantStockCounts(pool, shopId, varB);
    assert.strictEqual(bAfterBackorder.bulk_qty, 0, 'bulk_qty must never go negative on backorder');

    // -----------------------------------------------------------------------
    // SCENARIO E: Estimation (Zero Stock Impact), Multi-Qty Math & Closed FY 403
    // -----------------------------------------------------------------------
    // varA currently has 6 bulk + 3 frames = 9 total
    const estRes = await requestJson(
      'POST',
      '/sales/estimations',
      {
        customer_name: 'Est Wholesale Dealer',
        items: [{ description: 'Test Hero Sprint 26T A', qty: 5, unit_price: 10000, discount: 0, gst_rate: 5 }],
      },
      auth
    );
    assert.strictEqual(estRes.status, 201);
    const aAfterEst = await getVariantStockCounts(pool, shopId, varA);
    assert.deepStrictEqual(aAfterEst, aAfterCancel, 'Estimation must NOT deduct bulk_qty or frames');

    // Verify Multi-Qty Math on invAWho (7 * 10000 = 70000 taxable + 5% GST = 73500, CGST 1750 + SGST 1750)
    assert.strictEqual(Number(invAWho.data.invoice.taxable_amount), 70000);
    assert.strictEqual(Number(invAWho.data.invoice.cgst_amount), 1750);
    assert.strictEqual(Number(invAWho.data.invoice.sgst_amount), 1750);
    assert.strictEqual(Number(invAWho.data.invoice.cgst_amount) + Number(invAWho.data.invoice.sgst_amount), 3500);
    assert.strictEqual(Number(invAWho.data.invoice.grand_total), 73500);

    // -----------------------------------------------------------------------
    // SCENARIO G: Import 20 BULK -> Generate 5 Serials & QR -> Retail & Wholesale
    // -----------------------------------------------------------------------
    const varG = await createVariant(auth, { brandId, catId, modelName: 'Test Sprint Bulk20 G', sku: 'TEST-SPRINT-G' });
    await requestJson(
      'POST',
      '/stock/opening',
      { variant_id: varG, stock_mode: 'BULK', quantity: 20, purchase_price: 7000, selling_price: 10000, mrp: 12000 },
      auth
    );
    const gen5 = await requestJson(
      'POST',
      '/stock/generate-serials-from-bulk',
      { variant_id: varG, count: 5 },
      auth
    );
    assert.strictEqual(gen5.status, 201, `Generate 5 failed: ${JSON.stringify(gen5.data)}`);
    assert.strictEqual(gen5.data.generated_count, 5);
    assert.strictEqual(gen5.data.remaining_bulk_qty, 15);
    assert.strictEqual(gen5.data.units.length, 5);
    assert.ok(gen5.data.units[0].qr_payload.startsWith(`CP|${gen5.data.shop_code}|`), 'QR payload must match CP|SHOP|FRAME');

    // Requesting 16 (> remaining 15) must fail 400 and leave bulk_qty = 15
    const gen16Fail = await requestJson(
      'POST',
      '/stock/generate-serials-from-bulk',
      { variant_id: varG, count: 16 },
      auth
    );
    assert.strictEqual(gen16Fail.status, 400);
    const gMid = await getVariantStockCounts(pool, shopId, varG);
    assert.deepStrictEqual(gMid, { bulk_qty: 15, AVAILABLE: 5, SOLD_WHOLESALE: 0, SOLD_RETAIL: 0, total_available: 20 });

    // Sell 1 via Retail (units[0]) and 2 via Wholesale (units[1], units[2])
    const gRet = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'RETAIL', is_walkin: true, items: [{ cycle_unit_id: gen5.data.units[0].id, qty: 1, selling_price: 10000, gst_rate: 5 }] },
      auth
    );
    assert.strictEqual(gRet.status, 201);
    const gWho = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        items: [
          {
            variant_id: varG,
            qty: 2,
            selected_unit_ids: [gen5.data.units[1].id, gen5.data.units[2].id],
            selling_price: 10000,
            gst_rate: 5,
          },
        ],
      },
      auth
    );
    assert.strictEqual(gWho.status, 201);
    const gAfterSales = await getVariantStockCounts(pool, shopId, varG);
    assert.deepStrictEqual(gAfterSales, { bulk_qty: 13, AVAILABLE: 4, SOLD_WHOLESALE: 0, SOLD_RETAIL: 1, total_available: 17 });

    // Cross-shop isolation: another trial shop cannot generate serials for Shop A's variant
    const trialB = await requestJson('POST', '/auth/start-free-trial', {});
    const shopBId = trialB.data.shop?.id || trialB.data.user?.shop_id || trialB.data.shop_id;
    try {
      const crossShopGen = await requestJson(
        'POST',
        '/stock/generate-serials-from-bulk',
        { variant_id: varG, count: 1 },
        { Authorization: `Bearer ${trialB.data.token}` }
      );
      assert.strictEqual(crossShopGen.status, 404);
    } finally {
      if (shopBId) await pool.query(`DELETE FROM shops WHERE id = $1`, [shopBId]).catch(() => {});
    }

    // Close FY 26-27 and verify 403 on RET, WHO, convert-bulk-unit, and generate-serials-from-bulk
    const closeFy = await requestJson('POST', `/financial-years/${fy2627Id}/close`, {}, auth);
    assert.strictEqual(closeFy.status, 200);

    const closedRet = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'RETAIL', is_walkin: true, items: [{ model_name: 'Manual', qty: 1, selling_price: 5000 }] },
      { ...auth, 'X-Financial-Year-Id': fy2627Id }
    );
    assert.strictEqual(closedRet.status, 403);

    const closedWho = await requestJson(
      'POST',
      '/sales/invoices',
      { invoice_type: 'WHOLESALE', is_walkin: true, items: [{ variant_id: varA, qty: 1, selling_price: 10000 }] },
      { ...auth, 'X-Financial-Year-Id': fy2627Id }
    );
    assert.strictEqual(closedWho.status, 403);

    const closedConv = await requestJson(
      'POST',
      '/stock/convert-bulk-unit',
      { variant_id: varA, frame_number: 'CLOSED-FY-01', selling_price: 10000 },
      { ...auth, 'X-Financial-Year-Id': fy2627Id }
    );
    assert.strictEqual(closedConv.status, 403);

    const closedGenSerial = await requestJson(
      'POST',
      '/stock/generate-serials-from-bulk',
      { variant_id: varG, count: 1 },
      { ...auth, 'X-Financial-Year-Id': fy2627Id }
    );
    assert.strictEqual(closedGenSerial.status, 403);

    console.log('ALL UNIFIED STOCK & POS SCENARIOS (A-F) PASSED!');
  } finally {
    if (shopId) {
      try {
        await pool.query(`DELETE FROM shops WHERE id = $1`, [shopId]);
      } catch {
        // ignore
      }
    }
    await pool.end();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
