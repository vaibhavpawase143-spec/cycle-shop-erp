const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const BACKUP_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
const RETRY_FLUSH_MS = 15 * 60 * 1000; // 15 minutes
const KEEP_LOCAL_BACKUPS = 3;

function execFileAsync(bin, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { windowsHide: true, ...options }, (err, stdout, stderr) => {
      if (err) {
        const detail = String(stderr || err.message || '').trim();
        reject(new Error(detail || `${path.basename(bin)} exited with error`));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function upsertEnvValues(envPath, updates) {
  let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  for (const [key, val] of Object.entries(updates)) {
    const cleanVal = String(val ?? '').replace(/[\r\n]/g, '');
    const rx = new RegExp(`^${key}=.*$`, 'm');
    if (rx.test(content)) {
      content = content.replace(rx, `${key}=${cleanVal}`);
    } else {
      content = `${content.trimEnd()}\n${key}=${cleanVal}\n`;
    }
  }
  fs.writeFileSync(envPath, content, 'utf8');
}

function createBackupManager({
  userDataDir,
  getPgBinDir,
  getEnvPath,
  parseEnvFile,
  getAppVersion,
  appendLog,
}) {
  const pendingDir = path.join(userDataDir, 'pending-backups');
  const preUpdateDir = path.join(userDataDir, 'pre-update-backups');
  const statePath = path.join(userDataDir, 'cloud-backup-state.json');

  fs.mkdirSync(pendingDir, { recursive: true });
  fs.mkdirSync(preUpdateDir, { recursive: true });

  let backupInProgress = false;
  let flushInProgress = false;
  let scheduleTimer = null;
  let retryTimer = null;

  function readState() {
    const defaults = {
      last_backup_at: null,
      last_upload_at: null,
      last_status: 'IDLE',
      last_error: null,
      last_trigger: null,
      last_archive_file: null,
      pending_count: 0,
    };
    if (!fs.existsSync(statePath)) return defaults;
    try {
      return { ...defaults, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) };
    } catch {
      return defaults;
    }
  }

  function writeState(patch) {
    const next = { ...readState(), ...patch, pending_count: listPendingFiles().length };
    fs.writeFileSync(statePath, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }

  function listPendingFiles() {
    if (!fs.existsSync(pendingDir)) return [];
    return fs
      .readdirSync(pendingDir)
      .filter((f) => f.endsWith('.dump'))
      .map((name) => {
        const dumpPath = path.join(pendingDir, name);
        const metaPath = `${dumpPath}.meta.json`;
        const stat = fs.statSync(dumpPath);
        return { name, dumpPath, metaPath, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => a.mtimeMs - b.mtimeMs);
  }

  function pruneLocalBackups(dirPath, keepCount = KEEP_LOCAL_BACKUPS) {
    if (!fs.existsSync(dirPath)) return;
    const files = fs
      .readdirSync(dirPath)
      .filter((f) => f.endsWith('.dump'))
      .map((name) => {
        const fullPath = path.join(dirPath, name);
        return { name, fullPath, mtimeMs: fs.statSync(fullPath).mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    for (let i = keepCount; i < files.length; i += 1) {
      try {
        fs.unlinkSync(files[i].fullPath);
        if (fs.existsSync(`${files[i].fullPath}.meta.json`)) {
          fs.unlinkSync(`${files[i].fullPath}.meta.json`);
        }
      } catch {
        // ignore
      }
    }
  }

  function getConfig() {
    const envValues = parseEnvFile(getEnvPath());
    return {
      backup_server_url: String(envValues.BACKUP_SERVER_URL || '').trim().replace(/\/+$/, ''),
      shop_code: String(envValues.SHOP_CODE || '').trim().toUpperCase(),
      has_api_key: Boolean(String(envValues.BACKUP_API_KEY || '').trim()),
      db_port: Number(envValues.DB_PORT || 55433),
      db_name: String(envValues.DB_NAME || 'cyclepro_erp').trim(),
      db_user: String(envValues.DB_USER || 'cyclepro').trim(),
    };
  }

  function saveConfig({ backup_server_url, shop_code, backup_api_key }) {
    const updates = {};
    if (backup_server_url !== undefined) {
      updates.BACKUP_SERVER_URL = String(backup_server_url || '').trim().replace(/\/+$/, '');
    }
    if (shop_code !== undefined) {
      updates.SHOP_CODE = String(shop_code || '').trim().toUpperCase();
    }
    if (backup_api_key !== undefined && String(backup_api_key).trim() !== '') {
      updates.BACKUP_API_KEY = String(backup_api_key).trim();
    }
    upsertEnvValues(getEnvPath(), updates);
    return getConfig();
  }

  async function collectShopInfo(envValues) {
    const binDir = getPgBinDir();
    const psqlBin = binDir ? path.join(binDir, process.platform === 'win32' ? 'psql.exe' : 'psql') : null;
    const dbPort = String(envValues.DB_PORT || 55433);
    const dbName = String(envValues.DB_NAME || 'cyclepro_erp');
    const dbUser = String(envValues.DB_USER || 'cyclepro');
    const pgEnv = { ...process.env };
    if (envValues.DB_PASSWORD) pgEnv.PGPASSWORD = envValues.DB_PASSWORD;

    const info = {
      shop_name: 'CyclePro Showroom',
      owner_name: null,
      city: null,
      phone: null,
      gst_mode: null,
      app_version: getAppVersion(),
      schema_version: '0',
    };

    if (!psqlBin || !fs.existsSync(psqlBin)) return info;

    try {
      const sql = `
        SELECT json_build_object(
          'shop_name', COALESCE((SELECT name FROM shops ORDER BY created_at ASC LIMIT 1), 'CyclePro Showroom'),
          'owner_name', (SELECT full_name FROM users WHERE role = 'SHOP_OWNER' ORDER BY created_at ASC LIMIT 1),
          'city', (SELECT city FROM shops ORDER BY created_at ASC LIMIT 1),
          'phone', (SELECT phone FROM shops ORDER BY created_at ASC LIMIT 1),
          'gst_mode', (SELECT gst_mode FROM shop_settings ORDER BY created_at ASC LIMIT 1),
          'schema_version', COALESCE((SELECT COUNT(*)::text FROM schema_migrations), '0'),
          'latest_migration', (SELECT filename FROM schema_migrations ORDER BY applied_at DESC, filename DESC LIMIT 1)
        )::text
      `;
      const { stdout } = await execFileAsync(
        psqlBin,
        ['-w', '-h', '127.0.0.1', '-p', dbPort, '-U', dbUser, '-d', dbName, '-tAc', sql],
        { env: pgEnv, timeout: 8000 }
      );
      const parsed = JSON.parse(stdout.trim() || '{}');
      return { ...info, ...parsed, app_version: getAppVersion() };
    } catch {
      return info;
    }
  }

  async function createLocalDump({ trigger = 'manual', targetDir = pendingDir } = {}) {
    const binDir = getPgBinDir();
    if (!binDir) throw new Error('PostgreSQL binaries (pg_dump) not found');

    const pgDumpBin = path.join(binDir, process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump');
    if (!fs.existsSync(pgDumpBin)) throw new Error('pg_dump.exe is missing from postgres/bin');

    const envValues = parseEnvFile(getEnvPath());
    const dbPort = String(envValues.DB_PORT || 55433);
    const dbName = String(envValues.DB_NAME || 'cyclepro_erp');
    const dbUser = String(envValues.DB_USER || 'cyclepro');
    const pgEnv = { ...process.env };
    if (envValues.DB_PASSWORD) pgEnv.PGPASSWORD = envValues.DB_PASSWORD;

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dumpPath = path.join(targetDir, `cyclepro-${trigger}-${stamp}.dump`);
    const tmpDump = `${dumpPath}.tmp`;

    await execFileAsync(
      pgDumpBin,
      ['-Fc', '-h', '127.0.0.1', '-p', dbPort, '-U', dbUser, '-f', tmpDump, dbName],
      { env: pgEnv, timeout: 120000 }
    );
    fs.renameSync(tmpDump, dumpPath);

    const sha256 = await sha256File(dumpPath);
    const shopInfo = await collectShopInfo(envValues);
    const meta = {
      trigger,
      sha256,
      shopInfo,
      appVersion: getAppVersion(),
      schemaVersion: String(shopInfo.schema_version || '0'),
      created_at: new Date().toISOString(),
    };
    fs.writeFileSync(`${dumpPath}.meta.json`, JSON.stringify(meta, null, 2), 'utf8');
    return { dumpPath, meta };
  }

  async function uploadDumpToVps(dumpPath, meta, { timeoutMs = 15000 } = {}) {
    const envValues = parseEnvFile(getEnvPath());
    const serverUrl = String(envValues.BACKUP_SERVER_URL || '').trim().replace(/\/+$/, '');
    const shopCode = String(envValues.SHOP_CODE || '').trim().toUpperCase();
    const apiKey = String(envValues.BACKUP_API_KEY || '').trim();

    if (!serverUrl || !shopCode || !apiKey) {
      throw new Error('Cloud backup server URL, Shop Code, or API Key is not configured');
    }

    const bytes = fs.readFileSync(dumpPath);
    const form = new FormData();
    form.append('backup', new Blob([bytes], { type: 'application/octet-stream' }), path.basename(dumpPath));
    form.append('sha256', meta.sha256);
    form.append('trigger', meta.trigger || 'manual');
    form.append('appVersion', meta.appVersion || getAppVersion());
    form.append('schemaVersion', meta.schemaVersion || '0');
    form.append('shopInfo', JSON.stringify(meta.shopInfo || {}));

    const res = await fetch(`${serverUrl}/api/v1/backups/upload`, {
      method: 'POST',
      headers: {
        'X-Shop-Code': shopCode,
        'X-Shop-Key': apiKey,
      },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `VPS backup upload failed (HTTP ${res.status})`);
    }
    return data;
  }

  async function flushPendingBackups({ timeoutMs = 15000 } = {}) {
    if (flushInProgress) return { uploaded: 0, remaining: listPendingFiles().length };
    const cfg = getConfig();
    if (!cfg.backup_server_url || !cfg.shop_code || !cfg.has_api_key) {
      return { uploaded: 0, remaining: listPendingFiles().length };
    }

    flushInProgress = true;
    let uploaded = 0;
    try {
      const pending = listPendingFiles();
      // Keep newest 3 on disk even if uploaded; track uploaded files via .uploaded marker or delete older ones
      for (const item of pending) {
        const uploadedMarker = `${item.dumpPath}.uploaded`;
        if (fs.existsSync(uploadedMarker)) continue;

        let meta;
        if (fs.existsSync(item.metaPath)) {
          meta = JSON.parse(fs.readFileSync(item.metaPath, 'utf8'));
        } else {
          meta = {
            trigger: 'scheduled',
            sha256: await sha256File(item.dumpPath),
            appVersion: getAppVersion(),
            schemaVersion: '0',
            shopInfo: {},
          };
        }

        const result = await uploadDumpToVps(item.dumpPath, meta, { timeoutMs });
        fs.writeFileSync(uploadedMarker, result.uploaded_at || new Date().toISOString(), 'utf8');
        uploaded += 1;
        writeState({
          last_upload_at: result.uploaded_at || new Date().toISOString(),
          last_status: 'UPLOADED',
          last_error: null,
          last_archive_file: result.archive_file || null,
        });
      }

      // Prune uploaded files keeping last 3 local backups
      const all = listPendingFiles();
      if (all.length > KEEP_LOCAL_BACKUPS) {
        const sortedDesc = [...all].sort((a, b) => b.mtimeMs - a.mtimeMs);
        for (let i = KEEP_LOCAL_BACKUPS; i < sortedDesc.length; i += 1) {
          const item = sortedDesc[i];
          if (fs.existsSync(`${item.dumpPath}.uploaded`)) {
            try {
              fs.unlinkSync(item.dumpPath);
              if (fs.existsSync(item.metaPath)) fs.unlinkSync(item.metaPath);
              fs.unlinkSync(`${item.dumpPath}.uploaded`);
            } catch {
              // ignore
            }
          }
        }
      }

      return { uploaded, remaining: listPendingFiles().filter((p) => !fs.existsSync(`${p.dumpPath}.uploaded`)).length };
    } catch (err) {
      writeState({ last_status: 'OFFLINE_QUEUED', last_error: err.message });
      return { uploaded, error: err.message };
    } finally {
      flushInProgress = false;
    }
  }

  async function runBackup({ trigger = 'manual', timeoutMs = 15000 } = {}) {
    if (backupInProgress) {
      return { ok: false, error: 'A backup is already in progress' };
    }
    backupInProgress = true;
    try {
      const targetDir = trigger === 'pre-update' ? preUpdateDir : pendingDir;
      const { dumpPath, meta } = await createLocalDump({ trigger, targetDir });
      writeState({
        last_backup_at: meta.created_at,
        last_trigger: trigger,
        last_status: 'LOCAL_DUMP_READY',
      });
      appendLog(userDataDir, `[backupManager] Created ${trigger} dump: ${path.basename(dumpPath)}`);

      const cfg = getConfig();
      if (!cfg.backup_server_url || !cfg.shop_code || !cfg.has_api_key) {
        pruneLocalBackups(targetDir, KEEP_LOCAL_BACKUPS);
        return { ok: true, local_only: true, dump_path: dumpPath, status: writeState({ last_status: 'LOCAL_ONLY' }) };
      }

      try {
        const uploaded = await uploadDumpToVps(dumpPath, meta, { timeoutMs });
        if (targetDir === pendingDir) {
          fs.writeFileSync(`${dumpPath}.uploaded`, uploaded.uploaded_at || new Date().toISOString(), 'utf8');
        }
        pruneLocalBackups(targetDir, KEEP_LOCAL_BACKUPS);
        const status = writeState({
          last_upload_at: uploaded.uploaded_at || new Date().toISOString(),
          last_status: 'UPLOADED',
          last_error: null,
          last_archive_file: uploaded.archive_file || null,
        });
        appendLog(userDataDir, `[backupManager] Uploaded ${trigger} backup to VPS (${uploaded.archive_file}).`);
        return { ok: true, uploaded, status };
      } catch (uploadErr) {
        const status = writeState({
          last_status: 'OFFLINE_QUEUED',
          last_error: uploadErr.message,
        });
        appendLog(userDataDir, `[backupManager] VPS upload queued offline (${trigger}): ${uploadErr.message}`);
        return { ok: true, queued_offline: true, error: uploadErr.message, status };
      }
    } catch (err) {
      const status = writeState({ last_status: 'FAILED', last_error: err.message });
      appendLog(userDataDir, `[backupManager] Backup failed (${trigger}): ${err.message}`);
      return { ok: false, error: err.message, status };
    } finally {
      backupInProgress = false;
    }
  }

  async function registerShopWithVps({ backup_server_url, admin_bootstrap_key, shop_name, owner_name, city, phone }) {
    const cleanUrl = String(backup_server_url || '').trim().replace(/\/+$/, '');
    if (!cleanUrl || !admin_bootstrap_key || !shop_name) {
      throw new Error('Server URL, Admin Bootstrap Key, and Shop Name are required');
    }
    const res = await fetch(`${cleanUrl}/api/v1/shops/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Bootstrap-Key': String(admin_bootstrap_key).trim(),
      },
      body: JSON.stringify({ shop_name, owner_name, city, phone }),
      signal: AbortSignal.timeout(12000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Registration failed (HTTP ${res.status})`);
    }
    const cfg = saveConfig({
      backup_server_url: cleanUrl,
      shop_code: data.shop_code,
      backup_api_key: data.backup_api_key,
    });
    return { ...data, config: cfg };
  }

  function startScheduler() {
    if (scheduleTimer) return;
    // Initial flush of any pending offline backups after 30s
    setTimeout(() => {
      flushPendingBackups({ timeoutMs: 12000 }).catch(() => {});
    }, 30000).unref();

    scheduleTimer = setInterval(() => {
      runBackup({ trigger: 'scheduled', timeoutMs: 15000 }).catch(() => {});
    }, BACKUP_INTERVAL_MS);
    scheduleTimer.unref();

    retryTimer = setInterval(() => {
      flushPendingBackups({ timeoutMs: 12000 }).catch(() => {});
    }, RETRY_FLUSH_MS);
    retryTimer.unref();
  }

  function stopScheduler() {
    if (scheduleTimer) clearInterval(scheduleTimer);
    if (retryTimer) clearInterval(retryTimer);
    scheduleTimer = null;
    retryTimer = null;
  }

  return {
    getConfig,
    saveConfig,
    getStatus: () => ({ ...readState(), config: getConfig() }),
    runBackup,
    flushPendingBackups,
    registerShopWithVps,
    startScheduler,
    stopScheduler,
  };
}

module.exports = {
  createBackupManager,
};
