-- Bulk Import Batches & Undo Tracking + Ensure Supplier Bank/MSME columns exist
CREATE TABLE IF NOT EXISTS import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  firm_id UUID NULL,
  financial_year_id UUID NULL,
  module VARCHAR(30) NOT NULL CHECK (module IN ('SUPPLIERS', 'MASTERS', 'STOCK', 'CUSTOMERS')),
  template_version VARCHAR(100) NULL,
  total_rows INT NOT NULL DEFAULT 0,
  inserted_count INT NOT NULL DEFAULT 0,
  updated_count INT NOT NULL DEFAULT 0,
  skipped_count INT NOT NULL DEFAULT 0,
  error_count INT NOT NULL DEFAULT 0,
  created_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  bulk_deltas JSONB NOT NULL DEFAULT '[]'::jsonb,
  undone BOOLEAN NOT NULL DEFAULT FALSE,
  undone_at TIMESTAMPTZ NULL,
  created_by UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_import_batches_shop_module
  ON import_batches(shop_id, module, created_at DESC);

ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS import_batches_shop_rls ON import_batches;
CREATE POLICY import_batches_shop_rls ON import_batches
  USING (shop_id::text = current_setting('app.current_shop_id', true))
  WITH CHECK (shop_id::text = current_setting('app.current_shop_id', true));

ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS bank_name VARCHAR(120) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS account_no VARCHAR(40) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS ifsc_code VARCHAR(20) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS upi_id VARCHAR(120) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS msme_udyam_no VARCHAR(40) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS city VARCHAR(80) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS mobile VARCHAR(20) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS contact_person VARCHAR(120) NULL;
ALTER TABLE suppliers ADD COLUMN IF NOT EXISTS bank_details_json JSONB NOT NULL DEFAULT '{}'::jsonb;
