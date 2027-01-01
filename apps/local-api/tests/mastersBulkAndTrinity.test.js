const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');
const jwt = require('jsonwebtoken');
const ExcelJS = require('exceljs');

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const pool = require('../src/db/pool');
const { runAutoMigrations } = require('../src/db/autoMigrate');
const { JWT_SECRET } = require('../src/utils/jwtConfig');
const {
  parseTrinityItemName,
  detectTrinityHeaderRow,
} = require('../src/services/masters.service');

let app;
let server;
let baseUrl;
const createdOwnerIds = [];

async function seedShop(tag) {
  const ownerId = crypto.randomUUID();
  const shopId = crypto.randomUUID();
  const firmId = crypto.randomUUID();
  const ownerUserId = crypto.randomUUID();
  createdOwnerIds.push(ownerId);

  const ownerRoleId = (await pool.query(`SELECT id FROM roles WHERE UPPER(name) = 'OWNER' LIMIT 1`)).rows[0].id;
  await pool.query(
    `INSERT INTO owners (id, full_name, email, phone, password_hash) VALUES ($1,$2,$3,$4,'hash')`,
    [ownerId, `MT Owner ${tag}`, `mt-${tag}-${Date.now()}@example.test`, `9${String(Math.floor(100000000 + Math.random() * 899999999))}`]
  );
  await pool.query(
    `INSERT INTO shops (id, owner_id, name, code, state, state_code) VALUES ($1,$2,$3,$4,'Maharashtra','27')`,
    [shopId, ownerId, `MT Shop ${tag}`, `MT-${tag}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`]
  );
  await pool.query(
    `INSERT INTO firms (id, owner_id, legal_name, trade_name, gst_registration_type, state, state_code, address, is_active)
     VALUES ($1,$2,$3,$3,'REGULAR','Maharashtra','27','Pune',TRUE)`,
    [firmId, ownerId, `Firm ${tag}`]
  );
  await pool.query(
    `INSERT INTO shop_firm_map (shop_id, firm_id, is_default) VALUES ($1,$2,TRUE)`,
    [shopId, firmId]
  );
  await pool.query(
    `INSERT INTO licenses (id, owner_id, shop_id, plan_name, status, max_devices, trial_starts_at, trial_ends_at)
     VALUES ($1,$2,$3,'PRO_ANNUAL','ACTIVE',5,NOW(),NOW() + INTERVAL '365 days')`,
    [crypto.randomUUID(), ownerId, shopId]
  );
  await pool.query(
    `INSERT INTO users (id, shop_id, owner_id, role_id, full_name, username, email, phone, password_hash, is_active)
     VALUES ($1,$2,$3,$4,'Owner',$5,$6,'9811122233','hash',TRUE)`,
    [ownerUserId, shopId, ownerId, ownerRoleId, `mt-${tag}-${Date.now()}`, `mt-u-${tag}-${Date.now()}@t.test`]
  );

  const token = jwt.sign(
    { user_id: ownerUserId, owner_id: ownerId, shop_id: shopId, firm_id: firmId, role: 'OWNER' },
    JWT_SECRET,
    { expiresIn: '1h' }
  );
  return { shopId, firmId, token };
}

async function apiJson(path, { method = 'GET', token, firmId, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(firmId ? { 'X-Firm-Id': firmId } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function uploadExcel(path, { token, firmId, buffer, filename = 'trinity.xlsx' }) {
  const form = new FormData();
  form.append(
    'file',
    new Blob([buffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    filename
  );
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(firmId ? { 'X-Firm-Id': firmId } : {}),
    },
    body: form,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function buildTrinityWorkbook({ bdp1 = 5200, mrp1 = 8999, bdp2 = 9100, mrp2 = 14999 } = {}) {
  const wb = new ExcelJS.Workbook();

  const pSheet = wb.addWorksheet('Pargaon WH');
  pSheet.addRow(['TRINITY CYCLES INDIA PVT LTD']);
  pSheet.addRow(['Stock & Price List - Pargaon Warehouse (15-Day Refresh)']);
  pSheet.addRow([]);
  pSheet.addRow(['Item Name', 'Item Code', 'UOM', 'BDP', 'MRP', 'Scheme', 'NOVEMBER SCHEME', 'Size', 'SS/MS']);
  pSheet.addRow([
    'DODGE BLAST 14" IBC (GREY/SILVER) 2026',
    'TRN-DBL-14-GS',
    'PCS',
    bdp1,
    mrp1,
    '2% CD',
    'Rs. 200 Off',
    '14"',
    'SS',
  ]);
  pSheet.addRow([
    'DODGE BLAZER 26T 21S DISC (MATTE BLACK/RED) 2026',
    'TRN-DBZ-26-BR',
    'PCS',
    bdp2,
    mrp2,
    '3% CD',
    'Free Bottle',
    '',
    'MS',
  ]);

  const lSheet = wb.addWorksheet('Ludhiana WH');
  lSheet.addRow(['TRINITY CYCLES INDIA PVT LTD - LUDHIANA']);
  lSheet.addRow([]);
  lSheet.addRow(['Item Name', 'Item Code', 'UOM', 'BDP', 'MRP', 'Scheme', 'NOVEMBER SCHEME', 'Size', 'SS/MS']);
  // Duplicate across sheets should be skipped inside same file
  lSheet.addRow([
    'DODGE BLAST 14" IBC (GREY/SILVER) 2026',
    'TRN-DBL-14-GS',
    'PCS',
    bdp1,
    mrp1,
    '2% CD',
    'Rs. 200 Off',
    '14"',
    'SS',
  ]);
  // Unique item in Ludhiana WH
  lSheet.addRow([
    'KEYSTO XTREME 27.5T 21S HYD DISC (NEON GREEN) 2026',
    'TRN-KXT-275-NG',
    'PCS',
    11500,
    18500,
    '',
    'Festival 500',
    '27.5T',
    'MS',
  ]);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

test.before(async () => {
  await runAutoMigrations();
  app = require('../src/server');
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  for (const oid of createdOwnerIds) {
    await pool.query('DELETE FROM owners WHERE id = $1', [oid]).catch(() => {});
  }
  await pool.end();
});

test('Trinity parser extracts brand, model, size, color, gear/brake and detects header below banner', () => {
  const parsed1 = parseTrinityItemName('DODGE BLAST 14" IBC (GREY/SILVER) 2026', '14"', 'SS');
  assert.equal(parsed1.brand, 'Dodge');
  assert.equal(parsed1.size, '14T');
  assert.equal(parsed1.color, 'Grey/Silver');
  assert.equal(parsed1.category, 'Kids Cycles');
  assert.ok(parsed1.model_name.toLowerCase().includes('blast'));

  const parsed2 = parseTrinityItemName('DODGE BLAZER 26T 21S DISC (MATTE BLACK/RED) 2026', '', 'MS');
  assert.equal(parsed2.brand, 'Dodge');
  assert.equal(parsed2.size, '26T');
  assert.equal(parsed2.color, 'Matte Black/Red');
  assert.equal(parsed2.category, 'Gear Cycles');
  assert.ok(parsed2.gear_brake.includes('21 Speed'));
  assert.ok(parsed2.gear_brake.includes('Mechanical Disc'));

  const header = detectTrinityHeaderRow([
    ['TRINITY CYCLES INDIA PVT LTD'],
    ['Stock List'],
    ['Item Name', 'Item Code', 'UOM', 'BDP', 'MRP'],
  ]);
  assert.ok(header);
  assert.equal(header.headerIndex, 2);
});

test('POST /api/masters/bulk-deactivate performs soft-delete only across all 6 tabs with shop isolation', async () => {
  const shopA = await seedShop('BLK-A');
  const shopB = await seedShop('BLK-B');

  // Seed all 6 master types in Shop A and 1 category in Shop B
  const catA = (await apiJson('/api/masters/categories', { method: 'POST', token: shopA.token, firmId: shopA.firmId, body: { name: 'BulkCatA' } })).json.category;
  const catB = (await apiJson('/api/masters/categories', { method: 'POST', token: shopB.token, firmId: shopB.firmId, body: { name: 'BulkCatB' } })).json.category;
  const compA = (await apiJson('/api/masters/companies', { method: 'POST', token: shopA.token, firmId: shopA.firmId, body: { name: 'BulkCompA' } })).json.company;
  const brandA = (await apiJson('/api/masters/brands', { method: 'POST', token: shopA.token, firmId: shopA.firmId, body: { name: 'BulkBrandA', company_id: compA.id } })).json.brand;
  const modRes = await apiJson('/api/masters/models', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: {
      company_id: compA.id,
      brand_id: brandA.id,
      category_id: catA.id,
      name: 'BulkModelA',
      size: '26T',
      color: 'Black',
    },
  });
  const modA = modRes.json.model;
  const varA =
    modRes.json.variant ||
    (
      await apiJson('/api/masters/variants', {
        method: 'POST',
        token: shopA.token,
        firmId: shopA.firmId,
        body: {
          model_id: modA.id,
          size: '26T',
          color: 'Black',
          mrp: 10000,
          default_selling_price: 9000,
        },
      })
    ).json.variant;
  const attrA = (await apiJson('/api/masters/attributes', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { attribute_type: 'COLOUR', value: 'BulkNeonTest' },
  })).json.attribute;

  // Invalid inputs -> 400
  assert.equal((await apiJson('/api/masters/bulk-deactivate', { method: 'POST', token: shopA.token, body: { entity_type: 'invalid', ids: [catA.id] } })).status, 400);
  assert.equal((await apiJson('/api/masters/bulk-deactivate', { method: 'POST', token: shopA.token, body: { entity_type: 'categories', ids: [] } })).status, 400);

  // Try deactivating Shop A cat + Shop B cat + invalid UUID from Shop A token
  const deactCat = await apiJson('/api/masters/bulk-deactivate', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { entity_type: 'categories', ids: [catA.id, catB.id, 'not-a-uuid'] },
  });
  assert.equal(deactCat.status, 200);
  assert.equal(deactCat.json.updated, 1);
  assert.equal(deactCat.json.deactivated, 1);
  assert.equal(deactCat.json.skipped, 2);

  // Confirm soft-delete only (rows still exist!)
  const dbCatA = (await pool.query('SELECT is_active FROM categories WHERE id = $1', [catA.id])).rows[0];
  const dbCatB = (await pool.query('SELECT is_active FROM categories WHERE id = $1', [catB.id])).rows[0];
  assert.equal(dbCatA.is_active, false);
  assert.equal(dbCatB.is_active, true);

  // Bulk deactivate remaining 5 entity types
  for (const [entityType, id, table] of [
    ['companies', compA.id, 'companies'],
    ['brands', brandA.id, 'brands'],
    ['models', modA.id, 'cycle_models'],
    ['variants', varA.id, 'cycle_variants'],
    ['attributes', attrA.id, 'master_attributes'],
  ]) {
    const r = await apiJson('/api/masters/bulk-deactivate', {
      method: 'POST',
      token: shopA.token,
      firmId: shopA.firmId,
      body: { entity_type: entityType, ids: [id] },
    });
    assert.equal(r.status, 200, `${entityType} bulk deactivate should succeed`);
    assert.equal(r.json.deactivated, 1);
    const row = (await pool.query(`SELECT is_active FROM ${table} WHERE id = $1`, [id])).rows[0];
    assert.ok(row, `${table} row must still exist (no hard delete)`);
    assert.equal(row.is_active, false);
  }

  // Restore category via POST /api/masters/bulk-activate
  const restore = await apiJson('/api/masters/bulk-activate', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { entity_type: 'categories', ids: [catA.id, catB.id] },
  });
  assert.equal(restore.status, 200);
  assert.equal(restore.json.updated, 1);
  assert.equal(restore.json.restored, 1);
  assert.equal(restore.json.skipped, 1);
  assert.equal((await pool.query('SELECT is_active FROM categories WHERE id = $1', [catA.id])).rows[0].is_active, true);

  // Unified POST /api/masters/bulk-status requires boolean is_active
  assert.equal((await apiJson('/api/masters/bulk-status', { method: 'POST', token: shopA.token, firmId: shopA.firmId, body: { entity_type: 'categories', ids: [catA.id] } })).status, 400);
  const statusOff = await apiJson('/api/masters/bulk-status', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { entity_type: 'categories', ids: [catA.id], is_active: false },
  });
  assert.equal(statusOff.status, 200);
  assert.equal(statusOff.json.updated, 1);
  const statusOn = await apiJson('/api/masters/bulk-status', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { entity_type: 'categories', ids: [catA.id], is_active: true },
  });
  assert.equal(statusOn.status, 200);
  assert.equal(statusOn.json.updated, 1);
  assert.equal((await pool.query('SELECT is_active FROM categories WHERE id = $1', [catA.id])).rows[0].is_active, true);

  // Scoped dry_run & explicit cascade_children (off by default) strictly within shop_id
  const dryNoCascade = await apiJson('/api/masters/bulk-activate', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { scope: 'COMPANY', scope_id: compA.id, cascade_children: false, dry_run: true },
  });
  assert.equal(dryNoCascade.status, 200);
  assert.equal(dryNoCascade.json.dry_run, true);
  assert.equal(dryNoCascade.json.affected_counts.companies, 1);
  assert.equal(dryNoCascade.json.affected_counts.brands, 0);
  assert.equal(dryNoCascade.json.affected_counts.models, 0);
  assert.equal(dryNoCascade.json.affected_counts.variants, 0);
  // Confirm dry_run did NOT mutate
  assert.equal((await pool.query('SELECT is_active FROM companies WHERE id = $1', [compA.id])).rows[0].is_active, false);

  const dryCascade = await apiJson('/api/masters/bulk-activate', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { scope: 'COMPANY', scope_id: compA.id, cascade_children: true, dry_run: true },
  });
  assert.equal(dryCascade.status, 200);
  assert.equal(dryCascade.json.affected_counts.companies, 1);
  assert.equal(dryCascade.json.affected_counts.brands, 1);
  assert.equal(dryCascade.json.affected_counts.models, 1);
  assert.equal(dryCascade.json.affected_counts.variants, 1);
  assert.equal(dryCascade.json.updated, 4);

  const applyCascade = await apiJson('/api/masters/bulk-activate', {
    method: 'POST',
    token: shopA.token,
    firmId: shopA.firmId,
    body: { scope: 'COMPANY', scope_id: compA.id, cascade_children: true },
  });
  assert.equal(applyCascade.status, 200);
  assert.equal(applyCascade.json.updated, 4);
  assert.equal((await pool.query('SELECT is_active FROM cycle_variants WHERE id = $1', [varA.id])).rows[0].is_active, true);

  // GET /api/masters/attributes must NOT auto-reseed default rows after deactivation
  const attrListRes = await apiJson('/api/masters/attributes', { token: shopA.token, firmId: shopA.firmId });
  assert.equal(attrListRes.status, 200);
  assert.equal(attrListRes.json.attributes.length, 1, 'GET /api/masters/attributes must not auto-repopulate defaults');
  assert.equal(attrListRes.json.attributes[0].is_active, false);
});

test('Trinity Cycles Excel import parses Pargaon WH & Ludhiana WH, refreshes without duplicates, and isolates shops', async () => {
  const shopA = await seedShop('TRN-A');
  const shopB = await seedShop('TRN-B');

  const buf1 = await buildTrinityWorkbook({ bdp1: 5200, mrp1: 8999, bdp2: 9100, mrp2: 14999 });

  // 1) Validate preview
  const valRes = await uploadExcel('/api/masters/trinity-import/validate', {
    token: shopA.token,
    firmId: shopA.firmId,
    buffer: buf1,
  });
  assert.equal(valRes.status, 200);
  assert.deepEqual(valRes.json.sheets_scanned.sort(), ['Ludhiana WH', 'Pargaon WH']);
  assert.equal(valRes.json.counts.created, 3);
  assert.equal(valRes.json.counts.updated, 0);
  assert.equal(valRes.json.counts.skipped, 1);
  assert.equal(valRes.json.counts.errors, 0);

  // 2) First import
  const imp1 = await uploadExcel('/api/masters/trinity-import', {
    token: shopA.token,
    firmId: shopA.firmId,
    buffer: buf1,
  });
  assert.equal(imp1.status, 201);
  assert.equal(imp1.json.company, 'Trinity Cycles');
  assert.equal(imp1.json.counts.created, 3);
  assert.equal(imp1.json.counts.updated, 0);
  assert.equal(imp1.json.counts.skipped, 1);
  assert.equal(imp1.json.counts.errors, 0);

  // Verify Company = Trinity Cycles and BDP/MRP mapped
  const varsA = await apiJson('/api/masters/variants', { token: shopA.token, firmId: shopA.firmId });
  assert.equal(varsA.status, 200);
  assert.equal(varsA.json.variants.length, 3);
  const dbl = varsA.json.variants.find((v) => v.sku_code === 'TRN-DBL-14-GS');
  assert.ok(dbl);
  assert.equal(dbl.company_name, 'Trinity Cycles');
  assert.equal(Number(dbl.mrp), 8999);
  assert.equal(Number(dbl.bdp), 5200);
  assert.equal(Number(dbl.purchase_rate), 5200);

  // 3) 15-day re-upload with updated pricing -> 0 created, 3 updated, no duplicates
  const buf2 = await buildTrinityWorkbook({ bdp1: 5450, mrp1: 9299, bdp2: 9300, mrp2: 15299 });
  const imp2 = await uploadExcel('/api/masters/trinity-import', {
    token: shopA.token,
    firmId: shopA.firmId,
    buffer: buf2,
  });
  assert.equal(imp2.status, 201);
  assert.equal(imp2.json.counts.created, 0);
  assert.equal(imp2.json.counts.updated, 3);
  assert.equal(imp2.json.counts.skipped, 1);
  assert.equal(imp2.json.counts.errors, 0);

  const varsA2 = await apiJson('/api/masters/variants', { token: shopA.token, firmId: shopA.firmId });
  assert.equal(varsA2.json.variants.length, 3);
  const dbl2 = varsA2.json.variants.find((v) => v.sku_code === 'TRN-DBL-14-GS');
  assert.equal(Number(dbl2.mrp), 9299);
  assert.equal(Number(dbl2.bdp), 5450);

  // 4) Shop B isolation: 0 variants
  const varsB = await apiJson('/api/masters/variants', { token: shopB.token, firmId: shopB.firmId });
  assert.equal(varsB.status, 200);
  assert.equal(varsB.json.variants.length, 0);
});
