const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { app, BrowserWindow, dialog, ipcMain, screen, session, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { createBackupManager } = require('./backupManager');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.cyclepro.erp');
}
app.commandLine.appendSwitch('disable-gpu-sandbox');
if (process.env.CYCLEPRO_DISABLE_GPU === '1') {
  app.disableHardwareAcceleration();
}

const PROCESS_START_MS = Date.now();
let mainWindow = null;
let apiProcess = null;
let apiStarted = false;
let pgStartedByElectron = false;
let activePgBinDir = null;
let activePgDataDir = null;
let activeApiPort = Number(process.env.PORT || 5055);
let backupManager = null;
let updateCheckTimer = null;
let lastUpdatePayload = { state: 'idle' };

const DEFAULT_PORTABLE_PG_PORT = 55433;
const PORTABLE_PG_USER = 'cyclepro';
const PORTABLE_PG_DB = 'cyclepro_erp';

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getUserDataDir() {
  if (process.env.USER_DATA_DIR) return path.resolve(process.env.USER_DATA_DIR);
  if (process.env.CYCLEPRO_DATA_DIR) return path.resolve(process.env.CYCLEPRO_DATA_DIR);
  return app.getPath('userData');
}

function ensureUserDataSubfolders(userDataDir) {
  for (const sub of ['', 'data', 'backups', 'uploads', 'logs']) {
    fs.mkdirSync(path.join(userDataDir, sub), { recursive: true });
  }
}

function appendLog(userDataDir, line) {
  try {
    const elapsedMs = Date.now() - PROCESS_START_MS;
    const logFile = path.join(userDataDir, 'logs', 'cyclepro.log');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] [+${elapsedMs}ms] ${line}\n`, 'utf8');
  } catch {
    // Non-fatal logging failure
  }
}

function resolvePostgresBinDir(userDataDir) {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'postgres', 'bin') : null,
    path.join(__dirname, '..', 'resources', 'postgres', 'bin'),
  ].filter(Boolean);
  let sourceBinDir = null;
  for (const dir of candidates) {
    const pgCtl = path.join(dir, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
    const initDb = path.join(dir, process.platform === 'win32' ? 'initdb.exe' : 'initdb');
    if (fs.existsSync(pgCtl) && fs.existsSync(initDb)) {
      sourceBinDir = dir;
      break;
    }
  }
  if (!sourceBinDir) return null;

  const tempRoot = path.resolve(os.tmpdir()).toLowerCase();
  const isEphemeralTemp = path.resolve(sourceBinDir).toLowerCase().startsWith(tempRoot);
  if (app.isPackaged && userDataDir && isEphemeralTemp) {
    const sourceRoot = path.dirname(sourceBinDir);
    const runtimeRoot = path.join(userDataDir, 'postgres-runtime');
    const runtimeBin = path.join(runtimeRoot, 'bin');
    const markerFile = path.join(runtimeRoot, '.runtime_version');
    const currentVer = app.getVersion();
    const needsCopy =
      !fs.existsSync(path.join(runtimeBin, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl')) ||
      !fs.existsSync(path.join(runtimeRoot, 'share', 'timezonesets', 'Default')) ||
      !fs.existsSync(markerFile) ||
      fs.readFileSync(markerFile, 'utf8').trim() !== currentVer;
    if (needsCopy) {
      appendLog(userDataDir, `Syncing persistent PostgreSQL runtime to ${runtimeRoot}`);
      fs.mkdirSync(runtimeRoot, { recursive: true });
      fs.cpSync(sourceRoot, runtimeRoot, { recursive: true, force: true });
      fs.writeFileSync(markerFile, currentVer, 'utf8');
    }
    return runtimeBin;
  }

  return sourceBinDir;
}

function ensureFirstLaunchEnv(userDataDir, hasPortablePg, pgPort) {
  const envPath = path.join(userDataDir, '.env');
  const resolvedPgPort = Number(pgPort) || (hasPortablePg ? DEFAULT_PORTABLE_PG_PORT : 5432);
  const dbUrl = hasPortablePg
    ? `postgresql://${PORTABLE_PG_USER}@127.0.0.1:${resolvedPgPort}/${PORTABLE_PG_DB}`
    : `postgresql://postgres@127.0.0.1:5432/cycle_shop_erp`;

  if (!fs.existsSync(envPath)) {
    const jwtSecret = crypto.randomBytes(32).toString('hex'); // 64-char hex
    const backupSecret = crypto.randomBytes(32).toString('hex'); // 64-char hex
    const port = app.isPackaged ? 5055 : Number(process.env.PORT || 5000);

    const lines = [
      '# CyclePro ERP Auto-Generated Machine Configuration',
      'NODE_ENV=production',
      `PORT=${port}`,
      `USER_DATA_DIR=${userDataDir}`,
      `CYCLEPRO_DATA_DIR=${userDataDir}`,
      `JWT_SECRET=${jwtSecret}`,
      'JWT_EXPIRES_IN=12h',
      `BACKUP_ENCRYPTION_SECRET=${backupSecret}`,
      `BACKUP_ENCRYPTION_KEY=${backupSecret}`,
      `DATABASE_URL=${dbUrl}`,
      'DB_HOST=127.0.0.1',
      `DB_PORT=${resolvedPgPort}`,
      `DB_NAME=${hasPortablePg ? PORTABLE_PG_DB : 'cycle_shop_erp'}`,
      `DB_USER=${hasPortablePg ? PORTABLE_PG_USER : 'postgres'}`,
      'DB_PASSWORD=',
      `FRONTEND_URL=http://127.0.0.1:${port}`,
      '',
    ];
    fs.writeFileSync(envPath, lines.join('\n'), 'utf8');
    appendLog(userDataDir, `Generated first-launch .env at ${envPath} (DB_PORT=${resolvedPgPort})`);
  } else if (hasPortablePg) {
    let content = fs.readFileSync(envPath, 'utf8');
    const upsertLine = (src, key, value) => {
      const rx = new RegExp(`^${key}=.*$`, 'm');
      return rx.test(src) ? src.replace(rx, `${key}=${value}`) : `${src.trimEnd()}\n${key}=${value}\n`;
    };
    content = upsertLine(content, 'DB_PORT', String(resolvedPgPort));
    content = upsertLine(content, 'DATABASE_URL', dbUrl);
    fs.writeFileSync(envPath, content, 'utf8');
  }
  return envPath;
}

function parseEnvFile(envPath) {
  const parsed = {};
  if (!fs.existsSync(envPath)) return parsed;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    parsed[key] = val;
  }
  return parsed;
}

function pgExe(binDir, name) {
  return path.join(binDir, process.platform === 'win32' ? `${name}.exe` : name);
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => {
      server.close(() => resolve(true));
    });
  });
}

async function findFreePort(startPort = DEFAULT_PORTABLE_PG_PORT, endPort = DEFAULT_PORTABLE_PG_PORT + 100) {
  for (let p = startPort; p <= endPort; p += 1) {
    // eslint-disable-next-line no-await-in-loop
    if (await isPortFree(p)) return p;
  }
  throw new Error(`No free TCP port found between ${startPort} and ${endPort} for portable PostgreSQL.`);
}

function getRunningOwnClusterPort(binDir, pgDataDir, userDataDir) {
  if (!fs.existsSync(path.join(pgDataDir, 'PG_VERSION'))) return null;
  const pidFile = path.join(pgDataDir, 'postmaster.pid');
  if (!fs.existsSync(pidFile)) return null;

  let portNum = DEFAULT_PORTABLE_PG_PORT;
  let pidNum = 0;
  try {
    const lines = fs.readFileSync(pidFile, 'utf8').split(/\r?\n/);
    pidNum = Number(String(lines[0] || '').trim());
    const parsedPort = Number(String(lines[3] || '').trim());
    if (Number.isInteger(parsedPort) && parsedPort > 0) portNum = parsedPort;
  } catch {
    return null;
  }

  let pidAlive = false;
  if (Number.isInteger(pidNum) && pidNum > 0) {
    try {
      process.kill(pidNum, 0);
      pidAlive = true;
    } catch {
      pidAlive = false;
    }
  }
  if (!pidAlive) {
    try {
      fs.unlinkSync(pidFile);
    } catch {
      // ignore
    }
    return null;
  }

  try {
    execFileSync(
      pgExe(binDir, 'psql'),
      ['-w', '-h', '127.0.0.1', '-p', String(portNum), '-U', PORTABLE_PG_USER, '-d', 'postgres', '-tAc', 'SELECT 1'],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 5000 }
    );
    return portNum;
  } catch (healthErr) {
    appendLog(userDataDir, `Existing PostgreSQL on port ${portNum} failed health check (${healthErr.message}); restarting cleanly.`);
    try {
      process.kill(pidNum, 'SIGKILL');
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(pidFile);
    } catch {
      // ignore
    }
    return null;
  }
}

function isPostgresReady(binDir, port) {
  const readyBin = pgExe(binDir, 'pg_isready');
  if (!fs.existsSync(readyBin)) return false;
  try {
    execFileSync(readyBin, ['-h', '127.0.0.1', '-p', String(port), '-U', PORTABLE_PG_USER], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
      timeout: 5000,
    });
    return true;
  } catch {
    return false;
  }
}

async function ensurePortablePostgres(userDataDir) {
  const binDir = resolvePostgresBinDir(userDataDir);
  if (!binDir) {
    appendLog(userDataDir, 'No bundled portable PostgreSQL found; using configured/system PostgreSQL.');
    return { hasPortablePg: false, pgPort: 5432 };
  }

  const pgDataDir = path.join(userDataDir, 'pgdata');
  const pgLog = path.join(userDataDir, 'logs', 'postgres.log');
  activePgBinDir = binDir;
  activePgDataDir = pgDataDir;

  if (!fs.existsSync(path.join(pgDataDir, 'PG_VERSION'))) {
    fs.mkdirSync(pgDataDir, { recursive: true });
    appendLog(userDataDir, `Initializing portable PostgreSQL cluster at ${pgDataDir}`);
    execFileSync(
      pgExe(binDir, 'initdb'),
      ['-U', PORTABLE_PG_USER, '-A', 'trust', '-E', 'UTF8', '-D', pgDataDir],
      { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 60000 }
    );
  }

  let pgPort = getRunningOwnClusterPort(binDir, pgDataDir, userDataDir);
  if (pgPort) {
    appendLog(userDataDir, `Portable PostgreSQL cluster already running on port ${pgPort}`);
  } else {
    pgPort = await findFreePort(DEFAULT_PORTABLE_PG_PORT, DEFAULT_PORTABLE_PG_PORT + 100);
    appendLog(userDataDir, `Starting portable PostgreSQL on free port ${pgPort}`);
    execFileSync(
      pgExe(binDir, 'pg_ctl'),
      ['-D', pgDataDir, '-l', pgLog, '-o', `-p ${pgPort} -h 127.0.0.1`, 'start'],
      { stdio: 'ignore', windowsHide: true, timeout: 15000 }
    );
    pgStartedByElectron = true;

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await isPortFree(pgPort))) break;
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!isPostgresReady(binDir, pgPort)) {
      throw new Error(`Portable PostgreSQL failed to start on port ${pgPort}. Check ${pgLog}`);
    }
  }

  const dbReadyMarker = path.join(pgDataDir, '.db_initialized');
  if (!fs.existsSync(dbReadyMarker)) {
    const psqlBin = pgExe(binDir, 'psql');
    const createdbBin = pgExe(binDir, 'createdb');
    if (fs.existsSync(psqlBin) && fs.existsSync(createdbBin)) {
      const existsOut = execFileSync(
        psqlBin,
        ['-w', '-h', '127.0.0.1', '-p', String(pgPort), '-U', PORTABLE_PG_USER, '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname='${PORTABLE_PG_DB}'`],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 15000 }
      ).trim();
      if (existsOut !== '1') {
        appendLog(userDataDir, `Creating database ${PORTABLE_PG_DB}`);
        execFileSync(
          createdbBin,
          ['-w', '-h', '127.0.0.1', '-p', String(pgPort), '-U', PORTABLE_PG_USER, PORTABLE_PG_DB],
          { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 15000 }
        );
      }
      fs.writeFileSync(dbReadyMarker, PORTABLE_PG_DB, 'utf8');
    }
  }

  return { hasPortablePg: true, pgPort };
}

function resolveApiEntryPath() {
  const candidates = [
    process.resourcesPath
      ? path.join(process.resourcesPath, 'local-api', 'src', 'server.js')
      : null,
    process.resourcesPath
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'apps', 'local-api', 'src', 'server.js')
      : null,
    path.join(__dirname, '..', 'apps', 'local-api', 'src', 'server.js'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || path.join(__dirname, '..', 'apps', 'local-api', 'src', 'server.js');
}

function startLocalApi(userDataDir, envPath, envValues) {
  if (apiStarted) return;
  apiStarted = true;

  activeApiPort = Number(envValues.PORT || (app.isPackaged ? 5055 : 5000));
  const apiEntry = resolveApiEntryPath();
  const childEnv = {
    ...process.env,
    ...envValues,
    DOTENV_CONFIG_PATH: envPath,
    USER_DATA_DIR: userDataDir,
    CYCLEPRO_DATA_DIR: userDataDir,
    CYCLEPRO_ELECTRON_MANAGED: '1',
    PORT: String(activeApiPort),
    ELECTRON_RUN_AS_NODE: '1',
  };

  if (app.isPackaged && !apiEntry.includes('app.asar' + path.sep)) {
    const apiLogStream = fs.createWriteStream(path.join(userDataDir, 'logs', 'local-api.log'), { flags: 'a' });
    apiProcess = spawn(process.execPath, [apiEntry], {
      env: childEnv,
      cwd: path.dirname(path.dirname(apiEntry)),
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    apiProcess.stdout?.pipe(apiLogStream);
    apiProcess.stderr?.pipe(apiLogStream);
    apiProcess.on('error', (err) => {
      appendLog(userDataDir, `Failed to spawn local-api process: ${err.message}`);
    });
    return;
  }

  // Fallback / dev embedded start
  Object.assign(process.env, childEnv);
  process.env.ELECTRON_EMBEDDED = 'true';
  require(apiEntry);
}

function waitForApiHealth(port, timeoutMs = 25000) {
  const startedAt = Date.now();
  return new Promise((resolve) => {
    function ping() {
      const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve(true);
        } else if (Date.now() - startedAt < timeoutMs) {
          setTimeout(ping, 100);
        } else {
          resolve(false);
        }
      });
      req.on('error', () => {
        if (Date.now() - startedAt < timeoutMs) {
          setTimeout(ping, 100);
        } else {
          resolve(false);
        }
      });
      req.setTimeout(1000, () => req.destroy());
    }
    ping();
  });
}

function resolveUserManualPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'docs', 'CyclePro_ERP_User_Manual.pdf') : null,
    path.join(__dirname, '..', 'docs', 'CyclePro_ERP_User_Manual.pdf'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function installStagedUpdate(userDataDir) {
  if (!app.isPackaged || process.platform !== 'win32') return false;

  const updatesDir = path.resolve(userDataDir, 'updates');
  const stagedPath = path.join(updatesDir, 'staged.json');
  if (!fs.existsSync(stagedPath)) return false;

  try {
    const staged = JSON.parse(fs.readFileSync(stagedPath, 'utf8'));
    if (staged.version === app.getVersion()) {
      fs.unlinkSync(stagedPath);
      const completedBundle = path.resolve(staged.bundle_file || '');
      if (path.dirname(completedBundle) === updatesDir && fs.existsSync(completedBundle)) {
        fs.unlinkSync(completedBundle);
      }
      return false;
    }

    const bundlePath = path.resolve(staged.bundle_file || '');
    if (
      path.dirname(bundlePath) !== updatesDir ||
      path.extname(bundlePath).toLowerCase() !== '.exe' ||
      !/^[a-f0-9]{64}$/i.test(staged.sha256 || '')
    ) {
      throw new Error('Staged update metadata is invalid');
    }

    const bundle = fs.readFileSync(bundlePath);
    const actualSha256 = crypto.createHash('sha256').update(bundle).digest('hex');
    if (actualSha256 !== staged.sha256.toLowerCase()) {
      throw new Error('Staged update checksum verification failed');
    }

    const installer = spawn(bundlePath, ['/S'], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    installer.once('error', (err) => {
      appendLog(userDataDir, `[autoUpdater] Could not start staged installer: ${err.message}`);
      startNormalApp(userDataDir);
    });
    installer.once('spawn', () => app.quit());
    installer.unref();
    return true;
  } catch (err) {
    appendLog(userDataDir, `[autoUpdater] Staged update installation failed: ${err.message}`);
    if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
    return false;
  }
}

function buildSplashHtml(statusText, isError = false) {
  const safeText = String(statusText || '').replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[ch]));
  return `data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>CyclePro ERP — Tech Vision</title>
<style>
  body { margin:0; font-family: "Segoe UI", Arial, sans-serif; background:#f8fafc; color:#0f172a; display:flex; align-items:center; justify-content:center; height:100vh; }
  .card { background:#fff; border:1px solid #e2e8f0; border-radius:16px; padding:32px 36px; max-width:480px; width:90%; box-shadow:0 12px 32px rgba(15,61,145,0.08); text-align:center; }
  .brand { font-size:22px; font-weight:800; color:#0F3D91; margin-bottom:6px; }
  .sub { font-size:12px; color:#64748b; margin-bottom:22px; }
  .spinner { width:34px; height:34px; border:3px solid #dbeafe; border-top-color:#0F3D91; border-radius:50%; margin:0 auto 16px; animation:spin 0.8s linear infinite; }
  .status { font-size:14px; font-weight:600; color:${isError ? '#b91c1c' : '#334155'}; white-space:pre-wrap; word-break:break-word; }
  @keyframes spin { to { transform: rotate(360deg); } }
</style>
</head>
<body>
  <div class="card">
    <div class="brand">CyclePro ERP</div>
    <div class="sub">by Tech Vision</div>
    ${isError ? '' : '<div class="spinner"></div>'}
    <div class="status">${safeText}</div>
  </div>
</body>
</html>`)}`;
}

function loadAppUi(userDataDir) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.once('did-finish-load', () => {
    appendLog(userDataDir, 'Main React UI did-finish-load.');
  });
  if (app.isPackaged) {
    const indexHtmlPath = path.join(__dirname, '..', 'apps', 'desktop-ui', 'dist', 'index.html');
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const isReloadKey =
        input.type === 'keyDown' &&
        (input.key === 'F5' || ((input.control || input.meta) && String(input.key || '').toLowerCase() === 'r'));
      if (isReloadKey) {
        event.preventDefault();
        mainWindow.loadFile(indexHtmlPath);
      }
    });
    mainWindow.loadFile(indexHtmlPath);
  } else {
    mainWindow.loadURL(process.env.ELECTRON_START_URL || 'http://localhost:5173');
  }
  appendLog(userDataDir, 'Loaded CyclePro ERP main UI.');
}

function sendUpdateStatus(payload) {
  lastUpdatePayload = { ...payload, timestamp: new Date().toISOString() };
  if (mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents) {
    mainWindow.webContents.send('update-status', lastUpdatePayload);
  }
}

function isUpdaterSupported() {
  return app.isPackaged && !process.env.PORTABLE_EXECUTABLE_DIR && process.platform === 'win32';
}

function stopBackgroundServicesForUpdate(userDataDir) {
  if (backupManager) backupManager.stopScheduler();
  if (apiProcess && !apiProcess.killed) {
    try {
      apiProcess.kill();
    } catch {
      // ignore
    }
  }
  if (pgStartedByElectron && activePgBinDir && activePgDataDir) {
    try {
      execFileSync(pgExe(activePgBinDir, 'pg_ctl'), ['-D', activePgDataDir, '-m', 'fast', 'stop'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 8000,
      });
    } catch {
      // ignore
    }
  }
  appendLog(userDataDir, 'Stopped local-api and portable PostgreSQL cleanly before update install.');
}

function initAutoUpdater(userDataDir) {
  if (!isUpdaterSupported()) {
    appendLog(userDataDir, 'Auto-updater disabled (unpackaged or portable mode).');
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowPrerelease = false;
  // Unsigned test builds: allow update check/install when no publisher signature is configured.
  // Production releases should sign with WIN_CSC_LINK so publisher verification is enforced.
  autoUpdater.verifyUpdateCodeSignature = () => Promise.resolve(null);

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ state: 'checking', message: 'Checking for updates...' });
  });

  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({
      state: 'available',
      version: info?.version || '',
      releaseNotes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : '',
      message: `Version ${info?.version || ''} is available.`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ state: 'up-to-date', version: app.getVersion(), message: 'You are on the latest version.' });
  });

  autoUpdater.on('download-progress', (progress) => {
    sendUpdateStatus({
      state: 'downloading',
      percent: Math.round(Number(progress?.percent || 0)),
      bytesPerSecond: progress?.bytesPerSecond || 0,
      message: `Downloading update (${Math.round(Number(progress?.percent || 0))}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', async (info) => {
    sendUpdateStatus({
      state: 'installing',
      version: info?.version || '',
      message: 'Creating pre-update backup and preparing installer...',
    });
    try {
      if (backupManager) {
        await backupManager.runBackup({ trigger: 'pre-update', timeoutMs: 10000 });
      }
    } catch {
      // Never block update if offline or backup upload times out
    }
    stopBackgroundServicesForUpdate(userDataDir);
    setTimeout(() => {
      autoUpdater.quitAndInstall(false, true);
    }, 300);
  });

  autoUpdater.on('error', (err) => {
    appendLog(userDataDir, `[electron-updater] Error: ${err?.message || err}`);
    sendUpdateStatus({
      state: 'error',
      message: err?.message || 'Failed to check or download update.',
    });
  });

  setTimeout(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 15000).unref();

  updateCheckTimer = setInterval(() => {
    autoUpdater.checkForUpdates().catch(() => {});
  }, 4 * 60 * 60 * 1000);
  updateCheckTimer.unref();
}

async function startNormalApp(userDataDir) {
  createWindow(userDataDir, { loadSplash: true });
  appendLog(userDataDir, 'Splash BrowserWindow created.');
  try {
    const tPg = Date.now();
    const { hasPortablePg, pgPort } = await ensurePortablePostgres(userDataDir);
    appendLog(userDataDir, `ensurePortablePostgres completed in ${Date.now() - tPg}ms (port=${pgPort}).`);

    const envPath = ensureFirstLaunchEnv(userDataDir, hasPortablePg, pgPort);
    const envValues = parseEnvFile(envPath);
    const tApi = Date.now();
    startLocalApi(userDataDir, envPath, envValues);

    const healthy = await waitForApiHealth(activeApiPort, 30000);
    if (!healthy) {
      throw new Error(`Local API server did not respond on http://127.0.0.1:${activeApiPort}/health within 30 seconds. Check ${path.join(userDataDir, 'logs', 'local-api.log')}`);
    }
    appendLog(userDataDir, `local-api healthy on port ${activeApiPort} in ${Date.now() - tApi}ms.`);

    backupManager = createBackupManager({
      userDataDir,
      getPgBinDir: () => activePgBinDir || resolvePostgresBinDir(userDataDir),
      getEnvPath: () => path.join(userDataDir, '.env'),
      parseEnvFile,
      getAppVersion: () => app.getVersion(),
      appendLog,
    });
    backupManager.startScheduler();
    initAutoUpdater(userDataDir);

    loadAppUi(userDataDir);
  } catch (err) {
    appendLog(userDataDir, `Startup failed: ${err.stack || err.message}`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.loadURL(buildSplashHtml(`Startup Failed:\n${err.message}`, true));
    }
    dialog.showErrorBox(
      'CyclePro ERP Startup Error',
      `Failed to initialize CyclePro ERP:\n${err.message}`
    );
    app.quit();
  }
}

function createWindow(userDataDir = getUserDataDir(), { loadSplash = false } = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return;
  }
  const { workAreaSize } = screen.getPrimaryDisplay();
  const winWidth = Math.min(1440, Math.max(1024, workAreaSize.width));
  const winHeight = Math.min(900, Math.max(680, workAreaSize.height));

  mainWindow = new BrowserWindow({
    width: winWidth,
    height: winHeight,
    minWidth: 1024,
    minHeight: 680,
    title: 'CyclePro ERP — Tech Vision',
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (workAreaSize.width <= 1366) {
    mainWindow.maximize();
  }

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    appendLog(userDataDir, `Renderer process gone (${details?.reason || 'unknown'}); reloading window.`);
    if (mainWindow && !mainWindow.isDestroyed()) {
      loadAppUi(userDataDir);
    }
  });

  if (loadSplash) {
    mainWindow.loadURL(buildSplashHtml('Starting CyclePro ERP & Local Database...'));
  } else {
    loadAppUi(userDataDir);
  }

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.on('get-api-base-url', (event) => {
  event.returnValue = `http://127.0.0.1:${activeApiPort}/api`;
});

ipcMain.handle('get-app-version', () => app.getVersion());

ipcMain.handle('check-for-updates', async () => {
  if (!isUpdaterSupported()) {
    const msg = 'Auto-updater is only active in the installed Windows app.';
    sendUpdateStatus({ state: 'unsupported', version: app.getVersion(), message: msg });
    return { ok: false, unsupported: true, message: msg };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    return { ok: true, version: result?.updateInfo?.version || app.getVersion(), status: lastUpdatePayload };
  } catch (err) {
    const msg = err?.message || 'Update check failed';
    sendUpdateStatus({ state: 'error', message: msg });
    return { ok: false, error: msg };
  }
});

ipcMain.handle('download-and-install-update', async () => {
  if (!isUpdaterSupported()) {
    return { ok: false, error: 'Auto-updater is only active in the installed Windows app.' };
  }
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    const msg = err?.message || 'Update download failed';
    sendUpdateStatus({ state: 'error', message: msg });
    return { ok: false, error: msg };
  }
});

ipcMain.handle('get-cloud-backup-status', () => {
  if (!backupManager) return { ok: false, error: 'Backup manager not initialized' };
  return { ok: true, ...backupManager.getStatus() };
});

ipcMain.handle('save-cloud-backup-config', (_event, cfg) => {
  if (!backupManager) return { ok: false, error: 'Backup manager not initialized' };
  return { ok: true, config: backupManager.saveConfig(cfg || {}) };
});

ipcMain.handle('register-vps-shop', async (_event, payload) => {
  if (!backupManager) return { ok: false, error: 'Backup manager not initialized' };
  try {
    const res = await backupManager.registerShopWithVps(payload || {});
    return { ok: true, ...res };
  } catch (err) {
    return { ok: false, error: err?.message || 'Shop registration failed' };
  }
});

ipcMain.handle('run-cloud-backup-now', async () => {
  if (!backupManager) return { ok: false, error: 'Backup manager not initialized' };
  return backupManager.runBackup({ trigger: 'manual', timeoutMs: 20000 });
});

ipcMain.handle('flush-pending-cloud-backups', async () => {
  if (!backupManager) return { ok: false, error: 'Backup manager not initialized' };
  return { ok: true, ...(await backupManager.flushPendingBackups({ timeoutMs: 15000 })) };
});

ipcMain.handle('open-user-manual', async () => {
  const manualPath = resolveUserManualPath();
  if (!manualPath) return { ok: false, error: 'Manual PDF not found' };
  const errMsg = await shell.openPath(manualPath);
  if (errMsg) return { ok: false, error: errMsg };
  return { ok: true, path: manualPath };
});

app.on('child-process-gone', (_event, details) => {
  const userDataDir = getUserDataDir();
  appendLog(userDataDir, `Child process gone: ${details?.type || 'unknown'} (${details?.reason || 'unknown'})`);
  if (details?.type === 'GPU' && details?.reason !== 'clean-exit' && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.reload();
  }
});

async function clearStaleCacheOnVersionChange(userDataDir) {
  try {
    const currentVersion = app.getVersion();
    const versionFile = path.join(userDataDir, 'last_app_version.txt');
    const prevVersion = fs.existsSync(versionFile) ? fs.readFileSync(versionFile, 'utf8').trim() : '';
    if (prevVersion !== currentVersion) {
      await session.defaultSession.clearCache();
      await session.defaultSession.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] });
      fs.writeFileSync(versionFile, currentVersion, 'utf8');
      appendLog(userDataDir, `Cleared Electron cache on version change (${prevVersion || 'none'} -> ${currentVersion}).`);
    }
  } catch (err) {
    appendLog(userDataDir, `Version cache clear warning: ${err.message}`);
  }
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  const userDataDir = getUserDataDir();
  ensureUserDataSubfolders(userDataDir);
  process.env.USER_DATA_DIR = userDataDir;
  process.env.CYCLEPRO_DATA_DIR = userDataDir;
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    appendLog(userDataDir, `Launched portable executable from ${process.env.PORTABLE_EXECUTABLE_DIR}; persistent data at ${userDataDir}`);
  }

  if (app.isPackaged && installStagedUpdate(userDataDir)) {
    return;
  }
  await clearStaleCacheOnVersionChange(userDataDir);
  startNormalApp(userDataDir);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  if (backupManager) backupManager.stopScheduler();
  if (updateCheckTimer) clearInterval(updateCheckTimer);
  if (apiProcess && !apiProcess.killed) {
    try {
      apiProcess.kill();
    } catch {
      // ignore
    }
  }
  if (pgStartedByElectron && activePgBinDir && activePgDataDir) {
    try {
      execFileSync(pgExe(activePgBinDir, 'pg_ctl'), ['-D', activePgDataDir, '-m', 'fast', 'stop'], {
        stdio: 'ignore',
        windowsHide: true,
        timeout: 5000,
      });
    } catch {
      // ignore
    }
  }
  setTimeout(() => process.exit(0), 250).unref();
});
