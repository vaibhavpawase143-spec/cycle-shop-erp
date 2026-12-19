/* eslint-disable no-console */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const assert = require('assert');
const crypto = require('crypto');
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

async function run() {
  console.log('Running Dynamic Invoice Field Position & Layout Tests...');
  await runAutoMigrations();
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const cleanupShopIds = [];
  const cleanupOwnerIds = [];

  try {
    const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
    const emailA = `dynpos-a-${suf.toLowerCase()}@example.com`;
    const emailB = `dynpos-b-${suf.toLowerCase()}@example.com`;
    const mobA = `9${Math.floor(100000000 + Math.random() * 899999999)}`;
    const mobB = `8${Math.floor(100000000 + Math.random() * 899999999)}`;

    // 1. Register Shop A & Shop B via start-free-trial
    const trialA = await reqJson(baseUrl, 'POST', '/auth/start-free-trial', {
      body: {
        shop_name: `DynPos Shop A ${suf}`,
        owner_name: `Owner A ${suf}`,
        email: emailA,
        mobile_no: mobA,
        password: 'Password@123',
        state: 'Maharashtra',
        state_code: '27',
        city: 'Pune',
      },
    });
    assert.strictEqual(trialA.status, 201, `Expected 201 creating Shop A, got ${trialA.status}: ${JSON.stringify(trialA.data)}`);
    const tokenA = trialA.data.token;
    const shopA = trialA.data.user.shop_id;
    cleanupShopIds.push(shopA);
    cleanupOwnerIds.push(trialA.data.user.id);

    const trialB = await reqJson(baseUrl, 'POST', '/auth/start-free-trial', {
      body: {
        shop_name: `DynPos Shop B ${suf}`,
        owner_name: `Owner B ${suf}`,
        email: emailB,
        mobile_no: mobB,
        password: 'Password@123',
        state: 'Maharashtra',
        state_code: '27',
        city: 'Pune',
      },
    });
    assert.strictEqual(trialB.status, 201, `Expected 201 creating Shop B, got ${trialB.status}`);
    const tokenB = trialB.data.token;
    const shopB = trialB.data.user.shop_id;
    cleanupShopIds.push(shopB);
    cleanupOwnerIds.push(trialB.data.user.id);

    // 2. Create a Staff user under Shop A (non-OWNER role)
    const staffEmail = `dynpos-staff-${suf.toLowerCase()}@example.com`;
    const staffMob = `7${Math.floor(100000000 + Math.random() * 899999999)}`;
    const roleRes = await pool.query(`SELECT id FROM roles WHERE name <> 'OWNER' ORDER BY name LIMIT 1`);
    assert.ok(roleRes.rows.length > 0, 'Expected at least one non-OWNER role in roles table');
    const staffRoleId = roleRes.rows[0].id;
    const staffCreateRes = await reqJson(baseUrl, 'POST', '/staff', {
      token: tokenA,
      body: {
        full_name: `Staff A ${suf}`,
        email: staffEmail,
        phone: staffMob,
        password: 'Password@123',
        role_id: staffRoleId,
      },
    });
    assert.strictEqual(staffCreateRes.status, 201, `Expected 201 creating staff, got ${staffCreateRes.status}: ${JSON.stringify(staffCreateRes.data)}`);

    const staffLoginRes = await reqJson(baseUrl, 'POST', '/auth/login', {
      body: { email: staffEmail, password: 'Password@123' },
    });
    assert.strictEqual(staffLoginRes.status, 200, `Expected 200 logging in staff, got ${staffLoginRes.status}`);
    const staffToken = staffLoginRes.data.token;

    // 3. Staff must get 403 when updating custom_bill_fields layout
    const staffPatchRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
      token: staffToken,
      body: {
        custom_bill_fields: [
          {
            id: 'staff_blocked',
            label: 'Staff Blocked',
            field_type: 'text',
            show_on_print: true,
          },
        ],
      },
    });
    assert.strictEqual(staffPatchRes.status, 403, `Expected 403 for Staff on custom_bill_fields, got ${staffPatchRes.status}`);

    // 4. Validation errors (400) for invalid zone, align, width, sort_order
    const badZoneRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
      token: tokenA,
      body: {
        custom_bill_fields: [
          { id: 'f_bad_zone', label: 'Bad Zone', field_type: 'text', zone: 'SIDEBAR' },
        ],
      },
    });
    assert.strictEqual(badZoneRes.status, 400, `Expected 400 for invalid zone, got ${badZoneRes.status}`);

    const badAlignRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
      token: tokenA,
      body: {
        custom_bill_fields: [
          { id: 'f_bad_align', label: 'Bad Align', field_type: 'text', align: 'JUSTIFY' },
        ],
      },
    });
    assert.strictEqual(badAlignRes.status, 400, `Expected 400 for invalid align, got ${badAlignRes.status}`);

    const badWidthRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
      token: tokenA,
      body: {
        custom_bill_fields: [
          { id: 'f_bad_width', label: 'Bad Width', field_type: 'text', width: 'QUARTER' },
        ],
      },
    });
    assert.strictEqual(badWidthRes.status, 400, `Expected 400 for invalid width, got ${badWidthRes.status}`);

    const badOrderRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
      token: tokenA,
      body: {
        custom_bill_fields: [
          { id: 'f_bad_order', label: 'Bad Order', field_type: 'text', sort_order: -1 },
        ],
      },
    });
    assert.strictEqual(badOrderRes.status, 400, `Expected 400 for negative sort_order, got ${badOrderRes.status}`);

    // 5. Owner A saves full 5-zone layout + 1 legacy field without position props
    const fieldsPayload = [
      {
        id: 'hdr_note',
        label: 'Festive Offer',
        field_type: 'text',
        show_on_print: true,
        zone: 'HEADER',
        sort_order: 0,
        align: 'CENTER',
        width: 'FULL',
        show_label: false,
        show_on_retail: true,
        show_on_wholesale: false,
        show_on_thermal: true,
      },
      {
        id: 'cust_ref',
        label: 'Referral',
        field_type: 'text',
        show_on_print: true,
        zone: 'CUSTOMER_BLOCK',
        sort_order: 0,
        align: 'LEFT',
        width: 'HALF',
        show_label: true,
        show_on_retail: true,
        show_on_wholesale: true,
        show_on_thermal: false,
      },
      {
        id: 'legacy_field',
        label: 'Legacy Vehicle No',
        field_type: 'text',
        show_on_print: true,
      },
      {
        id: 'before_tot_note',
        label: 'Assembly Check',
        field_type: 'select',
        options: ['Done', 'Pending'],
        show_on_print: true,
        zone: 'BEFORE_TOTALS',
        sort_order: 0,
        align: 'RIGHT',
        width: 'FULL',
        show_label: true,
      },
      {
        id: 'footer_warranty',
        label: 'Free Service',
        field_type: 'text',
        show_on_print: true,
        zone: 'FOOTER',
        sort_order: 0,
        align: 'CENTER',
        width: 'FULL',
        show_label: true,
      },
    ];

    const saveRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
      token: tokenA,
      body: { custom_bill_fields: fieldsPayload },
    });
    assert.strictEqual(saveRes.status, 200, `Expected 200 saving custom_bill_fields, got ${saveRes.status}: ${JSON.stringify(saveRes.data)}`);

    // 6. Verify persisted layout & backward-compatible defaults on GET /settings/shop
    const getARes = await reqJson(baseUrl, 'GET', '/settings/shop', { token: tokenA });
    assert.strictEqual(getARes.status, 200);
    const saved = getARes.data.settings.custom_bill_fields;
    assert.strictEqual(saved.length, 5);

    const hdr = saved.find((f) => f.id === 'hdr_note');
    assert.strictEqual(hdr.zone, 'HEADER');
    assert.strictEqual(hdr.align, 'CENTER');
    assert.strictEqual(hdr.width, 'FULL');
    assert.strictEqual(hdr.show_label, false);
    assert.strictEqual(hdr.show_on_wholesale, false);

    const legacy = saved.find((f) => f.id === 'legacy_field');
    assert.strictEqual(legacy.zone, 'INVOICE_META');
    assert.strictEqual(legacy.align, 'LEFT');
    assert.strictEqual(legacy.width, 'HALF');
    assert.strictEqual(legacy.show_label, true);
    assert.strictEqual(legacy.show_on_retail, true);
    assert.strictEqual(legacy.show_on_wholesale, true);
    assert.strictEqual(legacy.show_on_thermal, true);

    // 7. Cross-shop isolation: Shop B must NOT see Shop A's fields
    const getBRes = await reqJson(baseUrl, 'GET', '/settings/shop', { token: tokenB });
    assert.strictEqual(getBRes.status, 200);
    const bIds = (getBRes.data.settings?.custom_bill_fields || []).map((f) => f.id);
    assert.ok(!bIds.includes('hdr_note') && !bIds.includes('footer_warranty'), 'Shop B must not receive Shop A custom_bill_fields');

    // 8. Historical finalized invoice safety: create a finalized invoice with custom_field_values, then change layout
    const mastersRes = await reqJson(baseUrl, 'GET', '/masters/variants', { token: tokenA });
    assert.strictEqual(mastersRes.status, 200);
    const variants = mastersRes.data.variants || mastersRes.data || [];
    if (variants.length > 0) {
      const v = variants[0];
      // Add 1 bulk qty so we can create a wholesale invoice cleanly
      await pool.query(`UPDATE cycle_variants SET bulk_qty = bulk_qty + 2 WHERE id = $1`, [v.id]);
      const custRes = await reqJson(baseUrl, 'GET', '/customers', { token: tokenA });
      const customers = custRes.data.customers || custRes.data || [];
      let custId = customers[0]?.id;
      if (!custId) {
        const cCreate = await reqJson(baseUrl, 'POST', '/customers', {
          token: tokenA,
          body: { name: 'Walkin Test', mobile: '9999999999', customer_type: 'WHOLESALE' },
        });
        custId = cCreate.data.customer?.id || cCreate.data.id;
      }
      const invRes = await reqJson(baseUrl, 'POST', '/sales/invoices', {
        token: tokenA,
        body: {
          customer_id: custId,
          invoice_type: 'WHOLESALE',
          billing_mode: 'GST',
          items: [
            {
              variant_id: v.id,
              qty: 1,
              unit_price: 5000,
              gst_percent: 5,
            },
          ],
          payments: [{ payment_mode: 'CASH', amount: 5250 }],
          custom_field_values: {
            cust_ref: 'Ref-ABC-123',
            before_tot_note: 'Done',
          },
        },
      });
      assert.ok(invRes.status === 200 || invRes.status === 201, `Expected 200/201 creating invoice, got ${invRes.status}: ${JSON.stringify(invRes.data)}`);
      const invId = invRes.data.invoice?.id || invRes.data.id;
      const beforeTotal = Number(invRes.data.invoice?.grand_total || invRes.data.grand_total);

      // Update layout & label of custom_bill_fields
      const reLayoutRes = await reqJson(baseUrl, 'PATCH', '/settings/shop/custom_bill_fields', {
        token: tokenA,
        body: {
          custom_bill_fields: [
            {
              id: 'cust_ref',
              label: 'Referral Updated',
              field_type: 'text',
              show_on_print: true,
              zone: 'FOOTER',
              sort_order: 0,
              align: 'RIGHT',
              width: 'FULL',
            },
          ],
        },
      });
      assert.strictEqual(reLayoutRes.status, 200);

      const invFetchRes = await reqJson(baseUrl, 'GET', `/sales/invoices/${invId}`, { token: tokenA });
      assert.strictEqual(invFetchRes.status, 200);
      const fetchedInv = invFetchRes.data.invoice || invFetchRes.data;
      assert.strictEqual(Number(fetchedInv.grand_total), beforeTotal, 'Historical invoice grand_total must not change');
      assert.strictEqual(fetchedInv.custom_field_values.cust_ref, 'Ref-ABC-123', 'Historical custom_field_values must stay intact');
    }

    console.log('✅ All Dynamic Invoice Field Position & Layout tests passed!');
  } finally {
    for (const sid of cleanupShopIds) {
      await pool.query(`DELETE FROM sales_items WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM customer_payments WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM sales_invoices WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM cycle_units WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM cycle_variants WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM cycle_models WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM customers WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM financial_years WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM invoice_templates WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM shop_settings WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM licenses WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM firms WHERE shop_id = $1`, [sid]).catch(() => {});
      await pool.query(`DELETE FROM shops WHERE id = $1`, [sid]).catch(() => {});
    }
    for (const oid of cleanupOwnerIds) {
      await pool.query(`DELETE FROM owners WHERE id = $1`, [oid]).catch(() => {});
    }
    server.close();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
