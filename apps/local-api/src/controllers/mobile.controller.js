const crypto = require('crypto');
const os = require('os');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { JWT_SECRET } = require('../utils/jwtConfig');
const salesService = require('../services/sales.service');
const purchasesService = require('../services/purchases.service');
const ledgerService = require('../services/ledger.service');
const { UUID_REGEX } = require('../utils/schemaHelpers');

const AVAILABLE_STATUSES = new Set(['AVAILABLE', 'IN_STOCK']);

function isOwnerUser(user) {
  return String(user?.role || '').toUpperCase() === 'OWNER';
}

function maskUnitForEmployee(unit) {
  const {
    purchase_price,
    gst_amount,
    transport_cost,
    fitting_cost,
    lock_bell_cost,
    accessories_cost,
    landing_cost,
    supplier_id,
    supplier_name,
    ...rest
  } = unit;
  return rest;
}

function getLanIpv4Addresses() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!Array.isArray(addrs)) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal && addr.address) {
        candidates.push({ interface: name, ip: addr.address });
      }
    }
  }
  // Prefer 192.168.x.x, then 10.x.x.x, then 172.16-31.x.x, then others
  const score = (ip) => {
    if (ip.startsWith('192.168.')) return 0;
    if (ip.startsWith('10.')) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };
  candidates.sort((a, b) => score(a.ip) - score(b.ip));
  return candidates;
}

function resolveMobileVpsUrl(savedUrl) {
  const explicit = String(savedUrl || '').trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  const envDefault = String(
    process.env.MOBILE_VPS_URL || process.env.CLOUD_SYNC_URL || 'http://140.245.24.81'
  ).trim();
  return envDefault.replace(/\/api\/?$/i, '').replace(/\/+$/, '');
}

async function getPairingInfo(req, res) {
  const { shop_id: shopId } = req.user;
  const port = Number(process.env.PORT) || 5000;
  try {
    const shopMeta = await withShopRls(shopId, async (client) => {
      const sRes = await client.query(
        `SELECT id, code AS shop_code, name AS shop_name FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      );
      const ssRes = await client.query(
        `SELECT offline_sync_config_json FROM shop_settings WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      return {
        shop: sRes.rows[0] || { id: shopId, shop_code: '', shop_name: 'CyclePro Shop' },
        mobile_vps_url: resolveMobileVpsUrl(ssRes.rows[0]?.offline_sync_config_json?.mobile_vps_url),
      };
    });

    const interfaces = getLanIpv4Addresses();
    const lanIps = interfaces.map((i) => i.ip);
    const lanUrls = lanIps.map((ip) => `http://${ip}:${port}`);
    const primaryLanUrl = lanUrls[0] || `http://127.0.0.1:${port}`;
    const pairingToken = crypto.createHmac('sha256', JWT_SECRET).update(String(shopId)).digest('hex').slice(0, 24);

    return res.json({
      shop_id: shopId,
      shop_code: shopMeta.shop.shop_code || '',
      shop_name: shopMeta.shop.shop_name || 'CyclePro Shop',
      port,
      interfaces,
      lan_ips: lanIps,
      lan_urls: lanUrls,
      primary_lan_url: primaryLanUrl,
      mobile_vps_url: shopMeta.mobile_vps_url,
      pairing_token: pairingToken,
      qr_payload: {
        mode: 'LAN',
        url: primaryLanUrl,
        vpsUrl: shopMeta.mobile_vps_url || '',
        token: pairingToken,
        shopId,
      },
    });
  } catch (err) {
    console.error('getPairingInfo error:', err);
    return res.status(500).json({ error: 'Failed to load mobile pairing info' });
  }
}

async function generateRolePairingQr(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const ownerPassword = String(req.body?.owner_password || '');
  const roleScope = String(req.body?.role_scope || 'OWNER').trim().toUpperCase();
  const requestedLanUrl = String(req.body?.lan_url || '').trim().replace(/\/+$/, '');
  const port = Number(process.env.PORT) || 5000;

  if (!ownerPassword.trim()) {
    return res.status(400).json({ error: 'Owner password is required to generate a pairing QR code' });
  }
  if (!['OWNER', 'EMPLOYEE'].includes(roleScope)) {
    return res.status(400).json({ error: 'role_scope must be OWNER or EMPLOYEE' });
  }

  try {
    const meta = await withShopRls(shopId, async (client) => {
      const uRes = await client.query(
        `SELECT id, password_hash FROM users WHERE shop_id = $1 AND id = $2 LIMIT 1`,
        [shopId, userId]
      );
      const sRes = await client.query(
        `SELECT id, code AS shop_code, name AS shop_name FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      );
      const ssRes = await client.query(
        `SELECT offline_sync_config_json FROM shop_settings WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const userRow = uRes.rows[0];
      if (!userRow || !userRow.password_hash) {
        const err = new Error('Owner user account not found');
        err.statusCode = 404;
        throw err;
      }
      const ok = await bcrypt.compare(ownerPassword, userRow.password_hash);
      if (!ok) {
        const err = new Error('Invalid Owner password');
        err.statusCode = 401;
        throw err;
      }
      return {
        shop: sRes.rows[0] || { id: shopId, shop_code: '', shop_name: 'CyclePro Shop' },
        mobile_vps_url: resolveMobileVpsUrl(ssRes.rows[0]?.offline_sync_config_json?.mobile_vps_url),
      };
    });

    const interfaces = getLanIpv4Addresses();
    const lanUrls = interfaces.map((i) => `http://${i.ip}:${port}`);
    const primaryLanUrl = requestedLanUrl || lanUrls[0] || `http://127.0.0.1:${port}`;
    const pairingToken = jwt.sign(
      {
        purpose: 'MOBILE_PAIRING',
        shop_id: shopId,
        role_scope: roleScope,
        issued_by: userId,
      },
      JWT_SECRET,
      { expiresIn: '24h' }
    );

    return res.json({
      ok: true,
      role_scope: roleScope,
      shop_id: shopId,
      shop_code: meta.shop.shop_code || '',
      shop_name: meta.shop.shop_name || 'CyclePro Shop',
      primary_lan_url: primaryLanUrl,
      mobile_vps_url: meta.mobile_vps_url,
      pairing_token: pairingToken,
      qr_payload: {
        mode: 'LAN',
        url: primaryLanUrl,
        vpsUrl: meta.mobile_vps_url || '',
        token: pairingToken,
        shopId,
        shopName: meta.shop.shop_name || 'CyclePro Shop',
        roleScope,
        pairedRole: roleScope,
      },
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('generateRolePairingQr error:', err);
    return res.status(500).json({ error: 'Failed to generate pairing QR' });
  }
}

async function pairingLogin(req, res) {
  const pairingToken = String(req.body?.pairing_token || req.body?.token || '').trim();
  const deviceName = String(req.body?.deviceName || 'CyclePro Mobile').slice(0, 150);
  if (!pairingToken) {
    return res.status(400).json({ error: 'pairing_token is required' });
  }

  let decoded;
  try {
    decoded = jwt.verify(pairingToken, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Pairing QR has expired or is invalid. Generate a new QR from Desktop Settings.' });
  }

  if (decoded?.purpose !== 'MOBILE_PAIRING' || !decoded?.shop_id || !['OWNER', 'EMPLOYEE'].includes(decoded?.role_scope)) {
    return res.status(401).json({ error: 'Invalid pairing QR scope' });
  }

  const shopId = decoded.shop_id;
  const roleScope = decoded.role_scope;
  const ipAddress = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  const userAgent = req.headers['user-agent'] || 'CyclePro Mobile';

  try {
    const out = await withShopRls(shopId, async (client) => {
      const sRes = await client.query(
        `SELECT s.id, s.code, s.name, s.status, s.owner_id, l.status AS license_status, COALESCE(l.max_devices, 5) AS max_devices
         FROM shops s
         LEFT JOIN LATERAL (
           SELECT status, max_devices FROM licenses WHERE shop_id = s.id ORDER BY created_at DESC LIMIT 1
         ) l ON TRUE
         WHERE s.id = $1
         LIMIT 1`,
        [shopId]
      );
      const shopRow = sRes.rows[0];
      if (!shopRow || shopRow.status === 'SUSPENDED') {
        const err = new Error('Shop is inactive or suspended');
        err.statusCode = 403;
        throw err;
      }
      if (['EXPIRED', 'REVOKED', 'SUSPENDED'].includes(String(shopRow.license_status || '').toUpperCase())) {
        const err = new Error('Shop license is expired or suspended');
        err.statusCode = 402;
        throw err;
      }

      const uRes = await client.query(
        roleScope === 'OWNER'
          ? `SELECT u.id, u.full_name, u.username, u.email, u.phone, r.name AS role_name
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE u.shop_id = $1 AND u.is_active = TRUE AND UPPER(r.name) = 'OWNER'
             ORDER BY u.created_at ASC
             LIMIT 1`
          : `SELECT u.id, u.full_name, u.username, u.email, u.phone, r.name AS role_name
             FROM users u
             JOIN roles r ON r.id = u.role_id
             WHERE u.shop_id = $1 AND u.is_active = TRUE AND UPPER(r.name) <> 'OWNER'
             ORDER BY u.created_at ASC
             LIMIT 1`,
        [shopId]
      );
      const userRow = uRes.rows[0];
      if (!userRow) {
        const err = new Error(
          roleScope === 'EMPLOYEE'
            ? 'No active Staff / Employee account exists for this shop. Create a Staff user first in Desktop → Staff & Roles.'
            : 'No active Owner account found for this shop.'
        );
        err.statusCode = 400;
        throw err;
      }

      const fRes = await client.query(
        `SELECT f.id, f.legal_name, f.gst_registration_type, f.gstin, f.state, f.state_code
         FROM shop_firm_map sfm
         JOIN firms f ON f.id = sfm.firm_id
         WHERE sfm.shop_id = $1 AND f.is_active = TRUE
         ORDER BY sfm.is_default DESC, f.created_at ASC
         LIMIT 1`,
        [shopId]
      );
      const firmRow = fRes.rows[0] || null;

      let deviceId = null;
      const existingDevRes = await client.query(
        `SELECT id FROM user_devices
         WHERE shop_id = $1 AND LOWER(COALESCE(device_name, '')) = LOWER($2)
         ORDER BY is_active DESC, last_login_at DESC
         LIMIT 1`,
        [shopId, deviceName]
      );
      if (existingDevRes.rows.length > 0) {
        deviceId = existingDevRes.rows[0].id;
        await client.query(
          `UPDATE user_devices
           SET user_id = $1, is_active = TRUE, logged_out_at = NULL, last_login_at = NOW(), ip_address = $2, user_agent = $3
           WHERE id = $4`,
          [userRow.id, ipAddress, userAgent, deviceId]
        );
      } else {
        const activeDevRes = await client.query(
          `SELECT COUNT(*)::int AS cnt
           FROM user_devices
           WHERE shop_id = $1
             AND is_active = TRUE
             AND LOWER(COALESCE(device_name, '')) NOT LIKE 'desktop%'`,
          [shopId]
        );
        if ((activeDevRes.rows[0]?.cnt || 0) >= shopRow.max_devices) {
          const err = new Error(`Device limit reached (${shopRow.max_devices} active mobile devices max). Revoke an old device first.`);
          err.statusCode = 403;
          throw err;
        }
        deviceId = crypto.randomUUID();
        await client.query(
          `INSERT INTO user_devices (id, user_id, shop_id, device_name, user_agent, ip_address, last_login_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [deviceId, userRow.id, shopId, deviceName, userAgent, ipAddress]
        );
      }

      const sessionRole = roleScope === 'OWNER' ? 'OWNER' : 'EMPLOYEE';
      const token = jwt.sign(
        {
          user_id: userRow.id,
          shop_id: shopId,
          firm_id: firmRow?.id || null,
          role: sessionRole,
          device_id: deviceId,
        },
        JWT_SECRET,
        { expiresIn: '30d' }
      );

      return {
        token,
        role: sessionRole,
        device_id: deviceId,
        user: {
          id: userRow.id,
          full_name: userRow.full_name,
          username: userRow.username,
          email: userRow.email,
          phone: userRow.phone,
          role: sessionRole,
        },
        shop: {
          id: shopRow.id,
          code: shopRow.code,
          name: shopRow.name,
        },
        firm: firmRow,
      };
    });

    return res.json(out);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('pairingLogin error:', err);
    return res.status(500).json({ error: 'Failed to authenticate pairing QR' });
  }
}

async function ping(req, res) {
  try {
    await pool.query('SELECT 1');
    return res.json({
      status: 'ok',
      service: 'cyclepro-local-api',
      mobile_api: 'v1',
      db: 'connected',
      server_time: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({
      status: 'degraded',
      service: 'cyclepro-local-api',
      db: 'disconnected',
      error: err.message,
    });
  }
}

async function listDevices(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const owner = isOwnerUser(req.user);

  try {
    const devices = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT ud.id, ud.user_id, ud.device_name, ud.user_agent, ud.ip_address,
                ud.is_active, COALESCE(ud.approval_status, 'APPROVED') AS approval_status,
                ud.approved_at, ud.last_login_at, ud.logged_out_at, ud.created_at,
                u.full_name AS user_name, u.phone AS user_phone, u.profile_photo_url,
                COALESCE(u.discount_limit_type, 'PERCENT') AS discount_limit_type,
                COALESCE(u.discount_limit_value, 10)::numeric AS discount_limit_value,
                r.name AS role_name
         FROM user_devices ud
         JOIN users u ON u.id = ud.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE ud.shop_id = $1
           AND ($2::boolean OR ud.user_id = $3)
         ORDER BY CASE WHEN COALESCE(ud.approval_status, 'APPROVED') = 'PENDING' THEN 0 WHEN ud.is_active THEN 1 ELSE 2 END,
                  ud.last_login_at DESC`,
        [shopId, owner, userId]
      );
      return r.rows;
    });
    return res.json({ devices });
  } catch (err) {
    console.error('listDevices error:', err);
    return res.status(500).json({ error: 'Failed to load devices' });
  }
}

async function getRecentMobileBills(req, res) {
  const { shop_id: shopId, firm_id: firmId = null } = req.user;
  const sinceRaw = String(req.query.since || '').trim();
  const sinceIso = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw).toISOString() : null;

  try {
    const bills = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT si.id,
                mti.client_tx_id,
                si.invoice_no,
                si.grand_total,
                mti.created_at,
                COALESCE(u.full_name, 'Staff') AS staff_name,
                COALESCE(
                  NULLIF((
                    SELECT STRING_AGG(
                      NULLIF(TRIM(CONCAT_WS(' ', b.name, cm.name)), ''),
                      ', '
                    )
                    FROM (
                      SELECT it.variant_id
                      FROM sales_items it
                      WHERE it.sales_invoice_id = si.id
                      LIMIT 2
                    ) sub
                    LEFT JOIN cycle_variants cv ON cv.id = sub.variant_id
                    LEFT JOIN cycle_models cm ON cm.id = cv.model_id
                    LEFT JOIN brands b ON b.id = cm.brand_id
                  ), ''),
                  NULLIF((
                    SELECT STRING_AGG(COALESCE(elem->>'name', elem->>'part_name', 'Spare Part'), ', ')
                    FROM (
                      SELECT elem
                      FROM jsonb_array_elements(
                        CASE
                          WHEN jsonb_typeof(si.custom_field_values->'spare_part_items') = 'array'
                            THEN si.custom_field_values->'spare_part_items'
                          ELSE '[]'::jsonb
                        END
                      ) elem
                      LIMIT 2
                    ) sp_sub
                  ), ''),
                  'Cycle / Spare Sale'
                ) AS item_summary
         FROM mobile_tx_idempotency mti
         JOIN sales_invoices si ON si.id = mti.server_entity_id AND si.shop_id = mti.shop_id
         LEFT JOIN users u ON u.id = COALESCE(si.created_by, mti.created_by)
         WHERE mti.shop_id = $1
           AND mti.tx_type = 'SALE'
           AND mti.status = 'APPLIED'
           AND COALESCE(si.status, 'ACTIVE') <> 'CANCELLED'
           AND ($2::timestamptz IS NULL OR mti.created_at > $2::timestamptz)
           AND ($3::uuid IS NULL OR si.firm_id IS NULL OR si.firm_id = $3::uuid)
         ORDER BY mti.created_at ASC
         LIMIT 20`,
        [shopId, sinceIso, firmId || null]
      );
      return r.rows;
    });
    return res.json({ bills, server_time: new Date().toISOString() });
  } catch (err) {
    console.error('getRecentMobileBills error:', err);
    return res.status(500).json({ error: 'Failed to load recent mobile bills' });
  }
}

async function getDeviceReport(req, res) {
  const { shop_id: shopId, firm_id: firmId = null } = req.user;
  const deviceId = String(req.params.deviceId || '').trim();
  const period = String(req.query.period || 'MONTH').trim().toUpperCase();
  if (!deviceId || !UUID_REGEX.test(deviceId)) {
    return res.status(400).json({ error: 'Valid deviceId UUID is required' });
  }

  let dateClause = '';
  if (period === 'TODAY') {
    dateClause = `AND (si.invoice_date AT TIME ZONE 'Asia/Kolkata')::date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date`;
  } else if (period === 'WEEK') {
    dateClause = `AND si.invoice_date >= NOW() - INTERVAL '7 days'`;
  } else if (period === 'MONTH') {
    dateClause = `AND date_trunc('month', si.invoice_date AT TIME ZONE 'Asia/Kolkata') = date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata')`;
  }

  try {
    const report = await withShopRls(shopId, async (client) => {
      const devRes = await client.query(
        `SELECT ud.id, ud.user_id, ud.device_name, ud.ip_address, ud.is_active,
                COALESCE(ud.approval_status, 'APPROVED') AS approval_status,
                ud.last_login_at, ud.created_at,
                u.full_name AS user_name, u.phone AS user_phone, u.profile_photo_url,
                COALESCE(u.discount_limit_type, 'PERCENT') AS discount_limit_type,
                COALESCE(u.discount_limit_value, 10)::numeric AS discount_limit_value,
                r.name AS role_name
         FROM user_devices ud
         JOIN users u ON u.id = ud.user_id
         JOIN roles r ON r.id = u.role_id
         WHERE ud.shop_id = $1 AND ud.id = $2
         LIMIT 1`,
        [shopId, deviceId]
      );
      const device = devRes.rows[0] || null;
      if (!device) return null;

      const [sumRes, itemRes, spareRes, billsRes] = await Promise.all([
        client.query(
          `SELECT COUNT(*)::int AS total_bills,
                  COALESCE(SUM(si.grand_total), 0)::numeric(14,2) AS total_sales,
                  COALESCE(SUM(si.paid_amount), 0)::numeric(14,2) AS total_collected,
                  COALESCE(SUM(si.balance_amount), 0)::numeric(14,2) AS total_due,
                  COALESCE(SUM(
                    CASE
                      WHEN jsonb_typeof(si.custom_field_values->'split_payments') = 'object'
                        THEN COALESCE((si.custom_field_values->'split_payments'->>'cash_amount')::numeric, 0)
                      ELSE 0
                    END
                  ), 0)::numeric(14,2) AS cash_collected,
                  COALESCE(SUM(
                    CASE
                      WHEN jsonb_typeof(si.custom_field_values->'split_payments') = 'object'
                        THEN COALESCE((si.custom_field_values->'split_payments'->>'upi_amount')::numeric, 0)
                      ELSE 0
                    END
                  ), 0)::numeric(14,2) AS upi_collected,
                  COALESCE(SUM(
                    CASE
                      WHEN jsonb_typeof(si.custom_field_values->'split_payments') = 'object'
                        THEN COALESCE((si.custom_field_values->'split_payments'->>'bank_amount')::numeric, 0)
                           + COALESCE((si.custom_field_values->'split_payments'->>'card_amount')::numeric, 0)
                      ELSE 0
                    END
                  ), 0)::numeric(14,2) AS bank_collected
           FROM sales_invoices si
           WHERE si.shop_id = $1
             AND si.created_by = $2
             AND ($3::uuid IS NULL OR si.firm_id IS NULL OR si.firm_id = $3::uuid)
             AND COALESCE(si.status, 'ACTIVE') <> 'CANCELLED'
             ${dateClause}`,
          [shopId, device.user_id, firmId || null]
        ),
        client.query(
          `SELECT COALESCE(SUM(COALESCE(it.qty, 1)), 0)::int AS cycles_sold_qty
           FROM sales_items it
           JOIN sales_invoices si ON si.id = it.sales_invoice_id
           WHERE si.shop_id = $1
             AND si.created_by = $2
             AND ($3::uuid IS NULL OR si.firm_id IS NULL OR si.firm_id = $3::uuid)
             AND COALESCE(si.status, 'ACTIVE') <> 'CANCELLED'
             ${dateClause}`,
          [shopId, device.user_id, firmId || null]
        ),
        client.query(
          `SELECT COALESCE(SUM(COALESCE((elem->>'qty')::int, 1)), 0)::int AS spare_parts_sold_qty
           FROM sales_invoices si,
                LATERAL jsonb_array_elements(
                  CASE
                    WHEN jsonb_typeof(si.custom_field_values->'spare_part_items') = 'array'
                      THEN si.custom_field_values->'spare_part_items'
                    ELSE '[]'::jsonb
                  END
                ) elem
           WHERE si.shop_id = $1
             AND si.created_by = $2
             AND ($3::uuid IS NULL OR si.firm_id IS NULL OR si.firm_id = $3::uuid)
             AND COALESCE(si.status, 'ACTIVE') <> 'CANCELLED'
             ${dateClause}`,
          [shopId, device.user_id, firmId || null]
        ),
        client.query(
          `SELECT si.id, si.invoice_no, si.invoice_date, si.invoice_type, si.billing_mode,
                  si.grand_total, si.paid_amount, si.balance_amount, si.payment_status,
                  COALESCE(c.full_name, c.name, 'Walk-in Customer') AS customer_name,
                  COALESCE(c.mobile, c.phone, '') AS customer_phone,
                  COALESCE((
                    SELECT SUM(COALESCE(it.qty, 1))::int
                    FROM sales_items it WHERE it.sales_invoice_id = si.id
                  ), 0) AS cycles_qty,
                  COALESCE((
                    SELECT SUM(COALESCE((elem->>'qty')::int, 1))::int
                    FROM jsonb_array_elements(
                      CASE
                        WHEN jsonb_typeof(si.custom_field_values->'spare_part_items') = 'array'
                          THEN si.custom_field_values->'spare_part_items'
                        ELSE '[]'::jsonb
                      END
                    ) elem
                  ), 0) AS spare_parts_qty
           FROM sales_invoices si
           LEFT JOIN customers c ON c.id = si.customer_id
           WHERE si.shop_id = $1
             AND si.created_by = $2
             AND ($3::uuid IS NULL OR si.firm_id IS NULL OR si.firm_id = $3::uuid)
             AND COALESCE(si.status, 'ACTIVE') <> 'CANCELLED'
             ${dateClause}
           ORDER BY si.invoice_date DESC, si.created_at DESC
           LIMIT 100`,
          [shopId, device.user_id, firmId || null]
        ),
      ]);

      const s = sumRes.rows[0] || {};
      const it = itemRes.rows[0] || {};
      const sp = spareRes.rows[0] || {};
      return {
        device,
        period,
        summary: {
          total_bills: Number(s.total_bills || 0),
          total_sales: Number(s.total_sales || 0),
          total_collected: Number(s.total_collected || 0),
          total_due: Number(s.total_due || 0),
          cash_collected: Number(s.cash_collected || 0),
          upi_collected: Number(s.upi_collected || 0),
          bank_collected: Number(s.bank_collected || 0),
          cycles_sold_qty: Number(it.cycles_sold_qty || 0),
          spare_parts_sold_qty: Number(sp.spare_parts_sold_qty || 0),
        },
        bills: billsRes.rows,
      };
    });

    if (!report) {
      return res.status(404).json({ error: 'Device not found' });
    }
    return res.json(report);
  } catch (err) {
    console.error('getDeviceReport error:', err);
    return res.status(500).json({ error: 'Failed to load staff device report' });
  }
}

async function approveDevice(req, res) {
  const { shop_id: shopId, user_id: ownerUserId } = req.user;
  const deviceId = String(req.body?.device_id || req.body?.deviceId || '').trim();
  if (!deviceId || !UUID_REGEX.test(deviceId)) {
    return res.status(400).json({ error: 'Valid device_id UUID is required' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const devRes = await client.query(
        `SELECT id, is_active, COALESCE(approval_status, 'APPROVED') AS approval_status
         FROM user_devices
         WHERE shop_id = $1 AND id = $2
         LIMIT 1`,
        [shopId, deviceId]
      );
      if (devRes.rows.length === 0) {
        return { notFound: true };
      }

      const licRes = await client.query(
        `SELECT max_devices FROM licenses WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const maxDevices = Math.max(1, Number(licRes.rows[0]?.max_devices || 5));
      const cntRes = await client.query(
        `SELECT COUNT(*)::int AS cnt
         FROM user_devices
         WHERE shop_id = $1
           AND id <> $2
           AND is_active = TRUE
           AND COALESCE(approval_status, 'APPROVED') = 'APPROVED'
           AND LOWER(COALESCE(device_name, '')) NOT LIKE 'desktop%'`,
        [shopId, deviceId]
      );
      if ((cntRes.rows[0]?.cnt || 0) >= maxDevices) {
        return { limitExceeded: maxDevices };
      }

      const upRes = await client.query(
        `UPDATE user_devices
         SET approval_status = 'APPROVED',
             is_active = TRUE,
             logged_out_at = NULL,
             approved_by = $3,
             approved_at = NOW()
         WHERE shop_id = $1 AND id = $2
         RETURNING id, device_name, is_active, approval_status, approved_at`,
        [shopId, deviceId, ownerUserId]
      );
      return { device: upRes.rows[0] };
    });

    if (result.notFound) {
      return res.status(404).json({ error: 'Device not found' });
    }
    if (result.limitExceeded) {
      return res.status(403).json({
        error: `Mobile device limit reached (${result.limitExceeded} max). Revoke an older device first.`,
      });
    }
    return res.json({ ok: true, device: result.device });
  } catch (err) {
    console.error('approveDevice error:', err);
    return res.status(500).json({ error: 'Failed to approve device' });
  }
}

async function rejectDevice(req, res) {
  const { shop_id: shopId, user_id: ownerUserId } = req.user;
  const deviceId = String(req.body?.device_id || req.body?.deviceId || '').trim();
  if (!deviceId || !UUID_REGEX.test(deviceId)) {
    return res.status(400).json({ error: 'Valid device_id UUID is required' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE user_devices
         SET approval_status = 'REJECTED',
             is_active = FALSE,
             logged_out_at = NOW(),
             approved_by = $3,
             approved_at = NOW()
         WHERE shop_id = $1 AND id = $2
         RETURNING id, device_name, is_active, approval_status, approved_at`,
        [shopId, deviceId, ownerUserId]
      );
      return r.rows[0] || null;
    });

    if (!updated) {
      return res.status(404).json({ error: 'Device not found' });
    }
    return res.json({ ok: true, device: updated });
  } catch (err) {
    console.error('rejectDevice error:', err);
    return res.status(500).json({ error: 'Failed to reject device' });
  }
}

async function checkApprovalStatus(req, res) {
  const pendingToken = String(req.body?.pending_token || '').trim();
  if (!pendingToken) {
    return res.status(400).json({ error: 'pending_token is required' });
  }

  let decoded;
  try {
    decoded = jwt.verify(pendingToken, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Approval session expired. Please sign in again.' });
  }

  if (
    decoded?.purpose !== 'mobile_approval_poll' ||
    !UUID_REGEX.test(String(decoded.shop_id || '')) ||
    !UUID_REGEX.test(String(decoded.device_id || '')) ||
    !UUID_REGEX.test(String(decoded.user_id || ''))
  ) {
    return res.status(401).json({ error: 'Invalid approval token' });
  }

  try {
    const out = await withShopRls(decoded.shop_id, async (client) => {
      const devRes = await client.query(
        `SELECT id, user_id, is_active, COALESCE(approval_status, 'APPROVED') AS approval_status
         FROM user_devices
         WHERE shop_id = $1 AND id = $2
         LIMIT 1`,
        [decoded.shop_id, decoded.device_id]
      );
      const dev = devRes.rows[0];
      if (!dev) {
        return { status: 'REJECTED', message: 'Device request not found or removed.' };
      }
      if (String(dev.user_id) !== String(decoded.user_id)) {
        return { status: 'INVALID_TOKEN' };
      }
      if (dev.approval_status === 'REJECTED') {
        return { status: 'REJECTED', message: 'Device login request was rejected by Shop Owner.' };
      }
      if (dev.approval_status !== 'APPROVED' || !dev.is_active) {
        return { status: 'PENDING' };
      }

      const uRes = await client.query(
        `SELECT u.id, u.shop_id, u.full_name, u.username, u.phone,
                r.name AS role_name, s.owner_id
         FROM users u
         JOIN roles r ON r.id = u.role_id
         JOIN shops s ON s.id = u.shop_id
         WHERE u.id = $1 AND u.shop_id = $2 AND u.is_active = TRUE
         LIMIT 1`,
        [dev.user_id, decoded.shop_id]
      );
      const userRow = uRes.rows[0];
      if (!userRow) {
        return { status: 'REJECTED', message: 'User account is inactive.' };
      }

      const [shopRes, firmRes, licRes] = await Promise.all([
        client.query(
          `SELECT id, owner_id, name, code AS shop_code, phone, state, state_code, shop_type, gst_status, gstin
           FROM shops WHERE id = $1 LIMIT 1`,
          [decoded.shop_id]
        ),
        client.query(
          `SELECT f.id, f.legal_name, f.trade_name, f.gst_registration_type, f.gstin, f.state, f.state_code
           FROM shop_firm_map sfm
           JOIN firms f ON f.id = sfm.firm_id
           WHERE sfm.shop_id = $1
           ORDER BY sfm.is_default DESC, f.created_at ASC
           LIMIT 1`,
          [decoded.shop_id]
        ),
        client.query(
          `SELECT id, plan_name, status, trial_starts_at, trial_ends_at
           FROM licenses WHERE shop_id = $1 LIMIT 1`,
          [decoded.shop_id]
        ),
      ]);

      const shop = shopRes.rows[0] || null;
      const firm = firmRes.rows[0] || null;
      const license = licRes.rows[0] || null;

      const token = jwt.sign(
        {
          user_id: userRow.id,
          owner_id: userRow.owner_id,
          shop_id: userRow.shop_id,
          firm_id: firm?.id || null,
          role: userRow.role_name,
          device_id: dev.id,
        },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      return {
        status: 'APPROVED',
        token,
        device_id: dev.id,
        role: userRow.role_name,
        user: {
          id: userRow.id,
          shop_id: userRow.shop_id,
          owner_id: userRow.owner_id,
          full_name: userRow.full_name,
          username: userRow.username,
          phone: userRow.phone,
          role: userRow.role_name,
        },
        shop,
        firm,
        license,
      };
    });

    if (out.status === 'INVALID_TOKEN') {
      return res.status(401).json({ error: 'Invalid approval token' });
    }
    if (out.status === 'PENDING') {
      return res.json({ approval_status: 'PENDING' });
    }
    if (out.status === 'REJECTED') {
      return res.json({ approval_status: 'REJECTED', message: out.message });
    }
    return res.json({
      approval_status: 'APPROVED',
      token: out.token,
      device_id: out.device_id,
      role: out.role,
      user: out.user,
      shop: out.shop,
      firm: out.firm,
      license: out.license,
    });
  } catch (err) {
    console.error('checkApprovalStatus error:', err);
    return res.status(500).json({ error: 'Failed to check approval status' });
  }
}

async function revokeDevice(req, res) {
  const { shop_id: shopId } = req.user;
  const deviceId = String(req.body?.device_id || req.body?.deviceId || '').trim();
  if (!deviceId) {
    return res.status(400).json({ error: 'device_id is required' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE user_devices
         SET is_active = FALSE, logged_out_at = NOW()
         WHERE shop_id = $1 AND id = $2
         RETURNING id, device_name, is_active, logged_out_at`,
        [shopId, deviceId]
      );
      return r.rows[0] || null;
    });

    if (!updated) {
      return res.status(404).json({ error: 'Device not found' });
    }
    return res.json({ ok: true, device: updated });
  } catch (err) {
    console.error('revokeDevice error:', err);
    return res.status(500).json({ error: 'Failed to revoke device' });
  }
}

async function lockAndValidateSaleUnits(client, shopId, payload) {
  const items = Array.isArray(payload?.items) ? payload.items : [];
  for (const item of items) {
    const unitId = item.cycle_unit_id || null;
    const frameNo = String(item.frame_number || '').trim();
    if (!unitId && !frameNo) continue;

    const unitRes = await client.query(
      `SELECT id, frame_number, status
       FROM cycle_units
       WHERE shop_id = $1
         AND (
           ($2::uuid IS NOT NULL AND id = $2::uuid)
           OR ($3 <> '' AND LOWER(frame_number) = LOWER($3))
         )
       FOR UPDATE`,
      [shopId, unitId, frameNo]
    );

    if (unitRes.rows.length === 0) {
      return {
        conflict: true,
        frame_number: frameNo || String(unitId || ''),
        reason: `Cycle unit '${frameNo || unitId}' not found in shop inventory`,
      };
    }

    const unit = unitRes.rows[0];
    if (!AVAILABLE_STATUSES.has(String(unit.status || '').toUpperCase())) {
      return {
        conflict: true,
        frame_number: unit.frame_number,
        reason: `Cycle frame '${unit.frame_number}' is already ${unit.status} (double-sell prevented)`,
      };
    }

    item.cycle_unit_id = unit.id;
    item.frame_number = unit.frame_number;
  }

  return { conflict: false };
}

async function syncPush(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: firmId } = req.user;
  const owner = isOwnerUser(req.user);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];

  if (items.length === 0) {
    return res.status(400).json({ error: 'items array is required' });
  }

  const ipAddress = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  const deviceId = String(req.headers['x-device-id'] || req.body?.device_id || 'mobile-app');
  const results = [];

  for (const item of items) {
    const clientTxId = String(item?.client_tx_id || '').trim();
    const txType = String(item?.tx_type || '').trim().toUpperCase();
    const localRefNo = String(item?.local_ref_no || '').trim();
    const payload = item?.payload || {};

    if (!clientTxId || !txType) {
      results.push({
        client_tx_id: clientTxId || null,
        status: 'FAILED',
        error: 'client_tx_id and tx_type are required',
      });
      continue;
    }

    if (txType === 'PURCHASE' && !owner) {
      results.push({
        client_tx_id: clientTxId,
        status: 'FAILED',
        code: 'OWNER_ONLY',
        error: 'Forbidden: Only Owner can sync purchase entries',
      });
      continue;
    }

    let sanitizedPayload = payload;
    if (txType === 'SALE' && !owner) {
      const discType = String(payload?.discount_type || 'FLAT').toUpperCase();
      const rawDiscVal = Math.max(0, Number(payload?.discount_value || 0));
      const payloadItems = Array.isArray(payload?.items) ? payload.items : [];
      const grossTotal = payloadItems.reduce((sum, it) => {
        const qty = Math.max(1, Number(it?.qty ?? it?.quantity ?? 1) || 1);
        const price = Math.max(0, Number(it?.selling_price ?? 0) || 0);
        return sum + qty * price;
      }, 0);
      const itemDiscTotal = payloadItems.reduce((sum, it) => {
        const qty = Math.max(1, Number(it?.qty ?? it?.quantity ?? 1) || 1);
        const itemDisc = Math.max(0, Number(it?.item_discount || 0) || 0);
        return sum + qty * itemDisc;
      }, 0);
      const netAfterItem = Math.max(0, grossTotal - itemDiscTotal);
      const billDisc =
        discType === 'PERCENT' ? (netAfterItem * Math.min(100, rawDiscVal)) / 100 : Math.min(netAfterItem, rawDiscVal);
      const totalDisc = itemDiscTotal + billDisc;
      const effectivePct = grossTotal > 0 ? (totalDisc / grossTotal) * 100 : discType === 'PERCENT' ? rawDiscVal : 0;

      let staffDiscType = 'PERCENT';
      let staffDiscVal = 10;
      try {
        const uLim = await withShopRls(shopId, async (c) =>
          c.query(
            `SELECT COALESCE(discount_limit_type, 'PERCENT') AS discount_limit_type,
                    COALESCE(discount_limit_value, 10)::numeric AS discount_limit_value
             FROM users WHERE id = $1 LIMIT 1`,
            [userId]
          )
        );
        if (uLim.rows[0]) {
          staffDiscType = String(uLim.rows[0].discount_limit_type || 'PERCENT').toUpperCase();
          staffDiscVal = Number(uLim.rows[0].discount_limit_value ?? 10);
        }
      } catch {
        // fallback to default 10%
      }

      if (staffDiscType === 'AMOUNT') {
        if (totalDisc > staffDiscVal + 0.01) {
          results.push({
            client_tx_id: clientTxId,
            status: 'FAILED',
            code: 'DISCOUNT_CAP_EXCEEDED',
            error: `Forbidden: Staff discount (₹${totalDisc.toFixed(0)}) exceeds allowed limit (₹${staffDiscVal})`,
          });
          continue;
        }
      } else if ((discType === 'PERCENT' && rawDiscVal > staffDiscVal) || effectivePct > staffDiscVal + 0.001) {
        results.push({
          client_tx_id: clientTxId,
          status: 'FAILED',
          code: 'DISCOUNT_CAP_EXCEEDED',
          error: `Forbidden: Employees cannot apply discount above ${staffDiscVal}%`,
        });
        continue;
      }

      // Never trust client-edited GST rate, HSN code, or owner_override_approved from EMPLOYEE
      const { owner_override_approved: _ignoredOverride, ...restPayload } = payload || {};
      sanitizedPayload = {
        ...restPayload,
        items: payloadItems.map((it) => {
          const { gst_rate: _g, hsn_code: _h, ...restItem } = it || {};
          return restItem;
        }),
      };
    }

    try {
      // 1. Idempotency check + FOR UPDATE conflict check inside shop RLS transaction
      const preCheck = await withShopRls(shopId, async (client) => {
        const existing = await client.query(
          `SELECT status, server_entity_id, server_ref_no, response_json
           FROM mobile_tx_idempotency
           WHERE shop_id = $1 AND client_tx_id = $2
           LIMIT 1`,
          [shopId, clientTxId]
        );
        if (existing.rows.length > 0) {
          const row = existing.rows[0];
          return {
            alreadyProcessed: true,
            result: {
              client_tx_id: clientTxId,
              status: row.status,
              idempotent_replay: true,
              server_entity_id: row.server_entity_id,
              server_ref_no: row.server_ref_no,
              ...(row.response_json || {}),
            },
          };
        }

        if (txType === 'SALE') {
          const lockResult = await lockAndValidateSaleUnits(client, shopId, payload);
          if (lockResult.conflict) {
            const conflictId = crypto.randomUUID();
            await client.query(
              `INSERT INTO mobile_conflicts
                 (id, shop_id, client_tx_id, tx_type, frame_number, local_ref_no, reason, payload_json, status, created_by)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, 'OPEN', $9)`,
              [
                conflictId,
                shopId,
                clientTxId,
                txType,
                lockResult.frame_number,
                localRefNo || null,
                lockResult.reason,
                JSON.stringify(payload),
                userId,
              ]
            );
            const respObj = {
              conflict_id: conflictId,
              frame_number: lockResult.frame_number,
              reason: lockResult.reason,
            };
            await client.query(
              `INSERT INTO mobile_tx_idempotency
                 (id, shop_id, client_tx_id, tx_type, status, response_json, created_by)
               VALUES ($1, $2, $3, $4, 'CONFLICT', $5::jsonb, $6)
               ON CONFLICT (shop_id, client_tx_id) DO NOTHING`,
              [crypto.randomUUID(), shopId, clientTxId, txType, JSON.stringify(respObj), userId]
            );
            return {
              alreadyProcessed: true,
              result: {
                client_tx_id: clientTxId,
                status: 'CONFLICT',
                ...respObj,
              },
            };
          }
        }

        return { alreadyProcessed: false };
      });

      if (preCheck.alreadyProcessed) {
        results.push(preCheck.result);
        continue;
      }

      // 2. Execute domain service operation
      let serverEntityId = null;
      let serverRefNo = null;
      let extra = {};

      if (txType === 'SALE') {
        const salePayload = { ...sanitizedPayload };
        if (!salePayload.split_payments && Array.isArray(salePayload.payments)) {
          const sp = { cash: 0, upi: 0, bank: 0, card: 0 };
          for (const p of salePayload.payments) {
            const m = String(p?.mode || '').toUpperCase();
            const amt = Number(p?.amount || 0);
            if (m === 'CASH') sp.cash += amt;
            else if (m === 'UPI') sp.upi += amt;
            else if (m === 'CARD') sp.card += amt;
            else if (m === 'BANK' || m === 'BANK_TRANSFER') sp.bank += amt;
          }
          salePayload.split_payments = {
            ...sp,
            cash_amount: sp.cash,
            upi_amount: sp.upi,
            bank_amount: sp.bank,
            card_amount: sp.card,
          };
        } else if (salePayload.split_payments && typeof salePayload.split_payments === 'object') {
          const sp = salePayload.split_payments;
          const cash = Number(sp.cash_amount ?? sp.cash ?? 0);
          const upi = Number(sp.upi_amount ?? sp.upi ?? 0);
          const bank = Number(sp.bank_amount ?? sp.bank ?? 0);
          const card = Number(sp.card_amount ?? sp.card ?? 0);
          salePayload.split_payments = {
            ...sp,
            cash,
            upi,
            bank,
            card,
            cash_amount: cash,
            upi_amount: upi,
            bank_amount: bank,
            card_amount: card,
          };
        }
        const saleOut = await salesService.createSalesInvoice({
          shopId,
          userId,
          firmId,
          payload: salePayload,
          ipAddress,
          deviceId,
        });
        const inv = saleOut?.invoice || saleOut;
        serverEntityId = inv?.id || null;
        serverRefNo = inv?.invoice_no || inv?.invoice_number || null;
        extra = { invoice: inv };
      } else if (txType === 'PAYMENT') {
        const payOut = await ledgerService.recordUdharRecovery({
          shopId,
          userId,
          firmId,
          payload,
          ipAddress,
          deviceId,
        });
        if (!payOut) {
          const notFoundErr = new Error('Customer not found for Udhaari payment');
          notFoundErr.statusCode = 404;
          throw notFoundErr;
        }
        serverEntityId = payOut?.payment?.id || payOut?.id || null;
        serverRefNo = payOut?.payment?.reference_number || payOut?.reference_number || 'PAY-OK';
        extra = { payment: payOut?.payment || payOut };
      } else if (txType === 'PURCHASE') {
        const purPayload = {
          ...payload,
          supplier_invoice_no: payload.supplier_invoice_no || payload.invoice_number,
          items: (Array.isArray(payload.items) ? payload.items : []).map((it) => ({
            ...it,
            pack_qty: it.pack_qty ?? 1,
            pack_unit: it.pack_unit || 'NOS',
            purchase_rate: it.purchase_rate ?? it.unit_price ?? 0,
            list_price: it.list_price ?? it.purchase_rate ?? it.unit_price ?? 0,
          })),
        };
        const purOut = await purchasesService.createPurchase({
          shopId,
          userId,
          firmId,
          payload: purPayload,
          ipAddress,
          deviceId,
        });
        const pur = purOut?.purchase || purOut;
        serverEntityId = pur?.id || null;
        serverRefNo = pur?.internal_pur_no || pur?.invoice_number || null;
        extra = { purchase: pur };
      } else if (txType === 'RETURN') {
        const retPayload = { ...payload };
        if ((!retPayload.original_invoice_id || !retPayload.cycle_unit_id) && retPayload.frame_number) {
          const resolved = await withShopRls(shopId, async (client) => {
            const r = await client.query(
              `SELECT cu.id AS cycle_unit_id, si.invoice_id AS original_invoice_id
               FROM cycle_units cu
               LEFT JOIN LATERAL (
                 SELECT COALESCE(invoice_id, sales_invoice_id) AS invoice_id
                 FROM sales_items
                 WHERE shop_id = $1 AND cycle_unit_id = cu.id AND is_active = TRUE
                 ORDER BY created_at DESC
                 LIMIT 1
               ) si ON TRUE
               WHERE cu.shop_id = $1 AND LOWER(cu.frame_number) = LOWER($2)
               LIMIT 1`,
              [shopId, String(retPayload.frame_number).trim()]
            );
            return r.rows[0] || null;
          });
          if (resolved) {
            retPayload.cycle_unit_id = retPayload.cycle_unit_id || resolved.cycle_unit_id;
            retPayload.original_invoice_id = retPayload.original_invoice_id || resolved.original_invoice_id;
          }
        }
        const retOut = await salesService.createSalesReturn({
          shopId,
          userId,
          payload: retPayload,
          ipAddress,
          deviceId,
        });
        if (!retOut) {
          throw new Error('Original invoice not found for sales return');
        }
        const ret = retOut?.sales_return || retOut;
        serverEntityId = ret?.id || null;
        serverRefNo = ret?.return_no || `RET-${String(serverEntityId || '').slice(0, 6).toUpperCase()}`;
        extra = { sales_return: ret };
      } else if (txType === 'ESTIMATION') {
        const estOut = await salesService.createEstimation({
          shopId,
          userId,
          firmId,
          payload,
        });
        const est = estOut?.estimation || estOut;
        serverEntityId = est?.id || null;
        serverRefNo = est?.estimate_no || null;
        extra = { estimation: est };
      } else {
        throw new Error(`Unsupported tx_type '${txType}'`);
      }

      // 3. Persist idempotency record
      await withShopRls(shopId, async (client) => {
        await client.query(
          `INSERT INTO mobile_tx_idempotency
             (id, shop_id, client_tx_id, tx_type, status, server_entity_id, server_ref_no, response_json, created_by)
           VALUES ($1, $2, $3, $4, 'APPLIED', $5, $6, $7::jsonb, $8)
           ON CONFLICT (shop_id, client_tx_id) DO NOTHING`,
          [
            crypto.randomUUID(),
            shopId,
            clientTxId,
            txType,
            serverEntityId,
            serverRefNo,
            JSON.stringify(extra),
            userId,
          ]
        );
      });

      results.push({
        client_tx_id: clientTxId,
        status: 'APPLIED',
        idempotent_replay: false,
        server_entity_id: serverEntityId,
        server_ref_no: serverRefNo,
        ...extra,
      });
    } catch (err) {
      results.push({
        client_tx_id: clientTxId,
        status: 'FAILED',
        error: err.message || 'Sync item failed',
      });
    }
  }

  return res.json({
    server_time: new Date().toISOString(),
    results,
  });
}

async function syncPull(req, res) {
  const { shop_id: shopId } = req.user;
  const owner = isOwnerUser(req.user);
  const sinceRaw = String(req.query.since || '').trim();
  const sinceDate = sinceRaw && !Number.isNaN(Date.parse(sinceRaw)) ? new Date(sinceRaw).toISOString() : null;

  try {
    const payload = await withShopRls(shopId, async (client) => {
      const unitsRes = await client.query(
        `SELECT cu.id,
                cu.variant_id,
                cu.frame_number,
                cu.qr_payload,
                COALESCE(cu.battery_no, cu.battery_serial) AS battery_no,
                COALESCE(cu.charger_no, cu.charger_serial) AS charger_no,
                COALESCE(cu.motor_no, cu.motor_serial) AS motor_no,
                cu.mrp,
                cu.selling_price,
                cu.purchase_price,
                cu.landing_cost,
                cu.status,
                COALESCE(cu.updated_at, cu.created_at) AS updated_at,
                COALESCE(v.sku_code, v.sku) AS sku,
                COALESCE(v.size, v.wheel_size, m.variant_size) AS size,
                COALESCE(v.color, m.variant_color) AS color,
                COALESCE(m.gst_rate, v.default_gst_rate, 5.00) AS gst_rate,
                FALSE AS tax_inclusive,
                m.id AS model_id,
                m.name AS model_name,
                COALESCE(m.is_e_cycle, m.is_electric, FALSE) AS is_e_cycle,
                COALESCE(cu.hsn_code, m.hsn_code, '87120010') AS hsn_code,
                b.name AS brand_name
         FROM cycle_units cu
         JOIN cycle_variants v ON v.id = cu.variant_id
         JOIN cycle_models m ON m.id = v.model_id
         JOIN brands b ON b.id = m.brand_id
         WHERE cu.shop_id = $1
           AND ($2::timestamptz IS NULL OR COALESCE(cu.updated_at, cu.created_at) >= $2::timestamptz)
         ORDER BY COALESCE(cu.updated_at, cu.created_at) DESC
         LIMIT 1000`,
        [shopId, sinceDate]
      );

      const variantsRes = await client.query(
        `SELECT v.id, v.model_id, COALESCE(v.sku_code, v.sku) AS sku,
                COALESCE(v.size, v.wheel_size, m.variant_size) AS size,
                COALESCE(v.color, m.variant_color) AS color,
                v.mrp, COALESCE(m.gst_rate, v.default_gst_rate, 5.00) AS default_gst_rate, v.bulk_qty,
                m.name AS model_name, b.name AS brand_name
         FROM cycle_variants v
         JOIN cycle_models m ON m.id = v.model_id
         JOIN brands b ON b.id = m.brand_id
         WHERE v.shop_id = $1 AND v.is_active = TRUE
           AND ($2::timestamptz IS NULL OR COALESCE(v.updated_at, v.created_at) >= $2::timestamptz)
         ORDER BY m.name ASC`,
        [shopId, sinceDate]
      );

      const modelsRes = await client.query(
        `SELECT m.id, m.name, m.hsn_code, COALESCE(m.is_e_cycle, m.is_electric, FALSE) AS is_e_cycle,
                b.name AS brand_name, c.name AS category_name
         FROM cycle_models m
         JOIN brands b ON b.id = m.brand_id
         LEFT JOIN categories c ON c.id = m.category_id
         WHERE m.shop_id = $1 AND m.is_active = TRUE
         ORDER BY m.name ASC`,
        [shopId]
      );

      const customersRes = await client.query(
        `SELECT c.id, c.customer_code, COALESCE(c.full_name, c.name) AS name,
                COALESCE(c.mobile, c.phone) AS phone,
                COALESCE(c.whatsapp_no, c.phone) AS whatsapp_no,
                COALESCE(c.village_city, c.city) AS city,
                c.current_balance, c.credit_limit, c.is_walkin,
                COALESCE((
                  SELECT EXTRACT(DAY FROM NOW() - MIN(si.invoice_date))::int
                  FROM sales_invoices si
                  WHERE si.shop_id = c.shop_id
                    AND si.customer_id = c.id
                    AND si.balance_amount > 0
                    AND si.status <> 'CANCELLED'
                ), 0) AS ageing_days
         FROM customers c
         WHERE c.shop_id = $1 AND COALESCE(c.is_active, TRUE) = TRUE
           AND ($2::timestamptz IS NULL OR COALESCE(c.updated_at, c.created_at) >= $2::timestamptz)
         ORDER BY c.current_balance DESC, COALESCE(c.updated_at, c.created_at) DESC
         LIMIT 500`,
        [shopId, sinceDate]
      );

      const invoicesRes = await client.query(
        `SELECT si.id, si.invoice_no, si.invoice_date, si.invoice_type, si.billing_mode,
                COALESCE(si.subtotal, 0) AS subtotal,
                COALESCE(si.discount_amount, 0) AS discount_amount,
                COALESCE(si.additional_charges, 0) AS additional_charges,
                COALESCE(si.taxable_amount, 0) AS taxable_amount,
                COALESCE(si.cgst_amount, 0) AS cgst_amount,
                COALESCE(si.sgst_amount, 0) AS sgst_amount,
                COALESCE(si.igst_amount, 0) AS igst_amount,
                COALESCE(si.round_off, 0) AS round_off,
                si.terms_snapshot,
                si.delivery_details_json,
                si.grand_total, si.paid_amount, si.balance_amount, si.payment_status,
                si.status, si.created_by, si.customer_id,
                COALESCE(c.full_name, c.name) AS customer_name,
                COALESCE(c.mobile, c.phone) AS customer_phone,
                COALESCE(c.address, '') AS customer_address,
                COALESCE(c.village_city, c.city, '') AS customer_city,
                COALESCE(c.state, '') AS customer_state,
                COALESCE(c.state_code, '') AS customer_state_code,
                COALESCE(c.gstin, '') AS customer_gstin,
                COALESCE(c.current_balance, 0) AS customer_current_balance,
                u.full_name AS staff_name
         FROM sales_invoices si
         LEFT JOIN customers c ON c.id = si.customer_id
         LEFT JOIN users u ON u.id = si.created_by
         WHERE si.shop_id = $1
           AND ($2::timestamptz IS NULL OR COALESCE(si.updated_at, si.created_at) >= $2::timestamptz)
         ORDER BY si.invoice_date DESC
         LIMIT 300`,
        [shopId, sinceDate]
      );

      let invoiceTemplates = [];
      const tplTableRes = await client.query(`SELECT to_regclass('public.invoice_templates') AS tbl`);
      if (tplTableRes.rows[0]?.tbl) {
        const tplRes = await client.query(
          `SELECT id, firm_id, template_name, paper_size, layout_style, is_default,
                  config_json, visible_fields_json, header_footer_json, logo_config_json,
                  terms_and_conditions
           FROM invoice_templates
           WHERE shop_id = $1
           ORDER BY is_default DESC, created_at ASC`,
          [shopId]
        );
        invoiceTemplates = tplRes.rows || [];
      }

      let conflicts = [];
      let suppliers = [];
      let todaySplit = { cash: 0, upi: 0, bank: 0 };
      let ownerExtras = {};
      if (owner) {
        const confRes = await client.query(
          `SELECT id, client_tx_id, tx_type, frame_number, local_ref_no, reason, status, created_at
           FROM mobile_conflicts
           WHERE shop_id = $1 AND status = 'OPEN'
           ORDER BY created_at DESC
           LIMIT 100`,
          [shopId]
        );
        const supRes = await client.query(
          `SELECT id, COALESCE(supplier_name, name) AS name, state, credit_days
           FROM suppliers
           WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE
           ORDER BY name ASC
           LIMIT 200`,
          [shopId]
        );
        const splitRes = await client.query(
          `SELECT COALESCE(SUM(CASE WHEN UPPER(payment_mode) = 'CASH' THEN amount ELSE 0 END), 0) AS cash,
                  COALESCE(SUM(CASE WHEN UPPER(payment_mode) = 'UPI' THEN amount ELSE 0 END), 0) AS upi,
                  COALESCE(SUM(CASE WHEN UPPER(payment_mode) IN ('BANK', 'BANK_TRANSFER', 'CARD') THEN amount ELSE 0 END), 0) AS bank
           FROM payments
           WHERE shop_id = $1
             AND COALESCE(is_active, TRUE) = TRUE
             AND party_type = 'CUSTOMER'
             AND payment_date = CURRENT_DATE`,
          [shopId]
        );
        const ownerData = await fetchOwnerAccountingData(client, shopId, sinceDate);
        conflicts = confRes.rows;
        suppliers = supRes.rows;
        todaySplit = {
          cash: Number(splitRes.rows[0]?.cash || 0),
          upi: Number(splitRes.rows[0]?.upi || 0),
          bank: Number(splitRes.rows[0]?.bank || 0),
        };
        ownerExtras = ownerData;
      }

      const shopProfileRes = await client.query(
        `SELECT s.id, s.name, s.legal_name, s.phone, s.whatsapp_no, s.email, s.address,
                s.city, s.state, s.state_code, s.pincode, s.gst_status, s.gstin,
                s.pan_number, s.logo_url,
                f.id AS firm_id, f.legal_name AS firm_legal_name, f.trade_name AS firm_trade_name,
                f.gst_registration_type AS firm_gst_type, f.gstin AS firm_gstin, f.pan AS firm_pan,
                f.state AS firm_state, f.state_code AS firm_state_code, f.address AS firm_address,
                f.bank_name AS firm_bank_name, f.account_no AS firm_account_no,
                f.ifsc_code AS firm_ifsc_code, f.upi_id AS firm_upi_id,
                f.jurisdiction_city AS firm_jurisdiction_city
         FROM shops s
         LEFT JOIN LATERAL (
           SELECT f.*
           FROM shop_firm_map sfm
           JOIN firms f ON f.id = sfm.firm_id
           WHERE sfm.shop_id = s.id AND COALESCE(f.is_active, TRUE) = TRUE
           ORDER BY ($2::uuid IS NOT NULL AND f.id = $2::uuid) DESC, sfm.is_default DESC, f.created_at ASC
           LIMIT 1
         ) f ON TRUE
         WHERE s.id = $1
         LIMIT 1`,
        [shopId, req.user.firm_id || null]
      );

      const paymentAccountsRes = await client.query(
        `SELECT id,
                COALESCE(account_name, name, 'Account') AS name,
                UPPER(COALESCE(account_type, 'CASH')) AS account_type,
                upi_id,
                is_default
         FROM accounts
         WHERE shop_id = $1
           AND COALESCE(is_active, TRUE) = TRUE
           AND UPPER(COALESCE(account_type, '')) IN ('CASH', 'UPI', 'BANK')
         ORDER BY is_default DESC, name ASC`,
        [shopId]
      );

      const units = owner ? unitsRes.rows : unitsRes.rows.map(maskUnitForEmployee);

      return {
        server_time: new Date().toISOString(),
        role: req.user.role,
        can_view_cost: owner,
        shop_profile: shopProfileRes.rows[0] || null,
        invoice_templates: invoiceTemplates,
        payment_accounts: paymentAccountsRes.rows || [],
        cycle_units: units,
        cycle_variants: variantsRes.rows,
        cycle_models: modelsRes.rows,
        customers: customersRes.rows,
        recent_invoices: invoicesRes.rows,
        conflicts,
        suppliers,
        today_split: todaySplit,
        ...(owner ? ownerExtras : {}),
      };
    });

    return res.json(payload);
  } catch (err) {
    console.error('syncPull error:', err);
    return res.status(500).json({ error: 'Failed to pull mobile sync delta' });
  }
}

async function fetchOwnerAccountingData(client, shopId, sinceDate = null) {
  const salesItemsRes = await client.query(
    `SELECT si.id,
            COALESCE(si.invoice_id, si.sales_invoice_id) AS invoice_id,
            si.cycle_unit_id,
            si.variant_id,
            COALESCE(si.frame_number_snapshot, cu.frame_number, '') AS frame_number,
            COALESCE(si.hsn_code, cu.hsn_code, m.hsn_code, '87120010') AS hsn_code,
            si.e_cycle_serials_json,
            COALESCE(cu.mrp, v.mrp, 0) AS mrp,
            COALESCE(v.size, v.wheel_size, m.variant_size, '') AS size,
            COALESCE(v.color, m.variant_color, '') AS color,
            COALESCE(v.sku_code, v.sku, '') AS sku,
            COALESCE(si.qty, si.quantity, 1) AS qty,
            COALESCE(si.selling_price, si.unit_price, 0) AS selling_price,
            COALESCE(si.item_discount, si.discount_amount, 0) AS discount_amount,
            COALESCE(si.gst_rate, 0) AS gst_rate,
            COALESCE(si.gst_amount, 0) AS gst_amount,
            COALESCE(si.line_total, si.total_amount, 0) AS line_total,
            COALESCE(cu.landing_cost, cu.purchase_price, 0) AS cost_price,
            m.name AS model_name,
            b.name AS brand_name,
            COALESCE(si.updated_at, si.created_at) AS updated_at
     FROM sales_items si
     LEFT JOIN cycle_units cu ON cu.id = si.cycle_unit_id
     LEFT JOIN cycle_variants v ON v.id = COALESCE(si.variant_id, cu.variant_id)
     LEFT JOIN cycle_models m ON m.id = v.model_id
     LEFT JOIN brands b ON b.id = m.brand_id
     WHERE si.shop_id = $1
       AND COALESCE(si.is_active, TRUE) = TRUE
       AND ($2::timestamptz IS NULL OR COALESCE(si.updated_at, si.created_at) >= $2::timestamptz)
     ORDER BY COALESCE(si.updated_at, si.created_at) DESC
     LIMIT 600`,
    [shopId, sinceDate]
  );

  const accountsRes = await client.query(
    `SELECT id,
            COALESCE(account_name, name, 'Account') AS name,
            UPPER(COALESCE(account_type, 'CASH')) AS account_type,
            COALESCE(opening_balance, 0) AS opening_balance,
            COALESCE(current_balance, 0) AS current_balance,
            bank_name,
            upi_id,
            is_default
     FROM accounts
     WHERE shop_id = $1 AND COALESCE(is_active, TRUE) = TRUE
     ORDER BY is_default DESC, name ASC`,
    [shopId]
  );

  const paymentsRes = await client.query(
    `SELECT p.id,
            p.payment_no,
            TO_CHAR(p.payment_date, 'YYYY-MM-DD') AS payment_date,
            UPPER(COALESCE(p.payment_type, 'RECEIPT')) AS payment_type,
            UPPER(COALESCE(p.payment_mode, 'CASH')) AS payment_mode,
            UPPER(COALESCE(p.party_type, 'CUSTOMER')) AS party_type,
            p.customer_id,
            p.supplier_id,
            COALESCE(p.sales_invoice_id, p.reference_id) AS sales_invoice_id,
            p.account_id,
            COALESCE(p.amount, 0) AS amount,
            COALESCE(p.notes, p.remarks, '') AS notes,
            COALESCE(c.full_name, c.name, s.supplier_name, s.name, '') AS party_name,
            COALESCE(p.updated_at, p.created_at) AS updated_at
     FROM payments p
     LEFT JOIN customers c ON c.id = COALESCE(p.customer_id, p.party_id)
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.shop_id = $1
       AND COALESCE(p.is_active, TRUE) = TRUE
       AND ($2::timestamptz IS NULL OR COALESCE(p.updated_at, p.created_at) >= $2::timestamptz)
     ORDER BY p.payment_date DESC, p.created_at DESC
     LIMIT 500`,
    [shopId, sinceDate]
  );

  const ledgerRes = await client.query(
    `SELECT le.id,
            le.account_id,
            COALESCE(a.account_name, a.name, '') AS account_name,
            UPPER(COALESCE(a.account_type, '')) AS account_type,
            TO_CHAR(le.entry_date, 'YYYY-MM-DD') AS entry_date,
            COALESCE(le.reference_type, '') AS reference_type,
            le.reference_id,
            UPPER(COALESCE(le.party_type, 'ACCOUNT')) AS party_type,
            le.party_id,
            COALESCE(c.full_name, c.name, s.supplier_name, s.name, a.account_name, a.name, '') AS party_name,
            COALESCE(le.debit_amount, 0) AS debit_amount,
            COALESCE(le.credit_amount, 0) AS credit_amount,
            COALESCE(le.balance_after, 0) AS balance_after,
            COALESCE(le.description, le.narration, '') AS description,
            COALESCE(le.updated_at, le.created_at) AS updated_at
     FROM ledger_entries le
     LEFT JOIN accounts a ON a.id = le.account_id
     LEFT JOIN customers c ON le.party_type = 'CUSTOMER' AND c.id = le.party_id
     LEFT JOIN suppliers s ON le.party_type = 'SUPPLIER' AND s.id = le.party_id
     WHERE le.shop_id = $1
       AND ($2::timestamptz IS NULL OR COALESCE(le.updated_at, le.created_at) >= $2::timestamptz)
     ORDER BY le.entry_date DESC, le.created_at DESC
     LIMIT 500`,
    [shopId, sinceDate]
  );

  const expensesRes = await client.query(
    `SELECT e.id,
            e.account_id,
            TO_CHAR(e.expense_date, 'YYYY-MM-DD') AS expense_date,
            COALESCE(ec.category_name, e.category, 'Expense') AS category,
            UPPER(COALESCE(e.payment_mode, 'CASH')) AS payment_mode,
            COALESCE(e.total_amount, e.amount, 0) AS amount,
            COALESCE(e.description, e.remarks, '') AS description,
            COALESCE(e.invoice_ref, '') AS invoice_ref,
            COALESCE(e.updated_at, e.created_at) AS updated_at
     FROM expenses e
     LEFT JOIN expense_categories ec ON ec.id = e.category_id
     WHERE e.shop_id = $1
       AND COALESCE(e.is_active, TRUE) = TRUE
       AND ($2::timestamptz IS NULL OR COALESCE(e.updated_at, e.created_at) >= $2::timestamptz)
     ORDER BY e.expense_date DESC, e.created_at DESC
     LIMIT 300`,
    [shopId, sinceDate]
  );

  const spareItemsRes = await client.query(
    `SELECT (inv.id::text || ':sp:' || COALESCE(elem->>'spare_part_id', ord::text) || ':' || ord::text) AS id,
            inv.id AS invoice_id,
            NULL::uuid AS cycle_unit_id,
            NULL::uuid AS variant_id,
            COALESCE(elem->>'sku', 'SP') || ' (' || COALESCE(elem->>'unit_mode', 'PC') || ')' AS frame_number,
            COALESCE(elem->>'hsn_code', '8714') AS hsn_code,
            NULL::jsonb AS e_cycle_serials_json,
            0::numeric AS mrp,
            COALESCE(elem->>'unit_mode', 'PC') AS size,
            ''::text AS color,
            COALESCE(elem->>'sku', '') AS sku,
            COALESCE(NULLIF(elem->>'qty', '')::int, 1) AS qty,
            COALESCE(NULLIF(elem->>'unit_price', '')::numeric, 0) AS selling_price,
            0::numeric AS discount_amount,
            COALESCE(NULLIF(elem->>'gst_rate', '')::numeric, 0) AS gst_rate,
            COALESCE(NULLIF(elem->>'gst_amount', '')::numeric, 0) AS gst_amount,
            COALESCE(NULLIF(elem->>'line_total', '')::numeric, 0) AS line_total,
            CASE
              WHEN COALESCE(NULLIF(elem->>'qty', '')::numeric, 1) > 0
                THEN COALESCE(NULLIF(elem->>'cost_snapshot', '')::numeric, 0) / COALESCE(NULLIF(elem->>'qty', '')::numeric, 1)
              ELSE 0
            END AS cost_price,
            COALESCE(elem->>'name', 'Spare Part') AS model_name,
            'Spare Part'::text AS brand_name,
            COALESCE(inv.updated_at, inv.created_at) AS updated_at
     FROM sales_invoices inv,
          LATERAL jsonb_array_elements(
            CASE
              WHEN jsonb_typeof(inv.custom_field_values->'spare_part_items') = 'array'
                THEN inv.custom_field_values->'spare_part_items'
              ELSE '[]'::jsonb
            END
          ) WITH ORDINALITY AS t(elem, ord)
     WHERE inv.shop_id = $1
       AND COALESCE(inv.is_active, TRUE) = TRUE
       AND ($2::timestamptz IS NULL OR COALESCE(inv.updated_at, inv.created_at) >= $2::timestamptz)
     ORDER BY COALESCE(inv.updated_at, inv.created_at) DESC
     LIMIT 300`,
    [shopId, sinceDate]
  );

  return {
    sales_items: [...salesItemsRes.rows, ...spareItemsRes.rows],
    accounts: accountsRes.rows,
    payments: paymentsRes.rows,
    ledger_entries: ledgerRes.rows,
    expenses: expensesRes.rows,
  };
}

async function getOwnerOverview(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      return fetchOwnerAccountingData(client, shopId, null);
    });
    return res.json({
      ok: true,
      server_time: new Date().toISOString(),
      ...data,
    });
  } catch (err) {
    console.error('getOwnerOverview error:', err);
    return res.status(500).json({ error: 'Failed to load owner ledger & reports data' });
  }
}

async function listConflicts(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const conflicts = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT mc.*, u.full_name AS created_by_name
         FROM mobile_conflicts mc
         LEFT JOIN users u ON u.id = mc.created_by
         WHERE mc.shop_id = $1
         ORDER BY CASE WHEN mc.status = 'OPEN' THEN 0 ELSE 1 END, mc.created_at DESC
         LIMIT 100`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ conflicts });
  } catch (err) {
    console.error('listConflicts error:', err);
    return res.status(500).json({ error: 'Failed to list sync conflicts' });
  }
}

async function resolveConflict(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const conflictId = req.params.id;
  const status = String(req.body?.status || 'RESOLVED').toUpperCase();
  const note = String(req.body?.resolution_note || '').trim();

  if (!['RESOLVED', 'DISMISSED'].includes(status)) {
    return res.status(400).json({ error: 'status must be RESOLVED or DISMISSED' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `UPDATE mobile_conflicts
         SET status = $1, resolution_note = $2, resolved_by = $3, resolved_at = NOW()
         WHERE shop_id = $4 AND id = $5
         RETURNING *`,
        [status, note || null, userId, shopId, conflictId]
      );
      return r.rows[0] || null;
    });
    if (!updated) {
      return res.status(404).json({ error: 'Conflict record not found' });
    }
    return res.json({ ok: true, conflict: updated });
  } catch (err) {
    console.error('resolveConflict error:', err);
    return res.status(500).json({ error: 'Failed to resolve conflict' });
  }
}

module.exports = {
  ping,
  getPairingInfo,
  generateRolePairingQr,
  pairingLogin,
  checkApprovalStatus,
  listDevices,
  getRecentMobileBills,
  getDeviceReport,
  approveDevice,
  rejectDevice,
  revokeDevice,
  syncPush,
  syncPull,
  listConflicts,
  resolveConflict,
  getOwnerOverview,
};
