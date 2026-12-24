const crypto = require('crypto');
const pool = require('../db/pool');
const { getPlanDefinition, PLAN_TIERS } = require('../config/planTiers');
const { getShopEntitlement } = require('../middleware/planEntitlementGuard');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getCurrentPlan(req, res) {
  try {
    const entitlement = await getShopEntitlement(req.user.shop_id);
    const active = entitlement || {
      ...PLAN_TIERS.FULL_SUITE,
      expires_at: null,
      is_default: true,
    };
    return res.json({
      plan: active,
      available_tiers: Object.values(PLAN_TIERS),
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to load current plan' });
  }
}

async function updateShopPlan(req, res) {
  const shopId = req.params.id;
  if (!UUID_REGEX.test(String(shopId || ''))) {
    return res.status(400).json({ error: 'Invalid shop id' });
  }

  const def = getPlanDefinition(req.body?.plan_code);
  if (!def) {
    return res.status(400).json({ error: 'plan_code must be CYCLE_ONLY, CYCLE_APP, or FULL_SUITE' });
  }

  const expiresAt = req.body?.expires_at || new Date(Date.now() + 365 * 86400000).toISOString();
  const superAdminId = req.superAdmin?.super_admin_id || req.superAdmin?.id || null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const shopRes = await client.query(`SELECT id, name, code FROM shops WHERE id = $1 LIMIT 1`, [shopId]);
    if (shopRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Shop not found' });
    }
    const shop = shopRes.rows[0];

    await client.query(`SELECT set_config('app.current_shop_id', $1, true)`, [shopId]);
    const upRes = await client.query(
      `INSERT INTO shop_plan_entitlements (
         id, shop_id, plan_code, annual_price_inr, mobile_app_enabled, spare_parts_enabled, expires_at, updated_by, updated_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
       ON CONFLICT (shop_id)
       DO UPDATE SET
         plan_code = EXCLUDED.plan_code,
         annual_price_inr = EXCLUDED.annual_price_inr,
         mobile_app_enabled = EXCLUDED.mobile_app_enabled,
         spare_parts_enabled = EXCLUDED.spare_parts_enabled,
         expires_at = EXCLUDED.expires_at,
         updated_by = EXCLUDED.updated_by,
         updated_at = NOW()
       RETURNING *`,
      [
        crypto.randomUUID(),
        shopId,
        def.plan_code,
        def.annual_price_inr,
        def.mobile_app_enabled,
        def.spare_parts_enabled,
        expiresAt,
        superAdminId,
      ]
    );

    await client.query(
      `INSERT INTO super_admin_audit_logs (
         id, super_admin_id, action_type, target_shop_id, details_json
       ) VALUES ($1,$2,'UPDATE_SHOP_PLAN',$3,$4::jsonb)`,
      [
        crypto.randomUUID(),
        superAdminId,
        shopId,
        JSON.stringify({
          target_shop_name: shop.name,
          target_shop_code: shop.code,
          plan_code: def.plan_code,
          annual_price_inr: def.annual_price_inr,
          expires_at: expiresAt,
        }),
      ]
    );

    await client.query('COMMIT');
    return res.json({ entitlement: upRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    return res.status(500).json({ error: 'Failed to update shop plan' });
  } finally {
    client.release();
  }
}

module.exports = {
  getCurrentPlan,
  updateShopPlan,
};
