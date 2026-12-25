-- ============================================================================
-- CyclePro India - Spare Parts Catalogue Fields (Category, HSN, GST, MRP, Reorder)
-- ============================================================================

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS category VARCHAR(100);

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20);

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0;

ALTER TABLE spare_parts
    DROP CONSTRAINT IF EXISTS chk_spare_parts_gst_rate;
ALTER TABLE spare_parts
    ADD CONSTRAINT chk_spare_parts_gst_rate CHECK (gst_rate >= 0);

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS mrp NUMERIC(14, 2) NOT NULL DEFAULT 0;

ALTER TABLE spare_parts
    DROP CONSTRAINT IF EXISTS chk_spare_parts_mrp;
ALTER TABLE spare_parts
    ADD CONSTRAINT chk_spare_parts_mrp CHECK (mrp >= 0);

ALTER TABLE spare_parts
    ADD COLUMN IF NOT EXISTS reorder_level INT NOT NULL DEFAULT 0;

ALTER TABLE spare_parts
    DROP CONSTRAINT IF EXISTS chk_spare_parts_reorder_level;
ALTER TABLE spare_parts
    ADD CONSTRAINT chk_spare_parts_reorder_level CHECK (reorder_level >= 0);

ALTER TABLE import_batches
    DROP CONSTRAINT IF EXISTS import_batches_module_check;
ALTER TABLE import_batches
    ADD CONSTRAINT import_batches_module_check
    CHECK (module IN ('SUPPLIERS', 'MASTERS', 'STOCK', 'CUSTOMERS', 'SPARE_PARTS'));
