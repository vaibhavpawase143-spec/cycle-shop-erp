const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { JWT_SECRET } = require('../utils/jwtConfig');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verifies the Bearer JWT, enforces revocation for mobile device_id tokens,
 * and attaches decoded tenant/user claims to req.user.
 */
async function authenticateJwt(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.slice(7).trim();

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  const shopId = decoded.shop_id || decoded.shopId;
  if (!shopId || !UUID_REGEX.test(shopId)) {
    return res.status(403).json({ error: 'Token missing valid shop_id claim' });
  }

  // Enforce immediate revocation for mobile JWTs carrying device_id
  const deviceId = decoded.device_id || null;
  if (deviceId) {
    if (!UUID_REGEX.test(String(deviceId))) {
      return res.status(401).json({
        error: 'This mobile device has been revoked by the Shop Owner. Please re-pair to continue.',
        code: 'DEVICE_REVOKED',
      });
    }
    try {
      const devCheck = await withShopRls(shopId, async (client) => {
        return client.query(
          `SELECT is_active, COALESCE(approval_status, 'APPROVED') AS approval_status
           FROM user_devices WHERE shop_id = $1 AND id = $2 LIMIT 1`,
          [shopId, deviceId]
        );
      });
      if (
        devCheck.rows.length === 0 ||
        devCheck.rows[0].is_active === false ||
        (devCheck.rows[0].approval_status || 'APPROVED') !== 'APPROVED'
      ) {
        return res.status(401).json({
          error: 'This mobile device has been revoked by the Shop Owner. Please re-pair to continue.',
          code: 'DEVICE_REVOKED',
        });
      }
    } catch (err) {
      console.error('authenticateJwt device revocation check error:', err);
      return res.status(503).json({ error: 'Could not verify device session status' });
    }
  }

  const userId = decoded.user_id || decoded.id || decoded.sub || null;
  const ownerId = decoded.owner_id || decoded.ownerId || null;
  let firmId = decoded.firm_id || decoded.firmId || null;

  const reqPath = String(req.originalUrl || req.url || '').split('?')[0];
  const skipFirmHeaderCheck = reqPath === '/api/firms/switch' || reqPath === '/api/auth/switch-shop';
  const headerFirmId = String(req.headers['x-firm-id'] || '').trim();
  if (!skipFirmHeaderCheck && headerFirmId && headerFirmId !== firmId) {
    if (!UUID_REGEX.test(headerFirmId)) {
      return res.status(400).json({ error: 'Invalid X-Firm-Id header' });
    }
    try {
      const firmCheck = await withShopRls(shopId, async (client) => {
        return client.query(
          `SELECT firm_id FROM shop_firm_map WHERE shop_id = $1 AND firm_id = $2 LIMIT 1`,
          [shopId, headerFirmId]
        );
      });
      if (firmCheck.rows.length === 0) {
        return res.status(403).json({ error: 'Requested firm does not belong to active shop' });
      }
      firmId = headerFirmId;
    } catch (err) {
      console.error('authenticateJwt X-Firm-Id validation error:', err);
      return res.status(503).json({ error: 'Could not verify firm scope' });
    }
  }

  req.user = {
    ...decoded,
    id: userId,
    user_id: userId,
    owner_id: ownerId,
    shop_id: shopId,
    shopId,
    firm_id: firmId,
    firmId,
    device_id: deviceId,
    role: decoded.role || 'OWNER',
    email: decoded.email || null,
  };
  return next();
}

/**
 * Executes work inside an ACID transaction with PostgreSQL RLS tenant context
 * set via SET LOCAL app.current_shop_id (using parameterized set_config(..., true)).
 *
 * @param {string} shopId - Tenant shop UUID
 * @param {(client: import('pg').PoolClient) => Promise<any>} fn - Transactional callback
 */
async function withShopRls(shopId, fn) {
  if (!shopId || !UUID_REGEX.test(shopId)) {
    throw new Error('Invalid shopId for RLS context');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // set_config(..., true) is transaction-local (equivalent to SET LOCAL app.current_shop_id)
    await client.query("SELECT set_config('app.current_shop_id', $1, true)", [shopId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  authenticateJwt,
  withShopRls,
};
