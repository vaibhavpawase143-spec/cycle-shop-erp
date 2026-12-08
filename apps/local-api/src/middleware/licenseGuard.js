const { withShopRls } = require('./authRls');

/**
 * Blocks mutating business requests (POST, PUT, PATCH, DELETE) with HTTP 402
 * when the shop's license is expired or suspended (Read-Only Mode).
 * GET/HEAD/OPTIONS remain allowed so owners can still view data, run reports, and export.
 */
async function enforceActiveLicense(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  const shopId = req.user?.shop_id || req.user?.shopId;
  if (!shopId) {
    return next();
  }

  try {
    const lic = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT status, COALESCE(expiry_date, trial_ends_at) AS effective_expiry
         FROM licenses
         WHERE shop_id = $1
         LIMIT 1`,
        [shopId]
      );
      return r.rows[0] || null;
    });

    if (!lic) {
      return next();
    }

    const isExpiredByDate =
      lic.effective_expiry && new Date(lic.effective_expiry).getTime() < Date.now();
    const isExpiredByStatus = ['EXPIRED', 'EXPIRED_READ_ONLY', 'SUSPENDED'].includes(lic.status);

    if (isExpiredByDate || isExpiredByStatus) {
      return res.status(402).json({
        error: 'License expired — Software is in Read-Only Mode. Please activate a license key to make changes.',
        code: 'LICENSE_EXPIRED_READ_ONLY',
      });
    }

    return next();
  } catch (err) {
    console.error('enforceActiveLicense error:', err);
    return next();
  }
}

module.exports = { enforceActiveLicense };
