const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');
const { recordAuditLog } = require('./security.controller');

const LICENSE_KEY_REGEX = /^CPRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

function signOfflineLicenseToken({ shopId, licenseKey, planType, expiryIso }) {
  const secret = process.env.JWT_SECRET || 'cyclepro-india-license-secret';
  const payload = `${shopId}:${licenseKey}:${planType}:${expiryIso}`;
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, table_name, entity_id, record_id, operation, payload, payload_json, status)
     VALUES ($1, $2, $3, $3, $4, $4, $5, $6::jsonb, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

async function getCurrentLicense(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const licRes = await client.query(
        `SELECT * FROM licenses WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const lic = licRes.rows[0] || null;

      const usersCountRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM users WHERE shop_id = $1 AND is_active = TRUE`,
        [shopId]
      );
      const devicesCountRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM user_devices WHERE shop_id = $1 AND is_active = TRUE`,
        [shopId]
      );
      const shopRes = await client.query(
        `SELECT code, name, account_type, demo_seeded FROM shops WHERE id = $1 LIMIT 1`,
        [shopId]
      );
      const shopRow = shopRes.rows[0] || {};
      const supportInfo = {
        support_phone: process.env.SUPPORT_PHONE || '+91 96993 53648, +91 96042 31760, +91 76660 84107',
        support_whatsapp: process.env.SUPPORT_WHATSAPP || '+91 96993 53648, +91 96042 31760, +91 76660 84107',
        support_email: process.env.SUPPORT_EMAIL || 'admin@cyclepro.in',
      };

      const histRes = await client.query(
        `SELECT lh.*, u.full_name AS activated_by_name
         FROM license_history lh
         LEFT JOIN users u ON u.id = lh.activated_by
         WHERE lh.shop_id = $1
         ORDER BY lh.created_at DESC
         LIMIT 25`,
        [shopId]
      );

      if (!lic) {
        return {
          shop_code: shopRow.code || null,
          shop_name: shopRow.name || null,
          account_type: shopRow.account_type || 'REGISTERED',
          demo_seeded: Boolean(shopRow.demo_seeded),
          ...supportInfo,
          license: null,
          days_remaining: 0,
          is_expired: true,
          is_read_only: true,
          renewal_alert_level: 'EXPIRED_READ_ONLY',
          active_users_count: usersCountRes.rows[0]?.cnt || 0,
          active_devices_count: devicesCountRes.rows[0]?.cnt || 0,
          history: histRes.rows,
        };
      }

      const effectiveExpiry = lic.expiry_date || lic.trial_ends_at;
      const diffMs = new Date(effectiveExpiry).getTime() - Date.now();
      const daysRemaining = Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
      const isExpired =
        diffMs <= 0 || ['EXPIRED', 'EXPIRED_READ_ONLY', 'SUSPENDED'].includes(lic.status);

      let renewalAlertLevel = 'OK';
      if (isExpired) renewalAlertLevel = 'EXPIRED_READ_ONLY';
      else if (daysRemaining <= 3) renewalAlertLevel = 'WARNING_3D';

      let offlineTokenValid = false;
      if (lic.offline_token_hash && effectiveExpiry) {
        const expected = signOfflineLicenseToken({
          shopId,
          licenseKey: lic.license_key,
          planType: lic.plan_type,
          expiryIso: new Date(effectiveExpiry).toISOString(),
        });
        offlineTokenValid = expected === lic.offline_token_hash;
      }

      return {
        shop_code: shopRow.code || null,
        shop_name: shopRow.name || null,
        account_type: shopRow.account_type || 'REGISTERED',
        demo_seeded: Boolean(shopRow.demo_seeded),
        ...supportInfo,
        license: {
          ...lic,
          effective_expiry: effectiveExpiry,
        },
        days_remaining: daysRemaining,
        is_expired: isExpired,
        is_read_only: isExpired,
        renewal_alert_level: renewalAlertLevel,
        offline_token_valid: offlineTokenValid,
        active_users_count: usersCountRes.rows[0]?.cnt || 0,
        active_devices_count: devicesCountRes.rows[0]?.cnt || 0,
        history: histRes.rows,
      };
    });

    return res.json(data);
  } catch (err) {
    console.error('getCurrentLicense error:', err);
    return res.status(500).json({ error: 'Failed to load license status' });
  }
}

async function activateLicense(req, res) {
  const { shop_id: shopId, user_id: userId, owner_id: ownerId, role } = req.user;
  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Only the Shop Owner can activate or renew a license key' });
  }
  const licenseKey = String(req.body?.license_key || '').trim().toUpperCase();

  if (!LICENSE_KEY_REGEX.test(licenseKey)) {
    return res.status(400).json({ error: 'Invalid license key format (expected CPRO-XXXX-XXXX-XXXX)' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const poolRes = await client.query(
        `SELECT * FROM license_key_pool WHERE license_key = $1 FOR UPDATE`,
        [licenseKey]
      );
      if (poolRes.rows.length === 0) {
        const err = new Error('License key not found');
        err.statusCode = 404;
        throw err;
      }
      const keyRow = poolRes.rows[0];
      if (keyRow.is_revoked) {
        const err = new Error('This license key has been revoked by Super Admin');
        err.statusCode = 403;
        throw err;
      }
      if (keyRow.is_redeemed) {
        const err = new Error('This license key has already been redeemed');
        err.statusCode = 409;
        throw err;
      }
      if (keyRow.target_shop_id && keyRow.target_shop_id !== shopId) {
        const err = new Error('This license key was issued for a different shop');
        err.statusCode = 403;
        throw err;
      }

      const existingLicRes = await client.query(
        `SELECT plan_type, status, expiry_date FROM licenses WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const existingLic = existingLicRes.rows[0] || null;
      const isPaidRenewal =
        existingLic &&
        existingLic.status === 'ACTIVE' &&
        existingLic.plan_type !== 'TRIAL_7D' &&
        existingLic.expiry_date &&
        new Date(existingLic.expiry_date).getTime() > Date.now();

      const startDate = new Date();
      const baseExpiryStart = isPaidRenewal ? new Date(existingLic.expiry_date) : startDate;
      const expiryDate = new Date(baseExpiryStart.getTime() + keyRow.duration_days * 24 * 60 * 60 * 1000);
      const expiryIso = expiryDate.toISOString();
      const historyAction = isPaidRenewal ? 'RENEWED' : 'ACTIVATED';
      const offlineHash = signOfflineLicenseToken({
        shopId,
        licenseKey,
        planType: keyRow.plan_type,
        expiryIso,
      });

      await client.query(
        `UPDATE license_key_pool
         SET is_redeemed = TRUE, redeemed_shop_id = $1, redeemed_at = NOW()
         WHERE id = $2`,
        [shopId, keyRow.id]
      );

      await client.query(
        `UPDATE shops
         SET account_type = 'REGISTERED', updated_at = NOW()
         WHERE id = $1`,
        [shopId]
      );

      const licRes = await client.query(
        `INSERT INTO licenses (
           owner_id, shop_id, plan_name, plan_type, license_key, status,
           trial_starts_at, trial_ends_at, start_date, expiry_date,
           max_users, max_devices, offline_token_hash, last_validated_at, activated_by, updated_at
         )
         VALUES (
           $1, $2, $3, $3, $4, 'ACTIVE',
           $5, $6, $5, $6,
           $7, $8, $9, NOW(), $10, NOW()
         )
         ON CONFLICT (shop_id) DO UPDATE SET
           plan_name = EXCLUDED.plan_name,
           plan_type = EXCLUDED.plan_type,
           license_key = EXCLUDED.license_key,
           status = 'ACTIVE',
           start_date = EXCLUDED.start_date,
           expiry_date = EXCLUDED.expiry_date,
           trial_ends_at = EXCLUDED.expiry_date,
           max_users = EXCLUDED.max_users,
           max_devices = EXCLUDED.max_devices,
           offline_token_hash = EXCLUDED.offline_token_hash,
           last_validated_at = NOW(),
           activated_by = EXCLUDED.activated_by,
           updated_at = NOW()
         RETURNING *`,
        [
          ownerId || userId,
          shopId,
          keyRow.plan_type,
          licenseKey,
          startDate.toISOString(),
          expiryIso,
          keyRow.max_users,
          keyRow.max_devices,
          offlineHash,
          userId,
        ]
      );

      const histId = crypto.randomUUID();
      await client.query(
        `INSERT INTO license_history (id, shop_id, license_key, plan_type, duration_days, start_date, expiry_date, action, activated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [histId, shopId, licenseKey, keyRow.plan_type, keyRow.duration_days, startDate.toISOString(), expiryIso, historyAction, userId]
      );

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRes.rows[0]?.full_name || 'Owner',
        module_name: 'LICENSE',
        action_type: 'LICENSE_ACTIVATED',
        record_id: licRes.rows[0].id,
        new_value_json: { license_key: licenseKey, plan_type: keyRow.plan_type, expiry_date: expiryIso },
        ip_address: req.ip || '127.0.0.1',
      });

      await enqueueSync(client, shopId, 'licenses', licRes.rows[0].id, 'UPDATE', licRes.rows[0]);
      return licRes.rows[0];
    });

    return res.json({ license: result });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('activateLicense error:', err);
    return res.status(500).json({ error: 'Failed to activate license key' });
  }
}

async function validateOffline(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const result = await withShopRls(shopId, async (client) => {
      const r = await client.query(`SELECT * FROM licenses WHERE shop_id = $1 LIMIT 1`, [shopId]);
      if (r.rows.length === 0) return { valid: false, reason: 'No license found' };
      const lic = r.rows[0];
      const effectiveExpiry = lic.expiry_date || lic.trial_ends_at;
      const expected = signOfflineLicenseToken({
        shopId,
        licenseKey: lic.license_key,
        planType: lic.plan_type,
        expiryIso: new Date(effectiveExpiry).toISOString(),
      });
      const signatureValid = !lic.offline_token_hash || lic.offline_token_hash === expected;
      const notExpired = new Date(effectiveExpiry).getTime() > Date.now();
      await client.query(`UPDATE licenses SET last_validated_at = NOW() WHERE id = $1`, [lic.id]);
      return {
        valid: signatureValid && notExpired,
        signature_valid: signatureValid,
        not_expired: notExpired,
        validated_at: new Date().toISOString(),
      };
    });
    return res.json(result);
  } catch (err) {
    console.error('validateOffline error:', err);
    return res.status(500).json({ error: 'Offline validation failed' });
  }
}

async function simulateExpiry(req, res) {
  const { shop_id: shopId, user_id: userId, role } = req.user;
  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Only Owner can simulate license expiry' });
  }

  try {
    const updated = await withShopRls(shopId, async (client) => {
      const currRes = await client.query(`SELECT * FROM licenses WHERE shop_id = $1 LIMIT 1`, [shopId]);
      if (currRes.rows.length === 0) return null;
      const curr = currRes.rows[0];
      const effectiveExpiry = curr.expiry_date || curr.trial_ends_at;
      const currentlyExpired =
        new Date(effectiveExpiry).getTime() <= Date.now() ||
        ['EXPIRED', 'EXPIRED_READ_ONLY'].includes(curr.status);

      const nextStatus = currentlyExpired ? 'ACTIVE' : 'EXPIRED_READ_ONLY';
      const nextExpiry = currentlyExpired
        ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
        : new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

      const updRes = await client.query(
        `UPDATE licenses
         SET status = $1, expiry_date = $2, trial_ends_at = $2, updated_at = NOW()
         WHERE shop_id = $3
         RETURNING *`,
        [nextStatus, nextExpiry, shopId]
      );

      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        module_name: 'LICENSE',
        action_type: currentlyExpired ? 'SIMULATE_RESTORE' : 'SIMULATE_EXPIRY',
        record_id: curr.id,
        new_value_json: { status: nextStatus, expiry_date: nextExpiry },
        ip_address: req.ip || '127.0.0.1',
      });

      return updRes.rows[0];
    });

    if (!updated) return res.status(404).json({ error: 'License not found' });
    return res.json({ license: updated });
  } catch (err) {
    console.error('simulateExpiry error:', err);
    return res.status(500).json({ error: 'Failed to toggle simulated expiry' });
  }
}

module.exports = {
  getCurrentLicense,
  activateLicense,
  validateOffline,
  simulateExpiry,
};
