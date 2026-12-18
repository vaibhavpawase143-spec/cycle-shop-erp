const { withShopRls } = require('./authRls');

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Enforces Read-Only mode on non-active / closed / locked Financial Years.
 * Reads `X-Financial-Year-Id` header (or `financial_year_id` in query/body).
 */
async function enforceWritableFinancialYear(req, res, next) {
  if (!WRITE_METHODS.has(req.method)) return next();
  if (!req.user?.shop_id) return next();

  const targetFyId =
    req.get('X-Financial-Year-Id') ||
    req.query?.financial_year_id ||
    req.body?.financial_year_id ||
    null;

  if (!targetFyId) return next();

  try {
    const fy = await withShopRls(req.user.shop_id, async (client) => {
      const r = await client.query(
        `SELECT id, label, code, is_active, is_closed, is_locked, soft_unlock_until
         FROM financial_years
         WHERE id = $1 AND shop_id = $2
         LIMIT 1`,
        [targetFyId, req.user.shop_id]
      );
      return r.rows[0] || null;
    });

    if (!fy) {
      return res.status(404).json({ error: 'Selected Financial Year not found' });
    }

    const softUnlocked = fy.soft_unlock_until && new Date(fy.soft_unlock_until) > new Date();
    if ((!fy.is_active || fy.is_closed || fy.is_locked) && !softUnlocked) {
      return res.status(403).json({
        error: `${fy.label} is in Read-Only mode. Switch to the active Financial Year or request Owner Soft Unlock.`,
        code: 'FY_READ_ONLY',
      });
    }

    req.financialYear = fy;
    return next();
  } catch (err) {
    return res.status(500).json({ error: 'Failed to validate Financial Year write access' });
  }
}

module.exports = { enforceWritableFinancialYear };
