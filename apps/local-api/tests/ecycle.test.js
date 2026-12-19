/* eslint-disable no-console */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const assert = require('assert');
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');
const pool = require('../src/db/pool');
const app = require('../src/server');
const { runAutoMigrations } = require('../src/db/autoMigrate');

async function reqJson(baseUrl, method, path, { token, firmId, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (firmId) headers['x-firm-id'] = firmId;
  const res = await fetch(`${baseUrl}/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function reqBin(baseUrl, method, path, { token, firmId } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (firmId) headers['x-firm-id'] = firmId;
  const res = await fetch(`${baseUrl}/api${path}`, { method, headers });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, buffer: buf };
}

async function uploadXlsx(baseUrl, path, { token, firmId, buffer, filename = 'test.xlsx', fields = {} } = {}) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
  for (const [k, v] of Object.entries(fields)) {
    form.append(k, String(v));
  }
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (firmId) headers['x-firm-id'] = firmId;
  const res = await fetch(`${baseUrl}/api${path}`, { method: 'POST', headers, body: form });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function run() {
  console.log('Running E-Cycle End-to-End Tests...');
  await runAutoMigrations();
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const cleanupShopIds = [];
  const cleanupOwnerIds = [];

  try {
    // 1. Create Shop A & Shop B
    const shopARes = await reqJson(baseUrl, 'POST', '/auth/start-free-trial');
    assert.ok(shopARes.status === 200 || shopARes.status === 201);
    const shopA = shopARes.data.active_shop || shopARes.data.shop || { id: shopARes.data.user?.shop_id };
    const tokenA = shopARes.data.token;
    const firmA = shopARes.data.active_firm_id || shopARes.data.firms?.[0]?.id;
    cleanupShopIds.push(shopA.id);
    if (shopARes.data.user?.owner_id) cleanupOwnerIds.push(shopARes.data.user.owner_id);

    const shopBRes = await reqJson(baseUrl, 'POST', '/auth/start-free-trial');
    assert.ok(shopBRes.status === 200 || shopBRes.status === 201);
    const shopB = shopBRes.data.active_shop || shopBRes.data.shop || { id: shopBRes.data.user?.shop_id };
    const tokenB = shopBRes.data.token;
    const firmB = shopBRes.data.active_firm_id || shopBRes.data.firms?.[0]?.id;
    cleanupShopIds.push(shopB.id);
    if (shopBRes.data.user?.owner_id) cleanupOwnerIds.push(shopBRes.data.user.owner_id);

    // Seed defaults so both E-Cycles and Electric Cycles (E-Cycles) test deduplication works
    await reqJson(baseUrl, 'POST', '/masters/seed-defaults', { token: tokenA, firmId: firmA });

    // Create an E-Cycle Brand
    const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
    const brandRes = await reqJson(baseUrl, 'POST', '/masters/brands', {
      token: tokenA,
      firmId: firmA,
      body: { name: `LectroTest-${suf}`, new_company_name: `HeroLectro-${suf}` },
    });
    assert.strictEqual(brandRes.status, 201);
    const brandName = brandRes.data.brand.name;

    // 2. MASTERS E-Cycle Excel Import
    const masTpl = await reqBin(baseUrl, 'GET', '/bulk-import/MASTERS/template', { token: tokenA, firmId: firmA });
    assert.strictEqual(masTpl.status, 200);
    const masWb = new ExcelJS.Workbook();
    await masWb.xlsx.load(masTpl.buffer);
    const masLookups = masWb.getWorksheet('_Lookups');
    const lookupCats = [];
    for (let r = 2; r <= masLookups.rowCount; r += 1) {
      const val = String(masLookups.getCell(`B${r}`).value || '').trim();
      if (val) lookupCats.push(val);
    }
    assert.ok(
      !(lookupCats.includes('E-Cycles') && lookupCats.includes('Electric Cycles (E-Cycles)')),
      'Categories lookup must unify E-Cycles and Electric Cycles (E-Cycles)'
    );

    const masWs = masWb.getWorksheet('Import_Data');
    masWs.addRow([
      brandName,
      'E-Cycles',
      `VoltX-${suf}`,
      '26T',
      'Matte Black',
      '87116010',
      5,
      32000,
      27500,
      24000,
      'E-Cycle',
      '36V 10.4Ah Li-Ion',
    ]);
    const masBuf = Buffer.from(await masWb.xlsx.writeBuffer());
    const masPreview = await uploadXlsx(baseUrl, '/bulk-import/MASTERS/preview', {
      token: tokenA,
      firmId: firmA,
      buffer: masBuf,
    });
    assert.strictEqual(masPreview.status, 200);
    assert.strictEqual(masPreview.data.counts.valid, 1);
    assert.strictEqual(masPreview.data.rows[0].normalized.is_electric, true);

    const masCommit = await reqJson(baseUrl, 'POST', '/bulk-import/MASTERS/commit', {
      token: tokenA,
      firmId: firmA,
      body: { rows: masPreview.data.rows, template_version: masPreview.data.template_catalog_version },
    });
    assert.ok(masCommit.status === 200 || masCommit.status === 201);
    assert.strictEqual(masCommit.data.inserted_count, 1);

    // Verify DB cycle_models & cycle_variants
    const varCheck = await pool.query(
      `SELECT cv.id, cv.battery_spec, cm.is_electric, cm.is_e_cycle
       FROM cycle_variants cv
       JOIN cycle_models cm ON cm.id = cv.model_id
       WHERE cv.shop_id = $1 AND cm.name = $2 LIMIT 1`,
      [shopA.id, `VoltX-${suf}`]
    );
    assert.strictEqual(varCheck.rows.length, 1);
    assert.strictEqual(varCheck.rows[0].is_electric, true);
    assert.strictEqual(varCheck.rows[0].battery_spec, '36V 10.4Ah Li-Ion');
    const eVariantId = varCheck.rows[0].id;
    const eModelKey = `${brandName} | VoltX-${suf} | 26T | Matte Black`;

    // 3. Dedicated E-Cycle Stock Excel Template XML & Column Check
    const ecTpl = await reqBin(baseUrl, 'GET', '/bulk-import/STOCK/template?variant=ecycle', {
      token: tokenA,
      firmId: firmA,
    });
    assert.strictEqual(ecTpl.status, 200);
    const zip = await JSZip.loadAsync(ecTpl.buffer);
    const sheet1Xml = await zip.file('xl/worksheets/sheet1.xml').async('string');
    assert.ok(sheet1Xml.includes('<dataValidations'), 'E-Cycle template must use standard OOXML <dataValidations>');
    assert.ok(!sheet1Xml.includes('x14:dataValidations'), 'E-Cycle template must NOT emit x14:dataValidations');

    const ecWb = new ExcelJS.Workbook();
    await ecWb.xlsx.load(ecTpl.buffer);
    const ecWs = ecWb.getWorksheet('Import_Data');
    const headers = [];
    ecWs.getRow(1).eachCell((cell) => headers.push(String(cell.value || '').trim()));
    assert.deepStrictEqual(headers, [
      'Model / Variant *',
      'Entry Type *',
      'Frame No.',
      'Battery Serial No.',
      'Motor Serial No.',
      'Charger Serial No.',
      'Controller No.',
      'Qty',
      'Purchase Rate *',
      'HSN Code',
      'GST Amount (₹)',
      'Transport Cost (₹)',
      'Fitting Cost (₹)',
      'Lock/Bell Cost (₹)',
      'Auto: Total Landing Cost',
      'Selling Price',
      'MRP',
      'Supplier Name',
      'Auto: Brand',
      'Auto: Category',
      'Auto: Size',
      'Auto: Color',
    ]);

    // Wrong-module guard: MASTERS file still blocked on STOCK
    const wrongMod = await uploadXlsx(baseUrl, '/bulk-import/STOCK/preview', {
      token: tokenA,
      firmId: firmA,
      buffer: masBuf,
    });
    assert.strictEqual(wrongMod.status, 400);

    // Cross-firm guard: Shop A E-Cycle template uploaded to Shop B -> 403
    const crossFirm = await uploadXlsx(baseUrl, '/bulk-import/STOCK/preview', {
      token: tokenB,
      firmId: firmB,
      buffer: ecTpl.buffer,
    });
    assert.strictEqual(crossFirm.status, 403);

    // 4. Upload E-Cycle Stock rows + cost breakdown + negative cost rejection + duplicate Battery/Motor check
    ecWs.addRow([
      eModelKey,
      'FRAME',
      `EC-${suf}-001`,
      `BAT-${suf}-001`,
      `MOT-${suf}-001`,
      `CHG-${suf}-001`,
      `CTRL-${suf}-001`,
      1,
      7500,
      '87116010',
      500,
      200,
      150,
      100,
      '',
      29500,
      32000,
      '',
    ]);
    // Duplicate Battery & Motor serial inside same file + negative transport cost
    ecWs.addRow([
      eModelKey,
      'FRAME',
      `EC-${suf}-002`,
      `BAT-${suf}-001`,
      `MOT-${suf}-001`,
      `CHG-${suf}-002`,
      `CTRL-${suf}-002`,
      1,
      24000,
      '',
      0,
      -50,
      0,
      0,
      '',
      29500,
      32000,
      '',
    ]);
    const ecBuf = Buffer.from(await ecWb.xlsx.writeBuffer());
    const ecPreview = await uploadXlsx(baseUrl, '/bulk-import/STOCK/preview', {
      token: tokenA,
      firmId: firmA,
      buffer: ecBuf,
    });
    assert.strictEqual(ecPreview.status, 200);
    assert.strictEqual(ecPreview.data.counts.valid, 1);
    assert.strictEqual(ecPreview.data.counts.error, 1);
    assert.strictEqual(ecPreview.data.rows[0].normalized.landing_cost, 8450);
    assert.ok(ecPreview.data.rows[1].errors.some((e) => e.includes('Duplicate Battery Serial')));
    assert.ok(ecPreview.data.rows[1].errors.some((e) => e.includes('Duplicate Motor Serial')));
    assert.ok(ecPreview.data.rows[1].errors.some((e) => e.includes('Transport Cost')));

    const ecCommit = await reqJson(baseUrl, 'POST', '/bulk-import/STOCK/commit', {
      token: tokenA,
      firmId: firmA,
      body: { rows: ecPreview.data.rows.filter((r) => r.status === 'VALID') },
    });
    assert.ok(ecCommit.status === 200 || ecCommit.status === 201);
    assert.strictEqual(ecCommit.data.inserted_count, 1);

    // Verify Tracker / Unit Detail Drawer API retrieval (HSN, landing cost breakdown, 4 serials)
    const tracker = await reqJson(baseUrl, 'GET', `/stock/units?search=CTRL-${suf}-001`, {
      token: tokenA,
      firmId: firmA,
    });
    assert.strictEqual(tracker.status, 200);
    assert.strictEqual(tracker.data.units.length, 1);
    const u0 = tracker.data.units[0];
    assert.strictEqual(u0.hsn_code, '87116010');
    assert.strictEqual(Number(u0.purchase_price), 7500);
    assert.strictEqual(Number(u0.gst_amount), 500);
    assert.strictEqual(Number(u0.transport_cost), 200);
    assert.strictEqual(Number(u0.fitting_cost), 150);
    assert.strictEqual(Number(u0.lock_bell_cost), 100);
    assert.strictEqual(Number(u0.landing_cost), 8450);
    assert.strictEqual(u0.controller_no, `CTRL-${suf}-001`);
    assert.strictEqual(u0.battery_serial, `BAT-${suf}-001`);
    assert.strictEqual(u0.motor_serial, `MOT-${suf}-001`);
    assert.strictEqual(u0.charger_serial, `CHG-${suf}-001`);

    // 5. Normal STOCK template contains extra fields & blank optional columns still pass (and blank HSN on E-Cycle defaults to 87116010)
    const stdTpl = await reqBin(baseUrl, 'GET', '/bulk-import/STOCK/template', { token: tokenA, firmId: firmA });
    const stdZip = await JSZip.loadAsync(stdTpl.buffer);
    const stdXml = await stdZip.file('xl/worksheets/sheet1.xml').async('string');
    assert.ok(stdXml.includes('<dataValidations'));
    assert.ok(!stdXml.includes('x14:dataValidations'));
    const stdWb = new ExcelJS.Workbook();
    await stdWb.xlsx.load(stdTpl.buffer);
    const stdWs = stdWb.getWorksheet('Import_Data');
    const stdHeaders = [];
    stdWs.getRow(1).eachCell((cell) => stdHeaders.push(String(cell.value || '').trim()));
    assert.ok(stdHeaders.includes('HSN Code'));
    assert.ok(stdHeaders.includes('GST Amount (₹)'));
    assert.ok(stdHeaders.includes('Auto: Total Landing Cost'));
    stdWs.addRow([eModelKey, 'FRAME', `EC-${suf}-003`, 1, 24000, 29500, 32000, '']);
    const stdPrev = await uploadXlsx(baseUrl, '/bulk-import/STOCK/preview', {
      token: tokenA,
      firmId: firmA,
      buffer: Buffer.from(await stdWb.xlsx.writeBuffer()),
    });
    assert.strictEqual(stdPrev.status, 200);
    assert.strictEqual(stdPrev.data.rows[0].normalized.hsn_code, '87116010');
    assert.strictEqual(stdPrev.data.counts.valid, 1);

    // 6. Manual Opening Stock with controller_no + POS sale carrying e_cycle_serials_json
    const opRes = await reqJson(baseUrl, 'POST', '/stock/opening', {
      token: tokenA,
      firmId: firmA,
      body: {
        variant_id: eVariantId,
        frame_numbers: [`EC-${suf}-MAN1`],
        hsn_code: '87116010',
        purchase_price: 24000,
        selling_price: 29500,
        battery_no: `BAT-${suf}-MAN1`,
        motor_no: `MOT-${suf}-MAN1`,
        charger_no: `CHG-${suf}-MAN1`,
        controller_no: `CTRL-${suf}-MAN1`,
      },
    });
    assert.strictEqual(opRes.status, 201);
    const manUnitId = opRes.data.units[0].id;

    const saleRes = await reqJson(baseUrl, 'POST', '/sales/invoices', {
      token: tokenA,
      firmId: firmA,
      body: {
        invoice_type: 'RETAIL',
        billing_mode: 'GST',
        customer_name: 'E-Cycle Walk-in',
        items: [
          {
            cycle_unit_id: manUnitId,
            selling_price: 29500,
            gst_rate: 5,
            hsn_code: '87116010',
          },
        ],
        payment_mode: 'CASH',
        paid_amount: 29500,
      },
    });
    assert.strictEqual(saleRes.status, 201, `POS sale failed: ${JSON.stringify(saleRes.data)}`);
    const siRes = await pool.query(
      `SELECT e_cycle_serials_json FROM sales_items WHERE cycle_unit_id = $1 LIMIT 1`,
      [manUnitId]
    );
    assert.strictEqual(siRes.rows[0].e_cycle_serials_json.controller_no, `CTRL-${suf}-MAN1`);
    assert.strictEqual(siRes.rows[0].e_cycle_serials_json.battery_no, `BAT-${suf}-MAN1`);

    // 7. Closed FY 403 guard
    const fyRes = await reqJson(baseUrl, 'GET', '/financial-years', { token: tokenA, firmId: firmA });
    const activeFy = (fyRes.data.financial_years || []).find((f) => f.is_active) || fyRes.data.financial_years?.[0];
    if (activeFy) {
      await pool.query(`UPDATE financial_years SET is_closed = TRUE, status = 'CLOSED' WHERE id = $1`, [activeFy.id]);
      const closedCommit = await reqJson(baseUrl, 'POST', '/bulk-import/STOCK/commit', {
        token: tokenA,
        firmId: firmA,
        body: { rows: ecPreview.data.rows.filter((r) => r.status === 'VALID') },
      });
      assert.strictEqual(closedCommit.status, 403);
      await pool.query(`UPDATE financial_years SET is_closed = FALSE, status = 'ACTIVE' WHERE id = $1`, [activeFy.id]);
    }

    console.log('ALL E-CYCLE E2E TESTS PASSED!');
  } finally {
    for (const sid of cleanupShopIds) {
      await pool.query('ALTER TABLE audit_logs DISABLE TRIGGER ALL').catch(() => {});
      await pool.query('ALTER TABLE super_admin_audit_logs DISABLE TRIGGER ALL').catch(() => {});
      await pool.query('DELETE FROM shops WHERE id = $1', [sid]).catch(() => {});
      await pool.query('ALTER TABLE audit_logs ENABLE TRIGGER ALL').catch(() => {});
      await pool.query('ALTER TABLE super_admin_audit_logs ENABLE TRIGGER ALL').catch(() => {});
    }
    for (const oid of cleanupOwnerIds) {
      await pool.query('DELETE FROM owners WHERE id = $1', [oid]).catch(() => {});
    }
    server.close();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('E-CYCLE TEST FAILED:', err);
  process.exit(1);
});
