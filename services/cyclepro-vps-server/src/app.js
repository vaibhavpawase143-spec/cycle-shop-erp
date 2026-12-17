const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const VALID_TRIGGERS = new Set(['scheduled', 'manual', 'pre-update', 'exit']);
const SHOP_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;

function sanitizeSlug(raw) {
  const cleaned = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'cycle-shop';
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function timingSafeEqualsStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function ensureDir0700(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') {
    try {
      fs.chmodSync(dirPath, 0o700);
    } catch {
      // ignore on filesystems that disallow chmod
    }
  }
}

function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
}

function formatArchiveTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const yyyy = date.getUTCFullYear();
  const mm = pad(date.getUTCMonth() + 1);
  const dd = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const min = pad(date.getUTCMinutes());
  return `${yyyy}-${mm}-${dd}_${hh}${min}`;
}

function pruneArchive(archiveDir, retentionDays, minKeep) {
  if (!fs.existsSync(archiveDir)) return 0;
  const files = fs
    .readdirSync(archiveDir)
    .filter((f) => f.endsWith('.dump'))
    .map((name) => {
      const fullPath = path.join(archiveDir, name);
      const stat = fs.statSync(fullPath);
      return { name, fullPath, mtimeMs: stat.mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  if (files.length <= minKeep) return 0;

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (let i = minKeep; i < files.length; i += 1) {
    if (files[i].mtimeMs < cutoffMs) {
      fs.unlinkSync(files[i].fullPath);
      removed += 1;
    }
  }
  return removed;
}

function createVpsApp(options = {}) {
  const baseDir = path.resolve(options.baseDir || process.env.VPS_BASE_DIR || '/srv/cyclepro');
  const devDir = path.join(baseDir, 'development');
  const backupsRoot = path.join(baseDir, 'backups');
  const tmpUploadsDir = path.join(devDir, 'tmp-uploads');
  const registryPath = path.join(devDir, 'shops-registry.json');

  const adminBootstrapKey = String(options.adminBootstrapKey ?? process.env.ADMIN_BOOTSTRAP_KEY ?? '');
  const maxBackupBytes = Number(
    options.maxBackupBytes || (Number(process.env.MAX_BACKUP_SIZE_MB || 250) * 1024 * 1024)
  );
  const retentionDays = Number(options.retentionDays ?? process.env.BACKUP_RETENTION_DAYS ?? 30);
  const minKeep = Number(options.minKeep ?? process.env.BACKUP_MIN_KEEP ?? 7);

  fs.mkdirSync(devDir, { recursive: true });
  ensureDir0700(backupsRoot);
  fs.mkdirSync(tmpUploadsDir, { recursive: true });

  function readRegistry() {
    if (!fs.existsSync(registryPath)) {
      return { next_seq: 1, shops: {} };
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
      return {
        next_seq: Number(parsed.next_seq || 1),
        shops: parsed.shops && typeof parsed.shops === 'object' ? parsed.shops : {},
      };
    } catch {
      return { next_seq: 1, shops: {} };
    }
  }

  function resolveShopDir(shopSlug, shopCode) {
    if (!SLUG_RE.test(shopSlug) || !SHOP_CODE_RE.test(shopCode)) {
      throw new Error('Invalid shop_slug or shop_code');
    }
    const folderName = `${shopSlug}-${shopCode}`;
    const resolved = path.resolve(backupsRoot, folderName);
    const rootPrefix = path.resolve(backupsRoot) + path.sep;
    if (!resolved.startsWith(rootPrefix)) {
      throw new Error('Path traversal rejected');
    }
    return { folderName, shopDir: resolved };
  }

  function requireAdminKey(req, res, next) {
    const provided = req.get('X-Admin-Bootstrap-Key');
    if (!adminBootstrapKey || !timingSafeEqualsStr(provided, adminBootstrapKey)) {
      return res.status(401).json({ error: 'Unauthorized: invalid admin bootstrap key' });
    }
    return next();
  }

  const upload = multer({
    dest: tmpUploadsDir,
    limits: { fileSize: maxBackupBytes },
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'cyclepro-vps-server',
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/v1/shops/register', requireAdminKey, (req, res) => {
    const shopName = String(req.body?.shop_name || '').trim();
    if (!shopName) {
      return res.status(400).json({ error: 'shop_name is required' });
    }

    const registry = readRegistry();
    const seq = registry.next_seq;
    const shopCode = `SHP${String(seq).padStart(3, '0')}`;
    const shopSlug = sanitizeSlug(req.body?.shop_slug || shopName);

    let resolved;
    try {
      resolved = resolveShopDir(shopSlug, shopCode);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }

    const plaintextKey = `cp_live_${crypto.randomBytes(24).toString('hex')}`;
    const nowIso = new Date().toISOString();

    const record = {
      shop_code: shopCode,
      shop_slug: shopSlug,
      shop_name: shopName,
      folder_name: resolved.folderName,
      api_key_hash: sha256Hex(plaintextKey),
      owner_name: String(req.body?.owner_name || '').trim() || null,
      city: String(req.body?.city || '').trim() || null,
      phone: String(req.body?.phone || '').trim() || null,
      registered_at: nowIso,
      last_backup_at: null,
      last_backup_size_bytes: 0,
      last_sha256: null,
      app_version: null,
      schema_version: null,
    };

    ensureDir0700(resolved.shopDir);
    ensureDir0700(path.join(resolved.shopDir, 'latest'));
    ensureDir0700(path.join(resolved.shopDir, 'archive'));
    writeJsonAtomic(path.join(resolved.shopDir, 'shop-info.json'), {
      shop_code: shopCode,
      shop_slug: shopSlug,
      shop_name: shopName,
      owner_name: record.owner_name,
      city: record.city,
      phone: record.phone,
      registered_at: nowIso,
      last_backup_at: null,
      last_backup_size_bytes: 0,
      app_version: null,
      schema_version: null,
    });

    registry.next_seq = seq + 1;
    registry.shops[shopCode] = record;
    writeJsonAtomic(registryPath, registry);

    return res.status(201).json({
      shop_code: shopCode,
      shop_slug: shopSlug,
      folder_name: resolved.folderName,
      backup_api_key: plaintextKey,
    });
  });

  app.post(
    '/api/v1/backups/upload',
    (req, res, next) => {
      const shopCode = String(req.get('X-Shop-Code') || '').trim().toUpperCase();
      const shopKey = String(req.get('X-Shop-Key') || '').trim();
      if (!SHOP_CODE_RE.test(shopCode) || !shopKey) {
        return res.status(401).json({ error: 'Missing or invalid X-Shop-Code / X-Shop-Key' });
      }
      const registry = readRegistry();
      const shop = registry.shops[shopCode];
      if (!shop || !timingSafeEqualsStr(sha256Hex(shopKey), shop.api_key_hash)) {
        return res.status(401).json({ error: 'Invalid shop credentials' });
      }
      req.registeredShop = shop;
      return next();
    },
    (req, res, next) => {
      upload.single('backup')(req, res, (err) => {
        if (err) {
          return res.status(400).json({ error: err.message || 'Invalid multipart upload' });
        }
        return next();
      });
    },
    async (req, res) => {
      const tmpFile = req.file?.path;
      const cleanupTmp = () => {
        if (tmpFile && fs.existsSync(tmpFile)) {
          try {
            fs.unlinkSync(tmpFile);
          } catch {
            // ignore
          }
        }
      };

      try {
        if (!tmpFile || !req.file) {
          return res.status(400).json({ error: 'Missing backup file field' });
        }

        const expectedSha = String(req.body?.sha256 || '').trim().toLowerCase();
        if (!SHA256_RE.test(expectedSha)) {
          cleanupTmp();
          return res.status(400).json({ error: 'Invalid sha256 checksum' });
        }

        const trigger = String(req.body?.trigger || 'manual').trim().toLowerCase();
        if (!VALID_TRIGGERS.has(trigger)) {
          cleanupTmp();
          return res.status(400).json({ error: 'Invalid backup trigger' });
        }

        const shop = req.registeredShop;
        const requestedSlug = req.body?.shopSlug ? String(req.body.shopSlug).trim() : shop.shop_slug;
        if (!SLUG_RE.test(requestedSlug) || requestedSlug.includes('..')) {
          cleanupTmp();
          return res.status(400).json({ error: 'Invalid shop slug' });
        }

        const actualSha = (await hashFileSha256(tmpFile)).toLowerCase();
        if (actualSha !== expectedSha) {
          cleanupTmp();
          return res.status(400).json({ error: 'SHA-256 verification failed' });
        }

        const { shopDir, folderName } = resolveShopDir(shop.shop_slug, shop.shop_code);
        const latestDir = path.join(shopDir, 'latest');
        const archiveDir = path.join(shopDir, 'archive');
        ensureDir0700(shopDir);
        ensureDir0700(latestDir);
        ensureDir0700(archiveDir);

        const latestDumpPath = path.join(latestDir, 'backup-latest.dump');
        const latestDumpTmp = path.join(latestDir, `.backup-latest.${crypto.randomBytes(6).toString('hex')}.tmp`);
        fs.copyFileSync(tmpFile, latestDumpTmp);
        fs.renameSync(latestDumpTmp, latestDumpPath);

        const latestShaTmp = path.join(latestDir, `.backup-latest.sha256.${crypto.randomBytes(6).toString('hex')}.tmp`);
        fs.writeFileSync(latestShaTmp, `${actualSha}  backup-latest.dump\n`, { encoding: 'utf8', mode: 0o600 });
        fs.renameSync(latestShaTmp, path.join(latestDir, 'backup-latest.sha256'));

        const stamp = formatArchiveTimestamp(new Date());
        let archiveName = `backup-${stamp}.dump`;
        if (fs.existsSync(path.join(archiveDir, archiveName))) {
          archiveName = `backup-${stamp}-${String(new Date().getUTCSeconds()).padStart(2, '0')}-${crypto.randomBytes(2).toString('hex')}.dump`;
        }
        fs.copyFileSync(latestDumpPath, path.join(archiveDir, archiveName));
        cleanupTmp();

        const prunedCount = pruneArchive(archiveDir, retentionDays, minKeep);
        const stat = fs.statSync(latestDumpPath);
        const nowIso = new Date().toISOString();
        let parsedShopInfo = {};
        if (req.body?.shopInfo) {
          try {
            parsedShopInfo = JSON.parse(String(req.body.shopInfo));
          } catch {
            parsedShopInfo = {};
          }
        }

        const appVersion = String(req.body?.appVersion || parsedShopInfo.app_version || '').trim() || null;
        const schemaVersion = String(req.body?.schemaVersion || parsedShopInfo.schema_version || '').trim() || null;

        writeJsonAtomic(path.join(shopDir, 'shop-info.json'), {
          ...parsedShopInfo,
          shop_code: shop.shop_code,
          shop_slug: shop.shop_slug,
          shop_name: parsedShopInfo.shop_name || shop.shop_name,
          last_backup_at: nowIso,
          last_backup_size_bytes: stat.size,
          last_sha256: actualSha,
          last_trigger: trigger,
          app_version: appVersion,
          schema_version: schemaVersion,
        });

        const registry = readRegistry();
        if (registry.shops[shop.shop_code]) {
          registry.shops[shop.shop_code] = {
            ...registry.shops[shop.shop_code],
            last_backup_at: nowIso,
            last_backup_size_bytes: stat.size,
            last_sha256: actualSha,
            app_version: appVersion,
            schema_version: schemaVersion,
          };
          writeJsonAtomic(registryPath, registry);
        }

        return res.json({
          ok: true,
          shop_code: shop.shop_code,
          folder_name: folderName,
          sha256: actualSha,
          size_bytes: stat.size,
          archive_file: archiveName,
          pruned_count: prunedCount,
          uploaded_at: nowIso,
        });
      } catch (err) {
        cleanupTmp();
        return res.status(500).json({ error: err.message || 'Backup upload failed' });
      }
    }
  );

  app.get('/api/v1/shops/status', requireAdminKey, (_req, res) => {
    const registry = readRegistry();
    const shops = Object.values(registry.shops).map((s) => {
      const archiveDir = path.join(backupsRoot, s.folder_name, 'archive');
      const archiveCount = fs.existsSync(archiveDir)
        ? fs.readdirSync(archiveDir).filter((f) => f.endsWith('.dump')).length
        : 0;
      return {
        shop_code: s.shop_code,
        shop_slug: s.shop_slug,
        shop_name: s.shop_name,
        folder_name: s.folder_name,
        registered_at: s.registered_at,
        last_backup_at: s.last_backup_at,
        last_backup_size_bytes: s.last_backup_size_bytes,
        app_version: s.app_version,
        schema_version: s.schema_version,
        archive_count: archiveCount,
      };
    });
    res.json({ ok: true, count: shops.length, shops });
  });

  return app;
}

module.exports = {
  createVpsApp,
  sanitizeSlug,
  pruneArchive,
};
