const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getBackupsDir } = require('../config/paths');

function getEncryptionKey() {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.BACKUP_ENCRYPTION_SECRET ||
    process.env.JWT_SECRET ||
    'cyclepro_local_backup_aes256_key_2026';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptSnapshot(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return Buffer.concat([Buffer.from('CPENC1', 'utf8'), iv, cipher.getAuthTag(), encrypted]);
}

async function createEncryptedDatabaseSnapshot(client, { type, metadata = {} }) {
  const tablesRes = await client.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  const tables = {};
  for (const { tablename } of tablesRes.rows) {
    const quotedName = `"${tablename.replace(/"/g, '""')}"`;
    const result = await client.query(`SELECT * FROM public.${quotedName}`);
    tables[tablename] = result.rows;
  }

  const payload = JSON.stringify({
    type,
    created_at: new Date().toISOString(),
    ...metadata,
    tables,
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(getBackupsDir(), `${type.toLowerCase()}_${stamp}.enc`);
  const temporaryPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  try {
    fs.writeFileSync(temporaryPath, encryptSnapshot(payload), { flag: 'wx' });
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    if (fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath);
    throw error;
  }
  return filePath;
}

module.exports = { createEncryptedDatabaseSnapshot };
