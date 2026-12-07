require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db/pool');
const authRoutes = require('./routes/auth.routes');
const firmsRoutes = require('./routes/firms.routes');
const staffRoutes = require('./routes/staff.routes');
const mastersRoutes = require('./routes/masters.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const suppliersRoutes = require('./routes/suppliers.routes');
const purchasesRoutes = require('./routes/purchases.routes');
const salesRoutes = require('./routes/sales.routes');
const ledgerRoutes = require('./routes/ledger.routes');
const gstRoutes = require('./routes/gst.routes');
const settingsRoutes = require('./routes/settings.routes');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json({ limit: '15mb' }));

app.use('/api/auth', authRoutes);
app.use('/api/firms', firmsRoutes);
app.use('/api/staff', staffRoutes);
app.use('/api/masters', mastersRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/suppliers', suppliersRoutes);
app.use('/api/purchases', purchasesRoutes);
app.use('/api/sales', salesRoutes);
app.use('/api/ledger', ledgerRoutes);
app.use('/api/gst', gstRoutes);
app.use('/api/settings', settingsRoutes);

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
