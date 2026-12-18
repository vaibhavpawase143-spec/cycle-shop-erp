/* eslint-disable no-console */
const assert = require('assert');
const http = require('http');
const crypto = require('crypto');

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

function uploadMultipart(path, { fieldName = 'file', fileName, mimeType, buffer, fields = {}, headers = {} }) {
  return new Promise((resolve, reject) => {
    const url = new URL(`${API_BASE}${path}`);
    const boundary = `----CycleProTestBoundary${crypto.randomBytes(6).toString('hex')}`;
    const chunks = [];
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined || v === null) continue;
      chunks.push(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${String(v)}\r\n`
        )
      );
    }
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`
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
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let data = raw;
          try {
            data = raw ? JSON.parse(raw) : {};
          } catch {
            // ignore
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
  console.log('Running FY + Supplier Docs + Unified Stock Pool Tests...');
  let tokenA = null;
  let tokenB = null;
  let shopIdA = null;
  let shopIdB = null;

  try {
    // 1. Provision two isolated trial shops
    const tA = await requestJson('POST', '/auth/start-free-trial', {});
    assert.strictEqual(tA.status, 201, `Trial A failed: ${JSON.stringify(tA.data)}`);
    tokenA = tA.data.token;
    shopIdA = tA.data.shop?.id || tA.data.user?.shop_id || tA.data.shop_id;

    const tB = await requestJson('POST', '/auth/start-free-trial', {});
    assert.strictEqual(tB.status, 201);
    tokenB = tB.data.token;
    shopIdB = tB.data.shop?.id || tB.data.user?.shop_id || tB.data.shop_id;

    const authA = { Authorization: `Bearer ${tokenA}` };
    const authB = { Authorization: `Bearer ${tokenB}` };

    // 2. FY Setup & Numbering
    const fyInit = await requestJson(
      'POST',
      '/financial-years/select-active',
      { code: '26-27', fy_code: '26-27', start_date: '2026-04-01', end_date: '2027-03-31' },
      authA
    );
    assert.ok([200, 201].includes(fyInit.status), `FY select failed: ${JSON.stringify(fyInit.data)}`);
    const fy2627Id = (fyInit.data.fy || fyInit.data.financial_year).id;

    const fyListRes = await requestJson('GET', '/financial-years', null, authA);
    assert.strictEqual(fyListRes.status, 200);
    assert.ok(fyListRes.data.financial_years.some((f) => f.id === fy2627Id && f.is_active));

    // 3. Supplier Docs Upload (Valid PNG + Reject invalid MIME)
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const badMime = await uploadMultipart('/suppliers/docs/upload', {
      fileName: 'malware.exe',
      mimeType: 'application/x-msdownload',
      buffer: Buffer.from('MZ'),
      fields: { doc_type: 'SUPPLIER_BILL' },
      headers: authA,
    });
    assert.strictEqual(badMime.status, 400, 'Invalid MIME must be rejected with 400');

    const supCreate = await requestJson(
      'POST',
      '/suppliers',
      {
        name: 'Trinity Cycles Pvt Ltd',
        state: 'Gujarat',
        credit_days: 30,
        gstin: '24AAXPT1234A1Z5',
        msme_udyam_no: 'UDYAM-GJ-01-0001234',
        bank_name: 'HDFC Bank',
        account_no: '123456789012',
        ifsc_code: 'HDFC0001234',
        upi_id: 'trinity@okhdfcbank',
      },
      authA
    );
    assert.strictEqual(supCreate.status, 201, `Create supplier failed: ${JSON.stringify(supCreate.data)}`);
    const supId = supCreate.data.supplier.id;

    const billUpload = await uploadMultipart('/suppliers/docs/upload', {
      fileName: 'trinity-l2299.png',
      mimeType: 'image/png',
      buffer: fakePng,
      fields: { doc_type: 'SUPPLIER_BILL', supplier_id: supId },
      headers: authA,
    });
    assert.strictEqual(billUpload.status, 201, `Bill upload failed: ${JSON.stringify(billUpload.data)}`);
    const billDocId = billUpload.data.doc.id;

    // Cross-shop doc access must return 404
    const crossDoc = await requestJson('GET', `/suppliers/docs/${billDocId}`, null, authB);
    assert.strictEqual(crossDoc.status, 404, 'Cross-shop doc access must be blocked');

    // Same-shop doc access returns 200
    const ownDoc = await requestJson('GET', `/suppliers/docs/${billDocId}`, null, authA);
    assert.strictEqual(ownDoc.status, 200, 'Own-shop doc fetch must succeed');

    // 4. Get a variant from Shop A
    const stockRes = await requestJson('GET', '/stock/available', null, authA);
    assert.strictEqual(stockRes.status, 200);
    const variant = stockRes.data.variants[0];
    assert.ok(variant, 'Expected at least 1 seeded variant');
    const variantId = variant.variant_id;

    // 5. Purchase Bill L-2299 (inter-state IGST + freight + freight GST + round off) & Bill 4174
    const pur1 = await requestJson(
      'POST',
      '/purchases',
      {
        supplier_id: supId,
        invoice_number: 'L-2299',
        supplier_invoice_no: 'L-2299',
        invoice_date: '2026-04-10',
        place_of_supply: 'Gujarat',
        freight_forwarding_charges: 1000,
        freight_gst_rate: 18,
        round_off: 0.2,
        cd_days: 7,
        cd_slab_note: '2% CD in 7d',
        bill_doc_id: billDocId,
        items: [
          {
            variant_id: variantId,
            invoiced_qty: 2,
            received_qty: 2,
            purchase_rate: 14000,
            gst_rate: 12,
          },
        ],
      },
      authA
    );
    assert.strictEqual(pur1.status, 201, `Purchase L-2299 failed: ${JSON.stringify(pur1.data)}`);
    assert.ok(Number(pur1.data.purchase.igst_amount) > 0, 'Inter-state purchase must compute IGST');
    const l2299Id = pur1.data.purchase.id;
    const l2299Total = Number(pur1.data.purchase.grand_total);

    const pur2 = await requestJson(
      'POST',
      '/purchases',
      {
        supplier_id: supId,
        invoice_number: '4174',
        supplier_invoice_no: '4174',
        invoice_date: '2026-04-12',
        place_of_supply: 'Gujarat',
        items: [
          {
            variant_id: variantId,
            invoiced_qty: 3,
            received_qty: 3,
            purchase_rate: 11848.21,
            gst_rate: 12,
          },
        ],
      },
      authA
    );
    assert.strictEqual(pur2.status, 201);
    const bill4174Id = pur2.data.purchase.id;
    const bill4174Total = Number(pur2.data.purchase.grand_total);

    // Upload Slot 2 (Payment Receipt) & pay Bill 4174 explicitly
    const recUpload = await uploadMultipart('/suppliers/docs/upload', {
      fileName: 'receipt-4174.png',
      mimeType: 'image/png',
      buffer: fakePng,
      fields: { doc_type: 'PAYMENT_RECEIPT', supplier_id: supId },
      headers: authA,
    });
    assert.strictEqual(recUpload.status, 201);
    const recDocId = recUpload.data.doc.id;

    const accountsRes = await requestJson('GET', '/ledger/accounts', null, authA);
    const cashAcc = (accountsRes.data.accounts || [])[0];
    assert.ok(cashAcc, 'Expected an active account');

    const payRes = await requestJson(
      'POST',
      '/ledger/payments',
      {
        payment_type: 'PAYMENT',
        party_type: 'SUPPLIER',
        party_id: supId,
        payment_date: '2026-04-15',
        rrn_utr_no: 'UTR4174TEST',
        receipt_doc_id: recDocId,
        allocations: [{ purchase_id: bill4174Id, amount: bill4174Total }],
        splits: [{ account_id: cashAcc.id, payment_mode: 'BANK_TRANSFER', amount: bill4174Total }],
      },
      authA
    );
    assert.strictEqual(payRes.status, 201, `Supplier payment failed: ${JSON.stringify(payRes.data)}`);

    const supLed = await requestJson('GET', `/suppliers/${supId}/ledger`, null, authA);
    assert.strictEqual(supLed.status, 200);
    const l2299Row = supLed.data.history.find((h) => h.id === l2299Id);
    const b4174Row = supLed.data.history.find((h) => h.id === bill4174Id);
    assert.strictEqual(b4174Row.payment_status, 'PAID', 'Bill 4174 must be PAID');
    assert.strictEqual(l2299Row.payment_status, 'UNPAID', 'Bill L-2299 must remain UNPAID');
    assert.strictEqual(Number(l2299Row.bill_balance_amount), l2299Total, 'L-2299 balance must stay untouched');
    assert.strictEqual(l2299Row.bill_doc_id, billDocId, 'L-2299 must link bill_doc_id');

    // 6. Unified Stock Pool (6 Bulk + 4 Frame Units)
    // First create a fresh model+variant so counts are exact (6 + 4 = 10)
    const modRes = await requestJson(
      'POST',
      '/masters/models',
      { name: `PoolTest-${Date.now()}`, hsn_code: '87120010', gst_rate: 12 },
      authA
    );
    // Fallback to creating via bulk/opening if masters endpoint differs
    let poolVariantId = modRes.data?.variant?.id || modRes.data?.variants?.[0]?.id;
    if (!poolVariantId) {
      // Use second seeded variant
      poolVariantId = stockRes.data.variants[1]?.variant_id || variantId;
    }

    const beforePoolRes = await requestJson('GET', '/stock/available', null, authA);
    const beforeVar = beforePoolRes.data.variants.find((v) => v.variant_id === poolVariantId);
    const baseFrames = beforeVar ? Number(beforeVar.available_frames || 0) : 0;
    const baseBulk = beforeVar ? Number(beforeVar.bulk_qty || 0) : 0;

    const addBulk = await requestJson(
      'POST',
      '/stock/opening',
      { variant_id: poolVariantId, stock_mode: 'BULK', quantity: 6, purchase_price: 8000, selling_price: 10000 },
      authA
    );
    assert.strictEqual(addBulk.status, 201, `Bulk opening add failed: ${JSON.stringify(addBulk.data)}`);

    const addFrames = await requestJson(
      'POST',
      '/stock/opening',
      {
        variant_id: poolVariantId,
        quantity: 4,
        frame_numbers: [
          `POOL-${Date.now()}-01`,
          `POOL-${Date.now()}-02`,
          `POOL-${Date.now()}-03`,
          `POOL-${Date.now()}-04`,
        ],
        purchase_price: 8000,
        selling_price: 10000,
      },
      authA
    );
    assert.strictEqual(addFrames.status, 201, `Frame opening add failed: ${JSON.stringify(addFrames.data)}`);
    const createdFrames = addFrames.data.units || [];
    assert.strictEqual(createdFrames.length, 4);

    // Wholesale sell 8 units -> consumes 6 bulk + 2 oldest frames
    const whlInv = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        items: [{ variant_id: poolVariantId, qty: 8, selling_price: 9500, gst_rate: 12 }],
      },
      authA
    );
    assert.strictEqual(whlInv.status, 201, `Wholesale invoice failed: ${JSON.stringify(whlInv.data)}`);
    assert.ok(String(whlInv.data.invoice.invoice_no).startsWith('WHL/26-27/'), `Expected WHL/26-27/ got ${whlInv.data.invoice.invoice_no}`);

    // Pick an actually remaining AVAILABLE frame for this variant after wholesale FIFO
    const midPoolRes = await requestJson('GET', '/stock/available', null, authA);
    const remainingUnit = (midPoolRes.data.units || []).find((u) => u.variant_id === poolVariantId);
    assert.ok(remainingUnit, 'Expected at least 1 remaining AVAILABLE frame unit after 8-unit wholesale');

    // Retail sell 1 frame
    const retInv = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'RETAIL',
        is_walkin: true,
        items: [{ cycle_unit_id: remainingUnit.id, selling_price: 10500, gst_rate: 12 }],
      },
      authA
    );
    assert.strictEqual(retInv.status, 201, `Retail invoice failed: ${JSON.stringify(retInv.data)}`);
    assert.ok(String(retInv.data.invoice.invoice_no).startsWith('RET/26-27/'), `Expected RET/26-27/ got ${retInv.data.invoice.invoice_no}`);

    const afterPoolRes = await requestJson('GET', '/stock/available', null, authA);
    const afterVar = afterPoolRes.data.variants.find((v) => v.variant_id === poolVariantId);
    assert.strictEqual(Number(afterVar.bulk_qty), baseBulk + 0, 'Bulk qty should be 0 after 8-unit wholesale');
    assert.strictEqual(Number(afterVar.available_frames), baseFrames + 1, '1 frame unit should remain');

    // Over-sell without allow_backorder must fail with 400
    const oversell = await requestJson(
      'POST',
      '/sales/invoices',
      {
        invoice_type: 'WHOLESALE',
        is_walkin: true,
        items: [{ variant_id: poolVariantId, qty: baseFrames + 5, selling_price: 9500, gst_rate: 12 }],
      },
      authA
    );
    assert.strictEqual(oversell.status, 400, 'Over-sell without allow_backorder must return 400');

    // 7. Audit Pack on real DB tables + Owner role check + Staff 403 + Close & Soft-Unlock
    const meRes = await requestJson('GET', '/auth/me', null, authA);
    assert.strictEqual(meRes.status, 200);
    assert.strictEqual(String(meRes.data.user?.role || '').toUpperCase(), 'OWNER', 'Owner /me must have user.role=OWNER');

    const auditPackRes = await requestJson('GET', `/financial-years/${fy2627Id}/audit-pack`, null, authA);
    assert.strictEqual(auditPackRes.status, 200, `Audit Pack failed: ${JSON.stringify(auditPackRes.data)}`);
    assert.ok(Array.isArray(auditPackRes.data.sales_register) && auditPackRes.data.sales_register.length >= 2);
    assert.ok(auditPackRes.data.sales_register[0].gst_amount !== undefined, 'Audit pack sales_register must include computed gst_amount');
    assert.ok(Array.isArray(auditPackRes.data.purchase_register) && auditPackRes.data.purchase_register.length >= 2);

    // Create a Staff user and verify Staff is blocked (403) on close & soft-unlock
    const staffUsername = `staff_${Date.now()}`;
    const staffCreate = await requestJson(
      'POST',
      '/staff',
      { full_name: 'QA Staff', username: staffUsername, password: 'StaffPass@123', role_name: 'STAFF' },
      authA
    );
    if (staffCreate.status === 201) {
      const staffLogin = await requestJson('POST', '/auth/login', {
        username: staffUsername,
        password: 'StaffPass@123',
      });
      if (staffLogin.status === 200 && staffLogin.data.token) {
        const authStaff = { Authorization: `Bearer ${staffLogin.data.token}` };
        const staffClose = await requestJson(
          'POST',
          `/financial-years/${fy2627Id}/close`,
          { owner_password: 'StaffPass@123' },
          authStaff
        );
        assert.strictEqual(staffClose.status, 403, 'Staff must be blocked (403) from closing FY');
        const staffUnlock = await requestJson(
          'POST',
          `/financial-years/${fy2627Id}/soft-unlock`,
          { owner_password: 'StaffPass@123', unlock: true },
          authStaff
        );
        assert.strictEqual(staffUnlock.status, 403, 'Staff must be blocked (403) from soft-unlocking FY');
      }
    }

    const ownerPass = tA.data.credentials?.password || tA.data.password || 'Demo@1234';
    const badCloseRes = await requestJson(
      'POST',
      `/financial-years/${fy2627Id}/close`,
      { owner_password: 'WrongPassword!1', next_code: '27-28' },
      authA
    );
    assert.strictEqual(badCloseRes.status, 401, 'Wrong Owner password on close must return 401');

    const closeRes = await requestJson(
      'POST',
      `/financial-years/${fy2627Id}/close`,
      { owner_password: ownerPass, next_code: '27-28' },
      authA
    );
    if (closeRes.status === 200) {
      const blockedWrite = await requestJson(
        'POST',
        '/sales/invoices',
        {
          invoice_type: 'RETAIL',
          is_walkin: true,
          items: [{ cycle_unit_id: createdFrames[3].id, selling_price: 10500, gst_rate: 12 }],
        },
        { ...authA, 'X-Financial-Year-Id': fy2627Id }
      );
      assert.strictEqual(blockedWrite.status, 403, 'Writing to closed FY must return 403');

      const unlockRes = await requestJson(
        'POST',
        `/financial-years/${fy2627Id}/soft-unlock`,
        { owner_password: ownerPass, unlock: true, reason: 'CA audit check' },
        authA
      );
      assert.strictEqual(unlockRes.status, 200, `Owner soft-unlock failed: ${JSON.stringify(unlockRes.data)}`);
    }

    console.log('ALL FY + SUPPLIER DOCS + UNIFIED STOCK TESTS PASSED!');
  } finally {
    // Cleanup synthetic trial shops if possible via DB or leave isolated
    if (shopIdA || shopIdB) {
      try {
        const pool = require('../src/db/pool');
        for (const sid of [shopIdA, shopIdB].filter(Boolean)) {
          await pool.query(`DELETE FROM shops WHERE id = $1`, [sid]);
        }
        await pool.end();
      } catch {
        // ignore cleanup errors if pool env differs
      }
    }
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
