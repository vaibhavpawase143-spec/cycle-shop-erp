ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS custom_bill_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS ux_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE sales_invoices
  ADD COLUMN IF NOT EXISTS custom_field_values JSONB NOT NULL DEFAULT '{}'::jsonb;
