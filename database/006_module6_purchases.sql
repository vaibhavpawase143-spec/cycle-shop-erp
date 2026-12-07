-- ============================================================================
-- CyclePro India - Module 6 Migration (Purchases, Transport/GCN/POD & Returns)
-- ============================================================================

-- 1. Extend suppliers with current_balance
ALTER TABLE suppliers
    ADD COLUMN IF NOT EXISTS current_balance NUMERIC(14, 2) NOT NULL DEFAULT 0;

-- 2. Extend purchases with internal_pur_no, E-Invoice, GST split & freight
ALTER TABLE purchases
    ADD COLUMN IF NOT EXISTS internal_pur_no VARCHAR(60),
    ADD COLUMN IF NOT EXISTS invoice_date DATE DEFAULT CURRENT_DATE,
    ADD COLUMN IF NOT EXISTS place_of_supply VARCHAR(100),
    ADD COLUMN IF NOT EXISTS reverse_charge BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS irn VARCHAR(100),
    ADD COLUMN IF NOT EXISTS ack_no VARCHAR(100),
    ADD COLUMN IF NOT EXISTS ack_date DATE,
    ADD COLUMN IF NOT EXISTS eway_bill_no VARCHAR(60),
    ADD COLUMN IF NOT EXISTS freight_forwarding_charges NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cgst_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sgst_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS igst_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE purchases ALTER COLUMN credit_days SET DEFAULT 45;
UPDATE purchases SET invoice_date = COALESCE(invoice_date, purchase_date);

-- 3. Extend purchase_items with invoiced_qty, received_qty, short_qty, discount & per-unit add-ons
ALTER TABLE purchase_items
    ADD COLUMN IF NOT EXISTS invoiced_qty INTEGER,
    ADD COLUMN IF NOT EXISTS received_qty INTEGER,
    ADD COLUMN IF NOT EXISTS discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cgst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sgst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS igst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS transport_cost_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS fitting_cost_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS accessories_cost_per_unit NUMERIC(12, 2) NOT NULL DEFAULT 0;

UPDATE purchase_items
SET invoiced_qty = COALESCE(invoiced_qty, quantity),
    received_qty = COALESCE(received_qty, quantity);

ALTER TABLE purchase_items
    ADD COLUMN IF NOT EXISTS short_qty INTEGER GENERATED ALWAYS AS (
        GREATEST(0, COALESCE(invoiced_qty, quantity) - COALESCE(received_qty, quantity))
    ) STORED;

-- 4. Extend transport_details with GCN/POD & package fields
ALTER TABLE transport_details
    ADD COLUMN IF NOT EXISTS gr_rr_gcn_no VARCHAR(100),
    ADD COLUMN IF NOT EXISTS booking_id VARCHAR(100),
    ADD COLUMN IF NOT EXISTS vehicle_no VARCHAR(40),
    ADD COLUMN IF NOT EXISTS station VARCHAR(100),
    ADD COLUMN IF NOT EXISTS pvt_marka VARCHAR(100),
    ADD COLUMN IF NOT EXISTS nag_packages INTEGER,
    ADD COLUMN IF NOT EXISTS actual_weight NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS volumetric_weight NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS charged_weight NUMERIC(10, 2),
    ADD COLUMN IF NOT EXISTS freight_mode VARCHAR(30) DEFAULT 'TO_PAY',
    ADD COLUMN IF NOT EXISTS pod_status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (pod_status IN ('PENDING', 'RECEIVED')),
    ADD COLUMN IF NOT EXISTS pod_date DATE;

-- 5. Create purchase_returns table
CREATE TABLE IF NOT EXISTS purchase_returns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE RESTRICT,
    return_no VARCHAR(60) NOT NULL,
    purchase_id UUID REFERENCES purchases(id) ON DELETE SET NULL,
    supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE RESTRICT,
    return_date DATE NOT NULL DEFAULT CURRENT_DATE,
    reason TEXT NOT NULL,
    return_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    credit_note_no VARCHAR(100),
    status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, return_no)
);

-- Composite Indexes
CREATE INDEX IF NOT EXISTS idx_purchases_shop_invoice_date ON purchases (shop_id, invoice_date);
CREATE INDEX IF NOT EXISTS idx_purchases_shop_supplier ON purchases (shop_id, supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchase_returns_shop_date ON purchase_returns (shop_id, return_date);

-- RLS Policy for purchase_returns
ALTER TABLE purchase_returns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_purchase_returns ON purchase_returns;
CREATE POLICY rls_purchase_returns ON purchase_returns
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
