const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const { requireOwner } = require('../src/middleware/roleGuard');
const { JWT_SECRET } = require('../src/utils/jwtConfig');

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test('requireOwner returns 403 Forbidden for EMPLOYEE and allows OWNER', () => {
  const empReq = { user: { role: 'EMPLOYEE', shop_id: '00000000-0000-0000-0000-000000000001' } };
  const empRes = mockRes();
  let nextCalled = false;
  requireOwner(empReq, empRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(empRes.statusCode, 403);
  assert.equal(empRes.body.code, 'OWNER_ONLY');

  const ownerReq = { user: { role: 'OWNER', shop_id: '00000000-0000-0000-0000-000000000001' } };
  const ownerRes = mockRes();
  requireOwner(ownerReq, ownerRes, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
});

test('syncPush enforces idempotency (client_tx_id), FOR UPDATE double-sell conflict, and EMPLOYEE 403 on PURCHASE', async () => {
  const pool = require('../src/db/pool');
  const salesService = require('../src/services/sales.service');
  const mobileController = require('../src/controllers/mobile.controller');

  const seenTx = new Set();
  const soldFrames = new Set(['FR-ALREADY-SOLD']);
  const insertedConflicts = [];
  let createInvoiceCalls = 0;

  const origConnect = pool.connect;
  const origCreateInvoice = salesService.createSalesInvoice;

  pool.connect = async () => ({
    async query(sql, params = []) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) {
        return { rows: [] };
      }
      if (s.includes('FROM mobile_tx_idempotency')) {
        const txId = params[1];
        if (seenTx.has(txId)) {
          return {
            rows: [
              {
                status: 'APPLIED',
                server_entity_id: '11111111-1111-1111-1111-111111111111',
                server_ref_no: 'INV-0001',
                response_json: { invoice: { invoice_no: 'INV-0001' } },
              },
            ],
          };
        }
        return { rows: [] };
      }
      if (s.includes('FROM cycle_units') && s.includes('FOR UPDATE')) {
        const frame = params[2];
        if (soldFrames.has(frame)) {
          return { rows: [{ id: '22222222-2222-2222-2222-222222222222', frame_number: frame, status: 'SOLD' }] };
        }
        return { rows: [{ id: '33333333-3333-3333-3333-333333333333', frame_number: frame, status: 'AVAILABLE' }] };
      }
      if (s.includes('INSERT INTO mobile_conflicts')) {
        insertedConflicts.push({ frame: params[4], reason: params[6] });
        return { rows: [] };
      }
      if (s.includes('INSERT INTO mobile_tx_idempotency')) {
        seenTx.add(params[2]);
        return { rows: [] };
      }
      return { rows: [] };
    },
    release() {},
  });

  salesService.createSalesInvoice = async () => {
    createInvoiceCalls += 1;
    return { invoice: { id: '11111111-1111-1111-1111-111111111111', invoice_no: 'INV-0001' } };
  };

  try {
    const req = {
      user: {
        shop_id: '00000000-0000-0000-0000-000000000001',
        user_id: '00000000-0000-0000-0000-000000000002',
        firm_id: '00000000-0000-0000-0000-000000000003',
        role: 'EMPLOYEE',
      },
      headers: {},
      body: {
        items: [
          {
            client_tx_id: 'tx-sale-1',
            tx_type: 'SALE',
            local_ref_no: 'DRAFT-101',
            payload: { items: [{ frame_number: 'FR-OK-1' }] },
          },
          {
            client_tx_id: 'tx-sale-1',
            tx_type: 'SALE',
            local_ref_no: 'DRAFT-101',
            payload: { items: [{ frame_number: 'FR-OK-1' }] },
          },
          {
            client_tx_id: 'tx-sale-conflict',
            tx_type: 'SALE',
            local_ref_no: 'DRAFT-102',
            payload: { items: [{ frame_number: 'FR-ALREADY-SOLD' }] },
          },
          {
            client_tx_id: 'tx-emp-pur',
            tx_type: 'PURCHASE',
            local_ref_no: 'DRAFT-PUR-1',
            payload: {},
          },
        ],
      },
    };
    const res = mockRes();
    await mobileController.syncPush(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.results.length, 4);
    assert.equal(res.body.results[0].status, 'APPLIED');
    assert.equal(res.body.results[0].server_ref_no, 'INV-0001');
    assert.equal(res.body.results[1].idempotent_replay, true);
    assert.equal(createInvoiceCalls, 1);

    assert.equal(res.body.results[2].status, 'CONFLICT');
    assert.equal(insertedConflicts.length, 1);
    assert.equal(insertedConflicts[0].frame, 'FR-ALREADY-SOLD');

    assert.equal(res.body.results[3].status, 'FAILED');
    assert.equal(res.body.results[3].code, 'OWNER_ONLY');
  } finally {
    pool.connect = origConnect;
    salesService.createSalesInvoice = origCreateInvoice;
  }
});

test('getUnitByFrame masks cost/profit/supplier for EMPLOYEE and exposes for OWNER', async () => {
  const pool = require('../src/db/pool');
  const stockController = require('../src/controllers/stock.controller');
  const origConnect = pool.connect;

  pool.connect = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) {
        return { rows: [] };
      }
      if (s.includes('FROM users u')) {
        return { rows: [{ permissions_json: {} }] };
      }
      if (s.includes('FROM cycle_units cu')) {
        return {
          rows: [
            {
              id: 'unit-1',
              frame_number: 'FR-9001',
              status: 'AVAILABLE',
              selling_price: 12000,
              mrp: 13500,
              purchase_price: 8500,
              landing_cost: 9000,
              supplier_id: 'sup-1',
              supplier_name: 'Hero Cycles Ltd',
              battery_no: 'BAT-1',
              charger_no: 'CHG-1',
              motor_no: 'MOT-1',
            },
          ],
        };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    const empReq = {
      user: { shop_id: '00000000-0000-0000-0000-000000000001', user_id: 'u-emp', role: 'EMPLOYEE' },
      params: { frameNo: 'CYC:FR-9001' },
    };
    const empRes = mockRes();
    await stockController.getUnitByFrame(empReq, empRes);
    assert.equal(empRes.statusCode, 200);
    assert.equal(empRes.body.can_view_cost, false);
    assert.equal(empRes.body.unit.purchase_price, undefined);
    assert.equal(empRes.body.unit.landing_cost, undefined);
    assert.equal(empRes.body.unit.supplier_name, undefined);
    assert.equal(empRes.body.unit.battery_no, 'BAT-1');

    const ownerReq = {
      user: { shop_id: '00000000-0000-0000-0000-000000000001', user_id: 'u-own', role: 'OWNER' },
      params: { frameNo: 'CYC:FR-9001' },
    };
    const ownerRes = mockRes();
    await stockController.getUnitByFrame(ownerReq, ownerRes);
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.body.can_view_cost, true);
    assert.equal(ownerRes.body.unit.purchase_price, 8500);
    assert.equal(ownerRes.body.unit.landing_cost, 9000);
    assert.equal(ownerRes.body.unit.profit, 3000);
  } finally {
    pool.connect = origConnect;
  }
});

test('generateRolePairingQr requires valid Owner password and issues role-scoped QR tokens', async () => {
  const bcrypt = require('bcryptjs');
  const pool = require('../src/db/pool');
  const mobileController = require('../src/controllers/mobile.controller');
  const origConnect = pool.connect;
  const ownerHash = await bcrypt.hash('SecretPass123', 4);

  pool.connect = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) return { rows: [] };
      if (s.includes('FROM users')) return { rows: [{ id: 'u-owner', password_hash: ownerHash }] };
      if (s.includes('FROM shops')) return { rows: [{ id: '00000000-0000-0000-0000-000000000001', shop_code: 'CYC-001', shop_name: 'Pawar Cycles' }] };
      if (s.includes('FROM shop_settings')) return { rows: [{ offline_sync_config_json: { mobile_vps_url: 'https://api.pawarcycles.in' } }] };
      return { rows: [] };
    },
    release() {},
  });

  try {
    const badRes = mockRes();
    await mobileController.generateRolePairingQr(
      { user: { shop_id: '00000000-0000-0000-0000-000000000001', user_id: 'u-owner', role: 'OWNER' }, body: { owner_password: 'WrongPassword', role_scope: 'EMPLOYEE' } },
      badRes
    );
    assert.equal(badRes.statusCode, 401);

    const okRes = mockRes();
    await mobileController.generateRolePairingQr(
      { user: { shop_id: '00000000-0000-0000-0000-000000000001', user_id: 'u-owner', role: 'OWNER' }, body: { owner_password: 'SecretPass123', role_scope: 'EMPLOYEE' } },
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.role_scope, 'EMPLOYEE');
    assert.equal(okRes.body.qr_payload.roleScope, 'EMPLOYEE');
    assert.equal(okRes.body.pairing_token.split('.').length, 3);
  } finally {
    pool.connect = origConnect;
  }
});

test('pairingLogin exchanges EMPLOYEE QR token for EMPLOYEE JWT without escalating to OWNER', async () => {
  const jwt = require('jsonwebtoken');
  const pool = require('../src/db/pool');
  const { JWT_SECRET } = require('../src/utils/jwtConfig');
  const mobileController = require('../src/controllers/mobile.controller');
  const origConnect = pool.connect;

  pool.connect = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) return { rows: [] };
      if (s.includes('FROM shops')) {
        return { rows: [{ id: '00000000-0000-0000-0000-000000000001', code: 'CYC-001', name: 'Pawar Cycles', status: 'ACTIVE', owner_id: 'own-1', license_status: 'ACTIVE', max_devices: 5 }] };
      }
      if (s.includes('FROM users')) {
        return { rows: [{ id: 'u-staff-1', full_name: 'Staff One', username: 'staff1', email: 'staff@example.com', phone: '9876543210', role_name: 'STAFF' }] };
      }
      if (s.includes('FROM firms')) {
        return { rows: [{ id: 'firm-1', legal_name: 'Pawar Cycles' }] };
      }
      if (s.includes('COUNT(*)::int AS cnt FROM user_devices')) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    const pairingTok = jwt.sign(
      { purpose: 'MOBILE_PAIRING', shop_id: '00000000-0000-0000-0000-000000000001', role_scope: 'EMPLOYEE' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
    const res = mockRes();
    await mobileController.pairingLogin(
      { body: { pairing_token: pairingTok, deviceName: 'Test Phone' }, headers: {}, ip: '192.168.59.22' },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.role, 'EMPLOYEE');
    const verified = jwt.verify(res.body.token, JWT_SECRET);
    assert.equal(verified.role, 'EMPLOYEE');
    assert.equal(verified.user_id, 'u-staff-1');
  } finally {
    pool.connect = origConnect;
  }
});

test('JWT signing preserves role claim', () => {
  const token = jwt.sign({ user_id: 'u1', shop_id: '00000000-0000-0000-0000-000000000001', role: 'EMPLOYEE' }, JWT_SECRET);
  const decoded = jwt.verify(token, JWT_SECRET);
  assert.equal(decoded.role, 'EMPLOYEE');
});

test('syncPush rejects EMPLOYEE >10% discount and strips client gst_rate/hsn_code/owner_override_approved', async () => {
  const pool = require('../src/db/pool');
  const salesService = require('../src/services/sales.service');
  const mobileController = require('../src/controllers/mobile.controller');

  const origConnect = pool.connect;
  const origCreateInvoice = salesService.createSalesInvoice;
  const capturedPayloads = [];

  pool.connect = async () => ({
    async query(sql, params = []) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) {
        return { rows: [] };
      }
      if (s.includes('FROM cycle_units') && s.includes('FOR UPDATE')) {
        return { rows: [{ id: '33333333-3333-3333-3333-333333333333', frame_number: params[2], status: 'AVAILABLE' }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  salesService.createSalesInvoice = async ({ payload }) => {
    capturedPayloads.push(payload);
    return { invoice: { id: '44444444-4444-4444-4444-444444444444', invoice_no: 'RET/26-27/0002' } };
  };

  try {
    const req = {
      user: {
        shop_id: '00000000-0000-0000-0000-000000000001',
        user_id: '00000000-0000-0000-0000-000000000002',
        firm_id: '00000000-0000-0000-0000-000000000003',
        role: 'EMPLOYEE',
      },
      headers: {},
      body: {
        items: [
          {
            client_tx_id: 'tx-emp-high-disc',
            tx_type: 'SALE',
            payload: {
              discount_type: 'PERCENT',
              discount_value: 15,
              items: [{ frame_number: 'FR-OK-10', selling_price: 10000 }],
            },
          },
          {
            client_tx_id: 'tx-emp-flat-high-disc',
            tx_type: 'SALE',
            payload: {
              discount_type: 'FLAT',
              discount_value: 2000,
              items: [{ frame_number: 'FR-OK-11', selling_price: 10000 }],
            },
          },
          {
            client_tx_id: 'tx-emp-tax-tamper',
            tx_type: 'SALE',
            payload: {
              owner_override_approved: true,
              discount_type: 'PERCENT',
              discount_value: 5,
              items: [
                {
                  frame_number: 'FR-OK-12',
                  selling_price: 10000,
                  gst_rate: 0,
                  hsn_code: '99999999',
                },
              ],
            },
          },
        ],
      },
    };

    const res = mockRes();
    await mobileController.syncPush(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.results[0].status, 'FAILED');
    assert.equal(res.body.results[0].code, 'DISCOUNT_CAP_EXCEEDED');
    assert.equal(res.body.results[1].status, 'FAILED');
    assert.equal(res.body.results[1].code, 'DISCOUNT_CAP_EXCEEDED');
    assert.equal(res.body.results[2].status, 'APPLIED');

    assert.equal(capturedPayloads.length, 1);
    assert.equal(capturedPayloads[0].owner_override_approved, undefined);
    assert.equal(capturedPayloads[0].items[0].gst_rate, undefined);
    assert.equal(capturedPayloads[0].items[0].hsn_code, undefined);
  } finally {
    pool.connect = origConnect;
    salesService.createSalesInvoice = origCreateInvoice;
  }
});

test('getPairingInfo returns LAN URLs, pairing token, mobile_vps_url and QR payload matching mobile app', async () => {
  const pool = require('../src/db/pool');
  const mobileController = require('../src/controllers/mobile.controller');
  const origConnect = pool.connect;

  pool.connect = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) {
        return { rows: [] };
      }
      if (s.includes('FROM shops')) {
        return { rows: [{ id: '00000000-0000-0000-0000-000000000001', shop_code: 'CYC-001', shop_name: 'Pawar Cycles' }] };
      }
      if (s.includes('FROM shop_settings')) {
        return { rows: [{ offline_sync_config_json: { mobile_vps_url: 'https://api.pawarcycles.in' } }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    const req = {
      user: { shop_id: '00000000-0000-0000-0000-000000000001', role: 'OWNER' },
    };
    const res = mockRes();
    await mobileController.getPairingInfo(req, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.shop_code, 'CYC-001');
    assert.equal(res.body.mobile_vps_url, 'https://api.pawarcycles.in');
    assert.ok(res.body.primary_lan_url.startsWith('http://'));
    assert.ok(res.body.pairing_token.length >= 16);
    assert.equal(res.body.qr_payload.mode, 'LAN');
    assert.equal(res.body.qr_payload.url, res.body.primary_lan_url);
    assert.equal(res.body.qr_payload.vpsUrl, 'https://api.pawarcycles.in');
    assert.equal(res.body.qr_payload.token, res.body.pairing_token);
  } finally {
    pool.connect = origConnect;
  }
});

test('generateRolePairingQr requires valid Owner password and issues role-scoped QR tokens', async () => {
  const bcrypt = require('bcryptjs');
  const pool = require('../src/db/pool');
  const mobileController = require('../src/controllers/mobile.controller');
  const origConnect = pool.connect;
  const ownerHash = await bcrypt.hash('SecretPass123', 4);

  pool.connect = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) return { rows: [] };
      if (s.includes('FROM users')) return { rows: [{ id: 'u-owner', password_hash: ownerHash }] };
      if (s.includes('FROM shops')) return { rows: [{ id: '00000000-0000-0000-0000-000000000001', shop_code: 'CYC-001', shop_name: 'Pawar Cycles' }] };
      if (s.includes('FROM shop_settings')) return { rows: [{ offline_sync_config_json: { mobile_vps_url: 'https://api.pawarcycles.in' } }] };
      return { rows: [] };
    },
    release() {},
  });

  try {
    const badRes = mockRes();
    await mobileController.generateRolePairingQr(
      { user: { shop_id: '00000000-0000-0000-0000-000000000001', user_id: 'u-owner', role: 'OWNER' }, body: { owner_password: 'WrongPassword', role_scope: 'EMPLOYEE' } },
      badRes
    );
    assert.equal(badRes.statusCode, 401);

    const okRes = mockRes();
    await mobileController.generateRolePairingQr(
      { user: { shop_id: '00000000-0000-0000-0000-000000000001', user_id: 'u-owner', role: 'OWNER' }, body: { owner_password: 'SecretPass123', role_scope: 'EMPLOYEE' } },
      okRes
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body.role_scope, 'EMPLOYEE');
    assert.equal(okRes.body.qr_payload.roleScope, 'EMPLOYEE');
    assert.equal(okRes.body.pairing_token.split('.').length, 3);
  } finally {
    pool.connect = origConnect;
  }
});

test('pairingLogin exchanges EMPLOYEE QR token for EMPLOYEE JWT without escalating to OWNER', async () => {
  const jwt = require('jsonwebtoken');
  const pool = require('../src/db/pool');
  const { JWT_SECRET } = require('../src/utils/jwtConfig');
  const mobileController = require('../src/controllers/mobile.controller');
  const origConnect = pool.connect;

  pool.connect = async () => ({
    async query(sql) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) return { rows: [] };
      if (s.includes('FROM shops')) {
        return { rows: [{ id: '00000000-0000-0000-0000-000000000001', code: 'CYC-001', name: 'Pawar Cycles', status: 'ACTIVE', owner_id: 'own-1', license_status: 'ACTIVE', max_devices: 5 }] };
      }
      if (s.includes('FROM users')) {
        return { rows: [{ id: 'u-staff-1', full_name: 'Staff One', username: 'staff1', email: 'staff@example.com', phone: '9876543210', role_name: 'STAFF' }] };
      }
      if (s.includes('FROM firms')) {
        return { rows: [{ id: 'firm-1', legal_name: 'Pawar Cycles' }] };
      }
      if (s.includes('COUNT(*)::int AS cnt FROM user_devices')) {
        return { rows: [{ cnt: 0 }] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    const pairingTok = jwt.sign(
      { purpose: 'MOBILE_PAIRING', shop_id: '00000000-0000-0000-0000-000000000001', role_scope: 'EMPLOYEE' },
      JWT_SECRET,
      { expiresIn: '1h' }
    );
    const res = mockRes();
    await mobileController.pairingLogin(
      { body: { pairing_token: pairingTok, deviceName: 'Test Phone' }, headers: {}, ip: '192.168.59.22' },
      res
    );
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.role, 'EMPLOYEE');
    const verified = jwt.verify(res.body.token, JWT_SECRET);
    assert.equal(verified.role, 'EMPLOYEE');
    assert.equal(verified.user_id, 'u-staff-1');
  } finally {
    pool.connect = origConnect;
  }
});

test('authenticateJwt immediately rejects revoked or missing mobile device_id with 401 DEVICE_REVOKED and leaves desktop JWT untouched', async () => {
  const pool = require('../src/db/pool');
  const { authenticateJwt } = require('../src/middleware/authRls');
  const origConnect = pool.connect;
  const shopId = '00000000-0000-0000-0000-000000000001';
  const activeDevId = '11111111-1111-4111-8111-111111111111';
  const revokedDevId = '22222222-2222-4222-8222-222222222222';
  const missingDevId = '33333333-3333-4333-8333-333333333333';

  pool.connect = async () => ({
    async query(sql, params = []) {
      const s = String(sql);
      if (s === 'BEGIN' || s === 'COMMIT' || s === 'ROLLBACK' || s.includes('set_config')) return { rows: [] };
      if (s.includes('FROM user_devices') && s.includes('is_active')) {
        if (params[1] === activeDevId) return { rows: [{ is_active: true }] };
        if (params[1] === revokedDevId) return { rows: [{ is_active: false }] };
        return { rows: [] };
      }
      return { rows: [] };
    },
    release() {},
  });

  try {
    // 1. Desktop JWT without device_id passes straight through
    const desktopTok = jwt.sign({ user_id: 'u-desk', shop_id: shopId, role: 'OWNER' }, JWT_SECRET);
    const deskRes = mockRes();
    let deskNext = false;
    await authenticateJwt({ headers: { authorization: `Bearer ${desktopTok}` } }, deskRes, () => { deskNext = true; });
    assert.equal(deskNext, true);

    // 2. Active mobile device_id JWT passes
    const activeTok = jwt.sign({ user_id: 'u-mob', shop_id: shopId, role: 'EMPLOYEE', device_id: activeDevId }, JWT_SECRET);
    const actRes = mockRes();
    let actNext = false;
    await authenticateJwt({ headers: { authorization: `Bearer ${activeTok}` } }, actRes, () => { actNext = true; });
    assert.equal(actNext, true);
    assert.equal(actRes.statusCode, 200);

    // 3. Revoked mobile device_id JWT returns 401 DEVICE_REVOKED
    const revTok = jwt.sign({ user_id: 'u-mob', shop_id: shopId, role: 'EMPLOYEE', device_id: revokedDevId }, JWT_SECRET);
    const revRes = mockRes();
    let revNext = false;
    await authenticateJwt({ headers: { authorization: `Bearer ${revTok}` } }, revRes, () => { revNext = true; });
    assert.equal(revNext, false);
    assert.equal(revRes.statusCode, 401);
    assert.equal(revRes.body.code, 'DEVICE_REVOKED');

    // 4. Missing mobile device_id row returns 401 DEVICE_REVOKED
    const missTok = jwt.sign({ user_id: 'u-mob', shop_id: shopId, role: 'OWNER', device_id: missingDevId }, JWT_SECRET);
    const missRes = mockRes();
    let missNext = false;
    await authenticateJwt({ headers: { authorization: `Bearer ${missTok}` } }, missRes, () => { missNext = true; });
    assert.equal(missNext, false);
    assert.equal(missRes.statusCode, 401);
    assert.equal(missRes.body.code, 'DEVICE_REVOKED');

    // 5. Malformed non-UUID device_id returns 401 DEVICE_REVOKED
    const badTok = jwt.sign({ user_id: 'u-mob', shop_id: shopId, role: 'OWNER', device_id: 'not-a-uuid' }, JWT_SECRET);
    const badRes = mockRes();
    let badNext = false;
    await authenticateJwt({ headers: { authorization: `Bearer ${badTok}` } }, badRes, () => { badNext = true; });
    assert.equal(badNext, false);
    assert.equal(badRes.statusCode, 401);
    assert.equal(badRes.body.code, 'DEVICE_REVOKED');
  } finally {
    pool.connect = origConnect;
  }
});
