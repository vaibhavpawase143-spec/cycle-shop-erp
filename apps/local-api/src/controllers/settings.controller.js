const bcrypt = require('bcryptjs');
const settingsService = require('../services/settings.service');
const { withShopRls } = require('../middleware/authRls');
const {
  performEncryptedBackupAndCloudUpload,
  recordAuditLog,
} = require('./security.controller');
const { runAutoVpsBackupForShop } = require('../services/vpsBackupSync.service');
const { UUID_REGEX } = require('../utils/schemaHelpers');

function getRequestMeta(req) {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress || '127.0.0.1',
    deviceId: String(req.headers['x-device-id'] || req.headers['user-agent'] || 'desktop-app').slice(0, 150),
  };
}

function getUserId(req) {
  return req.user.user_id || req.user.userId || req.user.id || null;
}

function handleError(res, err, fallbackMessage) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getShopSettings(req, res) {
  try {
    const data = await settingsService.getShopSettingsAndProfile({
      shopId: req.user.shop_id,
      userId: getUserId(req),
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to fetch shop settings');
  }
}

async function updateShopSection(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.updateShopSection({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      section: String(req.params.section || '').trim(),
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update settings section');
  }
}

async function updateShopProfile(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.updateShopProfile({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update shop profile');
  }
}

async function updateUnifiedSettings(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.updateUnifiedSettings({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update settings');
  }
}

async function listInvoiceTemplates(req, res) {
  try {
    const data = await settingsService.listInvoiceTemplates({ shopId: req.user.shop_id });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to list invoice templates');
  }
}

async function createInvoiceTemplate(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.createInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      payload: req.body || {},
      ...meta,
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to create invoice template');
  }
}

async function updateInvoiceTemplate(req, res) {
  try {
    if (!UUID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const meta = getRequestMeta(req);
    const data = await settingsService.updateInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      templateId: req.params.id,
      payload: req.body || {},
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Invoice template not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to update invoice template');
  }
}

async function setDefaultInvoiceTemplate(req, res) {
  try {
    if (!UUID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const meta = getRequestMeta(req);
    const data = await settingsService.setDefaultInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      templateId: req.params.id,
      firmId: req.body?.firm_id !== undefined ? req.body.firm_id : undefined,
      ...meta,
    });
    if (!data) {
      return res.status(404).json({ error: 'Invoice template not found' });
    }
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to set default template');
  }
}

async function deleteInvoiceTemplate(req, res) {
  try {
    if (!UUID_REGEX.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid template id' });
    }
    const meta = getRequestMeta(req);
    const ok = await settingsService.deleteInvoiceTemplate({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      templateId: req.params.id,
      ...meta,
    });
    if (!ok) {
      return res.status(404).json({ error: 'Invoice template not found' });
    }
    return res.json({ deleted: true });
  } catch (err) {
    return handleError(res, err, 'Failed to delete invoice template');
  }
}

async function getUserPreferences(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(400).json({ error: 'User identity not present in token' });
    }
    const data = await settingsService.getUserPreferences({
      shopId: req.user.shop_id,
      userId,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load user preferences');
  }
}

async function saveUserPreferences(req, res) {
  try {
    const userId = getUserId(req);
    if (!userId) {
      return res.status(400).json({ error: 'User identity not present in token' });
    }
    const meta = getRequestMeta(req);
    const data = await settingsService.saveUserPreferences({
      shopId: req.user.shop_id,
      userId,
      payload: req.body || {},
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to save user preferences');
  }
}

async function getSystemInfo(req, res) {
  try {
    const data = await settingsService.getSystemInfo({
      shopId: req.user.shop_id,
      userId: getUserId(req),
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to inspect system info');
  }
}

async function clearSyncCache(req, res) {
  try {
    const meta = getRequestMeta(req);
    const data = await settingsService.clearSyncCache({
      shopId: req.user.shop_id,
      userId: getUserId(req),
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to clear sync cache');
  }
}

const TRANSACTIONAL_TABLES_IN_FK_ORDER = [
  // Spare Parts transactional children (must precede sales_invoices, customers, suppliers, spare_parts)
  'spare_part_return_items',
  'spare_part_returns',
  'spare_part_grn_items',
  'spare_part_grns',
  'spare_part_stocktake_items',
  'spare_part_stocktakes',
  'spare_part_stock_movements',
  'spare_part_sale_items',
  'spare_part_sales',
  // Purchase Orders (must precede suppliers & spare_parts)
  'purchase_order_items',
  'purchase_orders',
  // Sales & Warranty children
  'warranty_records',
  'sales_returns',
  'sales_items',
  'payments',
  'ledger_entries',
  'sales_invoices',
  'estimation_items',
  'estimations',
  'quotations',
  // Stock & Purchases children
  'ecycle_part_replacements',
  'stock_adjustments',
  'purchase_returns',
  'cycle_units',
  'purchase_items',
  'transport_details',
  'purchases',
  // Supplier & Customer transactional records
  'supplier_documents',
  'supplier_brand_map',
  'suppliers',
  'customer_merges',
  'customers',
  // Expenses, Staff & Daily Summaries
  'expenses',
  'staff_payments',
  'staff_salaries',
  'staff_attendance',
  'staff_leaves',
  'daily_shop_summaries',
];

async function resetTransactionalData(req, res) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!['OWNER', 'SHOP_OWNER'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Forbidden: Only Shop Owner can reset transactional data' });
  }

  const shopId = req.user.shop_id;
  const userId = getUserId(req);
  const { current_password: currentPassword, confirmation_text: confirmationText } = req.body || {};

  if (String(confirmationText || '').trim() !== 'RESET') {
    return res.status(400).json({ error: 'Confirmation text must be exactly RESET' });
  }
  if (!currentPassword) {
    return res.status(400).json({ error: 'Current Shop Owner password is required' });
  }

  let currentStep = 'password_verify';
  try {
    // 1. Verify Shop Owner password
    const ownerCheck = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT id, full_name, password_hash FROM users WHERE id = $1 AND shop_id = $2 LIMIT 1`,
        [userId, shopId]
      );
      return r.rows[0] || null;
    });

    if (!ownerCheck) {
      return res.status(404).json({ error: 'Shop Owner account not found', code: 'OWNER_NOT_FOUND' });
    }
    const validPass = await bcrypt.compare(String(currentPassword), ownerCheck.password_hash);
    if (!validPass) {
      return res.status(401).json({ error: 'Invalid Shop Owner password', code: 'INVALID_PASSWORD' });
    }

    // 2. Mandatory Pre-Reset Encrypted Backup (abort if backup fails)
    currentStep = 'backup';
    const meta = getRequestMeta(req);
    let backupLog;
    try {
      backupLog = await withShopRls(shopId, async (client) => {
        return performEncryptedBackupAndCloudUpload(client, {
          shopId,
          userId,
          firmId: req.user.firm_id || null,
          backupType: 'MANUAL_LOCAL',
          triggerSource: 'MANUAL',
          ipAddress: meta.ipAddress,
          filePrefix: 'pre_reset',
        });
      });
    } catch (backupErr) {
      console.error('resetTransactionalData failed', {
        step: 'backup',
        status: 500,
        shopId,
        pgCode: backupErr?.code || null,
        message: backupErr?.message || 'Backup error',
      });
      return res.status(500).json({
        error: `Pre-reset encrypted backup failed (${backupErr?.code || 'BACKUP_ERROR'}). Reset aborted safely without deleting any data.`,
        code: backupErr?.code || 'BACKUP_FAILED',
        step: 'backup',
      });
    }

    if (!backupLog?.file_name) {
      return res.status(500).json({
        error: 'Pre-reset encrypted backup did not produce a valid file. Reset aborted safely.',
        code: 'BACKUP_EMPTY',
        step: 'backup',
      });
    }

    // Trigger Oracle VPS vault sync safely if configured & eligible (non-blocking if offline)
    runAutoVpsBackupForShop(shopId).catch(() => {});

    // 3. Selective Transactional Wipe inside a single ACID transaction scoped strictly to shop_id
    currentStep = 'db_reset';
    let currentTable = null;
    const deletedCounts = await withShopRls(shopId, async (client) => {
      const counts = {};
      for (const table of TRANSACTIONAL_TABLES_IN_FK_ORDER) {
        currentTable = table;
        const regRes = await client.query(`SELECT to_regclass($1) AS tbl`, [`public.${table}`]);
        if (!regRes.rows[0]?.tbl) continue;

        const hasShopIdRes = await client.query(
          `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = 'shop_id' LIMIT 1`,
          [table]
        );
        if (hasShopIdRes.rows.length === 0) continue;

        const delRes = await client.query(`DELETE FROM ${table} WHERE shop_id = $1`, [shopId]);
        counts[table] = delRes.rowCount || 0;
      }

      await recordAuditLog(client, {
        shop_id: shopId,
        user_id: userId,
        user_name_snapshot: ownerCheck.full_name || 'Owner',
        module_name: 'SETTINGS',
        action_type: 'TRANSACTIONAL_DATA_RESET',
        record_id: shopId,
        new_value_json: {
          backup_file: backupLog.file_name,
          deleted_counts: counts,
        },
        ip_address: meta.ipAddress,
        device_id: meta.deviceId,
      });

      return counts;
    });

    return res.json({
      ok: true,
      message: 'Transactional data cleaned safely. Shop profile, license, staff accounts, and settings preserved.',
      backup_file: backupLog.file_name,
      deleted_counts: deletedCounts,
    });
  } catch (err) {
    const pgCode = err?.code || null;
    const constraint = err?.constraint || null;
    const refTable = err?.table || null;
    console.error('resetTransactionalData failed', {
      step: currentStep,
      status: err?.statusCode || 500,
      shopId,
      pgCode,
      table: refTable,
      constraint,
      message: err?.message || 'Unknown error',
    });
    if (pgCode === '23503') {
      return res.status(409).json({
        error: `Failed to reset transactional data: dependent records exist in "${refTable || 'linked table'}" (${constraint || 'FK_CONSTRAINT'}). Reset rolled back safely.`,
        code: 'FK_VIOLATION',
        pg_code: pgCode,
        step: currentStep,
      });
    }
    return res.status(err?.statusCode || 500).json({
      error: err?.statusCode ? err.message : `Failed to reset transactional data (${pgCode || currentStep}). Reset rolled back safely.`,
      code: pgCode || 'RESET_FAILED',
      step: currentStep,
    });
  }
}

module.exports = {
  getShopSettings,
  updateShopSection,
  updateShopProfile,
  updateUnifiedSettings,
  listInvoiceTemplates,
  createInvoiceTemplate,
  updateInvoiceTemplate,
  setDefaultInvoiceTemplate,
  deleteInvoiceTemplate,
  getUserPreferences,
  saveUserPreferences,
  getSystemInfo,
  clearSyncCache,
  resetTransactionalData,
};
