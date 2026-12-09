const fs = require('fs');
const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { performEncryptedBackupAndCloudUpload } = require('../controllers/security.controller');

const JWT_SECRET = process.env.JWT_SECRET || 'cyclepro_dev_secret_change_in_prod';

const vpsSyncState = {
  last_auto_backup_at: null,
  last_auto_backup_status: 'IDLE',
  last_trigger: null,
  last_error: null,
  pending_offline_backup: false,
};

let vpsSchedulerStarted = false;

async function runAutoVpsBackupForShop(shopId, triggerReason = 'SCHEDULED_6H', existingBackupFile = null) {
  const vpsApiUrl = String(process.env.VPS_API_URL || '').trim().replace(/\/+$/, '');
  if (!vpsApiUrl) {
    vpsSyncState.last_auto_backup_status = 'NOT_CONFIGURED';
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
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceToken}`,
      },
      body: JSON.stringify({
        encrypted_base64: encBuffer.toString('base64'),
        checksum_hash: backupFile.checksum_hash || '',
      }),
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
    vpsSyncState.pending_offline_backup = false;
    return { ok: true, ...data };
  } catch (err) {
    vpsSyncState.pending_offline_backup = true;
    vpsSyncState.last_auto_backup_status = 'OFFLINE_PENDING';
    vpsSyncState.last_trigger = triggerReason;
    vpsSyncState.last_error = err.message;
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

function startVpsBackupScheduler() {
  if (vpsSchedulerStarted) return;
  vpsSchedulerStarted = true;

  const hours = Math.max(1, Number(process.env.VPS_AUTO_BACKUP_INTERVAL_HOURS || 6));
  const intervalMs = hours * 60 * 60 * 1000;

  const timer = setInterval(() => {
    syncAllEligibleShopsVpsBackup('SCHEDULED_6H').catch(() => {});
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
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
  notifyOnlineReconnect,
  startVpsBackupScheduler,
  getVpsSyncStatus,
};
