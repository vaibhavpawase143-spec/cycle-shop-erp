-- ============================================================================
-- CyclePro India - Spare Parts Units (PC / PR Split) & Cost Privacy
-- ============================================================================

CREATE TABLE IF NOT EXISTS spare_parts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    sku VARCHAR(80) NOT NULL,
    name VARCHAR(200) NOT NULL,
    alias VARCHAR(200),
    unit_code VARCHAR(10) NOT NULL DEFAULT 'PC' CHECK (unit_code IN ('PC', 'PR')),
    pack_qty SMALLINT NOT NULL DEFAULT 1 CHECK (pack_qty IN (1, 2)),
    allow_pair_split BOOLEAN NOT NULL DEFAULT FALSE,
    pair_split_mode TEXT NOT NULL DEFAULT 'HALF_RATE',
    track_serial BOOLEAN NOT NULL DEFAULT FALSE,
    has_warranty BOOLEAN NOT NULL DEFAULT FALSE,
    warranty_months INT NOT NULL DEFAULT 0 CHECK (warranty_months >= 0),
    purchase_price NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
    selling_price NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
    stock_qty INT NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, sku)
);

CREATE TABLE IF NOT EXISTS spare_part_movements (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    movement_uuid VARCHAR(120) NOT NULL UNIQUE,
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    spare_part_id UUID NOT NULL REFERENCES spare_parts(id) ON DELETE CASCADE,
    delta_qty INT NOT NULL,
    movement_type VARCHAR(40) NOT NULL,
    reason TEXT,
    actor_role VARCHAR(30) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_spare_parts_shop_active
    ON spare_parts (shop_id, active, name);

CREATE INDEX IF NOT EXISTS idx_spare_part_movements_part
    ON spare_part_movements (shop_id, spare_part_id, created_at DESC);

ALTER TABLE spare_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE spare_part_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_spare_parts ON spare_parts;
CREATE POLICY rls_spare_parts ON spare_parts
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_spare_part_movements ON spare_part_movements;
CREATE POLICY rls_spare_part_movements ON spare_part_movements
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
