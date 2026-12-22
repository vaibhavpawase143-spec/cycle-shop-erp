const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { withShopRls } = require('../middleware/authRls');
const { getVpsVaultDir } = require('../config/paths');

function sanitizeFolderSegment(str) {
  return (
    String(str || 'Shop')
      .trim()
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'Shop'
  );
}

function cleanupOldVaultEncFiles(shopDir, retentionDays) {
  const cutoffMs = Date.now() - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  const entries = fs.readdirSync(shopDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.enc')) continue;
    if (entry.name === 'latest_backup.enc') continue;
    const fullPath = path.join(shopDir, entry.name);
    const stat = fs.statSync(fullPath);
    // Remove all prior .enc files so only latest_backup.enc remains, and enforce retention
    if (stat.mtimeMs < cutoffMs || entry.name !== 'latest_backup.enc') {
      fs.unlinkSync(fullPath);
    }
  }
}

async function syncVaultBackup(req, res) {
  const { shop_id: shopId, role } = req.user;
  if (String(role || '').toUpperCase() !== 'OWNER') {
    return res.status(403).json({ error: 'Only the Shop Owner can upload backups to the vault' });
  }
  const isBinaryUpload = Buffer.isBuffer(req.body);
  const { encrypted_base64 } = isBinaryUpload ? {} : req.body || {};
  const checksum_hash = isBinaryUpload
    ? String(req.get('X-Backup-Checksum') || '')
    : String(req.body?.checksum_hash || '');
  const isGzipCompressed = isBinaryUpload && String(req.get('X-Backup-Compressed') || '').toLowerCase() === 'gzip';

  if (!isBinaryUpload && (!encrypted_base64 || typeof encrypted_base64 !== 'string')) {
    return res.status(400).json({ error: 'encrypted_base64 backup payload is required' });
  }

  let fileBuf = req.body;
  if (!isBinaryUpload) {
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encrypted_base64)) {
      return res.status(400).json({ error: 'Invalid base64 backup payload' });
    }
    fileBuf = Buffer.from(encrypted_base64, 'base64');
  } else if (isGzipCompressed) {
    try {
      fileBuf = zlib.gunzipSync(fileBuf);
    } catch {
      return res.status(400).json({ error: 'Invalid gzip-compressed backup payload' });
    }
  }
  if (!fileBuf || fileBuf.length === 0) {
    return res.status(400).json({ error: 'Backup payload cannot be empty' });
  }

  const computedChecksum = crypto.createHash('sha256').update(fileBuf).digest('hex');
  if (checksum_hash && checksum_hash.toLowerCase() !== computedChecksum.toLowerCase()) {
    return res.status(400).json({ error: 'Backup checksum mismatch; please retry upload' });
  }

  try {
    const shopMeta = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT s.id, s.code AS shop_code, s.name AS shop_name, s.account_type, s.gstin,
                s.phone AS shop_phone, s.owner_email, s.ux_preferences,
                o.full_name AS owner_name, o.phone AS owner_mobile, o.email AS owner_record_email,
                l.plan_name, l.plan_type, l.status AS license_status,
                COALESCE(l.expiry_date, l.trial_ends_at) AS license_expires_at
         FROM shops s
         LEFT JOIN owners o ON o.id = s.owner_id
         LEFT JOIN LATERAL (
           SELECT plan_name, plan_type, status, expiry_date, trial_ends_at
           FROM licenses
           WHERE shop_id = s.id
           ORDER BY created_at DESC
           LIMIT 1
         ) l ON TRUE
         WHERE s.id = $1
         LIMIT 1`,
        [shopId]
      );
      return r.rows[0] || null;
    });

    if (!shopMeta) {
      return res.status(404).json({ error: 'Shop not found' });
    }

    const blockedStatuses = new Set(['REVOKED', 'SUSPENDED']);
    if (blockedStatuses.has(String(shopMeta.license_status || '').toUpperCase())) {
      return res.status(403).json({
        error: 'Backup upload is blocked while shop license is suspended or revoked.',
      });
    }

    const syncResult = await storeVaultAndPushDriveWebhook(shopMeta, fileBuf, computedChecksum);
    return res.json(syncResult);
  } catch (err) {
    console.error('syncVaultBackup error:', err);
    return res.status(500).json({ error: 'Failed to store backup in VPS vault' });
  }
}

async function storeVaultAndPushDriveWebhook(shopMeta, fileBuf, computedChecksum = null) {
  const checksum = computedChecksum || crypto.createHash('sha256').update(fileBuf).digest('hex');
  const vaultRoot = getVpsVaultDir();
  fs.mkdirSync(vaultRoot, { recursive: true });

  const folderName = `${sanitizeFolderSegment(shopMeta.shop_code)}_${sanitizeFolderSegment(shopMeta.shop_name)}`;
  const shopDir = path.join(vaultRoot, folderName);
  fs.mkdirSync(shopDir, { recursive: true });

  const retentionDays = Number(process.env.VPS_BACKUP_RETENTION_DAYS || 30);
  cleanupOldVaultEncFiles(shopDir, retentionDays);

  // Atomically write latest_backup.enc
  const finalEncPath = path.join(shopDir, 'latest_backup.enc');
  const tmpEncPath = path.join(shopDir, `latest_backup.enc.${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(tmpEncPath, fileBuf);
  fs.renameSync(tmpEncPath, finalEncPath);

  const lastBackupAt = new Date().toISOString();
  const linkedBackupEmail = shopMeta.ux_preferences?.backup_email || null;

  const shopInfo = {
    shop_code: shopMeta.shop_code,
    shop_name: shopMeta.shop_name,
    account_type: shopMeta.account_type,
    owner_name: shopMeta.owner_name || 'Owner',
    owner_mobile: shopMeta.owner_mobile || shopMeta.shop_phone || '',
    owner_email: shopMeta.owner_email || shopMeta.owner_record_email || '',
    backup_email: linkedBackupEmail,
    gstin: shopMeta.gstin || null,
    license_plan: shopMeta.plan_type || shopMeta.plan_name || 'ACTIVE',
    license_expires_at: shopMeta.license_expires_at || null,
    last_backup_at: lastBackupAt,
    backup_size_bytes: fileBuf.length,
    checksum_hash: checksum,
  };

  const infoPath = path.join(shopDir, 'shop_info.json');
  const tmpInfoPath = path.join(shopDir, `shop_info.json.${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(tmpInfoPath, JSON.stringify(shopInfo, null, 2));
  fs.renameSync(tmpInfoPath, infoPath);

  // Optional server-side Google Apps Script Drive webhook push (non-blocking)
  const webhookUrl = String(process.env.BACKUP_DRIVE_WEBHOOK_URL || '').trim();
  const driveFolderId = String(process.env.BACKUP_DRIVE_FOLDER_ID || '').trim() || null;
  let webhookPushed = false;
  let webhookError = null;
  let driveFileId = null;
  if (webhookUrl) {
    try {
      const contentBase64 = fileBuf.toString('base64');
      const driveFileName = `${sanitizeFolderSegment(shopMeta.shop_code)}_${sanitizeFolderSegment(shopMeta.shop_name)}_latest_backup.enc`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 15000);
      try {
        const whRes = await fetch(webhookUrl, {
          method: 'POST',
          redirect: 'follow',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName: driveFileName,
            mimeType: 'application/octet-stream',
            contentBase64,
            folderId: driveFolderId,
            shopCode: shopMeta.shop_code,
            shopName: shopMeta.shop_name,
            accountType: shopMeta.account_type,
            backupEmail: linkedBackupEmail,
            checksumHash: checksum,
            backupSizeBytes: fileBuf.length,
            lastBackupAt,
          }),
          signal: controller.signal,
        });
        const rawText = await whRes.text().catch(() => '');
        let parsedJson = null;
        try {
          parsedJson = rawText ? JSON.parse(rawText) : null;
        } catch {
          parsedJson = null;
        }
        console.log(
          `[vpsVault] Drive webhook HTTP ${whRes.status} (redirected=${Boolean(whRes.redirected)}) for ${shopMeta.shop_code}: ${rawText.slice(0, 300)}`
        );
        const scriptOk = parsedJson ? parsedJson.ok !== false : whRes.ok;
        webhookPushed = Boolean(whRes.ok && scriptOk);
        driveFileId = parsedJson?.fileId || parsedJson?.id || null;
        if (!webhookPushed) {
          webhookError = !whRes.ok
            ? `HTTP ${whRes.status}`
            : parsedJson?.error || 'Drive webhook returned ok:false';
          console.error(`[vpsVault] Drive webhook failed for ${shopMeta.shop_code}: ${webhookError}`);
        }
      } finally {
        clearTimeout(timeoutId);
      }
    } catch (whErr) {
      webhookError = whErr.message || 'Drive webhook request failed';
      console.error(`[vpsVault] Drive webhook push failed for ${shopMeta.shop_code}:`, whErr.message);
    }
  }

  return {
    ok: true,
    folder_name: folderName,
    last_backup_at: lastBackupAt,
    backup_size_bytes: fileBuf.length,
    checksum_hash: checksum,
    drive_webhook: {
      configured: Boolean(webhookUrl),
      pushed: webhookPushed,
      ...(driveFileId ? { fileId: driveFileId } : {}),
      ...(webhookError ? { error: webhookError } : {}),
    },
  };
}

async function getSuperAdminVaultSummary(_req, res) {
  try {
    const vaultRoot = getVpsVaultDir();
    if (!fs.existsSync(vaultRoot)) {
      return res.json({ vault_dir: vaultRoot, folders: [], total_vault_bytes: 0 });
    }

    const entries = fs.readdirSync(vaultRoot, { withFileTypes: true });
    const folders = [];
    let totalVaultBytes = 0;

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const folderPath = path.join(vaultRoot, entry.name);
      const infoPath = path.join(folderPath, 'shop_info.json');
      const encPath = path.join(folderPath, 'latest_backup.enc');

      let shopInfo = {};
      if (fs.existsSync(infoPath)) {
        try {
          shopInfo = JSON.parse(fs.readFileSync(infoPath, 'utf8'));
        } catch {
          shopInfo = {};
        }
      }

      let encSizeBytes = 0;
      let encModifiedAt = null;
      let infoSizeBytes = 0;
      if (fs.existsSync(infoPath)) {
        infoSizeBytes = fs.statSync(infoPath).size;
      }
      if (fs.existsSync(encPath)) {
        const stat = fs.statSync(encPath);
        encSizeBytes = stat.size;
        encModifiedAt = stat.mtime.toISOString();
      }
      const folderSizeBytes = encSizeBytes + infoSizeBytes;
      totalVaultBytes += folderSizeBytes;

      folders.push({
        folder_name: entry.name,
        shop_code: shopInfo.shop_code || '',
        shop_name: shopInfo.shop_name || entry.name,
        owner_name: shopInfo.owner_name || '',
        owner_mobile: shopInfo.owner_mobile || '',
        owner_email: shopInfo.owner_email || '',
        license_plan: shopInfo.license_plan || '',
        license_expires_at: shopInfo.license_expires_at || null,
        last_backup_at: shopInfo.last_backup_at || encModifiedAt,
        backup_size_bytes: shopInfo.backup_size_bytes || encSizeBytes,
        folder_size_bytes: folderSizeBytes,
      });
    }

    folders.sort((a, b) =>
      String(b.last_backup_at || '').localeCompare(String(a.last_backup_at || ''))
    );

    return res.json({
      vault_dir: vaultRoot,
      folders,
      total_vault_bytes: totalVaultBytes,
    });
  } catch (err) {
    console.error('getSuperAdminVaultSummary error:', err);
    return res.status(500).json({ error: 'Failed to read VPS backup vault summary' });
  }
}

module.exports = {
  syncVaultBackup,
  getSuperAdminVaultSummary,
  storeVaultAndPushDriveWebhook,
};
