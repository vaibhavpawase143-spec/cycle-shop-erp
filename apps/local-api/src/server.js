require('dotenv').config();
const express = require('express');
const cors = require('cors');
const pool = require('./db/pool');
const authRoutes = require('./routes/auth.routes');

const app = express();
const PORT = Number(process.env.PORT) || 5000;

app.use(cors());
app.use(express.json());

app.use('/api/auth', authRoutes);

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
