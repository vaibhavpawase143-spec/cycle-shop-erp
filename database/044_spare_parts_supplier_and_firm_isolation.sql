-- ============================================================================
-- CyclePro India - Spare Parts Supplier, HSN/GST, Cross-Sync & Firm Isolation
-- Idempotent migration (044) — leaves 040_spare_parts_st_unit_codes.sql intact
-- ============================================================================

-- 1. Ensure supplier_id, firm_id, hsn_code, gst_rate on spare_parts
ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL;

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL;

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20);

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_spare_parts_shop_supplier
    ON spare_parts (shop_id, supplier_id);

CREATE INDEX IF NOT EXISTS idx_spare_parts_shop_firm
    ON spare_parts (shop_id, firm_id);

-- 2. Add source_reference and firm_id on spare_part_movements
ALTER TABLE spare_part_movements
    ADD COLUMN IF NOT EXISTS source_reference VARCHAR(160);

ALTER TABLE spare_part_movements
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sp_movements_source_ref
    ON spare_part_movements (shop_id, source_reference);

-- 3. Add firm_id on spare_part_grns, spare_part_stocktakes, spare_part_returns, suppliers
ALTER TABLE spare_part_grns
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL;

ALTER TABLE spare_part_stocktakes
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL;

ALTER TABLE spare_part_returns
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL;

ALTER TABLE suppliers
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_suppliers_shop_firm
    ON suppliers (shop_id, firm_id);

CREATE INDEX IF NOT EXISTS idx_sp_grns_shop_firm
    ON spare_part_grns (shop_id, firm_id);

-- 4. Backfill NULL firm_id rows to each shop's default mapped firm (preserves existing Firm A ownership)
UPDATE suppliers s
SET firm_id = sfm.firm_id
FROM (
    SELECT DISTINCT ON (shop_id) shop_id, firm_id
    FROM shop_firm_map
    ORDER BY shop_id, is_default DESC, firm_id ASC
) sfm
WHERE s.shop_id = sfm.shop_id AND s.firm_id IS NULL;

UPDATE spare_parts sp
SET firm_id = sfm.firm_id
FROM (
    SELECT DISTINCT ON (shop_id) shop_id, firm_id
    FROM shop_firm_map
    ORDER BY shop_id, is_default DESC, firm_id ASC
) sfm
WHERE sp.shop_id = sfm.shop_id AND sp.firm_id IS NULL;

UPDATE spare_part_grns g
SET firm_id = sfm.firm_id
FROM (
    SELECT DISTINCT ON (shop_id) shop_id, firm_id
    FROM shop_firm_map
    ORDER BY shop_id, is_default DESC, firm_id ASC
) sfm
WHERE g.shop_id = sfm.shop_id AND g.firm_id IS NULL;

UPDATE spare_part_movements m
SET firm_id = sfm.firm_id
FROM (
    SELECT DISTINCT ON (shop_id) shop_id, firm_id
    FROM shop_firm_map
    ORDER BY shop_id, is_default DESC, firm_id ASC
) sfm
WHERE m.shop_id = sfm.shop_id AND m.firm_id IS NULL;

UPDATE spare_part_stocktakes st
SET firm_id = sfm.firm_id
FROM (
    SELECT DISTINCT ON (shop_id) shop_id, firm_id
    FROM shop_firm_map
    ORDER BY shop_id, is_default DESC, firm_id ASC
) sfm
WHERE st.shop_id = sfm.shop_id AND st.firm_id IS NULL;

UPDATE spare_part_returns r
SET firm_id = sfm.firm_id
FROM (
    SELECT DISTINCT ON (shop_id) shop_id, firm_id
    FROM shop_firm_map
    ORDER BY shop_id, is_default DESC, firm_id ASC
) sfm
WHERE r.shop_id = sfm.shop_id AND r.firm_id IS NULL;

-- 5. Make GSTIN optional on suppliers (drop any NOT NULL constraint safely)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'suppliers' AND column_name = 'gstin'
          AND is_nullable = 'NO'
    ) THEN
        ALTER TABLE suppliers ALTER COLUMN gstin DROP NOT NULL;
    END IF;
END $$;
