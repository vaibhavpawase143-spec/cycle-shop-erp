-- ============================================================================
-- CyclePro India - Module 11 Optional Seed Data (GST Rates & Sample 2B Row)
-- ============================================================================

BEGIN;

SET LOCAL app.current_shop_id = '22222222-2222-4222-8222-222222222201';

INSERT INTO gst_rates (id, shop_id, hsn_code, rate_name, description, cgst_percent, sgst_percent, igst_percent, is_active, sync_status)
VALUES
    ('abab1111-1111-4111-8111-111111111101', '22222222-2222-4222-8222-222222222201', '87120010', 'GST 12% (Bicycles)', 'Complete Bicycles (PCS)', 6.00, 6.00, 12.00, TRUE, 'SYNCED'),
    ('abab1111-1111-4111-8111-111111111102', '22222222-2222-4222-8222-222222222201', '87116010', 'GST 5% (E-Cycles)', 'Electric Cycles / Pedal-Assist (PCS)', 2.50, 2.50, 5.00, TRUE, 'SYNCED'),
    ('abab1111-1111-4111-8111-111111111103', '22222222-2222-4222-8222-222222222201', '87120010', 'GST 5% (Bicycles)', 'Concessional Bicycle Slab (PCS)', 2.50, 2.50, 5.00, TRUE, 'SYNCED'),
    ('abab1111-1111-4111-8111-111111111104', '22222222-2222-4222-8222-222222222201', '87120090', 'GST 18% (Speciality)', 'Performance / Speciality Cycles (PCS)', 9.00, 9.00, 18.00, TRUE, 'SYNCED')
ON CONFLICT (shop_id, hsn_code, igst_percent) DO NOTHING;

COMMIT;
