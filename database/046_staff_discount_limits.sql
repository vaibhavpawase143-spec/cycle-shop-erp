-- ============================================================================
-- CyclePro India - Per-Staff Discount Limit Settings (Percent or Money)
-- ============================================================================

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS discount_limit_type VARCHAR(15) NOT NULL DEFAULT 'PERCENT'
    CHECK (discount_limit_type IN ('PERCENT', 'AMOUNT'));

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS discount_limit_value NUMERIC(12, 2) NOT NULL DEFAULT 10.00;
