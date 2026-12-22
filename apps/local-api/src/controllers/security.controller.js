const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const bcrypt = require('bcryptjs');
const { withShopRls } = require('../middleware/authRls');
const { getBackupsDir } = require('../config/paths');

const BACKUPS_ROOT = getBackupsDir();

function getEncryptionKey() {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.BACKUP_ENCRYPTION_SECRET ||
    process.env.JWT_SECRET ||
    'cyclepro-india-aes256-backup-key';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptAes256Gcm(plaintextString) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextString, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]);
}

function decryptAes256Gcm(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 29) {
    throw new Error('Corrupted or invalid encrypted backup file');
  }
  const key = getEncryptionKey();
  const iv = buffer.subarray(0, 12);
  const authTag = buffer.subarray(12, 28);
  const ciphertext = buffer.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

function signOAuthState(payload) {
  const raw = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getEncryptionKey()).update(raw).digest('base64url');
  return `${raw}.${sig}`;
}

function verifyOAuthState(stateStr) {
  const [raw, sig] = String(stateStr || '').split('.');
  if (!raw || !sig) return null;
  const expected = crypto.createHmac('sha256', getEncryptionKey()).update(raw).digest('base64url');
  if (sig !== expected) return null;
  return JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

/**
 * Reusable helper to append tamper-proof entries into audit_logs.
 */
async function recordAuditLog(client, payload) {
  const {
    shop_id,
    user_id = null,
    user_name_snapshot = null,
    module_name = 'SECURITY',
    action_type = 'EVENT',
    record_id = null,
    old_value_json = null,
    new_value_json = null,
    ip_address = null,
    device_id = null,
  } = payload;

  await client.query(
    `INSERT INTO audit_logs (
       id, shop_id, user_id, user_name_snapshot,
       action, entity_type, entity_id, old_values, new_values,
       module_name, action_type, record_id, old_value_json, new_value_json,
       ip_address, device_id
     )
     VALUES (
       $1, $2, $3, $4,
       $5, $6, $7, $8::jsonb, $9::jsonb,
       $6, $5, $7, $8::jsonb, $9::jsonb,
       $10, $11
     )`,
    [
      crypto.randomUUID(),
      shop_id,
      user_id,
      user_name_snapshot,
      action_type,
      module_name,
      record_id,
      old_value_json ? JSON.stringify(old_value_json) : null,
      new_value_json ? JSON.stringify(new_value_json) : null,
      ip_address,
      device_id,
    ]
  );
}

async function assertOwnerOrBackupPermission(client, user) {
  if (user.role === 'OWNER') return true;
  const r = await client.query(
    `SELECT r.permissions_json FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 LIMIT 1`,
    [user.user_id]
  );
  const perms = r.rows[0]?.permissions_json || {};
  return Boolean(perms.system?.backup || perms.system?.audit_logs);
}

function isGoogleOAuthConfigured() {
  const id = String(process.env.GOOGLE_CLIENT_ID || '').trim();
  const secret = String(process.env.GOOGLE_CLIENT_SECRET || '').trim();
  return Boolean(
    id &&
      secret &&
      !id.includes('REPLACE_WITH') &&
      !secret.includes('REPLACE_WITH') &&
      !id.startsWith('your-')
  );
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

async function refreshGoogleAccessToken(tokenPlain) {
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: tokenPlain,
      grant_type: 'refresh_token',
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Google OAuth token refresh failed (${tokenRes.status})`);
  }
  const json = await tokenRes.json();
  return json.access_token;
}

async function uploadToGoogleDrive(config, shopCode, fileName, fileBuffer) {
  const tokenPlain = config.encrypted_refresh_token
    ? decryptAes256Gcm(Buffer.from(config.encrypted_refresh_token, 'base64'))
    : '';

  // Local/Dev mode mirror when external Google OAuth credentials are not configured
  if (tokenPlain === 'LOCAL_DEV_MODE' || !isGoogleOAuthConfigured()) {
    const mirrorDir = path.join(BACKUPS_ROOT, shopCode, 'gdrive_mirror');
    fs.mkdirSync(mirrorDir, { recursive: true });
    fs.writeFileSync(path.join(mirrorDir, fileName), fileBuffer);
    const cloudFileId = `gd_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    return {
      cloud_file_id: cloudFileId,
      cloud_web_link: `https://drive.google.com/file/d/${cloudFileId}/view`,
    };
  }

  // Real Google OAuth2 refresh + Drive v3 multipart upload
  const accessToken = await refreshGoogleAccessToken(tokenPlain);

  const boundary = `cyclepro_${crypto.randomUUID()}`;
  const metadata = JSON.stringify({
    name: fileName,
    parents: config.drive_folder_id ? [config.drive_folder_id] : undefined,
  });
  const multipartBody = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`
    ),
    fileBuffer,
    Buffer.from(`\r\n--${boundary}--`),
  ]);

  const uploadRes = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    }
  );
  if (!uploadRes.ok) {
    throw new Error(`Google Drive upload failed (${uploadRes.status})`);
  }
  const uploaded = await uploadRes.json();
  return {
    cloud_file_id: uploaded.id,
    cloud_web_link: uploaded.webViewLink || `https://drive.google.com/file/d/${uploaded.id}/view`,
  };
}

async function performEncryptedBackupAndCloudUpload(
  client,
  { shopId, userId, firmId, backupType, triggerSource, ipAddress, filePrefix = 'cyclepro', subDir = '' }
) {
  const shopRes = await client.query(`SELECT code, name FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
  const shopCode = shopRes.rows[0]?.code || shopId.slice(0, 8);

  const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
  const userName = userRes.rows[0]?.full_name || 'Owner';

  const [
    categories,
    companies,
    brands,
    cycleModels,
    cycleVariants,
    suppliers,
    supplierBrands,
    customers,
    purchases,
    purchaseItems,
    transportDetails,
    cycleUnits,
    salesInvoices,
    salesItems,
    accounts,
    payments,
    ledgerEntries,
    expenses,
  ] = await Promise.all([
    client.query(`SELECT * FROM categories WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM companies WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM brands WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM cycle_models WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM cycle_variants WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM suppliers WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM supplier_brand_map WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM customers WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM purchases WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM purchase_items WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM transport_details WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM cycle_units WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM sales_invoices WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM sales_items WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM accounts WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM payments WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM ledger_entries WHERE shop_id = $1`, [shopId]),
    client.query(`SELECT * FROM expenses WHERE shop_id = $1`, [shopId]),
  ]);

  const snapshot = {
    meta: {
      shop_id: shopId,
      shop_code: shopCode,
      shop_name: shopRes.rows[0]?.name || '',
      created_at: new Date().toISOString(),
      trigger_source: triggerSource,
      version: '1.0',
    },
    tables: {
      categories: categories.rows,
      companies: companies.rows,
      brands: brands.rows,
      cycle_models: cycleModels.rows,
      cycle_variants: cycleVariants.rows,
      suppliers: suppliers.rows,
      supplier_brand_map: supplierBrands.rows,
      customers: customers.rows,
      purchases: purchases.rows,
      purchase_items: purchaseItems.rows,
      transport_details: transportDetails.rows,
      cycle_units: cycleUnits.rows,
      sales_invoices: salesInvoices.rows,
      sales_items: salesItems.rows,
      accounts: accounts.rows,
      payments: payments.rows,
      ledger_entries: ledgerEntries.rows,
      expenses: expenses.rows,
    },
  };

  const plaintext = JSON.stringify(snapshot);
  const checksumHash = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
  const encryptedBuf = encryptAes256Gcm(plaintext);

  const cleanSubDir = String(subDir || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const shopBackupDir = cleanSubDir
    ? path.join(BACKUPS_ROOT, cleanSubDir, shopCode)
    : path.join(BACKUPS_ROOT, shopCode);
  fs.mkdirSync(shopBackupDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const safePrefix = String(filePrefix || 'cyclepro').replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `${safePrefix}_${shopCode}_${stamp}.enc`;
  const filePath = path.join(shopBackupDir, fileName);
  fs.writeFileSync(filePath, encryptedBuf);

  // Check Google Drive link
  const cfgRes = await client.query(
    `SELECT * FROM cloud_backup_configs WHERE shop_id = $1 LIMIT 1`,
    [shopId]
  );
  const cloudCfg = cfgRes.rows[0];
  let cloudProvider = 'NONE';
  let cloudFileId = null;
  let cloudWebLink = null;
  let cloudUploadStatus = 'NOT_LINKED';
  let cloudError = null;

  if (cloudCfg && cloudCfg.is_connected) {
    cloudProvider = 'GOOGLE_DRIVE';
    try {
      const up = await uploadToGoogleDrive(cloudCfg, shopCode, fileName, encryptedBuf);
      cloudFileId = up.cloud_file_id;
      cloudWebLink = up.cloud_web_link;
      cloudUploadStatus = 'UPLOADED';
      await client.query(
        `UPDATE cloud_backup_configs SET last_cloud_sync_at = NOW(), updated_at = NOW() WHERE shop_id = $1`,
        [shopId]
      );
    } catch (uploadErr) {
      cloudUploadStatus = 'PENDING_UPLOAD';
      cloudError = uploadErr.message;
    }
  }

  const backupId = crypto.randomUUID();
  const logRes = await client.query(
    `INSERT INTO backup_logs (
       id, shop_id, firm_id, backup_type, trigger_source, file_name, file_path, file_size_bytes,
       is_encrypted, encryption_algo, checksum_hash, retention_days, status, dr_test_status,
       cloud_provider, cloud_file_id, cloud_web_link, cloud_upload_status, cloud_error, created_by
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8,
       TRUE, 'AES-256-GCM', $9, 30, 'SUCCESS', 'UNTESTED',
       $10, $11, $12, $13, $14, $15
     )
     RETURNING *`,
    [
      backupId,
      shopId,
      firmId || null,
      backupType,
      triggerSource,
      fileName,
      filePath,
      encryptedBuf.length,
      checksumHash,
      cloudProvider,
      cloudFileId,
      cloudWebLink,
      cloudUploadStatus,
      cloudError,
      userId,
    ]
  );

  await recordAuditLog(client, {
    shop_id: shopId,
    user_id: userId,
    user_name_snapshot: userName,
    module_name: 'BACKUP_SECURITY',
    action_type: triggerSource === 'AUTO_ON_CLOSE' ? 'AUTO_CLOSE_BACKUP' : 'BACKUP_CREATED',
    record_id: backupId,
    new_value_json: {
      file_name: fileName,
      size_bytes: encryptedBuf.length,
      algo: 'AES-256-GCM',
      cloud_upload_status: cloudUploadStatus,
    },
    ip_address: ipAddress,
  });

  await enqueueSync(client, shopId, 'backup_logs', backupId, 'INSERT', logRes.rows[0]);
  return logRes.rows[0];
}

// ----------------------------------------------------------------------------
// 1. Security Status & Exit Safety Lock Sync Count
// ----------------------------------------------------------------------------

async function getSecurityStatus(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden: Owner or Security permission required');
        err.statusCode = 403;
        throw err;
      }

      const latestLocal = await client.query(
        `SELECT id, file_name, file_size_bytes, created_at, status, dr_test_status, dr_tested_at, cloud_upload_status
         FROM backup_logs
         WHERE shop_id = $1
         ORDER BY created_at DESC LIMIT 1`,
        [shopId]
      );
      const totalRes = await client.query(
        `SELECT COUNT(*)::int AS total_backups FROM backup_logs WHERE shop_id = $1`,
        [shopId]
      );
      const lastDrRes = await client.query(
        `SELECT dr_test_status, dr_tested_at, file_name
         FROM backup_logs
         WHERE shop_id = $1 AND dr_tested_at IS NOT NULL
         ORDER BY dr_tested_at DESC LIMIT 1`,
        [shopId]
      );
      const syncRes = await client.query(
        `SELECT COUNT(*)::int AS pending_sync_count
         FROM sync_queue
         WHERE shop_id = $1 AND status = 'PENDING'`,
        [shopId]
      );
      const cloudRes = await client.query(
        `SELECT is_connected, auto_backup_on_close, linked_email, drive_folder_id, drive_folder_name, last_cloud_sync_at
         FROM cloud_backup_configs WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const cloudCfg = cloudRes.rows[0] || null;
      const gdriveConfigured = isGoogleOAuthConfigured();

      return {
        latest_local_backup: latestLocal.rows[0] || null,
        total_backups: totalRes.rows[0]?.total_backups || 0,
        encryption_algo: 'AES-256-GCM',
        encryption_active: true,
        retention_days: 30,
        last_dr_test: lastDrRes.rows[0] || null,
        pending_sync_count: syncRes.rows[0]?.pending_sync_count || 0,
        gdrive_connected: Boolean(cloudCfg?.is_connected),
        auto_backup_on_close: cloudCfg?.auto_backup_on_close ?? true,
        cloud_config: cloudCfg,
        google_drive_configured: gdriveConfigured,
        drive_webhook_configured: Boolean(String(process.env.BACKUP_DRIVE_WEBHOOK_URL || '').trim()),
        google_drive_connected: Boolean(cloudCfg?.is_connected),
        google_drive_email: cloudCfg?.linked_email || null,
        google_drive_folder_id: cloudCfg?.drive_folder_id || null,
        google_drive_folder_name: cloudCfg?.drive_folder_name || null,
      };
    });

    return res.json(data);
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('getSecurityStatus error:', err);
    return res.status(500).json({ error: 'Failed to load security status' });
  }
}

// ----------------------------------------------------------------------------
// 2. Manual Backup & Auto-Close Backup
// ----------------------------------------------------------------------------

async function createBackupNow(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: firmId } = req.user;
  const rawType = String(req.body?.backup_type || 'MANUAL_LOCAL').trim().toUpperCase();
  const backupType = ['AUTO_LOCAL', 'MANUAL_LOCAL', 'CLOUD_SNAPSHOT'].includes(rawType)
    ? rawType
    : rawType === 'AUTO_SILENT'
      ? 'AUTO_LOCAL'
      : 'MANUAL_LOCAL';

  try {
    const backupLog = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden: Owner or Security permission required');
        err.statusCode = 403;
        throw err;
      }
      return performEncryptedBackupAndCloudUpload(client, {
        shopId,
        userId,
        firmId,
        backupType,
        triggerSource: 'MANUAL',
        ipAddress: req.ip || '127.0.0.1',
      });
    });

    return res.status(201).json({ backup: backupLog });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('createBackupNow error:', err);
    return res.status(500).json({ error: 'Failed to create encrypted backup' });
  }
}

async function autoCloseBackup(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: firmId } = req.user;
  try {
    const backupLog = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      return performEncryptedBackupAndCloudUpload(client, {
        shopId,
        userId,
        firmId,
        backupType: 'AUTO_LOCAL',
        triggerSource: 'AUTO_ON_CLOSE',
        ipAddress: req.ip || '127.0.0.1',
      });
    });
    setImmediate(() => {
      try {
        const { runAutoVpsBackupForShop } = require('../services/vpsBackupSync.service');
        runAutoVpsBackupForShop(shopId, 'AUTO_ON_CLOSE', backupLog).catch((err) => {
          console.warn('[security] Auto-close VPS backup failed:', err.message);
        });
      } catch (err) {
        console.warn('[security] Could not start auto-close VPS backup:', err.message);
      }
    });
    return res.status(201).json({ backup: backupLog });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('autoCloseBackup error:', err);
    return res.status(500).json({ error: 'Auto-close backup failed' });
  }
}

function getBackupSortTimestampMs(row) {
  if (row?.file_path) {
    try {
      const st = fs.statSync(row.file_path);
      if (st && Number.isFinite(st.mtimeMs) && st.mtimeMs > 0) return st.mtimeMs;
    } catch {
      // fallback to filename/created_at
    }
  }
  const m = String(row?.file_name || '').match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/);
  if (m) {
    const parsed = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const createdMs = row?.created_at ? new Date(row.created_at).getTime() : 0;
  return Number.isFinite(createdMs) ? createdMs : 0;
}

async function listBackupLogs(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const logs = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const r = await client.query(
        `SELECT * FROM backup_logs WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [shopId]
      );
      return r.rows
        .map((row) => ({ ...row, sort_ts_ms: getBackupSortTimestampMs(row) }))
        .sort((a, b) => {
          if (b.sort_ts_ms !== a.sort_ts_ms) return b.sort_ts_ms - a.sort_ts_ms;
          return String(b.file_name || '').localeCompare(String(a.file_name || ''));
        });
    });
    return res.json({ backups: logs });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('listBackupLogs error:', err);
    return res.status(500).json({ error: 'Failed to load backup logs' });
  }
}

// ----------------------------------------------------------------------------
// 3. Google Drive Linking, OAuth2, Settings & Retry Pending
// ----------------------------------------------------------------------------

async function getGdriveStatus(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const cfgRes = await client.query(
        `SELECT is_connected, provider, linked_email, drive_folder_id, drive_folder_name,
                auto_backup_on_close, last_cloud_sync_at
         FROM cloud_backup_configs WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const pendingRes = await client.query(
        `SELECT COUNT(*)::int AS pending_upload_count
         FROM backup_logs
         WHERE shop_id = $1 AND cloud_upload_status IN ('PENDING_UPLOAD', 'FAILED')`,
        [shopId]
      );
      const cfg = cfgRes.rows[0] || {
        is_connected: false,
        provider: 'GOOGLE_DRIVE',
        linked_email: null,
        drive_folder_id: null,
        drive_folder_name: null,
        auto_backup_on_close: true,
        last_cloud_sync_at: null,
      };
      const gdriveConfigured = isGoogleOAuthConfigured();
      return {
        ...cfg,
        oauth_configured: gdriveConfigured,
        google_drive_configured: gdriveConfigured,
        pending_upload_count: pendingRes.rows[0]?.pending_upload_count || 0,
      };
    });
    return res.json(data);
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('getGdriveStatus error:', err);
    return res.status(500).json({ error: 'Failed to load Google Drive status' });
  }
}

async function getGdriveAuthUrl(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const backupEmail = String(req.query.backup_email || req.body?.backup_email || '')
    .trim()
    .toLowerCase();

  if (!isValidEmail(backupEmail)) {
    return res.status(400).json({ error: 'Please enter a valid Google/Gmail address' });
  }

  if (!isGoogleOAuthConfigured()) {
    return res.status(400).json({
      oauth_configured: false,
      error:
        'Google Drive OAuth is not configured on this server. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in apps/local-api/.env (Local + Oracle VPS Vault backup remains active).',
    });
  }

  const redirectUri =
    process.env.GOOGLE_REDIRECT_URI ||
    'http://localhost:5000/api/security/google-drive/callback';
  const state = signOAuthState({ shopId, userId, backupEmail, ts: Date.now() });
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/userinfo.email',
    access_type: 'offline',
    prompt: 'consent',
    login_hint: backupEmail,
    state,
  });
  return res.json({
    oauth_configured: true,
    auth_url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  });
}

async function handleGdriveCallback(req, res) {
  const { code, state } = req.query;
  const parsedState = verifyOAuthState(state);
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  if (!code || !parsedState?.shopId) {
    return res.redirect(`${frontendUrl}/security?drive_error=invalid_state`);
  }

  try {
    const redirectUri =
      process.env.GOOGLE_REDIRECT_URI ||
      'http://localhost:5000/api/security/google-drive/callback';
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: String(code),
        client_id: process.env.GOOGLE_CLIENT_ID,
        client_secret: process.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });
    const tokens = await tokenRes.json();
    if (!tokens.refresh_token || !tokens.access_token) {
      return res.redirect(`${frontendUrl}/security?drive_error=no_refresh_token`);
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    const userInfo = await userRes.json();
    const googleEmail = String(userInfo?.email || '').trim().toLowerCase();

    if (
      parsedState.backupEmail &&
      googleEmail &&
      googleEmail !== String(parsedState.backupEmail).trim().toLowerCase()
    ) {
      return res.redirect(`${frontendUrl}/security?drive_error=email_mismatch`);
    }

    await withShopRls(parsedState.shopId, async (client) => {
      const shopRes = await client.query(`SELECT code FROM shops WHERE id = $1 LIMIT 1`, [
        parsedState.shopId,
      ]);
      const shopCode = shopRes.rows[0]?.code || parsedState.shopId.slice(0, 8);
      const folderName = `CyclePro_ERP_Backups_${shopCode}`;

      // Search existing folder first to prevent duplicate folders
      const searchQ = `name='${folderName.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
      const searchRes = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(searchQ)}&fields=files(id,name)`,
        { headers: { Authorization: `Bearer ${tokens.access_token}` } }
      );
      const searchData = await searchRes.json();
      let folder = Array.isArray(searchData.files) && searchData.files[0] ? searchData.files[0] : null;

      if (!folder) {
        const folderRes = await fetch('https://www.googleapis.com/drive/v3/files', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokens.access_token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            name: folderName,
            mimeType: 'application/vnd.google-apps.folder',
          }),
        });
        folder = await folderRes.json();
      }

      const encToken = encryptAes256Gcm(tokens.refresh_token).toString('base64');

      await client.query(
        `INSERT INTO cloud_backup_configs (
           shop_id, provider, linked_email, drive_folder_id, drive_folder_name,
           encrypted_refresh_token, auto_backup_on_close, is_connected, updated_at
         )
         VALUES ($1, 'GOOGLE_DRIVE', $2, $3, $4, $5, TRUE, TRUE, NOW())
         ON CONFLICT (shop_id) DO UPDATE SET
           linked_email = EXCLUDED.linked_email,
           drive_folder_id = EXCLUDED.drive_folder_id,
           drive_folder_name = EXCLUDED.drive_folder_name,
           encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
           is_connected = TRUE,
           updated_at = NOW()`,
        [parsedState.shopId, googleEmail || userInfo.email, folder.id, folderName, encToken]
      );

      // Immediately upload latest local .enc backup into the Drive folder if present
      const latestBackupRes = await client.query(
        `SELECT id, file_name, file_path
         FROM backup_logs
         WHERE shop_id = $1 AND status IN ('SUCCESS', 'VERIFIED')
         ORDER BY created_at DESC LIMIT 1`,
        [parsedState.shopId]
      );
      const latestBackup = latestBackupRes.rows[0];
      if (latestBackup?.file_path && fs.existsSync(latestBackup.file_path)) {
        try {
          const buf = fs.readFileSync(latestBackup.file_path);
          const up = await uploadToGoogleDrive(
            { encrypted_refresh_token: encToken, drive_folder_id: folder.id },
            shopCode,
            latestBackup.file_name,
            buf
          );
          await client.query(
            `UPDATE backup_logs
             SET cloud_provider = 'GOOGLE_DRIVE',
                 cloud_file_id = $2,
                 cloud_web_link = $3,
                 cloud_upload_status = 'UPLOADED'
             WHERE id = $1`,
            [latestBackup.id, up.cloud_file_id, up.cloud_web_link]
          );
          await client.query(
            `UPDATE cloud_backup_configs SET last_cloud_sync_at = NOW() WHERE shop_id = $1`,
            [parsedState.shopId]
          );
        } catch (upErr) {
          console.warn('Initial Drive upload after OAuth warning:', upErr.message);
        }
      }

      await recordAuditLog(client, {
        shop_id: parsedState.shopId,
        user_id: parsedState.userId,
        module_name: 'BACKUP_SECURITY',
        action_type: 'GDRIVE_LINKED',
        new_value_json: { linked_email: googleEmail || userInfo.email, folder_name: folderName },
      });
    });

    return res.redirect(`${frontendUrl}/security?drive_connected=1`);
  } catch (err) {
    console.error('handleGdriveCallback error:', err);
    return res.redirect(`${frontendUrl}/security?drive_error=oauth_failed`);
  }
}

async function linkGdriveLocal(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const email = String(req.body?.linked_email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    return res.status(400).json({ error: 'Valid Google email address is required' });
  }

  try {
    const cfg = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const shopRes = await client.query(`SELECT code FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
      const shopCode = shopRes.rows[0]?.code || shopId.slice(0, 8);
      const folderName = `CyclePro_Backups_${shopCode}`;
      const folderId = `local_gd_${shopCode}`;
      const encToken = encryptAes256Gcm('LOCAL_DEV_MODE').toString('base64');

      const r = await client.query(
        `INSERT INTO cloud_backup_configs (
           shop_id, provider, linked_email, drive_folder_id, drive_folder_name,
           encrypted_refresh_token, auto_backup_on_close, is_connected, updated_at
         )
         VALUES ($1, 'GOOGLE_DRIVE', $2, $3, $4, $5, TRUE, TRUE, NOW())
         ON CONFLICT (shop_id) DO UPDATE SET
           linked_email = EXCLUDED.linked_email,
           drive_folder_id = EXCLUDED.drive_folder_id,
           drive_folder_name = EXCLUDED.drive_folder_name,
           encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
           is_connected = TRUE,
           updated_at = NOW()
         RETURNING id, shop_id, provider, linked_email, drive_folder_id, drive_folder_name, auto_backup_on_close, is_connected, last_cloud_sync_at`,
        [shopId, email, folderId, folderName, encToken]
      );

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRes.rows[0]?.full_name || 'Owner',
        module_name: 'BACKUP_SECURITY',
        action_type: 'GDRIVE_LINKED',
        record_id: r.rows[0].id,
        new_value_json: { linked_email: email, folder_name: folderName, mode: 'LOCAL_DEV_MODE' },
        ip_address: req.ip || '127.0.0.1',
      });

      await enqueueSync(client, shopId, 'cloud_backup_configs', r.rows[0].id, 'INSERT', r.rows[0]);
      return r.rows[0];
    });

    return res.json({ config: cfg });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('linkGdriveLocal error:', err);
    return res.status(500).json({ error: 'Failed to link Google Drive' });
  }
}

async function disconnectGdrive(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  try {
    await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      await client.query(
        `UPDATE cloud_backup_configs
         SET is_connected = FALSE, encrypted_refresh_token = NULL, updated_at = NOW()
         WHERE shop_id = $1`,
        [shopId]
      );
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        module_name: 'BACKUP_SECURITY',
        action_type: 'GDRIVE_DISCONNECTED',
        ip_address: req.ip || '127.0.0.1',
      });
    });
    return res.json({ success: true });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('disconnectGdrive error:', err);
    return res.status(500).json({ error: 'Failed to disconnect Google Drive' });
  }
}

async function updateGdriveSettings(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const { auto_backup_on_close } = req.body || {};

  try {
    const cfg = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const r = await client.query(
        `INSERT INTO cloud_backup_configs (shop_id, auto_backup_on_close)
         VALUES ($1, $2)
         ON CONFLICT (shop_id) DO UPDATE SET
           auto_backup_on_close = EXCLUDED.auto_backup_on_close,
           updated_at = NOW()
         RETURNING id, shop_id, is_connected, linked_email, drive_folder_name, auto_backup_on_close, last_cloud_sync_at`,
        [shopId, Boolean(auto_backup_on_close)]
      );
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        module_name: 'BACKUP_SECURITY',
        action_type: 'GDRIVE_SETTINGS_UPDATED',
        new_value_json: { auto_backup_on_close: Boolean(auto_backup_on_close) },
        ip_address: req.ip || '127.0.0.1',
      });
      return r.rows[0];
    });
    return res.json({ config: cfg });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('updateGdriveSettings error:', err);
    return res.status(500).json({ error: 'Failed to update settings' });
  }
}

async function retryPendingUploads(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const result = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const cfgRes = await client.query(
        `SELECT * FROM cloud_backup_configs WHERE shop_id = $1 AND is_connected = TRUE LIMIT 1`,
        [shopId]
      );
      if (cfgRes.rows.length === 0) {
        const err = new Error('Google Drive is not connected');
        err.statusCode = 400;
        throw err;
      }
      const cfg = cfgRes.rows[0];
      const shopRes = await client.query(`SELECT code FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
      const shopCode = shopRes.rows[0]?.code || shopId.slice(0, 8);

      const pendingRes = await client.query(
        `SELECT * FROM backup_logs WHERE shop_id = $1 AND cloud_upload_status IN ('PENDING_UPLOAD', 'FAILED')`,
        [shopId]
      );

      let uploadedCount = 0;
      for (const b of pendingRes.rows) {
        if (!fs.existsSync(b.file_path)) continue;
        const buf = fs.readFileSync(b.file_path);
        const up = await uploadToGoogleDrive(cfg, shopCode, b.file_name, buf);
        await client.query(
          `UPDATE backup_logs
           SET cloud_provider = 'GOOGLE_DRIVE',
               cloud_file_id = $1,
               cloud_web_link = $2,
               cloud_upload_status = 'UPLOADED',
               cloud_error = NULL
           WHERE id = $3`,
          [up.cloud_file_id, up.cloud_web_link, b.id]
        );
        uploadedCount += 1;
      }
      await client.query(
        `UPDATE cloud_backup_configs SET last_cloud_sync_at = NOW(), updated_at = NOW() WHERE shop_id = $1`,
        [shopId]
      );
      return { uploaded_count: uploadedCount };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('retryPendingUploads error:', err);
    return res.status(500).json({ error: 'Retry upload failed' });
  }
}

// ----------------------------------------------------------------------------
// 4. Monthly DR Verification Test (Decrypt + SHA-256 Checksum)
// ----------------------------------------------------------------------------

async function verifyBackupDr(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const { id } = req.params;

  try {
    const result = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }

      const bRes = await client.query(
        `SELECT * FROM backup_logs WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (bRes.rows.length === 0) {
        const err = new Error('Backup record not found');
        err.statusCode = 404;
        throw err;
      }
      const backup = bRes.rows[0];
      if (!fs.existsSync(backup.file_path)) {
        const err = new Error('Backup file missing from local disk');
        err.statusCode = 404;
        throw err;
      }

      const buf = fs.readFileSync(backup.file_path);
      const plaintext = decryptAes256Gcm(buf);
      const actualHash = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');

      if (actualHash !== backup.checksum_hash) {
        await client.query(
          `UPDATE backup_logs SET dr_test_status = 'FAILED', dr_tested_at = NOW() WHERE id = $1`,
          [id]
        );
        const err = new Error('SHA-256 checksum mismatch: backup integrity check failed');
        err.statusCode = 422;
        throw err;
      }

      const parsed = JSON.parse(plaintext);
      const updRes = await client.query(
        `UPDATE backup_logs
         SET dr_test_status = 'PASSED', status = 'VERIFIED', dr_tested_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRes.rows[0]?.full_name || 'Owner',
        module_name: 'BACKUP_SECURITY',
        action_type: 'DR_TEST_PASSED',
        record_id: id,
        new_value_json: { file_name: backup.file_name, checksum_verified: true },
        ip_address: req.ip || '127.0.0.1',
      });

      return {
        backup: updRes.rows[0],
        table_counts: Object.fromEntries(
          Object.entries(parsed.tables || {}).map(([k, arr]) => [k, Array.isArray(arr) ? arr.length : 0])
        ),
      };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('verifyBackupDr error:', err);
    return res.status(500).json({ error: 'DR verification failed' });
  }
}

// ----------------------------------------------------------------------------
// 5. Restore Wizard & Audit Logs
// ----------------------------------------------------------------------------

async function downloadBackup(req, res) {
  const { shop_id: shopId } = req.user;
  const { id } = req.params;

  try {
    const backup = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const bRes = await client.query(
        `SELECT * FROM backup_logs WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (bRes.rows.length === 0) {
        const err = new Error('Backup record not found');
        err.statusCode = 404;
        throw err;
      }
      return bRes.rows[0];
    });

    if (!backup.file_path || !fs.existsSync(backup.file_path)) {
      return res.status(404).json({ error: 'Backup file not found on disk' });
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${backup.file_name}"`);
    return res.sendFile(path.resolve(backup.file_path));
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('downloadBackup error:', err);
    return res.status(500).json({ error: 'Failed to download backup' });
  }
}

async function listGdriveFiles(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const result = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }

      const [cfgRes, shopRes] = await Promise.all([
        client.query(`SELECT * FROM cloud_backup_configs WHERE shop_id = $1 LIMIT 1`, [shopId]),
        client.query(`SELECT code FROM shops WHERE id = $1 LIMIT 1`, [shopId]),
      ]);
      const cfg = cfgRes.rows[0];
      const shopCode = shopRes.rows[0]?.code || shopId.slice(0, 8);
      if (!cfg?.is_connected) {
        return { files: [], is_connected: false };
      }

      const tokenPlain = cfg.encrypted_refresh_token
        ? decryptAes256Gcm(Buffer.from(cfg.encrypted_refresh_token, 'base64'))
        : '';

      if (tokenPlain === 'LOCAL_DEV_MODE' || !isGoogleOAuthConfigured()) {
        const mirrorDir = path.join(BACKUPS_ROOT, shopCode, 'gdrive_mirror');
        if (!fs.existsSync(mirrorDir)) {
          return { files: [], is_connected: true, mode: 'LOCAL_MIRROR' };
        }
        const logsRes = await client.query(
          `SELECT file_name, cloud_file_id, cloud_web_link
           FROM backup_logs
           WHERE shop_id = $1 AND cloud_file_id IS NOT NULL`,
          [shopId]
        );
        const logMap = new Map(logsRes.rows.map((r) => [r.file_name, r]));
        const files = fs
          .readdirSync(mirrorDir)
          .filter((name) => name.endsWith('.enc'))
          .map((name) => {
            const fullPath = path.join(mirrorDir, name);
            const stat = fs.statSync(fullPath);
            const mapped = logMap.get(name);
            return {
              id: mapped?.cloud_file_id || `mirror:${name}`,
              name,
              size: stat.size,
              createdTime: stat.mtime.toISOString(),
              webViewLink: mapped?.cloud_web_link || `https://drive.google.com/file/d/mirror_${encodeURIComponent(name)}/view`,
            };
          })
          .sort((a, b) => new Date(b.createdTime).getTime() - new Date(a.createdTime).getTime());
        return { files, is_connected: true, mode: 'LOCAL_MIRROR' };
      }

      const accessToken = await refreshGoogleAccessToken(tokenPlain);
      const qParts = ["trashed = false", "name contains '.enc'"];
      if (cfg.drive_folder_id) {
        qParts.unshift(`'${String(cfg.drive_folder_id).replace(/'/g, "\\'")}' in parents`);
      }
      const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(
        qParts.join(' and ')
      )}&orderBy=createdTime%20desc&fields=files(id,name,size,createdTime,webViewLink)`;
      const listRes = await fetch(listUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!listRes.ok) {
        throw new Error(`Google Drive file listing failed (${listRes.status})`);
      }
      const listData = await listRes.json();
      const files = Array.isArray(listData.files) ? listData.files : [];
      return { files, is_connected: true, mode: 'GOOGLE_DRIVE' };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('listGdriveFiles error:', err);
    return res.status(500).json({ error: 'Failed to list Google Drive backups' });
  }
}

const KNOWN_BACKUP_TABLE_KEYS = [
  'categories',
  'companies',
  'brands',
  'cycle_models',
  'cycle_variants',
  'customers',
  'suppliers',
  'supplier_brand_map',
  'cycle_units',
  'sales_invoices',
  'sales_items',
  'purchases',
  'purchase_items',
];

function normalizeSnapshotPayload(raw) {
  let obj = raw;
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof obj === 'string') {
      try {
        obj = JSON.parse(obj);
      } catch {
        break;
      }
    }
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
      if (obj.tables && typeof obj.tables === 'object' && !Array.isArray(obj.tables)) {
        return obj;
      }
      if (obj.snapshot !== undefined) {
        obj = obj.snapshot;
        continue;
      }
      if (obj.data !== undefined && (typeof obj.data === 'object' || typeof obj.data === 'string')) {
        obj = obj.data;
        continue;
      }
      if (obj.payload !== undefined && (typeof obj.payload === 'object' || typeof obj.payload === 'string')) {
        obj = obj.payload;
        continue;
      }
    }
    break;
  }

  if (obj && typeof obj === 'object' && !Array.isArray(obj) && !obj.tables) {
    const matchedTables = {};
    let foundAny = false;
    for (const k of KNOWN_BACKUP_TABLE_KEYS) {
      if (Array.isArray(obj[k])) {
        matchedTables[k] = obj[k];
        foundAny = true;
      }
    }
    if (foundAny) {
      return {
        meta: obj.meta && typeof obj.meta === 'object' ? obj.meta : {},
        tables: matchedTables,
      };
    }
  }

  return obj;
}

async function restoreBackup(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const {
    backup_id,
    cloud_file_id = '',
    uploaded_file_name = '',
    uploaded_file_base64 = '',
    restore_mode = 'SELECTIVE',
    modules = [],
    preview = true,
    confirm_token = '',
    support_best_effort = false,
  } = req.body || {};

  if (!backup_id && !cloud_file_id && !uploaded_file_base64) {
    return res.status(400).json({ error: 'backup_id, cloud_file_id, or uploaded backup file is required' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }

      let backupName = uploaded_file_name || 'uploaded_backup';
      let recordId = null;
      let snapshot;
      let payloadSha256 = null;

      if (uploaded_file_base64) {
        let rawBuf;
        try {
          const cleanB64 = String(uploaded_file_base64).replace(/\s+/g, '');
          if (!cleanB64) throw new Error('Empty base64 payload');
          rawBuf = Buffer.from(cleanB64, 'base64');
        } catch (b64Err) {
          const err = new Error(`Invalid backup file encoding (base64 decode failed: ${b64Err.message}).`);
          err.statusCode = 400;
          throw err;
        }

        // Unwrap gzip if the downloaded/uploaded .enc file was gzipped
        if (rawBuf.length >= 2 && rawBuf[0] === 0x1f && rawBuf[1] === 0x8b) {
          try {
            rawBuf = zlib.gunzipSync(rawBuf);
          } catch (gzErr) {
            const err = new Error(`Backup gzip decompression failed (${gzErr.message}). File may be truncated.`);
            err.statusCode = 400;
            throw err;
          }
        }

        const textProbe = rawBuf.toString('utf8').trim();
        if (textProbe.startsWith('{') || textProbe.startsWith('"')) {
          payloadSha256 = crypto.createHash('sha256').update(textProbe, 'utf8').digest('hex');
          try {
            snapshot = JSON.parse(textProbe);
          } catch (jsonErr) {
            const err = new Error(`Invalid JSON backup format (${jsonErr.message}).`);
            err.statusCode = 400;
            throw err;
          }
        } else {
          if (rawBuf.length < 29) {
            const err = new Error(`Backup file is truncated (${rawBuf.length} bytes; minimum AES-256-GCM header is 29 bytes).`);
            err.statusCode = 400;
            throw err;
          }
          let decryptedText;
          try {
            decryptedText = decryptAes256Gcm(rawBuf);
          } catch (decErr) {
            const err = new Error(`AES-256-GCM decryption failed (${decErr.message}). Ensure this is a valid CyclePro .enc backup.`);
            err.statusCode = 400;
            throw err;
          }
          payloadSha256 = crypto.createHash('sha256').update(decryptedText, 'utf8').digest('hex');
          try {
            snapshot = JSON.parse(decryptedText);
          } catch (jsonErr) {
            const err = new Error(`Decrypted backup payload is not valid JSON (${jsonErr.message}).`);
            err.statusCode = 400;
            throw err;
          }
        }
      } else if (cloud_file_id) {
        const cleanCloudId = String(cloud_file_id || '').trim();
        const [cfgRes, shopRes] = await Promise.all([
          client.query(`SELECT * FROM cloud_backup_configs WHERE shop_id = $1 LIMIT 1`, [shopId]),
          client.query(`SELECT code FROM shops WHERE id = $1 LIMIT 1`, [shopId]),
        ]);
        const cfg = cfgRes.rows[0];
        const shopCode = shopRes.rows[0]?.code || shopId.slice(0, 8);
        if (!cfg?.is_connected) {
          const err = new Error('Google Drive is not connected for this shop.');
          err.statusCode = 400;
          throw err;
        }

        const tokenPlain = cfg.encrypted_refresh_token
          ? decryptAes256Gcm(Buffer.from(cfg.encrypted_refresh_token, 'base64'))
          : '';

        let rawBuf;
        if (tokenPlain === 'LOCAL_DEV_MODE' || !isGoogleOAuthConfigured()) {
          const mirrorDir = path.join(BACKUPS_ROOT, shopCode, 'gdrive_mirror');
          let targetName = '';
          if (cleanCloudId.startsWith('mirror:')) {
            targetName = path.basename(cleanCloudId.slice('mirror:'.length));
          } else {
            const logRes = await client.query(
              `SELECT file_name FROM backup_logs WHERE shop_id = $1 AND cloud_file_id = $2 LIMIT 1`,
              [shopId, cleanCloudId]
            );
            targetName = logRes.rows[0]?.file_name ? path.basename(logRes.rows[0].file_name) : '';
          }
          const mirrorPath = targetName ? path.join(mirrorDir, targetName) : '';
          if (!targetName || !fs.existsSync(mirrorPath)) {
            const err = new Error('Cloud backup file not found in Google Drive mirror');
            err.statusCode = 404;
            throw err;
          }
          backupName = targetName;
          rawBuf = fs.readFileSync(mirrorPath);
        } else {
          if (!/^[A-Za-z0-9_-]{8,128}$/.test(cleanCloudId)) {
            const err = new Error('Invalid Google Drive file ID');
            err.statusCode = 400;
            throw err;
          }
          const accessToken = await refreshGoogleAccessToken(tokenPlain);
          const metaRes = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanCloudId)}?fields=id,name`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (!metaRes.ok) {
            const err = new Error(`Failed to fetch Google Drive file metadata (${metaRes.status})`);
            err.statusCode = metaRes.status === 404 ? 404 : 400;
            throw err;
          }
          const metaJson = await metaRes.json();
          backupName = metaJson.name || `gdrive_${cleanCloudId}.enc`;
          const mediaRes = await fetch(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanCloudId)}?alt=media`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (!mediaRes.ok) {
            const err = new Error(`Failed to download backup from Google Drive (${mediaRes.status})`);
            err.statusCode = 400;
            throw err;
          }
          rawBuf = Buffer.from(await mediaRes.arrayBuffer());
        }

        try {
          snapshot = JSON.parse(decryptAes256Gcm(rawBuf));
          if (!snapshot || typeof snapshot !== 'object' || !snapshot.tables) {
            throw new Error('Missing snapshot.tables');
          }
        } catch (_cloudParseErr) {
          const err = new Error('Invalid or corrupted Google Drive .enc backup file.');
          err.statusCode = 400;
          throw err;
        }
      } else {
        const bRes = await client.query(
          `SELECT * FROM backup_logs WHERE id = $1 AND shop_id = $2 LIMIT 1`,
          [backup_id, shopId]
        );
        if (bRes.rows.length === 0) {
          const err = new Error('Backup record not found');
          err.statusCode = 404;
          throw err;
        }
        const backup = bRes.rows[0];
        backupName = backup.file_name;
        recordId = backup_id;
        const buf = fs.readFileSync(backup.file_path);
        const dec = decryptAes256Gcm(buf);
        payloadSha256 = crypto.createHash('sha256').update(dec, 'utf8').digest('hex');
        snapshot = JSON.parse(dec);
      }

      snapshot = normalizeSnapshotPayload(snapshot);
      if (!payloadSha256 && snapshot && typeof snapshot === 'object') {
        payloadSha256 = crypto.createHash('sha256').update(JSON.stringify(snapshot), 'utf8').digest('hex');
      }

      const hasTablesObj = Boolean(
        snapshot &&
        typeof snapshot === 'object' &&
        snapshot.tables &&
        typeof snapshot.tables === 'object' &&
        !Array.isArray(snapshot.tables)
      );

      if (!hasTablesObj) {
        const diagnosticInfo = {
          sha256: payloadSha256,
          top_level_keys: snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? Object.keys(snapshot).slice(0, 25) : [],
          meta: snapshot?.meta || null,
          table_keys: [],
          payload_preview: JSON.stringify(snapshot ?? null).slice(0, 600),
        };
        if (preview) {
          return {
            preview: true,
            diagnostic_only: true,
            restore_mode,
            backup_file: backupName,
            snapshot_created_at: snapshot?.meta?.created_at || null,
            table_counts: {},
            source_shop_id: snapshot?.meta?.shop_id || null,
            source_shop_code: snapshot?.meta?.shop_code || null,
            source_shop_name: snapshot?.meta?.shop_name || null,
            is_cross_shop: false,
            diagnostic_info: diagnosticInfo,
          };
        }
        const err = new Error('Backup payload is diagnostic-only (no restorable snapshot.tables found). Inspect payload in Preview before restoring.');
        err.statusCode = 400;
        throw err;
      }

      const moduleTableMap = {
        MASTERS: ['categories', 'companies', 'brands', 'cycle_models', 'cycle_variants'],
        SUPPLIERS: ['suppliers', 'supplier_brand_map'],
        CUSTOMERS: ['customers'],
        STOCK: ['cycle_units'],
      };

      const targetTables =
        restore_mode === 'PITR'
          ? Object.keys(snapshot.tables || {})
          : [...new Set((modules || []).flatMap((m) => moduleTableMap[m] || []))];

      const summary = {};
      const skippedEmptyTables = [];
      for (const tbl of targetTables) {
        const rows = snapshot.tables?.[tbl];
        const count = Array.isArray(rows) ? rows.length : 0;
        summary[tbl] = count;
        if (count === 0) skippedEmptyTables.push(tbl);
      }

      const sourceShopId = snapshot.meta?.shop_id || null;
      const sourceShopCode = snapshot.meta?.shop_code || null;
      const sourceShopName = snapshot.meta?.shop_name || null;
      const isCrossShop = Boolean(sourceShopId && sourceShopId !== shopId);

      if (preview) {
        return {
          preview: true,
          diagnostic_only: false,
          restore_mode,
          backup_file: backupName,
          snapshot_created_at: snapshot.meta?.created_at,
          table_counts: summary,
          skipped_empty_tables: skippedEmptyTables,
          source_shop_id: sourceShopId,
          source_shop_code: sourceShopCode,
          source_shop_name: sourceShopName,
          is_cross_shop: isCrossShop,
          diagnostic_info: {
            sha256: payloadSha256,
            top_level_keys: Object.keys(snapshot).slice(0, 25),
            meta: snapshot.meta || null,
            table_keys: Object.keys(snapshot.tables || {}),
          },
        };
      }

      if (isCrossShop && req.body?.allow_cross_shop !== true) {
        const err = new Error(
          `Cross-shop backup detected (from ${sourceShopName || 'another shop'} / ${sourceShopCode || sourceShopId}). Confirm Cross-Shop / Support Restore to import into this shop.`
        );
        err.statusCode = 409;
        throw err;
      }

      if (req.user?.role !== 'OWNER' && confirm_token !== 'RESTORE_CONFIRM') {
        const err = new Error('Invalid confirmation token. Send confirm_token: "RESTORE_CONFIRM"');
        err.statusCode = 400;
        throw err;
      }

      // Resolve target shop's default firm_id so cross-shop restores never violate firms FK
      let targetFirmId = req.user.firm_id || null;
      if (!targetFirmId || isCrossShop) {
        const fRes = await client.query(
          `SELECT f.id FROM firms f
           JOIN shops s ON s.owner_id = f.owner_id
           WHERE s.id = $1
           ORDER BY f.is_default DESC, f.created_at ASC
           LIMIT 1`,
          [shopId]
        );
        if (fRes.rows[0]?.id) targetFirmId = fRes.rows[0].id;
      }

      // Automatic pre-restore safety snapshot before modifying any shop records
      let preRestoreBackupFile = null;
      try {
        const preRes = await performEncryptedBackupAndCloudUpload(client, {
          shopId,
          userId,
          firmId: req.user.firm_id || targetFirmId || null,
          backupType: 'AUTO_LOCAL',
          triggerSource: 'MANUAL',
          ipAddress: req.ip || '127.0.0.1',
          filePrefix: 'pre_restore',
          subDir: 'pre_restore',
        });
        preRestoreBackupFile = preRes?.file_name || null;
      } catch (preErr) {
        console.warn('Pre-restore safety snapshot failed (continuing restore):', preErr.message);
      }

      let restoredRecords = 0;
      const skippedRows = [];
      const runRestoreRow = async (tableName, rowId, fn) => {
        if (!support_best_effort) {
          await fn();
          restoredRecords += 1;
          return;
        }
        await client.query('SAVEPOINT sp_restore_row');
        try {
          await fn();
          await client.query('RELEASE SAVEPOINT sp_restore_row');
          restoredRecords += 1;
        } catch (rowErr) {
          await client.query('ROLLBACK TO SAVEPOINT sp_restore_row');
          await client.query('RELEASE SAVEPOINT sp_restore_row');
          skippedRows.push({ table: tableName, id: rowId || null, error: rowErr.message });
        }
      };

      if (targetTables.includes('categories') && Array.isArray(snapshot.tables.categories) && snapshot.tables.categories.length > 0) {
        for (const cat of snapshot.tables.categories) {
          await runRestoreRow('categories', cat.id, () =>
            client.query(
              `INSERT INTO categories (id, shop_id, name, description, is_e_cycle_category, is_active)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_e_cycle_category = EXCLUDED.is_e_cycle_category, is_active = EXCLUDED.is_active`,
              [cat.id, shopId, cat.name, cat.description || null, Boolean(cat.is_e_cycle_category), cat.is_active !== false]
            )
          );
        }
      }
      if (targetTables.includes('companies') && Array.isArray(snapshot.tables.companies) && snapshot.tables.companies.length > 0) {
        for (const co of snapshot.tables.companies) {
          await runRestoreRow('companies', co.id, () =>
            client.query(
              `INSERT INTO companies (id, shop_id, name, description, is_active)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active`,
              [co.id, shopId, co.name, co.description || null, co.is_active !== false]
            )
          );
        }
      }
      if (targetTables.includes('brands') && Array.isArray(snapshot.tables.brands) && snapshot.tables.brands.length > 0) {
        for (const br of snapshot.tables.brands) {
          await runRestoreRow('brands', br.id, () =>
            client.query(
              `INSERT INTO brands (id, shop_id, company_id, name, description, is_active)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active`,
              [br.id, shopId, br.company_id || null, br.name, br.description || null, br.is_active !== false]
            )
          );
        }
      }
      if (targetTables.includes('cycle_models') && Array.isArray(snapshot.tables.cycle_models) && snapshot.tables.cycle_models.length > 0) {
        for (const m of snapshot.tables.cycle_models) {
          await runRestoreRow('cycle_models', m.id, () =>
            client.query(
              `INSERT INTO cycle_models (id, shop_id, category_id, brand_id, company_id, name, is_e_cycle, is_electric, hsn_code, unit_uqc, description, gst_rate, warranty_months, is_active)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
               ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, hsn_code = EXCLUDED.hsn_code, gst_rate = EXCLUDED.gst_rate, is_active = EXCLUDED.is_active`,
              [
                m.id,
                shopId,
                m.category_id || null,
                m.brand_id || null,
                m.company_id || null,
                m.name,
                Boolean(m.is_e_cycle),
                Boolean(m.is_electric),
                m.hsn_code || '87120010',
                m.unit_uqc || 'NOS',
                m.description || null,
                m.gst_rate ?? 5,
                m.warranty_months ?? null,
                m.is_active !== false,
              ]
            )
          );
        }
      }
      if (targetTables.includes('cycle_variants') && Array.isArray(snapshot.tables.cycle_variants) && snapshot.tables.cycle_variants.length > 0) {
        for (const v of snapshot.tables.cycle_variants) {
          await runRestoreRow('cycle_variants', v.id, () =>
            client.query(
              `INSERT INTO cycle_variants (id, shop_id, model_id, sku, sku_code, wheel_size, frame_size, size, color, mrp, default_selling_price, default_gst_rate, unit_uqc, bulk_qty, is_active)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
               ON CONFLICT (id) DO UPDATE SET mrp = EXCLUDED.mrp, default_selling_price = EXCLUDED.default_selling_price, bulk_qty = EXCLUDED.bulk_qty, is_active = EXCLUDED.is_active`,
              [
                v.id,
                shopId,
                v.model_id,
                v.sku || v.sku_code || null,
                v.sku_code || v.sku || null,
                v.wheel_size || null,
                v.frame_size || null,
                v.size || null,
                v.color || null,
                v.mrp ?? 0,
                v.default_selling_price ?? 0,
                v.default_gst_rate ?? 5,
                v.unit_uqc || 'NOS',
                v.bulk_qty ?? 0,
                v.is_active !== false,
              ]
            )
          );
        }
      }
      if (targetTables.includes('customers') && Array.isArray(snapshot.tables.customers) && snapshot.tables.customers.length > 0) {
        for (const c of snapshot.tables.customers) {
          await runRestoreRow('customers', c.id, () =>
            client.query(
              `INSERT INTO customers (id, shop_id, firm_id, customer_code, name, full_name, phone, mobile, state, current_balance, advance_balance, is_active)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
               ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, current_balance = EXCLUDED.current_balance, advance_balance = EXCLUDED.advance_balance`,
              [c.id, shopId, isCrossShop ? targetFirmId : (c.firm_id || targetFirmId), c.customer_code, c.name, c.full_name, c.phone, c.mobile, c.state, c.current_balance, c.advance_balance, c.is_active]
            )
          );
        }
      }
      if (targetTables.includes('suppliers') && Array.isArray(snapshot.tables.suppliers) && snapshot.tables.suppliers.length > 0) {
        for (const s of snapshot.tables.suppliers) {
          const supName = String(s.supplier_name || s.name || 'Supplier').trim() || 'Supplier';
          const nameVal = String(s.name || s.supplier_name || supName).trim() || supName;
          await runRestoreRow('suppliers', s.id, () =>
            client.query(
              `INSERT INTO suppliers (
                 id, shop_id, name, supplier_name, branch_name, gstin, state, state_code,
                 phone, mobile, email, address, city, supplier_type,
                 current_balance, credit_days, is_active
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
               ON CONFLICT (id) DO UPDATE SET
                 name = EXCLUDED.name,
                 supplier_name = EXCLUDED.supplier_name,
                 branch_name = EXCLUDED.branch_name,
                 gstin = COALESCE(EXCLUDED.gstin, suppliers.gstin),
                 state = COALESCE(EXCLUDED.state, suppliers.state),
                 current_balance = EXCLUDED.current_balance,
                 credit_days = EXCLUDED.credit_days,
                 is_active = EXCLUDED.is_active`,
              [
                s.id,
                shopId,
                nameVal,
                supName,
                s.branch_name || null,
                s.gstin || null,
                s.state || null,
                s.state_code || null,
                s.phone || null,
                s.mobile || null,
                s.email || null,
                s.address || null,
                s.city || null,
                s.supplier_type || 'DISTRIBUTOR',
                s.current_balance ?? 0,
                s.credit_days ?? 45,
                s.is_active !== false,
              ]
            )
          );
        }
      }
      if (targetTables.includes('cycle_units') && Array.isArray(snapshot.tables.cycle_units) && snapshot.tables.cycle_units.length > 0) {
        for (const u of snapshot.tables.cycle_units) {
          await runRestoreRow('cycle_units', u.id, () =>
            client.query(
              `INSERT INTO cycle_units (
                 id, shop_id, firm_id, variant_id, frame_number, battery_no, charger_no, motor_no, controller_no,
                 purchase_price, gst_amount, transport_cost, fitting_cost, lock_bell_cost,
                 mrp, selling_price, status, hsn_code, qr_payload, supplier_id
               )
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)
               ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, selling_price = EXCLUDED.selling_price, mrp = EXCLUDED.mrp`,
              [
                u.id,
                shopId,
                isCrossShop ? targetFirmId : (u.firm_id || targetFirmId),
                u.variant_id,
                u.frame_number,
                u.battery_no || null,
                u.charger_no || null,
                u.motor_no || null,
                u.controller_no || null,
                u.purchase_price ?? 0,
                u.gst_amount ?? 0,
                u.transport_cost ?? 0,
                u.fitting_cost ?? 0,
                u.lock_bell_cost ?? 0,
                u.mrp ?? 0,
                u.selling_price ?? 0,
                u.status || 'AVAILABLE',
                u.hsn_code || '87120010',
                u.qr_payload || null,
                u.supplier_id || null,
              ]
            )
          );
        }
      }

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRes.rows[0]?.full_name || 'Owner',
        module_name: 'BACKUP_SECURITY',
        action_type: 'RESTORE_EXECUTED',
        record_id: recordId,
        new_value_json: {
          backup_file: backupName,
          restore_mode,
          modules,
          restored_records: restoredRecords,
          pre_restore_backup_file: preRestoreBackupFile,
          skipped_empty_tables: skippedEmptyTables,
          skipped_rows_count: skippedRows.length,
        },
        ip_address: req.ip || '127.0.0.1',
      });

      return {
        preview: false,
        restore_mode,
        restored_records: restoredRecords,
        table_counts: summary,
        pre_restore_backup_file: preRestoreBackupFile,
        skipped_empty_tables: skippedEmptyTables,
        skipped_rows: skippedRows,
      };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('restoreBackup error:', err);
    return res.status(500).json({ error: err?.message ? `Restore failed: ${err.message}` : 'Restore failed' });
  }
}

async function listAuditLogs(req, res) {
  const { shop_id: shopId } = req.user;
  const moduleName = String(req.query.module_name || '').trim();
  const actionType = String(req.query.action_type || '').trim();
  const fromDate = req.query.from_date || '2020-01-01';
  const toDate = req.query.to_date || '2099-12-31';

  try {
    const logs = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const r = await client.query(
        `SELECT al.*,
                COALESCE(al.user_name_snapshot, u.full_name, 'System') AS actor_name,
                COALESCE(al.module_name, al.entity_type) AS module,
                COALESCE(al.action_type, al.action) AS action_name,
                COALESCE(al.new_value_json, al.new_values) AS diff_new
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.user_id
         WHERE al.shop_id = $1
           AND al.created_at::date BETWEEN $2::date AND $3::date
           AND ($4 = '' OR COALESCE(al.module_name, al.entity_type) ILIKE '%' || $4 || '%')
           AND ($5 = '' OR COALESCE(al.action_type, al.action) ILIKE '%' || $5 || '%')
         ORDER BY al.created_at DESC
         LIMIT 100`,
        [shopId, fromDate, toDate, moduleName, actionType]
      );
      return r.rows;
    });
    return res.json({ audit_logs: logs });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('listAuditLogs error:', err);
    return res.status(500).json({ error: 'Failed to load audit logs' });
  }
}

const VALID_CLEAN_CATEGORIES = ['sales', 'purchases', 'stock', 'customers', 'suppliers', 'masters', 'expenses'];

async function getCleanDataCounts(req, res) {
  const { shop_id: shopId, role } = req.user;
  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Only the Shop Owner can access Clean Trial / Test Data' });
  }
  try {
    const data = await withShopRls(shopId, async (client) => {
      const [
        salesRes,
        purchasesRes,
        framesRes,
        bulkRes,
        customersRes,
        suppliersRes,
        modelsRes,
        variantsRes,
        salesLinkedUnitsRes,
        expensesRes,
      ] = await Promise.all([
        client.query(`SELECT COUNT(*)::int AS cnt FROM sales_invoices WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM purchases WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COALESCE(SUM(bulk_qty), 0)::int AS cnt FROM cycle_variants WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM customers WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM suppliers WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM cycle_models WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM cycle_variants WHERE shop_id = $1`, [shopId]),
        client.query(
          `SELECT COUNT(*)::int AS cnt FROM sales_items WHERE shop_id = $1 AND cycle_unit_id IS NOT NULL`,
          [shopId]
        ),
        client.query(`SELECT COUNT(*)::int AS cnt FROM expenses WHERE shop_id = $1`, [shopId]).catch(() => ({ rows: [{ cnt: 0 }] })),
      ]);

      return {
        counts: {
          sales: salesRes.rows[0]?.cnt || 0,
          purchases: purchasesRes.rows[0]?.cnt || 0,
          stock: (framesRes.rows[0]?.cnt || 0) + (bulkRes.rows[0]?.cnt || 0),
          stock_frames: framesRes.rows[0]?.cnt || 0,
          stock_bulk: bulkRes.rows[0]?.cnt || 0,
          customers: customersRes.rows[0]?.cnt || 0,
          suppliers: suppliersRes.rows[0]?.cnt || 0,
          masters: (modelsRes.rows[0]?.cnt || 0) + (variantsRes.rows[0]?.cnt || 0),
          masters_models: modelsRes.rows[0]?.cnt || 0,
          masters_variants: variantsRes.rows[0]?.cnt || 0,
          expenses: expensesRes.rows[0]?.cnt || 0,
        },
        dependencies: {
          has_sales: (salesRes.rows[0]?.cnt || 0) > 0,
          has_purchases: (purchasesRes.rows[0]?.cnt || 0) > 0,
          has_stock: (framesRes.rows[0]?.cnt || 0) + (bulkRes.rows[0]?.cnt || 0) > 0,
          has_sales_linked_stock: (salesLinkedUnitsRes.rows[0]?.cnt || 0) > 0,
        },
      };
    });
    return res.json(data);
  } catch (err) {
    console.error('getCleanDataCounts error:', err);
    return res.status(500).json({ error: 'Failed to load data counts' });
  }
}

async function cleanTrialData(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: firmId, role } = req.user;
  if (role !== 'OWNER') {
    return res.status(403).json({ error: 'Forbidden: Only the Shop Owner can clean shop data' });
  }

  const rawCategories = Array.isArray(req.body?.categories) ? req.body.categories : [];
  const categories = [...new Set(rawCategories.map((c) => String(c || '').trim().toLowerCase()))];
  const password = String(req.body?.password || '');
  const confirmText = String(req.body?.confirm_text || '').trim();
  const resetInvoiceSeq = Boolean(req.body?.reset_invoice_seq);

  if (categories.length === 0 || categories.some((c) => !VALID_CLEAN_CATEGORIES.includes(c))) {
    return res.status(400).json({ error: 'Select at least one valid category to clean' });
  }
  if (!password) {
    return res.status(400).json({ error: 'Owner password is required' });
  }
  if (confirmText !== 'CLEAN') {
    return res.status(400).json({ error: 'Please type CLEAN to confirm selective data cleanup' });
  }

  const catSet = new Set(categories);

  try {
    const result = await withShopRls(shopId, async (client) => {
      // 1. Verify Owner password against DB bcrypt hash
      const userRes = await client.query(
        `SELECT id, full_name, password_hash FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [userId, shopId]
      );
      const userRow = userRes.rows[0];
      const passOk = userRow?.password_hash ? await bcrypt.compare(password, userRow.password_hash) : false;
      if (!passOk) {
        const err = new Error('Incorrect Owner password');
        err.statusCode = 401;
        throw err;
      }

      // 2. Dependency checks before touching any row
      const [salesCntRes, purCntRes, unitCntRes, bulkCntRes, linkedSiRes] = await Promise.all([
        client.query(`SELECT COUNT(*)::int AS cnt FROM sales_invoices WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM purchases WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM cycle_units WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COALESCE(SUM(bulk_qty), 0)::int AS cnt FROM cycle_variants WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT COUNT(*)::int AS cnt FROM sales_items WHERE shop_id = $1 AND cycle_unit_id IS NOT NULL`, [shopId]),
      ]);
      const hasSales = (salesCntRes.rows[0]?.cnt || 0) > 0;
      const hasPurchases = (purCntRes.rows[0]?.cnt || 0) > 0;
      const hasStock = (unitCntRes.rows[0]?.cnt || 0) + (bulkCntRes.rows[0]?.cnt || 0) > 0;
      const hasLinkedStock = (linkedSiRes.rows[0]?.cnt || 0) > 0;

      if (catSet.has('stock') && !catSet.has('sales') && hasLinkedStock) {
        const err = new Error('Cannot clean Stock while Sales Invoices still reference cycle units. Also select Sales Invoices.');
        err.statusCode = 400;
        throw err;
      }
      if (catSet.has('customers') && !catSet.has('sales') && hasSales) {
        const err = new Error('Cannot clean Customers while Sales Invoices exist. Also select Sales Invoices.');
        err.statusCode = 400;
        throw err;
      }
      if (catSet.has('suppliers') && !catSet.has('purchases') && hasPurchases) {
        const err = new Error('Cannot clean Suppliers while Purchases exist. Also select Purchases.');
        err.statusCode = 400;
        throw err;
      }
      if (catSet.has('masters')) {
        if ((hasSales && !catSet.has('sales')) || (hasPurchases && !catSet.has('purchases')) || (hasStock && !catSet.has('stock'))) {
          const err = new Error(
            'Cannot clean Masters (Models & Variants) while dependent Stock, Purchases, or Sales Invoices exist. Select those dependent categories too.'
          );
          err.statusCode = 400;
          throw err;
        }
      }

      // 3. Mandatory pre-clean encrypted backup into dedicated pre_clean/<shop_code>/ folder
      const backupLog = await performEncryptedBackupAndCloudUpload(client, {
        shopId,
        userId,
        firmId,
        backupType: 'AUTO_LOCAL',
        triggerSource: 'MANUAL',
        ipAddress: req.ip || '127.0.0.1',
        filePrefix: 'pre_clean',
        subDir: 'pre_clean',
      });

      // 4. Atomic shop-scoped deletion in safe FK order
      const safeExec = async (sql, params) => {
        await client.query('SAVEPOINT sp_clean');
        try {
          const r = await client.query(sql, params);
          await client.query('RELEASE SAVEPOINT sp_clean');
          return r;
        } catch {
          await client.query('ROLLBACK TO SAVEPOINT sp_clean');
          await client.query('RELEASE SAVEPOINT sp_clean');
          return { rowCount: 0 };
        }
      };

      const deletedCounts = {};

      if (catSet.has('sales')) {
        await safeExec(`DELETE FROM warranty_records WHERE shop_id = $1`, [shopId]);
        await safeExec(`DELETE FROM warranties WHERE shop_id = $1`, [shopId]);
        const cpDel = await safeExec(`DELETE FROM payments WHERE shop_id = $1 AND party_type = 'CUSTOMER'`, [shopId]);
        const siDel = await client.query(`DELETE FROM sales_items WHERE shop_id = $1`, [shopId]);
        const invDel = await client.query(`DELETE FROM sales_invoices WHERE shop_id = $1`, [shopId]);
        await safeExec(
          `DELETE FROM ledger_entries WHERE shop_id = $1 AND reference_type IN ('SALE', 'SALES_INVOICE', 'CUSTOMER_PAYMENT', 'CUSTOMER_ADVANCE')`,
          [shopId]
        );
        if (resetInvoiceSeq) {
          await safeExec(
            `UPDATE financial_years SET retail_invoice_seq = 0, wholesale_invoice_seq = 0 WHERE shop_id = $1`,
            [shopId]
          );
        }
        deletedCounts.sales_invoices = invDel.rowCount || 0;
        deletedCounts.sales_items = siDel.rowCount || 0;
        deletedCounts.customer_payments = cpDel.rowCount || 0;
      }

      if (catSet.has('purchases')) {
        const spDel = await safeExec(`DELETE FROM payments WHERE shop_id = $1 AND party_type = 'SUPPLIER'`, [shopId]);
        await safeExec(`DELETE FROM transport_details WHERE shop_id = $1`, [shopId]);
        const piDel = await client.query(`DELETE FROM purchase_items WHERE shop_id = $1`, [shopId]);
        const pDel = await client.query(`DELETE FROM purchases WHERE shop_id = $1`, [shopId]);
        deletedCounts.purchases = pDel.rowCount || 0;
        deletedCounts.purchase_items = piDel.rowCount || 0;
        deletedCounts.supplier_payments = spDel.rowCount || 0;
      }

      if (catSet.has('stock')) {
        await safeExec(`DELETE FROM part_replacements WHERE shop_id = $1`, [shopId]);
        const uDel = await client.query(`DELETE FROM cycle_units WHERE shop_id = $1`, [shopId]);
        const bUpd = await client.query(
          `UPDATE cycle_variants SET bulk_qty = 0, updated_at = NOW() WHERE shop_id = $1 AND COALESCE(bulk_qty, 0) > 0`,
          [shopId]
        );
        deletedCounts.cycle_units = uDel.rowCount || 0;
        deletedCounts.bulk_variants_reset = bUpd.rowCount || 0;
      }

      if (catSet.has('customers')) {
        const cDel = await client.query(`DELETE FROM customers WHERE shop_id = $1`, [shopId]);
        deletedCounts.customers = cDel.rowCount || 0;
      }

      if (catSet.has('suppliers')) {
        await safeExec(`DELETE FROM supplier_brands WHERE shop_id = $1`, [shopId]);
        const sDel = await client.query(`DELETE FROM suppliers WHERE shop_id = $1`, [shopId]);
        deletedCounts.suppliers = sDel.rowCount || 0;
      }

      if (catSet.has('masters')) {
        const vDel = await client.query(`DELETE FROM cycle_variants WHERE shop_id = $1`, [shopId]);
        const mDel = await client.query(`DELETE FROM cycle_models WHERE shop_id = $1`, [shopId]);
        deletedCounts.cycle_variants = vDel.rowCount || 0;
        deletedCounts.cycle_models = mDel.rowCount || 0;
      }

      if (catSet.has('expenses')) {
        const expDel = await safeExec(`DELETE FROM expenses WHERE shop_id = $1`, [shopId]);
        deletedCounts.expenses = expDel.rowCount || 0;
      }

      // 5. Append-only audit log (never disable triggers)
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRow?.full_name || 'Owner',
        module_name: 'SECURITY',
        action_type: 'TRIAL_DATA_CLEANED',
        record_id: backupLog.id,
        new_value_json: {
          categories,
          deleted_counts: deletedCounts,
          backup_file: backupLog.file_name,
          reset_invoice_seq: resetInvoiceSeq,
        },
        ip_address: req.ip || '127.0.0.1',
      });

      return {
        success: true,
        backup_file: backupLog.file_name,
        backup_path: backupLog.file_path,
        backup_folder: path.dirname(backupLog.file_path),
        backup_relative_folder: path.relative(BACKUPS_ROOT, path.dirname(backupLog.file_path)).replace(/\\/g, '/'),
        deleted_counts: deletedCounts,
      };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    console.error('cleanTrialData error:', err);
    return res.status(500).json({ error: 'Failed to clean selected data' });
  }
}

module.exports = {
  recordAuditLog,
  performEncryptedBackupAndCloudUpload,
  getSecurityStatus,
  createBackupNow,
  autoCloseBackup,
  listBackupLogs,
  downloadBackup,
  verifyBackupDr,
  restoreBackup,
  listAuditLogs,
  getCleanDataCounts,
  cleanTrialData,
  getGdriveStatus,
  getGdriveAuthUrl,
  handleGdriveCallback,
  linkGdriveLocal,
  disconnectGdrive,
  updateGdriveSettings,
  listGdriveFiles,
  retryPendingUploads,
};
