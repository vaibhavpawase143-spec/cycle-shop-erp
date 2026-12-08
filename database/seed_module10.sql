-- ============================================================================
-- CyclePro India - Module 10 Optional Seed Data (Accounts, Expenses & Contra)
-- ============================================================================

BEGIN;

SET LOCAL app.current_shop_id = '22222222-2222-4222-8222-222222222201';

-- Mark Main Cash Counter as default and add bank/IFSC metadata on HDFC Current Account
UPDATE accounts
SET account_name = 'Main Cash Counter', is_default = TRUE, sync_status = 'SYNCED'
WHERE id = '55555555-5555-4555-8555-555555555501';

UPDATE accounts
SET account_name = 'Shop UPI QR', upi_id = 'pawarcycles@okicici', sync_status = 'SYNCED'
WHERE id = '55555555-5555-4555-8555-555555555502';

UPDATE accounts
SET account_name = 'HDFC Current Account', bank_name = 'HDFC Bank', account_no = '50200088112233', ifsc_code = 'HDFC0000123', sync_status = 'SYNCED'
WHERE id = '55555555-5555-4555-8555-555555555503';

-- Ensure default expense categories exist for seeded shop
INSERT INTO expense_categories (id, shop_id, category_name, is_default, is_active, sync_status)
VALUES
    ('dededede-dede-4ded-8ded-dedededede01', '22222222-2222-4222-8222-222222222201', 'Shop Rent', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede02', '22222222-2222-4222-8222-222222222201', 'Electricity Bill', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede03', '22222222-2222-4222-8222-222222222201', 'Staff Salary & Tea/Snacks', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede04', '22222222-2222-4222-8222-222222222201', 'Transport & Hamali', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede05', '22222222-2222-4222-8222-222222222201', 'Cycle Fitting & Puncture/Tools', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede06', '22222222-2222-4222-8222-222222222201', 'Marketing & Printing', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede07', '22222222-2222-4222-8222-222222222201', 'Telephone & Internet', TRUE, TRUE, 'SYNCED'),
    ('dededede-dede-4ded-8ded-dedededede08', '22222222-2222-4222-8222-222222222201', 'Miscellaneous', TRUE, TRUE, 'SYNCED')
ON CONFLICT (shop_id, category_name) DO NOTHING;

-- Sample Recurring Shop Rent & Electricity Expense
INSERT INTO expenses (
    id, shop_id, firm_id, account_id, category_id, category, expense_date,
    amount, gst_applicable, gst_rate, gst_amount, total_amount,
    payment_mode, is_recurring, recurrence_rule, next_due_date,
    description, remarks, created_by, sync_status
) VALUES
    (
        'edededed-eded-4ede-8ede-ededededed01',
        '22222222-2222-4222-8222-222222222201',
        '33333333-3333-4333-8333-333333333301',
        '55555555-5555-4555-8555-555555555503',
        'dededede-dede-4ded-8ded-dedededede01',
        'Shop Rent',
        CURRENT_DATE - 28,
        18000.00, FALSE, 0.00, 0.00, 18000.00,
        'BANK_TRANSFER', TRUE, 'MONTHLY', CURRENT_DATE + 2,
        'Monthly showroom rent (Laxmi Road)', 'Monthly showroom rent (Laxmi Road)',
        '44444444-4444-4444-8444-444444444411', 'SYNCED'
    )
ON CONFLICT (id) DO NOTHING;

COMMIT;
