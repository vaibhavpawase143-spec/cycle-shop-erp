-- ============================================================================
-- CyclePro India - Module 15 Migration (Online / Offline Synchronization)
-- ============================================================================

-- 1. Extend sync_queue with device_id, table_name, record_id, payload_json, max_retries, error_message, idempotency_key
ALTER TABLE sync_queue DROP CONSTRAINT IF EXISTS sync_queue_status_check;

ALTER TABLE sync_queue
    ADD COLUMN IF NOT EXISTS device_id VARCHAR(150),
    ADD COLUMN IF NOT EXISTS table_name VARCHAR(100),
    ADD COLUMN IF NOT EXISTS record_id UUID,
    ADD COLUMN IF NOT EXISTS payload_json JSONB,
    ADD COLUMN IF NOT EXISTS max_retries INTEGER NOT NULL DEFAULT 5,
    ADD COLUMN IF NOT EXISTS error_message TEXT,
    ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(200);

ALTER TABLE sync_queue
    ADD CONSTRAINT sync_queue_status_check
    CHECK (status IN ('PENDING', 'SYNCING', 'SYNCED', 'FAILED'));

UPDATE sync_queue
SET table_name = COALESCE(table_name, entity_type),
    record_id = COALESCE(record_id, entity_id),
    payload_json = COALESCE(payload_json, payload),
    error_message = COALESCE(error_message, last_error);

-- 2. Create sync_runs log table
CREATE TABLE IF NOT EXISTS sync_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    trigger_type VARCHAR(20) NOT NULL DEFAULT 'MANUAL' CHECK (trigger_type IN ('AUTO', 'MANUAL')),
    records_attempted INTEGER NOT NULL DEFAULT 0,
    records_synced INTEGER NOT NULL DEFAULT 0,
    records_failed INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'SUCCESS' CHECK (status IN ('SUCCESS', 'PARTIAL', 'OFFLINE')),
    notes TEXT,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

-- 3. Indexes
DROP INDEX IF EXISTS idx_sync_queue_pending;
CREATE INDEX idx_sync_queue_pending
    ON sync_queue (shop_id, created_at)
    WHERE status IN ('PENDING', 'FAILED');

CREATE UNIQUE INDEX IF NOT EXISTS idx_sync_queue_idempotency
    ON sync_queue (shop_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sync_runs_shop_started
    ON sync_runs (shop_id, started_at DESC);

-- 4. RLS Policy for sync_runs (sync_queue already has RLS)
ALTER TABLE sync_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_sync_runs ON sync_runs;
CREATE POLICY rls_sync_runs ON sync_runs
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
