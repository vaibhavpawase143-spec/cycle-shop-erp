function pdfEscape(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === '₹') return 'INR ';
      if (ch === '—' || ch === '–') return '-';
      if (ch === '•') return '*';
      if (ch === '©') return '(c)';
      if (ch === '→') return '->';
      if (ch === '×') return 'x';
      return ' ';
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function getInvoicePdfFilename(invoice = {}, fallbackId = 'INVOICE') {
  const raw = String(invoice?.invoice_no || invoice?.invoice_number || fallbackId || 'INVOICE').trim();
  const safe = raw.replace(/[\\/]+/g, '_').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^_+|_+$/g, '') || 'INVOICE';
  return `CyclePro_${safe}.pdf`;
}

function numberToIndianWords(num) {
  const n = Math.round(Math.abs(Number(num) || 0));
  if (n === 0) return 'Zero Rupees Only';
  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const twoDigits = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ''}`);
  const threeDigits = (x) => {
    const h = Math.floor(x / 100);
    const rem = x % 100;
    return `${h ? `${ones[h]} Hundred${rem ? ' ' : ''}` : ''}${rem ? twoDigits(rem) : ''}`;
  };
  let rem = n;
  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  const parts = [];
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rem) parts.push(threeDigits(rem));
  return `Rupees ${parts.join(' ')} Only`;
}

function fmtNum(v) {
  return Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtCompact(v) {
  const n = Number(v || 0);
  return Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function buildPaymentStatusLabel(invoice = {}) {
  const status = String(invoice.payment_status || 'PAID').toUpperCase();
  const parts = [];
  if (Array.isArray(invoice.payments) && invoice.payments.length > 0) {
    const byMode = {};
    for (const p of invoice.payments) {
      const mode = String(p.payment_mode || p.mode || p.account_name || 'CASH').trim().toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 8) || 'CASH';
      byMode[mode] = (byMode[mode] || 0) + Number(p.amount || 0);
    }
    for (const [m, amt] of Object.entries(byMode)) {
      if (amt > 0) parts.push(`${m}: INR ${fmtCompact(amt)}`);
    }
  } else if (invoice.custom_field_values?.split_payments && typeof invoice.custom_field_values.split_payments === 'object') {
    const sp = invoice.custom_field_values.split_payments;
    for (const [k, label] of [['cash_amount', 'CASH'], ['upi_amount', 'UPI'], ['card_amount', 'CARD'], ['bank_amount', 'BANK']]) {
      const amt = Number(sp[k] || 0);
      if (amt > 0) parts.push(`${label}: INR ${fmtCompact(amt)}`);
    }
  } else if (Number(invoice.paid_amount || 0) > 0 && status === 'PAID') {
    parts.push(`CASH: INR ${fmtCompact(invoice.paid_amount)}`);
  }
  return parts.length > 0 ? `${status} (${parts.join(', ')})` : status;
}

function buildClassicBoxedHtml(invoice = {}) {
  const esc = (v) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  const firmName = invoice.firm_legal_name || invoice.firm_trade_name || invoice.shop_legal_name || invoice.shop_name || 'CyclePro Showroom';
  const invNo = invoice.invoice_no || invoice.invoice_number || 'INVOICE';
  const isGst = String(invoice.billing_mode || 'GST').toUpperCase() === 'GST';
  const statusLabel = buildPaymentStatusLabel(invoice).replace(/INR /g, '₹');
  const items = Array.isArray(invoice.items) && invoice.items.length > 0
    ? invoice.items
    : Array.isArray(invoice.custom_field_values?.spare_part_items)
    ? invoice.custom_field_values.spare_part_items
    : [];
  const rowsHtml = items
    .map((it, i) => {
      const qty = Number(it.qty || it.quantity || 1);
      const rate = Number(it.selling_price || it.unit_price || 0);
      const disc = Number(it.item_discount || it.discount_amount || 0);
      const gstRate = isGst ? Number(it.gst_rate || 0) : 0;
      const lineTot = Number(it.line_total ?? Math.max(0, qty * rate - disc));
      const taxable = Number(it.taxable_value ?? (isGst && gstRate > 0 ? lineTot / (1 + gstRate / 100) : lineTot));
      const batMot = [
        it.e_cycle_serials_json?.battery_no ? `Bat: ${it.e_cycle_serials_json.battery_no}` : '',
        it.e_cycle_serials_json?.motor_no ? `Mot: ${it.e_cycle_serials_json.motor_no}` : '',
      ].filter(Boolean).join('<br/>') || '-';
      return `<tr>
        <td style="text-align:center">${i + 1}</td>
        <td><strong>${esc([it.brand_name, it.model_name_snapshot || it.model_name || it.name || it.part_name || 'Item'].filter(Boolean).join(' '))}</strong></td>
        <td style="text-align:center">${esc(it.hsn_code || '87120010')}</td>
        <td style="font-family:monospace;font-size:9px">${esc(it.frame_number_snapshot || it.frame_number || '-')}</td>
        <td style="font-family:monospace;font-size:8.5px">${batMot}</td>
        <td style="text-align:right">${qty}</td>
        <td style="text-align:right">₹${fmtNum(rate)}</td>
        <td style="text-align:right">₹${fmtNum(disc)}</td>
        <td style="text-align:right">₹${fmtNum(taxable)}</td>
        <td style="text-align:center">${isGst ? `${gstRate}%<br/><span style="font-size:8px;color:#475569">${gstRate / 2}%+${gstRate / 2}%</span>` : '-'}</td>
        <td style="text-align:right"><strong>₹${fmtNum(lineTot)}</strong></td>
      </tr>`;
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"/><style>
    @page{size:A4;margin:8mm}body{font-family:Arial,sans-serif;font-size:10px;color:#0f172a;margin:0}
    .box{border:1.5px solid #0f3d91}.hdr{display:flex;justify-content:space-between;background:#f1f5f9;padding:10px;border-bottom:1.5px solid #0f3d91}
    table{width:100%;border-collapse:collapse}th,td{border:0.75px solid #94a3b8;padding:4px 5px;vertical-align:top}
    th{background:#0f3d91;color:#fff;font-size:8px;text-transform:uppercase}
  </style></head><body><div class="box">
    <div class="hdr"><div><div style="font-size:15px;font-weight:800;color:#0f3d91">${esc(firmName)}</div>
    <div>${esc(invoice.firm_address || invoice.shop_address || '')}</div>
    <div>GSTIN: <strong>${esc(invoice.firm_gstin || invoice.shop_gstin || '-')}</strong> | State: ${esc(invoice.firm_state || invoice.shop_state || '')} (${esc(invoice.firm_state_code || invoice.shop_state_code || '')})</div></div>
    <div style="text-align:right"><div style="font-size:13px;font-weight:800;color:#0f3d91">${isGst ? 'TAX INVOICE' : 'BILL OF SUPPLY'}</div>
    <div><strong>${esc(invNo)}</strong></div><div>${esc(statusLabel)}</div></div></div>
    <table><thead><tr><th>SR.</th><th>BICYCLE / E-CYCLE DESCRIPTION</th><th>HSN</th><th>FRAME / CHASSIS NO.</th><th>BATTERY / MOTOR NO.</th><th>QTY</th><th>RATE</th><th>DISC</th><th>TAXABLE</th><th>GST</th><th>AMOUNT</th></tr></thead>
    <tbody>${rowsHtml}</tbody></table>
  </div></body></html>`;
}

function buildInvoicePdfBuffer(invoice = {}) {
  const firmName = String(invoice.firm_legal_name || invoice.firm_trade_name || invoice.shop_legal_name || invoice.shop_name || 'CyclePro Showroom').trim();
  const firmPhone = String(invoice.firm_phone || invoice.shop_phone || '').trim();
  const firmEmail = String(invoice.firm_email || invoice.shop_email || '').trim();
  const firmGstin = String(invoice.firm_gstin || invoice.shop_gstin || '').trim();
  const firmState = String(invoice.firm_state || invoice.shop_state || '').trim();
  const firmStateCode = String(invoice.firm_state_code || invoice.shop_state_code || '').trim();
  const firmAddr = [
    invoice.firm_address || invoice.shop_address,
    invoice.shop_city,
    invoice.shop_district,
    invoice.shop_pincode ? `- ${invoice.shop_pincode}` : '',
  ].filter(Boolean).join(', ');

  const invNo = String(invoice.invoice_no || invoice.invoice_number || 'INVOICE').trim();
  const invDate = invoice.invoice_date
    ? new Date(invoice.invoice_date).toLocaleDateString('en-IN')
    : new Date().toLocaleDateString('en-IN');
  const invType = String(invoice.invoice_type || 'RETAIL').toUpperCase();
  const billingMode = String(invoice.billing_mode || 'GST').toUpperCase();
  const isGst = billingMode === 'GST';
  const isInterState = Number(invoice.igst_amount || 0) > 0;
  const docTitle = isGst ? 'TAX INVOICE' : 'BILL OF SUPPLY';
  const statusLabel = buildPaymentStatusLabel(invoice);

  const custName = String(invoice.customer_name || 'Walk-in Customer').trim();
  const custPhone = String(invoice.customer_mobile || invoice.customer_phone || '').trim();
  const custAddr = [invoice.customer_address, invoice.customer_city, invoice.customer_state].filter(Boolean).join(', ');
  const custGstin = String(invoice.customer_gstin || '').trim();

  const items = Array.isArray(invoice.items) && invoice.items.length > 0
    ? invoice.items
    : Array.isArray(invoice.custom_field_values?.spare_part_items) && invoice.custom_field_values.spare_part_items.length > 0
    ? invoice.custom_field_values.spare_part_items
    : Array.isArray(invoice.spare_part_items)
    ? invoice.spare_part_items
    : [];

  // A4 Portrait: 595 x 842 pt; inner boxed frame: x=24..571 (width=547pt)
  const L = 24;
  const R = 571;
  const W = R - L; // 547
  const ops = [];

  const drawText = (text, x, yPos, font = 'F1', size = 7.5, rgb = null) => {
    if (rgb) ops.push(`${rgb[0]} ${rgb[1]} ${rgb[2]} rg`);
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x.toFixed(1)} ${yPos.toFixed(1)} Tm (${pdfEscape(text)}) Tj ET`);
    if (rgb) ops.push('0 0 0 rg');
  };
  const drawRight = (text, rightX, yPos, font = 'F1', size = 7.5, rgb = null) => {
    const str = String(text ?? '');
    const approxW = str.length * size * (font === 'F2' ? 0.54 : 0.49);
    drawText(str, Math.max(L + 1.5, rightX - approxW), yPos, font, size, rgb);
  };
  const drawLine = (x1, y1, x2, y2, lw = 0.5, rgb = [0.58, 0.64, 0.72]) => {
    ops.push(`${lw} w ${rgb[0]} ${rgb[1]} ${rgb[2]} RG ${x1.toFixed(1)} ${y1.toFixed(1)} m ${x2.toFixed(1)} ${y2.toFixed(1)} l S 0 0 0 RG`);
  };
  const drawRect = (x, y, w, h, fillRgb = null, stroke = true, lw = 0.6, strokeRgb = [0.06, 0.24, 0.57]) => {
    if (fillRgb) ops.push(`${fillRgb[0]} ${fillRgb[1]} ${fillRgb[2]} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f 0 0 0 rg`);
    if (stroke) ops.push(`${lw} w ${strokeRgb[0]} ${strokeRgb[1]} ${strokeRgb[2]} RG ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S 0 0 0 RG`);
  };

  // Outer Classic Boxed GST A4 Frame
  drawRect(L, 28, W, 788, null, true, 1.1, [0.06, 0.24, 0.57]);

  // Header band
  drawRect(L, 744, W, 72, [0.95, 0.97, 1.0], true, 0.8, [0.06, 0.24, 0.57]);
  drawText(firmName.slice(0, 48), L + 10, 796, 'F2', 14, [0.06, 0.24, 0.57]);
  let hy = 782;
  if (firmAddr) {
    drawText(firmAddr.slice(0, 78), L + 10, hy, 'F1', 7.3, [0.22, 0.28, 0.36]);
    hy -= 10.5;
  }
  const contactLine = [firmPhone ? `Ph: ${firmPhone}` : '', firmEmail ? `Email: ${firmEmail}` : ''].filter(Boolean).join('  |  ');
  if (contactLine) {
    drawText(contactLine.slice(0, 78), L + 10, hy, 'F1', 7.3, [0.22, 0.28, 0.36]);
    hy -= 10.5;
  }
  const taxLine = [
    firmGstin ? `GSTIN: ${firmGstin}` : '',
    firmState ? `State: ${firmState}${firmStateCode ? ` (Code: ${firmStateCode})` : ''}` : '',
  ].filter(Boolean).join('  |  ');
  if (taxLine) drawText(taxLine.slice(0, 80), L + 10, hy, 'F2', 7.5, [0.08, 0.16, 0.28]);

  // Title + status badge (right)
  drawRect(R - 166, 780, 156, 26, [0.06, 0.24, 0.57], false);
  drawText(docTitle, R - 152, 789, 'F2', 11, [1, 1, 1]);
  drawRight('ORIGINAL FOR RECIPIENT', R - 12, 769, 'F2', 6.5, [0.35, 0.42, 0.5]);
  const badgeColor = String(invoice.payment_status || 'PAID').toUpperCase() === 'PAID'
    ? [0.9, 0.98, 0.94]
    : [1.0, 0.96, 0.88];
  const badgeTextColor = String(invoice.payment_status || 'PAID').toUpperCase() === 'PAID'
    ? [0.02, 0.45, 0.32]
    : [0.68, 0.32, 0.03];
  drawRect(R - 196, 749, 186, 15, badgeColor, true, 0.5, badgeTextColor);
  drawRight(statusLabel.slice(0, 40), R - 14, 754, 'F2', 6.3, badgeTextColor);

  // Split buyer Bill To / Invoice Details grid
  const metaTop = 744;
  const metaBot = 682;
  const midX = L + 318;
  drawLine(midX, metaBot, midX, metaTop, 0.7, [0.06, 0.24, 0.57]);
  drawLine(L, metaBot, R, metaBot, 0.7, [0.06, 0.24, 0.57]);

  drawText('BILL TO (BUYER DETAILS)', L + 8, metaTop - 11, 'F2', 6.8, [0.06, 0.24, 0.57]);
  drawText(custName.slice(0, 48), L + 8, metaTop - 23, 'F2', 9);
  if (custPhone) drawText(`Mobile: ${custPhone}`, L + 8, metaTop - 34, 'F1', 7.6, [0.18, 0.24, 0.32]);
  if (custAddr) drawText(custAddr.slice(0, 62), L + 8, metaTop - 44.5, 'F1', 7.2, [0.3, 0.36, 0.44]);
  if (custGstin) drawText(`Buyer GSTIN: ${custGstin}`, L + 8, metaTop - 55, 'F2', 7.2, [0.18, 0.24, 0.32]);

  const metaRows = [
    ['INVOICE NO.', invNo.slice(0, 22)],
    ['INVOICE DATE', invDate],
    ['INVOICE TYPE', `${invType} (${billingMode})`],
    ['PAYMENT STATUS', statusLabel.slice(0, 28)],
  ];
  metaRows.forEach(([k, v], i) => {
    const ry = metaTop - 12 - i * 13.5;
    drawText(k, midX + 8, ry, 'F2', 6.8, [0.35, 0.42, 0.5]);
    drawRight(v, R - 8, ry, i === 0 || i === 3 ? 'F2' : 'F1', 7.2);
  });

  // 11-column Classic Boxed GST table: total width = 547pt
  const colWidths = [18, 114, 38, 64, 66, 22, 40, 30, 45, 54, 56]; // sum = 547
  const colX = [L];
  for (const w of colWidths) colX.push(colX[colX.length - 1] + w);
  const headers = [
    'SR.',
    'BICYCLE / E-CYCLE DESCRIPTION',
    'HSN',
    'FRAME / CHASSIS NO.',
    'BATTERY / MOTOR NO.',
    'QTY',
    'RATE',
    'DISC',
    'TAXABLE',
    'GST',
    'AMOUNT',
  ];

  const tblTop = metaBot;
  const hdrH = 22;
  drawRect(L, tblTop - hdrH, W, hdrH, [0.06, 0.24, 0.57], true, 0.7, [0.06, 0.24, 0.57]);
  headers.forEach((h, i) => {
    const cx = colX[i];
    const cw = colWidths[i];
    if (i > 0) drawLine(cx, tblTop - hdrH, cx, tblTop, 0.4, [0.85, 0.9, 0.98]);
    if (i === 1) {
      drawText('BICYCLE / E-CYCLE', cx + 3, tblTop - 9, 'F2', 5.8, [1, 1, 1]);
      drawText('DESCRIPTION', cx + 3, tblTop - 16.5, 'F2', 5.8, [1, 1, 1]);
    } else if (i === 3) {
      drawText('FRAME /', cx + 3, tblTop - 9, 'F2', 5.7, [1, 1, 1]);
      drawText('CHASSIS NO.', cx + 3, tblTop - 16.5, 'F2', 5.7, [1, 1, 1]);
    } else if (i === 4) {
      drawText('BATTERY /', cx + 3, tblTop - 9, 'F2', 5.7, [1, 1, 1]);
      drawText('MOTOR NO.', cx + 3, tblTop - 16.5, 'F2', 5.7, [1, 1, 1]);
    } else if (i >= 5 && i !== 9) {
      drawRight(h, cx + cw - 3, tblTop - 13, 'F2', 5.9, [1, 1, 1]);
    } else {
      drawText(h, cx + 3, tblTop - 13, 'F2', 5.9, [1, 1, 1]);
    }
  });

  let y = tblTop - hdrH;
  const hsnSummaryMap = new Map();
  let subtotalSum = 0;
  let totalDiscSum = 0;
  let totalTaxableSum = 0;
  let totalCgstSum = 0;
  let totalSgstSum = 0;
  let totalIgstSum = 0;

  const maxRows = 14;
  const displayItems = items.slice(0, maxRows);
  displayItems.forEach((it, idx) => {
    const qty = Number(it.qty || it.quantity || 1);
    const rate = Number(it.selling_price || it.unit_price || 0);
    const disc = Number(it.item_discount || it.discount_amount || 0);
    const gstRate = isGst ? Number(it.gst_rate || 0) : 0;
    const rawLine = Number(it.line_total ?? Math.max(0, qty * rate - disc));
    const taxable = Number(it.taxable_value ?? (isGst && gstRate > 0 ? rawLine / (1 + gstRate / 100) : rawLine));
    const gstAmt = Number(it.gst_amount ?? (isGst ? rawLine - taxable : 0));
    const cgst = isInterState ? 0 : gstAmt / 2;
    const sgst = isInterState ? 0 : gstAmt / 2;
    const igst = isInterState ? gstAmt : 0;

    subtotalSum += qty * rate;
    totalDiscSum += disc;
    totalTaxableSum += taxable;
    totalCgstSum += cgst;
    totalSgstSum += sgst;
    totalIgstSum += igst;

    const hsn = String(it.hsn_code || '87120010').slice(0, 10);
    const hKey = `${hsn}|${gstRate}`;
    const prev = hsnSummaryMap.get(hKey) || { hsn, gstRate, taxable: 0, cgst: 0, sgst: 0, igst: 0 };
    prev.taxable += taxable;
    prev.cgst += cgst;
    prev.sgst += sgst;
    prev.igst += igst;
    hsnSummaryMap.set(hKey, prev);

    const desc = [it.brand_name, it.model_name_snapshot || it.model_name || it.name || it.part_name || 'Item'].filter(Boolean).join(' ');
    const frameNo = String(it.frame_number_snapshot || it.frame_number || '-');
    const batNo = it.e_cycle_serials_json?.battery_no ? `B:${it.e_cycle_serials_json.battery_no}` : '';
    const motNo = it.e_cycle_serials_json?.motor_no ? `M:${it.e_cycle_serials_json.motor_no}` : '';
    const rowH = batNo || motNo || desc.length > 24 || frameNo.length > 14 ? 26 : 19;

    if (idx % 2 === 1) drawRect(L, y - rowH, W, rowH, [0.985, 0.99, 1.0], false);
    drawText(String(idx + 1), colX[0] + 4, y - 11, 'F1', 6.8);
    drawText(desc.slice(0, 26), colX[1] + 2.5, y - 10, 'F2', 6.4);
    if (it.sku) drawText(`SKU:${String(it.sku).slice(0, 18)}`, colX[1] + 2.5, y - 19, 'F1', 5.6, [0.35, 0.42, 0.5]);
    drawText(hsn, colX[2] + 2, y - 11, 'F1', 6.3);
    drawText(frameNo.slice(0, 14), colX[3] + 2, y - 11, 'F1', 5.9);
    if (frameNo.length > 14) drawText(frameNo.slice(14, 28), colX[3] + 2, y - 19, 'F1', 5.6);
    drawText((batNo || '-').slice(0, 15), colX[4] + 2, y - 10, 'F1', 5.7);
    if (motNo) drawText(motNo.slice(0, 15), colX[4] + 2, y - 19, 'F1', 5.7);
    drawRight(String(qty), colX[6] - 3, y - 11, 'F1', 6.7);
    drawRight(fmtCompact(rate), colX[7] - 3, y - 11, 'F1', 6.5);
    drawRight(disc > 0 ? fmtCompact(disc) : '0', colX[8] - 3, y - 11, 'F1', 6.3);
    drawRight(fmtNum(taxable), colX[9] - 3, y - 11, 'F1', 6.3);
    if (isGst) {
      drawText(`${gstRate}%`, colX[9] + 3, y - 9.5, 'F2', 6.1);
      const half = gstRate / 2;
      drawText(isInterState ? `IGST ${gstRate}%` : `${half}%+${half}%`, colX[9] + 3, y - 18.5, 'F1', 5.4, [0.32, 0.38, 0.48]);
    } else {
      drawText('-', colX[9] + 18, y - 11, 'F1', 6.5);
    }
    drawRight(fmtNum(rawLine), colX[11] - 3, y - 11, 'F2', 6.6);

    y -= rowH;
    drawLine(L, y, R, y, 0.4, [0.75, 0.8, 0.86]);
  });

  if (items.length === 0) {
    drawText('1', colX[0] + 4, y - 12, 'F1', 7);
    drawText('Complete Bicycle / Spare Parts Sale', colX[1] + 3, y - 12, 'F2', 6.8);
    drawRight('1', colX[6] - 3, y - 12, 'F1', 7);
    drawRight(fmtNum(invoice.grand_total || 0), colX[11] - 3, y - 12, 'F2', 7);
    y -= 22;
    drawLine(L, y, R, y, 0.4);
  } else if (items.length > maxRows) {
    drawText(`... +${items.length - maxRows} additional line item(s)`, colX[1] + 3, y - 11, 'F1', 6.2, [0.35, 0.42, 0.5]);
    y -= 17;
    drawLine(L, y, R, y, 0.4);
  }

  // Draw vertical column gridlines down to table bottom
  const tableBot = Math.min(y, 330);
  for (let i = 1; i < colX.length - 1; i += 1) {
    drawLine(colX[i], tableBot, colX[i], tblTop - hdrH, 0.4, [0.78, 0.82, 0.88]);
  }
  drawLine(L, tableBot, R, tableBot, 0.8, [0.06, 0.24, 0.57]);

  // Footer totals calculation
  const grandTotal = Number(invoice.grand_total || invoice.total_amount || 0);
  const subtotal = Number(invoice.subtotal || (subtotalSum > 0 ? subtotalSum : grandTotal));
  const discAmt = Number(invoice.discount_amount || totalDiscSum || 0);
  const addCharges = Number(invoice.additional_charges || 0);
  const roundOff = Number(invoice.round_off || 0);
  const cgstAmt = Number(invoice.cgst_amount || totalCgstSum || 0);
  const sgstAmt = Number(invoice.sgst_amount || totalSgstSum || 0);
  const igstAmt = Number(invoice.igst_amount || totalIgstSum || 0);
  const totalTax = cgstAmt + sgstAmt + igstAmt;
  const paidAmt = Number(invoice.paid_amount || 0);
  const balAmt = Number(invoice.balance_amount ?? Math.max(0, grandTotal - paidAmt));

  // AMOUNT CHARGEABLE (IN WORDS) box
  const wordsTop = tableBot;
  const wordsBot = wordsTop - 28;
  drawRect(L, wordsBot, W, 28, [0.97, 0.98, 1.0], true, 0.5, [0.58, 0.64, 0.72]);
  drawText('AMOUNT CHARGEABLE (IN WORDS):', L + 8, wordsTop - 10, 'F2', 6.4, [0.06, 0.24, 0.57]);
  drawText(numberToIndianWords(grandTotal), L + 8, wordsTop - 22, 'F2', 8.1);

  // Split: left = HSN Summary Table, right = Totals Box
  const splitTop = wordsBot;
  const splitBot = 122;
  const splitX = L + 322;
  drawLine(splitX, splitBot, splitX, splitTop, 0.7, [0.06, 0.24, 0.57]);

  // HSN Summary Table
  drawRect(L, splitTop - 16, splitX - L, 16, [0.92, 0.94, 0.98], true, 0.45, [0.58, 0.64, 0.72]);
  drawText('HSN SUMMARY', L + 6, splitTop - 10.5, 'F2', 6.4, [0.06, 0.24, 0.57]);
  const hx = [L + 6, L + 74, L + 144, L + 204, L + 264, splitX - 6];
  let hyRow = splitTop - 28;
  drawText('HSN/SAC', hx[0], hyRow, 'F2', 6.1);
  drawRight('Taxable', hx[2] - 4, hyRow, 'F2', 6.1);
  drawRight('CGST', hx[3] - 4, hyRow, 'F2', 6.1);
  drawRight('SGST', hx[4] - 4, hyRow, 'F2', 6.1);
  drawRight('IGST', hx[5], hyRow, 'F2', 6.1);
  hyRow -= 4;
  drawLine(L, hyRow, splitX, hyRow, 0.4);
  hyRow -= 11;

  const hsnRows = Array.from(hsnSummaryMap.values()).slice(0, 5);
  if (hsnRows.length === 0) {
    hsnRows.push({
      hsn: '87120010',
      taxable: Number(invoice.taxable_amount || Math.max(0, grandTotal - totalTax)),
      cgst: cgstAmt,
      sgst: sgstAmt,
      igst: igstAmt,
    });
  }
  hsnRows.forEach((r) => {
    drawText(r.hsn, hx[0], hyRow, 'F1', 6.2);
    drawRight(fmtNum(r.taxable), hx[2] - 4, hyRow, 'F1', 6.2);
    drawRight(fmtNum(r.cgst), hx[3] - 4, hyRow, 'F1', 6.2);
    drawRight(fmtNum(r.sgst), hx[4] - 4, hyRow, 'F1', 6.2);
    drawRight(fmtNum(r.igst), hx[5], hyRow, 'F1', 6.2);
    hyRow -= 12;
  });

  // Bank / UPI inside left box bottom
  drawLine(L, 182, splitX, 182, 0.4);
  drawText('BANK / UPI DETAILS:', L + 6, 170, 'F2', 6.4, [0.06, 0.24, 0.57]);
  drawText(`Bank: ${String(invoice.firm_bank_name || '-').slice(0, 42)}`, L + 6, 158, 'F1', 6.5);
  drawText(`A/c: ${invoice.firm_account_no || '-'}  |  IFSC: ${invoice.firm_ifsc_code || '-'}`, L + 6, 146, 'F1', 6.5);
  drawText(`UPI: ${invoice.firm_upi_id || '-'}`, L + 6, 134, 'F2', 6.5);

  // Right: Totals breakdown
  let ry = splitTop - 16;
  const drawTot = (label, val, bold = false, rgb = null) => {
    drawText(label, splitX + 8, ry, bold ? 'F2' : 'F1', bold ? 7.6 : 7.1, rgb);
    drawRight(`INR ${fmtNum(val)}`, R - 8, ry, bold ? 'F2' : 'F1', bold ? 7.8 : 7.1, rgb);
    ry -= 14;
  };
  drawTot('Subtotal', subtotal);
  if (discAmt > 0) drawTot('Discount', -discAmt);
  if (addCharges > 0) drawTot('Fitting / Delivery', addCharges);
  if (isGst) {
    if (igstAmt > 0) drawTot('IGST', igstAmt);
    else drawTot('CGST + SGST', cgstAmt + sgstAmt);
  }
  if (Math.abs(roundOff) > 0.001) drawTot('Round Off', roundOff);

  drawRect(splitX, 166, R - splitX, 24, [0.06, 0.24, 0.57], false);
  drawText('GRAND TOTAL', splitX + 8, 175, 'F2', 8.5, [1, 1, 1]);
  drawRight(`INR ${fmtNum(grandTotal)}`, R - 8, 175, 'F2', 9.2, [1, 1, 1]);

  drawText('Paid / Received', splitX + 8, 151, 'F2', 7.4, [0.02, 0.45, 0.32]);
  drawRight(`INR ${fmtNum(paidAmt)}`, R - 8, 151, 'F2', 7.6, [0.02, 0.45, 0.32]);
  drawLine(splitX, 143, R, 143, 0.4);
  drawText('Due', splitX + 8, 130, 'F2', 7.6, balAmt > 0 ? [0.75, 0.14, 0.14] : [0.22, 0.28, 0.36]);
  drawRight(`INR ${fmtNum(balAmt)}`, R - 8, 130, 'F2', 7.8, balAmt > 0 ? [0.75, 0.14, 0.14] : [0.22, 0.28, 0.36]);

  // Footer signature / terms row
  drawLine(L, 122, R, 122, 0.7, [0.06, 0.24, 0.57]);
  drawLine(R - 186, 28, R - 186, 122, 0.5);
  drawText('DECLARATION / TERMS & CONDITIONS:', L + 8, 108, 'F2', 6.5, [0.06, 0.24, 0.57]);
  drawText('1. Goods once sold can be exchanged only as per shop return policy with original bill.', L + 8, 94, 'F1', 6.3, [0.28, 0.34, 0.42]);
  drawText('2. Manufacturer warranty applies as per brand terms. Subject to local jurisdiction.', L + 8, 82, 'F1', 6.3, [0.28, 0.34, 0.42]);
  drawText('3. We declare that this invoice shows actual price and all particulars are true.', L + 8, 70, 'F1', 6.3, [0.28, 0.34, 0.42]);
  drawText('Computer Generated Tax Invoice  |  Powered by CyclePro ERP (Tech Vision)', L + 8, 40, 'F1', 6.2, [0.45, 0.5, 0.58]);

  drawText(`For ${firmName.slice(0, 30)}`, R - 178, 106, 'F2', 7.1);
  drawText('Authorized Signatory', R - 138, 42, 'F2', 7.1, [0.25, 0.3, 0.38]);

  const streamContent = ops.join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> endobj',
    `6 0 obj << /Length ${Buffer.byteLength(streamContent, 'utf8')} >> stream\n${streamContent}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${obj}\n`;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

async function buildInvoicePdfBufferAsync(invoice = {}) {
  try {
    // Optional headless Chromium rendering when playwright is installed in runtime
    const pw = require('playwright');
    if (pw?.chromium?.launch) {
      const browser = await pw.chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.setContent(buildClassicBoxedHtml(invoice), { waitUntil: 'load' });
        const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '6mm', right: '6mm', bottom: '6mm', left: '6mm' } });
        return Buffer.from(pdf);
      } finally {
        await browser.close();
      }
    }
  } catch {
    // Dependency-safe fallback to pure-JS Classic Boxed GST A4 vector PDF
  }
  return buildInvoicePdfBuffer(invoice);
}

module.exports = {
  buildInvoicePdfBuffer,
  buildInvoicePdfBufferAsync,
  buildClassicBoxedHtml,
  getInvoicePdfFilename,
  numberToIndianWords,
};
