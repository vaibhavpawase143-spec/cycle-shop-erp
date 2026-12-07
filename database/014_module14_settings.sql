-- ============================================================================
-- CyclePro India - Module 14 Migration (Software Settings & Configuration)
-- Multi-Tenant (RLS via app.current_shop_id), Offline-First, UUID PKs
-- Scope: Complete Bicycles & E-Cycles ONLY (unit_uqc = 'PCS')
-- ============================================================================

-- 1. Extend shops profile table for Module 14 Shop Profile section
ALTER TABLE shops
    ADD COLUMN IF NOT EXISTS legal_name VARCHAR(200),
    ADD COLUMN IF NOT EXISTS whatsapp_no VARCHAR(20),
    ADD COLUMN IF NOT EXISTS district VARCHAR(100),
    ADD COLUMN IF NOT EXISTS logo_url TEXT,
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE shops
SET legal_name = COALESCE(legal_name, name)
WHERE legal_name IS NULL;

-- 2. Shop-level Master Configuration (1 row per shop)
CREATE TABLE IF NOT EXISTS shop_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL UNIQUE REFERENCES shops(id) ON DELETE CASCADE,
    general_config_json JSONB NOT NULL DEFAULT '{
        "startup_screen": "/dashboard",
        "default_financial_year": "2026-27",
        "auto_logout_minutes": 0,
        "barcode_scanner_mode": "USB_HID",
        "default_unit": "PCS",
        "currency": "INR"
    }'::jsonb,
    billing_config_json JSONB NOT NULL DEFAULT '{
        "default_billing_mode": "GST",
        "default_invoice_type": "RETAIL",
        "prefixes": {"retail": "RET-", "wholesale": "WHO-", "purchase": "PUR-", "quotation": "QUO-"},
        "starting_sequences": {"retail": 1, "wholesale": 1, "purchase": 1, "quotation": 1},
        "round_off_rule": "NEAREST",
        "mandatory_frame_no": true,
        "allow_negative_stock": false,
        "walkin_customer_default": true,
        "default_warranty_months": 12
    }'::jsonb,
    printer_config_json JSONB NOT NULL DEFAULT '{
        "default_paper_size": "A4",
        "default_printer_name": "Microsoft Print to PDF",
        "auto_print_after_save": false,
        "print_copies": 1,
        "thermal_cut_mode": "PARTIAL",
        "margins_mm": {"top": 8, "right": 8, "bottom": 8, "left": 8}
    }'::jsonb,
    offline_sync_config_json JSONB NOT NULL DEFAULT '{
        "offline_mode_enabled": true,
        "auto_sync_interval_sec": 60,
        "sync_on_startup": true,
        "sync_on_exit": true,
        "conflict_strategy": "SERVER_TIMESTAMP_WINS",
        "local_cache_retention_days": 90
    }'::jsonb,
    approval_rules_json JSONB NOT NULL DEFAULT '{
        "require_owner_bill_cancel": true,
        "require_owner_high_discount": true,
        "high_discount_threshold_percent": 10,
        "require_owner_stock_adjustment": true,
        "require_owner_backdated_entry": true,
        "require_owner_purchase_return_edit": true
    }'::jsonb,
    regional_config_json JSONB NOT NULL DEFAULT '{
        "language": "en",
        "date_format": "DD/MM/YYYY",
        "time_format": "12H",
        "number_format": "en-IN",
        "currency_symbol": "₹",
        "timezone": "Asia/Kolkata"
    }'::jsonb,
    notification_config_json JSONB NOT NULL DEFAULT '{
        "in_app": {
            "low_stock_alert": true,
            "low_stock_threshold_pcs": 3,
            "auto_backup_status": true,
            "document_expiry_alert": true,
            "calendar_expense_reminders": true
        },
        "whatsapp_sms": {
            "enabled": false,
            "bill_share_enabled": false,
            "bill_share_template": "Namaskar {{customer_name}}, thank you for buying from {{shop_name}}! Invoice {{invoice_no}} Total: ₹{{grand_total}}.",
            "payment_reminder_enabled": false,
            "payment_reminder_template": "Namaskar {{customer_name}}, gentle reminder from {{shop_name}} for pending balance ₹{{balance_amount}} (Inv {{invoice_no}})."
        }
    }'::jsonb,
    advanced_config_json JSONB NOT NULL DEFAULT '{
        "debug_logs_enabled": false,
        "local_db_display_path": "PostgreSQL Local Cluster (cyclepro_erp)",
        "audit_retention_days": 1095,
        "factory_reset_locked": true
    }'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

-- 3. Individual User UI & Personal Preferences (per shop_id + user_id)
CREATE TABLE IF NOT EXISTS user_preferences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    language VARCHAR(10) NOT NULL DEFAULT 'en'
        CHECK (language IN ('en', 'mr')),
    theme VARCHAR(20) NOT NULL DEFAULT 'light'
        CHECK (theme IN ('light', 'dark', 'system')),
    font_size VARCHAR(20) NOT NULL DEFAULT 'medium'
        CHECK (font_size IN ('small', 'medium', 'large')),
    ui_density VARCHAR(20) NOT NULL DEFAULT 'comfortable'
        CHECK (ui_density IN ('compact', 'comfortable')),
    dashboard_layout_json JSONB NOT NULL DEFAULT '{"show_kpis": true, "show_charts": true, "compact_cards": false}'::jsonb,
    notification_prefs_json JSONB NOT NULL DEFAULT '{"sound_enabled": true, "desktop_toasts": true}'::jsonb,
    shortcuts_json JSONB NOT NULL DEFAULT '{
        "new_sale": "F2",
        "new_purchase": "F4",
        "quick_search": "Ctrl+K",
        "open_settings": "Ctrl+,"
    }'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED')),
    UNIQUE (shop_id, user_id)
);

-- 4. Verify & extend invoice_templates (originally created in Module 9)
CREATE TABLE IF NOT EXISTS invoice_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    template_name VARCHAR(120) NOT NULL,
    paper_size VARCHAR(20) NOT NULL DEFAULT 'A4' CHECK (paper_size IN ('A4', '80MM', '58MM')),
    logo_config_json JSONB NOT NULL DEFAULT '{"show_logo": true, "position": "LEFT", "logo_size": "MEDIUM", "logo_url": ""}'::jsonb,
    visible_fields_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    header_footer_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    terms_and_conditions TEXT,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'))
);

-- 5. Indexes
CREATE INDEX IF NOT EXISTS idx_shop_settings_shop
    ON shop_settings (shop_id);

CREATE INDEX IF NOT EXISTS idx_user_preferences_shop_user
    ON user_preferences (shop_id, user_id);

CREATE INDEX IF NOT EXISTS idx_invoice_templates_shop_default
    ON invoice_templates (shop_id, is_default DESC);

CREATE INDEX IF NOT EXISTS idx_invoice_templates_shop_paper
    ON invoice_templates (shop_id, paper_size, is_default DESC);

-- 6. PostgreSQL Row-Level Security (RLS) Policies
ALTER TABLE shop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_shop_settings ON shop_settings;
CREATE POLICY rls_shop_settings ON shop_settings
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_user_preferences ON user_preferences;
CREATE POLICY rls_user_preferences ON user_preferences
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_invoice_templates ON invoice_templates;
CREATE POLICY rls_invoice_templates ON invoice_templates
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
