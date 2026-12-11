const jwt = require('jsonwebtoken');
const pool = require('../db/pool');
const { JWT_SECRET } = require('../utils/jwtConfig');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verifies the Bearer JWT and attaches decoded tenant/user claims to req.user.
 */
function authenticateJwt(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing or invalid Authorization header' });
  }

  const token = authHeader.slice(7).trim();

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const shopId = decoded.shop_id || decoded.shopId;
    if (!shopId || !UUID_REGEX.test(shopId)) {
      return res.status(403).json({ error: 'Token missing valid shop_id claim' });
    }
    const userId = decoded.user_id || decoded.id || decoded.sub || null;
    const ownerId = decoded.owner_id || decoded.ownerId || null;
    const firmId = decoded.firm_id || decoded.firmId || null;
    req.user = {
      ...decoded,
      id: userId,
      user_id: userId,
      owner_id: ownerId,
      shop_id: shopId,
      shopId,
      firm_id: firmId,
      role: decoded.role || 'OWNER',
      email: decoded.email || null,
    };
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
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
