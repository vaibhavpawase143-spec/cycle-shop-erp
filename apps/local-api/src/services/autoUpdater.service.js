const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { getBackupsDir, getUpdatesDir } = require('../config/paths');

const CURRENT_VERSION = process.env.APP_VERSION || '1.0.0';
const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
const STARTUP_DELAY_MS = 15 * 1000; // 15 seconds

const updaterState = {
  current_version: CURRENT_VERSION,
  last_check_at: null,
  last_check_status: 'IDLE',
  staged_version: null,
  staged_at: null,
  last_error: null,
};

let schedulerStarted = false;

function isNewerVersion(remoteVer, currentVer) {
  const rParts = String(remoteVer || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const cParts = String(currentVer || '0.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const r = rParts[i] || 0;
    const c = cParts[i] || 0;
    if (r > c) return true;
    if (r < c) return false;
  }
  return false;
}

function encryptPreUpdateSnapshot(payload) {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'cyclepro_local_backup_aes256_key_2026';
  const key = crypto.createHash('sha256').update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(payload, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('CPENC1', 'utf8'), iv, tag, enc]);
}

async function createPreUpdateSafetyBackup(nextVersion) {
  const backupsDir = getBackupsDir();
  fs.mkdirSync(backupsDir, { recursive: true });
  const shopsRes = await pool.query(`SELECT id, name, code, account_type FROM shops`);
  const payload = JSON.stringify({
    type: 'PRE_AUTO_UPDATE_BACKUP',
    from_version: CURRENT_VERSION,
    to_version: nextVersion,
    created_at: new Date().toISOString(),
    shops: shopsRes.rows,
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const outPath = path.join(backupsDir, `pre_update_v${nextVersion}_${stamp}.enc`);
  fs.writeFileSync(outPath, encryptPreUpdateSnapshot(payload));
  return outPath;
}

async function recordAutoUpdateAuditLog(nextVersion, bundlePath) {
  try {
    const shopsRes = await pool.query(`SELECT id FROM shops WHERE status = 'ACTIVE' LIMIT 20`);
    for (const s of shopsRes.rows) {
      await withShopRls(s.id, async (client) => {
        await client.query(
          `INSERT INTO audit_logs (
             id, shop_id, user_id, user_name_snapshot, module_name, action_type,
             record_id, new_value_json, ip_address
           )
           VALUES ($1, $2, NULL, 'System Auto-Updater', 'SYSTEM', 'AUTO_UPDATE_STAGED', $1, $3::jsonb, '127.0.0.1')`,
          [
            crypto.randomUUID(),
            s.id,
            JSON.stringify({
              from_version: CURRENT_VERSION,
              staged_version: nextVersion,
              bundle_path: bundlePath,
            }),
          ]
        );
      });
    }
  } catch (err) {
    console.warn('[autoUpdater] Audit log warning:', err.message);
  }
}

async function checkForBackgroundUpdate() {
  const manifestUrl = String(process.env.UPDATE_MANIFEST_URL || '').trim();
  updaterState.last_check_at = new Date().toISOString();
  updaterState.last_error = null;

  if (!manifestUrl) {
    updaterState.last_check_status = 'NOT_CONFIGURED';
    return getAutoUpdaterStatus();
  }

  try {
    const res = await fetch(manifestUrl, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      updaterState.last_check_status = 'MANIFEST_UNAVAILABLE';
      return getAutoUpdaterStatus();
    }
    const manifest = await res.json();
    const remoteVersion = String(manifest.version || '').trim();
    const downloadUrl = String(manifest.download_url || '').trim();

    if (!remoteVersion || !isNewerVersion(remoteVersion, CURRENT_VERSION)) {
      updaterState.last_check_status = 'UP_TO_DATE';
      return getAutoUpdaterStatus();
    }

    if (updaterState.staged_version === remoteVersion) {
      updaterState.last_check_status = 'UPDATE_STAGED';
      return getAutoUpdaterStatus();
    }

    if (!downloadUrl) {
      updaterState.last_check_status = 'MANIFEST_MISSING_URL';
      return getAutoUpdaterStatus();
    }

    const updatesDir = getUpdatesDir();
    fs.mkdirSync(updatesDir, { recursive: true });

    await createPreUpdateSafetyBackup(remoteVersion);

    const dlRes = await fetch(downloadUrl, { signal: AbortSignal.timeout(60000) });
    if (!dlRes.ok) {
      updaterState.last_check_status = 'DOWNLOAD_FAILED';
      return getAutoUpdaterStatus();
    }
    const arrayBuf = await dlRes.arrayBuffer();
    const bundleBuf = Buffer.from(arrayBuf);
    const bundleFile = path.join(updatesDir, `cyclepro-update-${remoteVersion}.bundle`);
    fs.writeFileSync(bundleFile, bundleBuf);

    const stagedAt = new Date().toISOString();
    fs.writeFileSync(
      path.join(updatesDir, 'staged.json'),
      JSON.stringify(
        {
          version: remoteVersion,
          bundle_file: bundleFile,
          release_notes: manifest.release_notes || '',
          staged_at: stagedAt,
        },
        null,
        2
      )
    );

    await recordAutoUpdateAuditLog(remoteVersion, bundleFile);

    updaterState.staged_version = remoteVersion;
    updaterState.staged_at = stagedAt;
    updaterState.last_check_status = 'UPDATE_STAGED';
    return getAutoUpdaterStatus();
  } catch (err) {
    updaterState.last_check_status = 'OFFLINE_SKIPPED';
    updaterState.last_error = err.message;
    return getAutoUpdaterStatus();
  }
}

function startAutoUpdaterScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const startupTimer = setTimeout(() => {
    checkForBackgroundUpdate().catch(() => {});
  }, STARTUP_DELAY_MS);
  if (typeof startupTimer.unref === 'function') startupTimer.unref();

  const recurringTimer = setInterval(() => {
    checkForBackgroundUpdate().catch(() => {});
  }, CHECK_INTERVAL_MS);
  if (typeof recurringTimer.unref === 'function') recurringTimer.unref();
}

function getAutoUpdaterStatus() {
  return {
    ...updaterState,
    manifest_configured: Boolean(String(process.env.UPDATE_MANIFEST_URL || '').trim()),
  };
}

module.exports = {
  CURRENT_VERSION,
  checkForBackgroundUpdate,
  startAutoUpdaterScheduler,
  getAutoUpdaterStatus,
};
