-- ============================================================================
-- CyclePro India - Module 13 Extension (Google Drive & Auto-Backup on Close)
-- ============================================================================

-- 1. Cloud Backup Configs (per shop)
CREATE TABLE IF NOT EXISTS cloud_backup_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL UNIQUE REFERENCES shops(id) ON DELETE CASCADE,
    provider VARCHAR(30) NOT NULL DEFAULT 'GOOGLE_DRIVE',
    linked_email VARCHAR(150),
    drive_folder_id VARCHAR(150),
    drive_folder_name VARCHAR(150),
    encrypted_refresh_token TEXT,
    auto_backup_on_close BOOLEAN NOT NULL DEFAULT TRUE,
    is_connected BOOLEAN NOT NULL DEFAULT FALSE,
    last_cloud_sync_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Extend backup_logs with trigger source & Google Drive upload tracking
ALTER TABLE backup_logs
    ADD COLUMN IF NOT EXISTS trigger_source VARCHAR(30) NOT NULL DEFAULT 'MANUAL'
        CHECK (trigger_source IN ('MANUAL', 'AUTO_SCHEDULE', 'AUTO_ON_CLOSE')),
    ADD COLUMN IF NOT EXISTS cloud_provider VARCHAR(30) NOT NULL DEFAULT 'NONE'
        CHECK (cloud_provider IN ('NONE', 'GOOGLE_DRIVE')),
    ADD COLUMN IF NOT EXISTS cloud_file_id VARCHAR(200),
    ADD COLUMN IF NOT EXISTS cloud_web_link TEXT,
    ADD COLUMN IF NOT EXISTS cloud_upload_status VARCHAR(30) NOT NULL DEFAULT 'NOT_LINKED'
        CHECK (cloud_upload_status IN ('NOT_LINKED', 'UPLOADED', 'PENDING_UPLOAD', 'FAILED')),
    ADD COLUMN IF NOT EXISTS cloud_error TEXT;

-- 3. Index & RLS for cloud_backup_configs
CREATE INDEX IF NOT EXISTS idx_backup_logs_cloud_pending
    ON backup_logs (shop_id, cloud_upload_status)
    WHERE cloud_upload_status IN ('PENDING_UPLOAD', 'FAILED');

ALTER TABLE cloud_backup_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_cloud_backup_configs ON cloud_backup_configs;
CREATE POLICY rls_cloud_backup_configs ON cloud_backup_configs
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
