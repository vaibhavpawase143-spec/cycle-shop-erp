const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app, BrowserWindow, ipcMain, shell } = require('electron');

let mainWindow = null;
let apiStarted = false;

function getCycleProDataDir() {
  if (process.env.CYCLEPRO_DATA_DIR) return process.env.CYCLEPRO_DATA_DIR;
  if (app.isPackaged) {
    // Keep persistent user data under %APPDATA%\CyclePro
    return path.join(app.getPath('appData'), 'CyclePro');
  }
  return app.getPath('userData');
}

function ensureFirstLaunchEnv(dataDir) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const targetEnv = path.join(dataDir, '.env');
    if (!fs.existsSync(targetEnv)) {
      const exampleCandidates = [
        path.join(__dirname, '..', 'apps', 'local-api', '.env.example'),
        process.resourcesPath ? path.join(process.resourcesPath, '.env.example') : null,
      ].filter(Boolean);
      const srcEnv = exampleCandidates.find((p) => fs.existsSync(p));
      if (srcEnv) {
        fs.copyFileSync(srcEnv, targetEnv);
        console.info(`[electron] Created initial .env at ${targetEnv}`);
      }
    }
  } catch (err) {
    console.error('[electron] Failed to initialize .env:', err.message);
  }
}

function startEmbeddedApi() {
  if (apiStarted) return;
  apiStarted = true;
  const dataDir = getCycleProDataDir();
  process.env.CYCLEPRO_DATA_DIR = dataDir;
  if (app.isPackaged) {
    process.env.NODE_ENV = 'production';
    process.env.APP_VERSION = app.getVersion();
    ensureFirstLaunchEnv(dataDir);
  }
  process.env.ELECTRON_EMBEDDED = 'true';

  const apiEntry = path.join(__dirname, '..', 'apps', 'local-api', 'src', 'server.js');
  const dotenv = require(path.join(__dirname, '..', 'apps', 'local-api', 'node_modules', 'dotenv'));
  dotenv.config({ path: path.join(dataDir, '.env') });
  dotenv.config({ path: path.join(__dirname, '..', 'apps', 'local-api', '.env') });
  require(apiEntry);
}

function waitForApiHealth(timeoutMs = 20000) {
  const port = Number(process.env.PORT || 5000);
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

function installStagedUpdate() {
  if (!app.isPackaged || process.platform !== 'win32') return false;

  const dataDir = getCycleProDataDir();
  const updatesDir = path.resolve(dataDir, 'updates');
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
      console.error('[autoUpdater] Could not start staged installer:', err.message);
      startNormalApp();
    });
    installer.once('spawn', () => app.quit());
    installer.unref();
    return true;
  } catch (err) {
    console.error('[autoUpdater] Staged update installation failed:', err.message);
    if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath);
    return false;
  }
}

async function startNormalApp() {
  startEmbeddedApi();
  await waitForApiHealth();
  createWindow();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1100,
    minHeight: 700,
    title: 'CyclePro ERP — Tech Vision',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (app.isPackaged) {
    mainWindow.loadFile(path.join(__dirname, '..', 'apps', 'desktop-ui', 'dist', 'index.html'));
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

ipcMain.handle('open-user-manual', async () => {
  const manualPath = resolveUserManualPath();
  if (!manualPath) return { ok: false, error: 'Manual PDF not found' };
  const errMsg = await shell.openPath(manualPath);
  if (errMsg) return { ok: false, error: errMsg };
  return { ok: true, path: manualPath };
});

app.whenReady().then(() => {
  if (app.isPackaged) {
    process.env.CYCLEPRO_DATA_DIR = getCycleProDataDir();
    if (installStagedUpdate()) return;
  }
  startNormalApp();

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
  // Ensure embedded API server & background timers terminate cleanly with the desktop app
  setTimeout(() => process.exit(0), 250).unref();
});
