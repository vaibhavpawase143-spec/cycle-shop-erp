-- ============================================================================
-- CyclePro India - Spare Parts Suppliers Scope & GRN Stock-In
-- ============================================================================

ALTER TABLE suppliers
    ADD COLUMN IF NOT EXISTS supply_scope TEXT NOT NULL DEFAULT 'CYCLE';

ALTER TABLE suppliers
    DROP CONSTRAINT IF EXISTS chk_suppliers_supply_scope;
ALTER TABLE suppliers
    ADD CONSTRAINT chk_suppliers_supply_scope
    CHECK (supply_scope IN ('CYCLE', 'SPARE_PARTS', 'BOTH'));

CREATE INDEX IF NOT EXISTS idx_suppliers_shop_supply_scope
    ON suppliers (shop_id, supply_scope, is_active);

CREATE TABLE IF NOT EXISTS spare_part_grns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    grn_no VARCHAR(80) NOT NULL,
    invoice_number VARCHAR(100) NOT NULL,
    invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
    received_date DATE NOT NULL DEFAULT CURRENT_DATE,
    gst_mode VARCHAR(20) NOT NULL DEFAULT 'REGULAR'
        CHECK (gst_mode IN ('REGULAR', 'COMPOSITION', 'NON_GST')),
    subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
    gst_total NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (gst_total >= 0),
    freight_total NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (freight_total >= 0),
    total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
    paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
    payment_status VARCHAR(20) NOT NULL DEFAULT 'UNPAID'
        CHECK (payment_status IN ('UNPAID', 'PARTIAL', 'PAID')),
    status VARCHAR(20) NOT NULL DEFAULT 'POSTED'
        CHECK (status IN ('POSTED', 'CANCELLED')),
    idempotency_key VARCHAR(120) NOT NULL,
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, idempotency_key),
    UNIQUE (shop_id, grn_no)
);

CREATE TABLE IF NOT EXISTS spare_part_grn_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    grn_id UUID NOT NULL REFERENCES spare_part_grns(id) ON DELETE CASCADE,
    spare_part_id UUID NOT NULL REFERENCES spare_parts(id) ON DELETE RESTRICT,
    unit_code VARCHAR(10) NOT NULL DEFAULT 'PC' CHECK (unit_code IN ('PC', 'PR')),
    qty INT NOT NULL CHECK (qty > 0),
    free_qty INT NOT NULL DEFAULT 0 CHECK (free_qty >= 0),
    purchase_price NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0),
    gst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (gst_amount >= 0),
    line_total NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (line_total >= 0),
    hsn_code VARCHAR(20),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sp_grns_shop_date
    ON spare_part_grns (shop_id, received_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sp_grn_items_grn
    ON spare_part_grn_items (shop_id, grn_id);

ALTER TABLE spare_part_grns ENABLE ROW LEVEL SECURITY;
ALTER TABLE spare_part_grn_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_spare_part_grns ON spare_part_grns;
CREATE POLICY rls_spare_part_grns ON spare_part_grns
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_spare_part_grn_items ON spare_part_grn_items;
CREATE POLICY rls_spare_part_grn_items ON spare_part_grn_items
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
