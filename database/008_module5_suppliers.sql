-- ============================================================================
-- CyclePro India - Module 5 Migration (Supplier Management & Brand Mapping)
-- ============================================================================

-- 1. Extend suppliers with type, city, MSME/PAN, bank details & opening balance
ALTER TABLE suppliers
    ADD COLUMN IF NOT EXISTS supplier_type VARCHAR(30) NOT NULL DEFAULT 'DISTRIBUTOR'
        CHECK (supplier_type IN ('MANUFACTURER', 'DISTRIBUTOR', 'WHOLESALER')),
    ADD COLUMN IF NOT EXISTS city VARCHAR(100),
    ADD COLUMN IF NOT EXISTS pan VARCHAR(10),
    ADD COLUMN IF NOT EXISTS msme_udyam_no VARCHAR(30),
    ADD COLUMN IF NOT EXISTS bank_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS account_no VARCHAR(50),
    ADD COLUMN IF NOT EXISTS ifsc_code VARCHAR(15),
    ADD COLUMN IF NOT EXISTS upi_id VARCHAR(120),
    ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0;

ALTER TABLE suppliers ALTER COLUMN credit_days SET DEFAULT 45;

-- 2. Create supplier_brand_map table
CREATE TABLE IF NOT EXISTS supplier_brand_map (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    company_id UUID REFERENCES companies(id) ON DELETE CASCADE,
    brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, supplier_id, brand_id)
);

-- 3. Indexes
CREATE INDEX IF NOT EXISTS idx_suppliers_shop_name ON suppliers (shop_id, name);
CREATE INDEX IF NOT EXISTS idx_supplier_brand_map_shop_sup ON supplier_brand_map (shop_id, supplier_id);

-- 4. RLS Policy for supplier_brand_map (suppliers already has RLS)
ALTER TABLE supplier_brand_map ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_supplier_brand_map ON supplier_brand_map;
CREATE POLICY rls_supplier_brand_map ON supplier_brand_map
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
