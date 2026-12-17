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
  const electronStatePath = path.join(getDataDir(), 'cloud-backup-state.json');
  let electronState = null;
  if (process.env.CYCLEPRO_ELECTRON_MANAGED === '1' && fs.existsSync(electronStatePath)) {
    try {
      electronState = JSON.parse(fs.readFileSync(electronStatePath, 'utf8'));
    } catch {
      electronState = null;
    }
  }
  return {
    ...vpsSyncState,
    ...(electronState
      ? {
          last_auto_backup_at: electronState.last_upload_at || electronState.last_backup_at || vpsSyncState.last_auto_backup_at,
          last_auto_backup_status: electronState.last_status || vpsSyncState.last_auto_backup_status,
          last_trigger: electronState.last_trigger || vpsSyncState.last_trigger,
          last_error: electronState.last_error ?? vpsSyncState.last_error,
          pending_offline_backup: (electronState.pending_count || 0) > 0,
        }
      : {}),
    managed_by: process.env.CYCLEPRO_ELECTRON_MANAGED === '1' ? 'electron-backup-manager' : 'local-api',
    vps_configured: Boolean(
      String(process.env.BACKUP_SERVER_URL || process.env.VPS_API_URL || '').trim()
    ),
    interval_hours: Math.max(1, Number(process.env.VPS_AUTO_BACKUP_INTERVAL_HOURS || 6)),
  };
}

module.exports = {
  runAutoVpsBackupForShop,
  syncAllEligibleShopsVpsBackup,
  notifyOnlineReconnect,
  startVpsBackupScheduler,
  getVpsSyncStatus,
};
