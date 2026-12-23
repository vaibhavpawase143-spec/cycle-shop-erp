-- ============================================================================
-- CyclePro India - Mobile Companion Sync, Idempotency & Conflict Review
-- ============================================================================

CREATE TABLE IF NOT EXISTS mobile_tx_idempotency (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    client_tx_id VARCHAR(120) NOT NULL,
    tx_type VARCHAR(40) NOT NULL CHECK (tx_type IN ('SALE', 'PAYMENT', 'PURCHASE', 'RETURN', 'STOCK_ADJUST')),
    status VARCHAR(20) NOT NULL DEFAULT 'APPLIED' CHECK (status IN ('APPLIED', 'CONFLICT', 'FAILED')),
    server_entity_id UUID,
    server_ref_no VARCHAR(100),
    response_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, client_tx_id)
);

CREATE TABLE IF NOT EXISTS mobile_conflicts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    client_tx_id VARCHAR(120) NOT NULL,
    tx_type VARCHAR(40) NOT NULL,
    frame_number VARCHAR(120),
    local_ref_no VARCHAR(100),
    reason TEXT NOT NULL,
    payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
    resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    resolution_note TEXT,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_mobile_tx_idemp_shop
    ON mobile_tx_idempotency (shop_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_mobile_conflicts_shop_status
    ON mobile_conflicts (shop_id, status, created_at DESC);

ALTER TABLE mobile_tx_idempotency ENABLE ROW LEVEL SECURITY;
ALTER TABLE mobile_conflicts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_mobile_tx_idempotency ON mobile_tx_idempotency;
CREATE POLICY rls_mobile_tx_idempotency ON mobile_tx_idempotency
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_mobile_conflicts ON mobile_conflicts;
CREATE POLICY rls_mobile_conflicts ON mobile_conflicts
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
