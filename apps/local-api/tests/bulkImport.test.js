/* eslint-disable no-console */
const assert = require('assert');
const http = require('http');
const crypto = require('crypto');
const ExcelJS = require('exceljs');
const JSZip = require('jszip');

const API_BASE = process.env.QA_API_BASE || 'http://127.0.0.1:5000/api';

function requestRaw(method, path, body = null, headers = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${API_BASE}${path}`);
    const payload = body !== null ? (Buffer.isBuffer(body) ? body : JSON.stringify(body)) : null;
    const req = http.request(
      url,
      {
        method,
        headers: {
          ...(payload && !Buffer.isBuffer(body)
            ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          let data = null;
          const ct = String(res.headers['content-type'] || '');
          if (ct.includes('application/json') || buf.toString('utf8').trim().startsWith('{')) {
            try {
              data = JSON.parse(buf.toString('utf8'));
            } catch {
              data = buf.toString('utf8');
            }
          }
          resolve({ status: res.statusCode, headers: res.headers, buffer: buf, data });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function uploadXlsx(path, { buffer, fileName = 'upload.xlsx', fields = {}, headers = {} }) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${API_BASE}${path}`);
    const boundary = `----BulkImportBoundary${crypto.randomBytes(6).toString('hex')}`;
    const chunks = [];
    for (const [k, v] of Object.entries(fields)) {
      chunks.push(
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`)
      );
    }
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`
      )
    );
    chunks.push(buffer);
    chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
    const bodyBuf = Buffer.concat(chunks);

    const req = http.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': bodyBuf.length,
          ...headers,
        },
      },
      (res) => {
        const resChunks = [];
        res.on('data', (c) => resChunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(resChunks);
          let data = null;
          try {
            data = JSON.parse(buf.toString('utf8'));
          } catch {
            data = buf.toString('utf8');
          }
          resolve({ status: res.statusCode, data });
        });
      }
    );
    req.on('error', reject);
    req.write(bodyBuf);
    req.end();
  });
}

async function run() {
  console.log('Running Phase 3 Real-Data Excel Bulk Import E2E Tests...');
  let shopIdA = null;
  let shopIdB = null;

  try {
    // 1. Firm Isolation Setup (Firm A & Firm B)
    const tA = await requestRaw('POST', '/auth/start-free-trial', {});
    assert.strictEqual(tA.status, 201);
    const tokenA = tA.data.token;
    shopIdA = tA.data.shop?.id || tA.data.user?.shop_id;
    const authA = { Authorization: `Bearer ${tokenA}` };

    const tB = await requestRaw('POST', '/auth/start-free-trial', {});
    assert.strictEqual(tB.status, 201);
    const tokenB = tB.data.token;
    shopIdB = tB.data.shop?.id || tB.data.user?.shop_id;
    const authB = { Authorization: `Bearer ${tokenB}` };

    // Add a Firm B-only supplier so we verify zero cross-firm leakage into Firm A's _Lookups
    const supB = await requestRaw(
      'POST',
      '/suppliers',
      {
        name: 'FirmB Secret Cycles',
        state: 'Karnataka',
        credit_days: 45,
        gstin: '29AAXPT1234A1Z5',
        msme_udyam_no: 'UDYAM-KA-01-0009999',
        bank_name: 'SBI',
        account_no: '11223344556',
        ifsc_code: 'SBIN0001234',
        upi_id: 'firmb@oksbi',
      },
      authB
    );
    assert.strictEqual(supB.status, 201);

    // Verify single-supplier API rejects missing mandatory fields (e.g. missing UPI/IFSC/MSME/Bank)
    const badSingleSup = await requestRaw(
      'POST',
      '/suppliers',
      { name: 'Incomplete Supplier', state: 'Maharashtra', credit_days: 45 },
      authA
    );
    assert.strictEqual(badSingleSup.status, 400, 'Single supplier create without mandatory fields must return 400');

    // 2. Suppliers Real-Data .xlsx Test
    const supTplRes = await requestRaw('GET', '/bulk-import/SUPPLIERS/template', null, authA);
    assert.strictEqual(supTplRes.status, 200);
    const supWb = new ExcelJS.Workbook();
    await supWb.xlsx.load(supTplRes.buffer);
    const supWs = supWb.getWorksheet('Import_Data');
    assert.ok(supWs, 'Import_Data sheet must exist');

    // Row 2 is sample; add realistic valid & invalid rows
    supWs.addRow(['Sangamner Cycle Mart', '', 45, '27AAXPT1234A1Z5', 'UDYAM-MH-01-0001234', 'Kotak Mahindra Bank', '9800001111', 'KKBK0001753', 'testcycle@okaxis', '9800001111', 'Sangamner', 0]);
    supWs.addRow(['Punjab Wheels', 'Ludhiana Branch', 30, '03AAFCT1234B1Z2', 'UDYAM-PB-01-0005678', 'HDFC Bank', '501000123456', 'HDFC0001234', 'punjab@okhdfcbank', '9811122233', 'Ludhiana', 5000]);
    // Invalid rows
    supWs.addRow(['Missing GSTIN Sup', '', 45, '', 'UDYAM-MH-01-0001234', 'HDFC', '1234567890', 'HDFC0001234', 'a@okaxis', '9800001112', 'Pune', 0]);
    supWs.addRow(['Bad IFSC & UPI Sup', '', 45, '27AAXPT1234A1Z5', 'UDYAM-MH-01-0001234', 'HDFC', '1234567890', 'BADIFSC', 'not-a-upi', '9800001113', 'Pune', 0]);
    supWs.addRow(['Sangamner Cycle Mart', '', 45, '27AAXPT1234A1Z5', 'UDYAM-MH-01-0001234', 'Kotak Mahindra Bank', '9800001111', 'KKBK0001753', 'testcycle@okaxis', '9800001111', 'Sangamner', 0]); // Duplicate in file

    const supBuf = Buffer.from(await supWb.xlsx.writeBuffer());
    const supPreview = await uploadXlsx('/bulk-import/SUPPLIERS/preview', { buffer: supBuf, headers: authA });
    assert.strictEqual(supPreview.status, 200);
    assert.strictEqual(supPreview.data.counts.valid, 2, `Expected 2 valid suppliers, got ${JSON.stringify(supPreview.data.counts)}`);
    assert.strictEqual(supPreview.data.counts.error, 3, `Expected 3 error supplier rows, got ${JSON.stringify(supPreview.data.counts)}`);

    const supCommit = await requestRaw(
      'POST',
      '/bulk-import/SUPPLIERS/commit',
      { rows: supPreview.data.rows, template_version: supPreview.data.catalog_version },
      authA
    );
    assert.strictEqual(supCommit.status, 201);
    assert.strictEqual(supCommit.data.inserted_count, 2);

    // Confirm Punjab Wheels derived State = Punjab from 03... GSTIN
    const supList = await requestRaw('GET', '/suppliers', null, authA);
    const punjabRow = supList.data.suppliers.find((s) => s.name === 'Punjab Wheels');
    assert.strictEqual(punjabRow.state, 'Punjab');

    // 3. Masters Real-Data .xlsx Test
    const masTplRes = await requestRaw('GET', '/bulk-import/MASTERS/template', null, authA);
    assert.strictEqual(masTplRes.status, 200);
    const masWb = new ExcelJS.Workbook();
    await masWb.xlsx.load(masTplRes.buffer);
    const masWs = masWb.getWorksheet('Import_Data');
    const masLookups = masWb.getWorksheet('_Lookups');
    const seededBrand = String(masLookups.getCell('A2').value || 'Hero');
    const seededCat = String(masLookups.getCell('B2').value || 'MTB');

    masWs.addRow([seededBrand, seededCat, 'Keysto Archer 29 SS', '29T', 'Black', '87120010', '5%', 'Rs. 14,500', '12,500', '11,000']);
    masWs.addRow([seededBrand, seededCat, 'Keysto Insane 29x2.40 SS', '29T', 'Blue', '87120010', 0, 16500, 17000, 12500]); // 0% GST valid, wholesale > MRP warning
    masWs.addRow(['UnknownBrandXYZ', seededCat, 'Ghost Cycle', '26T', 'Red', '87120010', '', 9000, 8000, 7000]);

    // Check _Lookups States = 36 (with Andaman and Nicobar Islands), zero duplicate Brands, and standard <dataValidations> (no x14)
    const stateVals = [];
    for (let r = 2; r <= 50; r += 1) {
      const sv = String(masLookups.getCell(`H${r}`).value || '').trim();
      if (sv) stateVals.push(sv);
    }
    assert.strictEqual(stateVals.length, 36, `Expected 36 Indian States+UTs, got ${stateVals.length}`);
    assert.ok(stateVals.includes('Andaman and Nicobar Islands'), 'States must include Andaman and Nicobar Islands');

    const brandVals = [];
    for (let r = 2; r <= 100; r += 1) {
      const bv = String(masLookups.getCell(`A${r}`).value || '').trim();
      if (bv) brandVals.push(bv.toLowerCase());
    }
    assert.strictEqual(new Set(brandVals).size, brandVals.length, '_Lookups!Brands must have 0 duplicates');

    const masBuf = Buffer.from(await masWb.xlsx.writeBuffer());
    const masZip = await JSZip.loadAsync(masBuf);
    const sheet1Xml = await masZip.file('xl/worksheets/sheet1.xml').async('string');
    assert.ok(sheet1Xml.includes('<dataValidations'), 'sheet1.xml must use standard OOXML <dataValidations>');
    assert.ok(!sheet1Xml.includes('x14:dataValidations'), 'sheet1.xml must NOT emit x14:dataValidations');

    // Wrong-module upload guard: MASTERS file uploaded on STOCK -> 400 with clear message
    const wrongMod = await uploadXlsx('/bulk-import/STOCK/preview', { buffer: masBuf, headers: authA });
    assert.strictEqual(wrongMod.status, 400);
    assert.ok(String(wrongMod.data.error).includes('MASTERS Excel template'), `Unexpected error: ${wrongMod.data.error}`);

    const masPreview = await uploadXlsx('/bulk-import/MASTERS/preview', { buffer: masBuf, headers: authA });
    assert.strictEqual(masPreview.status, 200);
    assert.strictEqual(masPreview.data.skipped_sample_count, 1, 'Expected 1 [SAMPLE] row skipped');
    assert.strictEqual(masPreview.data.counts.valid, 2);
    assert.strictEqual(masPreview.data.counts.error, 1);
    assert.ok(masPreview.data.rows[1].warnings?.includes('Wholesale Price exceeds MRP'), 'Expected Wholesale > MRP warning');

    const masCommit = await requestRaw(
      'POST',
      '/bulk-import/MASTERS/commit',
      { rows: masPreview.data.rows },
      authA
    );
    assert.strictEqual(masCommit.status, 201);
    assert.strictEqual(masCommit.data.inserted_count, 2);

    // 4. Dynamic Dropdown Update & Stale-Template Test
    const stockTplV1 = await requestRaw('GET', '/bulk-import/STOCK/template', null, authA);
    assert.strictEqual(stockTplV1.status, 200);
    const v1Version = stockTplV1.headers['x-catalog-version'];

    // Add a new Brand + Category + Supplier to Firm A
    const compRes = await requestRaw('GET', '/masters/companies', null, authA);
    const compId = compRes.data.companies?.[0]?.id;
    await requestRaw('POST', '/masters/brands', { name: 'TrekDemo', company_id: compId }, authA);
    await requestRaw('POST', '/masters/categories', { name: 'E-Cycle-Test' }, authA);
    await requestRaw(
      'POST',
      '/suppliers',
      {
        name: 'Pune E-Wheels',
        state: 'Maharashtra',
        credit_days: 45,
        gstin: '27AAFCT1234B1Z2',
        msme_udyam_no: 'UDYAM-MH-02-0001111',
        bank_name: 'ICICI Bank',
        account_no: '445566778899',
        ifsc_code: 'ICIC0001234',
        upi_id: 'punewheels@okicici',
      },
      authA
    );

    const stockTplV2 = await requestRaw('GET', '/bulk-import/STOCK/template', null, authA);
    assert.strictEqual(stockTplV2.status, 200);
    const v2Version = stockTplV2.headers['x-catalog-version'];
    assert.notStrictEqual(v1Version, v2Version, 'catalog_version must change when Brand/Category/Supplier added');

    const v2Wb = new ExcelJS.Workbook();
    await v2Wb.xlsx.load(stockTplV2.buffer);
    const stockZip = await JSZip.loadAsync(stockTplV2.buffer);
    const stockSheet1Xml = await stockZip.file('xl/worksheets/sheet1.xml').async('string');
    assert.ok(stockSheet1Xml.includes('<dataValidations'), 'STOCK sheet1.xml must use standard OOXML <dataValidations>');
    assert.ok(!stockSheet1Xml.includes('x14:dataValidations'), 'STOCK sheet1.xml must NOT emit x14:dataValidations');
    const v2Lookups = v2Wb.getWorksheet('_Lookups');
    const lookupStrings = [];
    v2Lookups.eachRow((r) => r.eachCell((c) => lookupStrings.push(String(c.value || ''))));
    assert.ok(lookupStrings.includes('TrekDemo'), '_Lookups must include newly added TrekDemo');
    assert.ok(lookupStrings.includes('Pune E-Wheels'), '_Lookups must include Pune E-Wheels');
    assert.ok(!lookupStrings.includes('FirmB Secret Cycles'), '_Lookups must NOT leak Firm B data');

    // Upload stale v1 template -> is_stale_template must be true
    const v1Wb = new ExcelJS.Workbook();
    await v1Wb.xlsx.load(stockTplV1.buffer);
    const stalePreview = await uploadXlsx('/bulk-import/STOCK/preview', {
      buffer: Buffer.from(await v1Wb.xlsx.writeBuffer()),
      headers: authA,
    });
    assert.strictEqual(stalePreview.status, 200);
    assert.strictEqual(stalePreview.data.is_stale_template, true, 'Uploading v1 template after v2 change must flag is_stale_template');

    // Cross-firm check: upload Firm A template while authenticated as Firm B -> 403
    const crossFirm = await uploadXlsx('/bulk-import/STOCK/preview', {
      buffer: stockTplV2.buffer,
      headers: authB,
    });
    assert.strictEqual(crossFirm.status, 403, 'Cross-firm template upload must return 403');

    // 5. Stock & Frame No. Real-Data .xlsx Test (new column order + FRAME Qty guard + backward compat)
    const v2Ws = v2Wb.getWorksheet('Import_Data');
    assert.strictEqual(v2Ws.getRow(1).getCell(1).value, 'Model / Variant *', 'Model / Variant * must be column A');
    assert.ok(v2Ws.getColumn(1).width >= 48, 'Model / Variant * width must be >= 48');
    assert.ok(v2Ws.getColumn(8).width >= 34, 'Supplier Name width must be >= 34');
    assert.strictEqual(v2Ws.getRow(1).getCell(9).value, 'Auto: Brand', 'Auto: Brand must be column I');
    assert.ok(!v2Ws.getCell('I3').dataValidation?.type, 'Auto: Brand must NOT have dropdown validation');

    const archerKey = `${seededBrand} | Keysto Archer 29 SS | 29T | Black`;
    const insaneKey = `${seededBrand} | Keysto Insane 29x2.40 SS | 29T | Blue`;

    // New column order: [model_key, entry_type, frame_number, quantity, purchase_rate, selling_price, mrp, supplier_name, auto_brand, auto_category, auto_size, auto_color]
    v2Ws.addRow([archerKey, 'FRAME', '  kys-arc-26-0001  ', 1, 11000, 14500, 15000, 'Pune E-Wheels', seededBrand, seededCat, '29T', 'Black']);
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0002', 1, 11000, 14500, 15000, 'Pune E-Wheels', seededBrand, seededCat, '29T', 'Black']);
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0003', 1, 11000, 14500, 15000, 'Pune E-Wheels', seededBrand, seededCat, '29T', 'Black']);
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0004', 1, 11000, 14500, 15000, 'Pune E-Wheels', seededBrand, seededCat, '29T', 'Black']);
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0006', '', 11000, 14500, 15000, 'Pune E-Wheels', '', '', '', '']);
    // 2 valid BULK rows (6 + 2)
    v2Ws.addRow([archerKey, 'BULK', '', 6, 11000, 14500, 15000, 'Pune E-Wheels', seededBrand, seededCat, '29T', 'Black']);
    v2Ws.addRow([insaneKey, 'BULK', '', 2, 12500, 16500, 17000, 'Pune E-Wheels', seededBrand, seededCat, '29T', 'Blue']);
    // Error rows:
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0001', 1, 11000, 14500, 15000, '', seededBrand, seededCat, '29T', 'Black']); // dup in file
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0005', 1, 11000, 14500, 15000, '', seededBrand, seededCat, '24T', 'Black']); // size mismatch
    v2Ws.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0007', 1, 11000, 14500, 15000, '', 'Avon', 'Electric Cycles (E-Cycles)', '16T', 'Black']); // 3-way mismatch
    v2Ws.addRow([archerKey, 'FRAME', '2', 20, 11000, 14500, 15000, '', seededBrand, seededCat, '29T', 'Black']); // FRAME with Qty=20 -> MUST reject + suggest_switch_to_bulk
    v2Ws.addRow([archerKey, 'BULK', '', 0, 11000, 14500, 15000, '', seededBrand, seededCat, '29T', 'Black']); // invalid qty 0
    v2Ws.addRow([archerKey, 'BULK', '', -3, 11000, 14500, 15000, '', seededBrand, seededCat, '29T', 'Black']); // invalid qty -3
    v2Ws.addRow([archerKey, 'FRAME', '=SUM(1+1)', 0, 0, 0, 0, '', seededBrand, seededCat, '29T', 'Black']); // formula injection + bad purchase rate

    const stockBuf = Buffer.from(await v2Wb.xlsx.writeBuffer());
    const stockPreview = await uploadXlsx('/bulk-import/STOCK/preview', { buffer: stockBuf, headers: authA });
    assert.strictEqual(stockPreview.status, 200);
    assert.strictEqual(stockPreview.data.counts.valid, 7, `Expected 7 valid stock rows, got ${JSON.stringify(stockPreview.data.counts)}`);
    assert.strictEqual(stockPreview.data.counts.error, 7, `Expected 7 error stock rows, got ${JSON.stringify(stockPreview.data.counts)}`);

    const blankAutoFillRow = stockPreview.data.rows[4];
    assert.strictEqual(blankAutoFillRow.status, 'VALID', 'Blank Auto: Brand/Category/Size with valid Model/Variant must auto-fill as VALID');
    assert.strictEqual(blankAutoFillRow.normalized.brand, seededBrand);
    assert.strictEqual(blankAutoFillRow.normalized.size, '29T');

    const threeWayMismatchRow = stockPreview.data.rows[9];
    assert.strictEqual(threeWayMismatchRow.status, 'ERROR');
    assert.strictEqual(threeWayMismatchRow.errors.length, 3, 'Expected 3 separate mismatch errors');
    assert.ok(threeWayMismatchRow.errors.every((e) => !e.endsWith('.')), 'Mismatch errors must not end with trailing period');
    assert.strictEqual(threeWayMismatchRow.matched_variant?.brand, seededBrand);
    assert.strictEqual(threeWayMismatchRow.matched_variant?.category, seededCat);
    assert.strictEqual(threeWayMismatchRow.matched_variant?.size, '29T');

    const frameQty20Row = stockPreview.data.rows[10];
    assert.strictEqual(frameQty20Row.status, 'ERROR', 'FRAME with Qty=20 must NOT silently coerce to 1');
    assert.strictEqual(frameQty20Row.suggest_switch_to_bulk, true);
    assert.strictEqual(frameQty20Row.normalized.quantity, 20);
    assert.ok(frameQty20Row.errors.some((e) => e.includes('Entry Type is FRAME but Qty is 20')));

    // Backward compatibility: old column-order template (Brand, Category, Model, Size...) + BULK Qty=20 test
    const oldOrderPreview = await requestRaw(
      'POST',
      '/bulk-import/STOCK/preview',
      {
        rows: [
          {
            Brand: seededBrand,
            Category: seededCat,
            'Model / Variant *': insaneKey,
            Size: '29T',
            Color: 'Blue',
            'Entry Type *': 'BULK',
            'Frame No.': '',
            Qty: 20,
            'Purchase Rate *': 12500,
          },
        ],
        skip_sample_rows: false,
      },
      authA
    );
    assert.strictEqual(oldOrderPreview.status, 200);
    assert.strictEqual(oldOrderPreview.data.counts.valid, 1);
    const bulk20Commit = await requestRaw(
      'POST',
      '/bulk-import/STOCK/commit',
      { rows: oldOrderPreview.data.rows },
      authA
    );
    assert.strictEqual(bulk20Commit.status, 201);
    assert.strictEqual(bulk20Commit.data.inserted_count, 20, 'BULK Qty=20 must import 20 into bulk_qty');

    const stockCommit = await requestRaw(
      'POST',
      '/bulk-import/STOCK/commit',
      { rows: stockPreview.data.rows, template_version: stockPreview.data.catalog_version },
      authA
    );
    assert.strictEqual(stockCommit.status, 201);
    assert.strictEqual(stockCommit.data.inserted_count, 13, 'Expected 5 frames + 8 bulk = 13 units imported');

    // Download Error_Rows.xlsx and verify formula neutralization
    const errXlsxRes = await requestRaw(
      'POST',
      '/bulk-import/STOCK/error-rows',
      { error_rows: stockCommit.data.error_rows },
      authA
    );
    assert.strictEqual(errXlsxRes.status, 200);
    const errWb = new ExcelJS.Workbook();
    await errWb.xlsx.load(errXlsxRes.buffer);
    const errWs = errWb.getWorksheet('Import_Data');
    const errValues = [];
    errWs.eachRow((r) => r.eachCell((c) => errValues.push(String(c.value || ''))));
    assert.ok(errValues.some((v) => v === "'=SUM(1+1)"), 'Formula injection cell must be neutralized with leading apostrophe');

    // Verify DB stock pool totals for Keysto Archer (5 frames + 6 bulk = 11 total)
    const availAfter = await requestRaw('GET', '/stock/available', null, authA);
    const archerVar = availAfter.data.variants.find((v) => v.model_name === 'Keysto Archer 29 SS');
    assert.strictEqual(Number(archerVar.available_frames), 5);
    assert.strictEqual(Number(archerVar.bulk_qty), 6);
    assert.strictEqual(Number(archerVar.total_available), 11);

    // Wholesale sell 8 units -> consumes 6 bulk + 2 FIFO frames -> leaves 0 bulk + 3 frames
    const whlSell = await requestRaw(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        items: [{ variant_id: archerVar.variant_id, qty: 8, selling_price: 13500, gst_rate: 5 }],
      },
      authA
    );
    assert.strictEqual(whlSell.status, 201);

    const availMid = await requestRaw('GET', '/stock/available', null, authA);
    const archerMid = availMid.data.variants.find((v) => v.model_name === 'Keysto Archer 29 SS');
    assert.strictEqual(Number(archerMid.bulk_qty), 0);
    assert.strictEqual(Number(archerMid.available_frames), 3);

    // Attempt Undo on Stock batch that now has sold units -> must be BLOCKED (409)
    const blockedUndo = await requestRaw('POST', `/bulk-import/batches/${stockCommit.data.batch_id}/undo`, {}, authA);
    assert.strictEqual(blockedUndo.status, 409, 'Undo must be blocked when imported stock is referenced by invoice');

    // 6. Customers Real-Data .xlsx Test + Batch Undo
    const custTpl = await requestRaw('GET', '/bulk-import/CUSTOMERS/template', null, authA);
    assert.strictEqual(custTpl.status, 200);
    const custWb = new ExcelJS.Workbook();
    await custWb.xlsx.load(custTpl.buffer);
    const custWs = custWb.getWorksheet('Import_Data');
    custWs.addRow(['Ganesh Motors', '+91 98000-00001', 'Wholesale', 'MIDC Road', 'Sangamner', 'Maharashtra', '', 1500]);
    custWs.addRow(['Bad Mobile Cust', '12345678', 'Retail', 'Pune', 'Pune', 'Maharashtra', '', 0]);

    const custBuf = Buffer.from(await custWb.xlsx.writeBuffer());
    const custPreview = await uploadXlsx('/bulk-import/CUSTOMERS/preview', { buffer: custBuf, headers: authA });
    assert.strictEqual(custPreview.status, 200);
    assert.strictEqual(custPreview.data.counts.valid, 1);
    assert.strictEqual(custPreview.data.counts.error, 1);

    const custCommit = await requestRaw(
      'POST',
      '/bulk-import/CUSTOMERS/commit',
      { rows: custPreview.data.rows },
      authA
    );
    assert.strictEqual(custCommit.status, 201);
    assert.strictEqual(custCommit.data.inserted_count, 1);

    // Undo unreferenced Customer batch -> must succeed
    const custUndo = await requestRaw('POST', `/bulk-import/batches/${custCommit.data.batch_id}/undo`, {}, authA);
    assert.strictEqual(custUndo.status, 200);
    assert.strictEqual(custUndo.data.undone, true);

    // 7. DB-existing duplicate Frame No. rejection (not just in-file duplicates)
    const dbDupWb = new ExcelJS.Workbook();
    await dbDupWb.xlsx.load(stockTplV2.buffer);
    const dbDupWs = dbDupWb.getWorksheet('Import_Data');
    dbDupWs.addRow([archerKey, 'FRAME', 'KYS-ARC-26-0002', 1, 11000, 14500, 15000, '', seededBrand, seededCat, '29T', 'Black']);
    const dbDupPreview = await uploadXlsx('/bulk-import/STOCK/preview', {
      buffer: Buffer.from(await dbDupWb.xlsx.writeBuffer()),
      headers: authA,
    });
    assert.strictEqual(dbDupPreview.status, 200);
    assert.strictEqual(dbDupPreview.data.counts.duplicate, 1, 'DB-existing frame must be flagged DUPLICATE');
    assert.ok(String(dbDupPreview.data.rows[0].errors[0]).includes('already exists in stock'));

    // 8. Legacy Bulk Add Cycles & Opening Stock checks (dup reject + invalid qty reject + closed-FY 403)
    const badOpening = await requestRaw('POST', '/stock/opening', { variant_id: archerVar.variant_id, quantity: 0 }, authA);
    assert.strictEqual(badOpening.status, 400, 'Opening Stock with qty 0 must return 400');

    const dupBulkAdd = await requestRaw(
      'POST',
      '/stock/bulk-add',
      { variant_id: archerVar.variant_id, units: [{ frame_number: 'KYS-ARC-26-0002' }] },
      authA
    );
    assert.strictEqual(dupBulkAdd.status, 409, 'Bulk Add Cycles with DB-existing frame must return 409');

    // 9. Closed/Previous Financial Year returns 403 on POST /api/bulk-import/:module/commit & /stock/opening
    const fyListRes = await requestRaw('GET', '/financial-years', null, authA);
    const activeFyId = fyListRes.data.active_fy?.id || fyListRes.data.financial_years?.[0]?.id;
    const ownerPass = tA.data.credentials?.password || tA.data.password || 'Demo@1234';
    if (activeFyId) {
      const closeRes = await requestRaw(
        'POST',
        `/financial-years/${activeFyId}/close`,
        { owner_password: ownerPass, next_code: '27-28' },
        authA
      );
      if (closeRes.status === 200) {
        const closedBulkWrite = await requestRaw(
          'POST',
          '/bulk-import/STOCK/commit',
          { rows: stockPreview.data.rows },
          { ...authA, 'X-Financial-Year-Id': activeFyId }
        );
        assert.strictEqual(closedBulkWrite.status, 403, 'Closed FY must return 403 on /api/bulk-import/STOCK/commit');

        const closedOpeningWrite = await requestRaw(
          'POST',
          '/stock/opening',
          { variant_id: archerVar.variant_id, stock_mode: 'BULK', quantity: 1 },
          { ...authA, 'X-Financial-Year-Id': activeFyId }
        );
        assert.strictEqual(closedOpeningWrite.status, 403, 'Closed FY must return 403 on /api/stock/opening');
      }
    }

    console.log('ALL PHASE 3 REAL-DATA EXCEL BULK IMPORT TESTS PASSED!');
  } finally {
    if (shopIdA || shopIdB) {
      try {
        const pool = require('../src/db/pool');
        for (const sid of [shopIdA, shopIdB].filter(Boolean)) {
          await pool.query(`DELETE FROM shops WHERE id = $1`, [sid]);
        }
        await pool.end();
      } catch {
        // ignore
      }
    }
  }
}

run().catch((err) => {
  console.error('BULK IMPORT TEST FAILED:', err);
  process.exit(1);
});
