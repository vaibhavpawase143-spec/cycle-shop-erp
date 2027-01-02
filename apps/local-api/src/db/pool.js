const { Pool } = require('pg');

const basePoolOptions = {
  max: 20,
  idleTimeoutMillis: 15000,
  connectionTimeoutMillis: 10000,
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
};

const poolConfig = process.env.DATABASE_URL
  ? {
      connectionString: process.env.DATABASE_URL,
      ...basePoolOptions,
    }
  : {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME || 'cycle_shop_erp',
      user: process.env.DB_USER || 'postgres',
      password: process.env.DB_PASSWORD !== undefined ? process.env.DB_PASSWORD : 'postgres',
      ...basePoolOptions,
    };

const pool = new Pool(poolConfig);

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL pool error (idle client discarded):', {
    code: err?.code || null,
    message: err?.message || String(err),
  });
});

module.exports = pool;
