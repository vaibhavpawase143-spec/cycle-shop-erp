-- ============================================================================
-- CyclePro India - Module 18 Migration (Firm Management & Multi-Firm Billing)
-- ============================================================================

ALTER TABLE firms
    ADD COLUMN IF NOT EXISTS pan VARCHAR(10),
    ADD COLUMN IF NOT EXISTS msme_udyam_no VARCHAR(30),
    ADD COLUMN IF NOT EXISTS bank_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS account_no VARCHAR(50),
    ADD COLUMN IF NOT EXISTS ifsc_code VARCHAR(15),
    ADD COLUMN IF NOT EXISTS upi_id VARCHAR(120),
    ADD COLUMN IF NOT EXISTS invoice_prefix_retail VARCHAR(30) NOT NULL DEFAULT 'RET-',
    ADD COLUMN IF NOT EXISTS invoice_prefix_wholesale VARCHAR(30) NOT NULL DEFAULT 'WHL-',
    ADD COLUMN IF NOT EXISTS purchase_prefix VARCHAR(30) NOT NULL DEFAULT 'PUR-',
    ADD COLUMN IF NOT EXISTS jurisdiction_city VARCHAR(100),
    ADD COLUMN IF NOT EXISTS stamp_url TEXT,
    ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_firms_owner ON firms (owner_id);
CREATE INDEX IF NOT EXISTS idx_shop_firm_map_shop_firm ON shop_firm_map (shop_id, firm_id);
