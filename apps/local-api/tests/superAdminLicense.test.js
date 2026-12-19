require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const assert = require('assert');
const bcrypt = require('bcryptjs');
const pool = require('../src/db/pool');
const app = require('../src/server');

async function request(baseUrl, method, path, { token, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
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
  console.log('Running Super Admin Login & License Key E2E Tests...');
  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const cleanupShopIds = [];
  const cleanupOwnerIds = [];
  const cleanupKeyIds = [];

  try {
    // 1. Super Admin compulsory login field validation
    const blankEmail = await request(baseUrl, 'POST', '/super-admin/login', {
      body: { email: '   ', password: 'Admin@123' },
    });
    assert.strictEqual(blankEmail.status, 400, 'Blank email must return 400');

    const blankPass = await request(baseUrl, 'POST', '/super-admin/login', {
      body: { email: 'admin@cyclepro.in', password: '   ' },
    });
    assert.strictEqual(blankPass.status, 400, 'Blank password must return 400');

    const badEmail = await request(baseUrl, 'POST', '/super-admin/login', {
      body: { email: 'not-an-email', password: 'Admin@123' },
    });
    assert.strictEqual(badEmail.status, 400, 'Invalid email format must return 400');

    const wrongPass = await request(baseUrl, 'POST', '/super-admin/login', {
      body: { email: 'admin@cyclepro.in', password: 'WrongPassword!99' },
    });
    assert.strictEqual(wrongPass.status, 401, 'Wrong password must return 401');

    const saLogin = await request(baseUrl, 'POST', '/super-admin/login', {
      body: { email: 'admin@cyclepro.in', password: 'Admin@123' },
    });
    assert.strictEqual(saLogin.status, 200, `Valid SA login failed: ${JSON.stringify(saLogin.data)}`);
    const saToken = saLogin.data.token;
    assert.ok(saToken, 'SA JWT token missing');

    // 2. Super Admin endpoints work cleanly
    const ov = await request(baseUrl, 'GET', '/super-admin/overview', { token: saToken });
    assert.strictEqual(ov.status, 200);

    // 3. Register two fresh test shops (Shop 1 & Shop 2)
    const suffix = Date.now().toString().slice(-6);
    const shop1Reg = await request(baseUrl, 'POST', '/auth/start-free-trial');
    assert.ok(shop1Reg.status === 200 || shop1Reg.status === 201, `start-free-trial 1 failed: ${JSON.stringify(shop1Reg.data)}`);
    const shop1 = shop1Reg.data.active_shop || shop1Reg.data.shop || { id: shop1Reg.data.user?.shop_id };
    const owner1Token = shop1Reg.data.token;
    cleanupShopIds.push(shop1.id);
    if (shop1Reg.data.user?.owner_id) cleanupOwnerIds.push(shop1Reg.data.user.owner_id);

    const shop2Reg = await request(baseUrl, 'POST', '/auth/start-free-trial');
    assert.ok(shop2Reg.status === 200 || shop2Reg.status === 201, `start-free-trial 2 failed: ${JSON.stringify(shop2Reg.data)}`);
    const shop2 = shop2Reg.data.active_shop || shop2Reg.data.shop || { id: shop2Reg.data.user?.shop_id };
    const owner2Token = shop2Reg.data.token;
    cleanupShopIds.push(shop2.id);
    if (shop2Reg.data.user?.owner_id) cleanupOwnerIds.push(shop2Reg.data.user.owner_id);

    // Verify initial trial state
    const licTrial = await request(baseUrl, 'GET', '/licenses/current', { token: owner1Token });
    assert.strictEqual(licTrial.status, 200);
    assert.strictEqual(licTrial.data.license.plan_type, 'TRIAL_7D');
    assert.strictEqual(licTrial.data.is_read_only, false);

    // 4. Generate license keys in Super Admin (MONTHLY, YEARLY, REVOKED_TEST)
    const genYearly = await request(baseUrl, 'POST', '/super-admin/license-keys', {
      token: saToken,
      body: { plan_type: 'YEARLY', target_shop_id: shop1.id, notes: 'E2E test yearly' },
    });
    assert.strictEqual(genYearly.status, 201);
    const keyYearly = genYearly.data.key;
    cleanupKeyIds.push(keyYearly.id);
    assert.ok(/^CPRO-YEAR-[A-F0-9]{4}-[A-F0-9]{4}$/.test(keyYearly.license_key));

    const genMonthly = await request(baseUrl, 'POST', '/super-admin/license-keys', {
      token: saToken,
      body: { plan_type: 'MONTHLY', target_shop_id: shop1.id, notes: 'E2E renewal test' },
    });
    assert.strictEqual(genMonthly.status, 201);
    const keyMonthly = genMonthly.data.key;
    cleanupKeyIds.push(keyMonthly.id);

    const genRevoked = await request(baseUrl, 'POST', '/super-admin/license-keys', {
      token: saToken,
      body: { plan_type: 'QUARTERLY', notes: 'E2E revoke test' },
    });
    assert.strictEqual(genRevoked.status, 201);
    const keyRevoked = genRevoked.data.key;
    cleanupKeyIds.push(keyRevoked.id);

    const revRes = await request(baseUrl, 'PATCH', `/super-admin/license-keys/${keyRevoked.id}/revoke`, {
      token: saToken,
    });
    assert.strictEqual(revRes.status, 200);
    assert.strictEqual(revRes.data.key.is_revoked, true);

    // 5. Negative key checks before activation
    const badFmt = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner1Token,
      body: { license_key: 'INVALID-KEY-123' },
    });
    assert.strictEqual(badFmt.status, 400);

    const notFound = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner1Token,
      body: { license_key: 'CPRO-YEAR-0000-0000' },
    });
    assert.strictEqual(notFound.status, 404);

    const revokedAct = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner1Token,
      body: { license_key: keyRevoked.license_key },
    });
    assert.strictEqual(revokedAct.status, 403);

    // Wrong shop trying to activate shop1-bound key
    const wrongShopAct = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner2Token,
      body: { license_key: keyYearly.license_key },
    });
    assert.strictEqual(wrongShopAct.status, 403);

    // 6. Staff user blocked from activating license
    const rolesRes = await request(baseUrl, 'GET', '/staff/roles', { token: owner1Token });
    const staffRole = (rolesRes.data?.roles || []).find((r) => r.role_name !== 'OWNER') || (rolesRes.data?.roles || [])[0];
    assert.ok(staffRole, 'Staff role must exist');
    const staffPhone = `98${suffix}11`;
    const staffCreate = await request(baseUrl, 'POST', '/staff', {
      token: owner1Token,
      body: { full_name: 'Test Staff', phone: staffPhone, password: 'Staff@123', role_id: staffRole.id },
    });
    assert.strictEqual(staffCreate.status, 201, `Create staff failed: ${JSON.stringify(staffCreate.data)}`);
    const staffLogin = await request(baseUrl, 'POST', '/auth/login', {
      body: { identifier: staffPhone, password: 'Staff@123' },
    });
    assert.strictEqual(staffLogin.status, 200);
    const staffAct = await request(baseUrl, 'POST', '/licenses/activate', {
      token: staffLogin.data.token,
      body: { license_key: keyYearly.license_key },
    });
    assert.strictEqual(staffAct.status, 403, 'Staff must be blocked from activating license');

    // 7. Activate key with leading/trailing spaces & lowercase
    const actRes = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner1Token,
      body: { license_key: `  ${keyYearly.license_key.toLowerCase()}  ` },
    });
    assert.strictEqual(actRes.status, 200, `Activation failed: ${JSON.stringify(actRes.data)}`);
    assert.strictEqual(actRes.data.license.status, 'ACTIVE');
    assert.strictEqual(actRes.data.license.plan_type, 'YEARLY');

    // Verify Super Admin sees key redeemed
    const saKeys = await request(baseUrl, 'GET', '/super-admin/license-keys', { token: saToken });
    const redeemedRow = saKeys.data.keys.find((k) => k.id === keyYearly.id);
    assert.strictEqual(redeemedRow.is_redeemed, true);
    assert.strictEqual(redeemedRow.redeemed_shop_id, shop1.id);

    // 8. Re-using already redeemed key on Shop 2 rejected (409)
    const reuseRes = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner2Token,
      body: { license_key: keyYearly.license_key },
    });
    assert.strictEqual(reuseRes.status, 409);

    // 9. Offline validation persists cleanly
    const offRes = await request(baseUrl, 'POST', '/licenses/validate-offline', { token: owner1Token });
    assert.strictEqual(offRes.status, 200);
    assert.strictEqual(offRes.data.valid, true);
    assert.strictEqual(offRes.data.signature_valid, true);

    // 10. Renew / extend with monthly key -> adds 30 days on top of existing expiry
    const firstExpiry = new Date(actRes.data.license.expiry_date).getTime();
    const renewRes = await request(baseUrl, 'POST', '/licenses/activate', {
      token: owner1Token,
      body: { license_key: keyMonthly.license_key },
    });
    assert.strictEqual(renewRes.status, 200);
    const extendedExpiry = new Date(renewRes.data.license.expiry_date).getTime();
    assert.ok(extendedExpiry > firstExpiry + 29 * 86400000, 'Renewal must extend remaining paid days');

    const licAfterRenew = await request(baseUrl, 'GET', '/licenses/current', { token: owner1Token });
    assert.strictEqual(licAfterRenew.data.history[0].action, 'RENEWED');

    // 11. Suspend shop from Super Admin -> immediately blocks writes with 402 & marks license SUSPENDED
    const suspRes = await request(baseUrl, 'PATCH', `/super-admin/shops/${shop1.id}/status`, {
      token: saToken,
      body: { status: 'SUSPENDED' },
    });
    assert.strictEqual(suspRes.status, 200);
    const licSusp = await request(baseUrl, 'GET', '/licenses/current', { token: owner1Token });
    assert.strictEqual(licSusp.data.is_read_only, true);
    const blockedWrite = await request(baseUrl, 'POST', '/masters/categories', {
      token: owner1Token,
      body: { name: 'BlockedWhileSuspended' },
    });
    assert.strictEqual(blockedWrite.status, 402);

    // Reactivate shop -> restores ACTIVE
    const reactRes = await request(baseUrl, 'PATCH', `/super-admin/shops/${shop1.id}/status`, {
      token: saToken,
      body: { status: 'ACTIVE' },
    });
    assert.strictEqual(reactRes.status, 200);

    // 12. Simulate expiry -> blocks writes with 402, then restore
    const simExp = await request(baseUrl, 'POST', '/licenses/simulate-expiry', { token: owner1Token });
    assert.strictEqual(simExp.status, 200);
    const expWrite = await request(baseUrl, 'POST', '/masters/categories', {
      token: owner1Token,
      body: { name: 'BlockedWhileExpired' },
    });
    assert.strictEqual(expWrite.status, 402);

    const simRestore = await request(baseUrl, 'POST', '/licenses/simulate-expiry', { token: owner1Token });
    assert.strictEqual(simRestore.status, 200);

    // 13. Post-activation sanity check: create category + check FY
    const catOk = await request(baseUrl, 'POST', '/masters/categories', {
      token: owner1Token,
      body: { name: `Licensed Cat ${suffix}` },
    });
    assert.strictEqual(catOk.status, 201);

    // 14. Unified POST /api/auth/login (Super Admin + Owner + Staff + generic 401 + inactive admin + UI static check)
    const uniSa = await request(baseUrl, 'POST', '/auth/login', {
      body: { email: 'admin@cyclepro.in', password: 'Admin@123' },
    });
    assert.strictEqual(uniSa.status, 200);
    assert.strictEqual(uniSa.data.role, 'SUPER_ADMIN');
    assert.strictEqual(uniSa.data.redirect_to, '/super-admin');
    const uniSaOv = await request(baseUrl, 'GET', '/super-admin/overview', { token: uniSa.data.token });
    assert.strictEqual(uniSaOv.status, 200);

    // Staff & Owner blocked from /super-admin/overview (403)
    const staffOv = await request(baseUrl, 'GET', '/super-admin/overview', { token: staffLogin.data.token });
    assert.strictEqual(staffOv.status, 403);
    const ownerOv = await request(baseUrl, 'GET', '/super-admin/overview', { token: owner1Token });
    assert.strictEqual(ownerOv.status, 403);

    // Generic 401 identical for both admin and shop user
    const badSa = await request(baseUrl, 'POST', '/auth/login', {
      body: { email: 'admin@cyclepro.in', password: 'WrongPassword!' },
    });
    assert.strictEqual(badSa.status, 401);
    assert.strictEqual(badSa.data.error, 'Invalid email or password');

    const badStaff = await request(baseUrl, 'POST', '/auth/login', {
      body: { mobile: staffPhone, password: 'WrongPassword!' },
    });
    assert.strictEqual(badStaff.status, 401);
    assert.strictEqual(badStaff.data.error, 'Invalid email or password');

    // Blank / invalid email -> 400
    const uniBlank = await request(baseUrl, 'POST', '/auth/login', { body: { email: '', password: '' } });
    assert.strictEqual(uniBlank.status, 400);
    const uniBadEmail = await request(baseUrl, 'POST', '/auth/login', { body: { email: 'bad-email', password: '123' } });
    assert.strictEqual(uniBadEmail.status, 400);

    // Inactive Super Admin -> 401 generic
    const inactEmail = `inactive-sa-${suffix}@example.com`;
    const inactHash = await bcrypt.hash('Pass@123', 10);
    const inactId = require('crypto').randomUUID();
    await pool.query(
      `INSERT INTO super_admins (id, full_name, email, mobile, password_hash, is_active)
       VALUES ($1, 'Inactive SA', $2, $3, $4, FALSE)`,
      [inactId, inactEmail, `77${suffix}11`, inactHash]
    );
    try {
      const inactRes = await request(baseUrl, 'POST', '/auth/login', {
        body: { email: inactEmail, password: 'Pass@123' },
      });
      assert.strictEqual(inactRes.status, 401);
      assert.strictEqual(inactRes.data.error, 'Invalid email or password');
    } finally {
      await pool.query(`DELETE FROM super_admins WHERE id = $1`, [inactId]).catch(() => {});
    }

    // Static UI check: LoginPage & RegisterWizardPage have no /super-admin/login link; App.jsx redirects /super-admin/login to /login
    const fs = require('fs');
    const path = require('path');
    const loginSrc = fs.readFileSync(path.resolve(__dirname, '../../desktop-ui/src/pages/LoginPage.jsx'), 'utf8');
    const regSrc = fs.readFileSync(path.resolve(__dirname, '../../desktop-ui/src/pages/RegisterWizardPage.jsx'), 'utf8');
    const appSrc = fs.readFileSync(path.resolve(__dirname, '../../desktop-ui/src/App.jsx'), 'utf8');
    assert.ok(!loginSrc.includes('/super-admin/login'), 'LoginPage must not link to /super-admin/login');
    assert.ok(!regSrc.includes('/super-admin/login'), 'RegisterWizardPage must not link to /super-admin/login');
    assert.ok(appSrc.includes('path="/super-admin/login" element={<Navigate to="/login" replace />}'));

    // Production dev_otp guard check
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const { sendEmailOtp } = require('../src/services/emailOtp.service');
      const prodOtp = await sendEmailOtp({ email: `prod-check-${suffix}@example.com`, purpose: 'SHOP_REGISTRATION' });
      assert.strictEqual(prodOtp.dev_otp, undefined, 'NODE_ENV=production must never return dev_otp');
    } finally {
      process.env.NODE_ENV = prevEnv;
      await pool.query(`DELETE FROM email_otp_verifications WHERE email = $1`, [`prod-check-${suffix}@example.com`]).catch(() => {});
    }

    console.log('ALL SUPER ADMIN & LICENSE KEY E2E TESTS PASSED!');
  } finally {
    // Clean up temp test shops, keys, and owners
    for (const kid of cleanupKeyIds) {
      await pool.query('DELETE FROM license_key_pool WHERE id = $1', [kid]).catch(() => {});
    }
    for (const sid of cleanupShopIds) {
      await pool.query('DELETE FROM shops WHERE id = $1', [sid]).catch(() => {});
    }
    for (const oid of cleanupOwnerIds) {
      await pool.query('DELETE FROM owners WHERE id = $1', [oid]).catch(() => {});
    }
    server.close();
    await pool.end();
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
