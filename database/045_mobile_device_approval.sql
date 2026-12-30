-- ============================================================================
-- CyclePro India - Mobile Device Owner Approval Flow
-- ============================================================================

ALTER TABLE user_devices
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED'
    CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED'));

ALTER TABLE user_devices
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE user_devices
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_user_devices_shop_approval
  ON user_devices (shop_id, approval_status, last_login_at DESC);
