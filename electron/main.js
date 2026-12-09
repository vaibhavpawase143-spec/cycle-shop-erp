const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { app, BrowserWindow, shell } = require('electron');

let mainWindow = null;
let apiStarted = false;

function startEmbeddedApi() {
  if (apiStarted) return;
  apiStarted = true;
  if (app.isPackaged && !process.env.CYCLEPRO_DATA_DIR) {
    process.env.CYCLEPRO_DATA_DIR = path.join(app.getPath('appData'), 'CyclePro');
  }
  if (app.isPackaged) process.env.APP_VERSION = app.getVersion();
  process.env.ELECTRON_EMBEDDED = 'true';
  const apiEntry = path.join(__dirname, '..', 'apps', 'local-api', 'src', 'server.js');
  // Load local-api .env if present alongside userData or apps/local-api
  const dotenv = require(path.join(__dirname, '..', 'apps', 'local-api', 'node_modules', 'dotenv'));
  dotenv.config({ path: path.join(process.env.CYCLEPRO_DATA_DIR, '.env') });
  dotenv.config({ path: path.join(__dirname, '..', 'apps', 'local-api', '.env') });
  require(apiEntry);
}

function installStagedUpdate() {
  if (!app.isPackaged || process.platform !== 'win32') return false;

  const dataDir = process.env.CYCLEPRO_DATA_DIR || path.join(app.getPath('appData'), 'CyclePro');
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

function startNormalApp() {
  startEmbeddedApi();
  createWindow();
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 840,
    minWidth: 1100,
    minHeight: 700,
    title: 'CyclePro ERP',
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

app.whenReady().then(() => {
  if (app.isPackaged) {
    process.env.CYCLEPRO_DATA_DIR =
      process.env.CYCLEPRO_DATA_DIR || path.join(app.getPath('appData'), 'CyclePro');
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
