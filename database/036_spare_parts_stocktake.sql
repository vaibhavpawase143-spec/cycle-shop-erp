-- ============================================================================
-- CyclePro India - Spare Parts Stocktake & Owner Variance Approval
-- ============================================================================

CREATE TABLE IF NOT EXISTS spare_part_stocktakes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    status VARCHAR(25) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spare_part_stocktake_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    stocktake_id UUID NOT NULL REFERENCES spare_part_stocktakes(id) ON DELETE CASCADE,
    spare_part_id UUID NOT NULL REFERENCES spare_parts(id) ON DELETE CASCADE,
    system_qty INT NOT NULL,
    first_count_qty INT NOT NULL CHECK (first_count_qty >= 0),
    recount_qty INT CHECK (recount_qty IS NULL OR recount_qty >= 0),
    variance_qty INT NOT NULL,
    reason TEXT,
    movement_uuid VARCHAR(140) UNIQUE,
    UNIQUE (stocktake_id, spare_part_id)
);

CREATE INDEX IF NOT EXISTS idx_sp_stocktakes_shop_status
    ON spare_part_stocktakes (shop_id, status, created_at DESC);

ALTER TABLE spare_part_stocktakes ENABLE ROW LEVEL SECURITY;
ALTER TABLE spare_part_stocktake_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_spare_part_stocktakes ON spare_part_stocktakes;
CREATE POLICY rls_spare_part_stocktakes ON spare_part_stocktakes
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_spare_part_stocktake_items ON spare_part_stocktake_items;
CREATE POLICY rls_spare_part_stocktake_items ON spare_part_stocktake_items
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
