const path = require('path');
const { app, BrowserWindow, shell } = require('electron');

let mainWindow = null;
let apiStarted = false;

function startEmbeddedApi() {
  if (apiStarted) return;
  apiStarted = true;
  if (app.isPackaged && !process.env.CYCLEPRO_DATA_DIR) {
    process.env.CYCLEPRO_DATA_DIR = app.getPath('userData');
  }
  process.env.ELECTRON_EMBEDDED = 'true';
  const apiEntry = path.join(__dirname, '..', 'apps', 'local-api', 'src', 'server.js');
  // Load local-api .env if present alongside userData or apps/local-api
  const dotenv = require(path.join(__dirname, '..', 'apps', 'local-api', 'node_modules', 'dotenv'));
  dotenv.config({ path: path.join(app.getPath('userData'), '.env') });
  dotenv.config({ path: path.join(__dirname, '..', 'apps', 'local-api', '.env') });
  require(apiEntry);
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
  startEmbeddedApi();
  createWindow();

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
