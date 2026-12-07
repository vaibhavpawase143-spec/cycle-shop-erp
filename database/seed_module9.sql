-- ============================================================================
-- CyclePro India - Module 9 Optional Seed Data (Invoice Templates & Quotation)
-- ============================================================================

BEGIN;

SET LOCAL app.current_shop_id = '22222222-2222-4222-8222-222222222201';

-- 1. Default A4 & 80mm Thermal Templates
INSERT INTO invoice_templates (
    id, shop_id, template_name, paper_size, is_default, sync_status
) VALUES
    (
        'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd01',
        '22222222-2222-4222-8222-222222222201',
        'Standard A4 Tax Invoice',
        'A4',
        TRUE,
        'SYNCED'
    ),
    (
        'cdcdcdcd-cdcd-4cdc-8cdc-cdcdcdcdcd02',
        '22222222-2222-4222-8222-222222222201',
        'Fast POS 80mm Thermal Receipt',
        '80MM',
        FALSE,
        'SYNCED'
    )
ON CONFLICT (id) DO NOTHING;

-- 2. Ensure UPI & Bank Accounts exist alongside Main Cash Counter
INSERT INTO accounts (id, shop_id, firm_id, name, account_type, opening_balance, current_balance)
VALUES
    ('55555555-5555-4555-8555-555555555502', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', 'Shop UPI QR', 'UPI', 0.00, 0.00),
    ('55555555-5555-4555-8555-555555555503', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', 'HDFC Current Account', 'BANK', 50000.00, 50000.00)
ON CONFLICT (shop_id, firm_id, name) DO NOTHING;

-- 3. Sample Open Quotation
INSERT INTO quotations (
    id, shop_id, quotation_no, customer_id, quotation_date, valid_until, items_json, grand_total, notes, status, created_by, sync_status
) VALUES (
    'efefefef-efef-4efe-8efe-efefefefef01',
    '22222222-2222-4222-8222-222222222201',
    'QUO-20261207-001',
    '99999999-9999-4999-8999-999999999901',
    CURRENT_DATE,
    CURRENT_DATE + 7,
    '[{"variant_id":"77777777-7777-4777-8777-777777777715","model_name":"Hero Lectro C5X","sku":"LECTRO-C5X-275-GRN","qty":1,"selling_price":37500,"gst_rate":5,"line_total":37500}]'::jsonb,
    37500.00,
    'Customer requested 7-day quote for Hero Lectro C5X E-Cycle',
    'OPEN',
    '44444444-4444-4444-8444-444444444411',
    'SYNCED'
) ON CONFLICT (shop_id, quotation_no) DO NOTHING;

COMMIT;
