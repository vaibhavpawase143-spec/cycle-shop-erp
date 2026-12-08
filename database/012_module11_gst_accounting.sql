-- ============================================================================
-- CyclePro India - Module 11 Migration (GST & Accounting)
-- Multi-Tenant (RLS via app.current_shop_id), Offline-First,
-- Indian Financial Year (1 April - 31 March), GSTR-1 / 3B / 2B & E-Invoice Ready
-- Scope: Complete Bicycles & E-Cycles ONLY (unit_uqc = 'PCS')
-- ============================================================================

-- 1. HSN-wise GST Rate Master
CREATE TABLE IF NOT EXISTS gst_rates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    hsn_code VARCHAR(12) NOT NULL,
    rate_name VARCHAR(80) NOT NULL,
    description TEXT,
    cgst_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    sgst_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    igst_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED')),
    UNIQUE (shop_id, hsn_code, igst_percent)
);

-- Auto-seed standard Indian Bicycle & E-Cycle HSN rates for existing shops
INSERT INTO gst_rates (shop_id, hsn_code, rate_name, description, cgst_percent, sgst_percent, igst_percent, is_active, sync_status)
SELECT s.id, r.hsn_code, r.rate_name, r.description, r.cgst, r.sgst, r.igst, TRUE, 'SYNCED'
FROM shops s
CROSS JOIN (
    VALUES
        ('87120010', 'GST 12% (Bicycles)', 'Complete Bicycles & Non-Motorized Cycles (PCS)', 6.00, 6.00, 12.00),
        ('87120010', 'GST 5% (Bicycles)', 'Concessional Bicycle GST Slab (PCS)', 2.50, 2.50, 5.00),
        ('87116010', 'GST 5% (E-Cycles)', 'Electric Cycles / Pedal-Assist E-Bikes (PCS)', 2.50, 2.50, 5.00),
        ('87116010', 'GST 12% (E-Cycles)', 'High-Output E-Cycles Slab (PCS)', 6.00, 6.00, 12.00),
        ('87120090', 'GST 18% (Speciality)', 'Speciality / Performance Cycles (PCS)', 9.00, 9.00, 18.00),
        ('87120010', 'Exempt 0%', 'Zero-rated / Exempt Supply', 0.00, 0.00, 0.00)
) AS r(hsn_code, rate_name, description, cgst, sgst, igst)
ON CONFLICT (shop_id, hsn_code, igst_percent) DO NOTHING;

-- 2. GSTR-2B ITC Purchase Reconciliation Tracker
CREATE TABLE IF NOT EXISTS gstr2b_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    financial_year VARCHAR(15) NOT NULL,
    return_period VARCHAR(10) NOT NULL, -- MM-YYYY
    purchase_id UUID REFERENCES purchases(id) ON DELETE SET NULL,
    supplier_gstin VARCHAR(15) NOT NULL,
    supplier_name VARCHAR(200),
    invoice_no VARCHAR(100) NOT NULL,
    invoice_date DATE NOT NULL,
    portal_taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    portal_igst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    portal_cgst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    portal_sgst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    books_taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    books_igst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    books_cgst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    books_sgst NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    match_status VARCHAR(30) NOT NULL DEFAULT 'PENDING'
        CHECK (match_status IN ('MATCHED', 'MISMATCHED', 'MISSING_IN_BOOKS', 'MISSING_IN_2B', 'PENDING')),
    itc_eligibility VARCHAR(20) NOT NULL DEFAULT 'ELIGIBLE'
        CHECK (itc_eligibility IN ('ELIGIBLE', 'INELIGIBLE', 'HOLD')),
    remarks TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

-- 3. Future-Ready E-Invoice & E-Way Bill columns on sales_invoices
ALTER TABLE sales_invoices
    ADD COLUMN IF NOT EXISTS irn VARCHAR(120),
    ADD COLUMN IF NOT EXISTS ack_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS ack_date TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS signed_qr_code TEXT,
    ADD COLUMN IF NOT EXISTS eway_bill_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS eway_valid_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS einvoice_status VARCHAR(30) NOT NULL DEFAULT 'NOT_APPLICABLE';

ALTER TABLE sales_invoices
    DROP CONSTRAINT IF EXISTS chk_sales_invoices_einvoice_status;
ALTER TABLE sales_invoices
    ADD CONSTRAINT chk_sales_invoices_einvoice_status
    CHECK (einvoice_status IN ('NOT_APPLICABLE', 'PENDING', 'GENERATED', 'CANCELLED', 'FAILED'));

-- 4. Performance Indexes (all starting with shop_id)
CREATE INDEX IF NOT EXISTS idx_gst_rates_shop_hsn
    ON gst_rates (shop_id, hsn_code, is_active);

CREATE INDEX IF NOT EXISTS idx_gstr2b_shop_fy_period
    ON gstr2b_reconciliations (shop_id, financial_year, return_period);

CREATE INDEX IF NOT EXISTS idx_gstr2b_shop_status
    ON gstr2b_reconciliations (shop_id, match_status);

CREATE INDEX IF NOT EXISTS idx_gstr2b_shop_gstin_inv
    ON gstr2b_reconciliations (shop_id, supplier_gstin, invoice_no);

-- 5. Row-Level Security (RLS) on Module 11 tables
ALTER TABLE gst_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE gstr2b_reconciliations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_gst_rates ON gst_rates;
CREATE POLICY rls_gst_rates ON gst_rates
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_gstr2b_reconciliations ON gstr2b_reconciliations;
CREATE POLICY rls_gstr2b_reconciliations ON gstr2b_reconciliations
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
