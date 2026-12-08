-- ============================================================================
-- CyclePro India - Module 9 Migration (Sales & Billing, POS, Quotations,
-- Returns/Exchanges, Warranty Records & Invoice Templates)
-- Multi-Tenant (RLS via app.current_shop_id), Offline-First, Concurrency-Safe
-- Scope: Complete Bicycles & E-Cycles ONLY (unit_uqc = 'PCS')
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- 1. Ensure shops has approval_rules_json & customers has Module 8/9 fields
ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS approval_rules_json JSONB NOT NULL DEFAULT '{"stock_adjustment_requires_owner": true, "max_staff_discount_percent": 10}'::jsonb;

ALTER TABLE customers
    ADD COLUMN IF NOT EXISTS customer_code VARCHAR(30),
    ADD COLUMN IF NOT EXISTS full_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS mobile VARCHAR(20),
    ADD COLUMN IF NOT EXISTS whatsapp_no VARCHAR(20),
    ADD COLUMN IF NOT EXISTS village_city VARCHAR(100),
    ADD COLUMN IF NOT EXISTS is_walkin BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS advance_balance NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS notes TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE customers
SET full_name = COALESCE(full_name, name),
    mobile = COALESCE(mobile, phone),
    whatsapp_no = COALESCE(whatsapp_no, phone),
    village_city = COALESCE(village_city, city)
WHERE full_name IS NULL OR mobile IS NULL;

-- 2. Extend sales_invoices
ALTER TABLE sales_invoices
    ALTER COLUMN invoice_date TYPE TIMESTAMPTZ USING invoice_date::timestamptz,
    ALTER COLUMN invoice_date SET DEFAULT NOW(),
    ALTER COLUMN subtotal TYPE NUMERIC(14, 2),
    ALTER COLUMN cgst_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN sgst_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN igst_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN discount_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN total_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN paid_amount TYPE NUMERIC(14, 2);

ALTER TABLE sales_invoices
    ADD COLUMN IF NOT EXISTS invoice_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS invoice_type VARCHAR(20) NOT NULL DEFAULT 'RETAIL',
    ADD COLUMN IF NOT EXISTS billing_mode VARCHAR(20) NOT NULL DEFAULT 'GST',
    ADD COLUMN IF NOT EXISTS discount_type VARCHAR(20) NOT NULL DEFAULT 'FLAT',
    ADD COLUMN IF NOT EXISTS discount_value NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS additional_charges NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS round_off NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS advance_adjusted NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS balance_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS delivery_details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS terms_snapshot TEXT,
    ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'CONFIRMED',
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE sales_invoices
SET invoice_no = COALESCE(NULLIF(invoice_no, ''), invoice_number),
    grand_total = CASE WHEN grand_total = 0 THEN total_amount ELSE grand_total END,
    balance_amount = CASE WHEN payment_status = 'PAID' THEN 0 ELSE GREATEST(total_amount - paid_amount, 0) END
WHERE invoice_no IS NULL OR TRIM(invoice_no) = '';

ALTER TABLE sales_invoices
    ALTER COLUMN invoice_no SET NOT NULL;

ALTER TABLE sales_invoices
    DROP CONSTRAINT IF EXISTS chk_sales_invoices_type;
ALTER TABLE sales_invoices
    ADD CONSTRAINT chk_sales_invoices_type
    CHECK (invoice_type IN ('RETAIL', 'WHOLESALE'));

ALTER TABLE sales_invoices
    DROP CONSTRAINT IF EXISTS chk_sales_invoices_billing_mode;
ALTER TABLE sales_invoices
    ADD CONSTRAINT chk_sales_invoices_billing_mode
    CHECK (billing_mode IN ('GST', 'COMPOSITION', 'NON_GST'));

ALTER TABLE sales_invoices
    DROP CONSTRAINT IF EXISTS chk_sales_invoices_discount_type;
ALTER TABLE sales_invoices
    ADD CONSTRAINT chk_sales_invoices_discount_type
    CHECK (discount_type IN ('FLAT', 'PERCENT'));

ALTER TABLE sales_invoices
    DROP CONSTRAINT IF EXISTS chk_sales_invoices_status;
ALTER TABLE sales_invoices
    ADD CONSTRAINT chk_sales_invoices_status
    CHECK (status IN ('CONFIRMED', 'PARTIALLY_RETURNED', 'RETURNED', 'CANCELLED'));

-- 3. Extend sales_items & replace full unique constraint on cycle_unit_id with active-only partial index
ALTER TABLE sales_items
    DROP CONSTRAINT IF EXISTS sales_items_cycle_unit_id_key;

ALTER TABLE sales_items
    ALTER COLUMN unit_price TYPE NUMERIC(14, 2),
    ALTER COLUMN discount_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN gst_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN total_amount TYPE NUMERIC(14, 2);

ALTER TABLE sales_items
    ADD COLUMN IF NOT EXISTS invoice_id UUID REFERENCES sales_invoices(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS frame_number_snapshot VARCHAR(120),
    ADD COLUMN IF NOT EXISTS e_cycle_serials_json JSONB,
    ADD COLUMN IF NOT EXISTS qty INTEGER NOT NULL DEFAULT 1,
    ADD COLUMN IF NOT EXISTS selling_price NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS item_discount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS line_total NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE sales_items si
SET invoice_id = COALESCE(si.invoice_id, si.sales_invoice_id),
    frame_number_snapshot = COALESCE(si.frame_number_snapshot, cu.frame_number, 'UNKNOWN'),
    selling_price = COALESCE(si.selling_price, si.unit_price),
    item_discount = COALESCE(si.item_discount, si.discount_amount, 0),
    line_total = COALESCE(si.line_total, si.total_amount)
FROM cycle_units cu
WHERE cu.id = si.cycle_unit_id
  AND (si.invoice_id IS NULL OR si.frame_number_snapshot IS NULL OR si.selling_price IS NULL OR si.line_total IS NULL);

UPDATE sales_items
SET invoice_id = COALESCE(invoice_id, sales_invoice_id),
    frame_number_snapshot = COALESCE(frame_number_snapshot, 'UNKNOWN'),
    selling_price = COALESCE(selling_price, unit_price),
    line_total = COALESCE(line_total, total_amount)
WHERE invoice_id IS NULL OR frame_number_snapshot IS NULL OR selling_price IS NULL OR line_total IS NULL;

ALTER TABLE sales_items
    ALTER COLUMN frame_number_snapshot SET NOT NULL,
    ALTER COLUMN selling_price SET NOT NULL,
    ALTER COLUMN line_total SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_items_active_cycle_unit
    ON sales_items (cycle_unit_id)
    WHERE is_active = TRUE;

-- 4. Create sales_returns table
CREATE TABLE IF NOT EXISTS sales_returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    original_invoice_id UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE RESTRICT,
    return_date DATE NOT NULL DEFAULT CURRENT_DATE,
    reason TEXT NOT NULL,
    condition VARCHAR(20) NOT NULL CHECK (condition IN ('GOOD', 'DAMAGED')),
    return_type VARCHAR(20) NOT NULL CHECK (return_type IN ('REFUND', 'CREDIT_NOTE', 'EXCHANGE')),
    exchange_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
    refund_amount NUMERIC(14, 2) NOT NULL CHECK (refund_amount >= 0),
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

-- 5. Create quotations table
CREATE TABLE IF NOT EXISTS quotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    quotation_no VARCHAR(80) NOT NULL,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
    quotation_date DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_until DATE,
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    notes TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'CONVERTED', 'EXPIRED', 'CANCELLED')),
    converted_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED')),
    UNIQUE (shop_id, quotation_no)
);

-- 6. Create or extend warranty_records
CREATE TABLE IF NOT EXISTS warranty_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE CASCADE,
    sales_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
    warranty_months INTEGER NOT NULL DEFAULT 12,
    start_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expiry_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '12 months')::date,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE warranty_records
    ADD COLUMN IF NOT EXISTS invoice_id UUID REFERENCES sales_invoices(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS warranty_type VARCHAR(30) NOT NULL DEFAULT 'FULL_CYCLE',
    ADD COLUMN IF NOT EXISTS end_date DATE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE warranty_records
SET invoice_id = COALESCE(invoice_id, sales_invoice_id),
    end_date = COALESCE(end_date, expiry_date)
WHERE invoice_id IS NULL OR end_date IS NULL;

ALTER TABLE warranty_records
    DROP CONSTRAINT IF EXISTS warranty_records_status_check;
ALTER TABLE warranty_records
    ADD CONSTRAINT warranty_records_status_check
    CHECK (status IN ('ACTIVE', 'EXPIRED', 'CLAIMED', 'VOIDED', 'CANCELLED'));

ALTER TABLE warranty_records
    DROP CONSTRAINT IF EXISTS chk_warranty_type;
ALTER TABLE warranty_records
    ADD CONSTRAINT chk_warranty_type
    CHECK (warranty_type IN ('FRAME', 'FULL_CYCLE', 'E_CYCLE_BATTERY', 'E_CYCLE_MOTOR'));

-- 7. Create invoice_templates table
CREATE TABLE IF NOT EXISTS invoice_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    template_name VARCHAR(120) NOT NULL,
    paper_size VARCHAR(20) NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', '80MM', '58MM')),
    logo_config_json JSONB NOT NULL DEFAULT '{"show_logo": true, "position": "LEFT", "logo_url": ""}'::jsonb,
    visible_fields_json JSONB NOT NULL DEFAULT '{
        "show_hsn": true,
        "show_frame_no": true,
        "show_e_cycle_serials": true,
        "show_warranty": true,
        "show_bank_details": true,
        "show_upi_qr": true,
        "show_payment_split": true,
        "bilingual_labels": true
    }'::jsonb,
    header_footer_json JSONB NOT NULL DEFAULT '{
        "header_title": "TAX INVOICE",
        "header_subtitle": "Complete Bicycles & E-Cycles Showroom",
        "footer_note": "Thank you for riding with us! Visit again for free first-month tune-up.",
        "signatory_label": "Authorized Signatory"
    }'::jsonb,
    terms_and_conditions TEXT DEFAULT '1. Goods once sold will be exchanged/returned only per shop policy.\n2. Warranty applies to manufacturing defects per brand terms.\n3. Subject to local jurisdiction.',
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

-- 8. Performance Indexes (leading shop_id + pg_trgm GIN)
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_invoices_shop_invoice_no
    ON sales_invoices (shop_id, invoice_no);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_shop_date_desc
    ON sales_invoices (shop_id, invoice_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_shop_customer
    ON sales_invoices (shop_id, customer_id, invoice_date DESC);

CREATE INDEX IF NOT EXISTS idx_sales_invoices_invoice_no_trgm
    ON sales_invoices USING GIN (invoice_no gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_sales_items_shop_invoice
    ON sales_items (shop_id, invoice_id);

CREATE INDEX IF NOT EXISTS idx_sales_items_frame_trgm
    ON sales_items USING GIN (frame_number_snapshot gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_sales_returns_shop_invoice
    ON sales_returns (shop_id, original_invoice_id, return_date DESC);

CREATE INDEX IF NOT EXISTS idx_quotations_shop_date
    ON quotations (shop_id, quotation_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_warranty_records_shop_unit
    ON warranty_records (shop_id, cycle_unit_id);

CREATE INDEX IF NOT EXISTS idx_invoice_templates_shop_default
    ON invoice_templates (shop_id, is_default DESC);

-- 9. Row-Level Security (RLS) Policies on all Module 9 tables
ALTER TABLE sales_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE warranty_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_sales_invoices ON sales_invoices;
CREATE POLICY rls_sales_invoices ON sales_invoices
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_sales_items ON sales_items;
CREATE POLICY rls_sales_items ON sales_items
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_sales_returns ON sales_returns;
CREATE POLICY rls_sales_returns ON sales_returns
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_quotations ON quotations;
CREATE POLICY rls_quotations ON quotations
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_warranty_records ON warranty_records;
CREATE POLICY rls_warranty_records ON warranty_records
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_invoice_templates ON invoice_templates;
CREATE POLICY rls_invoice_templates ON invoice_templates
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
