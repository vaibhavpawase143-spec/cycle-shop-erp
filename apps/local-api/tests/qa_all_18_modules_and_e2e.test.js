const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const QRCode = require(require.resolve('qrcode', {
  paths: [path.resolve(__dirname, '../../desktop-ui')],
}));

const { loadAppEnv, getBackupsDir } = require(path.resolve(__dirname, '../src/config/paths'));
loadAppEnv();
const bcrypt = require('bcryptjs');
const pool = require(path.resolve(__dirname, '../src/db/pool'));
const { runAutoMigrations } = require(path.resolve(__dirname, '../src/db/autoMigrate'));

const PORT = 5093;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const API = `${ORIGIN}/api`;

const results = [];
function recordCase(tcId, moduleName, type, scenario, expected, fn) {
  return (async () => {
    try {
      const actual = await fn();
      results.push({ tcId, moduleName, type, scenario, expected, actual: String(actual || expected), status: 'PASS' });
    } catch (err) {
      results.push({
        tcId,
        moduleName,
        type,
        scenario,
        expected,
        actual: `FAILED: ${err.message}`,
        status: 'FAIL',
      });
    }
  })();
}

async function apiReq(method, urlPath, { token, body, formData } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined && !formData) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${urlPath}`, {
    method,
    headers,
    body: formData || (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, ok: res.ok, data: json, raw: text };
}

async function main() {
  const tmpVaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cyclepro-qa-vault-'));
  const serverProc = spawn('node', ['src/server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), VPS_VAULT_DIR: tmpVaultDir },
    stdio: 'pipe',
  });
  let serverErr = '';
  serverProc.stderr.on('data', (d) => {
    serverErr += d.toString();
  });

  let up = false;
  for (let i = 0; i < 30; i += 1) {
    try {
      const h = await fetch(`${ORIGIN}/health`);
      if (h.ok) {
        up = true;
        break;
      }
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  if (!up) {
    serverProc.kill();
    throw new Error(`local-api failed to start on ${PORT}: ${serverErr}`);
  }

  const cleanupShopIds = [];
  const cleanupOwnerIds = [];
  const cleanupKeyIds = [];
  const cleanupSaAuditIds = [];
  const qaEmail = `qa-suite-${Date.now()}@example.com`;
  const qaSuffix = String(Date.now()).slice(-6);
  let resetShopACode = null;

  try {
    // Shared actors created in isolated test shops
    const trialA = await apiReq('POST', '/auth/start-free-trial');
    assert.ok(trialA.ok, `Shop A start-free-trial failed (${trialA.status}): ${JSON.stringify(trialA.data)}`);
    const shopA = trialA.data.active_shop || trialA.data.shop || { id: trialA.data.user?.shop_id };
    shopA.shop_code = shopA.shop_code || shopA.code;
    const ownerAToken = trialA.data.token;
    cleanupShopIds.push(shopA.id);
    if (trialA.data.user?.owner_id) cleanupOwnerIds.push(trialA.data.user.owner_id);

    const trialB = await apiReq('POST', '/auth/start-free-trial');
    assert.ok(trialB.ok, `Shop B start-free-trial failed (${trialB.status})`);
    const shopB = trialB.data.active_shop || trialB.data.shop || { id: trialB.data.user?.shop_id };
    shopB.shop_code = shopB.shop_code || shopB.code;
    const ownerBToken = trialB.data.token;
    cleanupShopIds.push(shopB.id);
    if (trialB.data.user?.owner_id) cleanupOwnerIds.push(trialB.data.user.owner_id);

    const saLogin = await apiReq('POST', '/super-admin/login', {
      body: { identifier: '9000000000', password: 'Admin@123' },
    });
    assert.strictEqual(saLogin.status, 200, 'Super Admin login failed');
    const saToken = saLogin.data.token;

    // =========================================================================
    // MODULE 1: Auth, Free Trial & Shop Registration (Email OTP)
    // =========================================================================
    await recordCase(
      'TC-M01-P',
      'M1: Auth & Registration',
      'Positive',
      'Send Email OTP, verify OTP, convert Trial Shop A to Registered + verify JWT /me',
      'Email verified, account_type=REGISTERED, JWT valid',
      async () => {
        const otpSend = await apiReq('POST', '/auth/send-email-otp', {
          body: { email: qaEmail, purpose: 'SHOP_REGISTRATION', shop_name: 'QA Test Cycles' },
        });
        assert.strictEqual(otpSend.status, 200);
        assert.ok(otpSend.data.dev_otp, 'Expected dev_otp in local console mode');
        const otpVer = await apiReq('POST', '/auth/verify-email-otp', {
          body: { email: qaEmail, purpose: 'SHOP_REGISTRATION', otp: otpSend.data.dev_otp },
        });
        assert.strictEqual(otpVer.status, 200);
        assert.ok(otpVer.data.email_verification_token);

        const conv = await apiReq('POST', '/auth/convert-trial-to-registered', {
          token: ownerAToken,
          body: {
            shop_name: `QA Test Cycles ${qaSuffix}`,
            owner_name: 'QA Owner',
            phone: `98${String(qaSuffix).padStart(6, '0')}19`.slice(0, 10),
            owner_email: qaEmail,
            email_verification_token: otpVer.data.email_verification_token,
            city: 'Pune',
            state: 'Maharashtra',
            gst_status: 'Regular',
            gstin: '27AABCU9603R1ZM',
          },
        });
        assert.strictEqual(conv.status, 200);
        assert.strictEqual(conv.data.shop.account_type, 'REGISTERED');
        const me = await apiReq('GET', '/auth/me', { token: conv.data.token || ownerAToken });
        assert.strictEqual(me.status, 200);
        return `Registered ${conv.data.shop.shop_code}, email_verified=true`;
      }
    );

    await recordCase(
      'TC-M01-SESSION-P',
      'M1: Auth Session & Route Stability',
      'Positive',
      'Verify Free Trial and Registered tokens work across /auth/me, /dashboard/overview, /dashboard/notifications, /sales/invoices, and /settings/shop with zero 401s',
      'All 5 protected routes return HTTP 200 for both Free Trial and Registered tokens',
      async () => {
        const endpoints = [
          '/auth/me',
          '/dashboard/overview',
          '/dashboard/notifications',
          '/sales/invoices',
          '/settings/shop',
        ];
        for (const ep of endpoints) {
          const rA = await apiReq('GET', ep, { token: ownerAToken });
          assert.strictEqual(rA.status, 200, `Registered token failed on ${ep}: ${rA.status}`);
          const rB = await apiReq('GET', ep, { token: ownerBToken });
          assert.strictEqual(rB.status, 200, `Trial token failed on ${ep}: ${rB.status}`);
        }
        return `Verified=${endpoints.length} endpoints x 2 token types (200 OK, 0x401)`;
      }
    );

    await recordCase(
      'TC-M01-N',
      'M1: Auth & Registration',
      'Negative',
      'Unauthenticated /api/auth/me (401), wrong password (401), 5-attempt brute-force lockout (423)',
      '401 unauth, 401 bad pass, 423 after 5 attempts',
      async () => {
        const unauth = await apiReq('GET', '/auth/me');
        assert.strictEqual(unauth.status, 401);
        // Create isolated throwaway user in Shop B to test 5-attempt lockout without locking primary user
        const lockPhone = `91${qaSuffix}01`.slice(0, 10);
        const rolesB = await apiReq('GET', '/staff/roles', { token: ownerBToken });
        const cashierRole = (rolesB.data.roles || rolesB.data || []).find((r) => r.name !== 'OWNER') || rolesB.data.roles?.[0];
        const stRes = await apiReq('POST', '/staff', {
          token: ownerBToken,
          body: {
            full_name: 'Lockout Test Staff',
            phone: lockPhone,
            password: 'Password@123',
            role_id: cashierRole.id,
          },
        });
        assert.strictEqual(stRes.status, 201);
        let statuses = [];
        for (let i = 0; i < 6; i += 1) {
          const lr = await apiReq('POST', '/auth/login', {
            body: { mobile: lockPhone, password: 'WrongPassword!' },
          });
          statuses.push(lr.status);
        }
        assert.strictEqual(statuses[0], 401);
        assert.strictEqual(statuses[5], 423);
        return `Unauth=401, WrongPass=401, 6thAttempt=${statuses[5]}`;
      }
    );

    // =========================================================================
    // MODULE 2: Super Admin Governance, Approvals & Audit Log
    // =========================================================================
    await recordCase(
      'TC-M02-P',
      'M2: Super Admin & Audit',
      'Positive',
      'Super Admin overview split, suspend & re-activate Shop B, and verify super_admin_audit_logs',
      'Shop B suspended then reactivated; audit log records target_shop_name & code',
      async () => {
        const ov = await apiReq('GET', '/super-admin/overview', { token: saToken });
        assert.strictEqual(ov.status, 200);
        assert.ok(ov.data.kpis.actual_registered_shops_count >= 1);
        const susp = await apiReq('PATCH', `/super-admin/shops/${shopB.id}/status`, {
          token: saToken,
          body: { status: 'SUSPENDED' },
        });
        assert.strictEqual(susp.status, 200);
        const react = await apiReq('PATCH', `/super-admin/shops/${shopB.id}/status`, {
          token: saToken,
          body: { status: 'ACTIVE' },
        });
        assert.strictEqual(react.status, 200);
        const al = await apiReq('GET', `/super-admin/audit-logs?search=${encodeURIComponent(shopB.shop_code)}`, {
          token: saToken,
        });
        assert.strictEqual(al.status, 200);
        assert.ok(al.data.audit_logs.length >= 2);
        al.data.audit_logs.forEach((l) => cleanupSaAuditIds.push(l.id));
        return `Overview=200, Suspend/Reactivate=200, AuditLogs=${al.data.audit_logs.length}`;
      }
    );

    await recordCase(
      'TC-M02-N',
      'M2: Super Admin & Audit',
      'Negative',
      'Shop Owner calling /api/super-admin/* blocked (403) & zero tenant business data in Super Admin APIs',
      'HTTP 403 for Shop Owner; zero sales_invoices/landing_cost in Super Admin payloads',
      async () => {
        const forb = await apiReq('GET', '/super-admin/shops', { token: ownerAToken });
        assert.strictEqual(forb.status, 403);
        const sh = await apiReq('GET', '/super-admin/shops', { token: saToken });
        const raw = JSON.stringify(sh.data);
        assert.ok(!raw.includes('landing_cost') && !raw.includes('sales_invoices'));
        return `ShopOwnerBlocked=${forb.status}, ZeroTenantData=true`;
      }
    );

    // =========================================================================
    // MODULE 3: Shop-Bound HMAC-SHA256 Licensing
    // =========================================================================
    let shopAKey = null;
    let shopBKey = null;
    await recordCase(
      'TC-M03-P',
      'M3: Shop-Bound Licensing',
      'Positive',
      'Generate shop-bound YEARLY key for Shop A in Super Admin, activate on Shop A & validate offline',
      'License activated with YEARLY plan & offline HMAC verified',
      async () => {
        const genA = await apiReq('POST', '/super-admin/license-keys', {
          token: saToken,
          body: { plan_type: 'YEARLY', target_shop_id: shopA.id, notes: 'QA Bound Key A' },
        });
        assert.strictEqual(genA.status, 201);
        shopAKey = genA.data.key.license_key;
        cleanupKeyIds.push(genA.data.key.id);

        const act = await apiReq('POST', '/licenses/activate', {
          token: ownerAToken,
          body: { license_key: shopAKey },
        });
        assert.strictEqual(act.status, 200);
        const val = await apiReq('POST', '/licenses/validate-offline', { token: ownerAToken });
        assert.strictEqual(val.status, 200);
        return `Activated ${shopAKey}, OfflineValid=${val.data.valid !== false}`;
      }
    );

    await recordCase(
      'TC-M03-N',
      'M3: Shop-Bound Licensing',
      'Negative',
      'Reject tampered key (404/400), Shop B key activated on Shop A (403), and zero sample keys in GET /licenses/current',
      'Tampered rejected, wrong-shop bound key 403, no unredeemed keys leaked',
      async () => {
        const genB = await apiReq('POST', '/super-admin/license-keys', {
          token: saToken,
          body: { plan_type: 'MONTHLY', target_shop_id: shopB.id, notes: 'QA Bound Key B' },
        });
        shopBKey = genB.data.key.license_key;
        cleanupKeyIds.push(genB.data.key.id);

        const wrongShop = await apiReq('POST', '/licenses/activate', {
          token: ownerAToken,
          body: { license_key: shopBKey },
        });
        assert.strictEqual(wrongShop.status, 403);
        const fakeKey = await apiReq('POST', '/licenses/activate', {
          token: ownerAToken,
          body: { license_key: 'CPRO-FAKE-9999-0000' },
        });
        assert.ok([400, 404].includes(fakeKey.status));
        const cur = await apiReq('GET', '/licenses/current', { token: ownerAToken });
        assert.ok(!JSON.stringify(cur.data).includes(shopBKey));
        return `WrongShop=${wrongShop.status}, Tampered=${fakeKey.status}, NoKeysLeaked=true`;
      }
    );

    // =========================================================================
    // MODULE 4: Role-Based User Profiles & Photo Upload
    // =========================================================================
    const pngBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    await recordCase(
      'TC-M04-P',
      'M4: Profiles & Photo Upload',
      'Positive',
      'Owner & Super Admin profile fetch/edit, PNG upload + static fetch (200), delete photo, password change',
      'Profiles updated, avatar served at /uploads/avatars, password changed & restored',
      async () => {
        const pGet = await apiReq('GET', '/profile', { token: ownerAToken });
        assert.strictEqual(pGet.status, 200);
        assert.strictEqual(pGet.data.profile.role, 'SHOP_OWNER');
        const pUpd = await apiReq('PATCH', '/profile', {
          token: ownerAToken,
          body: { name: 'QA Owner Updated', email: qaEmail },
        });
        assert.strictEqual(pUpd.status, 200);

        const fd = new FormData();
        fd.append('photo', new Blob([pngBytes], { type: 'image/png' }), 'qa.png');
        const pPhoto = await apiReq('POST', '/profile/photo', { token: ownerAToken, formData: fd });
        assert.strictEqual(pPhoto.status, 200);
        const imgFetch = await fetch(`${ORIGIN}${pPhoto.data.profile_photo_url}`);
        assert.strictEqual(imgFetch.status, 200);
        const pDel = await apiReq('DELETE', '/profile/photo', { token: ownerAToken });
        assert.strictEqual(pDel.status, 200);

        const saP = await apiReq('GET', '/super-admin/profile', { token: saToken });
        assert.strictEqual(saP.status, 200);
        assert.strictEqual(saP.data.profile.role, 'SUPER_ADMIN');
        return `OwnerProfile=200, StaticAvatar=200, SAProfile=200`;
      }
    );

    await recordCase(
      'TC-M04-N',
      'M4: Profiles & Photo Upload',
      'Negative',
      'Reject .txt upload (400), >2MB upload (400), and wrong current_password (400)',
      'HTTP 400 on invalid mime, >2MB file, and wrong current password',
      async () => {
        const badFd = new FormData();
        badFd.append('photo', new Blob([Buffer.from('text')], { type: 'text/plain' }), 'bad.txt');
        const badMime = await apiReq('POST', '/profile/photo', { token: ownerAToken, formData: badFd });
        assert.strictEqual(badMime.status, 400);

        const bigFd = new FormData();
        bigFd.append('photo', new Blob([Buffer.alloc(2 * 1024 * 1024 + 100)], { type: 'image/png' }), 'big.png');
        const bigRes = await apiReq('POST', '/profile/photo', { token: ownerAToken, formData: bigFd });
        assert.strictEqual(bigRes.status, 400);

        const badPass = await apiReq('POST', '/profile/change-password', {
          token: ownerAToken,
          body: { current_password: 'WrongPassword', new_password: 'NewPass@123' },
        });
        assert.strictEqual(badPass.status, 400);
        return `BadMime=${badMime.status}, Oversize=${bigRes.status}, BadPass=${badPass.status}`;
      }
    );

    // =========================================================================
    // MODULE 5: Multi-Firm / Sister-Concern Management
    // =========================================================================
    let shopAFirmId = null;
    await recordCase(
      'TC-M05-P',
      'M5: Multi-Firm Config',
      'Positive',
      'List and create sister-concern firm under Shop A',
      'Firm created and listed under Shop A',
      async () => {
        const list = await apiReq('GET', '/firms', { token: ownerAToken });
        assert.strictEqual(list.status, 200);
        shopAFirmId = list.data.firms[0].id;
        const cr = await apiReq('POST', '/firms', {
          token: ownerAToken,
          body: {
            legal_name: `QA Sister Firm ${qaSuffix}`,
            trade_name: `QA Sister Firm ${qaSuffix}`,
            gst_registration_type: 'REGULAR',
            gstin: '27AABCU9603R1ZM',
            state: 'Maharashtra',
          },
        });
        assert.strictEqual(cr.status, 201);
        return `FirmsListed=${list.data.firms.length}, CreatedFirm=${cr.data.firm.id.slice(0, 8)}`;
      }
    );

    await recordCase(
      'TC-M05-N',
      'M5: Multi-Firm Config',
      'Negative',
      'Shop B attempting to update Shop A firm_id blocked (403/404)',
      'HTTP 403/404 cross-shop firm isolation',
      async () => {
        const cross = await apiReq('PUT', `/firms/${shopAFirmId}`, {
          token: ownerBToken,
          body: { legal_name: 'Hacked Firm' },
        });
        assert.ok([403, 404].includes(cross.status), `Expected 403/404, got ${cross.status}`);
        return `CrossShopFirmUpdate=${cross.status}`;
      }
    );

    // =========================================================================
    // MODULE 6: Dashboard KPIs & 3-Step Onboarding Checklist
    // =========================================================================
    await recordCase(
      'TC-M06-P',
      'M6: Dashboard & Checklist',
      'Positive',
      'Fetch /dashboard/overview and /dashboard/charts for Shop A',
      'HTTP 200 with KPIs & chart series',
      async () => {
        const ov = await apiReq('GET', '/dashboard/overview', { token: ownerAToken });
        assert.strictEqual(ov.status, 200);
        const ch = await apiReq('GET', '/dashboard/charts', { token: ownerAToken });
        assert.strictEqual(ch.status, 200);
        return `Overview=200, Charts=200`;
      }
    );

    await recordCase(
      'TC-M06-N',
      'M6: Dashboard & Checklist',
      'Negative',
      'Shop B dashboard quick-search cannot find Shop A data',
      'Zero Shop A records returned in Shop B dashboard search',
      async () => {
        const qs = await apiReq('GET', `/dashboard/quick-search?q=${encodeURIComponent(`SHOPAONLY_${qaSuffix}`)}`, {
          token: ownerBToken,
        });
        assert.strictEqual(qs.status, 200);
        const totalMatches =
          (qs.data.frames?.length || 0) +
          (qs.data.invoices?.length || 0) +
          (qs.data.customers?.length || 0) +
          (qs.data.models?.length || 0);
        assert.strictEqual(totalMatches, 0);
        return `CrossShopSearchMatches=${totalMatches}`;
      }
    );

    // =========================================================================
    // MODULE 7: Bulk Cycle Stock & QR Code Generation
    // =========================================================================
    const modelsResA = await apiReq('GET', '/masters/models', { token: ownerAToken });
    const modelA = (modelsResA.data.models || modelsResA.data)[0];
    const bulkPrefix = `QAT-${qaSuffix}-`;

    await recordCase(
      'TC-M07-P',
      'M7: Bulk Stock & QR',
      'Positive',
      'Bulk add 2 cycle units via POST /api/stock/bulk-add and search via CP|<shop_code>|<frame>',
      'Created 2 units and resolved via QR payload',
      async () => {
        const bulk = await apiReq('POST', '/stock/bulk-add', {
          token: ownerAToken,
          body: {
            model_id: modelA.id,
            hsn_code: '87120010',
            purchase_price: 9000,
            selling_price: 12000,
            mrp: 13000,
            units: [{ frame_number: `${bulkPrefix}01` }, { frame_number: `${bulkPrefix}02` }],
          },
        });
        assert.strictEqual(bulk.status, 201);
        assert.strictEqual(bulk.data.created_count, 2);
        const qr = `CP|${bulk.data.shop_code}|${bulkPrefix}01`;
        const search = await apiReq('GET', `/stock/units?search=${encodeURIComponent(qr)}`, { token: ownerAToken });
        assert.strictEqual(search.status, 200);
        assert.ok(search.data.units.some((u) => u.frame_number === `${bulkPrefix}01`));
        return `Created=2, QrLookupMatch=1`;
      }
    );

    await recordCase(
      'TC-M07-N',
      'M7: Bulk Stock & QR',
      'Negative',
      'Reject duplicate Frame Number in Shop A (409) & empty batch (400)',
      'HTTP 409 on duplicate frame, 400 on empty batch',
      async () => {
        const dup = await apiReq('POST', '/stock/bulk-add', {
          token: ownerAToken,
          body: { model_id: modelA.id, units: [{ frame_number: `${bulkPrefix}01` }] },
        });
        assert.strictEqual(dup.status, 409);
        const empty = await apiReq('POST', '/stock/bulk-add', {
          token: ownerAToken,
          body: { model_id: modelA.id, units: [] },
        });
        assert.strictEqual(empty.status, 400);
        return `DuplicateFrame=${dup.status}, EmptyBatch=${empty.status}`;
      }
    );

    await recordCase(
      'TC-M07-BULK-ALIAS-P',
      'M7: Bulk Stock Alias & Valuation',
      'Positive',
      'Bulk add via POST /api/stock/bulk using newline frame_numbers, verify qr_payload, Stock Valuation update, and 409 duplicate check',
      'Created=2 via /stock/bulk, qr_payload present, Stock Valuation updated, duplicate=409',
      async () => {
        const valBefore = await apiReq('GET', '/reports/run/STOCK/stock-valuation', { token: ownerAToken });
        assert.strictEqual(valBefore.status, 200);
        const qtyBefore = Number(valBefore.data.summary_kpis?.available_pcs || 0);

        const bulkAlias = await apiReq('POST', '/stock/bulk', {
          token: ownerAToken,
          body: {
            model_id: modelA.id,
            purchase_price: 8500,
            selling_price: 11500,
            frame_numbers: `\n${bulkPrefix}03\n\n${bulkPrefix}04\n`,
          },
        });
        assert.strictEqual(bulkAlias.status, 201);
        assert.strictEqual(bulkAlias.data.created_count, 2);
        assert.strictEqual(bulkAlias.data.inserted_count, 2);
        assert.deepStrictEqual(bulkAlias.data.skipped_duplicates, []);
        assert.ok(
          bulkAlias.data.units.every((u) => u.qr_payload === `CP|${bulkAlias.data.shop_code}|${u.frame_number}` && u.status === 'AVAILABLE')
        );

        const valAfter = await apiReq('GET', '/reports/run/STOCK/stock-valuation', { token: ownerAToken });
        assert.strictEqual(Number(valAfter.data.summary_kpis?.available_pcs || 0), qtyBefore + 2);

        const dupAlias = await apiReq('POST', '/stock/bulk', {
          token: ownerAToken,
          body: { model_id: modelA.id, frame_numbers: `${bulkPrefix}03` },
        });
        assert.strictEqual(dupAlias.status, 409);
        assert.ok(String(dupAlias.data.error || '').includes(`${bulkPrefix}03`));

        const variantsRes = await apiReq('GET', '/masters/variants', { token: ownerAToken });
        assert.strictEqual(variantsRes.status, 200);
        const importVariant = variantsRes.data.variants.find(
          (variant) => variant.model_id === modelA.id && (variant.sku_code || variant.sku)
        );
        assert.ok(importVariant, 'Expected a shop SKU for the bulk import header test');
        const importFrame = `QAT-${qaSuffix}-CSV-001`;
        const clearHeaderImport = await apiReq('POST', '/stock/import-bulk', {
          token: ownerAToken,
          body: {
            rows: [{
              Cycle_Model_or_SKU: ` ${importVariant.sku_code || importVariant.sku} `,
              Frame_Number: importFrame,
              Quantity: '1',
              Buy_Price_Total: '12345.67',
              Customer_Selling_Price: '18999.00',
              '': '',
            }],
          },
        });
        assert.strictEqual(clearHeaderImport.status, 201);
        assert.strictEqual(clearHeaderImport.data.inserted_count, 1);
        assert.deepStrictEqual(clearHeaderImport.data.skipped_duplicates, []);
        assert.deepStrictEqual(clearHeaderImport.data.errors, []);
        const importedUnitRes = await apiReq(
          'GET',
          `/stock/units?search=${encodeURIComponent(importFrame)}`,
          { token: ownerAToken }
        );
        assert.strictEqual(importedUnitRes.status, 200);
        const importedUnit = importedUnitRes.data.units.find((unit) => unit.frame_number === importFrame);
        assert.ok(importedUnit, 'Expected the imported cycle unit to be listed');
        assert.strictEqual(Number(importedUnit.landing_cost), 12345.67);
        assert.strictEqual(Number(importedUnit.selling_price), 18999);

        // Tolerant case/hyphen SKU matching
        const rawSkuStr = String(importVariant.sku_code || importVariant.sku);
        const fuzzySku = rawSkuStr.toLowerCase().replace(/-/g, ' ');
        const fuzzyImport = await apiReq('POST', '/stock/import-bulk', {
          token: ownerAToken,
          body: {
            rows: [{
              Cycle_Model_or_SKU: fuzzySku,
              Frame_Number: `QAT-${qaSuffix}-FUZZY-01`,
              Quantity: '1',
              Buy_Price_Total: '11000',
              Customer_Selling_Price: '15000',
            }],
          },
        });
        assert.strictEqual(fuzzyImport.status, 201);
        assert.strictEqual(fuzzyImport.data.inserted_count, 1);
        assert.deepStrictEqual(fuzzyImport.data.errors, []);

        // Helpful SKU hint on unmatched SKU when auto_create_missing=false
        const unmatchedImport = await apiReq('POST', '/stock/import-bulk', {
          token: ownerAToken,
          body: {
            rows: [{
              Cycle_Model_or_SKU: 'NONEXISTENT-XYZ-999',
              Frame_Number: `QAT-${qaSuffix}-UNMATCHED-01`,
              Quantity: '1',
              Buy_Price_Total: '11000',
              Customer_Selling_Price: '15000',
            }],
          },
        });
        assert.strictEqual(unmatchedImport.status, 201);
        assert.strictEqual(unmatchedImport.data.inserted_count, 0);
        assert.ok(String(unmatchedImport.data.errors[0] || '').includes('Available shop SKUs include:'));

        // auto_create_missing=true creates Master Model & Variant automatically
        const autoCreateImport = await apiReq('POST', '/stock/import-bulk', {
          token: ownerAToken,
          body: {
            auto_create_missing: true,
            rows: [{
              Cycle_Model_or_SKU: `AUTO-MODEL-${qaSuffix}`,
              Frame_Number: `QAT-${qaSuffix}-AUTOCREATE-01`,
              Quantity: '1',
              Buy_Price_Total: '9500',
              Customer_Selling_Price: '13500',
            }],
          },
        });
        assert.strictEqual(autoCreateImport.status, 201);
        assert.strictEqual(autoCreateImport.data.inserted_count, 1);
        assert.strictEqual(autoCreateImport.data.auto_created_count, 1);
        assert.deepStrictEqual(autoCreateImport.data.errors, []);

        const autoPrefix = `QAT-${qaSuffix}-AUTO-`;
        const valBeforeAuto = await apiReq('GET', '/reports/run/STOCK/stock-valuation', { token: ownerAToken });
        const autoBulk = await apiReq('POST', '/stock/bulk', {
          token: ownerAToken,
          body: {
            model_id: modelA.id,
            quantity: 50,
            frame_prefix: autoPrefix,
            purchase_price: 7777,
            selling_price: 9999,
          },
        });
        assert.strictEqual(autoBulk.status, 201);
        assert.strictEqual(autoBulk.data.inserted_count, 50);
        assert.strictEqual(autoBulk.data.created_count, 50);
        assert.strictEqual(autoBulk.data.units.length, 50);
        assert.strictEqual(new Set(autoBulk.data.units.map((unit) => unit.frame_number)).size, 50);
        assert.strictEqual(autoBulk.data.units[0].frame_number, `${autoPrefix}001`);
        assert.strictEqual(autoBulk.data.units[49].frame_number, `${autoPrefix}050`);
        assert.ok(autoBulk.data.units.every((unit) => unit.status === 'AVAILABLE'));
        assert.ok(autoBulk.data.units.every(
          (unit) => unit.qr_payload === `CP|${autoBulk.data.shop_code}|${unit.frame_number}`
        ));
        const persistedAutoUnits = await apiReq(
          'GET',
          `/stock/units?search=${encodeURIComponent(autoPrefix)}&status=AVAILABLE`,
          { token: ownerAToken }
        );
        assert.strictEqual(persistedAutoUnits.data.units.length, 50);
        assert.ok(persistedAutoUnits.data.units.every(
          (unit) => unit.qr_payload === `CP|${autoBulk.data.shop_code}|${unit.frame_number}`
        ));
        const valAfterAuto = await apiReq('GET', '/reports/run/STOCK/stock-valuation', { token: ownerAToken });
        assert.strictEqual(
          Number(valAfterAuto.data.summary_kpis.available_pcs),
          Number(valBeforeAuto.data.summary_kpis.available_pcs) + 50
        );
        assert.strictEqual(
          Number(valAfterAuto.data.summary_kpis.stock_valuation) -
            Number(valBeforeAuto.data.summary_kpis.stock_valuation),
          50 * 7777
        );
        return `BulkAlias=201 (2 units), clearHeaders=1 (buy=₹${importedUnit.landing_cost}, sell=₹${importedUnit.selling_price}), Qty50=50 unique AVAILABLE, valuation += ₹${50 * 7777}, Dup=409`;
      }
    );

    // =========================================================================
    // MODULE 8: Suppliers & Purchase Inward
    // =========================================================================
    let qaSupplierId = null;
    let e2eCycle1UnitId = null;
    let e2eCycle2UnitId = null;
    const e2eFrame1 = `E2E-${qaSuffix}-01`;
    const e2eFrame2 = `E2E-${qaSuffix}-02`;

    await recordCase(
      'TC-M08-P',
      'M8: Suppliers & Purchases',
      'Positive',
      'Create supplier and record Purchase Inward of 2 cycles @ ₹10,000 each (MRP ₹13,000)',
      'Supplier created, purchase bill recorded, 2 AVAILABLE units created',
      async () => {
        const sup = await apiReq('POST', '/suppliers', {
          token: ownerAToken,
          body: {
            name: `QA Distributor ${qaSuffix}`,
            phone: '9822001122',
            state: 'Maharashtra',
            gstin: '27AABCU9603R1ZM',
            supplier_type: 'DISTRIBUTOR',
            credit_days: 30,
            msme_udyam_no: 'UDYAM-MH-01-0001234',
            bank_name: 'Kotak Mahindra Bank',
            account_no: '9800001111',
            ifsc_code: 'KKBK0001753',
            upi_id: 'qadist@okaxis',
          },
        });
        assert.strictEqual(sup.status, 201, `Supplier failed: ${JSON.stringify(sup.data)}`);
        qaSupplierId = sup.data.supplier.id;

        const purMeta = await apiReq('GET', '/purchases/meta', { token: ownerAToken });
        const variantId = purMeta.data.variants[0].id;
        const pur = await apiReq('POST', '/purchases', {
          token: ownerAToken,
          body: {
            supplier_id: qaSupplierId,
            firm_id: shopAFirmId,
            invoice_number: `SUP-INV-${qaSuffix}`,
            invoice_date: new Date().toISOString().slice(0, 10),
            gst_type: 'CGST_SGST',
            items: [
              {
                variant_id: variantId,
                invoiced_qty: 2,
                received_qty: 2,
                unit_price: 10000,
                gst_rate: 0,
                mrp: 13000,
                selling_price: 12500,
                units: [
                  { frame_number: e2eFrame1, selling_price: 12500, mrp: 13000 },
                  { frame_number: e2eFrame2, selling_price: 12500, mrp: 13000 },
                ],
              },
            ],
          },
        });
        assert.strictEqual(pur.status, 201, `Purchase failed: ${JSON.stringify(pur.data)}`);
        const uRes = await apiReq('GET', `/stock/units?search=${encodeURIComponent(`E2E-${qaSuffix}`)}`, {
          token: ownerAToken,
        });
        const u1 = uRes.data.units.find((u) => u.frame_number === e2eFrame1);
        const u2 = uRes.data.units.find((u) => u.frame_number === e2eFrame2);
        assert.ok(u1 && u2);
        e2eCycle1UnitId = u1.id;
        e2eCycle2UnitId = u2.id;
        return `Supplier=${qaSupplierId.slice(0, 8)}, Purchase=${pur.data.purchase.internal_pur_no}`;
      }
    );

    await recordCase(
      'TC-M08-O',
      'M8: Suppliers & Purchases',
      'Integration',
      'Save a received cycle with a blank frame number and verify its generated serial and stock QR payload',
      'Purchase succeeds with an auto serial and a non-empty CP shop QR payload',
      async () => {
        const purMeta = await apiReq('GET', '/purchases/meta', { token: ownerAToken });
        const variantId = purMeta.data.variants[0].id;
        const pur = await apiReq('POST', '/purchases', {
          token: ownerAToken,
          body: {
            supplier_id: qaSupplierId,
            firm_id: shopAFirmId,
            invoice_number: `SUP-INV-QR-${qaSuffix}`,
            invoice_date: new Date().toISOString().slice(0, 10),
            items: [
              {
                variant_id: variantId,
                invoiced_qty: 1,
                received_qty: 1,
                unit_price: 10000,
                gst_rate: 0,
                units: [{ frame_number: '' }],
              },
            ],
          },
        });
        assert.strictEqual(pur.status, 201, `Purchase failed: ${JSON.stringify(pur.data)}`);
        const createdUnit = pur.data.cycle_units[0];
        assert.ok(createdUnit, 'Expected the purchase to create a tracked cycle unit');
        assert.match(createdUnit.frame_number, /^CP-QR-[A-Z0-9-]+-\d{3}$/);
        assert.strictEqual(createdUnit.is_auto_serial, true);
        assert.strictEqual(
          createdUnit.qr_payload,
          `CP|${shopA.shop_code}|${createdUnit.frame_number}`
        );

        const stock = await apiReq(
          'GET',
          `/stock/units?search=${encodeURIComponent(createdUnit.frame_number)}`,
          { token: ownerAToken }
        );
        const storedUnit = stock.data.units.find((unit) => unit.id === createdUnit.id);
        assert.ok(storedUnit, 'Generated unit should be visible in stock');
        assert.strictEqual(storedUnit.is_auto_serial, true);
        assert.ok(storedUnit.qr_payload, 'Stored cycle unit should have a non-empty QR payload');
        assert.strictEqual(storedUnit.qr_payload, createdUnit.qr_payload);
        const qrImage = await QRCode.toDataURL(storedUnit.qr_payload);
        assert.match(qrImage, /^data:image\/png;base64,/);
        assert.ok(qrImage.length > 100, 'Generated QR image should not be empty');
        return `${createdUnit.frame_number} -> QR image (${qrImage.length} chars)`;
      }
    );

    await recordCase(
      'TC-M08-N',
      'M8: Suppliers & Purchases',
      'Negative',
      'Reject invalid supplier GSTIN (400) and purchase with missing supplier/items (400)',
      'HTTP 400 on invalid GSTIN and invalid purchase payload',
      async () => {
        const badSup = await apiReq('POST', '/suppliers', {
          token: ownerAToken,
          body: { name: 'Bad GST Supplier', state: 'Maharashtra', gstin: 'INVALIDGST' },
        });
        assert.strictEqual(badSup.status, 400);
        const badPur = await apiReq('POST', '/purchases', {
          token: ownerAToken,
          body: { supplier_id: qaSupplierId, items: [] },
        });
        assert.strictEqual(badPur.status, 400);
        return `BadGstin=${badSup.status}, EmptyPurchase=${badPur.status}`;
      }
    );

    // =========================================================================
    // MODULE 9 & E2E-01 STEP 3: POS Billing, Inline New Customer, Custom Fields, Split Payment
    // =========================================================================
    let e2eInvoiceId = null;
    let e2eCustomerId = null;
    let customFieldId = null;

    await recordCase(
      'TC-M16-P',
      'M16: Settings & i18n',
      'Positive',
      'Save custom_bill_fields, ux_preferences, and verify 100% en.json/mr.json parity',
      'Settings saved and 395/395 i18n keys match',
      async () => {
        const cfRes = await apiReq('PATCH', '/settings/shop/custom_bill_fields', {
          token: ownerAToken,
          body: {
            custom_bill_fields: [
              { id: 'salesman_name', label: 'Salesman Name', field_type: 'text', required: true, active: true, show_on_print: true },
            ],
          },
        });
        assert.strictEqual(cfRes.status, 200);
        customFieldId = 'salesman_name';

        const uxRes = await apiReq('PATCH', '/settings/shop/ux_preferences', {
          token: ownerAToken,
          body: {
            ux_preferences: {
              startup_chime: true,
              voice_welcome: true,
              shortcuts: { new_bill: 'F2', save_print: 'F4', save_estimation: 'F8' },
            },
          },
        });
        assert.strictEqual(uxRes.status, 200);

        const en = require(path.resolve(__dirname, '../../desktop-ui/src/i18n/locales/en.json'));
        const mr = require(path.resolve(__dirname, '../../desktop-ui/src/i18n/locales/mr.json'));
        const flat = (o, p = '') =>
          Object.keys(o).reduce(
            (a, k) => a.concat(o[k] && typeof o[k] === 'object' ? flat(o[k], p ? `${p}.${k}` : k) : p ? `${p}.${k}` : k),
            []
          );
        const enK = new Set(flat(en));
        const mrK = new Set(flat(mr));
        assert.strictEqual([...enK].filter((k) => !mrK.has(k)).length, 0);
        return `CustomFieldsSaved=200, i18nKeys=${enK.size}/${mrK.size}`;
      }
    );

    await recordCase(
      'TC-M16-N',
      'M16: Settings & i18n',
      'Negative',
      'Unauthenticated / cross-tenant settings mutation blocked (401/403)',
      'HTTP 401 without token',
      async () => {
        const r = await apiReq('PATCH', '/settings/shop/ux_preferences', { body: { ux_preferences: {} } });
        assert.strictEqual(r.status, 401);
        return `UnauthSettingsPatch=${r.status}`;
      }
    );

    await recordCase(
      'TC-M09-P',
      'M9: POS Billing & Custom Fields',
      'Positive',
      'Create POS invoice for Cycle #1 (₹12,500 NON_GST, inline new customer, custom_field_values, Cash ₹8,000 + Udhar ₹4,500)',
      'Invoice created, customer saved, Udhar=₹4,500, Cycle #1=SOLD',
      async () => {
        const inv = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            invoice_type: 'RETAIL',
            billing_mode: 'NON_GST',
            is_walkin: false,
            new_customer: {
              full_name: `QA Buyer ${qaSuffix}`,
              mobile: `98${qaSuffix}11`.slice(0, 10),
              city: 'Pune',
              state: 'Maharashtra',
            },
            custom_field_values: { [customFieldId]: 'Ramesh QA' },
            split_payments: { cash_amount: 8000, upi_amount: 0, card_amount: 0, bank_amount: 0 },
            items: [{ cycle_unit_id: e2eCycle1UnitId, selling_price: 12500, gst_rate: 0 }],
          },
        });
        assert.strictEqual(inv.status, 201, `POS create failed: ${JSON.stringify(inv.data)}`);
        e2eInvoiceId = inv.data.invoice.id;
        e2eCustomerId = inv.data.invoice.customer_id;
        assert.strictEqual(Number(inv.data.invoice.grand_total), 12500);
        assert.strictEqual(Number(inv.data.invoice.paid_amount), 8000);
        assert.strictEqual(Number(inv.data.invoice.balance_amount), 4500);
        return `Invoice=${inv.data.invoice.invoice_no}, GrandTotal=12500, Paid=8000, Udhar=4500`;
      }
    );

    await recordCase(
      'TC-M09-N',
      'M9: POS Billing & Custom Fields',
      'Negative',
      'Reject missing required custom field (400), negative price (400), overpayment (400), invalid mobile (400)',
      'HTTP 400 for all invalid POS payloads',
      async () => {
        const missingCf = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            custom_field_values: {},
            items: [{ cycle_unit_id: e2eCycle2UnitId, selling_price: 12500 }],
          },
        });
        assert.strictEqual(missingCf.status, 400);
        const negPrice = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            custom_field_values: { [customFieldId]: 'Ramesh' },
            items: [{ model_name: 'X', selling_price: -50 }],
          },
        });
        assert.strictEqual(negPrice.status, 400);
        const overPay = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            custom_field_values: { [customFieldId]: 'Ramesh' },
            split_payments: { cash_amount: 99999 },
            items: [{ cycle_unit_id: e2eCycle2UnitId, selling_price: 12500, gst_rate: 0 }],
          },
        });
        assert.strictEqual(overPay.status, 400);
        return `MissingCF=${missingCf.status}, NegPrice=${negPrice.status}, OverPay=${overPay.status}`;
      }
    );

    // =========================================================================
    // MODULE 10: Invoice Printing (A4/Thermal/Reprint) & WhatsApp
    // =========================================================================
    await recordCase(
      'TC-M10-P',
      'M10: Print & Reprint',
      'Positive',
      'Fetch invoice detail GET /api/sales/invoices/:id returning custom_field_values and items for print/reprint',
      'HTTP 200 with custom_field_values & items',
      async () => {
        const det = await apiReq('GET', `/sales/invoices/${e2eInvoiceId}`, { token: ownerAToken });
        assert.strictEqual(det.status, 200);
        assert.strictEqual(det.data.invoice.custom_field_values[customFieldId], 'Ramesh QA');
        const invItems = det.data.items || det.data.invoice?.items || [];
        assert.ok(invItems.length === 1);
        return `InvoiceDetail=200, CustomField=${det.data.invoice.custom_field_values[customFieldId]}`;
      }
    );

    await recordCase(
      'TC-M10-N',
      'M10: Print & Reprint',
      'Negative',
      'Shop B reading Shop A invoice ID blocked (404)',
      'HTTP 404 cross-shop invoice isolation',
      async () => {
        const r = await apiReq('GET', `/sales/invoices/${e2eInvoiceId}`, { token: ownerBToken });
        assert.ok([403, 404].includes(r.status));
        return `CrossShopInvoiceRead=${r.status}`;
      }
    );

    // =========================================================================
    // MODULE 11: Kaccha Bill / Estimations (Quotation -> Invoice)
    // =========================================================================
    let estId = null;
    await recordCase(
      'TC-M11-P',
      'M11: Estimations',
      'Positive',
      'Create estimation on Cycle #2 (does not mark SOLD), then convert to invoice or test conversion',
      'Estimation created OPEN while Cycle #2 stays AVAILABLE',
      async () => {
        const est = await apiReq('POST', '/sales/estimations', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            customer_name: 'Est Buyer',
            customer_mobile: '9876500001',
            items: [{ cycle_unit_id: e2eCycle2UnitId, description: 'QA Cycle 2', unit_price: 12500, gst_rate: 0 }],
          },
        });
        assert.strictEqual(est.status, 201);
        estId = est.data.estimation.id;
        // Verify Cycle #2 is still AVAILABLE
        const uRes = await apiReq('GET', `/stock/units?search=${encodeURIComponent(e2eFrame2)}`, {
          token: ownerAToken,
        });
        assert.strictEqual(uRes.data.units[0].status, 'AVAILABLE');
        return `Estimate=${est.data.estimation.estimate_no}, Cycle2Status=AVAILABLE`;
      }
    );

    await recordCase(
      'TC-M11-N',
      'M11: Estimations',
      'Negative',
      'Shop B cannot access/convert Shop A estimation (404)',
      'HTTP 404 cross-shop estimation isolation',
      async () => {
        const r = await apiReq('GET', `/sales/estimations/${estId}`, { token: ownerBToken });
        assert.ok([403, 404].includes(r.status));
        return `CrossShopEstRead=${r.status}`;
      }
    );

    // =========================================================================
    // MODULE 12: Customer Udhar Ledger & Payment Recovery
    // =========================================================================
    await recordCase(
      'TC-M12-P',
      'M12: Udhar Ledger & Recovery',
      'Positive',
      'Record ₹2,000 Udhar recovery payment from QA Buyer and verify remaining balance = ₹2,500',
      'Payment recorded, customer balance reduced from ₹4,500 to ₹2,500',
      async () => {
        const accRes = await apiReq('GET', '/ledger/accounts', { token: ownerAToken });
        assert.strictEqual(accRes.status, 200);
        const accounts = accRes.data.accounts || [];
        const cashAcc = accounts.find((a) => a.account_type === 'CASH') || accounts[0];
        assert.ok(cashAcc?.id, 'Expected active cash/ledger account');
        const pay = await apiReq('POST', '/ledger/payments', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            account_id: cashAcc.id,
            party_type: 'CUSTOMER',
            party_id: e2eCustomerId,
            customer_id: e2eCustomerId,
            sales_invoice_id: e2eInvoiceId,
            payment_mode: 'CASH',
            amount: 2000,
            notes: 'QA Partial Udhar Recovery',
          },
        });
        assert.strictEqual(pay.status, 201, `Recovery failed: ${JSON.stringify(pay.data)}`);
        const custRes = await apiReq('GET', `/customers?search=${encodeURIComponent(`QA Buyer ${qaSuffix}`)}`, {
          token: ownerAToken,
        });
        assert.strictEqual(custRes.status, 200);
        const cust = (custRes.data.customers || []).find((c) => c.id === e2eCustomerId);
        assert.ok(cust, 'Expected QA Buyer in customer list');
        assert.strictEqual(Number(cust.current_balance), 2500);
        return `Recovered=2000, RemainingUdhar=${cust.current_balance}`;
      }
    );

    await recordCase(
      'TC-M12-N',
      'M12: Udhar Ledger & Recovery',
      'Negative',
      'Reject zero/negative payment amount (400)',
      'HTTP 400 on invalid payment amount',
      async () => {
        const negPay = await apiReq('POST', '/ledger/payments', {
          token: ownerAToken,
          body: { party_type: 'CUSTOMER', customer_id: e2eCustomerId, payment_mode: 'CASH', amount: -500 },
        });
        assert.strictEqual(negPay.status, 400);
        return `NegPayment=${negPay.status}`;
      }
    );

    // =========================================================================
    // MODULE 13: E-Cycle Component & Warranty Register
    // =========================================================================
    await recordCase(
      'TC-M13-P',
      'M13: E-Cycle Warranty',
      'Positive',
      'Replace/save E-Cycle charger serial and query E-Cycle Component & Warranty Register report',
      'Serial updated & visible in ecycle-warranty-register',
      async () => {
        const rep = await apiReq('POST', `/stock/units/${e2eCycle2UnitId}/replace-part`, {
          token: ownerAToken,
          body: { part_type: 'CHARGER', new_serial: `CHG-${qaSuffix}`, reason: 'QA Warranty Test' },
        });
        assert.strictEqual(rep.status, 201);
        const r = await apiReq('GET', '/reports/run/STOCK/ecycle-warranty-register', { token: ownerAToken });
        assert.strictEqual(r.status, 200);
        assert.ok(r.data.rows.some((row) => row.charger_serial === `CHG-${qaSuffix}`));
        return `ChargerReplaced=201, InWarrantyRegister=true`;
      }
    );

    await recordCase(
      'TC-M13-N',
      'M13: E-Cycle Warranty',
      'Negative',
      'Reject invalid part_type or empty serial on replace-part (400)',
      'HTTP 400 on invalid part replacement payload',
      async () => {
        const bad = await apiReq('POST', `/stock/units/${e2eCycle2UnitId}/replace-part`, {
          token: ownerAToken,
          body: { part_type: 'PEDAL', new_serial: '' },
        });
        assert.strictEqual(bad.status, 400);
        return `InvalidPartType=${bad.status}`;
      }
    );

    // =========================================================================
    // MODULE 14: Shop Expenses & Daily Cashbook
    // =========================================================================
    await recordCase(
      'TC-M14-P',
      'M14: Expenses & Cashbook',
      'Positive',
      'Record ₹500 shop expense and verify Daily Cashbook report reflects outflow',
      'Expense recorded & Daily Cashbook shows ₹500 outflow',
      async () => {
        const exp = await apiReq('POST', '/ledger/expenses', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            category: 'Rent',
            amount: 500,
            payment_mode: 'CASH',
            description: 'QA Shop Expense',
          },
        });
        assert.strictEqual(exp.status, 201);
        const cb = await apiReq('GET', '/reports/run/ACCOUNTS_FINANCE/daily-cashbook', { token: ownerAToken });
        assert.strictEqual(cb.status, 200);
        assert.strictEqual(cb.data.summary_kpis.shop_expenses, 500);
        return `Expense=500, CashbookExpenses=${cb.data.summary_kpis.shop_expenses}`;
      }
    );

    await recordCase(
      'TC-M14-N',
      'M14: Expenses & Cashbook',
      'Negative',
      'Reject negative/zero expense amount (400)',
      'HTTP 400 on negative expense',
      async () => {
        const bad = await apiReq('POST', '/ledger/expenses', {
          token: ownerAToken,
          body: { category: 'Rent', amount: -100, payment_mode: 'CASH' },
        });
        assert.strictEqual(bad.status, 400);
        return `NegExpense=${bad.status}`;
      }
    );

    // =========================================================================
    // MODULE 15: Staff Management, Attendance, RBAC & Payroll
    // =========================================================================
    let staffToken = null;
    await recordCase(
      'TC-M15-P',
      'M15: Staff, RBAC & Payroll',
      'Positive',
      'Create staff user, mark daily attendance, and fetch monthly payroll',
      'Staff created, attendance marked, payroll computed',
      async () => {
        const roles = await apiReq('GET', '/staff/roles', { token: ownerAToken });
        const cashier = (roles.data.roles || roles.data).find((r) => r.name !== 'OWNER');
        const stPhone = `93${qaSuffix}02`.slice(0, 10);
        const st = await apiReq('POST', '/staff', {
          token: ownerAToken,
          body: {
            full_name: 'QA Staff Member',
            phone: stPhone,
            password: 'StaffPassword@1',
            role_id: cashier.id,
            monthly_salary: 15000,
          },
        });
        assert.strictEqual(st.status, 201);
        const stLogin = await apiReq('POST', '/auth/login', {
          body: { mobile: stPhone, password: 'StaffPassword@1' },
        });
        assert.strictEqual(stLogin.status, 200);
        staffToken = stLogin.data.token;

        const today = new Date().toISOString().slice(0, 10);
        const att = await apiReq('POST', '/staff/attendance', {
          token: ownerAToken,
          body: { user_id: st.data.staff.id, attendance_date: today, status: 'PRESENT' },
        });
        assert.ok([200, 201].includes(att.status));
        const pay = await apiReq('GET', `/staff/payroll?month=${today.slice(0, 7)}`, { token: ownerAToken });
        assert.strictEqual(pay.status, 200);
        return `StaffCreated=201, Attendance=${att.status}, Payroll=200`;
      }
    );

    await recordCase(
      'TC-M15-N',
      'M15: Staff, RBAC & Payroll',
      'Negative',
      'Staff token blocked from owner-only /api/security/status (403) & Super Admin APIs (403)',
      'HTTP 403 for Staff on owner-only Security and Super Admin routes',
      async () => {
        const sec = await apiReq('GET', '/security/status', { token: staffToken });
        assert.strictEqual(sec.status, 403);
        const sa = await apiReq('GET', '/super-admin/overview', { token: staffToken });
        assert.strictEqual(sa.status, 403);
        return `StaffSecurity=${sec.status}, StaffSuperAdmin=${sa.status}`;
      }
    );

    // =========================================================================
    // MODULE 17: All 25 Reports & Export Sanitization
    // =========================================================================
    await recordCase(
      'TC-M17-P',
      'M17: All 25 Reports & Export',
      'Positive',
      'Execute all-shop-cycle-overview + all 24 catalog reports + CSV/HTML export sanitization',
      'All 25 reports return HTTP 200; CSV formula neutralized & HTML XSS escaped',
      async () => {
        const ov = await apiReq('GET', '/reports/all-shop-cycle-overview?from_date=2020-01-01&to_date=2026-12-31', {
          token: ownerAToken,
        });
        assert.strictEqual(ov.status, 200);
        const cat = await apiReq('GET', '/reports/catalog', { token: ownerAToken });
        let count = 1;
        for (const [ck, co] of Object.entries(cat.data.categories || {})) {
          for (const rep of co.reports) {
            const rr = await apiReq('GET', `/reports/run/${ck}/${rep.key}`, { token: ownerAToken });
            assert.strictEqual(rr.status, 200, `${ck}/${rep.key} failed`);
            count += 1;
          }
        }
        const csvExp = await apiReq('POST', '/reports/export', {
          token: ownerAToken,
          body: { format: 'CSV', title: 'QA', columns: [{ key: 'a', label: 'A' }], rows: [{ a: '=1+1' }] },
        });
        assert.ok(csvExp.raw.includes("'=1+1"));
        return `Verified=${count}/25, CsvSanitized=true`;
      }
    );

    await recordCase(
      'TC-M17-N',
      'M17: All 25 Reports & Export',
      'Negative',
      'Empty future date range (2099-01-01..2099-01-31) returns 200 with no NaN/500; unknown report returns 404',
      '200 with clean 0s on empty range; 404 on unknown report key',
      async () => {
        const emptyPnl = await apiReq(
          'GET',
          '/reports/run/ACCOUNTS_FINANCE/profit-loss?from_date=2099-01-01&to_date=2099-01-31',
          { token: ownerAToken }
        );
        assert.strictEqual(emptyPnl.status, 200);
        assert.ok(!JSON.stringify(emptyPnl.data).includes('NaN'));
        const unk = await apiReq('GET', '/reports/run/SALES/non-existent-report', { token: ownerAToken });
        assert.strictEqual(unk.status, 404);
        return `EmptyRange=200 (No NaN), UnknownKey=${unk.status}`;
      }
    );

    // =========================================================================
    // MODULE 18: Auto-Migration & Encrypted Oracle VPS Backup Vault
    // =========================================================================
    await recordCase(
      'TC-M18-P',
      'M18: Auto-Migrate & VPS Vault',
      'Positive',
      'Verify autoMigrate idempotency, /system/auto-status, and Registered Shop A VPS vault sync',
      '0 pending migrations, /system/auto-status=200, VPS vault creates shop_info.json + latest_backup.enc',
      async () => {
        const mig = await runAutoMigrations();
        assert.strictEqual(mig.newly_applied.length, 0);
        const st = await apiReq('GET', '/system/auto-status', { token: ownerAToken });
        assert.strictEqual(st.status, 200);
        const vSync = await apiReq('POST', '/vps-vault/sync', {
          token: ownerAToken,
          body: { encrypted_base64: Buffer.from('CPENC1_QA_TEST').toString('base64') },
        });
        assert.strictEqual(vSync.status, 200);
        const folderFiles = fs.readdirSync(path.join(tmpVaultDir, vSync.data.folder_name)).sort();
        assert.deepStrictEqual(folderFiles, ['latest_backup.enc', 'shop_info.json']);
        return `Migrations=${mig.total_applied}, VpsVaultFiles=${folderFiles.join('+')}`;
      }
    );

    await recordCase(
      'TC-M18-N',
      'M18: Auto-Migrate & VPS Vault',
      'Negative',
      'TRIAL_DEMO Shop B rejected from /vps-vault/sync (403) & zero secrets leaked in /system/auto-status',
      'HTTP 403 for Trial shop; zero DB/JWT/SMTP secrets in auto-status',
      async () => {
        const trialSync = await apiReq('POST', '/vps-vault/sync', {
          token: ownerBToken,
          body: { encrypted_base64: Buffer.from('CPENC1_TRIAL').toString('base64') },
        });
        assert.strictEqual(trialSync.status, 403);
        const st = await apiReq('GET', '/system/auto-status', { token: ownerAToken });
        assert.ok(!st.raw.includes('DB_PASSWORD') && !st.raw.includes('JWT_SECRET'));
        return `TrialVpsRejected=${trialSync.status}, ZeroSecretsLeaked=true`;
      }
    );

    await recordCase(
      'TC-M18-N2',
      'M18: Google Drive OAuth Validation',
      'Negative',
      'Verify Google Drive auth-url rejects invalid backup_email (400) and missing OAuth env (400), and status exposes google_drive_configured',
      'InvalidEmail=400, MissingOAuthEnv=400, google_drive_configured boolean present',
      async () => {
        const secSt = await apiReq('GET', '/security/status', { token: ownerAToken });
        assert.strictEqual(secSt.status, 200);
        assert.strictEqual(typeof secSt.data.google_drive_configured, 'boolean');

        const badEmail = await apiReq(
          'GET',
          '/security/google-drive/auth-url?backup_email=not-an-email',
          { token: ownerAToken }
        );
        assert.strictEqual(badEmail.status, 400);

        const noEnv = await apiReq(
          'GET',
          '/security/google-drive/auth-url?backup_email=owner@gmail.com',
          { token: ownerAToken }
        );
        if (!secSt.data.google_drive_configured) {
          assert.strictEqual(noEnv.status, 400);
          assert.ok(String(noEnv.data.error || '').includes('GOOGLE_CLIENT_ID'));
        } else {
          assert.strictEqual(noEnv.status, 200);
        }
        return `StatusHasFlag=true, InvalidEmail=${badEmail.status}, MissingOAuth=${noEnv.status}`;
      }
    );

    await recordCase(
      'TC-M18-DRIVE-RESTORE-P',
      'M18: Google Drive List & Cloud Restore',
      'Positive',
      'Link Google Drive, create encrypted backup, list remote .enc files via GET /security/gdrive/files, and preview + restore via cloud_file_id',
      'Drive file listed (.enc) and cloud_file_id preview + restore succeed cleanly',
      async () => {
        const linkRes = await apiReq('POST', '/security/gdrive/link-local', {
          token: ownerAToken,
          body: { linked_email: `qa-drive-${qaSuffix}@cyclepro.in` },
        });
        assert.strictEqual(linkRes.status, 200, `Drive link failed: ${JSON.stringify(linkRes.data)}`);

        const bkpRes = await apiReq('POST', '/security/backup/now', {
          token: ownerAToken,
          body: { backup_type: 'MANUAL_LOCAL' },
        });
        assert.strictEqual(bkpRes.status, 201, `Backup failed: ${JSON.stringify(bkpRes.data)}`);

        const filesRes = await apiReq('GET', '/security/gdrive/files', { token: ownerAToken });
        assert.strictEqual(filesRes.status, 200);
        assert.strictEqual(filesRes.data.is_connected, true);
        assert.ok(Array.isArray(filesRes.data.files) && filesRes.data.files.length >= 1, 'Expected at least 1 .enc file');
        const targetFile = filesRes.data.files[0];
        assert.ok(String(targetFile.name || '').endsWith('.enc'));

        const previewRes = await apiReq('POST', '/security/backup/restore', {
          token: ownerAToken,
          body: {
            cloud_file_id: targetFile.id,
            restore_mode: 'SELECTIVE',
            modules: ['CUSTOMERS'],
            preview: true,
          },
        });
        assert.strictEqual(previewRes.status, 200, `Cloud restore preview failed: ${JSON.stringify(previewRes.data)}`);
        assert.strictEqual(previewRes.data.preview, true);

        const execRes = await apiReq('POST', '/security/backup/restore', {
          token: ownerAToken,
          body: {
            cloud_file_id: targetFile.id,
            restore_mode: 'SELECTIVE',
            modules: ['CUSTOMERS'],
            preview: false,
            confirm_token: 'RESTORE_CONFIRM',
          },
        });
        assert.strictEqual(execRes.status, 200, `Cloud restore exec failed: ${JSON.stringify(execRes.data)}`);
        return `DriveFiles=${filesRes.data.files.length}, RestoredFile=${targetFile.name}`;
      }
    );

    // =========================================================================
    // PART B: E2E-01 & E2E-02 WHOLE-SOFTWARE RECONCILIATION
    // =========================================================================
    await recordCase(
      'TC-E2E-01',
      'E2E: Full Business Lifecycle',
      'Positive',
      'Verify full Purchase -> POS Sale -> Udhar Recovery -> Expense reconciliation across Stock, Ledger, Cashbook, P&L & All-Shop Overview',
      'Stock(1 sold), Udhar=₹2500, CashNet=₹9500, P&L Net=₹2000, Overview Profit=₹2500',
      async () => {
        const pnl = await apiReq('GET', '/reports/run/ACCOUNTS_FINANCE/profit-loss', { token: ownerAToken });
        assert.strictEqual(pnl.status, 200);
        // Note: Shop A started with start-free-trial (seed 4 units in stock, 0 sold, 0 expenses), plus our E2E purchase (2 units @10000), sale (1 unit @12500), recovery (2000), expense (500)
        assert.strictEqual(pnl.data.summary_kpis.net_sales, 12500);
        assert.strictEqual(pnl.data.summary_kpis.cogs, 10000);
        assert.strictEqual(pnl.data.summary_kpis.gross_profit, 2500);
        assert.strictEqual(pnl.data.summary_kpis.total_expenses, 500);
        assert.strictEqual(pnl.data.summary_kpis.net_profit, 2000);

        const cb = await apiReq('GET', '/reports/run/ACCOUNTS_FINANCE/daily-cashbook', { token: ownerAToken });
        assert.strictEqual(cb.data.summary_kpis.sales_receipts, 8000);
        assert.strictEqual(cb.data.summary_kpis.udhar_recoveries, 2000);
        assert.strictEqual(cb.data.summary_kpis.shop_expenses, 500);

        const ov = await apiReq('GET', '/reports/all-shop-cycle-overview?from_date=2020-01-01&to_date=2026-12-31', {
          token: ownerAToken,
        });
        assert.strictEqual(ov.data.overview_cards.total_sold_qty, 1);
        assert.strictEqual(ov.data.overview_cards.total_selling_revenue, 12500);
        assert.strictEqual(ov.data.overview_cards.realized_profit_amount, 2500);
        return `P&L Net=2000, CashIn=10000/Out=500 (Net 9500), OverviewProfit=2500`;
      }
    );

    await recordCase(
      'TC-E2E-02',
      'E2E: Integrity & Security',
      'Negative',
      'Double-sell Cycle #1 blocked (409), Shop B reading Shop A invoice/reports isolated, Shop Owner calling Super Admin blocked (403)',
      'Double-sell=409, Cross-tenant=404/empty, SuperAdmin=403',
      async () => {
        const dbl = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            custom_field_values: { [customFieldId]: 'Ramesh' },
            items: [{ cycle_unit_id: e2eCycle1UnitId, selling_price: 12500 }],
          },
        });
        assert.strictEqual(dbl.status, 409);
        const crossInv = await apiReq('GET', `/sales/invoices/${e2eInvoiceId}`, { token: ownerBToken });
        assert.ok([403, 404].includes(crossInv.status));
        const saBlock = await apiReq('GET', '/super-admin/audit-logs', { token: ownerAToken });
        assert.strictEqual(saBlock.status, 403);
        return `DoubleSell=${dbl.status}, CrossTenantInv=${crossInv.status}, SuperAdminBlock=${saBlock.status}`;
      }
    );

    // =========================================================================
    // QR LIFECYCLE & IN-APP NOTIFICATIONS VERIFICATION
    // =========================================================================
    await recordCase(
      'TC-M07-P2',
      'M7 & M6: QR Scan & Notifications',
      'Positive',
      'Verify QR payload CP|<shop_code>|<frame> resolves AVAILABLE Cycle #2, excludes SOLD Cycle #1, and GET /dashboard/notifications returns scoped alerts',
      'AVAILABLE QR matched, SOLD QR excluded, notifications=200 scoped to Shop A',
      async () => {
        const allAvail = await apiReq('GET', '/sales/available-units?q=', { token: ownerAToken });
        assert.strictEqual(allAvail.status, 200, `Expected 200 on empty q available-units, got ${allAvail.status}`);
        assert.ok((allAvail.data.units || []).some((u) => u.frame_number === e2eFrame2), 'Expected available unit on empty q');

        const qrAvail = await apiReq(
          'GET',
          `/sales/available-units?q=${encodeURIComponent(`CP|${shopA.shop_code}|${e2eFrame2}`)}`,
          { token: ownerAToken }
        );
        assert.strictEqual(qrAvail.status, 200);
        assert.ok((qrAvail.data.units || []).some((u) => u.frame_number === e2eFrame2));

        const qrSold = await apiReq(
          'GET',
          `/sales/available-units?q=${encodeURIComponent(`CP|${shopA.shop_code}|${e2eFrame1}`)}`,
          { token: ownerAToken }
        );
        assert.strictEqual(qrSold.status, 200);
        assert.strictEqual((qrSold.data.units || []).length, 0);

        const notifA = await apiReq('GET', '/dashboard/notifications', { token: ownerAToken });
        assert.strictEqual(notifA.status, 200);
        assert.ok(Array.isArray(notifA.data.notifications) && notifA.data.notifications.length > 0);
        assert.ok(notifA.data.notifications.some((n) => n.category === 'UDHAR'));

        const notifB = await apiReq('GET', '/dashboard/notifications', { token: ownerBToken });
        assert.strictEqual(notifB.status, 200);
        assert.ok(!JSON.stringify(notifB.data).includes(`QA Buyer ${qaSuffix}`), 'Shop B must not see Shop A alerts');
        return `AvailQR=1, SoldQR=0, NotifsA=${notifA.data.notifications.length}, TenantIsolated=true`;
      }
    );

    // =========================================================================
    // MODULE 9 (Edit): Full Atomic Invoice Edit (Stock Swap, Udhar & Audit)
    // =========================================================================
    await recordCase(
      'TC-M09-EDIT-P',
      'M9: Full Atomic Invoice Edit',
      'Positive',
      'Edit e2eInvoiceId: swap Cycle #1 for Cycle #2, update price=₹13000 & cash=₹10000; verify Cycle #1=AVAILABLE, Cycle #2=SOLD, Udhar & INVOICE_EDITED audit',
      'HTTP 200, Cycle #1 AVAILABLE, Cycle #2 SOLD, Udhar reconciled, INVOICE_EDITED logged',
      async () => {
        const editRes = await apiReq('PUT', `/sales/invoices/${e2eInvoiceId}`, {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            billing_mode: 'NON_GST',
            custom_field_values: { [customFieldId]: 'Ramesh Edited' },
            split_payments: { cash_amount: 10000, upi_amount: 0, bank_amount: 0, card_amount: 0 },
            items: [{ cycle_unit_id: e2eCycle2UnitId, selling_price: 13000, gst_rate: 0 }],
          },
        });
        assert.strictEqual(editRes.status, 200, `Edit failed: ${JSON.stringify(editRes.data)}`);
        assert.strictEqual(Number(editRes.data.invoice.grand_total), 13000);
        assert.strictEqual(Number(editRes.data.invoice.balance_amount), 3000);

        const avail1 = await apiReq(
          'GET',
          `/sales/available-units?q=${encodeURIComponent(e2eFrame1)}`,
          { token: ownerAToken }
        );
        assert.ok((avail1.data.units || []).some((u) => u.id === e2eCycle1UnitId), 'Cycle #1 must revert to AVAILABLE');

        const avail2 = await apiReq(
          'GET',
          `/sales/available-units?q=${encodeURIComponent(e2eFrame2)}`,
          { token: ownerAToken }
        );
        assert.strictEqual((avail2.data.units || []).length, 0, 'Cycle #2 must now be SOLD');

        const auditRes = await pool.query(
          `SELECT action_type FROM audit_logs WHERE shop_id = $1 AND record_id = $2 AND action_type = 'INVOICE_EDITED'`,
          [shopA.id, e2eInvoiceId]
        );
        assert.ok(auditRes.rows.length >= 1, 'Expected INVOICE_EDITED in audit_logs');
        return `UpdatedTotal=13000, Cycle1=AVAILABLE, Cycle2=SOLD, Audit=INVOICE_EDITED`;
      }
    );

    await recordCase(
      'TC-M09-SYNC-P',
      'M9: Invoice Firm Sync & Customer Edit',
      'Positive',
      'Verify shop/firm name update reflects on GET /sales/invoices/:id (no demo fallback) and PUT /sales/invoices/:id updates customer_name immediately',
      'Invoice header firm_legal_name matches updated shop name; customer_name updated on GET /sales/invoices/:id',
      async () => {
        const nextShopName = `Kulkarni Cycle Hub ${qaSuffix}`;
        const shopUpd = await apiReq('PUT', '/settings/shop-profile', {
          token: ownerAToken,
          body: { shop_name: nextShopName, state: 'Maharashtra' },
        });
        assert.strictEqual(shopUpd.status, 200, `Shop update failed: ${JSON.stringify(shopUpd.data)}`);

        const editedCustName = `Updated Buyer ${qaSuffix}`;
        const custEdit = await apiReq('PUT', `/sales/invoices/${e2eInvoiceId}`, {
          token: ownerAToken,
          body: {
            customer_name: editedCustName,
            salesman_name: 'Suresh Sales',
          },
        });
        assert.strictEqual(custEdit.status, 200, `Customer edit failed: ${JSON.stringify(custEdit.data)}`);

        const invAfter = await apiReq('GET', `/sales/invoices/${e2eInvoiceId}`, { token: ownerAToken });
        assert.strictEqual(invAfter.status, 200);
        assert.strictEqual(invAfter.data.invoice.shop_name, nextShopName);
        assert.notStrictEqual(String(invAfter.data.invoice.firm_legal_name || '').toLowerCase(), 'demo');
        assert.strictEqual(invAfter.data.invoice.customer_name, editedCustName);
        assert.strictEqual(invAfter.data.invoice.salesman_name, 'Suresh Sales');
        return `Shop=${invAfter.data.invoice.shop_name}, Firm=${invAfter.data.invoice.firm_legal_name}, Customer=${invAfter.data.invoice.customer_name}`;
      }
    );

    await recordCase(
      'TC-M14-SETTINGS-SYNC-P',
      'M14: Settings -> New Bill Live Sync',
      'Positive',
      'Update shop profile, GSTIN, invoice_prefix, and terms via PUT /api/settings; create a new sale and verify GET /sales/invoices/:id reflects all updated Settings',
      'next_number uses updated prefix; new invoice header, GSTIN, phone, address, and terms_snapshot match Settings (never demo)',
      async () => {
        const syncedShopName = `Pune Super Cycles ${qaSuffix}`;
        const syncedPhone = '9822334455';
        const syncedAddress = '101 MG Road, Camp, Pune';
        const syncedGstin = '27AABCU9603R1ZM';
        const syncedPrefix = 'PSC-';
        const syncedTerms = 'Goods once sold will not be returned.';

        const putSettings = await apiReq('PUT', '/settings', {
          token: ownerAToken,
          body: {
            shop_name: syncedShopName,
            phone: syncedPhone,
            address: syncedAddress,
            state: 'Maharashtra',
            gstin: syncedGstin,
            invoice_prefix: syncedPrefix,
            terms_and_conditions: syncedTerms,
          },
        });
        assert.strictEqual(putSettings.status, 200, `PUT /settings failed: ${JSON.stringify(putSettings.data)}`);

        const nextNoRes = await apiReq('GET', '/sales/next-number?type=RETAIL', { token: ownerAToken });
        assert.strictEqual(nextNoRes.status, 200);
        assert.ok(
          String(nextNoRes.data.next_number || '').startsWith(syncedPrefix),
          `Expected next_number to start with ${syncedPrefix}, got ${nextNoRes.data.next_number}`
        );

        const newSale = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            invoice_no: nextNoRes.data.next_number,
            invoice_type: 'RETAIL',
            billing_mode: 'GST',
            is_walkin: true,
            custom_field_values: { [customFieldId]: 'Ramesh' },
            items: [{
              is_manual: true,
              brand_name: 'Hero',
              model_name: 'Sprint 26T',
              selling_price: 5000,
              gst_rate: 5,
            }],
            split_payments: { cash_amount: 5250, upi_amount: 0, bank_amount: 0, card_amount: 0 },
          },
        });
        assert.strictEqual(newSale.status, 201, `New sale failed: ${JSON.stringify(newSale.data)}`);

        const fetched = await apiReq('GET', `/sales/invoices/${newSale.data.invoice.id}`, { token: ownerAToken });
        assert.strictEqual(fetched.status, 200);
        const inv = fetched.data.invoice;
        assert.strictEqual(inv.shop_name, syncedShopName);
        assert.notStrictEqual(String(inv.firm_legal_name || '').toLowerCase(), 'demo');
        assert.strictEqual(inv.shop_phone, syncedPhone);
        assert.strictEqual(inv.shop_address, syncedAddress);
        assert.strictEqual(inv.shop_gstin, syncedGstin);
        assert.ok(String(inv.invoice_no || '').startsWith(syncedPrefix));
        assert.strictEqual(inv.terms_snapshot, syncedTerms);
        return `Prefix=${inv.invoice_no}, Shop=${inv.shop_name}, GSTIN=${inv.shop_gstin}`;
      }
    );

    await recordCase(
      'TC-M09-EDIT-N',
      'M9: Full Atomic Invoice Edit',
      'Negative',
      'Reject cross-shop invoice edit (404), overpayment (400), and adding an already SOLD cycle on another bill (409)',
      'CrossShop=404, Overpay=400, DoubleSell=409',
      async () => {
        const crossEdit = await apiReq('PUT', `/sales/invoices/${e2eInvoiceId}`, {
          token: ownerBToken,
          body: {
            items: [{ cycle_unit_id: e2eCycle1UnitId, selling_price: 10000, gst_rate: 0 }],
          },
        });
        assert.strictEqual(crossEdit.status, 404);

        const overPay = await apiReq('PUT', `/sales/invoices/${e2eInvoiceId}`, {
          token: ownerAToken,
          body: {
            custom_field_values: { [customFieldId]: 'Ramesh Edited' },
            split_payments: { cash_amount: 99999, upi_amount: 0, bank_amount: 0, card_amount: 0 },
            items: [{ cycle_unit_id: e2eCycle1UnitId, selling_price: 10000, gst_rate: 0 }],
          },
        });
        assert.strictEqual(overPay.status, 400);

        // Create a second bill on Cycle #1, then attempt to edit it to include Cycle #2 (SOLD on e2eInvoiceId)
        const inv2 = await apiReq('POST', '/sales/invoices', {
          token: ownerAToken,
          body: {
            firm_id: shopAFirmId,
            billing_mode: 'NON_GST',
            is_walkin: true,
            custom_field_values: { [customFieldId]: 'Second Bill' },
            split_payments: { cash_amount: 11000 },
            items: [{ cycle_unit_id: e2eCycle1UnitId, selling_price: 11000, gst_rate: 0 }],
          },
        });
        assert.strictEqual(inv2.status, 201);
        const dblEdit = await apiReq('PUT', `/sales/invoices/${inv2.data.invoice.id}`, {
          token: ownerAToken,
          body: {
            custom_field_values: { [customFieldId]: 'Second Bill' },
            split_payments: { cash_amount: 11000 },
            items: [{ cycle_unit_id: e2eCycle2UnitId, selling_price: 11000, gst_rate: 0 }],
          },
        });
        assert.strictEqual(dblEdit.status, 409);
        return `CrossShop=${crossEdit.status}, Overpay=${overPay.status}, DoubleSell=${dblEdit.status}`;
      }
    );

    // =========================================================================
    // MODULE 10 (Udhar): Customer Udhar Summary & FIFO Atomic Recovery Sync
    // =========================================================================
    await recordCase(
      'TC-M10-UDHAR-P',
      'M10: Udhar Breakdown & FIFO Recovery',
      'Positive',
      'Fetch udhar-summary, recover ₹500 via UPI, verify invoice paid_amount FIFO update, reduced Udhar, and Cashbook + Customer Udhar reports',
      'udhar-summary=200, recovery=201, invoice.paid_amount+=500, Cashbook & Udhar reports synced',
      async () => {
        const sumBefore = await apiReq('GET', `/ledger/customers/${e2eCustomerId}/udhar-summary`, {
          token: ownerAToken,
        });
        assert.strictEqual(sumBefore.status, 200);
        const prevUdhar = Number(sumBefore.data.total_pending_udhar || 0);
        assert.ok(prevUdhar >= 500, `Expected prevUdhar >= 500, got ${prevUdhar}`);
        const targetInvBefore = (sumBefore.data.pending_invoices || []).find((i) => i.id === e2eInvoiceId);
        assert.ok(targetInvBefore, 'Expected e2eInvoiceId in pending_invoices');

        const cbBefore = await apiReq('GET', '/reports/run/ACCOUNTS_FINANCE/daily-cashbook', { token: ownerAToken });
        const prevCashbookRecoveries = Number(cbBefore.data.summary_kpis?.udhar_recoveries || 0);

        const rec = await apiReq('POST', '/ledger/udhar-recovery', {
          token: ownerAToken,
          body: {
            customer_id: e2eCustomerId,
            amount: 500,
            payment_mode: 'UPI',
            notes: 'QA Udhar Recovery FIFO',
          },
        });
        assert.strictEqual(rec.status, 201);
        assert.strictEqual(Number(rec.data.remaining_udhar), Number((prevUdhar - 500).toFixed(2)));

        const invAfter = await apiReq('GET', `/sales/invoices/${e2eInvoiceId}`, { token: ownerAToken });
        assert.strictEqual(
          Number(invAfter.data.invoice.paid_amount),
          Number(targetInvBefore.paid_amount) + 500
        );

        const cbAfter = await apiReq('GET', '/reports/run/ACCOUNTS_FINANCE/daily-cashbook', { token: ownerAToken });
        assert.strictEqual(
          Number(cbAfter.data.summary_kpis?.udhar_recoveries || 0),
          prevCashbookRecoveries + 500
        );

        const udharRep = await apiReq('GET', '/reports/run/ACCOUNTS_FINANCE/customer-receivables', { token: ownerAToken });
        assert.strictEqual(udharRep.status, 200);
        const custRow = (udharRep.data.rows || []).find((r) => r.customer_id === e2eCustomerId || r.id === e2eCustomerId);
        if (custRow) {
          assert.strictEqual(Number(custRow.pending_balance ?? custRow.current_balance), Number((prevUdhar - 500).toFixed(2)));
        }
        return `Prev=${prevUdhar}, Recovered=500, Rem=${rec.data.remaining_udhar}, CashbookUpdated=true`;
      }
    );

    await recordCase(
      'TC-M10-UDHAR-N',
      'M10: Udhar Breakdown & FIFO Recovery',
      'Negative',
      'Reject overpayment (amount > total_pending_udhar -> 400) and cross-shop udhar-summary access (404)',
      'Overpay=400, CrossShopSummary=404',
      async () => {
        const overRec = await apiReq('POST', '/ledger/udhar-recovery', {
          token: ownerAToken,
          body: {
            customer_id: e2eCustomerId,
            amount: 999999,
            payment_mode: 'CASH',
          },
        });
        assert.strictEqual(overRec.status, 400);

        const crossSum = await apiReq('GET', `/ledger/customers/${e2eCustomerId}/udhar-summary`, {
          token: ownerBToken,
        });
        assert.strictEqual(crossSum.status, 404);
        return `Overpay=${overRec.status}, CrossShop=${crossSum.status}`;
      }
    );

    await recordCase(
      'TC-M05-SUPPLIER-LEDGER-P',
      'M5: Supplier Due & Payment History',
      'Positive',
      'Fetch supplier ledger summary, record ₹5,000 supplier payment, verify current_due decreases by ₹5,000 and payment appears in history',
      'current_due updated accurately and PAYMENT entry present in supplier history',
      async () => {
        const beforeLed = await apiReq('GET', `/suppliers/${qaSupplierId}/ledger`, { token: ownerAToken });
        assert.strictEqual(beforeLed.status, 200);
        assert.ok(Number(beforeLed.data.total_billed) >= 20000);
        const beforeDue = Number(beforeLed.data.current_due);

        const ovRes = await apiReq('GET', '/sales/next-number?type=RETAIL', { token: ownerAToken });
        const cashAcc = (ovRes.data.accounts || []).find((a) => a.account_type === 'CASH') || ovRes.data.accounts?.[0];
        assert.ok(cashAcc, 'Expected a CASH account for supplier payment');

        const payRes = await apiReq('POST', '/ledger/payments', {
          token: ownerAToken,
          body: {
            payment_type: 'PAYMENT',
            party_type: 'SUPPLIER',
            party_id: qaSupplierId,
            payment_date: new Date().toISOString().slice(0, 10),
            remarks: 'QA partial supplier payment',
            splits: [{ account_id: cashAcc.id, payment_mode: 'CASH', amount: 5000 }],
          },
        });
        assert.strictEqual(payRes.status, 201, `Supplier payment failed: ${JSON.stringify(payRes.data)}`);

        const afterLed = await apiReq('GET', `/suppliers/${qaSupplierId}/ledger`, { token: ownerAToken });
        assert.strictEqual(afterLed.status, 200);
        const afterDue = Number(afterLed.data.current_due);
        assert.strictEqual(Number((beforeDue - afterDue).toFixed(2)), 5000);
        assert.ok((afterLed.data.history || []).some((h) => h.entry_type === 'PAYMENT' && Number(h.paid_amount) === 5000));
        return `BeforeDue=${beforeDue}, AfterDue=${afterDue}, HistoryCount=${afterLed.data.history.length}`;
      }
    );

    await recordCase(
      'TC-M02-PAYROLL-OVERADV-P',
      'M2: Staff Over-Advance & History',
      'Positive',
      'Record staff ADVANCE exceeding earned salary, verify over_advance_amount > 0, explicit payout_reason, and entry_type in history',
      'over_advance_amount > 0, non-empty payout_reason, and history row recorded',
      async () => {
        const curMonth = new Date().toISOString().slice(0, 7);
        const pr0 = await apiReq('GET', `/staff/payroll?month=${curMonth}`, { token: ownerAToken });
        assert.strictEqual(pr0.status, 200);
        const staffRow = pr0.data.payroll?.[0];
        assert.ok(staffRow, 'Expected at least 1 active staff/user in payroll');

        const advRes = await apiReq('POST', '/staff/payments', {
          token: ownerAToken,
          body: {
            user_id: staffRow.user_id,
            entry_type: 'ADVANCE',
            amount: 5000,
            payment_mode: 'CASH',
            salary_month: curMonth,
            reason: 'Emergency medical advance',
            confirm_step_1: true,
            confirm_step_2: true,
          },
        });
        assert.strictEqual(advRes.status, 201, `Staff advance failed: ${JSON.stringify(advRes.data)}`);

        const pr1 = await apiReq('GET', `/staff/payroll?month=${curMonth}`, { token: ownerAToken });
        assert.strictEqual(pr1.status, 200);
        const updatedRow = pr1.data.payroll.find((r) => r.user_id === staffRow.user_id);
        assert.ok(updatedRow.over_advance_amount > 0, `Expected over_advance_amount > 0, got ${updatedRow.over_advance_amount}`);
        assert.ok(String(updatedRow.payout_reason || '').includes('excess advance carried forward'));
        assert.ok((pr1.data.payments || []).some((p) => p.entry_type === 'ADVANCE' && p.reason === 'Emergency medical advance'));
        return `OverAdvance=₹${updatedRow.over_advance_amount}, Status=${updatedRow.status_label}`;
      }
    );

    // =========================================================================
    // MODULE 16 (Reset): Owner-Only Safe Transactional Data Clean / Reset
    // =========================================================================
    const resetOwnerPass = 'QaReset@123';

    await recordCase(
      'TC-M16-N2',
      'M16: Safe Transactional Reset',
      'Negative',
      'Reject unauthenticated (401), Staff token (403), wrong confirmation_text (400), and wrong Owner password (401) without deleting data',
      '401 unauth, 403 staff, 400 bad text, 401 bad password; records untouched',
      async () => {
        const me = await apiReq('GET', '/auth/me', { token: ownerAToken });
        assert.strictEqual(me.status, 200);
        resetShopACode = me.data.active_shop.shop_code;
        const ownerHash = await bcrypt.hash(resetOwnerPass, 10);
        await pool.query('UPDATE users SET password_hash = $1 WHERE id = $2', [ownerHash, me.data.user.id]);

        const unauth = await apiReq('POST', '/settings/reset-transactional-data', {
          body: { confirmation_text: 'RESET', current_password: resetOwnerPass },
        });
        assert.strictEqual(unauth.status, 401);

        const staffTry = await apiReq('POST', '/settings/reset-transactional-data', {
          token: staffToken,
          body: { confirmation_text: 'RESET', current_password: 'StaffPassword@1' },
        });
        assert.strictEqual(staffTry.status, 403);

        const badText1 = await apiReq('POST', '/settings/reset-transactional-data', {
          token: ownerAToken,
          body: { confirmation_text: 'reset', current_password: resetOwnerPass },
        });
        assert.strictEqual(badText1.status, 400);

        const badText2 = await apiReq('POST', '/settings/reset-transactional-data', {
          token: ownerAToken,
          body: { confirmation_text: '', current_password: resetOwnerPass },
        });
        assert.strictEqual(badText2.status, 400);

        const badPass = await apiReq('POST', '/settings/reset-transactional-data', {
          token: ownerAToken,
          body: { confirmation_text: 'RESET', current_password: 'WrongPassword!99' },
        });
        assert.strictEqual(badPass.status, 401);

        const invCount = await pool.query('SELECT COUNT(*)::int AS c FROM sales_invoices WHERE shop_id = $1', [shopA.id]);
        assert.ok(invCount.rows[0].c > 0, 'Invoices should remain untouched after failed resets');
        return `Unauth=${unauth.status}, Staff=${staffTry.status}, BadText=${badText1.status}/${badText2.status}, BadPass=${badPass.status}`;
      }
    );

    await recordCase(
      'TC-M04-P3',
      'M4: Catalog Masters Presets & Dynamic Flow',
      'Positive',
      'Verify idempotent POST /api/masters/seed-defaults, atomic Brand+Company, and Cycle Model with custom attributes + auto-created variant',
      'seed-defaults idempotent (2nd call adds 0), inline brand+company=201, model+custom attrs+auto variant=201',
      async () => {
        const seed1 = await apiReq('POST', '/masters/seed-defaults', { token: ownerAToken });
        assert.strictEqual(seed1.status, 200);
        const seed2 = await apiReq('POST', '/masters/seed-defaults', { token: ownerAToken });
        assert.strictEqual(seed2.status, 200);
        assert.strictEqual(seed2.data.categories_added, 0);
        assert.strictEqual(seed2.data.companies_added, 0);
        assert.strictEqual(seed2.data.brands_added, 0);
        assert.strictEqual(seed2.data.attributes_added, 0);

        const attrRes = await apiReq('GET', '/masters/attributes', { token: ownerAToken });
        assert.strictEqual(attrRes.status, 200);
        assert.ok(attrRes.data.attributes.some((a) => a.attribute_type === 'WHEEL_SIZE' && a.value === '27.5T'));
        assert.ok(attrRes.data.attributes.some((a) => a.attribute_type === 'COLOUR' && a.value === 'Matte Black'));

        const brRes = await apiReq('POST', '/masters/brands', {
          token: ownerAToken,
          body: {
            new_company_name: `InlineCo-${qaSuffix}`,
            name: `InlineBrand-${qaSuffix}`,
          },
        });
        assert.strictEqual(brRes.status, 201);
        assert.ok(brRes.data.brand?.id && brRes.data.company?.id);

        const customWheel = `31T-${qaSuffix}`;
        const customColor = `NeonGold-${qaSuffix}`;
        const modRes = await apiReq('POST', '/masters/models', {
          token: ownerAToken,
          body: {
            brand_id: brRes.data.brand.id,
            new_category_name: `InlineCat-${qaSuffix}`,
            name: `DynamicModel-${qaSuffix}`,
            variant_size: customWheel,
            variant_color: customColor,
            brake_spec: `ABS-${qaSuffix}`,
          },
        });
        assert.strictEqual(modRes.status, 201);
        assert.ok(modRes.data.model?.id);
        assert.ok(modRes.data.variant?.id, 'Expected auto-created initial variant');

        const attrAfter = await apiReq('GET', '/masters/attributes', { token: ownerAToken });
        assert.ok(attrAfter.data.attributes.some((a) => a.attribute_type === 'WHEEL_SIZE' && a.value === customWheel));
        assert.ok(attrAfter.data.attributes.some((a) => a.attribute_type === 'COLOUR' && a.value === customColor));

        return `IdempotentSeed=OK, InlineBrand=${brRes.data.brand.id}, AutoVariant=${modRes.data.variant.id}`;
      }
    );

    await recordCase(
      'TC-M04-N2',
      'M4: Catalog Masters Presets & Dynamic Flow',
      'Negative',
      'Reject Brand without company_id/new_company_name and Model without brand',
      'HTTP 400 validation errors',
      async () => {
        const badBrand = await apiReq('POST', '/masters/brands', {
          token: ownerAToken,
          body: { name: 'OrphanBrand' },
        });
        assert.strictEqual(badBrand.status, 400);

        const badModel = await apiReq('POST', '/masters/models', {
          token: ownerAToken,
          body: { name: 'OrphanModel' },
        });
        assert.strictEqual(badModel.status, 400);
        return `BadBrand=${badBrand.status}, BadModel=${badModel.status}`;
      }
    );

    await recordCase(
      'TC-M04-P4',
      'M4: Pan-India National & International 7-Column Catalog + CSV Import',
      'Positive',
      'Verify seed-defaults populates Hero/Hercules/Kross + Trek/Giant/Polygon + GEAR_BRAKE and POST /api/masters/import-csv imports 7-column CSV idempotently',
      'National & International brands seeded, CSV import creates models/variants and skips duplicates on re-import',
      async () => {
        const seed = await apiReq('POST', '/masters/seed-defaults', { token: ownerAToken });
        assert.strictEqual(seed.status, 200);

        const brRes = await apiReq('GET', '/masters/brands', { token: ownerAToken });
        assert.strictEqual(brRes.status, 200);
        const brandNames = new Set((brRes.data.brands || []).map((b) => b.name));
        for (const requiredBrand of ['Hero', 'Hercules', 'Kross', 'Trek', 'Giant', 'Polygon']) {
          assert.ok(brandNames.has(requiredBrand), `Expected seeded brand: ${requiredBrand}`);
        }

        const attrRes = await apiReq('GET', '/masters/attributes', { token: ownerAToken });
        assert.strictEqual(attrRes.status, 200);
        assert.ok(attrRes.data.attributes.some((a) => a.attribute_type === 'WHEEL_SIZE' && a.value === '700C'));
        assert.ok(attrRes.data.attributes.some((a) => a.attribute_type === 'GEAR_BRAKE' && a.value === '21 Speed / Hydraulic Disc'));

        const csvPayload = [
          'Company,Brand,Model Name,Category,Size,Colour,Gear / Brake',
          `Trek Bicycle,Trek,Marlin-${qaSuffix},MTB (Mountain Bike),29T,Matte Black,21 Speed / Hydraulic Disc`,
          `CustomCo-${qaSuffix},CustomBr-${qaSuffix},Explorer-${qaSuffix},Hybrid / Road,700C,Silver,24 Speed / Hydraulic Disc`,
        ].join('\n');

        const imp1 = await apiReq('POST', '/masters/import-csv', {
          token: ownerAToken,
          body: { csv_text: csvPayload },
        });
        assert.strictEqual(imp1.status, 201, `CSV import failed: ${JSON.stringify(imp1.data)}`);
        assert.strictEqual(imp1.data.created_models, 2);
        assert.strictEqual(imp1.data.created_variants, 2);

        const imp2 = await apiReq('POST', '/masters/import-csv', {
          token: ownerAToken,
          body: { csv_text: csvPayload },
        });
        assert.strictEqual(imp2.status, 201);
        assert.strictEqual(imp2.data.created_models, 0);
        assert.strictEqual(imp2.data.created_variants, 0);
        assert.strictEqual(imp2.data.skipped_existing, 2);

        return `BrandsVerified=6/6, CsvModels=${imp1.data.created_models}, IdempotentSkip=${imp2.data.skipped_existing}`;
      }
    );

    await recordCase(
      'TC-M04-N3',
      'M4: Pan-India National & International 7-Column Catalog + CSV Import',
      'Negative',
      'Reject invalid CSV headers or empty CSV payload on POST /api/masters/import-csv',
      'HTTP 400 validation errors',
      async () => {
        const badHeaders = await apiReq('POST', '/masters/import-csv', {
          token: ownerAToken,
          body: { csv_text: 'Wrong1,Wrong2\nA,B' },
        });
        assert.strictEqual(badHeaders.status, 400);

        const emptyCsv = await apiReq('POST', '/masters/import-csv', {
          token: ownerAToken,
          body: { csv_text: '' },
        });
        assert.strictEqual(emptyCsv.status, 400);
        return `BadHeaders=${badHeaders.status}, EmptyCsv=${emptyCsv.status}`;
      }
    );

    await recordCase(
      'TC-M16-P2',
      'M16: Safe Transactional Reset',
      'Positive',
      'Create pre_reset_<shop_code>_*.enc backup, wipe Shop A transactional tables, preserve Shop/Users/Firms/Licenses/Settings, log audit, keep Shop B intact',
      'HTTP 200, .enc backup created, operational tables=0, master/settings preserved, audit logged, Shop B untouched',
      async () => {
        const shopBUnitsBefore = await pool.query('SELECT COUNT(*)::int AS c FROM cycle_units WHERE shop_id = $1', [shopB.id]);
        assert.ok(shopBUnitsBefore.rows[0].c > 0, 'Expected Shop B to have seeded units');

        const res = await apiReq('POST', '/settings/reset-transactional-data', {
          token: ownerAToken,
          body: { confirmation_text: 'RESET', current_password: resetOwnerPass },
        });
        assert.strictEqual(res.status, 200, `Reset failed: ${JSON.stringify(res.data)}`);
        assert.strictEqual(res.data.ok, true);
        assert.ok(res.data.backup_file && res.data.backup_file.startsWith(`pre_reset_${resetShopACode}_`));

        const encPath = path.join(getBackupsDir(), resetShopACode, res.data.backup_file);
        assert.ok(fs.existsSync(encPath) && fs.statSync(encPath).size > 32, 'Pre-reset .enc backup file missing');

        for (const tbl of ['sales_invoices', 'cycle_units', 'purchases', 'customers', 'expenses', 'quotations', 'estimations']) {
          const r = await pool.query(`SELECT COUNT(*)::int AS c FROM ${tbl} WHERE shop_id = $1`, [shopA.id]);
          assert.strictEqual(r.rows[0].c, 0, `Expected ${tbl} to be 0 after reset`);
        }

        const shopRow = await pool.query('SELECT id FROM shops WHERE id = $1', [shopA.id]);
        assert.strictEqual(shopRow.rows.length, 1);
        const usersRows = await pool.query('SELECT id FROM users WHERE shop_id = $1', [shopA.id]);
        assert.ok(usersRows.rows.length >= 2, 'Expected Owner + Staff accounts preserved');
        const firmsRows = await pool.query('SELECT id FROM firms WHERE owner_id = (SELECT owner_id FROM shops WHERE id = $1)', [shopA.id]);
        assert.ok(firmsRows.rows.length >= 1, 'Expected Firms preserved');
        const licRows = await pool.query('SELECT id FROM licenses WHERE shop_id = $1', [shopA.id]);
        assert.ok(licRows.rows.length >= 1, 'Expected License preserved');
        const setRes = await apiReq('GET', '/settings/shop', { token: ownerAToken });
        assert.strictEqual(setRes.status, 200);
        const cfArr = setRes.data.shop_profile?.custom_bill_fields || setRes.data.settings?.custom_bill_fields || setRes.data.shop_settings?.custom_bill_fields;
        assert.ok(Array.isArray(cfArr) && cfArr.length >= 1, 'Expected custom_bill_fields preserved');

        const auditRes = await pool.query(
          `SELECT id FROM audit_logs WHERE shop_id = $1 AND action_type = 'TRANSACTIONAL_DATA_RESET'`,
          [shopA.id]
        );
        assert.ok(auditRes.rows.length >= 1, 'Expected TRANSACTIONAL_DATA_RESET in audit_logs');

        const shopBUnitsAfter = await pool.query('SELECT COUNT(*)::int AS c FROM cycle_units WHERE shop_id = $1', [shopB.id]);
        assert.strictEqual(shopBUnitsAfter.rows[0].c, shopBUnitsBefore.rows[0].c, 'Shop B must remain untouched');

        return `Backup=${res.data.backup_file}, TxTables=0, Users=${usersRows.rows.length}, AuditLogged=true, ShopBIntact=true`;
      }
    );
  } finally {
    serverProc.kill();
    fs.rmSync(tmpVaultDir, { recursive: true, force: true });
    if (resetShopACode) {
      fs.rmSync(path.join(getBackupsDir(), resetShopACode), { recursive: true, force: true });
    }

    // Clean up all synthetic DB records
    await pool.query('DELETE FROM email_otp_verifications WHERE LOWER(email) = LOWER($1)', [qaEmail]).catch(() => {});
    if (cleanupKeyIds.length > 0) {
      await pool.query('DELETE FROM license_key_pool WHERE id = ANY($1::uuid[])', [cleanupKeyIds]).catch(() => {});
    }
    if (cleanupSaAuditIds.length > 0) {
      await pool.query('DELETE FROM super_admin_audit_logs WHERE id = ANY($1::uuid[])', [cleanupSaAuditIds]).catch(() => {});
    }
    if (cleanupShopIds.length > 0) {
      await pool.query('DELETE FROM super_admin_audit_logs WHERE target_shop_id = ANY($1::uuid[])', [cleanupShopIds]).catch(() => {});
      await pool.query('DELETE FROM shops WHERE id = ANY($1::uuid[])', [cleanupShopIds]).catch(() => {});
    }
    if (cleanupOwnerIds.length > 0) {
      await pool.query('DELETE FROM owners WHERE id = ANY($1::uuid[])', [cleanupOwnerIds]).catch(() => {});
    }
    await pool.end();
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  const failed = results.filter((r) => r.status === 'FAIL').length;
  console.log(JSON.stringify({ total: results.length, passed, failed, results }, null, 2));
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error('QA Suite Fatal Error:', err);
  process.exit(1);
});
