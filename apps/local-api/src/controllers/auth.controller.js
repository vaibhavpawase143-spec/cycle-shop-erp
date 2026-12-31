const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { JWT_SECRET } = require('../utils/jwtConfig');
const { getUserAccessContext, resolveAuthorizedShopId } = require('../utils/schemaHelpers');
const {
  EMAIL_REGEX,
  sendEmailOtp,
  verifyEmailOtp,
  verifyEmailVerificationToken,
} = require('../services/emailOtp.service');
const { seedMasterDefaultsWithClient } = require('../services/masters.service');

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const MOCK_OTP = '123456';

const STATE_CODE_MAP = {
  'Andhra Pradesh': '37',
  'Arunachal Pradesh': '12',
  Assam: '18',
  Bihar: '10',
  Chhattisgarh: '22',
  Delhi: '07',
  Goa: '30',
  Gujarat: '24',
  Haryana: '06',
  'Himachal Pradesh': '02',
  Jharkhand: '20',
  Karnataka: '29',
  Kerala: '32',
  'Madhya Pradesh': '23',
  Maharashtra: '27',
  Manipur: '14',
  Meghalaya: '17',
  Mizoram: '15',
  Nagaland: '13',
  Odisha: '21',
  Punjab: '03',
  Rajasthan: '08',
  Sikkim: '11',
  'Tamil Nadu': '33',
  Telangana: '36',
  Tripura: '16',
  'Uttar Pradesh': '09',
  Uttarakhand: '05',
  'West Bengal': '19',
};

function mapGstRegistrationType(gstStatus) {
  if (gstStatus === 'Composition') return 'COMPOSITION';
  if (gstStatus === 'Non-GST') return 'NON_GST';
  return 'REGULAR';
}

function signAuthToken({ userId, ownerId, shopId, firmId, role }) {
  return jwt.sign(
    {
      user_id: userId,
      owner_id: ownerId,
      shop_id: shopId,
      shopId,
      firm_id: firmId,
      role,
    },
    JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
  );
}

function computeTrialDaysRemaining(license) {
  if (!license || !license.trial_ends_at) return 0;
  const diffMs = new Date(license.trial_ends_at).getTime() - Date.now();
  return Math.max(0, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
}

async function sendOtp(req, res) {
  const mobile = String(req.body?.mobile || '').trim();
  if (!MOBILE_REGEX.test(mobile)) {
    return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
  }

  return res.json({
    success: true,
    mobile,
    message: 'OTP sent successfully (use 123456 for local development)',
  });
}

async function verifyOtp(req, res) {
  const mobile = String(req.body?.mobile || '').trim();
  const otp = String(req.body?.otp || '').trim();

  if (!MOBILE_REGEX.test(mobile)) {
    return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number' });
  }
  if (otp !== MOCK_OTP) {
    return res.status(400).json({ error: 'Invalid OTP. Use 123456 for local dev.' });
  }

  return res.json({
    success: true,
    verified: true,
    mobile,
    message: 'OTP verified',
  });
}

async function sendEmailOtpHandler(req, res) {
  const { email, purpose = 'SHOP_REGISTRATION', shop_name = '' } = req.body || {};
  const isRelayRequest = req.headers['x-cyclepro-relay'] === '1';
  try {
    const result = await sendEmailOtp({ email, purpose, shopName: shop_name, isRelayRequest });
    return res.json(result);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.retry_after_seconds ? { retry_after_seconds: err.retry_after_seconds } : {}),
      });
    }
    console.error('sendEmailOtpHandler error:', err);
    return res.status(500).json({ error: 'Failed to send verification OTP email' });
  }
}

async function verifyEmailOtpHandler(req, res) {
  const { email, purpose = 'SHOP_REGISTRATION', otp } = req.body || {};
  const isRelayRequest = req.headers['x-cyclepro-relay'] === '1';
  try {
    const result = await verifyEmailOtp({ email, purpose, otp, isRelayRequest });
    return res.json(result);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
      });
    }
    console.error('verifyEmailOtpHandler error:', err);
    return res.status(500).json({ error: 'Failed to verify email OTP' });
  }
}

async function register(req, res) {
  const {
    ownerName,
    ownerEmail,
    owner_email,
    email_verification_token,
    mobile,
    shopName,
    shopType = 'Retail',
    gstStatus = 'Regular',
    gstin = '',
    state,
    password,
    license_key = '',
  } = req.body || {};

  const cleanOwnerName = String(ownerName || '').trim();
  const cleanEmail = String(ownerEmail || owner_email || '').trim().toLowerCase();
  const cleanMobile = String(mobile || '').trim();
  const cleanShopName = String(shopName || '').trim();
  const cleanState = String(state || '').trim();
  const cleanGstin = String(gstin || '').trim().toUpperCase();
  const cleanLicenseKey = String(license_key || '').trim().toUpperCase();

  if (cleanLicenseKey && !/^CPRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(cleanLicenseKey)) {
    return res.status(400).json({ error: 'Invalid license key format (expected CPRO-XXXX-XXXX-XXXX)' });
  }

  if (!cleanOwnerName || !cleanMobile || !cleanShopName || !cleanState || !password) {
    return res.status(400).json({ error: 'All required onboarding fields must be provided' });
  }
  if (!MOBILE_REGEX.test(cleanMobile)) {
    return res.status(400).json({ error: 'Invalid 10-digit Indian mobile number' });
  }
  if (!['Retail', 'Wholesale', 'Both'].includes(shopType)) {
    return res.status(400).json({ error: 'Invalid shopType' });
  }
  if (!['Regular', 'Composition', 'Non-GST'].includes(gstStatus)) {
    return res.status(400).json({ error: 'Invalid gstStatus' });
  }
  if (gstStatus !== 'Non-GST' && (!cleanGstin || !GSTIN_REGEX.test(cleanGstin))) {
    return res.status(400).json({ error: 'Valid 15-character GSTIN is required for Regular/Composition GST' });
  }
  if (String(password).length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' });
  }
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Valid owner email address is required' });
  }
  try {
    verifyEmailVerificationToken(email_verification_token, cleanEmail, 'SHOP_REGISTRATION');
  } catch (tokErr) {
    return res.status(tokErr.statusCode || 400).json({ error: tokErr.message });
  }

  const stateCode = STATE_CODE_MAP[cleanState] || '99';
  const gstRegType = mapGstRegistrationType(gstStatus);
  const storedGstin = gstStatus === 'Non-GST' ? null : cleanGstin;

  const ownerId = crypto.randomUUID();
  const shopId = crypto.randomUUID();
  const firmId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const accountId = crypto.randomUUID();
  const licenseId = crypto.randomUUID();

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Prevent duplicate mobile registration
    const existingOwner = await client.query(
      'SELECT id FROM owners WHERE phone = $1 LIMIT 1',
      [cleanMobile]
    );
    if (existingOwner.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'A shop is already registered with this mobile number' });
    }

    // Generate unique shop code e.g. CSM-IND-000001
    const countRes = await client.query('SELECT COUNT(*)::int AS cnt FROM shops');
    const nextNum = (countRes.rows[0]?.cnt || 0) + 1;
    const shopCode = `CSM-IND-${String(nextNum).padStart(6, '0')}`;

    const passwordHash = await bcrypt.hash(String(password), 10);

    // 1. Create Owner
    await client.query(
      `INSERT INTO owners (id, full_name, email, phone, password_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [ownerId, cleanOwnerName, cleanEmail, cleanMobile, passwordHash]
    );

    // 2. Create Shop
    const shopRes = await client.query(
      `INSERT INTO shops (id, owner_id, name, code, phone, email, owner_email, email_verified, state, state_code, shop_type, gst_status, gstin, fy_configured)
       VALUES ($1, $2, $3, $4, $5, $6, $6, TRUE, $7, $8, $9, $10, $11, FALSE)
       RETURNING id, owner_id, name, code AS shop_code, phone, owner_email, email_verified, state, state_code, shop_type, gst_status, gstin, fy_configured, created_at`,
      [shopId, ownerId, cleanShopName, shopCode, cleanMobile, cleanEmail, cleanState, stateCode, shopType, gstStatus, storedGstin]
    );
    const shop = shopRes.rows[0];

    // 3. Set RLS context for shop-scoped inserts
    await client.query("SELECT set_config('app.current_shop_id', $1, true)", [shopId]);

    // 4. Create default Firm
    const firmRes = await client.query(
      `INSERT INTO firms (id, owner_id, legal_name, trade_name, gst_registration_type, gstin, state, state_code, address)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, legal_name, trade_name, gst_registration_type, gstin, state, state_code`,
      [firmId, ownerId, cleanShopName, cleanShopName, gstRegType, storedGstin, cleanState, stateCode, cleanState]
    );
    const firm = firmRes.rows[0];

    // 5. Map Shop -> Firm
    await client.query(
      `INSERT INTO shop_firm_map (id, shop_id, firm_id, is_default)
       VALUES ($1, $2, $3, TRUE)`,
      [crypto.randomUUID(), shopId, firmId]
    );

    // 6. Ensure default OWNER role
    await client.query(
      `INSERT INTO roles (name, description, permissions)
       VALUES ('OWNER', 'Full access across shop & firms', '{"all": true}'::jsonb)
       ON CONFLICT (name) DO NOTHING`
    );
    const roleRes = await client.query(`SELECT id, name FROM roles WHERE name = 'OWNER' LIMIT 1`);
    const role = roleRes.rows[0];

    // 7. Create User
    const userRes = await client.query(
      `INSERT INTO users (id, shop_id, owner_id, role_id, full_name, username, phone, email, email_verified, password_hash)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9)
       RETURNING id, shop_id, owner_id, full_name, username, phone, email, email_verified`,
      [userId, shopId, ownerId, role.id, cleanOwnerName, cleanMobile, cleanMobile, cleanEmail, passwordHash]
    );
    const user = userRes.rows[0];

    // 8. Create user_shop_access
    await client.query(
      `INSERT INTO user_shop_access (id, user_id, shop_id, role_id, is_default)
       VALUES ($1, $2, $3, $4, TRUE)`,
      [crypto.randomUUID(), userId, shopId, role.id]
    );

    // 9. Create default Cash Account
    await client.query(
      `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance, is_default)
       VALUES ($1, $2, $3, 'Main Cash Counter', 'Main Cash Counter', 'CASH', 0, 0, TRUE)`,
      [accountId, shopId, firmId]
    );

    // 10. Create License (Active Paid License if license_key provided, else 7-Day Free Trial)
    let license;
    if (cleanLicenseKey) {
      const poolRes = await client.query(
        `SELECT * FROM license_key_pool WHERE license_key = $1 FOR UPDATE`,
        [cleanLicenseKey]
      );
      if (poolRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'License key not found' });
      }
      const keyRow = poolRes.rows[0];
      if (keyRow.is_revoked) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'This license key has been revoked by Super Admin' });
      }
      if (keyRow.is_redeemed) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This license key has already been redeemed' });
      }
      if (keyRow.target_shop_id) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'This license key was issued for a different shop' });
      }

      const startDate = new Date();
      const expiryDate = new Date(startDate.getTime() + keyRow.duration_days * 24 * 60 * 60 * 1000);
      const expiryIso = expiryDate.toISOString();
      const secret = process.env.JWT_SECRET || 'cyclepro-india-license-secret';
      const offlineHash = crypto
        .createHmac('sha256', secret)
        .update(`${shopId}:${cleanLicenseKey}:${keyRow.plan_type}:${expiryIso}`)
        .digest('hex');

      await client.query(
        `UPDATE license_key_pool
         SET is_redeemed = TRUE, redeemed_shop_id = $1, redeemed_at = NOW()
         WHERE id = $2`,
        [shopId, keyRow.id]
      );
      await client.query(
        `UPDATE shops SET account_type = 'REGISTERED', updated_at = NOW() WHERE id = $1`,
        [shopId]
      );

      const licenseRes = await client.query(
        `INSERT INTO licenses (
           id, owner_id, shop_id, plan_name, plan_type, license_key, status,
           trial_starts_at, trial_ends_at, start_date, expiry_date,
           max_users, max_devices, offline_token_hash, last_validated_at, activated_by, updated_at
         )
         VALUES ($1, $2, $3, $4, $4, $5, 'ACTIVE', $6, $7, $6, $7, $8, $9, $10, NOW(), $11, NOW())
         RETURNING id, plan_name, plan_type, license_key, status, start_date, expiry_date, trial_starts_at, trial_ends_at`,
        [
          licenseId,
          ownerId,
          shopId,
          keyRow.plan_type,
          cleanLicenseKey,
          startDate.toISOString(),
          expiryIso,
          keyRow.max_users,
          keyRow.max_devices,
          offlineHash,
          userId,
        ]
      );
      license = licenseRes.rows[0];
      shop.account_type = 'REGISTERED';

      await client.query(
        `INSERT INTO license_history (id, shop_id, license_key, plan_type, duration_days, start_date, expiry_date, action, activated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'ACTIVATED', $8)`,
        [crypto.randomUUID(), shopId, cleanLicenseKey, keyRow.plan_type, keyRow.duration_days, startDate.toISOString(), expiryIso, userId]
      );
    } else {
      const licenseRes = await client.query(
        `INSERT INTO licenses (id, owner_id, shop_id, plan_name, status, trial_starts_at, trial_ends_at)
         VALUES ($1, $2, $3, 'TRIAL_7_DAY', 'TRIAL', NOW(), NOW() + INTERVAL '7 days')
         RETURNING id, plan_name, status, trial_starts_at, trial_ends_at`,
        [licenseId, ownerId, shopId]
      );
      license = licenseRes.rows[0];
    }

    // 11. Auto-seed Standard Indian Cycle Catalog Presets for the new shop
    await client.query(`SELECT set_config('app.current_shop_id', $1, true)`, [shopId]);
    await seedMasterDefaultsWithClient(client, shopId);

    // 12. Enqueue sync_queue record for offline-first cloud sync
    await client.query(
      `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
       VALUES ($1, $2, 'shop_onboarding', $3, 'INSERT', $4::jsonb, 'PENDING')`,
      [
        crypto.randomUUID(),
        shopId,
        shopId,
        JSON.stringify({ ownerId, shopId, firmId, userId, shopCode }),
      ]
    );

    await client.query('COMMIT');

    const token = signAuthToken({
      userId,
      ownerId,
      shopId,
      firmId,
      role: role.name,
    });

    return res.status(201).json({
      token,
      user: { ...user, role: role.name },
      shop,
      firm,
      license: {
        ...license,
        trial_days_remaining: computeTrialDaysRemaining(license),
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Registration failed. Please try again.' });
  } finally {
    client.release();
  }
}

async function login(req, res) {
  const hasExplicitEmail = req.body?.email !== undefined;
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const identifier = String(req.body?.mobile || req.body?.email || req.body?.identifier || '').trim();
  const password = String(req.body?.password || '');

  if (!identifier || !password.trim()) {
    return res.status(400).json({ error: 'Email / mobile and password are required' });
  }
  if (hasExplicitEmail && !EMAIL_REGEX.test(rawEmail)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }

  const client = await pool.connect();
  try {
    // 1. Check Super Admin first (by trimmed email) without revealing admin existence on failure
    const saRes = await client.query(
      `SELECT id, full_name, email, mobile, password_hash, is_active
       FROM super_admins
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [identifier]
    );
    const saRow = saRes.rows[0] || null;
    if (saRow && saRow.is_active) {
      const saMatch = await bcrypt.compare(password, saRow.password_hash);
      if (saMatch) {
        await client.query(`UPDATE super_admins SET last_login_at = NOW() WHERE id = $1`, [saRow.id]);
        const saToken = jwt.sign(
          {
            super_admin_id: saRow.id,
            full_name: saRow.full_name,
            email: saRow.email,
            role: 'SUPER_ADMIN',
          },
          JWT_SECRET,
          { expiresIn: '8h' }
        );
        return res.json({
          token: saToken,
          role: 'SUPER_ADMIN',
          redirect_to: '/super-admin',
          super_admin: {
            id: saRow.id,
            full_name: saRow.full_name,
            email: saRow.email,
            mobile: saRow.mobile,
          },
        });
      }
    }

    // 2. Check Shop Users (OWNER / STAFF) — also handles dual-role email with separate owner password
    const userQuery = await client.query(
      `SELECT u.id, u.shop_id, u.owner_id, u.role_id, u.full_name, u.username, u.phone, u.email,
              u.password_hash, u.failed_attempts, u.locked_until, u.is_active,
              r.name AS role_name
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE u.phone = $1 OR u.username = $1 OR LOWER(COALESCE(u.email, '')) = LOWER($1)
       LIMIT 1`,
      [identifier]
    );

    if (userQuery.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const userRow = userQuery.rows[0];
    if (!userRow.is_active) {
      return res.status(403).json({ error: 'User account is disabled' });
    }

    // Check 15-minute lockout
    if (userRow.locked_until && new Date(userRow.locked_until) > new Date()) {
      const minsLeft = Math.ceil((new Date(userRow.locked_until).getTime() - Date.now()) / 60000);
      return res.status(423).json({
        error: `Account locked due to 5 failed attempts. Try again in ${minsLeft} minute(s).`,
        locked_until: userRow.locked_until,
      });
    }

    const isMatch = await bcrypt.compare(password, userRow.password_hash);
    if (!isMatch) {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.current_shop_id', $1, true)", [userRow.shop_id]);
      const nextAttempts = (userRow.failed_attempts || 0) + 1;
      const shouldLock = nextAttempts >= 5;
      await client.query(
        `UPDATE users
         SET failed_attempts = $1,
             locked_until = CASE WHEN $2 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
             updated_at = NOW()
         WHERE id = $3`,
        [nextAttempts, shouldLock, userRow.id]
      );
      await client.query('COMMIT');

      if (shouldLock) {
        return res.status(423).json({
          error: 'Account locked for 15 minutes after 5 failed login attempts.',
        });
      }
      return res.status(401).json({
        error: 'Invalid email or password',
      });
    }

    // Successful login: reset lockout, record device, and fetch shop/firm/license context
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_shop_id', $1, true)", [userRow.shop_id]);

    await client.query(
      `UPDATE users
       SET failed_attempts = 0, locked_until = NULL, last_login_at = NOW(), updated_at = NOW()
       WHERE id = $1`,
      [userRow.id]
    );

    const userAgent = req.headers['user-agent'] || 'unknown';
    const ipAddress = req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const deviceName = String(req.body?.deviceName || 'Desktop App').slice(0, 150);
    const isMobile = Boolean(req.body?.isMobile);

    let assignedDeviceId = null;

    if (isMobile) {
      const mobileDevRes = await client.query(
        `SELECT id, is_active, COALESCE(approval_status, 'APPROVED') AS approval_status
         FROM user_devices
         WHERE shop_id = $1 AND user_id = $2 AND device_name = $3
         ORDER BY last_login_at DESC
         LIMIT 1`,
        [userRow.shop_id, userRow.id, deviceName]
      );
      const existingMobile = mobileDevRes.rows[0] || null;
      if (existingMobile && existingMobile.is_active && existingMobile.approval_status === 'APPROVED') {
        assignedDeviceId = existingMobile.id;
        await client.query(`UPDATE user_devices SET last_login_at = NOW(), ip_address = $1 WHERE id = $2`, [
          ipAddress,
          assignedDeviceId,
        ]);
      } else {
        const pendingDeviceId = existingMobile?.id || crypto.randomUUID();
        if (existingMobile) {
          await client.query(
            `UPDATE user_devices
             SET is_active = FALSE, approval_status = 'PENDING', logged_out_at = NULL,
                 last_login_at = NOW(), ip_address = $1, user_agent = $2,
                 approved_by = NULL, approved_at = NULL
             WHERE id = $3`,
            [ipAddress, userAgent, pendingDeviceId]
          );
        } else {
          await client.query(
            `INSERT INTO user_devices (id, user_id, shop_id, device_name, user_agent, ip_address, is_active, approval_status, last_login_at)
             VALUES ($1, $2, $3, $4, $5, $6, FALSE, 'PENDING', NOW())`,
            [pendingDeviceId, userRow.id, userRow.shop_id, deviceName, userAgent, ipAddress]
          );
        }
        await client.query('COMMIT');
        const pendingToken = jwt.sign(
          {
            user_id: userRow.id,
            shop_id: userRow.shop_id,
            device_id: pendingDeviceId,
            purpose: 'mobile_approval_poll',
          },
          JWT_SECRET,
          { expiresIn: '2h' }
        );
        return res.status(202).json({
          pending_approval: true,
          approval_status: 'PENDING',
          device_id: pendingDeviceId,
          device_name: deviceName,
          pending_token: pendingToken,
          message:
            'Approval required: Ask Shop Owner to approve this device on CyclePro Desktop (Settings → Mobile App Pairing & Sync).',
        });
      }
    } else {
      // Enforce max_devices license limit (allow re-login from same device_name/user_agent)
      const licLimitRes = await client.query(
        `SELECT max_devices FROM licenses WHERE shop_id = $1 LIMIT 1`,
        [userRow.shop_id]
      );
      const maxDevices = licLimitRes.rows[0]?.max_devices || 5;
      const activeDevRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM user_devices WHERE shop_id = $1 AND is_active = TRUE`,
        [userRow.shop_id]
      );
      const existingDevRes = await client.query(
        `SELECT id FROM user_devices WHERE shop_id = $1 AND user_id = $2 AND device_name = $3 AND is_active = TRUE LIMIT 1`,
        [userRow.shop_id, userRow.id, deviceName]
      );
      if (existingDevRes.rows.length > 0) {
        await client.query(`UPDATE user_devices SET last_login_at = NOW(), ip_address = $1 WHERE id = $2`, [
          ipAddress,
          existingDevRes.rows[0].id,
        ]);
      } else if ((activeDevRes.rows[0]?.cnt || 0) >= maxDevices) {
        await client.query('ROLLBACK');
        return res.status(403).json({
          error: `Device limit reached (${maxDevices} active devices max). Force-logout an unused device or upgrade your license.`,
        });
      } else {
        await client.query(
          `INSERT INTO user_devices (id, user_id, shop_id, device_name, user_agent, ip_address, last_login_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
          [crypto.randomUUID(), userRow.id, userRow.shop_id, deviceName, userAgent, ipAddress]
        );
      }
    }

    const shopRes = await client.query(
      `SELECT id, owner_id, name, code AS shop_code, phone, state, state_code, shop_type, gst_status, gstin
       FROM shops WHERE id = $1`,
      [userRow.shop_id]
    );
    const shop = shopRes.rows[0];

    const firmRes = await client.query(
      `SELECT f.id, f.legal_name, f.trade_name, f.gst_registration_type, f.gstin, f.state, f.state_code
       FROM shop_firm_map sfm
       JOIN firms f ON f.id = sfm.firm_id
       WHERE sfm.shop_id = $1
       ORDER BY sfm.is_default DESC, f.created_at ASC
       LIMIT 1`,
      [userRow.shop_id]
    );
    const firm = firmRes.rows[0] || null;

    const licenseRes = await client.query(
      `SELECT id, plan_name, status, trial_starts_at, trial_ends_at
       FROM licenses
       WHERE shop_id = $1
       LIMIT 1`,
      [userRow.shop_id]
    );
    const license = licenseRes.rows[0] || null;

    await client.query('COMMIT');

    const token = signAuthToken({
      userId: userRow.id,
      ownerId: userRow.owner_id,
      shopId: userRow.shop_id,
      firmId: firm?.id || null,
      role: userRow.role_name,
      ...(assignedDeviceId ? { deviceId: assignedDeviceId } : {}),
    });

    return res.json({
      token,
      ...(assignedDeviceId ? { device_id: assignedDeviceId } : {}),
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
      license: license
        ? { ...license, trial_days_remaining: computeTrialDaysRemaining(license) }
        : null,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Login error:', err);
    return res.status(500).json({ error: 'Login failed. Please try again.' });
  } finally {
    client.release();
  }
}

async function getMe(req, res) {
  try {
    const { user_id: userId, shop_id: shopId, owner_id: ownerId } = req.user;

    const data = await withShopRls(shopId, async (client) => {
      const userRes = await client.query(
        `SELECT u.id, u.shop_id, u.owner_id, u.full_name, u.username, u.phone, r.name AS role
         FROM users u
         JOIN roles r ON r.id = u.role_id
         WHERE u.id = $1
         LIMIT 1`,
        [userId]
      );

      const access = await getUserAccessContext(client, userId);

      const shopsRes = await client.query(
        `SELECT s.id, s.name, s.code AS shop_code, s.shop_type, s.gst_status, s.gstin, s.state, s.state_code,
                COALESCE(s.fy_configured, TRUE) AS fy_configured,
                o.full_name AS owner_name,
                COALESCE(usa.is_default, FALSE) AS is_default
         FROM shops s
         LEFT JOIN owners o ON o.id = s.owner_id
         LEFT JOIN user_shop_access usa ON usa.shop_id = s.id AND usa.user_id = $1
         WHERE s.id = $2 OR s.owner_id = $3
         ORDER BY is_default DESC, s.created_at ASC`,
        [userId, shopId, ownerId || null]
      );

      const firmsRes = await client.query(
        `SELECT f.*, sfm.is_default
         FROM shop_firm_map sfm
         JOIN firms f ON f.id = sfm.firm_id
         WHERE sfm.shop_id = $1
         ORDER BY sfm.is_default DESC, f.created_at ASC`,
        [shopId]
      );

      const licenseRes = await client.query(
        `SELECT id, plan_name, status, trial_starts_at, trial_ends_at
         FROM licenses
         WHERE shop_id = $1
         LIMIT 1`,
        [shopId]
      );

      const license = licenseRes.rows[0] || null;

      return {
        user: userRes.rows[0]
          ? {
              ...userRes.rows[0],
              permissions: access.permissions,
              can_view_profit: access.canViewProfit,
              can_view_purchase_price: access.canViewPurchasePrice,
            }
          : null,
        active_shop: shopsRes.rows.find((s) => s.id === shopId) || shopsRes.rows[0] || null,
        active_firm_id: req.user.firm_id || firmsRes.rows[0]?.id || null,
        shops: shopsRes.rows,
        firms: firmsRes.rows,
        license: license
          ? { ...license, trial_days_remaining: computeTrialDaysRemaining(license) }
          : null,
      };
    });

    if (!data.user) {
      return res.status(404).json({ error: 'User not found' });
    }

    return res.json(data);
  } catch (err) {
    console.error('getMe error:', err);
    return res.status(500).json({ error: 'Failed to load profile' });
  }
}

async function requestShopClosure(req, res) {
  const { shop_id: shopId, user_id: userId, role } = req.user;
  const reason = String(req.body?.reason || '').trim();

  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Only the shop Owner can request shop closure' });
  }
  if (!reason) {
    return res.status(400).json({ error: 'Reason for shop closure is required' });
  }

  const reqId = crypto.randomUUID();
  try {
    const closure = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO shop_closure_requests (id, shop_id, requested_by, reason, status)
         VALUES ($1, $2, $3, $4, 'PENDING')
         RETURNING *`,
        [reqId, shopId, userId, reason]
      );
      await client.query(
        `INSERT INTO sync_queue (id, shop_id, entity_type, table_name, entity_id, record_id, operation, payload, payload_json, status)
         VALUES ($1, $2, 'shop_closure_requests', 'shop_closure_requests', $3, $3, 'INSERT', $4::jsonb, $4::jsonb, 'PENDING')`,
        [crypto.randomUUID(), shopId, reqId, JSON.stringify(r.rows[0])]
      );
      return r.rows[0];
    });
    return res.status(201).json({ closure_request: closure });
  } catch (err) {
    console.error('requestShopClosure error:', err);
    return res.status(500).json({ error: 'Failed to submit shop closure request' });
  }
}

async function switchShop(req, res) {
  const { user_id: userId, owner_id: ownerId, role } = req.user;
  const targetShopId = String(req.body?.shop_id || '').trim();

  if (!targetShopId) {
    return res.status(400).json({ error: 'shop_id is required' });
  }

  try {
    const authorizedShopId = await resolveAuthorizedShopId(req.user, targetShopId);
    const result = await withShopRls(authorizedShopId, async (client) => {
      const shopRes = await client.query(
        `SELECT id, owner_id, name, code AS shop_code, phone, state, state_code, shop_type, gst_status, gstin
         FROM shops WHERE id = $1 LIMIT 1`,
        [authorizedShopId]
      );
      const firmRes = await client.query(
        `SELECT f.id, f.legal_name, f.trade_name, f.gst_registration_type, f.gstin, f.state, f.state_code
         FROM shop_firm_map sfm
         JOIN firms f ON f.id = sfm.firm_id
         WHERE sfm.shop_id = $1
         ORDER BY sfm.is_default DESC, f.created_at ASC
         LIMIT 1`,
        [authorizedShopId]
      );
      return {
        shop: shopRes.rows[0] || null,
        firm: firmRes.rows[0] || null,
      };
    });

    if (!result.shop) {
      return res.status(404).json({ error: 'Shop not found' });
    }

    const token = signAuthToken({
      userId,
      ownerId,
      shopId: authorizedShopId,
      firmId: result.firm?.id || null,
      role,
    });

    return res.json({
      token,
      active_shop: result.shop,
      active_firm_id: result.firm?.id || null,
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('switchShop error:', err);
    return res.status(500).json({ error: 'Failed to switch shop' });
  }
}

async function startFreeTrial(req, res) {
  const client = await pool.connect();
  const ownerId = crypto.randomUUID();
  const shopId = crypto.randomUUID();
  const firmId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const licenseId = crypto.randomUUID();

  try {
    await client.query('BEGIN');

    const randSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const shopCode = `CSM-DEMO-${randSuffix}`;
    const demoPhone = `999${Math.floor(1000000 + Math.random() * 8999999)}`;
    const passwordHash = await bcrypt.hash('Demo@123', 10);

    await client.query(
      `INSERT INTO owners (id, full_name, email, phone, password_hash)
       VALUES ($1, 'Demo Owner', NULL, $2, $3)`,
      [ownerId, demoPhone, passwordHash]
    );

    const shopRes = await client.query(
      `INSERT INTO shops (
         id, owner_id, name, code, phone, city, state, state_code, shop_type, gst_status, account_type, demo_seeded
       )
       VALUES ($1, $2, 'Demo Cycle Mart', $3, $4, 'Pune', 'Maharashtra', '27', 'Retail', 'Regular', 'TRIAL_DEMO', TRUE)
       RETURNING id, owner_id, name, code AS shop_code, phone, city, state, state_code, shop_type, gst_status, account_type, demo_seeded, created_at`,
      [shopId, ownerId, shopCode, demoPhone]
    );
    const shop = shopRes.rows[0];

    await client.query("SELECT set_config('app.current_shop_id', $1, true)", [shopId]);

    const firmRes = await client.query(
      `INSERT INTO firms (id, owner_id, legal_name, trade_name, gst_registration_type, gstin, state, state_code, address)
       VALUES ($1, $2, 'Demo Cycle Mart', 'Demo Cycle Mart', 'REGULAR', '27AABCD1234F1Z5', 'Maharashtra', '27', 'Pune, Maharashtra')
       RETURNING id, legal_name, trade_name, gst_registration_type, gstin, state, state_code`,
      [firmId, ownerId]
    );
    const firm = firmRes.rows[0];

    await client.query(
      `INSERT INTO shop_firm_map (id, shop_id, firm_id, is_default)
       VALUES ($1, $2, $3, TRUE)`,
      [crypto.randomUUID(), shopId, firmId]
    );

    await client.query(
      `INSERT INTO roles (name, description, permissions)
       VALUES ('OWNER', 'Full access across shop & firms', '{"all": true}'::jsonb)
       ON CONFLICT (name) DO NOTHING`
    );
    const roleRes = await client.query(`SELECT id, name FROM roles WHERE name = 'OWNER' LIMIT 1`);
    const role = roleRes.rows[0];

    const userRes = await client.query(
      `INSERT INTO users (id, shop_id, owner_id, role_id, full_name, username, phone, password_hash)
       VALUES ($1, $2, $3, $4, 'Demo Owner', $5, $5, $6)
       RETURNING id, shop_id, owner_id, full_name, username, phone`,
      [userId, shopId, ownerId, role.id, demoPhone, passwordHash]
    );
    const user = userRes.rows[0];

    await client.query(
      `INSERT INTO user_shop_access (id, user_id, shop_id, role_id, is_default)
       VALUES ($1, $2, $3, $4, TRUE)`,
      [crypto.randomUUID(), userId, shopId, role.id]
    );

    await client.query(
      `INSERT INTO accounts (id, shop_id, firm_id, name, account_name, account_type, opening_balance, current_balance, is_default)
       VALUES ($1, $2, $3, 'Main Cash Counter', 'Main Cash Counter', 'CASH', 25000, 25000, TRUE),
              ($4, $2, $3, 'Shop UPI QR', 'Shop UPI QR', 'UPI', 15000, 15000, FALSE)`,
      [crypto.randomUUID(), shopId, firmId, crypto.randomUUID()]
    );

    const licenseKey = `CPRO-TRIAL-${randSuffix.slice(0, 4)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const licenseRes = await client.query(
      `INSERT INTO licenses (
         id, owner_id, shop_id, license_key, plan_name, plan_type, status,
         trial_starts_at, trial_ends_at, start_date, expiry_date, max_users, max_devices
       )
       VALUES ($1, $2, $3, $4, 'TRIAL_7D', 'TRIAL_7D', 'ACTIVE', NOW(), NOW() + INTERVAL '7 days', NOW(), NOW() + INTERVAL '7 days', 3, 2)
       RETURNING *`,
      [licenseId, ownerId, shopId, licenseKey]
    );

    // Pre-seed Demo Company Catalog, Stock Units (with Frame Numbers), Supplier & Customer
    await client.query(`SELECT set_config('app.current_shop_id', $1, true)`, [shopId]);
    await seedMasterDefaultsWithClient(client, shopId);

    const catBikeId = crypto.randomUUID();
    await client.query(
      `INSERT INTO categories (id, shop_id, name, is_e_cycle_category, is_active)
       VALUES ($1, $2, 'Standard Bicycles', FALSE, TRUE)
       ON CONFLICT (shop_id, name) DO NOTHING`,
      [catBikeId, shopId]
    );
    const catLookupRes = await client.query(
      `SELECT id, name FROM categories WHERE shop_id = $1 AND name IN ('Standard Bicycles', 'E-Cycles')`,
      [shopId]
    );
    const resolvedBikeCatId = catLookupRes.rows.find((r) => r.name === 'Standard Bicycles')?.id || catBikeId;
    const catEBikeId = catLookupRes.rows.find((r) => r.name === 'E-Cycles')?.id || resolvedBikeCatId;

    const compId = crypto.randomUUID();
    await client.query(
      `INSERT INTO companies (id, shop_id, name, is_active) VALUES ($1, $2, 'CyclePro Demo Brands', TRUE)`,
      [compId, shopId]
    );

    const bHeroId = crypto.randomUUID();
    const bFireId = crypto.randomUUID();
    const bTataId = crypto.randomUUID();
    await client.query(
      `INSERT INTO brands (id, shop_id, company_id, name, is_active)
       VALUES ($1, $4, $5, 'Hero', TRUE),
              ($2, $4, $5, 'Firefox', TRUE),
              ($3, $4, $5, 'Tata Stryder', TRUE)`,
      [bHeroId, bFireId, bTataId, shopId, compId]
    );

    const m1Id = crypto.randomUUID();
    const m2Id = crypto.randomUUID();
    const m3Id = crypto.randomUUID();
    await client.query(
      `INSERT INTO cycle_models (
         id, shop_id, company_id, brand_id, category_id, name,
         is_e_cycle, is_electric, hsn_code, gst_rate, warranty_months, unit_uqc,
         variant_size, variant_color, gear_type, is_active
       )
       VALUES
         ($1, $4, $5, $6, $9, 'Hero Sprint 26T', FALSE, FALSE, '87120010', 5.00, 12, 'PCS', '26T', 'Neon Red', 'SINGLE_SPEED', TRUE),
         ($2, $4, $5, $7, $9, 'Firefox Bad Attitude 29T', FALSE, FALSE, '87120010', 12.00, 12, 'PCS', '29T', 'Matte Black', 'MULTI_GEAR', TRUE),
         ($3, $4, $5, $8, $10, 'Tata Stryder E-Cycle', TRUE, TRUE, '87116010', 5.00, 24, 'PCS', '27.5T', 'Electric Blue', 'ELECTRIC', TRUE)`,
      [m1Id, m2Id, m3Id, shopId, compId, bHeroId, bFireId, bTataId, resolvedBikeCatId, catEBikeId]
    );

    const v1Id = crypto.randomUUID();
    const v2Id = crypto.randomUUID();
    const v3Id = crypto.randomUUID();
    await client.query(
      `INSERT INTO cycle_variants (
         id, shop_id, model_id, size, wheel_size, color, sku_code, sku,
         mrp, default_selling_price, min_stock_alert, is_active
       )
       VALUES
         ($1, $4, $5, '26T', '26T', 'Neon Red', 'DEMO-HERO-26T', 'DEMO-HERO-26T', 9500, 8800, 2, TRUE),
         ($2, $4, $6, '29T', '29T', 'Matte Black', 'DEMO-FIRE-29T', 'DEMO-FIRE-29T', 24500, 22900, 2, TRUE),
         ($3, $4, $7, '27.5T', '27.5T', 'Electric Blue', 'DEMO-TATA-ECYCLE', 'DEMO-TATA-ECYCLE', 34999, 32500, 1, TRUE)`,
      [v1Id, v2Id, v3Id, shopId, m1Id, m2Id, m3Id]
    );

    await client.query(
      `INSERT INTO cycle_units (
         id, shop_id, firm_id, variant_id, frame_number, hsn_code,
         battery_no, charger_no, motor_no, battery_serial, charger_serial, motor_serial,
         purchase_price, gst_amount, transport_cost, fitting_cost, lock_bell_cost, accessories_cost,
         mrp, selling_price, condition, status, notes
       )
       VALUES
         ($1, $5, $6, $7, $10, '87120010', NULL, NULL, NULL, NULL, NULL, NULL, 7100, 355, 150, 100, 150, 150, 9500, 8800, 'NEW', 'AVAILABLE', 'Demo Seeded Unit'),
         ($2, $5, $6, $7, $11, '87120010', NULL, NULL, NULL, NULL, NULL, NULL, 7100, 355, 150, 100, 150, 150, 9500, 8800, 'NEW', 'AVAILABLE', 'Demo Seeded Unit'),
         ($3, $5, $6, $8, $12, '87120010', NULL, NULL, NULL, NULL, NULL, NULL, 18500, 2220, 200, 150, 150, 150, 24500, 22900, 'NEW', 'AVAILABLE', 'Demo Seeded Unit'),
         ($4, $5, $6, $9, $13, '87116010', 'BAT-DEMO-901', 'CHG-DEMO-901', 'MOT-DEMO-901', 'BAT-DEMO-901', 'CHG-DEMO-901', 'MOT-DEMO-901', 26500, 1325, 300, 200, 200, 200, 34999, 32500, 'NEW', 'AVAILABLE', 'Demo Seeded E-Cycle')`,
      [
        crypto.randomUUID(),
        crypto.randomUUID(),
        crypto.randomUUID(),
        crypto.randomUUID(),
        shopId,
        firmId,
        v1Id,
        v2Id,
        v3Id,
        `DEMO-${randSuffix}-01`,
        `DEMO-${randSuffix}-02`,
        `DEMO-${randSuffix}-03`,
        `DEMO-${randSuffix}-E4`,
      ]
    );

    await client.query(
      `INSERT INTO suppliers (id, shop_id, supplier_name, name, phone, city, state, state_code, supplier_type, supply_scope, is_active)
       VALUES ($1, $2, 'Bharat Cycle Distributors (Demo)', 'Bharat Cycle Distributors (Demo)', '9820011223', 'Mumbai', 'Maharashtra', '27', 'Distributor', 'BOTH', TRUE)`,
      [crypto.randomUUID(), shopId]
    );

    const spSupId = crypto.randomUUID();
    await client.query(
      `INSERT INTO suppliers (id, shop_id, supplier_name, name, phone, city, state, state_code, supplier_type, supply_scope, is_active)
       VALUES ($1, $2, 'Pune Spares & Accessories (Demo)', 'Pune Spares & Accessories (Demo)', '9820011224', 'Pune', 'Maharashtra', '27', 'Wholesaler', 'SPARE_PARTS', TRUE)`,
      [spSupId, shopId]
    );

    const sp1Id = crypto.randomUUID();
    const sp2Id = crypto.randomUUID();
    const sp3Id = crypto.randomUUID();
    await client.query(
      `INSERT INTO spare_parts (id, shop_id, sku, name, alias, unit_code, pack_qty, allow_pair_split, purchase_price, selling_price, stock_qty)
       VALUES
         ($1, $4, 'DEMO-SP-BELL', 'Brass Cycle Bell', 'Ghanti', 'PC', 1, FALSE, 45, 85, 20),
         ($2, $4, 'DEMO-SP-PEDAL', 'Alloy Pedal Pair', 'Pedal', 'PR', 2, TRUE, 180, 320, 12),
         ($3, $4, 'DEMO-SP-TUBE', '26T Butyl Tube', 'Tube', 'PC', 1, FALSE, 95, 165, 15)
       ON CONFLICT (shop_id, sku) DO NOTHING`,
      [sp1Id, sp2Id, sp3Id, shopId]
    );

    const demoGrnId = crypto.randomUUID();
    await client.query(
      `INSERT INTO spare_part_grns (
         id, shop_id, supplier_id, grn_no, invoice_number, gst_mode, subtotal, gst_total, total_amount, payment_status, status, idempotency_key, created_by
       ) VALUES ($1,$2,$3,$4,'DEMO-SP-INV-01','REGULAR',3060,550.80,3610.80,'UNPAID','POSTED',$5,$6)
       ON CONFLICT (shop_id, idempotency_key) DO NOTHING`,
      [demoGrnId, shopId, spSupId, `SPGRN-DEMO-${randSuffix}`, `demo-grn-${shopId}`, userId]
    );
    await client.query(
      `INSERT INTO spare_part_grn_items (id, shop_id, grn_id, spare_part_id, unit_code, qty, purchase_price, gst_rate, gst_amount, line_total)
       VALUES ($1,$2,$3,$4,'PC',20,45,18,162,1062)`,
      [crypto.randomUUID(), shopId, demoGrnId, sp1Id]
    );

    await client.query(
      `INSERT INTO customers (id, shop_id, name, full_name, phone, mobile, city, state, is_active)
       VALUES ($1, $2, 'Aarav Kulkarni (Demo)', 'Aarav Kulkarni (Demo)', '9822011223', '9822011223', 'Pune', 'Maharashtra', TRUE)`,
      [crypto.randomUUID(), shopId]
    );

    await client.query('COMMIT');

    const token = signAuthToken({
      userId,
      ownerId,
      shopId,
      firmId,
      role: 'OWNER',
    });

    return res.status(201).json({
      token,
      user: { ...user, role: 'OWNER' },
      active_shop: shop,
      active_firm_id: firm.id,
      license: licenseRes.rows[0],
      demo_seeded: true,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('startFreeTrial error:', err);
    return res.status(500).json({ error: 'Failed to start instant free trial' });
  } finally {
    client.release();
  }
}

async function convertTrialToRegistered(req, res) {
  const { shop_id: shopId, user_id: userId, owner_id: ownerId, role } = req.user;
  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Only Owner can convert a trial shop into a registered shop' });
  }
  const {
    shop_name,
    owner_name = '',
    owner_email = '',
    email_verification_token = '',
    address = '',
    city = 'Pune',
    state = 'Maharashtra',
    gst_status = 'Regular',
    gstin = '',
    phone = '',
  } = req.body || {};

  const cleanName = String(shop_name || '').trim();
  const cleanOwnerName = String(owner_name || '').trim();
  const cleanEmail = String(owner_email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').trim();
  const cleanAddress = String(address || '').trim();
  if (!cleanName) {
    return res.status(400).json({ error: 'shop_name is required to register your shop' });
  }
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Valid owner_email is required to register your shop' });
  }
  try {
    verifyEmailVerificationToken(email_verification_token, cleanEmail, 'SHOP_REGISTRATION');
  } catch (tokErr) {
    return res.status(tokErr.statusCode || 400).json({ error: tokErr.message });
  }

  const stateCode = STATE_CODE_MAP[state] || '27';
  const cleanGstin = gst_status === 'Non-GST' ? null : String(gstin || '').trim().toUpperCase() || null;

  try {
    const result = await withShopRls(shopId, async (client) => {
      if (cleanPhone) {
        const dupPhone = await client.query(
          `SELECT id FROM users WHERE phone = $1 AND id != $2 LIMIT 1`,
          [cleanPhone, userId]
        );
        if (dupPhone.rows.length > 0) {
          const err = new Error('This mobile number is already registered to another account.');
          err.statusCode = 409;
          throw err;
        }
      }

      const r = await client.query(
        `UPDATE shops
         SET name = $1,
             legal_name = $1,
             address = COALESCE(NULLIF($2, ''), address),
             city = $3,
             state = $4,
             state_code = $5,
             gst_status = $6,
             gstin = $7,
             phone = COALESCE(NULLIF($8, ''), phone),
             email = $9,
             owner_email = $9,
             email_verified = TRUE,
             account_type = 'REGISTERED',
             fy_configured = FALSE,
             updated_at = NOW()
         WHERE id = $10
         RETURNING id, name, code AS shop_code, address, city, state, gst_status, gstin, phone, owner_email, email_verified, account_type, fy_configured`,
        [
          cleanName,
          cleanAddress,
          String(city).trim(),
          String(state).trim(),
          stateCode,
          gst_status,
          cleanGstin,
          cleanPhone,
          cleanEmail,
          shopId,
        ]
      );
      if (r.rows.length === 0) return null;

      let updatedUser = null;
      if (userId) {
        const uRes = await client.query(
          `UPDATE users
           SET email = $1,
               email_verified = TRUE,
               full_name = COALESCE(NULLIF($2, ''), full_name),
               phone = COALESCE(NULLIF($3, ''), phone),
               updated_at = NOW()
           WHERE id = $4
           RETURNING id, shop_id, owner_id, full_name, username, phone, email, email_verified`,
          [cleanEmail, cleanOwnerName, cleanPhone, userId]
        );
        updatedUser = uRes.rows[0] ? { ...uRes.rows[0], role } : null;
      }
      if (ownerId) {
        await client.query(
          `UPDATE owners
           SET email = $1,
               full_name = COALESCE(NULLIF($2, ''), full_name),
               phone = COALESCE(NULLIF($3, ''), phone),
               updated_at = NOW()
           WHERE id = $4`,
          [cleanEmail, cleanOwnerName, cleanPhone, ownerId]
        );
        await client.query(
          `UPDATE firms
           SET legal_name = $1,
               trade_name = $1,
               state = $2,
               state_code = $3,
               address = COALESCE(NULLIF($4, ''), address),
               gstin = COALESCE($5, gstin),
               updated_at = NOW()
           WHERE (
             id IN (SELECT firm_id FROM shop_firm_map WHERE shop_id = $7 AND is_default = TRUE)
             OR (owner_id = $6 AND LOWER(TRIM(COALESCE(legal_name, ''))) IN ('demo', 'demo cycle works', 'demo cycle mart'))
           )`,
          [cleanName, String(state).trim(), stateCode, cleanAddress, cleanGstin, ownerId, shopId]
        );
      }

      const firmsRes = await client.query(
        `SELECT f.*, sfm.is_default
         FROM firms f
         JOIN shop_firm_map sfm ON sfm.firm_id = f.id
         WHERE sfm.shop_id = $1
         ORDER BY sfm.is_default DESC, f.created_at ASC`,
        [shopId]
      );

      return {
        shop: {
          ...r.rows[0],
          owner_name: cleanOwnerName || updatedUser?.full_name || 'Owner',
        },
        user: updatedUser,
        firms: firmsRes.rows,
      };
    });
    if (!result) return res.status(404).json({ error: 'Shop not found' });

    const refreshedToken = signAuthToken({
      userId,
      ownerId,
      shopId,
      firmId: req.user.firm_id || null,
      role,
    });
    return res.json({
      shop: result.shop,
      active_shop: result.shop,
      firms: result.firms,
      user: result.user,
      token: refreshedToken,
    });
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('convertTrialToRegistered error:', err);
    return res.status(500).json({ error: 'Failed to convert trial shop' });
  }
}

async function forgotPassword(req, res) {
  const identifier = String(
    req.body?.email_or_mobile || req.body?.email || req.body?.mobile || req.body?.identifier || ''
  ).trim();

  if (!identifier) {
    return res.status(400).json({ error: 'Email or mobile number is required' });
  }

  try {
    const uRes = await pool.query(
      `SELECT u.id, u.shop_id, u.full_name, u.phone, COALESCE(NULLIF(u.email, ''), s.owner_email) AS target_email
       FROM users u
       LEFT JOIN shops s ON s.id = u.shop_id
       WHERE u.phone = $1 OR u.username = $1 OR LOWER(COALESCE(u.email, '')) = LOWER($1)
       LIMIT 1`,
      [identifier]
    );
    if (uRes.rows.length === 0) {
      return res.status(404).json({ error: 'No account found with that email or mobile number' });
    }
    const user = uRes.rows[0];
    const targetEmail = String(user.target_email || '').trim().toLowerCase();
    if (!targetEmail || !EMAIL_REGEX.test(targetEmail)) {
      return res.status(400).json({
        error: 'No verified email address is linked to this account. Please contact your Shop Owner or Super Admin.',
      });
    }

    const isRelayRequest = req.headers['x-cyclepro-relay'] === '1';
    const otpResult = await sendEmailOtp({
      email: targetEmail,
      purpose: 'PASSWORD_RESET',
      isRelayRequest,
    });
    const delivered = otpResult.delivery_mode === 'SMTP' || otpResult.delivery_mode === 'CLOUD_SMTP_RELAY';

    return res.json({
      success: true,
      email: targetEmail,
      email_sent: delivered,
      delivery_mode: otpResult.delivery_mode,
      cooldown_seconds: otpResult.cooldown_seconds,
      message: delivered
        ? `Password reset code sent to ${targetEmail}`
        : `Local console mode: verification code logged on server for ${targetEmail}.`,
      ...(otpResult.dev_otp ? { dev_otp: otpResult.dev_otp } : {}),
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
        ...(err.retry_after_seconds ? { retry_after_seconds: err.retry_after_seconds } : {}),
      });
    }
    console.error('forgotPassword error:', err);
    return res.status(500).json({ error: 'Failed to generate password reset OTP' });
  }
}

async function resetPassword(req, res) {
  const identifier = String(
    req.body?.email_or_mobile || req.body?.email || req.body?.mobile || ''
  ).trim();
  const otpCode = String(req.body?.otp_code || req.body?.otp || '').trim();
  const newPassword = String(req.body?.new_password || '');

  if (!identifier || !otpCode || newPassword.length < 6) {
    return res.status(400).json({ error: 'email_or_mobile, otp_code, and new_password (min 6 chars) are required' });
  }

  try {
    const uRes = await pool.query(
      `SELECT u.id, u.shop_id, u.owner_id, u.full_name, r.name AS role_name,
              COALESCE(NULLIF(u.email, ''), s.owner_email) AS target_email
       FROM users u
       JOIN roles r ON r.id = u.role_id
       LEFT JOIN shops s ON s.id = u.shop_id
       WHERE u.phone = $1 OR u.username = $1 OR LOWER(COALESCE(u.email, '')) = LOWER($1)
       LIMIT 1`,
      [identifier]
    );

    if (uRes.rows.length === 0) {
      return res.status(404).json({ error: 'No account found with that email or mobile number' });
    }
    const user = uRes.rows[0];
    const targetEmail = String(user.target_email || '').trim().toLowerCase();
    if (!targetEmail) {
      return res.status(400).json({ error: 'No email address linked to this account.' });
    }

    await verifyEmailOtp({
      email: targetEmail,
      purpose: 'PASSWORD_RESET',
      otp: otpCode,
      isRelayRequest: req.headers['x-cyclepro-relay'] === '1',
    });

    const newHash = await bcrypt.hash(newPassword, 10);

    await withShopRls(user.shop_id, async (client) => {
      await client.query(
        `UPDATE users
         SET password_hash = $1, failed_attempts = 0, locked_until = NULL, updated_at = NOW()
         WHERE id = $2`,
        [newHash, user.id]
      );
      if (user.role_name === 'OWNER' && user.owner_id) {
        await client.query(
          `UPDATE owners SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
          [newHash, user.owner_id]
        );
      }
      await client.query(
        `INSERT INTO audit_logs (
           id, shop_id, user_id, user_name_snapshot, module_name, action_type, record_id, new_value_json, ip_address
         )
         VALUES ($1, $2, $3, $4, 'AUTH', 'PASSWORD_RESET', $3, $5::jsonb, $6)`,
        [
          crypto.randomUUID(),
          user.shop_id,
          user.id,
          user.full_name || 'Owner',
          JSON.stringify({ via: targetEmail }),
          req.ip || '127.0.0.1',
        ]
      );
    });

    return res.json({ success: true, message: 'Password reset successful. Please sign in with your new password.' });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        error: err.message,
        ...(err.code ? { code: err.code } : {}),
      });
    }
    console.error('resetPassword error:', err);
    return res.status(500).json({ error: 'Failed to reset password' });
  }
}

module.exports = {
  sendOtp,
  verifyOtp,
  sendEmailOtpHandler,
  verifyEmailOtpHandler,
  register,
  login,
  getMe,
  requestShopClosure,
  switchShop,
  startFreeTrial,
  convertTrialToRegistered,
  forgotPassword,
  resetPassword,
};
