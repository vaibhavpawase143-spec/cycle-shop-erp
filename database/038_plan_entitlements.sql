-- ============================================================================
-- CyclePro India - Annual Plan Tiers & Feature Entitlements
-- ============================================================================

CREATE TABLE IF NOT EXISTS shop_plan_entitlements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL UNIQUE REFERENCES shops(id) ON DELETE CASCADE,
    plan_code VARCHAR(30) NOT NULL DEFAULT 'FULL_SUITE'
        CHECK (plan_code IN ('CYCLE_ONLY', 'CYCLE_APP', 'FULL_SUITE')),
    annual_price_inr INT NOT NULL DEFAULT 9000 CHECK (annual_price_inr >= 0),
    mobile_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    spare_parts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ,
    updated_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_plan_entitlements_shop
    ON shop_plan_entitlements (shop_id, plan_code);

ALTER TABLE shop_plan_entitlements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_shop_plan_entitlements ON shop_plan_entitlements;
CREATE POLICY rls_shop_plan_entitlements ON shop_plan_entitlements
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
