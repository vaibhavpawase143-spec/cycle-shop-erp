require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pool = require('./db/pool');
const { authenticateJwt } = require('./middleware/authRls');
const { enforceActiveLicense } = require('./middleware/licenseGuard');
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

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(helmet());
app.use(cors());
app.use(express.json({ limit: '15mb' }));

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

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`CyclePro local-api listening on port ${PORT}`);
  });
}

module.exports = app;
