-- ============================================================================
-- CyclePro India - Module 13 Migration (Backup, Restore & Data Security)
-- ============================================================================

-- 1. Create backup_logs table
CREATE TABLE IF NOT EXISTS backup_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    firm_id UUID REFERENCES firms(id) ON DELETE SET NULL,
    backup_type VARCHAR(30) NOT NULL DEFAULT 'MANUAL_LOCAL'
        CHECK (backup_type IN ('AUTO_LOCAL', 'MANUAL_LOCAL', 'CLOUD_SNAPSHOT')),
    file_name VARCHAR(255) NOT NULL,
    file_path TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    is_encrypted BOOLEAN NOT NULL DEFAULT TRUE,
    encryption_algo VARCHAR(40) NOT NULL DEFAULT 'AES-256-GCM',
    checksum_hash VARCHAR(128) NOT NULL,
    retention_days INTEGER NOT NULL DEFAULT 30,
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS'
        CHECK (status IN ('SUCCESS', 'FAILED', 'VERIFIED')),
    dr_test_status VARCHAR(20) NOT NULL DEFAULT 'UNTESTED'
        CHECK (dr_test_status IN ('UNTESTED', 'PASSED', 'FAILED')),
    dr_tested_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Extend audit_logs with structured security & diff fields
ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS user_name_snapshot VARCHAR(150),
    ADD COLUMN IF NOT EXISTS module_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS action_type VARCHAR(50),
    ADD COLUMN IF NOT EXISTS record_id UUID,
    ADD COLUMN IF NOT EXISTS old_value_json JSONB,
    ADD COLUMN IF NOT EXISTS new_value_json JSONB,
    ADD COLUMN IF NOT EXISTS device_id VARCHAR(150);

UPDATE audit_logs
SET module_name = COALESCE(module_name, entity_type),
    action_type = COALESCE(action_type, action),
    record_id = COALESCE(record_id, entity_id),
    old_value_json = COALESCE(old_value_json, old_values),
    new_value_json = COALESCE(new_value_json, new_values);

-- 3. Tamper-Proof Append-Only Trigger on audit_logs (forbids UPDATE and DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_log_mutation();

-- 4. Indexes
CREATE INDEX IF NOT EXISTS idx_backup_logs_shop_created
    ON backup_logs (shop_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_shop_created_desc
    ON audit_logs (shop_id, created_at DESC);

-- 5. RLS Policy for backup_logs (audit_logs already has RLS)
ALTER TABLE backup_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_backup_logs ON backup_logs;
CREATE POLICY rls_backup_logs ON backup_logs
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
