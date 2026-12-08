-- ============================================================================
-- CyclePro India - Module 16 Migration (Super Admin & Zero-Privacy Governance)
-- ============================================================================

-- 1. Super Admins table
CREATE TABLE IF NOT EXISTS super_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(150) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    mobile VARCHAR(20) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default local Super Admin (admin@cyclepro.in / 9000000000 / Admin@123)
INSERT INTO super_admins (id, full_name, email, mobile, password_hash, is_active)
VALUES (
    '00000000-0000-4000-8000-000000000001',
    'CyclePro Platform Admin',
    'admin@cyclepro.in',
    '9000000000',
    '$2a$10$oMSEFji6s3Uyi5mWtOu/FuUY8QiTqMwq70rnVANW6iw0SI7ROMKoC',
    TRUE
)
ON CONFLICT (email) DO NOTHING;

-- 2. Add status column to shops (ACTIVE, SUSPENDED, CLOSED)
ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE'
        CHECK (status IN ('ACTIVE', 'SUSPENDED', 'CLOSED'));

-- 3. Shop Closure Requests
CREATE TABLE IF NOT EXISTS shop_closure_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES super_admins(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Extend ownership_transfers with reviewed_by & reviewed_at
ALTER TABLE ownership_transfers
    ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES super_admins(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

-- 5. Super Admin Audit Logs (Append-Only)
CREATE TABLE IF NOT EXISTS super_admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    super_admin_id UUID NOT NULL REFERENCES super_admins(id) ON DELETE RESTRICT,
    action_type VARCHAR(60) NOT NULL,
    target_shop_id UUID REFERENCES shops(id) ON DELETE SET NULL,
    details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION prevent_super_admin_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'super_admin_audit_logs is append-only: UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_super_admin_audit_append_only ON super_admin_audit_logs;
CREATE TRIGGER trg_super_admin_audit_append_only
    BEFORE UPDATE OR DELETE ON super_admin_audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_super_admin_audit_mutation();

-- Indexes
CREATE INDEX IF NOT EXISTS idx_shop_closure_requests_status ON shop_closure_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_super_admin_audit_created ON super_admin_audit_logs (created_at DESC);

-- RLS for shop_closure_requests (tenant owner submits inside withShopRls; Super Admin reads platform metadata)
ALTER TABLE shop_closure_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_shop_closure_requests ON shop_closure_requests;
CREATE POLICY rls_shop_closure_requests ON shop_closure_requests
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
