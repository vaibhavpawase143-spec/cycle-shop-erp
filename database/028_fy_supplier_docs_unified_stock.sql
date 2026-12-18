-- Module: Financial Year (FY) Setup & Closing, Supplier Documents & Bill-Wise Allocation,
-- and Unified Wholesale (bulk_qty) + Retail (Frame No.) Stock Pool

-- 1. Financial Years table
CREATE TABLE IF NOT EXISTS financial_years (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  firm_id UUID NULL REFERENCES firms(id) ON DELETE SET NULL,
  label VARCHAR(40) NOT NULL,
  code VARCHAR(16) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,
  is_closed BOOLEAN NOT NULL DEFAULT FALSE,
  is_locked BOOLEAN NOT NULL DEFAULT FALSE,
  soft_unlock_until TIMESTAMPTZ NULL,
  opening_notes TEXT,
  opening_stock_value NUMERIC(14,2) NOT NULL DEFAULT 0,
  opening_customer_due NUMERIC(14,2) NOT NULL DEFAULT 0,
  opening_supplier_payable NUMERIC(14,2) NOT NULL DEFAULT 0,
  closed_by UUID NULL,
  closed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_years_shop_code
  ON financial_years(shop_id, code);

CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_years_one_active
  ON financial_years(shop_id) WHERE is_active = TRUE;

ALTER TABLE financial_years ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_years_shop_rls ON financial_years;
CREATE POLICY financial_years_shop_rls ON financial_years
  USING (shop_id::text = current_setting('app.current_shop_id', true))
  WITH CHECK (shop_id::text = current_setting('app.current_shop_id', true));

-- Track whether a shop has completed post-registration FY onboarding.
-- Existing shops default to TRUE so they are never trapped; newly registered shops set FALSE explicitly.
ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS fy_configured BOOLEAN NOT NULL DEFAULT TRUE;

-- Add nullable financial_year_id across transactional tables
ALTER TABLE sales_invoices ADD COLUMN IF NOT EXISTS financial_year_id UUID NULL REFERENCES financial_years(id) ON DELETE SET NULL;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS financial_year_id UUID NULL REFERENCES financial_years(id) ON DELETE SET NULL;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS financial_year_id UUID NULL REFERENCES financial_years(id) ON DELETE SET NULL;
ALTER TABLE estimations ADD COLUMN IF NOT EXISTS financial_year_id UUID NULL REFERENCES financial_years(id) ON DELETE SET NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS financial_year_id UUID NULL REFERENCES financial_years(id) ON DELETE SET NULL;

-- Auto-seed an active Indian Financial Year for every existing shop that has none,
-- and backfill existing transactional rows to that FY.
DO $$
DECLARE
  v_shop RECORD;
  v_fy_id UUID;
  v_now_ist DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::date;
  v_fy_start_year INT;
  v_start DATE;
  v_end DATE;
  v_code VARCHAR(16);
  v_label VARCHAR(40);
BEGIN
  IF EXTRACT(MONTH FROM v_now_ist) >= 4 THEN
    v_fy_start_year := EXTRACT(YEAR FROM v_now_ist)::int;
  ELSE
    v_fy_start_year := (EXTRACT(YEAR FROM v_now_ist)::int) - 1;
  END IF;
  v_start := make_date(v_fy_start_year, 4, 1);
  v_end := make_date(v_fy_start_year + 1, 3, 31);
  v_code := RIGHT(v_fy_start_year::text, 2) || '-' || RIGHT((v_fy_start_year + 1)::text, 2);
  v_label := 'FY ' || v_fy_start_year::text || '-' || RIGHT((v_fy_start_year + 1)::text, 2);

  FOR v_shop IN SELECT id FROM shops LOOP
    SELECT id INTO v_fy_id FROM financial_years WHERE shop_id = v_shop.id AND is_active = TRUE LIMIT 1;
    IF v_fy_id IS NULL THEN
      INSERT INTO financial_years (shop_id, label, code, start_date, end_date, is_active)
      VALUES (v_shop.id, v_label, v_code, v_start, v_end, TRUE)
      ON CONFLICT (shop_id, code) DO UPDATE SET is_active = TRUE
      RETURNING id INTO v_fy_id;
    END IF;

    UPDATE sales_invoices SET financial_year_id = v_fy_id WHERE shop_id = v_shop.id AND financial_year_id IS NULL;
    UPDATE purchases SET financial_year_id = v_fy_id WHERE shop_id = v_shop.id AND financial_year_id IS NULL;
    UPDATE payments SET financial_year_id = v_fy_id WHERE shop_id = v_shop.id AND financial_year_id IS NULL;
    UPDATE estimations SET financial_year_id = v_fy_id WHERE shop_id = v_shop.id AND financial_year_id IS NULL;
    UPDATE expenses SET financial_year_id = v_fy_id WHERE shop_id = v_shop.id AND financial_year_id IS NULL;
  END LOOP;
END $$;

-- 2. Supplier Documents & Bill-Wise Payment Allocation
CREATE TABLE IF NOT EXISTS supplier_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  financial_year_id UUID NULL REFERENCES financial_years(id) ON DELETE SET NULL,
  supplier_id UUID NULL REFERENCES suppliers(id) ON DELETE SET NULL,
  doc_type VARCHAR(30) NOT NULL CHECK (doc_type IN ('SUPPLIER_BILL', 'PAYMENT_RECEIPT')),
  entity_type VARCHAR(30) NOT NULL,
  entity_id UUID NOT NULL,
  file_path TEXT NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size BIGINT NOT NULL DEFAULT 0,
  uploaded_by UUID NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supplier_documents_entity
  ON supplier_documents(shop_id, entity_type, entity_id);

ALTER TABLE supplier_documents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS supplier_documents_shop_rls ON supplier_documents;
CREATE POLICY supplier_documents_shop_rls ON supplier_documents
  USING (shop_id::text = current_setting('app.current_shop_id', true))
  WITH CHECK (shop_id::text = current_setting('app.current_shop_id', true));

ALTER TABLE purchases ADD COLUMN IF NOT EXISTS freight_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS freight_gst_rate NUMERIC(5,2) NOT NULL DEFAULT 5.00;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS freight_gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS round_off NUMERIC(8,2) NOT NULL DEFAULT 0;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS cd_days INT NULL;
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS cd_slab_note TEXT NULL;

ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS supplier_item_id VARCHAR(80) NULL;
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS pack_qty INT NOT NULL DEFAULT 1;
ALTER TABLE purchase_items ADD COLUMN IF NOT EXISTS pack_unit VARCHAR(20) NOT NULL DEFAULT 'NOS';

ALTER TABLE payments ADD COLUMN IF NOT EXISTS rrn_utr_no VARCHAR(100) NULL;

CREATE TABLE IF NOT EXISTS supplier_payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  allocated_amount NUMERIC(14,2) NOT NULL CHECK (allocated_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_supplier_pay_alloc_purchase
  ON supplier_payment_allocations(shop_id, purchase_id);

ALTER TABLE supplier_payment_allocations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS supplier_pay_alloc_shop_rls ON supplier_payment_allocations;
CREATE POLICY supplier_pay_alloc_shop_rls ON supplier_payment_allocations
  USING (shop_id::text = current_setting('app.current_shop_id', true))
  WITH CHECK (shop_id::text = current_setting('app.current_shop_id', true));

-- 3. Unified Stock Pool (Bulk QTY + Serialized Frame Units)
ALTER TABLE cycle_variants
  ADD COLUMN IF NOT EXISTS bulk_qty INT NOT NULL DEFAULT 0;

ALTER TABLE cycle_units
  ADD COLUMN IF NOT EXISTS sales_invoice_item_id UUID NULL;

ALTER TABLE sales_items
  ADD COLUMN IF NOT EXISTS fulfillment_mode VARCHAR(30) NULL;

ALTER TABLE sales_items
  DROP CONSTRAINT IF EXISTS sales_items_quantity_check;
ALTER TABLE sales_items
  ADD CONSTRAINT sales_items_quantity_check CHECK (quantity >= 1);
