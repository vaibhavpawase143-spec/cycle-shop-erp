-- ============================================================================
-- CyclePro India - Module 7 Migration (Stock & Frame No. Management)
-- ============================================================================

-- 1. Extend cycle_units
ALTER TABLE cycle_units ALTER COLUMN firm_id DROP NOT NULL;

ALTER TABLE cycle_units
    ADD COLUMN IF NOT EXISTS accessories_cost NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS condition VARCHAR(30) NOT NULL DEFAULT 'NEW',
    ADD COLUMN IF NOT EXISTS notes TEXT;

UPDATE cycle_units
SET accessories_cost = lock_bell_cost
WHERE accessories_cost = 0 AND lock_bell_cost > 0;

-- 2. Add approval_rules_json on shops if not present
ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS approval_rules_json JSONB NOT NULL DEFAULT '{"stock_adjustment_requires_owner": true}'::jsonb;

-- 3. Create stock_adjustments table
CREATE TABLE IF NOT EXISTS stock_adjustments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE CASCADE,
    adjustment_type VARCHAR(20) NOT NULL CHECK (adjustment_type IN ('DAMAGED', 'RETURNED', 'FOUND', 'CORRECTION')),
    previous_status VARCHAR(20) NOT NULL,
    new_status VARCHAR(20) NOT NULL,
    reason TEXT NOT NULL,
    adjusted_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('APPROVED', 'PENDING')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Performance Indexes
CREATE INDEX IF NOT EXISTS idx_cycle_units_available
    ON cycle_units (shop_id, variant_id)
    WHERE status = 'AVAILABLE';

CREATE INDEX IF NOT EXISTS idx_cycle_units_frame_number
    ON cycle_units (shop_id, frame_number text_pattern_ops);

CREATE INDEX IF NOT EXISTS idx_stock_adjustments_shop_created
    ON stock_adjustments (shop_id, created_at DESC);

-- 5. RLS Policy for stock_adjustments (cycle_units already has RLS)
ALTER TABLE stock_adjustments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_stock_adjustments ON stock_adjustments;
CREATE POLICY rls_stock_adjustments ON stock_adjustments
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
