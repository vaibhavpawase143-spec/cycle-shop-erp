const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { performEncryptedBackupAndCloudUpload } = require('../controllers/security.controller');
const { getDataDir } = require('../config/paths');

const JWT_SECRET = process.env.JWT_SECRET || 'cyclepro_dev_secret_change_in_prod';

const vpsSyncState = {
  last_auto_backup_at: null,
  last_auto_backup_status: 'IDLE',
  last_trigger: null,
  last_error: null,
  pending_offline_backup: false,
  pending_shop_ids: [],
};

let vpsSchedulerStarted = false;
let reconnectCheckTimer = null;
let driveBatchInFlight = false;
const activeShopDriveLocks = new Set();
const lastShopDriveRunAt = new Map();
const DRIVE_DEDUP_COOLDOWN_MS = 5 * 60 * 1000;
const STATE_FILE = path.join(getDataDir(), 'vps-backup-state.json');

function persistVpsSyncState() {
  const temporaryPath = `${STATE_FILE}.${process.pid}.tmp`;
  fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
  fs.writeFileSync(temporaryPath, JSON.stringify(vpsSyncState), { flag: 'w' });
  fs.renameSync(temporaryPath, STATE_FILE);
}

function restoreVpsSyncState() {
  if (!fs.existsSync(STATE_FILE)) return;
  try {
    const savedState = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
    Object.assign(vpsSyncState, savedState);
  } catch (err) {
    console.warn('[vpsBackupSync] Could not restore background backup state:', err.message);
  }
}

function markShopBackupPending(shopId, pending) {
  const pendingShopIds = new Set(vpsSyncState.pending_shop_ids || []);
  if (pending) pendingShopIds.add(shopId);
  else pendingShopIds.delete(shopId);
  vpsSyncState.pending_shop_ids = [...pendingShopIds];
  vpsSyncState.pending_offline_backup = vpsSyncState.pending_shop_ids.length > 0;
}

async function runAutoVpsBackupForShop(shopId, triggerReason = 'SCHEDULED_6H', existingBackupFile = null) {
  const vpsApiUrl = String(process.env.VPS_API_URL || '').trim().replace(/\/+$/, '');
  if (!vpsApiUrl) {
    vpsSyncState.last_auto_backup_status = 'NOT_CONFIGURED';
    persistVpsSyncState();
    return { skipped: true, reason: 'VPS_API_URL unset' };
  }

  try {
    const eligibility = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT s.id, s.owner_id, s.account_type, s.code AS shop_code,
                l.status AS license_status,
                COALESCE(l.expiry_date, l.trial_ends_at) AS expiry_date
         FROM shops s
         LEFT JOIN LATERAL (
           SELECT status, expiry_date, trial_ends_at
           FROM licenses
           WHERE shop_id = s.id
           ORDER BY created_at DESC
           LIMIT 1
         ) l ON TRUE
         WHERE s.id = $1
         LIMIT 1`,
        [shopId]
      );
      return r.rows[0] || null;
    });

    if (
      !eligibility ||
      eligibility.account_type !== 'REGISTERED' ||
      eligibility.license_status !== 'ACTIVE' ||
      (eligibility.expiry_date && new Date(eligibility.expiry_date).getTime() <= Date.now())
    ) {
      vpsSyncState.last_auto_backup_status = 'LOCAL_ONLY_TRIAL_OR_UNLICENSED';
      markShopBackupPending(shopId, false);
      persistVpsSyncState();
      return { skipped: true, reason: 'Shop is not REGISTERED + ACTIVE licensed' };
    }

    let backupFile = existingBackupFile;
    if (!backupFile || !fs.existsSync(backupFile.file_path)) {
      backupFile = await withShopRls(shopId, async (client) =>
        performEncryptedBackupAndCloudUpload(client, {
          shopId,
          userId: null,
          firmId: null,
          backupType: 'AUTO_LOCAL',
          triggerSource: 'AUTO_SCHEDULE',
          ipAddress: '127.0.0.1',
        })
      );
    }

    const encBuffer = fs.readFileSync(backupFile.file_path);
    const serviceToken = jwt.sign(
      {
        shop_id: shopId,
        owner_id: eligibility.owner_id,
        role: 'OWNER',
        purpose: 'VPS_AUTO_BACKUP',
      },
      JWT_SECRET,
      { expiresIn: '5m' }
    );

    const res = await fetch(`${vpsApiUrl}/api/vps-vault/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        Authorization: `Bearer ${serviceToken}`,
        'X-Backup-Checksum': backupFile.checksum_hash || '',
      },
      body: encBuffer,
      signal: AbortSignal.timeout(30000),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error || `VPS sync HTTP ${res.status}`);
    }

    const data = await res.json();
    vpsSyncState.last_auto_backup_at = data.last_backup_at || new Date().toISOString();
    vpsSyncState.last_auto_backup_status = 'SYNCED';
    vpsSyncState.last_trigger = triggerReason;
    vpsSyncState.last_error = null;
    markShopBackupPending(shopId, false);
    persistVpsSyncState();
    return { ok: true, ...data };
  } catch (err) {
    markShopBackupPending(shopId, true);
    vpsSyncState.last_auto_backup_status = 'OFFLINE_PENDING';
    vpsSyncState.last_trigger = triggerReason;
    vpsSyncState.last_error = err.message;
    persistVpsSyncState();
    return { ok: false, error: err.message };
  }
}

async function syncAllEligibleShopsVpsBackup(triggerReason = 'SCHEDULED_6H') {
  const vpsApiUrl = String(process.env.VPS_API_URL || '').trim();
  if (!vpsApiUrl) return;

  try {
    const res = await pool.query(
      `SELECT DISTINCT s.id
       FROM shops s
       JOIN licenses l ON l.shop_id = s.id
       WHERE s.account_type = 'REGISTERED'
         AND s.status = 'ACTIVE'
         AND l.status = 'ACTIVE'
         AND COALESCE(l.expiry_date, l.trial_ends_at) > NOW()`
    );
    for (const row of res.rows) {
      await runAutoVpsBackupForShop(row.id, triggerReason);
    }
  } catch (err) {
    console.warn('[vpsBackupSync] Background batch warning:', err.message);
  }
}

async function notifyOnlineReconnect() {
  if (!vpsSyncState.pending_offline_backup) return;
  await syncAllEligibleShopsVpsBackup('ONLINE_RECONNECT');
}

async function retryPendingBackupWhenOnline() {
  if (!vpsSyncState.pending_offline_backup) return;
  const vpsApiUrl = String(process.env.VPS_API_URL || '').trim().replace(/\/+$/, '');
  if (!vpsApiUrl) return;

  try {
    const response = await fetch(`${vpsApiUrl}/health`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return;
    await syncAllEligibleShopsVpsBackup('ONLINE_RECONNECT');
  } catch {
    // Keep the pending flag until the configured VPS is reachable again.
  }
}

async function runBackupAndDriveSyncForShop(shopId, triggerReason = 'AUTO_LINKED', { force = false } = {}) {
  if (!shopId) return { skipped: true, reason: 'missing shopId' };
  if (activeShopDriveLocks.has(shopId)) {
    return { skipped: true, reason: 'shop sync already in progress' };
  }
  const prevMs = lastShopDriveRunAt.get(shopId) || 0;
  if (!force && prevMs && Date.now() - prevMs < DRIVE_DEDUP_COOLDOWN_MS) {
    return { skipped: true, reason: 'dedup cooldown active' };
  }

  activeShopDriveLocks.add(shopId);
  try {
    const shopMeta = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT s.id, s.code AS shop_code, s.name AS shop_name, s.account_type, s.gstin,
                s.phone AS shop_phone, s.owner_email, s.ux_preferences, s.is_active, s.status,
                o.full_name AS owner_name, o.phone AS owner_mobile, o.email AS owner_record_email,
                l.plan_name, l.plan_type, l.status AS license_status,
                COALESCE(l.expiry_date, l.trial_ends_at) AS license_expires_at
         FROM shops s
         LEFT JOIN owners o ON o.id = s.owner_id
         LEFT JOIN LATERAL (
           SELECT plan_name, plan_type, status, expiry_date, trial_ends_at
           FROM licenses
           WHERE shop_id = s.id
           ORDER BY created_at DESC
           LIMIT 1
         ) l ON TRUE
         WHERE s.id = $1
         LIMIT 1`,
        [shopId]
      );
      return r.rows[0] || null;
    });

    if (!shopMeta || !shopMeta.is_active || shopMeta.status !== 'ACTIVE') {
      return { skipped: true, reason: 'shop inactive' };
    }
    const backupEmail = String(shopMeta.ux_preferences?.backup_email || '').trim();
    if (!backupEmail) {
      return { skipped: true, reason: 'backup_email not linked' };
    }

    const backupLog = await withShopRls(shopId, async (client) =>
      performEncryptedBackupAndCloudUpload(client, {
        shopId,
        userId: null,
        firmId: null,
        backupType: 'AUTO_LOCAL',
        triggerSource: 'AUTO_SCHEDULE',
        ipAddress: '127.0.0.1',
      })
    );

    const fileBuf = fs.readFileSync(backupLog.file_path);
    const { storeVaultAndPushDriveWebhook } = require('../controllers/vpsVault.controller');
    const vaultRes = await storeVaultAndPushDriveWebhook(shopMeta, fileBuf);
    if (vaultRes.drive_webhook?.pushed && backupLog?.id) {
      await withShopRls(shopId, (client) =>
        client.query(
          `UPDATE backup_logs
           SET cloud_provider = 'GOOGLE_DRIVE', cloud_upload_status = 'UPLOADED', cloud_error = NULL
           WHERE id = $1`,
          [backupLog.id]
        )
      ).catch(() => {});
    }
    lastShopDriveRunAt.set(shopId, Date.now());
    vpsSyncState.last_auto_backup_at = vaultRes.last_backup_at;
    vpsSyncState.last_auto_backup_status = vaultRes.drive_webhook?.pushed ? 'DRIVE_SYNCED' : 'VAULT_SYNCED';
    vpsSyncState.last_trigger = triggerReason;
    vpsSyncState.last_error = vaultRes.drive_webhook?.error || null;
    persistVpsSyncState();
    return { ok: true, backup_id: backupLog.id, ...vaultRes };
  } catch (err) {
    console.error(`[vpsBackupSync] Auto backup/Drive sync failed for ${shopId}:`, err.message);
    vpsSyncState.last_error = err.message;
    persistVpsSyncState();
    return { ok: false, error: err.message };
  } finally {
    activeShopDriveLocks.delete(shopId);
  }
}

async function syncAllLinkedEmailShops(triggerReason = 'SCHEDULED_DRIVE_SYNC') {
  if (driveBatchInFlight) return { skipped: true, reason: 'batch already running' };
  driveBatchInFlight = true;
  try {
    const res = await pool.query(
      `SELECT id
       FROM shops
       WHERE is_active = TRUE
         AND status = 'ACTIVE'
         AND COALESCE(ux_preferences->>'backup_email', '') <> ''`
    );
    for (const row of res.rows) {
      await runBackupAndDriveSyncForShop(row.id, triggerReason);
    }
    return { ok: true, count: res.rows.length };
  } catch (err) {
    console.error('[vpsBackupSync] Linked-email Drive batch failed:', err.message);
    return { ok: false, error: err.message };
  } finally {
    driveBatchInFlight = false;
  }
}

function startVpsBackupScheduler() {
  if (vpsSchedulerStarted) return;
  vpsSchedulerStarted = true;
  restoreVpsSyncState();

  const hours = Math.max(1, Number(process.env.VPS_AUTO_BACKUP_INTERVAL_HOURS || 6));
  const intervalMs = hours * 60 * 60 * 1000;

  const timer = setInterval(() => {
    syncAllEligibleShopsVpsBackup(`SCHEDULED_${hours}H`).catch((err) => {
      console.warn('[vpsBackupSync] Scheduled backup failed:', err.message);
    });
    syncAllLinkedEmailShops(`SCHEDULED_DRIVE_${hours}H`).catch((err) => {
      console.error('[vpsBackupSync] Scheduled Drive sync failed:', err.message);
    });
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();

  reconnectCheckTimer = setInterval(() => {
    retryPendingBackupWhenOnline().catch((err) => {
      console.warn('[vpsBackupSync] Reconnect check warning:', err.message);
    });
  }, 15000);
  if (typeof reconnectCheckTimer.unref === 'function') reconnectCheckTimer.unref();
}

function getVpsSyncStatus() {
  return {
    ...vpsSyncState,
    vps_configured: Boolean(String(process.env.VPS_API_URL || '').trim()),
    interval_hours: Math.max(1, Number(process.env.VPS_AUTO_BACKUP_INTERVAL_HOURS || 6)),
  };
}

module.exports = {
  runAutoVpsBackupForShop,
  syncAllEligibleShopsVpsBackup,
  runBackupAndDriveSyncForShop,
  syncAllLinkedEmailShops,
  notifyOnlineReconnect,
  startVpsBackupScheduler,
  getVpsSyncStatus,
};
