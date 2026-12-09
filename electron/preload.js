const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('cycleproDesktop', {
  isElectron: true,
  platform: process.platform,
});
