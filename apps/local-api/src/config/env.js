const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

const LOCAL_API_ROOT = path.resolve(__dirname, '../..');

function getUserDataDir() {
  const explicit = String(
    process.env.USER_DATA_DIR || process.env.CYCLEPRO_DATA_DIR || ''
  ).trim();
  if (explicit) {
    return path.resolve(explicit);
  }
  if (process.env.NODE_ENV === 'production' && process.env.APPDATA && process.resourcesPath) {
    return path.join(process.env.APPDATA, 'CyclePro ERP');
  }
  return LOCAL_API_ROOT;
}

function loadAppEnv() {
  const candidates = [
    process.env.DOTENV_CONFIG_PATH ? path.resolve(process.env.DOTENV_CONFIG_PATH) : null,
    path.join(getUserDataDir(), '.env'),
    path.join(LOCAL_API_ROOT, '.env'),
  ].filter(Boolean);

  const seen = new Set();
  for (const envPath of candidates) {
    if (seen.has(envPath)) continue;
    seen.add(envPath);
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath });
    }
  }
}

module.exports = {
  LOCAL_API_ROOT,
  getUserDataDir,
  loadAppEnv,
};
