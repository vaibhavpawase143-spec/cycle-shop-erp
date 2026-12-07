-- ============================================================================
-- CyclePro India - Module 5 Optional Seed Data (Pawar Cycle Works)
-- ============================================================================

BEGIN;

SET LOCAL app.current_shop_id = '22222222-2222-4222-8222-222222222201';

UPDATE suppliers
SET supplier_name = 'Hero Cycles Distributors Pvt Ltd',
    supplier_type = 'Manufacturer',
    contact_person = 'Manpreet Singh',
    mobile = '9814011223',
    whatsapp = '9814011223',
    pincode = '141003',
    pan = 'AABCH1234D',
    msme_udyam_no = 'UDYAM-PB-12-0045120',
    bank_details_json = '{"bank_name":"HDFC Bank","account_holder":"Hero Cycles Distributors Pvt Ltd","account_no":"50200011223344","ifsc_code":"HDFC0000123","branch":"Ludhiana Main","upi_id":"herocycles@hdfcbank"}'::jsonb,
    opening_balance = 125000.00,
    balance_type = 'PAYABLE',
    sync_status = 'SYNCED'
WHERE id = '88888888-8888-4888-8888-888888888801';

UPDATE suppliers
SET supplier_name = 'Hero Cycles Distributors Pvt Ltd',
    supplier_type = 'Distributor',
    contact_person = 'Suresh Patil',
    mobile = '9823044556',
    whatsapp = '9823044556',
    pincode = '410501',
    pan = 'AABCH1234D',
    msme_udyam_no = 'UDYAM-MH-26-0098112',
    bank_details_json = '{"bank_name":"ICICI Bank","account_holder":"Hero Cycles Pune Regional Depot","account_no":"004505009988","ifsc_code":"ICIC0000045","branch":"Chakan MIDC","upi_id":"heropune@icici"}'::jsonb,
    opening_balance = 45000.00,
    balance_type = 'PAYABLE',
    sync_status = 'SYNCED'
WHERE id = '88888888-8888-4888-8888-888888888802';

-- Link Pune Regional Depot & Ludhiana HO to Hero & Hero Lectro brands
INSERT INTO supplier_brand_map (id, shop_id, supplier_id, company_id, brand_id, is_active, sync_status)
VALUES
    ('88888888-8888-4888-8888-888888888901', '22222222-2222-4222-8222-222222222201', '88888888-8888-4888-8888-888888888801', '66666666-6666-4666-8666-666666666611', '66666666-6666-4666-8666-666666666621', TRUE, 'SYNCED'),
    ('88888888-8888-4888-8888-888888888902', '22222222-2222-4222-8222-222222222201', '88888888-8888-4888-8888-888888888801', '66666666-6666-4666-8666-666666666611', '66666666-6666-4666-8666-666666666622', TRUE, 'SYNCED'),
    ('88888888-8888-4888-8888-888888888903', '22222222-2222-4222-8222-222222222201', '88888888-8888-4888-8888-888888888802', '66666666-6666-4666-8666-666666666611', '66666666-6666-4666-8666-666666666621', TRUE, 'SYNCED')
ON CONFLICT (shop_id, supplier_id, company_id, brand_id) DO NOTHING;

COMMIT;
