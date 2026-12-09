const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../db/pool');
const { getBackupsDir } = require('../config/paths');

const ADVISORY_LOCK_KEY = 88420911;

function getEncryptionKey() {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'cyclepro_local_backup_aes256_key_2026';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptAes256Gcm(plaintext) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([Buffer.from('CPENC1', 'utf8'), iv, authTag, encrypted]);
}

function getMigrationsDir() {
  if (process.env.CYCLEPRO_MIGRATIONS_DIR) {
    return path.resolve(process.env.CYCLEPRO_MIGRATIONS_DIR);
  }
  return path.resolve(__dirname, '../../../../database');
}

function listNumericMigrationFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /^\d+.*\.sql$/i.test(name))
    .sort((a, b) => {
      const na = parseInt(a, 10);
      const nb = parseInt(b, 10);
      if (na !== nb) return na - nb;
      return a.localeCompare(b);
    });
}

async function createPreMigrationSafetyBackup(client, pendingFiles) {
  try {
    const backupsDir = getBackupsDir();
    fs.mkdirSync(backupsDir, { recursive: true });
    const tablesRes = await client.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
    );
    let shops = [];
    if (tablesRes.rows.some((r) => r.tablename === 'shops')) {
      const sRes = await client.query(`SELECT id, name, code, account_type FROM shops`);
      shops = sRes.rows;
    }
    const payload = JSON.stringify({
      type: 'PRE_MIGRATION_SAFETY_BACKUP',
      created_at: new Date().toISOString(),
      pending_migrations: pendingFiles,
      tables: tablesRes.rows.map((r) => r.tablename),
      shops,
    });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const outPath = path.join(backupsDir, `pre_migration_${stamp}.enc`);
    fs.writeFileSync(outPath, encryptAes256Gcm(payload));
    return outPath;
  } catch (err) {
    console.warn('[autoMigrate] Pre-migration safety backup warning:', err.message);
    return null;
  }
}

async function bootstrapExistingDatabaseIfNeeded(client, files) {
  const countRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM schema_migrations`);
  if ((countRes.rows[0]?.cnt || 0) > 0) return;

  const shopsTableRes = await client.query(
    `SELECT to_regclass('public.shops') AS tbl, to_regclass('public.email_otp_verifications') AS otp_tbl`
  );
  if (!shopsTableRes.rows[0]?.tbl) {
    // Brand-new empty database: run all migrations from 001
    return;
  }

  // Existing database created before schema_migrations existed:
  // Mark baseline migrations up to 021 (or 022 if email_otp_verifications exists) as applied.
  const has022 = Boolean(shopsTableRes.rows[0]?.otp_tbl);
  const maxBaselineNum = has022 ? 22 : 21;
  for (const file of files) {
    const num = parseInt(file, 10);
    if (!Number.isNaN(num) && num <= maxBaselineNum) {
      await client.query(
        `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
        [file]
      );
    }
  }
}

async function runAutoMigrations() {
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    // Try acquiring advisory lock (retry up to 10 times if another process is migrating)
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const lockRes = await client.query(`SELECT pg_try_advisory_lock($1) AS locked`, [ADVISORY_LOCK_KEY]);
      if (lockRes.rows[0]?.locked) {
        lockAcquired = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    if (!lockAcquired) {
      throw new Error('Could not acquire PostgreSQL migration advisory lock');
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const migrationsDir = getMigrationsDir();
    const allFiles = listNumericMigrationFiles(migrationsDir);
    await bootstrapExistingDatabaseIfNeeded(client, allFiles);

    const appliedRes = await client.query(`SELECT filename FROM schema_migrations ORDER BY filename ASC`);
    const appliedSet = new Set(appliedRes.rows.map((r) => r.filename));
    const pending = allFiles.filter((f) => !appliedSet.has(f));

    let safetyBackupPath = null;
    if (pending.length > 0) {
      safetyBackupPath = await createPreMigrationSafetyBackup(client, pending);
      for (const file of pending) {
        const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
        await client.query('BEGIN');
        try {
          await client.query(sql);
          await client.query(
            `INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING`,
            [file]
          );
          await client.query('COMMIT');
          console.info(`[autoMigrate] Applied migration: ${file}`);
        } catch (migErr) {
          await client.query('ROLLBACK');
          throw new Error(`Migration ${file} failed: ${migErr.message}`);
        }
      }
    }

    return {
      total_applied: appliedSet.size + pending.length,
      newly_applied: pending,
      safety_backup_path: safetyBackupPath,
    };
  } finally {
    if (lockAcquired) {
      await client.query(`SELECT pg_advisory_unlock($1)`, [ADVISORY_LOCK_KEY]).catch(() => {});
    }
    client.release();
  }
}

async function getMigrationStatus() {
  const r = await pool.query(`SELECT COUNT(*)::int AS cnt, MAX(applied_at) AS last_applied_at FROM schema_migrations`);
  return {
    applied_migrations_count: r.rows[0]?.cnt || 0,
    last_applied_at: r.rows[0]?.last_applied_at || null,
  };
}

module.exports = {
  runAutoMigrations,
  getMigrationStatus,
};
