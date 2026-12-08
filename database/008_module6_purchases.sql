-- ============================================================================
-- CyclePro India - Module 6 Migration (Purchase Management)
-- Multi-Tenant (RLS via app.current_shop_id), Multi-Firm, Offline-First
-- Scope: Complete Bicycles & E-Cycles ONLY (unit_uqc = 'PCS')
-- ============================================================================

-- 1. Extend purchases table with GST, E-Invoice, E-Way Bill, and Purchase Register fields
ALTER TABLE purchases
    ADD COLUMN IF NOT EXISTS internal_pur_no VARCHAR(60),
    ADD COLUMN IF NOT EXISTS supplier_invoice_no VARCHAR(100),
    ADD COLUMN IF NOT EXISTS invoice_date DATE,
    ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(100),
    ADD COLUMN IF NOT EXISTS reverse_charge BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS irn VARCHAR(120),
    ADD COLUMN IF NOT EXISTS ack_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS ack_date DATE,
    ADD COLUMN IF NOT EXISTS eway_bill_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS discount_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS freight_forwarding_charges NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS round_off NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS grand_total NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS payment_terms VARCHAR(40) NOT NULL DEFAULT 'Credit',
    ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS balance_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS status VARCHAR(30) NOT NULL DEFAULT 'CONFIRMED',
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

-- Widen currency columns on purchases to NUMERIC(14,2) for consistency
ALTER TABLE purchases
    ALTER COLUMN subtotal TYPE NUMERIC(14, 2),
    ALTER COLUMN gst_total TYPE NUMERIC(14, 2),
    ALTER COLUMN transport_total TYPE NUMERIC(14, 2),
    ALTER COLUMN total_amount TYPE NUMERIC(14, 2);

-- Backfill existing rows safely
UPDATE purchases
SET internal_pur_no = COALESCE(NULLIF(internal_pur_no, ''), 'PUR-' || TO_CHAR(purchase_date, 'YYYYMMDD') || '-' || SUBSTRING(id::text, 1, 6)),
    supplier_invoice_no = COALESCE(NULLIF(supplier_invoice_no, ''), invoice_number),
    invoice_date = COALESCE(invoice_date, purchase_date),
    place_of_supply = COALESCE(NULLIF(place_of_supply, ''), 'Maharashtra'),
    freight_forwarding_charges = COALESCE(freight_forwarding_charges, transport_total, 0),
    grand_total = CASE WHEN grand_total = 0 THEN total_amount ELSE grand_total END,
    balance_amount = CASE WHEN payment_status = 'PAID' THEN 0 ELSE GREATEST(total_amount - paid_amount, 0) END
WHERE internal_pur_no IS NULL
   OR supplier_invoice_no IS NULL
   OR invoice_date IS NULL
   OR place_of_supply IS NULL;

ALTER TABLE purchases
    ALTER COLUMN internal_pur_no SET NOT NULL,
    ALTER COLUMN supplier_invoice_no SET NOT NULL,
    ALTER COLUMN invoice_date SET NOT NULL,
    ALTER COLUMN place_of_supply SET NOT NULL;

ALTER TABLE purchases
    DROP CONSTRAINT IF EXISTS chk_purchases_status;
ALTER TABLE purchases
    ADD CONSTRAINT chk_purchases_status
    CHECK (status IN ('Draft', 'Confirmed', 'Partially Returned', 'Returned', 'Cancelled', 'DRAFT', 'CONFIRMED', 'PARTIALLY_RETURNED', 'RETURNED', 'CANCELLED'));

ALTER TABLE purchases
    DROP CONSTRAINT IF EXISTS chk_purchases_sync_status;
ALTER TABLE purchases
    ADD CONSTRAINT chk_purchases_sync_status
    CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

-- 2. Extend purchase_items with invoiced/received/short qty & rate breakdown
ALTER TABLE purchase_items
    ADD COLUMN IF NOT EXISTS invoiced_qty INTEGER,
    ADD COLUMN IF NOT EXISTS received_qty INTEGER,
    ADD COLUMN IF NOT EXISTS list_price NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS purchase_rate NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS line_total NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE purchase_items
SET invoiced_qty = COALESCE(invoiced_qty, quantity),
    received_qty = COALESCE(received_qty, quantity),
    purchase_rate = COALESCE(purchase_rate, unit_price),
    line_total = COALESCE(line_total, total_amount)
WHERE invoiced_qty IS NULL OR received_qty IS NULL OR purchase_rate IS NULL OR line_total IS NULL;

ALTER TABLE purchase_items
    ALTER COLUMN invoiced_qty SET NOT NULL,
    ALTER COLUMN received_qty SET NOT NULL,
    ALTER COLUMN purchase_rate SET NOT NULL,
    ALTER COLUMN line_total SET NOT NULL;

-- Add generated short_qty column if not present
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'purchase_items' AND column_name = 'short_qty'
    ) THEN
        ALTER TABLE purchase_items
            ADD COLUMN short_qty INTEGER GENERATED ALWAYS AS (invoiced_qty - received_qty) STORED;
    END IF;
END $$;

-- 3. Extend transport_details with GCN, weight & POD tracking
ALTER TABLE transport_details
    ADD COLUMN IF NOT EXISTS gr_rr_gcn_no VARCHAR(100),
    ADD COLUMN IF NOT EXISTS booking_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS vehicle_no VARCHAR(40),
    ADD COLUMN IF NOT EXISTS station VARCHAR(100),
    ADD COLUMN IF NOT EXISTS pvt_marka VARCHAR(120),
    ADD COLUMN IF NOT EXISTS nag_packages INTEGER,
    ADD COLUMN IF NOT EXISTS actual_weight NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS volumetric_weight NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS charged_weight NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS freight_mode VARCHAR(20) NOT NULL DEFAULT 'To-Pay',
    ADD COLUMN IF NOT EXISTS pod_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    ADD COLUMN IF NOT EXISTS pod_date DATE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

ALTER TABLE transport_details
    DROP CONSTRAINT IF EXISTS chk_transport_pod_status;
ALTER TABLE transport_details
    ADD CONSTRAINT chk_transport_pod_status
    CHECK (pod_status IN ('PENDING', 'RECEIVED', 'DISPUTED', 'Pending', 'Received', 'Disputed'));

-- 4. Ensure cycle_units supports supplier tracking & accessories cost
ALTER TABLE cycle_units
    ADD COLUMN IF NOT EXISTS supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS accessories_cost NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

-- 5. Create purchase_returns table
CREATE TABLE IF NOT EXISTS purchase_returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE RESTRICT,
    return_date DATE NOT NULL DEFAULT CURRENT_DATE,
    reason TEXT NOT NULL,
    return_amount NUMERIC(14, 2) NOT NULL CHECK (return_amount >= 0),
    total_amount NUMERIC(14, 2) GENERATED ALWAYS AS (return_amount) STORED,
    credit_note_no VARCHAR(80),
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED')),
    UNIQUE (shop_id, cycle_unit_id)
);

-- 6. Performance Indexes (all scoped with leading shop_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_purchases_shop_internal_pur_no
    ON purchases (shop_id, internal_pur_no);

CREATE INDEX IF NOT EXISTS idx_purchases_shop_invoice_date
    ON purchases (shop_id, invoice_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_purchases_shop_supplier
    ON purchases (shop_id, supplier_id, invoice_date DESC);

CREATE INDEX IF NOT EXISTS idx_purchase_items_shop_purchase
    ON purchase_items (shop_id, purchase_id);

CREATE INDEX IF NOT EXISTS idx_transport_details_shop_purchase
    ON transport_details (shop_id, purchase_id);

CREATE INDEX IF NOT EXISTS idx_transport_details_shop_pod
    ON transport_details (shop_id, pod_status);

CREATE INDEX IF NOT EXISTS idx_cycle_units_shop_purchase
    ON cycle_units (shop_id, purchase_id)
    WHERE purchase_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_purchase_returns_shop_purchase
    ON purchase_returns (shop_id, purchase_id, return_date DESC);

CREATE INDEX IF NOT EXISTS idx_purchase_returns_shop_supplier
    ON purchase_returns (shop_id, supplier_id);

-- 7. Row-Level Security (RLS) on all Module 6 tables
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_purchases ON purchases;
CREATE POLICY rls_purchases ON purchases
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_purchase_items ON purchase_items;
CREATE POLICY rls_purchase_items ON purchase_items
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_transport_details ON transport_details;
CREATE POLICY rls_transport_details ON transport_details
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_purchase_returns ON purchase_returns;
CREATE POLICY rls_purchase_returns ON purchase_returns
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
