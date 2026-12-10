const { loadAppEnv, getAvatarsDir } = require('./config/paths');
loadAppEnv();
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pool = require('./db/pool');
const { runAutoMigrations, getMigrationStatus } = require('./db/autoMigrate');
const { authenticateJwt, withShopRls } = require('./middleware/authRls');
const { enforceActiveLicense } = require('./middleware/licenseGuard');
const {
  CURRENT_VERSION,
  startAutoUpdaterScheduler,
  getAutoUpdaterStatus,
} = require('./services/autoUpdater.service');
const {
  startVpsBackupScheduler,
  getVpsSyncStatus,
} = require('./services/vpsBackupSync.service');
const authRoutes = require('./routes/auth.routes');
const firmsRoutes = require('./routes/firms.routes');
const staffRoutes = require('./routes/staff.routes');
const mastersRoutes = require('./routes/masters.routes');
const purchasesRoutes = require('./routes/purchases.routes');
const stockRoutes = require('./routes/stock.routes');
const suppliersRoutes = require('./routes/suppliers.routes');
const customersRoutes = require('./routes/customers.routes');
const reportsRoutes = require('./routes/reports.routes');
const securityRoutes = require('./routes/security.routes');
const syncRoutes = require('./routes/sync.routes');
const licensesRoutes = require('./routes/licenses.routes');
const superAdminRoutes = require('./routes/superAdmin.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const salesRoutes = require('./routes/sales.routes');
const ledgerRoutes = require('./routes/ledger.routes');
const gstRoutes = require('./routes/gst.routes');
const settingsRoutes = require('./routes/settings.routes');
const vpsVaultRoutes = require('./routes/vpsVault.routes');
const profileRoutes = require('./routes/profile.routes');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors());
app.use(express.json({ limit: '15mb' }));

fs.mkdirSync(getAvatarsDir(), { recursive: true });
app.use('/uploads/avatars', express.static(getAvatarsDir()));

app.use('/api/auth', authRoutes);
app.use('/api/firms', authenticateJwt, enforceActiveLicense, firmsRoutes);
app.use('/api/staff', authenticateJwt, enforceActiveLicense, staffRoutes);
app.use('/api/masters', authenticateJwt, enforceActiveLicense, mastersRoutes);
app.use('/api/purchases', authenticateJwt, enforceActiveLicense, purchasesRoutes);
app.use('/api/stock', authenticateJwt, enforceActiveLicense, stockRoutes);
app.use('/api/suppliers', authenticateJwt, enforceActiveLicense, suppliersRoutes);
app.use('/api/customers', authenticateJwt, enforceActiveLicense, customersRoutes);
app.use('/api/reports', authenticateJwt, enforceActiveLicense, reportsRoutes);
app.use('/api/dashboard', authenticateJwt, enforceActiveLicense, dashboardRoutes);
app.use('/api/sales', authenticateJwt, enforceActiveLicense, salesRoutes);
app.use('/api/ledger', authenticateJwt, enforceActiveLicense, ledgerRoutes);
app.use('/api/gst', authenticateJwt, enforceActiveLicense, gstRoutes);
app.use('/api/settings', authenticateJwt, enforceActiveLicense, settingsRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/licenses', licensesRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/vps-vault', express.raw({ type: 'application/octet-stream', limit: '512mb' }));
app.use('/api/vps-vault', vpsVaultRoutes);
app.use('/api/profile', profileRoutes);

app.get('/api/system/auto-status', authenticateJwt, async (req, res) => {
  try {
    const migStatus = await getMigrationStatus();
    let shopMeta = { account_type: 'REGISTERED', license_status: 'ACTIVE' };
    if (req.user?.shop_id) {
      shopMeta = await withShopRls(req.user.shop_id, async (client) => {
        const r = await client.query(
          `SELECT s.account_type,
                  l.status AS license_status
           FROM shops s
           LEFT JOIN LATERAL (
             SELECT status FROM licenses WHERE shop_id = s.id ORDER BY created_at DESC LIMIT 1
           ) l ON TRUE
           WHERE s.id = $1
           LIMIT 1`,
          [req.user.shop_id]
        );
        return r.rows[0] || shopMeta;
      });
    }
    return res.json({
      current_version: CURRENT_VERSION,
      applied_migrations_count: migStatus.applied_migrations_count,
      last_migration_at: migStatus.last_applied_at,
      auto_updater: getAutoUpdaterStatus(),
      vps_backup: getVpsSyncStatus(),
      shop_account_type: shopMeta.account_type || 'REGISTERED',
      license_status: shopMeta.license_status || 'ACTIVE',
    });
  } catch (err) {
    console.error('auto-status error:', err);
    return res.status(500).json({ error: 'Failed to load system auto-status' });
  }
});

function resolveUserManualPath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'docs', 'CyclePro_ERP_User_Manual.pdf') : null,
    path.resolve(__dirname, '../../../docs/CyclePro_ERP_User_Manual.pdf'),
    path.resolve(process.cwd(), 'docs/CyclePro_ERP_User_Manual.pdf'),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || null;
}

app.get('/api/system/help-resources', authenticateJwt, (_req, res) => {
  const manualPath = resolveUserManualPath();
  const videos = [1, 2, 3, 4, 5, 6, 7].map((num) => {
    const envKey = `DEMO_VIDEO_${num}_URL`;
    const url = String(process.env[envKey] || '').trim();
    return { id: num, env_key: envKey, video_url: url || null };
  });
  return res.json({
    brand: 'Tech Vision',
    product: 'CyclePro ERP',
    version: CURRENT_VERSION,
    manual_available: Boolean(manualPath),
    manual_endpoint: '/api/system/user-manual',
    videos,
    support: {
      phone: process.env.SUPPORT_PHONE || '+91 90000 00000',
      whatsapp: process.env.SUPPORT_WHATSAPP || '+91 90000 00000',
      email: process.env.SUPPORT_EMAIL || 'admin@cyclepro.in',
    },
  });
});

app.get('/api/system/user-manual', authenticateJwt, (_req, res) => {
  const manualPath = resolveUserManualPath();
  if (!manualPath) {
    return res.status(404).json({ error: 'User manual PDF not found' });
  }
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'inline; filename="CyclePro_ERP_User_Manual.pdf"');
  return res.sendFile(manualPath);
});

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', service: 'local-api', db: 'connected' });
  } catch (err) {
    res.status(503).json({
      status: 'degraded',
      service: 'local-api',
      db: 'disconnected',
      error: err.message,
    });
  }
});

async function startServer() {
  try {
    const migResult = await runAutoMigrations();
    if (migResult.newly_applied.length > 0) {
      console.info(`[startup] Applied ${migResult.newly_applied.length} SQL migration(s).`);
    }
  } catch (err) {
    console.error('[startup] Auto-migration failed:', err.message);
    process.exit(1);
  }

  return new Promise((resolve) => {
    const server = app.listen(PORT, () => {
      console.log(`CyclePro local-api listening on port ${PORT}`);
      startAutoUpdaterScheduler();
      startVpsBackupScheduler();
      resolve(server);
    });
  });
}

if (require.main === module || process.env.ELECTRON_EMBEDDED === 'true') {
  startServer();
}

module.exports = app;
module.exports.startServer = startServer;
