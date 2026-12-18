const path = require('path');
const { LOCAL_API_ROOT, getUserDataDir, loadAppEnv } = require('./env');

function getDataDir() {
  return getUserDataDir();
}

function getBackupsDir() {
  return path.join(getDataDir(), 'backups');
}

function getUpdatesDir() {
  return path.join(getDataDir(), 'updates');
}

function getVpsVaultDir() {
  const explicit = String(process.env.VPS_VAULT_DIR || '').trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  return path.join(getDataDir(), 'vps_vault');
}

function getAvatarsDir() {
  return path.join(getDataDir(), 'uploads', 'avatars');
}

function getHelpVideosDir() {
  return path.join(getDataDir(), 'uploads', 'help-videos');
}

function getSupplierDocsDir() {
  return path.join(getDataDir(), 'uploads', 'supplier-docs');
}

function getLogsDir() {
  return path.join(getDataDir(), 'logs');
}

module.exports = {
  LOCAL_API_ROOT,
  getDataDir,
  getBackupsDir,
  getUpdatesDir,
  getVpsVaultDir,
  getAvatarsDir,
  getHelpVideosDir,
  getSupplierDocsDir,
  getLogsDir,
  loadAppEnv,
};
