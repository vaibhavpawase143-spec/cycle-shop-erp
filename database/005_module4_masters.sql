-- ============================================================================
-- CyclePro India - Module 4 Migration (Master Management: Complete Bicycles & E-Cycles ONLY)
-- ============================================================================

-- 1. Add soft-delete & timestamps to categories, companies, brands
ALTER TABLE categories
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE companies
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE brands
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 2. Extend cycle_models with company_id, gst_rate, warranty_months, and specs
ALTER TABLE cycle_models
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES companies(id) ON DELETE RESTRICT,
    ADD COLUMN IF NOT EXISTS is_electric BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 5.00,
    ADD COLUMN IF NOT EXISTS warranty_months INTEGER NOT NULL DEFAULT 12,
    ADD COLUMN IF NOT EXISTS gear_spec VARCHAR(80),
    ADD COLUMN IF NOT EXISTS brake_spec VARCHAR(80),
    ADD COLUMN IF NOT EXISTS frame_material VARCHAR(80),
    ADD COLUMN IF NOT EXISTS suspension_spec VARCHAR(80),
    ADD COLUMN IF NOT EXISTS wheel_type VARCHAR(80),
    ADD COLUMN IF NOT EXISTS cycle_type VARCHAR(80),
    ADD COLUMN IF NOT EXISTS usage_type VARCHAR(80),
    ADD COLUMN IF NOT EXISTS age_group VARCHAR(80),
    ADD COLUMN IF NOT EXISTS target_audience VARCHAR(80),
    ADD COLUMN IF NOT EXISTS condition_type VARCHAR(80) DEFAULT 'New',
    ADD COLUMN IF NOT EXISTS specs_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Backfill company_id and is_electric on existing cycle_models
UPDATE cycle_models cm
SET company_id = b.company_id,
    is_electric = cm.is_e_cycle
FROM brands b
WHERE cm.brand_id = b.id AND cm.company_id IS NULL;

-- 3. Extend cycle_variants with size, sku_code, default_selling_price, min_stock_alert
ALTER TABLE cycle_variants
    ADD COLUMN IF NOT EXISTS size VARCHAR(50),
    ADD COLUMN IF NOT EXISTS sku_code VARCHAR(100),
    ADD COLUMN IF NOT EXISTS default_selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS min_stock_alert INTEGER NOT NULL DEFAULT 2;

UPDATE cycle_variants
SET size = COALESCE(size, wheel_size),
    sku_code = COALESCE(sku_code, sku),
    default_selling_price = CASE WHEN default_selling_price = 0 THEN mrp ELSE default_selling_price END;

-- 4. Master Attributes table
CREATE TABLE IF NOT EXISTS master_attributes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    attribute_type VARCHAR(40) NOT NULL CHECK (
        attribute_type IN (
            'GEAR', 'BRAKE', 'FRAME_MATERIAL', 'SUSPENSION', 'WHEEL_TYPE',
            'CYCLE_TYPE', 'USAGE', 'AGE_GROUP', 'TARGET_AUDIENCE', 'CONDITION'
        )
    ),
    value VARCHAR(100) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, attribute_type, value)
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_categories_shop_active ON categories (shop_id, is_active);
CREATE INDEX IF NOT EXISTS idx_companies_shop_active ON companies (shop_id, is_active);
CREATE INDEX IF NOT EXISTS idx_brands_shop_company ON brands (shop_id, company_id, is_active);
CREATE INDEX IF NOT EXISTS idx_cycle_models_shop_brand ON cycle_models (shop_id, brand_id, is_active);
CREATE INDEX IF NOT EXISTS idx_cycle_variants_shop_model ON cycle_variants (shop_id, model_id, is_active);
CREATE INDEX IF NOT EXISTS idx_master_attributes_shop_type ON master_attributes (shop_id, attribute_type, is_active);

-- RLS for master_attributes
ALTER TABLE master_attributes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_master_attributes ON master_attributes;
CREATE POLICY rls_master_attributes ON master_attributes
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

-- 5. Seed standard Indian cycle industry default attributes for all existing shops
INSERT INTO master_attributes (shop_id, attribute_type, value, is_default, is_active, sync_status)
SELECT s.id, attr.attribute_type, attr.value, TRUE, TRUE, 'SYNCED'
FROM shops s
CROSS JOIN (
    VALUES
        ('GEAR', 'Single Speed'),
        ('GEAR', '7-Speed'),
        ('GEAR', '21-Speed'),
        ('GEAR', '24-Speed'),
        ('BRAKE', 'Disc Brake'),
        ('BRAKE', 'Dual Disc Brake'),
        ('BRAKE', 'V-Brake'),
        ('BRAKE', 'Caliper Brake'),
        ('FRAME_MATERIAL', 'Steel'),
        ('FRAME_MATERIAL', 'Alloy'),
        ('FRAME_MATERIAL', 'Carbon'),
        ('SUSPENSION', 'Rigid'),
        ('SUSPENSION', 'Front Suspension'),
        ('SUSPENSION', 'Dual Suspension'),
        ('WHEEL_TYPE', '20T'),
        ('WHEEL_TYPE', '24T'),
        ('WHEEL_TYPE', '26T'),
        ('WHEEL_TYPE', '27.5T'),
        ('WHEEL_TYPE', '29T'),
        ('WHEEL_TYPE', '700C'),
        ('CYCLE_TYPE', 'Standard Bicycle'),
        ('CYCLE_TYPE', 'Electric Cycle (E-Cycle)'),
        ('USAGE', 'City / Commute'),
        ('USAGE', 'Trail / Off-Road'),
        ('USAGE', 'Fitness / Road'),
        ('AGE_GROUP', 'Kids'),
        ('AGE_GROUP', 'Junior'),
        ('AGE_GROUP', 'Adult'),
        ('TARGET_AUDIENCE', 'Men'),
        ('TARGET_AUDIENCE', 'Women'),
        ('TARGET_AUDIENCE', 'Unisex'),
        ('TARGET_AUDIENCE', 'Kids'),
        ('CONDITION', 'New'),
        ('CONDITION', 'Demo / Display')
) AS attr(attribute_type, value)
ON CONFLICT (shop_id, attribute_type, value) DO NOTHING;
