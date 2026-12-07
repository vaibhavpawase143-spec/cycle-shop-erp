-- ============================================================================
-- CyclePro India - Module 5 Migration (Supplier Management)
-- Multi-Tenant (RLS via app.current_shop_id), Multi-State Branches,
-- Offline-First Sync, Trigram Search & Audit Trail
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Extend suppliers table with Module 5 fields
ALTER TABLE suppliers
    ADD COLUMN IF NOT EXISTS supplier_name VARCHAR(200),
    ADD COLUMN IF NOT EXISTS supplier_type VARCHAR(40) NOT NULL DEFAULT 'Distributor',
    ADD COLUMN IF NOT EXISTS contact_person VARCHAR(150),
    ADD COLUMN IF NOT EXISTS mobile VARCHAR(20),
    ADD COLUMN IF NOT EXISTS whatsapp VARCHAR(20),
    ADD COLUMN IF NOT EXISTS pincode VARCHAR(10),
    ADD COLUMN IF NOT EXISTS pan VARCHAR(10),
    ADD COLUMN IF NOT EXISTS msme_udyam_no VARCHAR(30),
    ADD COLUMN IF NOT EXISTS bank_details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS balance_type VARCHAR(20) NOT NULL DEFAULT 'PAYABLE'
        CHECK (balance_type IN ('PAYABLE', 'ADVANCE')),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

-- Backfill existing supplier rows so NOT NULL constraints succeed safely
UPDATE suppliers
SET supplier_name = COALESCE(NULLIF(TRIM(supplier_name), ''), name),
    mobile = COALESCE(mobile, phone),
    state = COALESCE(NULLIF(TRIM(state), ''), 'Maharashtra')
WHERE supplier_name IS NULL
   OR TRIM(supplier_name) = ''
   OR mobile IS NULL
   OR state IS NULL
   OR TRIM(state) = '';

ALTER TABLE suppliers
    ALTER COLUMN supplier_name SET NOT NULL,
    ALTER COLUMN state SET NOT NULL;

-- Ensure supplier_type constraint allows standard vendor types
ALTER TABLE suppliers
    DROP CONSTRAINT IF EXISTS chk_suppliers_type;
ALTER TABLE suppliers
    ADD CONSTRAINT chk_suppliers_type
    CHECK (supplier_type IN ('Manufacturer', 'Distributor', 'Wholesaler', 'Importer', 'Other'));

-- 2. Supplier <-> Company <-> Brand mapping table
CREATE TABLE IF NOT EXISTS supplier_brand_map (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    brand_id UUID NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED')),
    UNIQUE (shop_id, supplier_id, company_id, brand_id)
);

-- 3. Composite & pg_trgm GIN Performance Indexes
CREATE INDEX IF NOT EXISTS idx_suppliers_shop_active_name
    ON suppliers (shop_id, is_active, supplier_name ASC, id ASC);

CREATE INDEX IF NOT EXISTS idx_suppliers_shop_state
    ON suppliers (shop_id, state, is_active);

CREATE INDEX IF NOT EXISTS idx_suppliers_shop_type
    ON suppliers (shop_id, supplier_type, is_active);

CREATE INDEX IF NOT EXISTS idx_suppliers_shop_parent
    ON suppliers (shop_id, parent_supplier_id);

CREATE INDEX IF NOT EXISTS idx_suppliers_shop_gstin
    ON suppliers (shop_id, gstin)
    WHERE gstin IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_suppliers_name_trgm
    ON suppliers USING GIN (supplier_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_suppliers_mobile_trgm
    ON suppliers USING GIN (mobile gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_suppliers_gstin_trgm
    ON suppliers USING GIN (gstin gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_supplier_brand_map_shop_supplier
    ON supplier_brand_map (shop_id, supplier_id, is_active);

CREATE INDEX IF NOT EXISTS idx_supplier_brand_map_shop_brand
    ON supplier_brand_map (shop_id, company_id, brand_id, is_active);

-- 4. Row-Level Security (RLS)
ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_brand_map ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_suppliers ON suppliers;
CREATE POLICY rls_suppliers ON suppliers
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_supplier_brand_map ON supplier_brand_map;
CREATE POLICY rls_supplier_brand_map ON supplier_brand_map
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
