const { withShopRls } = require('./authRls');
const { PLAN_TIERS } = require('../config/planTiers');

async function getShopEntitlement(shopId) {
  return withShopRls(shopId, async (client) => {
    const res = await client.query(
      `SELECT plan_code, annual_price_inr, mobile_app_enabled, spare_parts_enabled, expires_at, updated_at
       FROM shop_plan_entitlements
       WHERE shop_id = $1
       LIMIT 1`,
      [shopId]
    );
    return res.rows[0] || null;
  });
}

function requireFeatureEntitlement(featureKey) {
  return async (req, res, next) => {
    try {
      const shopId = req.user?.shop_id;
      if (!shopId) {
        return res.status(401).json({ error: 'Authentication required' });
      }

      const entitlement = await getShopEntitlement(shopId);
      if (!entitlement) {
        return next();
      }

      if (entitlement.expires_at && new Date(entitlement.expires_at).getTime() <= Date.now()) {
        return res.status(403).json({
          error: 'Annual plan expired. Please renew or upgrade your plan.',
          code: 'PLAN_UPGRADE_REQUIRED',
          current_plan: entitlement.plan_code,
          expired: true,
        });
      }

      if (!entitlement[featureKey]) {
        return res.status(403).json({
          error: `Feature requires a plan upgrade (current plan: ${entitlement.plan_code})`,
          code: 'PLAN_UPGRADE_REQUIRED',
          required_feature: featureKey,
          current_plan: entitlement.plan_code,
        });
      }

      return next();
    } catch (err) {
      return res.status(500).json({ error: 'Failed to verify plan entitlement' });
    }
  };
}

module.exports = {
  PLAN_TIERS,
  getShopEntitlement,
  requireFeatureEntitlement,
};
