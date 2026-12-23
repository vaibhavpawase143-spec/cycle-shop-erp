const PLAN_TIERS = Object.freeze({
  CYCLE_ONLY: Object.freeze({
    plan_code: 'CYCLE_ONLY',
    annual_price_inr: 3000,
    mobile_app_enabled: false,
    spare_parts_enabled: false,
  }),
  CYCLE_APP: Object.freeze({
    plan_code: 'CYCLE_APP',
    annual_price_inr: 4500,
    mobile_app_enabled: true,
    spare_parts_enabled: false,
  }),
  FULL_SUITE: Object.freeze({
    plan_code: 'FULL_SUITE',
    annual_price_inr: 9000,
    mobile_app_enabled: true,
    spare_parts_enabled: true,
  }),
});

function getPlanDefinition(planCode) {
  const key = String(planCode || '').trim().toUpperCase();
  return PLAN_TIERS[key] || null;
}

module.exports = {
  PLAN_TIERS,
  getPlanDefinition,
};
