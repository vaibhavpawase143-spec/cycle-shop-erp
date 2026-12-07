-- ============================================================================
-- CyclePro India - Module 14 Optional Seed Data (Settings & Templates)
-- Demo Shop: Pawar Cycle Works (22222222-2222-4222-8222-222222222201)
-- ============================================================================

INSERT INTO shop_settings (shop_id)
SELECT '22222222-2222-4222-8222-222222222201'::uuid
WHERE EXISTS (SELECT 1 FROM shops WHERE id = '22222222-2222-4222-8222-222222222201'::uuid)
ON CONFLICT (shop_id) DO NOTHING;

INSERT INTO invoice_templates (
    id, shop_id, template_name, paper_size,
    logo_config_json, visible_fields_json, header_footer_json,
    terms_and_conditions, is_default, sync_status
)
SELECT
    '99999999-9999-4999-8999-999999999901'::uuid,
    '22222222-2222-4222-8222-222222222201'::uuid,
    'Standard A4 Tax Invoice (Marathi/English)',
    'A4',
    '{"show_logo": true, "position": "LEFT", "logo_size": "MEDIUM", "logo_url": ""}'::jsonb,
    '{
      "show_frame_no": true,
      "show_e_cycle_serials": true,
      "show_hsn": true,
      "show_discount_column": true,
      "show_gst_breakdown": true,
      "show_customer_gstin": true,
      "show_customer_address": true,
      "show_bank_details": true,
      "show_upi_qr": true,
      "show_warranty": true,
      "show_signatory": true,
      "show_payment_split": true,
      "bilingual_labels": true
    }'::jsonb,
    '{
      "header_title": "TAX INVOICE",
      "header_subtitle": "Complete Bicycles & E-Cycles Showroom",
      "tagline": "Authorised Multi-Brand Bicycle & E-Cycle Dealer",
      "jurisdiction_text": "Subject to Sangamner Jurisdiction",
      "footer_note": "Thank you for riding with us! Free 30-day first tune-up included.",
      "signatory_label": "Authorized Signatory",
      "marathi_labels": true
    }'::jsonb,
    '1. Complete bicycles & e-cycles sold in PCS only.\n2. Frame & battery warranty valid as per OEM terms.\n3. Subject to Sangamner Jurisdiction.',
    TRUE,
    'PENDING'
WHERE EXISTS (SELECT 1 FROM shops WHERE id = '22222222-2222-4222-8222-222222222201'::uuid)
  AND NOT EXISTS (
      SELECT 1 FROM invoice_templates WHERE shop_id = '22222222-2222-4222-8222-222222222201'::uuid
  );
