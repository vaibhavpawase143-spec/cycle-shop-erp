const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const salesService = require('../src/services/sales.service');

async function loadMobileEsm(relPath, tag) {
  const fullPath = path.resolve(__dirname, relPath);
  const src = fs.readFileSync(fullPath, 'utf8');
  const tmpMjs = path.resolve(path.dirname(fullPath), `./_tmp_${tag}.mjs`);
  fs.writeFileSync(tmpMjs, src, 'utf8');
  try {
    return await import(`${pathToFileURL(tmpMjs).href}?t=${Date.now()}`);
  } finally {
    fs.unlinkSync(tmpMjs);
  }
}

test('POS calculation parity: 5% default, item disc, bill disc (₹/%), fitting charge, auto round-off, split payment', async () => {
  const tax = await loadMobileEsm('../../mobile-app/src/utils/tax.js', 'pos_tax');

  // 1. ₹7,800 @ 5% GST -> ₹8,190.00
  const c1 = tax.calculateBillTotals({ items: [{ selling_price: 7800, gst_rate: 5 }], billingMode: 'GST' });
  assert.equal(c1.grandTotal, 8190);
  assert.equal(c1.gstAmount, 390);

  // 2. ₹7,098 @ 5% GST -> ₹7,452.90 (and autoRoundOff -> ₹7,453.00 with +0.10 roundOff)
  const c2 = tax.calculateBillTotals({
    items: [{ selling_price: 7098, gst_rate: 5 }],
    billingMode: 'GST',
    autoRoundOff: true,
  });
  assert.equal(c2.preRoundTotal, 7452.9);
  assert.equal(c2.roundOff, 0.1);
  assert.equal(c2.grandTotal, 7453);

  // 3. Item discount + Bill discount (₹) + Fitting charge + 5% GST parity with server
  const lineItems = [
    { selling_price: 10000, item_discount: 500, qty: 1, gst_rate: 5 },
    { selling_price: 7800, item_discount: 200, qty: 1, gst_rate: 5 },
  ];
  const mFlat = tax.calculateBillTotals({
    items: lineItems,
    billingMode: 'GST',
    discountType: 'FLAT',
    discountValue: 300,
    additionalCharges: 250,
    autoRoundOff: true,
  });
  const sFlat = salesService.calculateSalesTotals({
    lineItems,
    billingMode: 'GST',
    intraState: true,
    discountType: 'FLAT',
    discountValue: 300,
    additionalCharges: 250,
    roundOff: mFlat.roundOff,
    splitPayments: { cash_amount: 10000, upi_amount: 5000, bank_amount: 2000 },
  });
  assert.equal(mFlat.subtotal, sFlat.subtotal);
  assert.equal(mFlat.discountAmount, sFlat.total_discount);
  assert.equal(mFlat.taxableAmount, sFlat.taxable_amount);
  assert.equal(mFlat.cgstAmount, sFlat.cgst_amount);
  assert.equal(mFlat.sgstAmount, sFlat.sgst_amount);
  assert.equal(mFlat.grandTotal, sFlat.grand_total);

  // 4. Bill discount (%) + Non-GST Bill of Supply
  const mNonGst = tax.calculateBillTotals({
    items: [{ selling_price: 8000, gst_rate: 5 }],
    billingMode: 'NON_GST',
    discountType: 'PERCENT',
    discountValue: 10,
    additionalCharges: 150,
  });
  assert.equal(mNonGst.gstAmount, 0);
  assert.equal(mNonGst.grandTotal, 7350);
});

test('buildBillHtml renders A4, A5, THERMAL_80, THERMAL_58, Vyapari, Non-GST, E-Cycle serials, copies=2, and leaks zero cost/profit', async () => {
  const tpl = await loadMobileEsm('../../mobile-app/src/printing/billTemplate.js', 'bill_tpl');

  const shopProfile = {
    name: 'Pawar <Cycle> Works',
    firm_legal_name: 'Pawar Cycle Works Pvt Ltd',
    firm_address: 'Station Road, Sangamner',
    city: 'Sangamner',
    pincode: '422605',
    phone: '9876543210',
    firm_gstin: '27AABCP1234F1Z5',
    firm_pan: 'AABCP1234F',
    firm_state: 'Maharashtra',
    firm_state_code: '27',
    firm_bank_name: 'State Bank of India',
    firm_account_no: '30991234567',
    firm_ifsc_code: 'SBIN0000455',
    firm_upi_id: 'pawar@sbi',
    firm_jurisdiction_city: 'Sangamner',
  };

  const billData = {
    invoiceNo: 'DRAFT-998877',
    invoiceDate: '2026-12-25T10:30:00.000Z',
    invoiceType: 'RETAIL',
    billingMode: 'GST',
    isOfflineDraft: true,
    salesmanName: 'Rutik Pawar',
    customerName: 'Aarav "Test"',
    phone: '9823011223',
    customerAddress: 'MG Road',
    customerCity: 'Sangamner',
    customerCurrentBalance: 3500,
    items: [
      {
        brand_name: 'Hero Lectro',
        model_name: 'C5X',
        size: '27.5T',
        frame_number: 'HL-C5X-001',
        hsn_code: '87116010',
        battery_no: 'BAT-99201',
        motor_no: 'MOT-55102',
        charger_no: 'CHG-1102',
        qty: 1,
        selling_price: 28000,
        purchase_price: 21000,
        landing_cost: 21500,
        cost_price: 21500,
        profit: 6500,
        item_discount: 500,
        gst_rate: 5,
        gst_amount: 1375,
        line_total: 28875,
      },
    ],
    subtotal: 28000,
    discountAmount: 500,
    additionalCharges: 250,
    cgstAmount: 687.5,
    sgstAmount: 687.5,
    gstTotal: 1375,
    roundOff: 0,
    grandTotal: 29125,
    paidAmount: 20000,
    balanceAmount: 9125,
    splitPayments: { cash_amount: 10000, upi_amount: 10000, bank_amount: 0 },
  };

  for (const format of ['A4', 'A5', 'THERMAL_80', 'THERMAL_58']) {
    const html = tpl.buildBillHtml(billData, shopProfile, {
      paperFormat: format,
      templateId: 'classic_boxed_gst_a4',
      showEcycleSerials: true,
      showGstBreakup: true,
      showTerms: true,
      copies: format === 'A4' ? 2 : 1,
    });
    assert.ok(html.includes('TAX INVOICE'), `${format} missing TAX INVOICE`);
    assert.ok(html.includes('DRAFT - Pending Sync'), `${format} missing offline draft badge`);
    assert.ok(html.includes('HL-C5X-001'), `${format} missing frame number`);
    assert.ok(html.includes('BAT-99201') && html.includes('MOT-55102') && html.includes('CHG-1102'), `${format} missing E-Cycle serials`);
    assert.ok(html.includes('27AABCP1234F1Z5'), `${format} missing GSTIN`);
    assert.ok(html.includes('CASH: ₹10,000') && html.includes('UPI: ₹10,000'), `${format} missing split payment`);
    assert.ok(html.includes('Aarav &quot;Test&quot;'), `${format} failed HTML escaping`);
    assert.ok(html.includes('<svg') && html.includes('aria-label="UPI QR Code"') && html.includes('<path d="M'), `${format} missing scannable inline SVG UPI QR`);
    assert.ok(html.includes('Total Customer Credit') && html.includes('3,500.00'), `${format} missing Total Customer Credit`);
    // STRICT SAFETY: zero cost/profit leakage!
    assert.ok(!html.includes('21,000') && !html.includes('21500') && !html.includes('6,500'), `${format} leaked purchase/profit!`);
    assert.ok(!/undefined|NaN/.test(html), `${format} contains undefined or NaN`);
    if (format === 'A4') {
      assert.ok(html.includes('Fitting / Delivery'), `${format} missing fitting charge`);
      assert.ok(html.includes('Rupees Twenty Nine Thousand One Hundred Twenty Five Only'));
      assert.ok(html.includes('Original for Recipient') && html.includes('Duplicate for Office'));
      assert.ok(html.includes('HSN') && html.includes('CGST') && html.includes('SGST'));
      assert.ok(html.includes('Amount Chargeable (In Words)'));
      assert.ok(html.includes('Bank Details') && html.includes('SBIN0000455'));
      assert.ok(html.includes('Customer&#39;s Signature') && html.includes('Authorized Signatory'));
      assert.ok(html.includes('2.5%+2.5%'), 'A4 missing CGST/SGST split % under GST column');
    }
    if (format === 'THERMAL_80') assert.ok(html.includes('width:80mm'));
    if (format === 'THERMAL_58') assert.ok(html.includes('width:58mm'));
  }

  // Marathi print parity test
  const mrHtml = tpl.buildBillHtml(billData, shopProfile, {
    paperFormat: 'A4',
    printLanguage: 'mr',
    templateId: 'classic_boxed_gst_a4',
    showEcycleSerials: true,
    showGstBreakup: true,
    showTerms: true,
  });
  assert.ok(mrHtml.includes('कर पावती / टॅक्स इनव्हॉइस'), 'Marathi TAX INVOICE missing');
  assert.ok(mrHtml.includes('ग्राहक तपशील'), 'Marathi billTo missing');
  assert.ok(mrHtml.includes('अक्षरी रक्कम'), 'Marathi amountInWords label missing');
  assert.ok(mrHtml.includes('रुपये एकोणतीस हजार एकशे पंचवीस फक्त'), 'Marathi words conversion mismatch');
  assert.ok(mrHtml.includes('बॅटरी: BAT-99201') && mrHtml.includes('मोटर: MOT-55102'), 'Marathi E-Cycle labels missing');
  assert.ok(mrHtml.includes('ग्राहकाची स्वाक्षरी'), 'Marathi customer sign missing');
  assert.ok(mrHtml.includes('UPI द्वारे भरा'), 'Marathi Pay via UPI missing');
  assert.ok(mrHtml.includes('ग्राहकाची एकूण उधारी'), 'Marathi Total Customer Credit missing');

  // Non-GST Bill + Vyapari template + serials/terms hidden
  const nonGstHtml = tpl.buildBillHtml(
    { ...billData, billingMode: 'NON_GST', isOfflineDraft: false, gstTotal: 0, cgstAmount: 0, sgstAmount: 0 },
    shopProfile,
    { paperFormat: 'A4', templateId: 'traditional_vyapari_a4', showEcycleSerials: false, showGstBreakup: true, showTerms: false }
  );
  assert.ok(nonGstHtml.includes('CASH / CREDIT MEMO'));
  assert.ok(nonGstHtml.includes('|| Shree ||'));
  assert.ok(!nonGstHtml.includes('BAT-99201'), 'Must hide E-Cycle serials when toggle is false');
  assert.ok(!nonGstHtml.includes('CGST + SGST:'), 'Must hide CGST+SGST on Non-GST bill');
  assert.ok(!nonGstHtml.includes('Terms &amp; Conditions:'), 'Must hide Terms when toggle is false');

  // Synced Desktop EXE custom invoice_template config honored verbatim
  const syncedExeTpl = {
    id: 'exe-tpl-1',
    template_name: 'Custom EXE Bill',
    paper_size: 'A4',
    layout_style: 'CLASSIC_BOXED',
    is_default: true,
    config_json: {
      branding: { accent_color: '#0d9488', logo_position: 'RIGHT', border_style: 'DOUBLE' },
      header_fields: { invoice_title: 'SHOWROOM TAX BILL', show_gstin: true },
      columns: { mrp: { visible: true, label: 'MRP (₹)' }, min_filler_rows: 4 },
      footer: { upi_id: 'custom@okicici', auth_sign_label: 'Proprietor Sign' },
    },
  };
  const exeHtml = tpl.buildBillHtml(billData, shopProfile, {
    paperFormat: 'A4',
    templateConfig: syncedExeTpl,
    showEcycleSerials: true,
    showGstBreakup: true,
    showTerms: true,
  });
  assert.ok(exeHtml.includes('SHOWROOM TAX BILL'));
  assert.ok(exeHtml.includes('#0d9488'));
  assert.ok(exeHtml.includes('custom@okicici'));
  assert.ok(exeHtml.includes('Proprietor Sign'));
  assert.ok(exeHtml.includes('MRP (₹)'));
  assert.ok((exeHtml.match(/height:24px;/g) || []).length === 3, 'Expected 3 filler rows for min_filler_rows=4 with 1 item');
});
