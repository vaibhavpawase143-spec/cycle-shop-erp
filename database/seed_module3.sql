-- ============================================================================
-- CyclePro India - Module 3 Development Seed Data (Pawar Cycle Works)
-- Populates daily_shop_summaries, notices, calendar events, documents & audits
-- ============================================================================

BEGIN;

SET LOCAL app.current_shop_id = '22222222-2222-4222-8222-222222222201';

-- 1. Ensure 7-day trial license exists for seeded shop
INSERT INTO licenses (id, owner_id, shop_id, plan_name, status, trial_starts_at, trial_ends_at)
VALUES (
    'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    '11111111-1111-4111-8111-111111111101',
    '22222222-2222-4222-8222-222222222201',
    'TRIAL_7_DAY',
    'TRIAL',
    NOW() - INTERVAL '1 day',
    NOW() + INTERVAL '6 days'
) ON CONFLICT (shop_id) DO NOTHING;

-- 2. Last 7 days of daily_shop_summaries
INSERT INTO daily_shop_summaries (
    id, shop_id, firm_id, summary_date,
    units_sold, total_sales, total_purchases, total_expenses,
    total_gst, cash_collected, upi_bank_collected, estimated_profit,
    cash_in_hand, closing_stock_count, sync_status
) VALUES
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc01', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE - 6, 3, 42500.00, 28000.00, 1250.00, 4550.00, 18500.00, 24000.00, 6800.00, 42250.00, 14, 'SYNCED'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc02', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE - 5, 2, 26400.00, 0.00, 850.00, 2828.00, 10400.00, 16000.00, 4200.00, 51800.00, 12, 'SYNCED'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc03', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE - 4, 4, 61900.00, 45000.00, 1900.00, 5810.00, 21900.00, 40000.00, 9650.00, 71800.00, 15, 'SYNCED'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc04', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE - 3, 1, 18200.00, 0.00, 600.00, 1950.00, 8200.00, 10000.00, 2600.00, 79400.00, 14, 'SYNCED'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc05', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE - 2, 5, 89500.00, 64000.00, 2400.00, 7920.00, 29500.00, 60000.00, 14300.00, 106500.00, 16, 'SYNCED'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc06', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE - 1, 3, 55700.00, 19500.00, 1100.00, 5120.00, 19700.00, 36000.00, 8750.00, 125100.00, 13, 'PENDING'),
    ('cccccccc-cccc-4ccc-8ccc-cccccccccc07', '22222222-2222-4222-8222-222222222201', '33333333-3333-4333-8333-333333333301', CURRENT_DATE, 2, 45700.00, 0.00, 750.00, 3575.00, 15700.00, 30000.00, 7900.00, 140050.00, 10, 'PENDING')
ON CONFLICT (shop_id, firm_id, summary_date) DO NOTHING;

-- 3. Shop Notices
INSERT INTO shop_notices (id, shop_id, title, content, priority, is_pinned, created_by, expires_at)
VALUES
    ('dddddddd-dddd-4ddd-8ddd-dddddddddd01', '22222222-2222-4222-8222-222222222201', 'GST GSTR-3B Monthly Filing Due', 'Ensure all B2B and B2C sales invoices are verified before 20th of this month.', 'URGENT', TRUE, '44444444-4444-4444-8444-444444444411', NOW() + INTERVAL '15 days'),
    ('dddddddd-dddd-4ddd-8ddd-dddddddddd02', '22222222-2222-4222-8222-222222222201', 'Hero Lectro E-Cycle Demo Units', 'Keep battery charge above 60% on both showroom Hero Lectro C5X demo units.', 'HIGH', FALSE, '44444444-4444-4444-8444-444444444411', NOW() + INTERVAL '30 days')
ON CONFLICT (id) DO NOTHING;

-- 4. Business Calendar Events
INSERT INTO business_calendar_events (id, shop_id, title, event_type, event_date, reminder_flag, notes, created_by)
VALUES
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee01', '22222222-2222-4222-8222-222222222201', 'Hero Cycles Pune Depot Payment Due', 'PAYMENT_DUE', CURRENT_DATE + 3, TRUE, '21-day credit cycle invoice settlement', '44444444-4444-4444-8444-444444444411'),
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee02', '22222222-2222-4222-8222-222222222201', 'GSTR-1 Filing Deadline', 'GST_FILING', CURRENT_DATE + 5, TRUE, 'Upload monthly sales register', '44444444-4444-4444-8444-444444444411'),
    ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeee03', '22222222-2222-4222-8222-222222222201', 'CyclePro Trial Renewal Check', 'LICENSE_RENEWAL', CURRENT_DATE + 6, TRUE, 'Upgrade from 7-day trial to Annual Pro', '44444444-4444-4444-8444-444444444411')
ON CONFLICT (id) DO NOTHING;

-- 5. Sample Shop Documents
INSERT INTO shop_documents (id, shop_id, category, folder_path, file_name, file_url, file_size, version_no, expiry_date)
VALUES
    ('ffffffff-ffff-4fff-8fff-ffffffffff01', '22222222-2222-4222-8222-222222222201', 'GST & Tax', '/GST & Tax', 'GST_Registration_Certificate.pdf', 'data:text/plain;base64,Q3ljbGVQcm8gR1NUIENlcnRpZmljYXRl', 184320, 1, NULL),
    ('ffffffff-ffff-4fff-8fff-ffffffffff02', '22222222-2222-4222-8222-222222222201', 'Shop License', '/Shop License', 'Shop_Act_Gumasta_License.pdf', 'data:text/plain;base64,U2hvcCBBY3QgTGljZW5zZQ==', 245760, 2, CURRENT_DATE + 18)
ON CONFLICT (id) DO NOTHING;

-- 6. Initial Audit Log Entry
INSERT INTO audit_logs (
    id, shop_id, user_id, action, entity_type, entity_id, old_values, new_values,
    module_name, action_type, record_id, old_value_json, new_value_json, ip_address, device_id
) VALUES (
    '99999999-aaaa-4999-8999-999999999901',
    '22222222-2222-4222-8222-222222222201',
    '44444444-4444-4444-8444-444444444411',
    'INITIALIZE',
    'DASHBOARD',
    '22222222-2222-4222-8222-222222222201',
    NULL,
    '{"module": "Module 3", "status": "enabled"}'::jsonb,
    'DASHBOARD',
    'INITIALIZE',
    '22222222-2222-4222-8222-222222222201',
    NULL,
    '{"module": "Module 3", "status": "enabled"}'::jsonb,
    '127.0.0.1',
    'DESKTOP-PUNE-01'
) ON CONFLICT (id) DO NOTHING;

COMMIT;
