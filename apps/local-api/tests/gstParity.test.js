const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const salesService = require('../src/services/sales.service');

async function loadMobileTaxModule() {
  const taxPath = path.resolve(__dirname, '../../mobile-app/src/utils/tax.js');
  // Load ESM syntax cleanly even without "type": "module" in apps/mobile-app/package.json
  const source = fs.readFileSync(taxPath, 'utf8');
  const tmpMjs = path.resolve(__dirname, './_tmp_tax_test_loader.mjs');
  fs.writeFileSync(tmpMjs, source, 'utf8');
  try {
    return await import(`${pathToFileURL(tmpMjs).href}?t=${Date.now()}`);
  } finally {
    fs.unlinkSync(tmpMjs);
  }
}

test('Mobile calculateBillTotals matches server calculateSalesTotals across 5%, 12%, 0% GST and paisa cases', async () => {
  const tax = await loadMobileTaxModule();

  const cases = [
    {
      name: 'DRAFT-531387: ₹7,800 @ 5% GST -> ₹8,190.00',
      items: [{ selling_price: 7800, gst_rate: 5 }],
      billingMode: 'GST',
      discountType: 'PERCENT',
      discountValue: 0,
      expectedGrand: 8190,
      expectedGst: 390,
    },
    {
      name: 'DRAFT-316336: ₹7,098 @ 5% GST -> ₹7,452.90',
      items: [{ selling_price: 7098, gst_rate: 5 }],
      billingMode: 'GST',
      discountType: 'PERCENT',
      discountValue: 0,
      expectedGrand: 7452.9,
      expectedGst: 354.9,
    },
    {
      name: '12% model: ₹10,000 @ 12% GST -> ₹11,200.00',
      items: [{ selling_price: 10000, gst_rate: 12 }],
      billingMode: 'GST',
      discountType: 'PERCENT',
      discountValue: 0,
      expectedGrand: 11200,
      expectedGst: 1200,
    },
    {
      name: '0% GST model stays 0% (never coerced to 5% or 12%): ₹8,900 @ 0% -> ₹8,900.00',
      items: [{ selling_price: 8900, gst_rate: 0 }],
      billingMode: 'GST',
      discountType: 'PERCENT',
      discountValue: 0,
      expectedGrand: 8900,
      expectedGst: 0,
    },
    {
      name: 'Missing gst_rate falls back to 5% (HSN 8712), NOT 12%: ₹7,800 -> ₹8,190.00',
      items: [{ selling_price: 7800 }],
      billingMode: 'GST',
      discountType: 'PERCENT',
      discountValue: 0,
      expectedGrand: 8190,
      expectedGst: 390,
    },
    {
      name: 'Discount + GST + mixed rates + paisa rounding parity',
      items: [
        { selling_price: 7800, gst_rate: 5 },
        { selling_price: 7098, gst_rate: 5 },
        { selling_price: 10000, gst_rate: 12 },
      ],
      billingMode: 'GST',
      discountType: 'PERCENT',
      discountValue: 7.5,
      expectedGrand: null,
      expectedGst: null,
    },
    {
      name: 'NON_GST mode forces 0% GST even on 5% unit',
      items: [{ selling_price: 7800, gst_rate: 5 }],
      billingMode: 'NON_GST',
      discountType: 'PERCENT',
      discountValue: 5,
      expectedGrand: 7410,
      expectedGst: 0,
    },
  ];

  for (const tc of cases) {
    const mobile = tax.calculateBillTotals({
      items: tc.items,
      billingMode: tc.billingMode,
      discountType: tc.discountType,
      discountValue: tc.discountValue,
    });
    const server = salesService.calculateSalesTotals({
      lineItems: tc.items,
      billingMode: tc.billingMode,
      intraState: true,
      discountType: tc.discountType,
      discountValue: tc.discountValue,
      splitPayments: {
        cash_amount: mobile.grandTotal,
        upi_amount: 0,
        bank_amount: 0,
        card_amount: 0,
      },
    });

    assert.equal(mobile.subtotal, server.subtotal, `${tc.name} subtotal mismatch`);
    assert.equal(mobile.taxableAmount, server.taxable_amount, `${tc.name} taxable mismatch`);
    assert.equal(mobile.cgstAmount, server.cgst_amount, `${tc.name} CGST mismatch`);
    assert.equal(mobile.sgstAmount, server.sgst_amount, `${tc.name} SGST mismatch`);
    assert.equal(mobile.gstAmount, server.total_tax, `${tc.name} total tax mismatch`);
    assert.equal(mobile.grandTotal, server.grand_total, `${tc.name} grand total mismatch`);
    assert.equal(server.balance_amount, 0, `${tc.name} balance must be 0 when paid mobile grandTotal`);
    assert.equal(server.payment_status, 'PAID', `${tc.name} status must be PAID`);
    if (tc.expectedGrand !== null) {
      assert.equal(mobile.grandTotal, tc.expectedGrand, `${tc.name} expected grand total`);
    }
    if (tc.expectedGst !== null) {
      assert.equal(mobile.gstAmount, tc.expectedGst, `${tc.name} expected gst`);
    }
  }
});

test('recalculateDraftPayload repairs old 12% GST drafts (DRAFT-531387 & DRAFT-316336) cleanly', async () => {
  const tax = await loadMobileTaxModule();

  const fixed531387 = tax.recalculateDraftPayload(
    {
      billing_mode: 'GST',
      discount_type: 'PERCENT',
      discount_value: 0,
      grand_total: 8736,
      paid_amount: 8736,
      split_payments: { cash_amount: 8736, upi_amount: 0, bank_amount: 0, card_amount: 0 },
    },
    [{ cycle_unit_id: 'u1', frame_number: 'MERAKI-1', selling_price: 7800, gst_rate: 5 }]
  );
  assert.equal(fixed531387.totals.grandTotal, 8190);
  assert.equal(fixed531387.paidAmount, 8190);
  assert.equal(fixed531387.payload.split_payments.cash_amount, 8190);
  assert.equal(fixed531387.payload.payments[0].amount, 8190);

  const fixed316336 = tax.recalculateDraftPayload(
    {
      billing_mode: 'GST',
      discount_type: 'PERCENT',
      discount_value: 0,
      grand_total: 7950,
      paid_amount: 7950,
      split_payments: { cash_amount: 0, upi_amount: 7950, bank_amount: 0, card_amount: 0 },
    },
    [{ cycle_unit_id: 'u2', frame_number: 'MERAKI-2', selling_price: 7098, gst_rate: 5 }]
  );
  assert.equal(fixed316336.totals.grandTotal, 7452.9);
  assert.equal(fixed316336.paidAmount, 7452.9);
  assert.equal(fixed316336.payload.split_payments.upi_amount, 7452.9);
  assert.equal(fixed316336.payload.payments[0].mode, 'UPI');
  assert.equal(fixed316336.payload.payments[0].amount, 7452.9);
});

test('applyDefensivePaymentRounding absorbs <= ₹0.50 split drift and <= ₹1.00 single-mode drift, rejects real overpayment', () => {
  // 1. Single-mode ₹0.10 over (₹7,453.00 vs ₹7,452.90) -> clamped cleanly
  const singleTiny = salesService.calculateSalesTotals({
    lineItems: [{ selling_price: 7098, gst_rate: 5 }],
    billingMode: 'GST',
    splitPayments: { upi_amount: 7453 },
  });
  salesService.applyDefensivePaymentRounding(singleTiny);
  assert.equal(singleTiny.grand_total, 7452.9);
  assert.equal(singleTiny.upi_amount, 7452.9);
  assert.equal(singleTiny.paid_amount, 7452.9);
  assert.equal(singleTiny.balance_amount, 0);
  assert.equal(singleTiny.payment_status, 'PAID');

  // 2. Single-mode ₹1.00 over -> clamped cleanly
  const singleOneRupee = salesService.calculateSalesTotals({
    lineItems: [{ selling_price: 7800, gst_rate: 5 }],
    billingMode: 'GST',
    splitPayments: { cash_amount: 8191 },
  });
  salesService.applyDefensivePaymentRounding(singleOneRupee);
  assert.equal(singleOneRupee.cash_amount, 8190);
  assert.equal(singleOneRupee.paid_amount, 8190);

  // 3. Split-mode ₹0.40 over -> clamped cleanly
  const splitTiny = salesService.calculateSalesTotals({
    lineItems: [{ selling_price: 7800, gst_rate: 5 }],
    billingMode: 'GST',
    splitPayments: { cash_amount: 4000.4, upi_amount: 4190 },
  });
  salesService.applyDefensivePaymentRounding(splitTiny);
  assert.equal(splitTiny.cash_amount, 4000);
  assert.equal(splitTiny.upi_amount, 4190);
  assert.equal(splitTiny.paid_amount, 8190);

  // 4. Split-mode ₹0.75 over -> rejected (> ₹0.50 with 2 active modes)
  const splitBig = salesService.calculateSalesTotals({
    lineItems: [{ selling_price: 7800, gst_rate: 5 }],
    billingMode: 'GST',
    splitPayments: { cash_amount: 4000.75, upi_amount: 4190 },
  });
  assert.throws(
    () => salesService.applyDefensivePaymentRounding(splitBig),
    (err) => err.statusCode === 400 && /Expected GST rate\(s\): 5%/.test(err.message)
  );

  // 5. Real mismatch (old 12% paid ₹8,736 vs server 5% ₹8,190) -> rejected with expected GST rate
  const mismatch = salesService.calculateSalesTotals({
    lineItems: [{ selling_price: 7800, gst_rate: 5 }],
    billingMode: 'GST',
    splitPayments: { cash_amount: 8736 },
  });
  assert.throws(
    () => salesService.applyDefensivePaymentRounding(mismatch),
    (err) =>
      err.statusCode === 400 &&
      /₹8736\.00/.test(err.message) &&
      /₹8190\.00/.test(err.message) &&
      /Expected GST rate\(s\): 5%/.test(err.message)
  );
});
