const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cycleproDesktop', {
  isElectron: true,
  platform: process.platform,
  openUserManual: () => ipcRenderer.invoke('open-user-manual'),
});
