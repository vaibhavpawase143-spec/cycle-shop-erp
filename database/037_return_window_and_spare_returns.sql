-- ============================================================================
-- CyclePro India - Configurable Return Window & Spare Parts Returns
-- ============================================================================

ALTER TABLE shop_settings
    ADD COLUMN IF NOT EXISTS return_window_days SMALLINT NOT NULL DEFAULT 7;

ALTER TABLE shop_settings
    DROP CONSTRAINT IF EXISTS chk_shop_settings_return_window_days;
ALTER TABLE shop_settings
    ADD CONSTRAINT chk_shop_settings_return_window_days
    CHECK (return_window_days >= 0 AND return_window_days <= 15);

CREATE TABLE IF NOT EXISTS spare_part_returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    original_invoice_id UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    customer_mobile VARCHAR(20) NOT NULL,
    return_date DATE NOT NULL DEFAULT CURRENT_DATE,
    reason TEXT NOT NULL,
    idempotency_key VARCHAR(120) NOT NULL UNIQUE,
    override_by_owner BOOLEAN NOT NULL DEFAULT FALSE,
    override_reason TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS spare_part_return_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    return_id UUID NOT NULL REFERENCES spare_part_returns(id) ON DELETE CASCADE,
    spare_part_id UUID NOT NULL REFERENCES spare_parts(id) ON DELETE RESTRICT,
    sales_item_id UUID REFERENCES sales_items(id) ON DELETE SET NULL,
    qty INT NOT NULL CHECK (qty > 0),
    disposition VARCHAR(20) NOT NULL
        CHECK (disposition IN ('RESTOCK', 'QUARANTINE', 'DAMAGED', 'SCRAP', 'REPAIR')),
    movement_uuid VARCHAR(140) UNIQUE,
    refund_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (refund_amount >= 0)
);

CREATE INDEX IF NOT EXISTS idx_sp_returns_shop_inv
    ON spare_part_returns (shop_id, original_invoice_id, created_at DESC);

ALTER TABLE spare_part_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE spare_part_return_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_spare_part_returns ON spare_part_returns;
CREATE POLICY rls_spare_part_returns ON spare_part_returns
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_spare_part_return_items ON spare_part_return_items;
CREATE POLICY rls_spare_part_return_items ON spare_part_return_items
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
