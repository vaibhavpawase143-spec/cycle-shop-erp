const { loadAppEnv } = require('../src/config/env');
loadAppEnv();

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

const pool = require('../src/db/pool');
const { runAutoMigrations } = require('../src/db/autoMigrate');
const { authenticateJwt } = require('../src/middleware/authRls');
const { JWT_SECRET } = require('../src/utils/jwtConfig');
const sparePartsRoutes = require('../src/routes/spareParts.routes');
const mobileRoutes = require('../src/routes/mobile.routes');
const plansRoutes = require('../src/routes/plans.routes');
const superAdminRoutes = require('../src/routes/superAdmin.routes');

let server;
let baseUrl;
const createdOwnerIds = [];
const createdShopIds = [];
const createdSuperAdminIds = [];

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

async function createTempShopAndAdmins(suffix) {
  const uniq = `${suffix}-${Math.random().toString(36).slice(2, 7)}`;
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'x') RETURNING id",
      [`Plan Owner ${uniq}`, `plan-owner-${uniq}@example.com`, `94${Math.floor(10000000 + Math.random() * 89999999)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [ownerId, `Plan Shop ${uniq}`, `TMP-PLN-${uniq}`, `94000000${suffix.slice(0, 2)}`, `plan-${uniq}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  const ownerUserId = (
    await pool.query(
      "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Owner','owner_pln',$4,'9400000001','x') RETURNING id",
      [shopId, ownerId, ownerRole, `plan-owner-${uniq}@example.com`]
    )
  ).rows[0].id;

  const saId = (
    await pool.query(
      "INSERT INTO super_admins (full_name, email, mobile, password_hash, is_active) VALUES ($1,$2,$3,'x',true) RETURNING id",
      [`Plan SA ${uniq}`, `sa-plan-${uniq}@example.com`, `95${Math.floor(10000000 + Math.random() * 89999999)}`]
    )
  ).rows[0].id;
  createdSuperAdminIds.push(saId);

  return {
    shopId,
    saId,
    ownerToken: jwt.sign({ user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, role: 'OWNER' }, JWT_SECRET),
    saToken: jwt.sign({ id: saId, super_admin_id: saId, role: 'SUPER_ADMIN', is_super_admin: true }, JWT_SECRET),
  };
}

test.before(async () => {
  await runAutoMigrations();
  const app = express();
  app.use(express.json());
  app.use('/api/spare-parts', authenticateJwt, sparePartsRoutes);
  app.use('/api/mobile', mobileRoutes);
  app.use('/api/plans', plansRoutes);
  app.use('/api/super-admin', superAdminRoutes);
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
      await pool.query('DELETE FROM shop_plan_entitlements WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM users WHERE shop_id = $1', [sid]);
      await pool.query('DELETE FROM shops WHERE id = $1', [sid]).catch(() => {});
    }
    for (const oid of createdOwnerIds) {
      await pool.query('DELETE FROM owners WHERE id = $1', [oid]).catch(() => {});
    }
    for (const said of createdSuperAdminIds) {
      await pool.query('DELETE FROM super_admins WHERE id = $1', [said]).catch(() => {});
    }
  } finally {
    if (server) {
      server.closeAllConnections?.();
      server.close();
    }
    await pool.end();
  }
});

test('Positive: all 3 annual plan tiers (CYCLE_ONLY, CYCLE_APP, FULL_SUITE), OWNER read-only status, and SUPER_ADMIN audit', async () => {
  const { shopId, ownerToken, saToken } = await createTempShopAndAdmins('11A');

  const setCycleOnly = await reqJson('PUT', `/api/super-admin/shops/${shopId}/plan`, saToken, { plan_code: 'CYCLE_ONLY' });
  assert.equal(setCycleOnly.status, 200);
  assert.equal(setCycleOnly.data.entitlement.annual_price_inr, 3000);

  const ownerPlan = await reqJson('GET', '/api/plans/current', ownerToken);
  assert.equal(ownerPlan.status, 200);
  assert.equal(ownerPlan.data.plan.plan_code, 'CYCLE_ONLY');

  const setCycleApp = await reqJson('PUT', `/api/super-admin/shops/${shopId}/plan`, saToken, { plan_code: 'CYCLE_APP' });
  assert.equal(setCycleApp.status, 200);
  assert.equal(setCycleApp.data.entitlement.annual_price_inr, 4500);

  const mobileOk = await reqJson('GET', '/api/mobile/sync/pull', ownerToken);
  assert.equal(mobileOk.status, 200);
  const spareBlocked = await reqJson('GET', '/api/spare-parts', ownerToken);
  assert.equal(spareBlocked.status, 403);
  assert.equal(spareBlocked.data.code, 'PLAN_UPGRADE_REQUIRED');

  const setFull = await reqJson('PUT', `/api/super-admin/shops/${shopId}/plan`, saToken, { plan_code: 'FULL_SUITE' });
  assert.equal(setFull.status, 200);
  assert.equal(setFull.data.entitlement.annual_price_inr, 9000);

  const spareOk = await reqJson('GET', '/api/spare-parts', ownerToken);
  assert.equal(spareOk.status, 200);

  const auditRes = await pool.query(
    `SELECT COUNT(*)::int AS cnt FROM super_admin_audit_logs WHERE target_shop_id = $1 AND action_type = 'UPDATE_SHOP_PLAN'`,
    [shopId]
  );
  assert.equal(auditRes.rows[0].cnt, 3);
});

test('Negative: CYCLE_ONLY blocks mobile & spare-parts, expired plan returns 403 PLAN_UPGRADE_REQUIRED, non-SUPER_ADMIN rejected', async () => {
  const { shopId, ownerToken, saToken } = await createTempShopAndAdmins('22B');

  const nonSa = await reqJson('PUT', `/api/super-admin/shops/${shopId}/plan`, ownerToken, { plan_code: 'FULL_SUITE' });
  assert.equal(nonSa.status, 403);

  await reqJson('PUT', `/api/super-admin/shops/${shopId}/plan`, saToken, { plan_code: 'CYCLE_ONLY' });
  const mobDenied = await reqJson('GET', '/api/mobile/sync/pull', ownerToken);
  assert.equal(mobDenied.status, 403);
  assert.equal(mobDenied.data.code, 'PLAN_UPGRADE_REQUIRED');
  const spDenied = await reqJson('GET', '/api/spare-parts', ownerToken);
  assert.equal(spDenied.status, 403);
  assert.equal(spDenied.data.code, 'PLAN_UPGRADE_REQUIRED');

  await reqJson('PUT', `/api/super-admin/shops/${shopId}/plan`, saToken, {
    plan_code: 'FULL_SUITE',
    expires_at: new Date(Date.now() - 86400000).toISOString(),
  });
  const expiredResp = await reqJson('GET', '/api/spare-parts', ownerToken);
  assert.equal(expiredResp.status, 403);
  assert.equal(expiredResp.data.code, 'PLAN_UPGRADE_REQUIRED');
  assert.equal(expiredResp.data.expired, true);
});
