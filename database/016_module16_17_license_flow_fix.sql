-- Module 16 & 17 License Flow Security & Separation Fix
-- Adds optional shop binding (target_shop_id), revocation (is_revoked), and notes to license_key_pool.

ALTER TABLE license_key_pool
  ADD COLUMN IF NOT EXISTS target_shop_id UUID REFERENCES shops(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_revoked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS notes TEXT;

CREATE INDEX IF NOT EXISTS idx_license_key_pool_target_shop
  ON license_key_pool(target_shop_id)
  WHERE target_shop_id IS NOT NULL;
