const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db/pool');
const { withShopRls } = require('../middleware/authRls');
const { getUpdatesDir } = require('../config/paths');
const { createEncryptedDatabaseSnapshot } = require('../db/safetyBackup');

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
let checkInProgress = false;

function persistUpdaterState() {
  const updatesDir = getUpdatesDir();
  fs.mkdirSync(updatesDir, { recursive: true });
  const statePath = path.join(updatesDir, 'auto-updater-state.json');
  const temporaryPath = `${statePath}.${process.pid}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(updaterState), { flag: 'w' });
  fs.renameSync(temporaryPath, statePath);
}

function restoreUpdaterState() {
  const statePath = path.join(getUpdatesDir(), 'auto-updater-state.json');
  if (!fs.existsSync(statePath)) return;
  try {
    Object.assign(updaterState, JSON.parse(fs.readFileSync(statePath, 'utf8')));
    updaterState.current_version = CURRENT_VERSION;
    if (updaterState.staged_version && !isNewerVersion(updaterState.staged_version, CURRENT_VERSION)) {
      updaterState.staged_version = null;
      updaterState.staged_at = null;
    }
  } catch (err) {
    console.warn('[autoUpdater] Could not restore background update state:', err.message);
  }
}

restoreUpdaterState();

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

async function createPreUpdateSafetyBackup(nextVersion) {
  const client = await pool.connect();
  try {
    return await createEncryptedDatabaseSnapshot(client, {
      type: 'PRE_AUTO_UPDATE_BACKUP',
      metadata: { from_version: CURRENT_VERSION, to_version: nextVersion },
    });
  } finally {
    client.release();
  }
}

async function recordAutoUpdateAuditLog(nextVersion, bundlePath) {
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
}

async function checkForBackgroundUpdate() {
  if (checkInProgress) return getAutoUpdaterStatus();
  checkInProgress = true;
  const manifestUrl = String(process.env.UPDATE_MANIFEST_URL || '').trim();
  updaterState.last_check_at = new Date().toISOString();
  updaterState.last_error = null;

  if (!manifestUrl) {
    updaterState.last_check_status = 'NOT_CONFIGURED';
    checkInProgress = false;
    persistUpdaterState();
    return getAutoUpdaterStatus();
  }

  try {
    const manifestAddress = new URL(manifestUrl);
    if (manifestAddress.protocol !== 'https:') {
      throw new Error('Update manifest URL must use HTTPS');
    }
    const res = await fetch(manifestUrl, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      updaterState.last_check_status = 'MANIFEST_UNAVAILABLE';
      return getAutoUpdaterStatus();
    }
    const manifest = await res.json();
    const remoteVersion = String(manifest.version || '').trim();
    const downloadUrl = String(manifest.download_url || '').trim();

    if (!/^\d+\.\d+\.\d+$/.test(remoteVersion)) {
      updaterState.last_check_status = 'MANIFEST_INVALID_VERSION';
      return getAutoUpdaterStatus();
    }

    if (!isNewerVersion(remoteVersion, CURRENT_VERSION)) {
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

    const downloadAddress = new URL(downloadUrl);
    if (
      downloadAddress.protocol !== 'https:' ||
      !downloadAddress.pathname.toLowerCase().endsWith('.exe')
    ) {
      updaterState.last_check_status = 'MANIFEST_INVALID_DOWNLOAD_URL';
      return getAutoUpdaterStatus();
    }

    const expectedSha256 = String(manifest.sha256 || '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(expectedSha256)) {
      updaterState.last_check_status = 'MANIFEST_MISSING_CHECKSUM';
      return getAutoUpdaterStatus();
    }

    const updatesDir = getUpdatesDir();
    fs.mkdirSync(updatesDir, { recursive: true });

    const dlRes = await fetch(downloadUrl, { signal: AbortSignal.timeout(60000) });
    if (!dlRes.ok) {
      updaterState.last_check_status = 'DOWNLOAD_FAILED';
      return getAutoUpdaterStatus();
    }
    const arrayBuf = await dlRes.arrayBuffer();
    const bundleBuf = Buffer.from(arrayBuf);
    if (bundleBuf.length > 512 * 1024 * 1024) {
      updaterState.last_check_status = 'DOWNLOAD_TOO_LARGE';
      return getAutoUpdaterStatus();
    }
    const actualSha256 = crypto.createHash('sha256').update(bundleBuf).digest('hex');
    if (actualSha256 !== expectedSha256) {
      updaterState.last_check_status = 'CHECKSUM_MISMATCH';
      throw new Error('Downloaded update checksum does not match the manifest');
    }

    await createPreUpdateSafetyBackup(remoteVersion);

    const bundleFile = path.join(updatesDir, `cyclepro-update-${remoteVersion}.exe`);
    const temporaryBundle = `${bundleFile}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryBundle, bundleBuf, { flag: 'w' });
    fs.renameSync(temporaryBundle, bundleFile);

    const stagedAt = new Date().toISOString();
    const stagedPath = path.join(updatesDir, 'staged.json');
    const stagedTmpPath = `${stagedPath}.${process.pid}.tmp`;
    fs.writeFileSync(stagedTmpPath, JSON.stringify({
      version: remoteVersion,
      bundle_file: bundleFile,
      sha256: actualSha256,
      release_notes: manifest.release_notes || '',
      staged_at: stagedAt,
    }, null, 2));
    fs.renameSync(stagedTmpPath, stagedPath);

    try {
      await recordAutoUpdateAuditLog(remoteVersion, bundleFile);
    } catch (err) {
      fs.unlinkSync(stagedPath);
      fs.unlinkSync(bundleFile);
      throw err;
    }

    updaterState.staged_version = remoteVersion;
    updaterState.staged_at = stagedAt;
    updaterState.last_check_status = 'UPDATE_STAGED';
    return getAutoUpdaterStatus();
  } catch (err) {
    if (updaterState.last_check_status !== 'CHECKSUM_MISMATCH') {
      updaterState.last_check_status = 'OFFLINE_SKIPPED';
    }
    updaterState.last_error = err.message;
    return getAutoUpdaterStatus();
  } finally {
    checkInProgress = false;
    persistUpdaterState();
  }
}

function startAutoUpdaterScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const startupTimer = setTimeout(() => {
    checkForBackgroundUpdate().catch((err) => {
      console.error('[autoUpdater] Startup check failed:', err);
    });
  }, STARTUP_DELAY_MS);
  if (typeof startupTimer.unref === 'function') startupTimer.unref();

  const recurringTimer = setInterval(() => {
    checkForBackgroundUpdate().catch((err) => {
      console.error('[autoUpdater] Scheduled check failed:', err);
    });
  }, CHECK_INTERVAL_MS);
  if (typeof recurringTimer.unref === 'function') recurringTimer.unref();
}

function getAutoUpdaterStatus() {
  return {
    ...updaterState,
    managed_by: process.env.CYCLEPRO_ELECTRON_MANAGED === '1' ? 'electron-updater' : 'local-api',
    manifest_configured: Boolean(String(process.env.UPDATE_MANIFEST_URL || '').trim()),
  };
}

module.exports = {
  CURRENT_VERSION,
  checkForBackgroundUpdate,
  startAutoUpdaterScheduler,
  getAutoUpdaterStatus,
};
