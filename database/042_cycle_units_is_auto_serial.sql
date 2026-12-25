-- ============================================================================
-- CyclePro India - Add is_auto_serial flag to cycle_units
-- Matches purchases.controller.js / purchases.service.js (commit f280373)
-- ============================================================================

ALTER TABLE cycle_units
    ADD COLUMN IF NOT EXISTS is_auto_serial BOOLEAN NOT NULL DEFAULT FALSE;
