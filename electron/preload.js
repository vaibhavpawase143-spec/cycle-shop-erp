const { contextBridge, ipcRenderer } = require('electron');

const apiBaseUrl = ipcRenderer.sendSync('get-api-base-url') || 'http://127.0.0.1:5055/api';

contextBridge.exposeInMainWorld('cycleproDesktop', {
  isElectron: true,
  platform: process.platform,
  apiBaseUrl,
  openUserManual: () => ipcRenderer.invoke('open-user-manual'),
  exportInvoicePdf: (payload) => ipcRenderer.invoke('export-invoice-pdf', payload),
});
