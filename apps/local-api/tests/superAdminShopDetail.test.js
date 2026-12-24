const { loadAppEnv } = require('../src/config/env');
loadAppEnv();

const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

const pool = require('../src/db/pool');
const { runAutoMigrations } = require('../src/db/autoMigrate');
const { JWT_SECRET } = require('../src/utils/jwtConfig');
const superAdminRoutes = require('../src/routes/superAdmin.routes');

let server;
let baseUrl;
const createdOwnerIds = [];
const createdShopIds = [];
const createdSuperAdminIds = [];

async function reqJson(method, path, token) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await res.json();
  return { status: res.status, data };
}

test.before(async () => {
  await runAutoMigrations();
  const app = express();
  app.use(express.json());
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

test('Positive: SUPER_ADMIN fetches shop detail with shop, owner, plan, stats and zero secret fields', async () => {
  const uniq = Math.random().toString(36).slice(2, 7);
  const ownerRole = (await pool.query("SELECT id FROM roles WHERE UPPER(name)='OWNER' LIMIT 1")).rows[0].id;
  const ownerId = (
    await pool.query(
      "INSERT INTO owners (full_name, email, phone, password_hash) VALUES ($1,$2,$3,'secret_hash') RETURNING id",
      [`Det Owner ${uniq}`, `det-owner-${uniq}@example.com`, `97${Math.floor(10000000 + Math.random() * 89999999)}`]
    )
  ).rows[0].id;
  createdOwnerIds.push(ownerId);

  const shopId = (
    await pool.query(
      "INSERT INTO shops (owner_id, name, code, phone, email, city, state) VALUES ($1,$2,$3,'9700000001',$4,'Pune','Maharashtra') RETURNING id",
      [ownerId, `Detail Shop ${uniq}`, `TMP-DET-${uniq}`, `det-shop-${uniq}@example.com`]
    )
  ).rows[0].id;
  createdShopIds.push(shopId);

  await pool.query(
    "INSERT INTO users (shop_id, owner_id, role_id, full_name, username, email, phone, password_hash) VALUES ($1,$2,$3,'Detail Owner','owner_det',$4,'9700000001','secret_hash')",
    [shopId, ownerId, ownerRole, `det-owner-${uniq}@example.com`]
  );

  const saId = (
    await pool.query(
      "INSERT INTO super_admins (full_name, email, mobile, password_hash, is_active) VALUES ($1,$2,$3,'sa_secret_hash',true) RETURNING id",
      [`Det SA ${uniq}`, `sa-det-${uniq}@example.com`, `98${Math.floor(10000000 + Math.random() * 89999999)}`]
    )
  ).rows[0].id;
  createdSuperAdminIds.push(saId);

  const saToken = jwt.sign({ id: saId, super_admin_id: saId, role: 'SUPER_ADMIN', is_super_admin: true }, JWT_SECRET);
  const res = await reqJson('GET', `/api/super-admin/shops/${shopId}`, saToken);

  assert.equal(res.status, 200);
  assert.equal(res.data.shop.id, shopId);
  assert.equal(res.data.shop.shop_code, `TMP-DET-${uniq}`);
  assert.equal(res.data.owner.role, 'OWNER');
  assert.equal(res.data.plan.effective.plan_code, 'FULL_SUITE');
  assert.equal(typeof res.data.stats.staff_count, 'number');

  const raw = JSON.stringify(res.data);
  assert.equal(raw.includes('password_hash'), false);
  assert.equal(raw.includes('secret_hash'), false);
});

test('Negative: unauthenticated 401, OWNER/EMPLOYEE 403, unknown shopId 404', async () => {
  const randomId = '00000000-0000-4000-8000-000000000099';
  const unauth = await reqJson('GET', `/api/super-admin/shops/${randomId}`);
  assert.equal(unauth.status, 401);

  const ownerToken = jwt.sign({ user_id: randomId, shop_id: randomId, role: 'OWNER' }, JWT_SECRET);
  const empToken = jwt.sign({ user_id: randomId, shop_id: randomId, role: 'EMPLOYEE' }, JWT_SECRET);
  assert.equal((await reqJson('GET', `/api/super-admin/shops/${randomId}`, ownerToken)).status, 403);
  assert.equal((await reqJson('GET', `/api/super-admin/shops/${randomId}`, empToken)).status, 403);

  const saToken = jwt.sign({ id: randomId, super_admin_id: randomId, role: 'SUPER_ADMIN', is_super_admin: true }, JWT_SECRET);
  assert.equal((await reqJson('GET', `/api/super-admin/shops/${randomId}`, saToken)).status, 404);
});
