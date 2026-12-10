const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const LOCAL_API_ROOT = path.resolve(__dirname, '../..');

function getDataDir() {
  const explicit = String(process.env.CYCLEPRO_DATA_DIR || '').trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  if (process.env.NODE_ENV === 'production' && process.env.APPDATA && process.resourcesPath) {
    return path.join(process.env.APPDATA, 'CyclePro');
  }
  return LOCAL_API_ROOT;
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

function loadAppEnv() {
  const dataEnv = path.join(getDataDir(), '.env');
  const localEnv = path.join(LOCAL_API_ROOT, '.env');
  if (fs.existsSync(dataEnv)) {
    dotenv.config({ path: dataEnv });
  }
  if (fs.existsSync(localEnv)) {
    dotenv.config({ path: localEnv });
  }
}

module.exports = {
  LOCAL_API_ROOT,
  getDataDir,
  getBackupsDir,
  getUpdatesDir,
  getVpsVaultDir,
  getAvatarsDir,
  getHelpVideosDir,
  loadAppEnv,
};
