-- ============================================================================
-- CyclePro India - Module 1 Migration (Auth, Onboarding, Multi-Shop & Trial)
-- ============================================================================

-- 1. Allow optional email on owners (onboarding uses mobile + password)
ALTER TABLE owners ALTER COLUMN email DROP NOT NULL;

-- 2. Extend shops with onboarding fields
ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS shop_type VARCHAR(20) NOT NULL DEFAULT 'Retail'
        CHECK (shop_type IN ('Retail', 'Wholesale', 'Both')),
    ADD COLUMN IF NOT EXISTS gst_status VARCHAR(20) NOT NULL DEFAULT 'Regular'
        CHECK (gst_status IN ('Regular', 'Composition', 'Non-GST')),
    ADD COLUMN IF NOT EXISTS gstin VARCHAR(15);

-- 3. Extend users with lockout fields for 5-attempt / 15-min security
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS failed_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

-- 4. Multi-Shop Access mapping
CREATE TABLE IF NOT EXISTS user_shop_access (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, shop_id)
);

-- 5. Licenses (7-Day Free Trial & Subscriptions)
CREATE TABLE IF NOT EXISTS licenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id UUID NOT NULL REFERENCES owners(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    plan_name VARCHAR(50) NOT NULL DEFAULT 'TRIAL_7_DAY',
    status VARCHAR(20) NOT NULL DEFAULT 'TRIAL' CHECK (status IN ('TRIAL', 'ACTIVE', 'EXPIRED', 'SUSPENDED')),
    trial_starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    trial_ends_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id)
);

-- 6. User Devices tracking
CREATE TABLE IF NOT EXISTS user_devices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    device_name VARCHAR(150),
    user_agent TEXT,
    ip_address VARCHAR(45),
    last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_users_phone ON users (phone);
CREATE INDEX IF NOT EXISTS idx_user_shop_access_user ON user_shop_access (user_id);
CREATE INDEX IF NOT EXISTS idx_user_devices_user_shop ON user_devices (user_id, shop_id);

-- RLS Policies for new shop-scoped tables
ALTER TABLE user_shop_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_user_shop_access ON user_shop_access;
CREATE POLICY rls_user_shop_access ON user_shop_access
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_licenses ON licenses;
CREATE POLICY rls_licenses ON licenses
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_user_devices ON user_devices;
CREATE POLICY rls_user_devices ON user_devices
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
