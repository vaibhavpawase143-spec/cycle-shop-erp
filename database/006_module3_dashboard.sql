-- ============================================================================
-- CyclePro India - Module 3 Migration (Shop Owner Dashboard)
-- Multi-Tenant (RLS via app.current_shop_id), Offline-First, Audit-Safe
-- ============================================================================

-- 1. User permission override & shop last_synced_at support
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS permissions_json JSONB DEFAULT NULL;

ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMPTZ;

-- 2. Extend daily_shop_summaries & add covering index for <1s dashboard queries
ALTER TABLE daily_shop_summaries
    ADD COLUMN IF NOT EXISTS total_gst NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS cash_collected NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS upi_bank_collected NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS estimated_profit NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

CREATE INDEX IF NOT EXISTS idx_daily_shop_summaries_shop_date_covering
    ON daily_shop_summaries (shop_id, summary_date DESC)
    INCLUDE (
        firm_id,
        total_sales,
        total_purchases,
        total_expenses,
        total_gst,
        cash_collected,
        upi_bank_collected,
        estimated_profit,
        units_sold,
        cash_in_hand,
        closing_stock_count
    );

-- 3. Shop Documents Manager (with versioning, expiry tracking & 90-day recycle bin)
CREATE TABLE IF NOT EXISTS shop_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    category VARCHAR(100) NOT NULL,
    folder_path TEXT NOT NULL DEFAULT '/',
    file_name VARCHAR(255) NOT NULL,
    file_url TEXT NOT NULL,
    file_size BIGINT NOT NULL DEFAULT 0,
    version_no INT NOT NULL DEFAULT 1,
    expiry_date DATE NULL,
    is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
    deleted_at TIMESTAMPTZ NULL,
    deleted_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_shop_documents_active
    ON shop_documents (shop_id, is_deleted, folder_path, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_shop_documents_expiry
    ON shop_documents (shop_id, expiry_date)
    WHERE is_deleted = FALSE AND expiry_date IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_shop_documents_recycle_bin
    ON shop_documents (shop_id, deleted_at)
    WHERE is_deleted = TRUE;

-- 4. Tamper-Proof Append-Only Audit Logs
ALTER TABLE audit_logs
    ADD COLUMN IF NOT EXISTS module_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS action_type VARCHAR(50),
    ADD COLUMN IF NOT EXISTS record_id UUID NULL,
    ADD COLUMN IF NOT EXISTS old_value_json JSONB,
    ADD COLUMN IF NOT EXISTS new_value_json JSONB,
    ADD COLUMN IF NOT EXISTS device_id VARCHAR(150);

-- Keep legacy columns compatible while supporting Module 3 column names
ALTER TABLE audit_logs
    ALTER COLUMN action SET DEFAULT '',
    ALTER COLUMN entity_type SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_audit_logs_shop_keyset
    ON audit_logs (shop_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_module
    ON audit_logs (shop_id, module_name, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only: % operations are prohibited', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_append_only ON audit_logs;
CREATE TRIGGER trg_audit_logs_append_only
    BEFORE UPDATE OR DELETE ON audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION prevent_audit_log_mutation();

-- 5. Notice Board
CREATE TABLE IF NOT EXISTS shop_notices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    content TEXT NOT NULL,
    priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL'
        CHECK (priority IN ('LOW', 'NORMAL', 'HIGH', 'URGENT')),
    is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    expires_at TIMESTAMPTZ NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_shop_notices_active
    ON shop_notices (shop_id, is_active, is_pinned DESC, created_at DESC);

-- 6. Business Calendar Events
CREATE TABLE IF NOT EXISTS business_calendar_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    title VARCHAR(200) NOT NULL,
    event_type VARCHAR(40) NOT NULL DEFAULT 'REMINDER'
        CHECK (event_type IN ('PAYMENT_DUE', 'GST_FILING', 'LICENSE_RENEWAL', 'HOLIDAY', 'REMINDER', 'OTHER')),
    event_date DATE NOT NULL,
    reminder_flag BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_business_calendar_shop_date
    ON business_calendar_events (shop_id, event_date ASC);

-- 7. Support Tickets & User Feedback
CREATE TABLE IF NOT EXISTS support_tickets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    subject VARCHAR(200) NOT NULL,
    category VARCHAR(60) NOT NULL DEFAULT 'GENERAL',
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
        CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
    priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_shop_created
    ON support_tickets (shop_id, created_at DESC);

CREATE TABLE IF NOT EXISTS user_feedback (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    subject VARCHAR(200) NOT NULL,
    category VARCHAR(60) NOT NULL DEFAULT 'FEATURE_REQUEST',
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'SUBMITTED'
        CHECK (status IN ('SUBMITTED', 'REVIEWED', 'PLANNED', 'IMPLEMENTED')),
    priority VARCHAR(20) NOT NULL DEFAULT 'MEDIUM'
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_user_feedback_shop_created
    ON user_feedback (shop_id, created_at DESC);

-- 8. Row-Level Security (RLS) Policies for all Module 3 shop-scoped tables
ALTER TABLE shop_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_calendar_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_feedback ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_shop_documents ON shop_documents;
CREATE POLICY rls_shop_documents ON shop_documents
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_shop_notices ON shop_notices;
CREATE POLICY rls_shop_notices ON shop_notices
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_business_calendar_events ON business_calendar_events;
CREATE POLICY rls_business_calendar_events ON business_calendar_events
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_support_tickets ON support_tickets;
CREATE POLICY rls_support_tickets ON support_tickets
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_user_feedback ON user_feedback;
CREATE POLICY rls_user_feedback ON user_feedback
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
