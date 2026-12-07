-- ============================================================================
-- CyclePro India - Module 6 Optional Seed Data (Sample Purchase & Transport)
-- ============================================================================

BEGIN;

SET LOCAL app.current_shop_id = '22222222-2222-4222-8222-222222222201';

INSERT INTO purchases (
    id, shop_id, firm_id, supplier_id,
    invoice_number, supplier_invoice_no, internal_pur_no,
    purchase_date, invoice_date, place_of_supply, reverse_charge,
    gst_mode, subtotal, discount_amount, freight_forwarding_charges, transport_total,
    taxable_amount, cgst_amount, sgst_amount, igst_amount, gst_total,
    round_off, grand_total, total_amount, payment_terms, paid_amount, balance_amount,
    payment_status, status, created_by, sync_status
) VALUES (
    'abababab-abab-4aba-8aba-ababababab01',
    '22222222-2222-4222-8222-222222222201',
    '33333333-3333-4333-8333-333333333301',
    '88888888-8888-4888-8888-888888888802',
    'HERO-MH-2026-0412',
    'HERO-MH-2026-0412',
    'PUR-20261207-001',
    CURRENT_DATE - 2,
    CURRENT_DATE - 2,
    'Maharashtra',
    FALSE,
    'REGULAR',
    70600.00,
    0.00,
    900.00,
    900.00,
    71500.00,
    2537.00,
    2537.00,
    0.00,
    5074.00,
    0.00,
    76574.00,
    76574.00,
    'Credit',
    25000.00,
    51574.00,
    'PARTIAL',
    'CONFIRMED',
    '44444444-4444-4444-8444-444444444411',
    'SYNCED'
) ON CONFLICT (id) DO NOTHING;

INSERT INTO purchase_items (
    id, shop_id, purchase_id, variant_id, hsn_code, unit_uqc,
    quantity, invoiced_qty, received_qty,
    list_price, discount_percent, purchase_rate, unit_price,
    gst_rate, gst_amount, line_total, total_amount, sync_status
) VALUES
    (
        'abababab-abab-4aba-8aba-ababababab11',
        '22222222-2222-4222-8222-222222222201',
        'abababab-abab-4aba-8aba-ababababab01',
        '77777777-7777-4777-8777-777777777711',
        '87120010', 'PCS',
        2, 2, 2,
        6200.00, 6.45, 5800.00, 5800.00,
        12.00, 1392.00, 12992.00, 12992.00, 'SYNCED'
    ),
    (
        'abababab-abab-4aba-8aba-ababababab12',
        '22222222-2222-4222-8222-222222222201',
        'abababab-abab-4aba-8aba-ababababab01',
        '77777777-7777-4777-8777-777777777715',
        '87120010', 'PCS',
        2, 2, 2,
        31000.00, 4.84, 29500.00, 29500.00,
        5.00, 2950.00, 61950.00, 61950.00, 'SYNCED'
    )
ON CONFLICT (id) DO NOTHING;

INSERT INTO transport_details (
    id, shop_id, purchase_id,
    transporter_name, lr_gr_number, gr_rr_gcn_no, booking_id,
    vehicle_number, vehicle_no, station, destination_city,
    pvt_marka, nag_packages, actual_weight, volumetric_weight, charged_weight,
    freight_amount, freight_mode, pod_status, sync_status
) VALUES (
    'abababab-abab-4aba-8aba-ababababab21',
    '22222222-2222-4222-8222-222222222201',
    'abababab-abab-4aba-8aba-ababababab01',
    'VRL Logistics Ltd',
    'GCN-PUN-88412',
    'GCN-PUN-88412',
    'BK-99201',
    'MH12PQ4421',
    'MH12PQ4421',
    'Pune Timber Market',
    'Pune',
    'PCW-HERO',
    4,
    78.50,
    85.00,
    85.00,
    900.00,
    'To-Pay',
    'PENDING',
    'SYNCED'
) ON CONFLICT (id) DO NOTHING;

-- Link seeded Hero Sprint Next & Lectro units to this purchase for Frame Tracker visibility
UPDATE cycle_units
SET purchase_id = 'abababab-abab-4aba-8aba-ababababab01',
    supplier_id = '88888888-8888-4888-8888-888888888802'
WHERE id IN (
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa09',
    'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa10'
);

COMMIT;
