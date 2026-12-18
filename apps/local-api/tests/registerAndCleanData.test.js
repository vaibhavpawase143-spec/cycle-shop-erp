/* eslint-disable no-console */
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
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
  console.log('Running Register Email OTP, Upgrade & Selective Clean Data E2E Tests...');
  await runAutoMigrations();
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const cleanupShopIds = [];
  const cleanupOwnerIds = [];
  const cleanupKeyIds = [];
  const cleanupBackupPaths = [];

  try {
    const suf = crypto.randomBytes(2).toString('hex').toUpperCase();
    const randMob1 = `9${Math.floor(100000000 + Math.random() * 899999999)}`;
    const randMob2 = `8${Math.floor(100000000 + Math.random() * 899999999)}`;
    const email1 = `reg-lic-${suf.toLowerCase()}@example.com`;
    const email2 = `reg-tri-${suf.toLowerCase()}@example.com`;
    const emailUp = `reg-upg-${suf.toLowerCase()}@example.com`;

    // Super Admin login to generate a fresh License Key for new registration
    const saLogin = await reqJson(baseUrl, 'POST', '/super-admin/login', {
      body: { email: 'admin@cyclepro.in', password: 'Admin@123' },
    });
    assert.strictEqual(saLogin.status, 200);
    const saToken = saLogin.data.token;

    const genKey = await reqJson(baseUrl, 'POST', '/super-admin/license-keys', {
      token: saToken,
      body: { plan_type: 'YEARLY', notes: 'Register with license test' },
    });
    assert.strictEqual(genKey.status, 201);
    const regKey = genKey.data.key.license_key;
    cleanupKeyIds.push(genKey.data.key.id);

    // 1. Step 1 Email OTP send -> wrong OTP (400) -> valid OTP verify
    const otpSend1 = await reqJson(baseUrl, 'POST', '/auth/send-email-otp', {
      body: { email: email1, purpose: 'SHOP_REGISTRATION', shop_name: `Direct Lic Shop ${suf}` },
    });
    assert.strictEqual(otpSend1.status, 200);
    assert.ok(otpSend1.data.dev_otp, 'Expected dev_otp in test/local mode');

    const badVerify = await reqJson(baseUrl, 'POST', '/auth/verify-email-otp', {
      body: { email: email1, purpose: 'SHOP_REGISTRATION', otp: '000000' },
    });
    assert.strictEqual(badVerify.status, 400);

    const goodVerify1 = await reqJson(baseUrl, 'POST', '/auth/verify-email-otp', {
      body: { email: email1, purpose: 'SHOP_REGISTRATION', otp: otpSend1.data.dev_otp },
    });
    assert.strictEqual(goodVerify1.status, 200);
    const tok1 = goodVerify1.data.email_verification_token;
    assert.ok(tok1);

    // 2. New /register WITH License Key -> directly REGISTERED + ACTIVE
    const regWithLic = await reqJson(baseUrl, 'POST', '/auth/register', {
      body: {
        ownerName: `Owner Lic ${suf}`,
        ownerEmail: email1,
        email_verification_token: tok1,
        mobile: randMob1,
        shopName: `Direct Lic Shop ${suf}`,
        shopType: 'Retail',
        gstStatus: 'Non-GST',
        state: 'Maharashtra',
        password: 'Pass@1234',
        license_key: regKey,
      },
    });
    assert.strictEqual(regWithLic.status, 201, `Register with key failed: ${JSON.stringify(regWithLic.data)}`);
    assert.strictEqual(regWithLic.data.shop.account_type, 'REGISTERED');
    assert.strictEqual(regWithLic.data.license.status, 'ACTIVE');
    assert.strictEqual(regWithLic.data.license.plan_type, 'YEARLY');
    cleanupShopIds.push(regWithLic.data.shop.id);
    if (regWithLic.data.shop.owner_id) cleanupOwnerIds.push(regWithLic.data.shop.owner_id);

    // 3. New /register WITHOUT License Key -> 7-Day Free Trial
    const otpSend2 = await reqJson(baseUrl, 'POST', '/auth/send-email-otp', {
      body: { email: email2, purpose: 'SHOP_REGISTRATION', shop_name: `Trial Signup ${suf}` },
    });
    assert.strictEqual(otpSend2.status, 200);
    const goodVerify2 = await reqJson(baseUrl, 'POST', '/auth/verify-email-otp', {
      body: { email: email2, purpose: 'SHOP_REGISTRATION', otp: otpSend2.data.dev_otp },
    });
    assert.strictEqual(goodVerify2.status, 200);

    const regTrial = await reqJson(baseUrl, 'POST', '/auth/register', {
      body: {
        ownerName: `Owner Trial ${suf}`,
        ownerEmail: email2,
        email_verification_token: goodVerify2.data.email_verification_token,
        mobile: randMob2,
        shopName: `Trial Signup ${suf}`,
        shopType: 'Both',
        gstStatus: 'Non-GST',
        state: 'Maharashtra',
        password: 'Pass@1234',
      },
    });
    assert.strictEqual(regTrial.status, 201);
    assert.strictEqual(regTrial.data.license.status, 'TRIAL');
    cleanupShopIds.push(regTrial.data.shop.id);
    if (regTrial.data.shop.owner_id) cleanupOwnerIds.push(regTrial.data.shop.owner_id);

    // 4. Trial Shop A (with existing stock, invoice, supplier, customer) + Shop B (isolation check)
    const trialA = await reqJson(baseUrl, 'POST', '/auth/start-free-trial');
    assert.ok(trialA.status === 200 || trialA.status === 201);
    const shopA = trialA.data.active_shop || trialA.data.shop || { id: trialA.data.user?.shop_id };
    const tokenA = trialA.data.token;
    const firmA = trialA.data.active_firm_id || trialA.data.firms?.[0]?.id;
    cleanupShopIds.push(shopA.id);
    if (trialA.data.user?.owner_id) cleanupOwnerIds.push(trialA.data.user.owner_id);

    const trialB = await reqJson(baseUrl, 'POST', '/auth/start-free-trial');
    assert.ok(trialB.status === 200 || trialB.status === 201);
    const shopB = trialB.data.active_shop || trialB.data.shop || { id: trialB.data.user?.shop_id };
    cleanupShopIds.push(shopB.id);
    if (trialB.data.user?.owner_id) cleanupOwnerIds.push(trialB.data.user.owner_id);

    // Record a sale in Shop A
    const unitsARes = await reqJson(baseUrl, 'GET', '/stock/units?status=AVAILABLE', { token: tokenA, firmId: firmA });
    const unitA = unitsARes.data.units[0];
    const saleA = await reqJson(baseUrl, 'POST', '/sales/invoices', {
      token: tokenA,
      firmId: firmA,
      body: {
        invoice_type: 'RETAIL',
        billing_mode: 'GST',
        customer_name: 'Trial Cust',
        items: [{ cycle_unit_id: unitA.id, selling_price: 9500, gst_rate: 5, hsn_code: '87120010' }],
        payment_mode: 'CASH',
        paid_amount: 9500,
      },
    });
    assert.strictEqual(saleA.status, 201);

    // Upgrade Trial Shop A -> Registered (verify existing data preserved!)
    const otpUp = await reqJson(baseUrl, 'POST', '/auth/send-email-otp', {
      body: { email: emailUp, purpose: 'SHOP_REGISTRATION', shop_name: `Upgraded Shop ${suf}` },
    });
    const verUp = await reqJson(baseUrl, 'POST', '/auth/verify-email-otp', {
      body: { email: emailUp, purpose: 'SHOP_REGISTRATION', otp: otpUp.data.dev_otp },
    });
    const convRes = await reqJson(baseUrl, 'POST', '/auth/convert-trial-to-registered', {
      token: tokenA,
      body: {
        shop_name: `Upgraded Shop ${suf}`,
        owner_name: `Upgraded Owner ${suf}`,
        owner_email: emailUp,
        email_verification_token: verUp.data.email_verification_token,
        state: 'Maharashtra',
        gst_status: 'Non-GST',
      },
    });
    assert.strictEqual(convRes.status, 200);
    assert.strictEqual(convRes.data.shop.account_type, 'REGISTERED');

    const invAfterUpgrade = await pool.query(`SELECT COUNT(*)::int AS c FROM sales_invoices WHERE shop_id = $1`, [shopA.id]);
    assert.strictEqual(invAfterUpgrade.rows[0].c, 1, 'Upgrading trial shop must preserve existing invoices');

    // 5. Selective Clean Data Guards
    // Staff blocked (403)
    const rolesRes = await reqJson(baseUrl, 'GET', '/staff/roles', { token: tokenA });
    const staffRole = (rolesRes.data?.roles || []).find((r) => r.role_name !== 'OWNER') || (rolesRes.data?.roles || [])[0];
    const staffPhone = `7${Math.floor(100000000 + Math.random() * 899999999)}`;
    const staffCreate = await reqJson(baseUrl, 'POST', '/staff', {
      token: tokenA,
      body: { full_name: 'Clean Staff', phone: staffPhone, password: 'Staff@123', role_id: staffRole.id },
    });
    assert.strictEqual(staffCreate.status, 201);
    const staffLogin = await reqJson(baseUrl, 'POST', '/auth/login', {
      body: { identifier: staffPhone, password: 'Staff@123' },
    });
    const staffClean = await reqJson(baseUrl, 'POST', '/security/clean-data', {
      token: staffLogin.data.token,
      body: { categories: ['sales'], password: 'Staff@123', confirm_text: 'CLEAN' },
    });
    assert.strictEqual(staffClean.status, 403);

    // Owner password check: get Shop A owner's password from trial (start-free-trial uses 'Demo@123' or let's set a known password)
    const bcrypt = require('bcryptjs');
    const knownHash = await bcrypt.hash('OwnerClean@123', 10);
    await pool.query(`UPDATE users SET password_hash = $1 WHERE shop_id = $2`, [knownHash, shopA.id]);

    // Wrong password -> 401
    const wrongPassClean = await reqJson(baseUrl, 'POST', '/security/clean-data', {
      token: tokenA,
      body: { categories: ['sales'], password: 'WrongPassword', confirm_text: 'CLEAN' },
    });
    assert.strictEqual(wrongPassClean.status, 401);

    // Wrong confirm_text -> 400
    const badConfirmClean = await reqJson(baseUrl, 'POST', '/security/clean-data', {
      token: tokenA,
      body: { categories: ['sales'], password: 'OwnerClean@123', confirm_text: 'DELETE' },
    });
    assert.strictEqual(badConfirmClean.status, 400);

    // Dependency guard: masters while stock/sales exist -> 400
    const depFail = await reqJson(baseUrl, 'POST', '/security/clean-data', {
      token: tokenA,
      body: { categories: ['masters'], password: 'OwnerClean@123', confirm_text: 'CLEAN' },
    });
    assert.strictEqual(depFail.status, 400);

    // Valid selective clean of ['sales', 'stock']
    const countsBefore = await reqJson(baseUrl, 'GET', '/security/clean-data/counts', { token: tokenA });
    assert.strictEqual(countsBefore.status, 200);
    assert.ok(countsBefore.data.counts.sales >= 1);
    assert.ok(countsBefore.data.counts.suppliers >= 1);

    const shopBUnitsBefore = (await pool.query(`SELECT COUNT(*)::int AS c FROM cycle_units WHERE shop_id = $1`, [shopB.id])).rows[0].c;

    const cleanOk = await reqJson(baseUrl, 'POST', '/security/clean-data', {
      token: tokenA,
      body: {
        categories: ['sales', 'stock'],
        password: 'OwnerClean@123',
        confirm_text: 'CLEAN',
        reset_invoice_seq: true,
      },
    });
    assert.strictEqual(cleanOk.status, 200, `Clean failed: ${JSON.stringify(cleanOk.data)}`);
    assert.ok(cleanOk.data.backup_file && fs.existsSync(cleanOk.data.backup_path), 'Pre-clean backup file must exist on disk');
    cleanupBackupPaths.push(cleanOk.data.backup_path);

    const shopAInvAfter = (await pool.query(`SELECT COUNT(*)::int AS c FROM sales_invoices WHERE shop_id = $1`, [shopA.id])).rows[0].c;
    const shopAUnitsAfter = (await pool.query(`SELECT COUNT(*)::int AS c FROM cycle_units WHERE shop_id = $1`, [shopA.id])).rows[0].c;
    const shopASupAfter = (await pool.query(`SELECT COUNT(*)::int AS c FROM suppliers WHERE shop_id = $1`, [shopA.id])).rows[0].c;
    const shopBUnitsAfter = (await pool.query(`SELECT COUNT(*)::int AS c FROM cycle_units WHERE shop_id = $1`, [shopB.id])).rows[0].c;
    const auditAfter = (
      await pool.query(
        `SELECT COUNT(*)::int AS c FROM audit_logs WHERE shop_id = $1 AND action_type = 'TRIAL_DATA_CLEANED'`,
        [shopA.id]
      )
    ).rows[0].c;

    assert.strictEqual(shopAInvAfter, 0, 'Sales invoices must be cleaned');
    assert.strictEqual(shopAUnitsAfter, 0, 'Cycle units must be cleaned');
    assert.ok(shopASupAfter >= 1, 'Unselected suppliers must remain intact');
    assert.strictEqual(shopBUnitsAfter, shopBUnitsBefore, 'Cross-shop isolation: Shop B must be untouched');
    assert.strictEqual(auditAfter, 1, 'TRIAL_DATA_CLEANED audit log must be recorded');

    console.log('ALL REGISTER EMAIL OTP, UPGRADE & SELECTIVE CLEAN DATA TESTS PASSED!');
  } finally {
    for (const bp of cleanupBackupPaths) {
      if (bp && fs.existsSync(bp)) fs.unlinkSync(bp);
    }
    for (const kid of cleanupKeyIds) {
      await pool.query('DELETE FROM license_key_pool WHERE id = $1', [kid]).catch(() => {});
    }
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
  console.error('REGISTER & CLEAN DATA TEST FAILED:', err);
  process.exit(1);
});
