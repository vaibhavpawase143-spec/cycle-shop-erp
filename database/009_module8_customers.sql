-- ============================================================================
-- CyclePro India - Module 8 Migration (Customer Management, Udhar, Advance & Merge)
-- ============================================================================

-- 1. Extend customers table
ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS customer_code VARCHAR(30),
    ADD COLUMN IF NOT EXISTS full_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS mobile VARCHAR(20),
    ADD COLUMN IF NOT EXISTS whatsapp_no VARCHAR(20),
    ADD COLUMN IF NOT EXISTS village_city VARCHAR(100),
    ADD COLUMN IF NOT EXISTS is_walkin BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS advance_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE customers
SET full_name = COALESCE(full_name, name),
    mobile = COALESCE(mobile, phone),
    whatsapp_no = COALESCE(whatsapp_no, phone),
    village_city = COALESCE(village_city, city);

-- Backfill customer_code for any existing seeded customers
WITH numbered AS (
    SELECT id, shop_id, ROW_NUMBER() OVER (PARTITION BY shop_id ORDER BY created_at ASC) AS rn
    FROM customers
    WHERE customer_code IS NULL
)
UPDATE customers c
SET customer_code = 'CUS-' || LPAD(n.rn::text, 6, '0')
FROM numbered n
WHERE c.id = n.id;

-- 2. Create warranty_records table (for Warranty History & Customer Merge)
CREATE TABLE IF NOT EXISTS warranty_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE CASCADE,
    sales_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
    warranty_months INTEGER NOT NULL DEFAULT 12,
    start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expiry_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '12 months')::date,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'CLAIMED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Create customer_merges audit table
CREATE TABLE IF NOT EXISTS customer_merges (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    primary_customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    merged_customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    merged_customer_snapshot JSONB NOT NULL,
    merged_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Indexes
CREATE INDEX IF NOT EXISTS idx_customers_shop_mobile ON customers (shop_id, mobile);
CREATE INDEX IF NOT EXISTS idx_customers_shop_full_name ON customers (shop_id, full_name);
CREATE INDEX IF NOT EXISTS idx_customers_shop_code ON customers (shop_id, customer_code);
CREATE INDEX IF NOT EXISTS idx_warranty_records_shop_cust ON warranty_records (shop_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_customer_merges_shop ON customer_merges (shop_id, created_at DESC);

-- 5. RLS Policies
ALTER TABLE warranty_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_merges ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_warranty_records ON warranty_records;
CREATE POLICY rls_warranty_records ON warranty_records
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_customer_merges ON customer_merges;
CREATE POLICY rls_customer_merges ON customer_merges
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
