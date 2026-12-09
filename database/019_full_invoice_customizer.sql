-- ============================================================================
-- CyclePro India - Migration 017 (Full Dynamic Invoice Template Customizer)
-- Upgrades Module 14 (invoice_templates) & Module 9 (Dynamic Print Renderer)
-- Multi-Tenant (PostgreSQL RLS via app.current_shop_id), UUID PKs
-- ============================================================================

-- 1. Extend invoice_templates with firm_id, layout_style, and rich config_json
ALTER TABLE invoice_templates
    ADD COLUMN IF NOT EXISTS firm_id UUID REFERENCES firms(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS layout_style VARCHAR(30) NOT NULL DEFAULT 'CLASSIC_BOXED',
    ADD COLUMN IF NOT EXISTS config_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Allow A4, A5, THERMAL_80MM (plus legacy 80MM / 58MM aliases)
ALTER TABLE invoice_templates
    DROP CONSTRAINT IF EXISTS invoice_templates_paper_size_check;
ALTER TABLE invoice_templates
    ADD CONSTRAINT invoice_templates_paper_size_check
    CHECK (paper_size IN ('A4', 'A5', 'THERMAL_80MM', '80MM', '58MM'));

ALTER TABLE invoice_templates
    DROP CONSTRAINT IF EXISTS chk_invoice_templates_layout_style;
ALTER TABLE invoice_templates
    ADD CONSTRAINT chk_invoice_templates_layout_style
    CHECK (layout_style IN ('CLASSIC_BOXED', 'TRADITIONAL_VYAPARI', 'MODERN_CLEAN'));

CREATE INDEX IF NOT EXISTS idx_invoice_templates_shop_firm_default
    ON invoice_templates (shop_id, firm_id, is_default DESC);

-- Ensure RLS stays active
ALTER TABLE invoice_templates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS rls_invoice_templates ON invoice_templates;
CREATE POLICY rls_invoice_templates ON invoice_templates
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

-- 2. Backfill legacy rows (if any have empty config_json)
UPDATE invoice_templates
SET config_json = jsonb_build_object(
    'branding', jsonb_build_object(
        'logo_position', COALESCE(logo_config_json->>'position', 'LEFT'),
        'logo_url', COALESCE(logo_config_json->>'logo_url', ''),
        'dealer_subtitle', COALESCE(header_footer_json->>'header_subtitle', 'Complete Bicycles & E-Cycles Showroom'),
        'accent_color', '#0F3D91',
        'border_style', 'SOLID',
        'font_family', 'SANS',
        'font_scale', 'MEDIUM'
    ),
    'header_fields', jsonb_build_object(
        'show_gstin', true,
        'show_pan', true,
        'show_email', true,
        'show_second_phone', true,
        'show_state_code', true,
        'invoice_title', COALESCE(header_footer_json->>'header_title', 'TAX INVOICE')
    ),
    'customer_fields', jsonb_build_object(
        'show_customer_address', COALESCE((visible_fields_json->>'show_customer_address')::boolean, true),
        'show_customer_gstin', COALESCE((visible_fields_json->>'show_customer_gstin')::boolean, true),
        'show_salesman', true,
        'show_payment_mode', COALESCE((visible_fields_json->>'show_payment_split')::boolean, true),
        'show_delivery_note', false
    ),
    'columns', jsonb_build_object(
        'sr_no', jsonb_build_object('visible', true, 'label', 'Sr.'),
        'description', jsonb_build_object('visible', true, 'label', 'Bicycle / E-Cycle Particulars'),
        'hsn_code', jsonb_build_object('visible', COALESCE((visible_fields_json->>'show_hsn')::boolean, true), 'label', 'HSN'),
        'frame_number', jsonb_build_object('visible', COALESCE((visible_fields_json->>'show_frame_no')::boolean, true), 'label', 'Frame / Chassis No.'),
        'ecycle_serials', jsonb_build_object('visible', COALESCE((visible_fields_json->>'show_e_cycle_serials')::boolean, true), 'label', 'Battery / Motor No.'),
        'mrp', jsonb_build_object('visible', false, 'label', 'MRP'),
        'qty', jsonb_build_object('visible', true, 'label', 'Qty'),
        'rate', jsonb_build_object('visible', true, 'label', 'Rate'),
        'discount', jsonb_build_object('visible', COALESCE((visible_fields_json->>'show_discount_column')::boolean, true), 'label', 'Disc'),
        'taxable_value', jsonb_build_object('visible', true, 'label', 'Taxable'),
        'gst_split', jsonb_build_object('visible', COALESCE((visible_fields_json->>'show_gst_breakdown')::boolean, true), 'label', 'GST'),
        'line_total', jsonb_build_object('visible', true, 'label', 'Amount'),
        'min_filler_rows', CASE WHEN paper_size IN ('THERMAL_80MM', '80MM', '58MM') THEN 0 ELSE 6 END
    ),
    'footer', jsonb_build_object(
        'show_amount_in_words', true,
        'show_bank_details', COALESCE((visible_fields_json->>'show_bank_details')::boolean, true),
        'show_upi_qr', COALESCE((visible_fields_json->>'show_upi_qr')::boolean, true),
        'upi_id', '',
        'show_previous_udhar', true,
        'show_hsn_summary', true,
        'show_customer_sign', true,
        'show_auth_sign', COALESCE((visible_fields_json->>'show_signatory')::boolean, true),
        'auth_sign_label', COALESCE(header_footer_json->>'signatory_label', 'Authorized Signatory'),
        'terms_lines', CASE
            WHEN COALESCE(terms_and_conditions, '') <> '' THEN regexp_split_to_array(terms_and_conditions, E'\r?\n')
            ELSE ARRAY['1. Complete bicycles & e-cycles sold in PCS only.', '2. Warranty applies as per OEM manufacturer terms.']
        END,
        'footer_greeting', COALESCE(header_footer_json->>'footer_note', 'Thank you for riding with us!')
    )
)
WHERE config_json = '{}'::jsonb OR config_json IS NULL;

-- 3. Seed 3 Ready-to-Use Presets for every existing shop (idempotent)
INSERT INTO invoice_templates (
    id, shop_id, firm_id, template_name, paper_size, layout_style,
    logo_config_json, visible_fields_json, header_footer_json,
    terms_and_conditions, config_json, is_default, sync_status
)
SELECT
    gen_random_uuid(),
    s.id,
    NULL,
    'Classic Boxed GST A4',
    'A4',
    'CLASSIC_BOXED',
    '{"show_logo": true, "position": "LEFT", "logo_size": "MEDIUM", "logo_url": ""}'::jsonb,
    '{"show_hsn": true, "show_frame_no": true, "show_e_cycle_serials": true, "show_warranty": true, "show_bank_details": true, "show_upi_qr": true, "show_payment_split": true, "bilingual_labels": true}'::jsonb,
    '{"header_title": "TAX INVOICE", "header_subtitle": "Complete Bicycles & E-Cycles Showroom", "footer_note": "Thank you for riding with us! Visit again for free first-month tune-up.", "signatory_label": "Authorized Signatory"}'::jsonb,
    E'1. Complete bicycles & e-cycles sold in PCS only.\n2. Warranty valid on manufacturing defects as per brand terms.\n3. Goods once sold will not be taken back without prior inspection.',
    '{
      "branding": {
        "logo_position": "LEFT",
        "logo_url": "",
        "dealer_subtitle": "Complete Bicycles & E-Cycles Showroom",
        "accent_color": "#0F3D91",
        "border_style": "SOLID",
        "font_family": "SANS",
        "font_scale": "MEDIUM"
      },
      "header_fields": {
        "show_gstin": true,
        "show_pan": true,
        "show_email": true,
        "show_second_phone": true,
        "show_state_code": true,
        "invoice_title": "TAX INVOICE"
      },
      "customer_fields": {
        "show_customer_address": true,
        "show_customer_gstin": true,
        "show_salesman": true,
        "show_payment_mode": true,
        "show_delivery_note": false
      },
      "columns": {
        "sr_no": {"visible": true, "label": "Sr."},
        "description": {"visible": true, "label": "Bicycle / E-Cycle Description"},
        "hsn_code": {"visible": true, "label": "HSN"},
        "frame_number": {"visible": true, "label": "Frame / Chassis No."},
        "ecycle_serials": {"visible": true, "label": "Battery / Motor No."},
        "mrp": {"visible": false, "label": "MRP (₹)"},
        "qty": {"visible": true, "label": "Qty"},
        "rate": {"visible": true, "label": "Rate (₹)"},
        "discount": {"visible": true, "label": "Disc (₹)"},
        "taxable_value": {"visible": true, "label": "Taxable"},
        "gst_split": {"visible": true, "label": "GST"},
        "line_total": {"visible": true, "label": "Amount (₹)"},
        "min_filler_rows": 6
      },
      "footer": {
        "show_amount_in_words": true,
        "show_bank_details": true,
        "show_upi_qr": true,
        "upi_id": "",
        "show_previous_udhar": true,
        "show_hsn_summary": true,
        "show_customer_sign": true,
        "show_auth_sign": true,
        "auth_sign_label": "Authorized Signatory",
        "terms_lines": [
          "1. Complete bicycles & e-cycles sold in PCS only.",
          "2. Warranty valid on manufacturing defects as per brand terms.",
          "3. Goods once sold will not be taken back without prior inspection."
        ],
        "footer_greeting": "Thank you for riding with us! Visit again for free first-month tune-up."
      }
    }'::jsonb,
    NOT EXISTS (SELECT 1 FROM invoice_templates it WHERE it.shop_id = s.id AND it.is_default = TRUE),
    'PENDING'
FROM shops s
WHERE NOT EXISTS (
    SELECT 1 FROM invoice_templates it WHERE it.shop_id = s.id AND it.template_name = 'Classic Boxed GST A4'
);

INSERT INTO invoice_templates (
    id, shop_id, firm_id, template_name, paper_size, layout_style,
    logo_config_json, visible_fields_json, header_footer_json,
    terms_and_conditions, config_json, is_default, sync_status
)
SELECT
    gen_random_uuid(),
    s.id,
    NULL,
    'Traditional Vyapari Stationery A4',
    'A4',
    'TRADITIONAL_VYAPARI',
    '{"show_logo": true, "position": "CENTER", "logo_size": "MEDIUM", "logo_url": ""}'::jsonb,
    '{"show_hsn": true, "show_frame_no": true, "show_e_cycle_serials": true, "show_warranty": true, "show_bank_details": true, "show_upi_qr": true, "show_payment_split": true, "bilingual_labels": true}'::jsonb,
    '{"header_title": "CASH / CREDIT MEMO", "header_subtitle": "Authorised Multi-Brand Bicycle & E-Cycle Dealers", "footer_note": "Subject to Local Jurisdiction • Thank you, Visit Again!", "signatory_label": "For Showroom (Proprietor)"}'::jsonb,
    E'1. Goods once sold will not be taken back or exchanged.\n2. Frame & E-Cycle Battery warranty strictly as per company policy.\n3. Interest @ 18% p.a. will be charged on overdue bills.',
    '{
      "branding": {
        "logo_position": "CENTER",
        "logo_url": "",
        "dealer_subtitle": "Authorised Multi-Brand Bicycle & E-Cycle Dealers",
        "accent_color": "#7C2D12",
        "border_style": "DOUBLE",
        "font_family": "SERIF",
        "font_scale": "MEDIUM"
      },
      "header_fields": {
        "show_gstin": true,
        "show_pan": true,
        "show_email": false,
        "show_second_phone": true,
        "show_state_code": true,
        "invoice_title": "CASH / CREDIT MEMO"
      },
      "customer_fields": {
        "show_customer_address": true,
        "show_customer_gstin": true,
        "show_salesman": true,
        "show_payment_mode": true,
        "show_delivery_note": true
      },
      "columns": {
        "sr_no": {"visible": true, "label": "No."},
        "description": {"visible": true, "label": "Particulars (Cycle Model / Make)"},
        "hsn_code": {"visible": true, "label": "HSN"},
        "frame_number": {"visible": true, "label": "Frame / Chassis No."},
        "ecycle_serials": {"visible": true, "label": "Battery / Motor No."},
        "mrp": {"visible": true, "label": "MRP (₹)"},
        "qty": {"visible": true, "label": "Qty"},
        "rate": {"visible": true, "label": "Rate (₹)"},
        "discount": {"visible": true, "label": "Less Disc"},
        "taxable_value": {"visible": false, "label": "Taxable"},
        "gst_split": {"visible": true, "label": "CGST/SGST"},
        "line_total": {"visible": true, "label": "Total (₹)"},
        "min_filler_rows": 8
      },
      "footer": {
        "show_amount_in_words": true,
        "show_bank_details": true,
        "show_upi_qr": true,
        "upi_id": "",
        "show_previous_udhar": true,
        "show_hsn_summary": true,
        "show_customer_sign": true,
        "show_auth_sign": true,
        "auth_sign_label": "For Showroom (Proprietor)",
        "terms_lines": [
          "1. Goods once sold will not be taken back or exchanged.",
          "2. Frame & E-Cycle Battery warranty strictly as per company policy.",
          "3. Interest @ 18% p.a. will be charged on overdue bills."
        ],
        "footer_greeting": "Subject to Local Jurisdiction • Thank you, Visit Again!"
      }
    }'::jsonb,
    FALSE,
    'PENDING'
FROM shops s
WHERE NOT EXISTS (
    SELECT 1 FROM invoice_templates it WHERE it.shop_id = s.id AND it.template_name = 'Traditional Vyapari Stationery A4'
);

INSERT INTO invoice_templates (
    id, shop_id, firm_id, template_name, paper_size, layout_style,
    logo_config_json, visible_fields_json, header_footer_json,
    terms_and_conditions, config_json, is_default, sync_status
)
SELECT
    gen_random_uuid(),
    s.id,
    NULL,
    '80mm Thermal POS Receipt',
    'THERMAL_80MM',
    'MODERN_CLEAN',
    '{"show_logo": true, "position": "CENTER", "logo_size": "SMALL", "logo_url": ""}'::jsonb,
    '{"show_hsn": false, "show_frame_no": true, "show_e_cycle_serials": true, "show_warranty": true, "show_bank_details": false, "show_upi_qr": true, "show_payment_split": true, "bilingual_labels": false}'::jsonb,
    '{"header_title": "RETAIL CASH RECEIPT", "header_subtitle": "Complete Bicycles & E-Cycles", "footer_note": "Thank you for shopping! Ride Safe.", "signatory_label": "Cashier"}'::jsonb,
    E'1. Exchange within 7 days in unused condition.\n2. Warranty valid with original bill only.',
    '{
      "branding": {
        "logo_position": "CENTER",
        "logo_url": "",
        "dealer_subtitle": "Complete Bicycles & E-Cycles",
        "accent_color": "#0F172A",
        "border_style": "NONE",
        "font_family": "MONO",
        "font_scale": "SMALL"
      },
      "header_fields": {
        "show_gstin": true,
        "show_pan": false,
        "show_email": false,
        "show_second_phone": true,
        "show_state_code": false,
        "invoice_title": "RETAIL CASH RECEIPT"
      },
      "customer_fields": {
        "show_customer_address": false,
        "show_customer_gstin": false,
        "show_salesman": true,
        "show_payment_mode": true,
        "show_delivery_note": false
      },
      "columns": {
        "sr_no": {"visible": false, "label": "#"},
        "description": {"visible": true, "label": "Item"},
        "hsn_code": {"visible": false, "label": "HSN"},
        "frame_number": {"visible": true, "label": "Frame No"},
        "ecycle_serials": {"visible": true, "label": "Bat/Mot"},
        "mrp": {"visible": false, "label": "MRP"},
        "qty": {"visible": true, "label": "Qty"},
        "rate": {"visible": true, "label": "Rate"},
        "discount": {"visible": false, "label": "Disc"},
        "taxable_value": {"visible": false, "label": "Taxable"},
        "gst_split": {"visible": false, "label": "GST"},
        "line_total": {"visible": true, "label": "Amt"},
        "min_filler_rows": 0
      },
      "footer": {
        "show_amount_in_words": false,
        "show_bank_details": false,
        "show_upi_qr": true,
        "upi_id": "",
        "show_previous_udhar": true,
        "show_hsn_summary": false,
        "show_customer_sign": false,
        "show_auth_sign": true,
        "auth_sign_label": "Cashier",
        "terms_lines": [
          "1. Exchange within 7 days in unused condition.",
          "2. Warranty valid with original bill only."
        ],
        "footer_greeting": "Thank you for shopping! Ride Safe."
      }
    }'::jsonb,
    FALSE,
    'PENDING'
FROM shops s
WHERE NOT EXISTS (
    SELECT 1 FROM invoice_templates it WHERE it.shop_id = s.id AND it.template_name = '80mm Thermal POS Receipt'
);
