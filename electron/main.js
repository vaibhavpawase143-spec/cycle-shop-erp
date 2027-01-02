const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');
const { app, BrowserWindow, dialog, ipcMain, screen, session, shell } = require('electron');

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
      'CLOUD_AUTH_API_URL=https://cycle.anvisoftwaresolutions.in/api',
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

let apiExitInfo = { exited: false, code: null, signal: null, spawnError: null };

function sanitizeLogSnippet(text) {
  return String(text || '')
    .replace(/(password|passwd|secret|token|api[_-]?key|authorization)\s*([:=])\s*([^\s,;'"`]+)/gi, '$1$2[REDACTED]')
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)([^@\s]+)(@)/gi, '$1[REDACTED]$3');
}

function readSanitizedApiLogTail(userDataDir, maxLines = 18) {
  try {
    const apiLogPath = path.join(userDataDir, 'logs', 'local-api.log');
    if (!fs.existsSync(apiLogPath)) return '';
    const raw = fs.readFileSync(apiLogPath, 'utf8');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) return '';
    return sanitizeLogSnippet(lines.slice(-maxLines).join('\n'));
  } catch {
    return '';
  }
}

function probeApiHealthOnce(port, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        if (body.length < 1024) body += chunk;
      });
      res.on('end', () => {
        resolve(Boolean(res.statusCode && res.statusCode >= 200 && res.statusCode < 500));
      });
    });
    req.on('error', () => resolve(false));
    req.setTimeout(timeoutMs, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function startLocalApi(userDataDir, envPath, envValues) {
  if (apiStarted) return;
  apiStarted = true;
  apiExitInfo = { exited: false, code: null, signal: null, spawnError: null };

  activeApiPort = Number(envValues.PORT || (app.isPackaged ? 5055 : 5000));

  // If a healthy local-api is already listening on activeApiPort (e.g. from a stale restart),
  // reuse it cleanly instead of failing with EADDRINUSE.
  if (await probeApiHealthOnce(activeApiPort, 1000)) {
    appendLog(userDataDir, `Reusing already-healthy local-api on port ${activeApiPort}.`);
    return;
  }

  const apiEntry = resolveApiEntryPath();
  if (!fs.existsSync(apiEntry)) {
    throw new Error(`Bundled API entry not found at ${apiEntry}`);
  }

  const childEnv = {
    ...process.env,
    ...envValues,
    DOTENV_CONFIG_PATH: envPath,
    USER_DATA_DIR: userDataDir,
    CYCLEPRO_DATA_DIR: userDataDir,
    PORT: String(activeApiPort),
    APP_VERSION: app.getVersion(),
    CLOUD_AUTH_API_URL:
      envValues.CLOUD_AUTH_API_URL ||
      process.env.CLOUD_AUTH_API_URL ||
      'https://cycle.anvisoftwaresolutions.in/api',
    ELECTRON_RUN_AS_NODE: '1',
    ELECTRON_PACKAGED: app.isPackaged ? '1' : '0',
  };

  if (app.isPackaged && !apiEntry.includes('app.asar' + path.sep)) {
    const apiLogPath = path.join(userDataDir, 'logs', 'local-api.log');
    fs.mkdirSync(path.dirname(apiLogPath), { recursive: true });
    // Write a session marker so diagnostics always reflect this launch clearly
    fs.appendFileSync(
      apiLogPath,
      `\n[${new Date().toISOString()}] --- Starting local-api (port=${activeApiPort}, entry=${apiEntry}) ---\n`
    );
    const apiLogFd = fs.openSync(apiLogPath, 'a');
    apiProcess = spawn(process.execPath, [apiEntry], {
      env: childEnv,
      cwd: path.dirname(path.dirname(apiEntry)),
      windowsHide: true,
      stdio: ['ignore', apiLogFd, apiLogFd],
    });
    fs.closeSync(apiLogFd);
    appendLog(userDataDir, `Spawned local-api (pid=${apiProcess.pid}, port=${activeApiPort}).`);
    apiProcess.on('error', (err) => {
      apiExitInfo = { exited: true, code: null, signal: null, spawnError: err.message };
      appendLog(userDataDir, `Failed to spawn local-api process: ${err.message}`);
    });
    apiProcess.on('exit', (code, signal) => {
      apiExitInfo = { exited: true, code, signal, spawnError: null };
      appendLog(userDataDir, `local-api process exited (code=${code}, signal=${signal}).`);
    });
    return;
  }

  // Fallback / dev embedded start
  Object.assign(process.env, childEnv);
  process.env.ELECTRON_EMBEDDED = 'true';
  require(apiEntry);
}

function waitForApiHealth(port, timeoutMs = 60000) {
  const startedAt = Date.now();
  let delayMs = 150;
  return new Promise((resolve) => {
    function retryOrFail() {
      if (apiExitInfo.exited) {
        return resolve({ ok: false, reason: 'EXITED_EARLY', exitInfo: apiExitInfo });
      }
      if (Date.now() - startedAt >= timeoutMs) {
        return resolve({ ok: false, reason: 'TIMEOUT' });
      }
      setTimeout(ping, delayMs);
      delayMs = Math.min(1000, Math.round(delayMs * 1.35));
    }

    function ping() {
      if (apiExitInfo.exited) {
        return resolve({ ok: false, reason: 'EXITED_EARLY', exitInfo: apiExitInfo });
      }
      const req = http.get(`http://127.0.0.1:${port}/health`, (res) => {
        res.resume();
        if (res.statusCode && res.statusCode < 500) {
          resolve({ ok: true });
        } else {
          retryOrFail();
        }
      });
      req.on('error', retryOrFail);
      req.setTimeout(1500, () => req.destroy());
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
    await startLocalApi(userDataDir, envPath, envValues);

    const healthResult = await waitForApiHealth(activeApiPort, 60000);
    if (!healthResult.ok) {
      const apiLogPath = path.join(userDataDir, 'logs', 'local-api.log');
      const logTail = readSanitizedApiLogTail(userDataDir, 18);
      const reasonLine =
        healthResult.reason === 'EXITED_EARLY'
          ? `Local API exited early (code=${healthResult.exitInfo?.code}, signal=${healthResult.exitInfo?.signal}${healthResult.exitInfo?.spawnError ? `, spawnError=${healthResult.exitInfo.spawnError}` : ''}).`
          : `Local API server did not respond on http://127.0.0.1:${activeApiPort}/health within 60 seconds.`;
      throw new Error(
        `${reasonLine}\nLog file: ${apiLogPath}${logTail ? `\n\nRecent local-api.log:\n${logTail}` : ''}`
      );
    }
    appendLog(userDataDir, `local-api healthy on port ${activeApiPort} in ${Date.now() - tApi}ms.`);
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

ipcMain.handle('open-user-manual', async () => {
  const manualPath = resolveUserManualPath();
  if (!manualPath) return { ok: false, error: 'Manual PDF not found' };
  const errMsg = await shell.openPath(manualPath);
  if (errMsg) return { ok: false, error: errMsg };
  return { ok: true, path: manualPath };
});

ipcMain.handle('export-invoice-pdf', async (_event, payload = {}) => {
  const rawHtml = String(payload?.html || '').trim();
  if (!rawHtml) return { ok: false, error: 'Invoice HTML is required' };
  const html = rawHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');
  const rawName = String(payload?.filename || 'CyclePro_Invoice.pdf')
    .replace(/[\\/]+/g, '_')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^_+|_+$/g, '') || 'CyclePro_Invoice.pdf';
  const safeName = rawName.toLowerCase().endsWith('.pdf') ? rawName : `${rawName}.pdf`;
  const downloadsDir = app.getPath('downloads');
  const outPath = path.join(downloadsDir, safeName);

  const pdfWin = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  try {
    await pdfWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    await new Promise((r) => setTimeout(r, 250));
    const pdfBuffer = await pdfWin.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'none' },
    });
    fs.writeFileSync(outPath, pdfBuffer);
    if (payload?.revealInFolder !== false) {
      shell.showItemInFolder(outPath);
    }
    return { ok: true, filePath: outPath, filename: safeName };
  } catch (err) {
    return { ok: false, error: err.message || 'PDF export failed' };
  } finally {
    if (!pdfWin.isDestroyed()) {
      pdfWin.destroy();
    }
  }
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
