const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { saveAvatarFile, deleteAvatarFile } = require('../utils/avatarUpload');
const { JWT_SECRET } = require('../utils/jwtConfig');

const PLAN_DEFAULTS = {
  MONTHLY: { prefix: 'MONT', duration_days: 30, max_users: 10, max_devices: 5 },
  QUARTERLY: { prefix: 'QUAR', duration_days: 90, max_users: 10, max_devices: 5 },
  YEARLY: { prefix: 'YEAR', duration_days: 365, max_users: 10, max_devices: 5 },
  MULTI_YEAR: { prefix: 'MULT', duration_days: 1095, max_users: 15, max_devices: 8 },
};

function authenticateSuperAdmin(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing Authorization header' });
  }
  const token = authHeader.slice(7).trim();
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.role !== 'SUPER_ADMIN' || !decoded.super_admin_id || decoded.shop_id) {
      return res.status(403).json({ error: 'Forbidden: Super Admin token required (no tenant scope)' });
    }
    req.superAdmin = decoded;
    return next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired Super Admin token' });
  }
}

async function logSuperAdminAudit(client, { superAdminId, actionType, targetShopId = null, details = {} }) {
  await client.query(
    `INSERT INTO super_admin_audit_logs (id, super_admin_id, action_type, target_shop_id, details_json)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [crypto.randomUUID(), superAdminId, actionType, targetShopId, JSON.stringify(details)]
  );
}

const SA_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SA_MOBILE_REGEX = /^\d{10}$/;

async function loginSuperAdmin(req, res) {
  const hasExplicitEmail = req.body?.email !== undefined;
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const rawIdentifier = String(req.body?.identifier || req.body?.mobile || '').trim();
  const password = String(req.body?.password || '');

  if (!password.trim()) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  let identifier = '';
  if (hasExplicitEmail || !rawIdentifier) {
    if (!rawEmail) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    if (!SA_EMAIL_REGEX.test(rawEmail)) {
      return res.status(400).json({ error: 'Enter a valid Super Admin email address' });
    }
    identifier = rawEmail;
  } else {
    if (!SA_EMAIL_REGEX.test(rawIdentifier) && !SA_MOBILE_REGEX.test(rawIdentifier)) {
      return res.status(400).json({ error: 'Enter a valid Super Admin email address or 10-digit mobile number' });
    }
    identifier = rawIdentifier;
  }

  try {
    const r = await pool.query(
      `SELECT * FROM super_admins
       WHERE (mobile = $1 OR LOWER(email) = LOWER($1)) AND is_active = TRUE
       LIMIT 1`,
      [identifier]
    );
    if (r.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid Super Admin credentials' });
    }
    const admin = r.rows[0];
    const ok = await bcrypt.compare(password, admin.password_hash);
    if (!ok) {
      return res.status(401).json({ error: 'Invalid Super Admin credentials' });
    }

    await pool.query(`UPDATE super_admins SET last_login_at = NOW() WHERE id = $1`, [admin.id]);

    const token = jwt.sign(
      {
        super_admin_id: admin.id,
        full_name: admin.full_name,
        email: admin.email,
        role: 'SUPER_ADMIN',
      },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.json({
      token,
      super_admin: {
        id: admin.id,
        full_name: admin.full_name,
        email: admin.email,
        mobile: admin.mobile,
      },
    });
  } catch (err) {
    console.error('loginSuperAdmin error:', err);
    return res.status(500).json({ error: 'Super Admin login failed' });
  }
}

async function getOverview(req, res) {
  try {
    const [kpiRes, stateRes, pendingRes, auditRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total_shops,
           COUNT(*) FILTER (WHERE COALESCE(s.account_type, 'REGISTERED') = 'REGISTERED')::int AS actual_registered_shops_count,
           COUNT(*) FILTER (WHERE s.account_type = 'TRIAL_DEMO')::int AS trial_demo_shops_count,
           COUNT(*) FILTER (WHERE l.plan_type = 'TRIAL_7D' AND l.status IN ('TRIAL', 'ACTIVE'))::int AS active_trials,
           COUNT(*) FILTER (WHERE l.plan_type != 'TRIAL_7D' AND l.status = 'ACTIVE')::int AS active_paid_licenses
         FROM shops s
         LEFT JOIN licenses l ON l.shop_id = s.id`
      ),
      pool.query(
        `SELECT COALESCE(state, 'Unknown') AS state, COUNT(*)::int AS shop_count
         FROM shops
         GROUP BY state
         ORDER BY shop_count DESC`
      ),
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM ownership_transfers WHERE status = 'PENDING') +
           (SELECT COUNT(*)::int FROM shop_closure_requests WHERE status = 'PENDING') AS pending_approvals`
      ),
      pool.query(
        `SELECT sal.*, sa.full_name AS admin_name, s.code AS shop_code,
                s.name AS target_shop_name, s.code AS target_shop_code
         FROM super_admin_audit_logs sal
         JOIN super_admins sa ON sa.id = sal.super_admin_id
         LEFT JOIN shops s ON s.id = sal.target_shop_id
         ORDER BY sal.created_at DESC
         LIMIT 50`
      ),
    ]);

    return res.json({
      kpis: {
        total_shops: kpiRes.rows[0]?.total_shops || 0,
        actual_registered_shops_count: kpiRes.rows[0]?.actual_registered_shops_count || 0,
        trial_demo_shops_count: kpiRes.rows[0]?.trial_demo_shops_count || 0,
        active_trials: kpiRes.rows[0]?.active_trials || 0,
        active_paid_licenses: kpiRes.rows[0]?.active_paid_licenses || 0,
        pending_approvals: pendingRes.rows[0]?.pending_approvals || 0,
      },
      state_summary: stateRes.rows,
      audit_logs: auditRes.rows,
    });
  } catch (err) {
    console.error('getOverview error:', err);
    return res.status(500).json({ error: 'Failed to load platform overview' });
  }
}

async function listShops(req, res) {
  const search = String(req.query.search || '').trim();
  const status = String(req.query.status || '').trim().toUpperCase() || null;
  const accountType = String(req.query.account_type || '').trim().toUpperCase() || null;

  try {
    const r = await pool.query(
      `SELECT s.id, s.code AS shop_code, s.name AS shop_name, s.city, s.state,
              s.gst_status, s.status, s.account_type, s.demo_seeded, s.created_at,
              o.full_name AS owner_name, o.phone AS owner_mobile,
              l.plan_type, COALESCE(l.expiry_date, l.trial_ends_at) AS expiry_date,
              l.status AS license_status
       FROM shops s
       JOIN owners o ON o.id = s.owner_id
       LEFT JOIN licenses l ON l.shop_id = s.id
       WHERE ($1::varchar IS NULL OR s.status = $1::varchar)
         AND ($2::varchar IS NULL OR COALESCE(s.account_type, 'REGISTERED') = $2::varchar)
         AND (
           $3 = ''
           OR s.name ILIKE '%' || $3 || '%'
           OR s.code ILIKE '%' || $3 || '%'
           OR o.full_name ILIKE '%' || $3 || '%'
           OR o.phone ILIKE '%' || $3 || '%'
           OR COALESCE(s.state, '') ILIKE '%' || $3 || '%'
         )
       ORDER BY s.created_at DESC`,
      [status, accountType, search]
    );
    return res.json({ shops: r.rows });
  } catch (err) {
    console.error('listShops error:', err);
    return res.status(500).json({ error: 'Failed to load shops' });
  }
}

async function getShopDetail(req, res) {
  const { shopId } = req.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(shopId || ''))) {
    return res.status(400).json({ error: 'Invalid shop ID' });
  }

  try {
    const shopRes = await pool.query(
      `SELECT s.id, s.code AS shop_code, s.name AS shop_name, s.status, s.account_type,
              s.gst_status, s.address, s.city, s.state, s.state_code, s.pincode,
              s.phone, s.email, s.created_at, s.updated_at,
              o.full_name AS owner_full_name, o.email AS owner_email, o.phone AS owner_phone, o.is_active AS owner_is_active
       FROM shops s
       LEFT JOIN owners o ON o.id = s.owner_id
       WHERE s.id = $1
       LIMIT 1`,
      [shopId]
    );
    if (shopRes.rows.length === 0) {
      return res.status(404).json({ error: 'Shop not found' });
    }
    const row = shopRes.rows[0];

    const ownersRes = await pool.query(
      `SELECT u.id, u.full_name, u.username, u.email, u.phone, r.name AS role,
              u.is_active, u.created_at, u.updated_at
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.shop_id = $1 AND UPPER(r.name) = 'OWNER'
       ORDER BY u.created_at ASC`,
      [shopId]
    );

    const primaryOwner = ownersRes.rows[0] || {
      id: null,
      full_name: row.owner_full_name || null,
      email: row.owner_email || null,
      phone: row.owner_phone || null,
      role: 'OWNER',
      is_active: row.owner_is_active ?? true,
      updated_at: row.updated_at || null,
    };

    const regRes = await pool.query(
      `SELECT to_regclass('public.shop_plan_entitlements') AS ent_tbl,
              to_regclass('public.spare_parts') AS sp_tbl,
              to_regclass('public.user_devices') AS dev_tbl`
    );
    const tbls = regRes.rows[0] || {};

    let entitlement = null;
    if (tbls.ent_tbl) {
      const entRes = await pool.query(
        `SELECT plan_code, annual_price_inr, mobile_app_enabled, spare_parts_enabled, expires_at, updated_at
         FROM shop_plan_entitlements
         WHERE shop_id = $1
         LIMIT 1`,
        [shopId]
      );
      entitlement = entRes.rows[0] || null;
    }

    const licRes = await pool.query(
      `SELECT plan_type, status, expiry_date, trial_ends_at
       FROM licenses
       WHERE shop_id = $1
       ORDER BY created_at DESC
       LIMIT 1`,
      [shopId]
    );
    const license = licRes.rows[0] || null;

    const [staffRes, cyclesRes, salesRes] = await Promise.all([
      pool.query(`SELECT COUNT(*)::int AS cnt FROM users WHERE shop_id = $1`, [shopId]),
      pool.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [shopId]),
      pool.query(
        `SELECT COUNT(*)::int AS cnt, MAX(invoice_date) AS last_bill_date
         FROM sales_invoices
         WHERE shop_id = $1`,
        [shopId]
      ),
    ]);

    let sparePartsCount = 0;
    if (tbls.sp_tbl) {
      const spRes = await pool.query(`SELECT COUNT(*)::int AS cnt FROM spare_parts WHERE shop_id = $1`, [shopId]);
      sparePartsCount = spRes.rows[0]?.cnt || 0;
    }

    let pairedDevicesCount = 0;
    if (tbls.dev_tbl) {
      const devRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM user_devices WHERE shop_id = $1 AND is_active = TRUE`,
        [shopId]
      );
      pairedDevicesCount = devRes.rows[0]?.cnt || 0;
    }

    return res.json({
      shop: {
        id: row.id,
        shop_code: row.shop_code,
        shop_name: row.shop_name,
        status: row.status,
        account_type: row.account_type || 'REGISTERED',
        gst_status: row.gst_status || null,
        address: row.address || null,
        city: row.city || null,
        state: row.state || null,
        state_code: row.state_code || null,
        pincode: row.pincode || null,
        phone: row.phone || null,
        email: row.email || null,
        created_at: row.created_at,
        updated_at: row.updated_at,
      },
      owner: primaryOwner,
      owners: ownersRes.rows.length > 0 ? ownersRes.rows : [primaryOwner],
      plan: {
        entitlement,
        effective: entitlement || {
          plan_code: 'FULL_SUITE',
          annual_price_inr: 9000,
          mobile_app_enabled: true,
          spare_parts_enabled: true,
          expires_at: null,
          is_legacy_default: true,
        },
        license,
      },
      stats: {
        staff_count: staffRes.rows[0]?.cnt || 0,
        cycles_count: cyclesRes.rows[0]?.cnt || 0,
        spare_parts_count: sparePartsCount,
        sales_invoices_count: salesRes.rows[0]?.cnt || 0,
        last_bill_date: salesRes.rows[0]?.last_bill_date || null,
        paired_devices_count: pairedDevicesCount,
      },
    });
  } catch (err) {
    console.error('getShopDetail error:', err);
    return res.status(500).json({ error: 'Failed to load shop detail' });
  }
}

async function updateShopStatus(req, res) {
  const { id } = req.params;
  const status = String(req.body?.status || '').trim().toUpperCase();
  const { super_admin_id: adminId } = req.superAdmin;

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''))) {
    return res.status(400).json({ error: 'Invalid shop ID' });
  }
  if (!['ACTIVE', 'SUSPENDED', 'CLOSED'].includes(status)) {
    return res.status(400).json({ error: 'status must be ACTIVE, SUSPENDED, or CLOSED' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = await client.query(
      `UPDATE shops
       SET status = $1::varchar, is_active = ($1::text = 'ACTIVE'), updated_at = NOW()
       WHERE id = $2
       RETURNING id, code AS shop_code, name AS shop_name, status`,
      [status, id]
    );
    if (r.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Shop not found' });
    }
    if (status === 'SUSPENDED') {
      await client.query(
        `UPDATE licenses SET status = 'SUSPENDED', updated_at = NOW() WHERE shop_id = $1`,
        [id]
      );
    } else if (status === 'ACTIVE') {
      await client.query(
        `UPDATE licenses
         SET status = CASE WHEN COALESCE(expiry_date, trial_ends_at) > NOW() THEN 'ACTIVE' ELSE 'EXPIRED_READ_ONLY' END,
             updated_at = NOW()
         WHERE shop_id = $1 AND status = 'SUSPENDED'`,
        [id]
      );
    }
    await logSuperAdminAudit(client, {
      superAdminId: adminId,
      actionType: `SHOP_STATUS_${status}`,
      targetShopId: id,
      details: { shop_code: r.rows[0].shop_code, status },
    });
    await client.query('COMMIT');
    return res.json({ shop: r.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('updateShopStatus error:', err);
    return res.status(500).json({ error: 'Failed to update shop status' });
  } finally {
    client.release();
  }
}

async function listApprovals(req, res) {
  try {
    const [transfers, closures] = await Promise.all([
      pool.query(
        `SELECT ot.*, s.name AS shop_name, s.code AS shop_code, o.full_name AS from_owner_name
         FROM ownership_transfers ot
         JOIN shops s ON s.id = ot.shop_id
         JOIN owners o ON o.id = ot.from_owner_id
         ORDER BY ot.requested_at DESC`
      ),
      pool.query(
        `SELECT scr.*, s.name AS shop_name, s.code AS shop_code, s.status AS shop_status
         FROM shop_closure_requests scr
         JOIN shops s ON s.id = scr.shop_id
         ORDER BY scr.created_at DESC`
      ),
    ]);

    return res.json({
      ownership_transfers: transfers.rows,
      shop_closures: closures.rows,
    });
  } catch (err) {
    console.error('listApprovals error:', err);
    return res.status(500).json({ error: 'Failed to load approvals queue' });
  }
}

async function decideApproval(req, res) {
  const { type, id } = req.params;
  const decision = String(req.body?.decision || '').trim().toUpperCase();
  const { super_admin_id: adminId } = req.superAdmin;

  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    return res.status(400).json({ error: 'decision must be APPROVED or REJECTED' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (type === 'SHOP_CLOSURE') {
      const reqRes = await client.query(
        `SELECT * FROM shop_closure_requests WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (reqRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Closure request not found' });
      }
      const closure = reqRes.rows[0];
      await client.query(
        `UPDATE shop_closure_requests
         SET status = $1, reviewed_by = $2, reviewed_at = NOW()
         WHERE id = $3`,
        [decision, adminId, id]
      );

      if (decision === 'APPROVED') {
        await client.query(
          `UPDATE shops SET status = 'CLOSED', is_active = FALSE, updated_at = NOW() WHERE id = $1`,
          [closure.shop_id]
        );
      }

      await logSuperAdminAudit(client, {
        superAdminId: adminId,
        actionType: `SHOP_CLOSURE_${decision}`,
        targetShopId: closure.shop_id,
        details: { request_id: id, reason: closure.reason },
      });

      await client.query('COMMIT');
      return res.json({ success: true, status: decision });
    }

    if (type === 'OWNERSHIP_TRANSFER') {
      const trRes = await client.query(
        `SELECT * FROM ownership_transfers WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (trRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Ownership transfer request not found' });
      }
      const tr = trRes.rows[0];

      await client.query(
        `UPDATE ownership_transfers
         SET status = $1, reviewed_by = $2, reviewed_at = NOW()
         WHERE id = $3`,
        [decision, adminId, id]
      );

      if (decision === 'APPROVED') {
        let newOwnerId = null;
        const existingOwner = await client.query(
          `SELECT id FROM owners WHERE phone = $1 LIMIT 1`,
          [tr.to_mobile]
        );
        if (existingOwner.rows.length > 0) {
          newOwnerId = existingOwner.rows[0].id;
        } else {
          newOwnerId = crypto.randomUUID();
          const tempHash = await bcrypt.hash('CyclePro@123', 10);
          await client.query(
            `INSERT INTO owners (id, full_name, phone, password_hash)
             VALUES ($1, $2, $3, $4)`,
            [newOwnerId, tr.to_name, tr.to_mobile, tempHash]
          );
        }
        await client.query(
          `UPDATE shops SET owner_id = $1, updated_at = NOW() WHERE id = $2`,
          [newOwnerId, tr.shop_id]
        );
      }

      await logSuperAdminAudit(client, {
        superAdminId: adminId,
        actionType: `OWNERSHIP_TRANSFER_${decision}`,
        targetShopId: tr.shop_id,
        details: { transfer_id: id, to_name: tr.to_name, to_mobile: tr.to_mobile },
      });

      await client.query('COMMIT');
      return res.json({ success: true, status: decision });
    }

    await client.query('ROLLBACK');
    return res.status(400).json({ error: 'Invalid approval type' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('decideApproval error:', err);
    return res.status(500).json({ error: 'Failed to process approval decision' });
  } finally {
    client.release();
  }
}

async function listLicenseKeys(req, res) {
  try {
    const r = await pool.query(
      `SELECT lkp.*,
              s.code AS redeemed_shop_code,
              s.name AS redeemed_shop_name,
              ts.code AS target_shop_code,
              ts.name AS target_shop_name
       FROM license_key_pool lkp
       LEFT JOIN shops s ON s.id = lkp.redeemed_shop_id
       LEFT JOIN shops ts ON ts.id = lkp.target_shop_id
       ORDER BY lkp.created_at DESC`
    );
    return res.json({ keys: r.rows });
  } catch (err) {
    console.error('listLicenseKeys error:', err);
    return res.status(500).json({ error: 'Failed to load license keys' });
  }
}

async function generateLicenseKey(req, res) {
  const planType = String(req.body?.plan_type || 'YEARLY').trim().toUpperCase();
  const targetShopId = req.body?.target_shop_id ? String(req.body.target_shop_id).trim() : null;
  const notes = req.body?.notes ? String(req.body.notes).trim() : null;
  const { super_admin_id: adminId } = req.superAdmin;
  const cfg = PLAN_DEFAULTS[planType];

  if (!cfg) {
    return res.status(400).json({ error: 'Invalid plan_type' });
  }

  const rand1 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const rand2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  const licenseKey = `CPRO-${cfg.prefix}-${rand1}-${rand2}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    if (targetShopId) {
      const shopCheck = await client.query(`SELECT id, code, name FROM shops WHERE id = $1 LIMIT 1`, [
        targetShopId,
      ]);
      if (shopCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Target shop not found' });
      }
    }

    const r = await client.query(
      `INSERT INTO license_key_pool (license_key, plan_type, duration_days, max_users, max_devices, target_shop_id, notes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [licenseKey, planType, cfg.duration_days, cfg.max_users, cfg.max_devices, targetShopId, notes]
    );
    await logSuperAdminAudit(client, {
      superAdminId: adminId,
      actionType: 'LICENSE_KEY_GENERATED',
      targetShopId: targetShopId || null,
      details: { license_key: licenseKey, plan_type: planType, target_shop_id: targetShopId, notes },
    });
    await client.query('COMMIT');
    return res.status(201).json({ key: r.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('generateLicenseKey error:', err);
    return res.status(500).json({ error: 'Failed to generate license key' });
  } finally {
    client.release();
  }
}

async function revokeLicenseKey(req, res) {
  const { id } = req.params;
  const { super_admin_id: adminId } = req.superAdmin;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const keyRes = await client.query(`SELECT * FROM license_key_pool WHERE id = $1 FOR UPDATE`, [id]);
    if (keyRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'License key not found' });
    }
    const keyRow = keyRes.rows[0];
    if (keyRow.is_redeemed) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Cannot revoke an already redeemed license key' });
    }
    if (keyRow.is_revoked) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'License key is already revoked' });
    }

    const upd = await client.query(
      `UPDATE license_key_pool SET is_revoked = TRUE WHERE id = $1 RETURNING *`,
      [id]
    );
    await logSuperAdminAudit(client, {
      superAdminId: adminId,
      actionType: 'LICENSE_KEY_REVOKED',
      targetShopId: keyRow.target_shop_id || null,
      details: { license_key: keyRow.license_key, key_id: id },
    });
    await client.query('COMMIT');
    return res.json({ key: upd.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('revokeLicenseKey error:', err);
    return res.status(500).json({ error: 'Failed to revoke license key' });
  } finally {
    client.release();
  }
}

async function listAuditLogs(req, res) {
  const actionType = String(req.query.action_type || '').trim().toUpperCase();
  const search = String(req.query.search || '').trim();
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));

  try {
    const params = [];
    const whereParts = [];
    if (actionType) {
      params.push(actionType);
      whereParts.push(`sal.action_type = $${params.length}`);
    }
    if (search) {
      params.push(`%${search}%`);
      whereParts.push(`(
        COALESCE(s.name, '') ILIKE $${params.length}
        OR COALESCE(s.code, '') ILIKE $${params.length}
        OR COALESCE(sa.full_name, '') ILIKE $${params.length}
        OR sal.action_type ILIKE $${params.length}
        OR sal.details_json::text ILIKE $${params.length}
      )`);
    }
    params.push(limit);
    const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';
    const r = await pool.query(
      `SELECT sal.*, sa.full_name AS admin_name,
              s.name AS target_shop_name, s.code AS target_shop_code
       FROM super_admin_audit_logs sal
       JOIN super_admins sa ON sa.id = sal.super_admin_id
       LEFT JOIN shops s ON s.id = sal.target_shop_id
       ${whereSql}
       ORDER BY sal.created_at DESC
       LIMIT $${params.length}`,
      params
    );
    return res.json({ audit_logs: r.rows });
  } catch (err) {
    console.error('listAuditLogs error:', err);
    return res.status(500).json({ error: 'Failed to load Super Admin audit logs' });
  }
}

async function getSuperAdminProfile(req, res) {
  const adminId = req.superAdmin.super_admin_id;
  try {
    const [adminRes, govRes] = await Promise.all([
      pool.query(
        `SELECT id, full_name AS name, mobile, email, profile_photo_url, last_login_at, created_at
         FROM super_admins WHERE id = $1 LIMIT 1`,
        [adminId]
      ),
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM shops WHERE COALESCE(account_type, 'REGISTERED') = 'REGISTERED') AS total_registered_shops,
           (SELECT COUNT(*)::int FROM licenses WHERE status = 'ACTIVE') AS active_licenses,
           (SELECT COUNT(*)::int FROM super_admin_audit_logs) AS total_audit_actions`
      ),
    ]);
    if (adminRes.rows.length === 0) {
      return res.status(404).json({ error: 'Super Admin account not found' });
    }
    return res.json({
      profile: {
        ...adminRes.rows[0],
        role: 'SUPER_ADMIN',
        governance_summary: govRes.rows[0] || {
          total_registered_shops: 0,
          active_licenses: 0,
          total_audit_actions: 0,
        },
      },
    });
  } catch (err) {
    console.error('getSuperAdminProfile error:', err);
    return res.status(500).json({ error: 'Failed to load Super Admin profile' });
  }
}

async function updateSuperAdminProfile(req, res) {
  const adminId = req.superAdmin.super_admin_id;
  const { name, email } = req.body || {};
  const cleanName = String(name || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();

  if (!cleanName) {
    return res.status(400).json({ error: 'Name is required' });
  }
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  try {
    const r = await pool.query(
      `UPDATE super_admins
       SET full_name = $1, email = COALESCE(NULLIF($2, ''), email)
       WHERE id = $3
       RETURNING id, full_name AS name, mobile, email, profile_photo_url, last_login_at`,
      [cleanName, cleanEmail, adminId]
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Super Admin not found' });
    await logSuperAdminAudit(pool, {
      superAdminId: adminId,
      actionType: 'SUPER_ADMIN_PROFILE_UPDATED',
      details: { name: cleanName, email: cleanEmail || null },
    });
    return res.json({ profile: { ...r.rows[0], role: 'SUPER_ADMIN' } });
  } catch (err) {
    console.error('updateSuperAdminProfile error:', err);
    return res.status(500).json({ error: 'Failed to update Super Admin profile' });
  }
}

async function uploadSuperAdminPhoto(req, res) {
  const adminId = req.superAdmin.super_admin_id;
  if (!req.file) {
    return res.status(400).json({ error: 'Please select an image file (JPG, PNG, or WEBP, max 2 MB).' });
  }
  try {
    const cur = await pool.query(`SELECT profile_photo_url FROM super_admins WHERE id = $1 LIMIT 1`, [adminId]);
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Super Admin not found' });

    const photoUrl = saveAvatarFile({
      rolePrefix: 'superadmin',
      entityId: adminId,
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      previousPhotoUrl: cur.rows[0].profile_photo_url,
    });
    await pool.query(`UPDATE super_admins SET profile_photo_url = $1 WHERE id = $2`, [photoUrl, adminId]);
    return res.json({ profile_photo_url: photoUrl });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('uploadSuperAdminPhoto error:', err);
    return res.status(500).json({ error: 'Failed to upload Super Admin photo' });
  }
}

async function removeSuperAdminPhoto(req, res) {
  const adminId = req.superAdmin.super_admin_id;
  try {
    const cur = await pool.query(`SELECT profile_photo_url FROM super_admins WHERE id = $1 LIMIT 1`, [adminId]);
    if (cur.rows[0]?.profile_photo_url) {
      deleteAvatarFile(cur.rows[0].profile_photo_url);
    }
    await pool.query(`UPDATE super_admins SET profile_photo_url = NULL WHERE id = $1`, [adminId]);
    return res.json({ success: true, profile_photo_url: null });
  } catch (err) {
    console.error('removeSuperAdminPhoto error:', err);
    return res.status(500).json({ error: 'Failed to remove Super Admin photo' });
  }
}

async function changeSuperAdminPassword(req, res) {
  const adminId = req.superAdmin.super_admin_id;
  const { current_password, new_password } = req.body || {};
  if (!current_password || !new_password || String(new_password).length < 6) {
    return res.status(400).json({
      error: 'Current password and new password (minimum 6 characters) are required.',
    });
  }

  try {
    const r = await pool.query(`SELECT password_hash FROM super_admins WHERE id = $1 LIMIT 1`, [adminId]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Super Admin not found' });
    const matches = await bcrypt.compare(String(current_password), r.rows[0].password_hash);
    if (!matches) return res.status(400).json({ error: 'Current password is incorrect.' });

    const newHash = await bcrypt.hash(String(new_password), 10);
    await pool.query(`UPDATE super_admins SET password_hash = $1 WHERE id = $2`, [newHash, adminId]);
    await logSuperAdminAudit(pool, {
      superAdminId: adminId,
      actionType: 'SUPER_ADMIN_PASSWORD_CHANGED',
      details: { self_service: true },
    });
    return res.json({ success: true });
  } catch (err) {
    console.error('changeSuperAdminPassword error:', err);
    return res.status(500).json({ error: 'Failed to change Super Admin password' });
  }
}

module.exports = {
  authenticateSuperAdmin,
  loginSuperAdmin,
  getOverview,
  listShops,
  getShopDetail,
  updateShopStatus,
  listApprovals,
  decideApproval,
  listLicenseKeys,
  generateLicenseKey,
  revokeLicenseKey,
  listAuditLogs,
  getSuperAdminProfile,
  updateSuperAdminProfile,
  uploadSuperAdminPhoto,
  removeSuperAdminPhoto,
  changeSuperAdminPassword,
};
