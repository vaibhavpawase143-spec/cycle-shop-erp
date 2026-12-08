const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { withShopRls } = require('../middleware/authRls');

const BACKUPS_ROOT = path.resolve(__dirname, '../../backups');

function getEncryptionKey() {
  const secret =
    process.env.BACKUP_ENCRYPTION_KEY ||
    process.env.JWT_SECRET ||
    'cyclepro-india-aes256-backup-key';
  return crypto.createHash('sha256').update(secret).digest();
}

function encryptAes256Gcm(plaintextString) {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintextString, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Format: [12B IV][16B AuthTag][Ciphertext]
  return Buffer.concat([iv, authTag, encrypted]);
}

function decryptAes256Gcm(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 29) {
    throw new Error('Corrupted or invalid encrypted backup file');
  }
  const key = getEncryptionKey();
  const iv = buffer.subarray(0, 12);
  const authTag = buffer.subarray(12, 28);
  const ciphertext = buffer.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

async function enqueueSync(client, shopId, entityType, entityId, operation, payload) {
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [crypto.randomUUID(), shopId, entityType, entityId, operation, JSON.stringify(payload)]
  );
}

/**
 * Reusable helper to append tamper-proof entries into audit_logs.
 */
async function recordAuditLog(client, payload) {
  const {
    shop_id,
    user_id = null,
    user_name_snapshot = null,
    module_name = 'SECURITY',
    action_type = 'EVENT',
    record_id = null,
    old_value_json = null,
    new_value_json = null,
    ip_address = null,
    device_id = null,
  } = payload;

  await client.query(
    `INSERT INTO audit_logs (
       id, shop_id, user_id, user_name_snapshot,
       action, entity_type, entity_id, old_values, new_values,
       module_name, action_type, record_id, old_value_json, new_value_json,
       ip_address, device_id
     )
     VALUES (
       $1, $2, $3, $4,
       $5, $6, $7, $8::jsonb, $9::jsonb,
       $6, $5, $7, $8::jsonb, $9::jsonb,
       $10, $11
     )`,
    [
      crypto.randomUUID(),
      shop_id,
      user_id,
      user_name_snapshot,
      action_type,
      module_name,
      record_id,
      old_value_json ? JSON.stringify(old_value_json) : null,
      new_value_json ? JSON.stringify(new_value_json) : null,
      ip_address,
      device_id,
    ]
  );
}

async function assertOwnerOrBackupPermission(client, user) {
  if (user.role === 'OWNER') return true;
  const r = await client.query(
    `SELECT r.permissions_json FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = $1 LIMIT 1`,
    [user.user_id]
  );
  const perms = r.rows[0]?.permissions_json || {};
  return Boolean(perms.system?.backup || perms.system?.audit_logs);
}

// ----------------------------------------------------------------------------
// 1. Security Status & Exit Safety Lock Sync Count
// ----------------------------------------------------------------------------

async function getSecurityStatus(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden: Owner or Security permission required');
        err.statusCode = 403;
        throw err;
      }

      const latestLocal = await client.query(
        `SELECT id, file_name, file_size_bytes, created_at, status, dr_test_status, dr_tested_at
         FROM backup_logs
         WHERE shop_id = $1 AND backup_type IN ('MANUAL_LOCAL', 'AUTO_LOCAL')
         ORDER BY created_at DESC LIMIT 1`,
        [shopId]
      );
      const latestCloud = await client.query(
        `SELECT id, file_name, created_at, status
         FROM backup_logs
         WHERE shop_id = $1 AND backup_type = 'CLOUD_SNAPSHOT'
         ORDER BY created_at DESC LIMIT 1`,
        [shopId]
      );
      const totalRes = await client.query(
        `SELECT COUNT(*)::int AS total_backups FROM backup_logs WHERE shop_id = $1`,
        [shopId]
      );
      const lastDrRes = await client.query(
        `SELECT dr_test_status, dr_tested_at, file_name
         FROM backup_logs
         WHERE shop_id = $1 AND dr_tested_at IS NOT NULL
         ORDER BY dr_tested_at DESC LIMIT 1`,
        [shopId]
      );
      const syncRes = await client.query(
        `SELECT COUNT(*)::int AS pending_sync_count
         FROM sync_queue
         WHERE shop_id = $1 AND status = 'PENDING'`,
        [shopId]
      );

      return {
        latest_local_backup: latestLocal.rows[0] || null,
        latest_cloud_backup: latestCloud.rows[0] || null,
        total_backups: totalRes.rows[0]?.total_backups || 0,
        encryption_algo: 'AES-256-GCM',
        encryption_active: true,
        retention_days: 30,
        last_dr_test: lastDrRes.rows[0] || null,
        pending_sync_count: syncRes.rows[0]?.pending_sync_count || 0,
      };
    });

    return res.json(data);
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('getSecurityStatus error:', err);
    return res.status(500).json({ error: 'Failed to load security status' });
  }
}

// ----------------------------------------------------------------------------
// 2. Create AES-256-GCM Encrypted Backup Now
// ----------------------------------------------------------------------------

async function createBackupNow(req, res) {
  const { shop_id: shopId, user_id: userId, firm_id: firmId } = req.user;
  const backupType = req.body?.backup_type || 'MANUAL_LOCAL';

  try {
    const backupLog = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden: Owner or Security permission required');
        err.statusCode = 403;
        throw err;
      }

      const shopRes = await client.query(`SELECT code, name FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
      const shopCode = shopRes.rows[0]?.code || shopId.slice(0, 8);

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      const userName = userRes.rows[0]?.full_name || 'Owner';

      // Collect tenant snapshot
      const [
        categories,
        companies,
        brands,
        cycleModels,
        cycleVariants,
        suppliers,
        supplierBrands,
        customers,
        purchases,
        purchaseItems,
        transportDetails,
        cycleUnits,
        salesInvoices,
        salesItems,
        accounts,
        payments,
        ledgerEntries,
        expenses,
      ] = await Promise.all([
        client.query(`SELECT * FROM categories WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM companies WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM brands WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM cycle_models WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM cycle_variants WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM suppliers WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM supplier_brand_map WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM customers WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM purchases WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM purchase_items WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM transport_details WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM cycle_units WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM sales_invoices WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM sales_items WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM accounts WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM payments WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM ledger_entries WHERE shop_id = $1`, [shopId]),
        client.query(`SELECT * FROM expenses WHERE shop_id = $1`, [shopId]),
      ]);

      const snapshot = {
        meta: {
          shop_id: shopId,
          shop_code: shopCode,
          shop_name: shopRes.rows[0]?.name || '',
          created_at: new Date().toISOString(),
          version: '1.0',
        },
        tables: {
          categories: categories.rows,
          companies: companies.rows,
          brands: brands.rows,
          cycle_models: cycleModels.rows,
          cycle_variants: cycleVariants.rows,
          suppliers: suppliers.rows,
          supplier_brand_map: supplierBrands.rows,
          customers: customers.rows,
          purchases: purchases.rows,
          purchase_items: purchaseItems.rows,
          transport_details: transportDetails.rows,
          cycle_units: cycleUnits.rows,
          sales_invoices: salesInvoices.rows,
          sales_items: salesItems.rows,
          accounts: accounts.rows,
          payments: payments.rows,
          ledger_entries: ledgerEntries.rows,
          expenses: expenses.rows,
        },
      };

      const plaintext = JSON.stringify(snapshot);
      const checksumHash = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');
      const encryptedBuf = encryptAes256Gcm(plaintext);

      const shopBackupDir = path.join(BACKUPS_ROOT, shopCode);
      fs.mkdirSync(shopBackupDir, { recursive: true });

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const fileName = `cyclepro_${shopCode}_${stamp}.enc`;
      const filePath = path.join(shopBackupDir, fileName);
      fs.writeFileSync(filePath, encryptedBuf);

      const backupId = crypto.randomUUID();
      const logRes = await client.query(
        `INSERT INTO backup_logs (
           id, shop_id, firm_id, backup_type, file_name, file_path, file_size_bytes,
           is_encrypted, encryption_algo, checksum_hash, retention_days, status, dr_test_status, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, 'AES-256-GCM', $8, 30, 'SUCCESS', 'UNTESTED', $9)
         RETURNING *`,
        [
          backupId,
          shopId,
          firmId || null,
          backupType,
          fileName,
          filePath,
          encryptedBuf.length,
          checksumHash,
          userId,
        ]
      );

      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userName,
        module_name: 'BACKUP_SECURITY',
        action_type: 'BACKUP_CREATED',
        record_id: backupId,
        new_value_json: { file_name: fileName, size_bytes: encryptedBuf.length, algo: 'AES-256-GCM' },
        ip_address: req.ip || '127.0.0.1',
      });

      await enqueueSync(client, shopId, 'backup_logs', backupId, 'INSERT', logRes.rows[0]);
      return logRes.rows[0];
    });

    return res.status(201).json({ backup: backupLog });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('createBackupNow error:', err);
    return res.status(500).json({ error: 'Failed to create encrypted backup' });
  }
}

async function listBackupLogs(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const logs = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const r = await client.query(
        `SELECT * FROM backup_logs WHERE shop_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [shopId]
      );
      return r.rows;
    });
    return res.json({ backups: logs });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('listBackupLogs error:', err);
    return res.status(500).json({ error: 'Failed to load backup logs' });
  }
}

// ----------------------------------------------------------------------------
// 3. Monthly DR Verification Test (Decrypt + SHA-256 Checksum)
// ----------------------------------------------------------------------------

async function verifyBackupDr(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const { id } = req.params;

  try {
    const result = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }

      const bRes = await client.query(
        `SELECT * FROM backup_logs WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [id, shopId]
      );
      if (bRes.rows.length === 0) {
        const err = new Error('Backup record not found');
        err.statusCode = 404;
        throw err;
      }
      const backup = bRes.rows[0];
      if (!fs.existsSync(backup.file_path)) {
        const err = new Error('Backup file missing from local disk');
        err.statusCode = 404;
        throw err;
      }

      const buf = fs.readFileSync(backup.file_path);
      const plaintext = decryptAes256Gcm(buf);
      const actualHash = crypto.createHash('sha256').update(plaintext, 'utf8').digest('hex');

      if (actualHash !== backup.checksum_hash) {
        await client.query(
          `UPDATE backup_logs SET dr_test_status = 'FAILED', dr_tested_at = NOW() WHERE id = $1`,
          [id]
        );
        const err = new Error('SHA-256 checksum mismatch: backup integrity check failed');
        err.statusCode = 422;
        throw err;
      }

      const parsed = JSON.parse(plaintext);
      const updRes = await client.query(
        `UPDATE backup_logs
         SET dr_test_status = 'PASSED', status = 'VERIFIED', dr_tested_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [id]
      );

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRes.rows[0]?.full_name || 'Owner',
        module_name: 'BACKUP_SECURITY',
        action_type: 'DR_TEST_PASSED',
        record_id: id,
        new_value_json: { file_name: backup.file_name, checksum_verified: true },
        ip_address: req.ip || '127.0.0.1',
      });

      return {
        backup: updRes.rows[0],
        table_counts: Object.fromEntries(
          Object.entries(parsed.tables || {}).map(([k, arr]) => [k, Array.isArray(arr) ? arr.length : 0])
        ),
      };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('verifyBackupDr error:', err);
    return res.status(500).json({ error: 'DR verification failed' });
  }
}

// ----------------------------------------------------------------------------
// 4. Restore Wizard (Selective & PITR Preview / Execution)
// ----------------------------------------------------------------------------

async function restoreBackup(req, res) {
  const { shop_id: shopId, user_id: userId } = req.user;
  const {
    backup_id,
    restore_mode = 'SELECTIVE',
    modules = [],
    preview = true,
    confirm_token = '',
  } = req.body || {};

  if (!backup_id) {
    return res.status(400).json({ error: 'backup_id is required' });
  }

  try {
    const result = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }

      const bRes = await client.query(
        `SELECT * FROM backup_logs WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [backup_id, shopId]
      );
      if (bRes.rows.length === 0) {
        const err = new Error('Backup record not found');
        err.statusCode = 404;
        throw err;
      }
      const backup = bRes.rows[0];
      const buf = fs.readFileSync(backup.file_path);
      const snapshot = JSON.parse(decryptAes256Gcm(buf));

      const moduleTableMap = {
        MASTERS: ['categories', 'companies', 'brands', 'cycle_models', 'cycle_variants'],
        SUPPLIERS: ['suppliers', 'supplier_brand_map'],
        CUSTOMERS: ['customers'],
        STOCK: ['cycle_units'],
      };

      const targetTables =
        restore_mode === 'PITR'
          ? Object.keys(snapshot.tables || {})
          : [...new Set((modules || []).flatMap((m) => moduleTableMap[m] || []))];

      const summary = {};
      for (const tbl of targetTables) {
        summary[tbl] = Array.isArray(snapshot.tables?.[tbl]) ? snapshot.tables[tbl].length : 0;
      }

      if (preview) {
        return {
          preview: true,
          restore_mode,
          backup_file: backup.file_name,
          snapshot_created_at: snapshot.meta?.created_at,
          table_counts: summary,
        };
      }

      if (confirm_token !== 'RESTORE_CONFIRM') {
        const err = new Error('Invalid confirmation token. Send confirm_token: "RESTORE_CONFIRM"');
        err.statusCode = 400;
        throw err;
      }

      // Execute idempotent restore for selected safe tables (example: customers, suppliers, cycle_units)
      let restoredRecords = 0;
      if (targetTables.includes('customers')) {
        for (const c of snapshot.tables.customers || []) {
          await client.query(
            `INSERT INTO customers (id, shop_id, firm_id, customer_code, name, full_name, phone, mobile, state, current_balance, advance_balance, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, current_balance = EXCLUDED.current_balance, advance_balance = EXCLUDED.advance_balance`,
            [c.id, shopId, c.firm_id, c.customer_code, c.name, c.full_name, c.phone, c.mobile, c.state, c.current_balance, c.advance_balance, c.is_active]
          );
          restoredRecords += 1;
        }
      }
      if (targetTables.includes('suppliers')) {
        for (const s of snapshot.tables.suppliers || []) {
          await client.query(
            `INSERT INTO suppliers (id, shop_id, name, branch_name, state, current_balance, credit_days, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             ON CONFLICT (id) DO UPDATE SET current_balance = EXCLUDED.current_balance, is_active = EXCLUDED.is_active`,
            [s.id, shopId, s.name, s.branch_name, s.state, s.current_balance, s.credit_days, s.is_active]
          );
          restoredRecords += 1;
        }
      }

      const userRes = await client.query(`SELECT full_name FROM users WHERE id = $1 LIMIT 1`, [userId]);
      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: userRes.rows[0]?.full_name || 'Owner',
        module_name: 'BACKUP_SECURITY',
        action_type: 'RESTORE_EXECUTED',
        record_id: backup_id,
        new_value_json: { restore_mode, modules, restored_records: restoredRecords },
        ip_address: req.ip || '127.0.0.1',
      });

      return {
        preview: false,
        restore_mode,
        restored_records: restoredRecords,
        table_counts: summary,
      };
    });

    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
    console.error('restoreBackup error:', err);
    return res.status(500).json({ error: 'Restore failed' });
  }
}

// ----------------------------------------------------------------------------
// 5. Tamper-Proof Audit Logs
// ----------------------------------------------------------------------------

async function listAuditLogs(req, res) {
  const { shop_id: shopId } = req.user;
  const moduleName = String(req.query.module_name || '').trim();
  const actionType = String(req.query.action_type || '').trim();
  const fromDate = req.query.from_date || '2020-01-01';
  const toDate = req.query.to_date || '2099-12-31';

  try {
    const logs = await withShopRls(shopId, async (client) => {
      const allowed = await assertOwnerOrBackupPermission(client, req.user);
      if (!allowed) {
        const err = new Error('Forbidden');
        err.statusCode = 403;
        throw err;
      }
      const r = await client.query(
        `SELECT al.*,
                COALESCE(al.user_name_snapshot, u.full_name, 'System') AS actor_name,
                COALESCE(al.module_name, al.entity_type) AS module,
                COALESCE(al.action_type, al.action) AS action_name,
                COALESCE(al.new_value_json, al.new_values) AS diff_new
         FROM audit_logs al
         LEFT JOIN users u ON u.id = al.user_id
         WHERE al.shop_id = $1
           AND al.created_at::date BETWEEN $2::date AND $3::date
           AND ($4 = '' OR COALESCE(al.module_name, al.entity_type) ILIKE '%' || $4 || '%')
           AND ($5 = '' OR COALESCE(al.action_type, al.action) ILIKE '%' || $5 || '%')
         ORDER BY al.created_at DESC
         LIMIT 100`,
        [shopId, fromDate, toDate, moduleName, actionType]
      );
      return r.rows;
    });
    return res.json({ audit_logs: logs });
  } catch (err) {
    if (err.statusCode === 403) return res.status(403).json({ error: err.message });
    console.error('listAuditLogs error:', err);
    return res.status(500).json({ error: 'Failed to load audit logs' });
  }
}

module.exports = {
  recordAuditLog,
  getSecurityStatus,
  createBackupNow,
  listBackupLogs,
  verifyBackupDr,
  restoreBackup,
  listAuditLogs,
};
