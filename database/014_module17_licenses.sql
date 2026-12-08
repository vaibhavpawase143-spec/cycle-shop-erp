-- ============================================================================
-- CyclePro India - Module 17 Migration (License Management & Read-Only Guard)
-- ============================================================================

-- 1. Extend licenses table
ALTER TABLE licenses DROP CONSTRAINT IF EXISTS licenses_status_check;

ALTER TABLE licenses
    ADD COLUMN IF NOT EXISTS license_key VARCHAR(40) UNIQUE,
    ADD COLUMN IF NOT EXISTS plan_type VARCHAR(30) NOT NULL DEFAULT 'TRIAL_7D'
        CHECK (plan_type IN ('TRIAL_7D', 'MONTHLY', 'QUARTERLY', 'YEARLY', 'MULTI_YEAR')),
    ADD COLUMN IF NOT EXISTS start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS expiry_date TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS max_users INTEGER NOT NULL DEFAULT 3,
    ADD COLUMN IF NOT EXISTS max_devices INTEGER NOT NULL DEFAULT 2,
    ADD COLUMN IF NOT EXISTS offline_token_hash TEXT,
    ADD COLUMN IF NOT EXISTS offline_grace_days INTEGER NOT NULL DEFAULT 7,
    ADD COLUMN IF NOT EXISTS last_validated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS activated_by UUID REFERENCES users(id) ON DELETE SET NULL;

ALTER TABLE licenses
    ADD CONSTRAINT licenses_status_check
    CHECK (status IN ('TRIAL', 'ACTIVE', 'EXPIRING_SOON', 'EXPIRED', 'EXPIRED_READ_ONLY', 'SUSPENDED'));

UPDATE licenses
SET start_date = COALESCE(start_date, trial_starts_at, created_at),
    expiry_date = COALESCE(expiry_date, trial_ends_at, NOW() + INTERVAL '7 days'),
    license_key = COALESCE(
        license_key,
        'CPRO-TRIA-' || UPPER(LEFT(REPLACE(id::text, '-', ''), 4)) || '-' || UPPER(SUBSTRING(REPLACE(id::text, '-', ''), 5, 4))
    );

-- 2. License Key Pool
CREATE TABLE IF NOT EXISTS license_key_pool (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    license_key VARCHAR(40) UNIQUE NOT NULL,
    plan_type VARCHAR(30) NOT NULL CHECK (plan_type IN ('MONTHLY', 'QUARTERLY', 'YEARLY', 'MULTI_YEAR')),
    duration_days INTEGER NOT NULL,
    max_users INTEGER NOT NULL DEFAULT 10,
    max_devices INTEGER NOT NULL DEFAULT 5,
    is_redeemed BOOLEAN NOT NULL DEFAULT FALSE,
    redeemed_shop_id UUID REFERENCES shops(id) ON DELETE SET NULL,
    redeemed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed 5 ready-to-test license keys
INSERT INTO license_key_pool (license_key, plan_type, duration_days, max_users, max_devices) VALUES
    ('CPRO-MONT-2026-1001', 'MONTHLY', 30, 10, 5),
    ('CPRO-QUAR-2026-2001', 'QUARTERLY', 90, 10, 5),
    ('CPRO-YEAR-2026-3001', 'YEARLY', 365, 10, 5),
    ('CPRO-MULT-2026-4001', 'MULTI_YEAR', 1095, 15, 8),
    ('CPRO-YEAR-2026-3002', 'YEARLY', 365, 10, 5)
ON CONFLICT (license_key) DO NOTHING;

-- 3. License & Renewal History
CREATE TABLE IF NOT EXISTS license_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    license_key VARCHAR(40) NOT NULL,
    plan_type VARCHAR(30) NOT NULL,
    duration_days INTEGER NOT NULL DEFAULT 7,
    start_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expiry_date TIMESTAMPTZ NOT NULL,
    action VARCHAR(40) NOT NULL DEFAULT 'ACTIVATED',
    activated_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_license_history_shop ON license_history (shop_id, created_at DESC);

ALTER TABLE license_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_license_history ON license_history;
CREATE POLICY rls_license_history ON license_history
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
