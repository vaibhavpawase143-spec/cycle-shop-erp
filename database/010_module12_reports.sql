-- ============================================================================
-- CyclePro India - Module 12 Migration (Reports & Analytics)
-- ============================================================================

-- 1. Ensure daily_shop_summaries has nullable firm_id and composite index
ALTER TABLE daily_shop_summaries ALTER COLUMN firm_id DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_daily_shop_summaries_shop_date
    ON daily_shop_summaries (shop_id, summary_date DESC);

-- 2. Saved Custom Report Templates
CREATE TABLE IF NOT EXISTS saved_report_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    firm_id UUID REFERENCES firms(id) ON DELETE SET NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    template_name VARCHAR(150) NOT NULL,
    data_source VARCHAR(30) NOT NULL CHECK (
        data_source IN ('SALES', 'PURCHASES', 'STOCK', 'CUSTOMERS', 'SUPPLIERS', 'LEDGER')
    ),
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_shared BOOLEAN NOT NULL DEFAULT TRUE,
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saved_report_templates_shop
    ON saved_report_templates (shop_id, created_at DESC);

ALTER TABLE saved_report_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_saved_report_templates ON saved_report_templates;
CREATE POLICY rls_saved_report_templates ON saved_report_templates
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

-- 3. Fast Reporting SQL Views (Complete Bicycles & E-Cycles ONLY, unit_uqc = 'PCS')
CREATE OR REPLACE VIEW v_stock_ageing_report AS
SELECT
    cu.id AS unit_id,
    cu.shop_id,
    cu.firm_id,
    cu.variant_id,
    cu.frame_number,
    cu.battery_no,
    cu.charger_no,
    cu.motor_no,
    cu.status,
    'PCS'::varchar(10) AS unit_uqc,
    cu.purchase_price,
    cu.gst_amount,
    cu.transport_cost,
    cu.fitting_cost,
    cu.lock_bell_cost,
    cu.landing_cost,
    cu.mrp,
    cu.selling_price,
    (cu.selling_price - cu.landing_cost)::numeric(12, 2) AS estimated_profit,
    EXTRACT(DAY FROM NOW() - cu.created_at)::int AS age_days,
    CASE
        WHEN NOW() - cu.created_at <= INTERVAL '30 days' THEN '0-30 Days'
        WHEN NOW() - cu.created_at <= INTERVAL '60 days' THEN '31-60 Days'
        WHEN NOW() - cu.created_at <= INTERVAL '90 days' THEN '61-90 Days'
        ELSE '90+ Days'
    END AS age_bucket,
    COALESCE(v.sku_code, v.sku) AS sku_code,
    COALESCE(v.size, v.wheel_size) AS size,
    v.color,
    m.name AS model_name,
    m.is_electric,
    m.hsn_code,
    b.name AS brand_name,
    c.name AS category_name,
    cu.created_at
FROM cycle_units cu
JOIN cycle_variants v ON v.id = cu.variant_id
JOIN cycle_models m ON m.id = v.model_id
JOIN brands b ON b.id = m.brand_id
JOIN categories c ON c.id = m.category_id;

CREATE OR REPLACE VIEW v_party_outstanding_report AS
SELECT
    cust.shop_id,
    cust.firm_id,
    'CUSTOMER'::varchar(20) AS party_type,
    cust.id AS party_id,
    COALESCE(cust.customer_code, '') AS party_code,
    COALESCE(cust.full_name, cust.name) AS party_name,
    COALESCE(cust.mobile, cust.phone) AS mobile,
    COALESCE(cust.state, '') AS state,
    cust.current_balance AS outstanding_amount,
    cust.advance_balance AS advance_amount,
    0::int AS credit_days
FROM customers cust
WHERE cust.is_active = TRUE

UNION ALL

SELECT
    sup.shop_id,
    NULL::uuid AS firm_id,
    'SUPPLIER'::varchar(20) AS party_type,
    sup.id AS party_id,
    COALESCE(sup.branch_name, sup.supplier_type) AS party_code,
    sup.name AS party_name,
    COALESCE(sup.phone, '') AS mobile,
    COALESCE(sup.state, '') AS state,
    sup.current_balance AS outstanding_amount,
    0::numeric(14, 2) AS advance_amount,
    sup.credit_days
FROM suppliers sup
WHERE sup.is_active = TRUE;
