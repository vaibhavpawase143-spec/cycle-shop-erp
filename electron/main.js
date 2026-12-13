const fs = require('fs');
const path = require('path');
const http = require('http');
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

let mainWindow = null;
let apiProcess = null;
let apiStarted = false;
let pgStartedByElectron = false;
let activePgBinDir = null;
let activePgDataDir = null;
let activeApiPort = Number(process.env.PORT || 5055);

const PORTABLE_PG_PORT = 5433;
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
    const logFile = path.join(userDataDir, 'logs', 'cyclepro.log');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // Non-fatal logging failure
  }
}

function resolvePostgresBinDir() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'postgres', 'bin') : null,
    path.join(__dirname, '..', 'resources', 'postgres', 'bin'),
  ].filter(Boolean);
  for (const dir of candidates) {
    const pgCtl = path.join(dir, process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
    const initDb = path.join(dir, process.platform === 'win32' ? 'initdb.exe' : 'initdb');
    if (fs.existsSync(pgCtl) && fs.existsSync(initDb)) {
      return dir;
    }
  }
  return null;
}

function ensureFirstLaunchEnv(userDataDir, hasPortablePg) {
  const envPath = path.join(userDataDir, '.env');
  if (!fs.existsSync(envPath)) {
    const jwtSecret = crypto.randomBytes(32).toString('hex'); // 64-char hex
    const backupSecret = crypto.randomBytes(32).toString('hex'); // 64-char hex
    const port = app.isPackaged ? 5055 : Number(process.env.PORT || 5000);
    const dbUrl = hasPortablePg
      ? `postgresql://${PORTABLE_PG_USER}@127.0.0.1:${PORTABLE_PG_PORT}/${PORTABLE_PG_DB}`
      : `postgresql://postgres@127.0.0.1:5432/cycle_shop_erp`;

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
      `DB_PORT=${hasPortablePg ? PORTABLE_PG_PORT : 5432}`,
      `DB_NAME=${hasPortablePg ? PORTABLE_PG_DB : 'cycle_shop_erp'}`,
      `DB_USER=${hasPortablePg ? PORTABLE_PG_USER : 'postgres'}`,
      'DB_PASSWORD=',
      `FRONTEND_URL=http://127.0.0.1:${port}`,
      '',
    ];
    fs.writeFileSync(envPath, lines.join('\n'), 'utf8');
    appendLog(userDataDir, `Generated first-launch .env at ${envPath}`);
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

function isPostgresReady(binDir, port) {
  const readyBin = pgExe(binDir, 'pg_isready');
  if (!fs.existsSync(readyBin)) return false;
  try {
    execFileSync(readyBin, ['-h', '127.0.0.1', '-p', String(port), '-U', PORTABLE_PG_USER], {
      stdio: 'ignore',
      windowsHide: true,
    });
    return true;
  } catch {
    return false;
  }
}

async function ensurePortablePostgres(userDataDir) {
  const binDir = resolvePostgresBinDir();
  if (!binDir) {
    appendLog(userDataDir, 'No bundled portable PostgreSQL found; using configured/system PostgreSQL.');
    return false;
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
      { stdio: 'ignore', windowsHide: true }
    );
  }

  if (!isPostgresReady(binDir, PORTABLE_PG_PORT)) {
    appendLog(userDataDir, `Starting portable PostgreSQL on port ${PORTABLE_PG_PORT}`);
    execFileSync(
      pgExe(binDir, 'pg_ctl'),
      ['-D', pgDataDir, '-l', pgLog, '-o', `-p ${PORTABLE_PG_PORT} -h 127.0.0.1`, 'start'],
      { stdio: 'ignore', windowsHide: true }
    );
    pgStartedByElectron = true;

    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (isPostgresReady(binDir, PORTABLE_PG_PORT)) break;
      await new Promise((r) => setTimeout(r, 300));
    }
  }

  const psqlBin = pgExe(binDir, 'psql');
  const createdbBin = pgExe(binDir, 'createdb');
  if (fs.existsSync(psqlBin) && fs.existsSync(createdbBin)) {
    try {
      const existsOut = execFileSync(
        psqlBin,
        ['-h', '127.0.0.1', '-p', String(PORTABLE_PG_PORT), '-U', PORTABLE_PG_USER, '-d', 'postgres', '-tAc', `SELECT 1 FROM pg_database WHERE datname='${PORTABLE_PG_DB}'`],
        { encoding: 'utf8', windowsHide: true }
      ).trim();
      if (existsOut !== '1') {
        appendLog(userDataDir, `Creating database ${PORTABLE_PG_DB}`);
        execFileSync(
          createdbBin,
          ['-h', '127.0.0.1', '-p', String(PORTABLE_PG_PORT), '-U', PORTABLE_PG_USER, PORTABLE_PG_DB],
          { stdio: 'ignore', windowsHide: true }
        );
      }
    } catch (err) {
      appendLog(userDataDir, `Database check/create warning: ${err.message}`);
    }
  }

  return true;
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
          setTimeout(ping, 300);
        } else {
          resolve(false);
        }
      });
      req.on('error', () => {
        if (Date.now() - startedAt < timeoutMs) {
          setTimeout(ping, 300);
        } else {
          resolve(false);
        }
      });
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

async function startNormalApp(userDataDir) {
  try {
    const hasPortablePg = await ensurePortablePostgres(userDataDir);
    const envPath = ensureFirstLaunchEnv(userDataDir, hasPortablePg);
    const envValues = parseEnvFile(envPath);
    startLocalApi(userDataDir, envPath, envValues);

    const healthy = await waitForApiHealth(activeApiPort);
    if (!healthy) {
      appendLog(userDataDir, `local-api health check timed out on port ${activeApiPort}`);
    }
    createWindow();
  } catch (err) {
    appendLog(userDataDir, `Startup failed: ${err.stack || err.message}`);
    dialog.showErrorBox(
      'CyclePro ERP Startup Error',
      `Failed to initialize CyclePro ERP:\n${err.message}`
    );
    app.quit();
  }
}

function createWindow(userDataDir = getUserDataDir()) {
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
      mainWindow.reload();
    }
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
