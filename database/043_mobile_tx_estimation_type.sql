-- ============================================================================
-- CyclePro India - Allow ESTIMATION tx_type in mobile_tx_idempotency
-- ============================================================================

ALTER TABLE mobile_tx_idempotency
    DROP CONSTRAINT IF EXISTS mobile_tx_idempotency_tx_type_check;

ALTER TABLE mobile_tx_idempotency
    ADD CONSTRAINT mobile_tx_idempotency_tx_type_check
    CHECK (tx_type IN ('SALE', 'PAYMENT', 'PURCHASE', 'RETURN', 'STOCK_ADJUST', 'ESTIMATION'));
