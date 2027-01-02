const { loadAppEnv } = require('./config/env');
loadAppEnv();
const { getAvatarsDir, getHelpVideosDir } = require('./config/paths');
const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pool = require('./db/pool');
const { runAutoMigrations, getMigrationStatus } = require('./db/autoMigrate');
const { authenticateJwt, withShopRls } = require('./middleware/authRls');
const { enforceActiveLicense } = require('./middleware/licenseGuard');
const { enforceWritableFinancialYear } = require('./middleware/fyGuard');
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
const systemRoutes = require('./routes/system.routes');
const financialYearsRoutes = require('./routes/financialYears.routes');
const bulkImportRoutes = require('./routes/bulkImport.routes');
const mobileRoutes = require('./routes/mobile.routes');
const sparePartsRoutes = require('./routes/spareParts.routes');
const plansRoutes = require('./routes/plans.routes');
const { resolveBundledHelpVideosDir } = require('./controllers/helpResources.controller');

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT) || 5000;

const configuredOrigins = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

const LOCAL_OR_LAN_ORIGIN_RE =
  /^(https?:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?|file:\/\/|app:\/\/|capacitor:\/\/localhost|exp:\/\/.*)$/i;

function isOriginAllowed(origin) {
  if (!origin) return true;
  const normalized = String(origin).trim().replace(/\/+$/, '');
  if (configuredOrigins.has(normalized)) return true;
  if (LOCAL_OR_LAN_ORIGIN_RE.test(normalized)) return true;
  return false;
}

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin)) return callback(null, true);
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: '15mb' }));

const videoStaticOptions = {
  acceptRanges: true,
  setHeaders(res, filePath) {
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.mp4') res.setHeader('Content-Type', 'video/mp4');
    else if (ext === '.webm') res.setHeader('Content-Type', 'video/webm');
    else if (ext === '.ogg') res.setHeader('Content-Type', 'video/ogg');
    else if (ext === '.mov') res.setHeader('Content-Type', 'video/quicktime');
  },
};

fs.mkdirSync(getAvatarsDir(), { recursive: true });
app.use('/uploads/avatars', express.static(getAvatarsDir()));
fs.mkdirSync(getHelpVideosDir(), { recursive: true });
app.use('/uploads/help-videos', express.static(getHelpVideosDir(), videoStaticOptions));
const bundledHelpVideosDir = resolveBundledHelpVideosDir();
if (bundledHelpVideosDir && fs.existsSync(bundledHelpVideosDir)) {
  app.use('/bundled-help-videos', express.static(bundledHelpVideosDir, videoStaticOptions));
}

app.use('/api/auth', authRoutes);
app.use('/api/financial-years', authenticateJwt, enforceActiveLicense, financialYearsRoutes);
app.use('/api/firms', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, firmsRoutes);
app.use('/api/staff', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, staffRoutes);
app.use('/api/masters', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, mastersRoutes);
app.use('/api/purchases', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, purchasesRoutes);
app.use('/api/stock', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, stockRoutes);
app.use('/api/suppliers', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, suppliersRoutes);
app.use('/api/customers', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, customersRoutes);
app.use('/api/bulk-import', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, bulkImportRoutes);
app.use('/api/reports', authenticateJwt, enforceActiveLicense, reportsRoutes);
app.use('/api/dashboard', authenticateJwt, enforceActiveLicense, dashboardRoutes);
app.use('/api/sales', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, salesRoutes);
app.use('/api/ledger', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, ledgerRoutes);
app.use('/api/gst', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, gstRoutes);
app.use('/api/settings', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, settingsRoutes);
app.use('/api/spare-parts', authenticateJwt, enforceActiveLicense, enforceWritableFinancialYear, sparePartsRoutes);
app.use('/api/plans', plansRoutes);
app.use('/api/security', securityRoutes);
app.use('/api/sync', syncRoutes);
app.use('/api/licenses', licensesRoutes);
app.use('/api/super-admin', superAdminRoutes);
app.use('/api/vps-vault', express.raw({ type: 'application/octet-stream', limit: '512mb' }));
app.use('/api/vps-vault', vpsVaultRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/system', systemRoutes);
app.use('/api/mobile', mobileRoutes);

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

  const HOST = process.env.API_HOST || '0.0.0.0';
  return new Promise((resolve) => {
    const server = app.listen(PORT, HOST, () => {
      console.log(`CyclePro local-api listening on http://${HOST}:${PORT}`);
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
