function pdfEscape(str) {
  return String(str ?? '')
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === '₹') return 'Rs.';
      if (ch === '—' || ch === '–') return '-';
      if (ch === '•') return '*';
      if (ch === '©') return '(c)';
      if (ch === '→') return '->';
      return ' ';
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function buildInvoicePdfBuffer(invoice = {}) {
  const shopName = invoice.firm_legal_name || invoice.shop_name || 'CyclePro Showroom';
  const shopPhone = invoice.firm_phone || invoice.shop_phone || '';
  const shopGstin = invoice.firm_gstin || invoice.shop_gstin || '';
  const shopAddr = invoice.firm_address || invoice.shop_address || '';
  const invNo = invoice.invoice_no || invoice.invoice_number || 'INVOICE';
  const invDate = invoice.invoice_date
    ? new Date(invoice.invoice_date).toLocaleDateString('en-IN')
    : new Date().toLocaleDateString('en-IN');
  const custName = invoice.customer_name || 'Walk-in Customer';
  const custPhone = invoice.customer_mobile || invoice.customer_phone || '';
  const billingMode = invoice.billing_mode || 'GST';

  const items = Array.isArray(invoice.items) && invoice.items.length > 0
    ? invoice.items
    : Array.isArray(invoice.spare_part_items)
    ? invoice.spare_part_items
    : [];

  const ops = [];
  let y = 800;

  const drawText = (text, x, yPos, font = 'F1', size = 10) => {
    ops.push(`BT /${font} ${size} Tf 1 0 0 1 ${x} ${yPos} Tm (${pdfEscape(text)}) Tj ET`);
  };
  const drawLine = (x1, y1, x2, y2) => {
    ops.push(`0.5 w ${x1} ${y1} m ${x2} ${y2} l S`);
  };

  // Header
  drawText(shopName, 40, y, 'F2', 16);
  y -= 16;
  if (shopAddr) {
    drawText(shopAddr.slice(0, 88), 40, y, 'F1', 9);
    y -= 13;
  }
  const metaParts = [];
  if (shopPhone) metaParts.push(`Phone: ${shopPhone}`);
  if (shopGstin) metaParts.push(`GSTIN: ${shopGstin}`);
  if (metaParts.length > 0) {
    drawText(metaParts.join('  |  '), 40, y, 'F1', 9);
    y -= 14;
  }

  drawLine(40, y, 555, y);
  y -= 18;

  // Invoice & Customer Info
  drawText(`${billingMode === 'GST' ? 'TAX INVOICE' : 'BILL / INVOICE'}: ${invNo}`, 40, y, 'F2', 12);
  drawText(`Date: ${invDate}`, 420, y, 'F1', 10);
  y -= 16;
  drawText(`Customer: ${custName}${custPhone ? ` (${custPhone})` : ''}`, 40, y, 'F1', 10);
  drawText(`Type: ${invoice.invoice_type || 'RETAIL'}`, 420, y, 'F1', 10);
  y -= 14;

  drawLine(40, y, 555, y);
  y -= 16;

  // Table Header
  drawText('#', 42, y, 'F2', 9);
  drawText('Item / Model / Frame', 62, y, 'F2', 9);
  drawText('HSN', 300, y, 'F2', 9);
  drawText('Qty', 355, y, 'F2', 9);
  drawText('Rate', 395, y, 'F2', 9);
  drawText('GST%', 450, y, 'F2', 9);
  drawText('Amount', 495, y, 'F2', 9);
  y -= 6;
  drawLine(40, y, 555, y);
  y -= 15;

  items.slice(0, 22).forEach((it, idx) => {
    const label = [
      it.brand_name,
      it.model_name_snapshot || it.model_name || it.name || it.part_name || it.description || 'Cycle',
      it.frame_number_snapshot || it.frame_number ? `[${it.frame_number_snapshot || it.frame_number}]` : '',
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 42);
    const hsn = String(it.hsn_code || '87120010').slice(0, 10);
    const qty = Number(it.qty || it.quantity || 1);
    const rate = Number(it.selling_price || it.unit_price || 0);
    const gst = billingMode === 'GST' ? Number(it.gst_rate || 0) : 0;
    const lineTot = Number(it.line_total ?? qty * rate);

    drawText(String(idx + 1), 42, y, 'F1', 9);
    drawText(label, 62, y, 'F1', 9);
    drawText(hsn, 300, y, 'F1', 9);
    drawText(String(qty), 358, y, 'F1', 9);
    drawText(`Rs.${rate.toFixed(0)}`, 395, y, 'F1', 9);
    drawText(`${gst}%`, 452, y, 'F1', 9);
    drawText(`Rs.${lineTot.toFixed(2)}`, 495, y, 'F1', 9);
    y -= 15;
  });

  if (items.length === 0) {
    drawText('Complete Bicycle / Spare Parts Sale', 62, y, 'F1', 9);
    drawText(`Rs.${Number(invoice.grand_total || 0).toFixed(2)}`, 495, y, 'F1', 9);
    y -= 15;
  }

  y -= 4;
  drawLine(40, y, 555, y);
  y -= 18;

  // Totals
  const grandTotal = Number(invoice.grand_total || invoice.total_amount || 0);
  const paidAmt = Number(invoice.paid_amount || 0);
  const balAmt = Number(invoice.balance_amount || 0);
  const discAmt = Number(invoice.discount_amount || 0);
  const taxAmt = Number(invoice.cgst_amount || 0) + Number(invoice.sgst_amount || 0) + Number(invoice.igst_amount || 0);

  if (discAmt > 0) {
    drawText(`Discount: -Rs.${discAmt.toFixed(2)}`, 380, y, 'F1', 9);
    y -= 14;
  }
  if (taxAmt > 0) {
    drawText(`GST Tax: Rs.${taxAmt.toFixed(2)}`, 380, y, 'F1', 9);
    y -= 14;
  }
  drawText(`GRAND TOTAL: Rs.${grandTotal.toFixed(2)}`, 380, y, 'F2', 11);
  y -= 15;
  drawText(`Paid: Rs.${paidAmt.toFixed(2)}   |   Due: Rs.${balAmt.toFixed(2)}`, 350, y, 'F1', 9);
  y -= 28;

  drawLine(40, y, 555, y);
  y -= 15;
  drawText('Thank you for your business! Powered by CyclePro ERP (Tech Vision)', 40, y, 'F1', 8);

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

module.exports = {
  buildInvoicePdfBuffer,
};
