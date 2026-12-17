const { contextBridge, ipcRenderer } = require('electron');

const apiBaseUrl = ipcRenderer.sendSync('get-api-base-url') || 'http://127.0.0.1:5055/api';

contextBridge.exposeInMainWorld('cycleproDesktop', {
  isElectron: true,
  platform: process.platform,
  apiBaseUrl,
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  openUserManual: () => ipcRenderer.invoke('open-user-manual'),
  // Desktop Auto-Updater (electron-updater)
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadAndInstallUpdate: () => ipcRenderer.invoke('download-and-install-update'),
  onUpdateStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },
  // Central VPS Cloud Backup
  getCloudBackupStatus: () => ipcRenderer.invoke('get-cloud-backup-status'),
  saveCloudBackupConfig: (cfg) => ipcRenderer.invoke('save-cloud-backup-config', cfg),
  registerVpsShop: (payload) => ipcRenderer.invoke('register-vps-shop', payload),
  runCloudBackupNow: () => ipcRenderer.invoke('run-cloud-backup-now'),
  flushPendingCloudBackups: () => ipcRenderer.invoke('flush-pending-cloud-backups'),
});
