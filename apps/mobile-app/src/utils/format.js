import { Share } from 'react-native';
import * as Linking from 'expo-linking';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

export function formatINR(amount) {
  const num = Number(amount || 0);
  if (Number.isNaN(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatShortDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function getLocalDateStr(dateInput = new Date()) {
  if (typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())) {
    return dateInput.trim();
  }
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function matchesPeriod(dateInput, period = 'today') {
  if (!period || period === 'all') return true;
  const ds = getLocalDateStr(dateInput);
  if (!ds) return false;
  const todayStr = getLocalDateStr(new Date());
  if (period === 'today') return ds === todayStr;

  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [dy, dm, dd] = ds.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const rowUtc = Date.UTC(dy, dm - 1, dd);
  const diffDays = Math.floor((todayUtc - rowUtc) / 86400000);
  if (diffDays < 0) return diffDays === -1; // tolerate minor TZ skew
  if (period === 'week') return diffDays <= 6;
  if (period === 'month') return diffDays <= 29;
  return true;
}

export function formatPeriodLabel(period = 'today') {
  if (period === 'week') return 'Weekly (7D)';
  if (period === 'month') return 'Monthly (30D)';
  if (period === 'all') return 'All Time';
  return 'Today';
}

export function formatMinutesAgo(isoStr) {
  if (!isoStr) return 'Never';
  const diffMs = Date.now() - new Date(isoStr).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

/**
 * Supports:
 * - CP|<shop_code>|<frame_number>
 * - CYC:<frame_number>
 * - Raw <frame_number>
 */
export function extractFrameNumber(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^CP\|/i.test(trimmed)) {
    const parts = trimmed.split('|');
    if (parts.length >= 3) return parts.slice(2).join('|').trim();
  }
  if (/^CYC:/i.test(trimmed)) {
    return trimmed.slice(4).trim();
  }
  return trimmed;
}

export async function openWhatsAppReminder({ phone, customerName, dueAmount, shopName = 'CyclePro Shop' }) {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Namaste ${customerName || 'Customer'},\nThis is a polite payment reminder from *${shopName}*.\nPending Udhaari balance: *${formatINR(dueAmount)}*.\nPlease pay via Cash or UPI at your convenience. Thank you!`
  );
  const url = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${text}`
    : `https://wa.me/?text=${text}`;
  await Linking.openURL(url);
}

export function buildReceiptText({ invoiceNo, shopName, customerName, items = [], grandTotal, paidAmount, balanceAmount, paymentMode }) {
  const lines = [
    `*${shopName || 'CyclePro ERP'}*`,
    `Bill No: ${invoiceNo}`,
    `Date: ${formatShortDate(new Date().toISOString())}`,
    `Customer: ${customerName || 'Walk-in Customer'}`,
    '------------------------',
    ...items.map(
      (it, idx) =>
        `${idx + 1}. ${it.model_name || it.label || 'Cycle'} (${it.frame_number || 'BULK'}) - ${formatINR(it.line_total || it.selling_price)}`
    ),
    '------------------------',
    `Total: *${formatINR(grandTotal)}*`,
    `Paid (${paymentMode || 'CASH'}): ${formatINR(paidAmount)}`,
  ];
  if (Number(balanceAmount) > 0) {
    lines.push(`Balance Due: *${formatINR(balanceAmount)}*`);
  }
  lines.push('Thank you for riding with us!');
  return lines.join('\n');
}

export async function shareReceiptWhatsApp({ phone, ...receiptProps }) {
  const digits = String(phone || '').replace(/\D/g, '');
  const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(buildReceiptText(receiptProps));
  const url = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${text}`
    : `https://wa.me/?text=${text}`;
  await Linking.openURL(url);
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildReceiptHtml({
  invoiceNo,
  invoiceDate,
  shopName,
  customerName,
  phone,
  items = [],
  subtotal = 0,
  discountAmount = 0,
  grandTotal = 0,
  paidAmount = 0,
  balanceAmount = 0,
  gstTotal = 0,
  gstRateLabel = 'GST',
  paymentMode = '',
}) {
  const dateLabel = formatShortDate(invoiceDate || new Date().toISOString());
  const rowsHtml = items.length
    ? items
        .map((it, idx) => {
          const title = escapeHtml([it.brand_name, it.model_name || it.label || it.name].filter(Boolean).join(' ').trim() || 'Cycle');
          const qty = Math.max(1, Number(it.qty || it.quantity || 1));
          const frameStr = it.frame_number ? `Frame: ${escapeHtml(it.frame_number)}` : it.sku ? `SKU: ${escapeHtml(it.sku)}` : 'BULK';
          const hsnStr = it.hsn_code ? ` | HSN: ${escapeHtml(it.hsn_code)}` : '';
          const serialParts = [
            it.battery_no ? `Bat: ${escapeHtml(it.battery_no)}` : '',
            it.charger_no ? `Chg: ${escapeHtml(it.charger_no)}` : '',
            it.motor_no ? `Mot: ${escapeHtml(it.motor_no)}` : '',
          ].filter(Boolean);
          const serialHtml = serialParts.length ? `<div style="font-size:11px;color:#475569;">${serialParts.join(' | ')}</div>` : '';
          const amt = Number(it.line_total ?? Number(it.selling_price || it.mrp || 0) * qty);
          return `
          <tr>
            <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top;">${idx + 1}</td>
            <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top;">
              <strong style="color:#0f2b46;">${title}</strong>
              <div style="font-size:11px;color:#475569;margin-top:2px;">${frameStr}${hsnStr}</div>
              ${serialHtml}
            </td>
            <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:center;vertical-align:top;">${qty}</td>
            <td style="padding:8px 6px;border-bottom:1px solid #e2e8f0;text-align:right;vertical-align:top;white-space:nowrap;">${formatINR(amt)}</td>
          </tr>`;
        })
        .join('')
    : `<tr><td colspan="4" style="padding:12px;text-align:center;color:#64748b;">Invoice Total Summary</td></tr>`;

  return `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <style>
          @page { margin: 14mm; }
          body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 0; padding: 12px; font-size: 13px; }
          .header { border-bottom: 2px solid #0f2b46; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; align-items: flex-start; }
          .shop { margin: 0; color: #0f2b46; font-size: 20px; font-weight: 800; }
          .sub { margin: 3px 0 0; color: #64748b; font-size: 11px; }
          .inv-box { text-align: right; }
          .inv-no { font-weight: 800; color: #0d9488; font-size: 14px; margin: 0; }
          .cust { background: #f4f7fb; border: 1px solid #e2e8f0; border-radius: 6px; padding: 10px 12px; margin-bottom: 14px; }
          table { width: 100%; border-collapse: collapse; margin-top: 6px; }
          th { background: #0f2b46; color: #ffffff; padding: 8px 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.4px; }
          .totals { margin-top: 14px; margin-left: auto; width: 260px; max-width: 100%; }
          .tot-row { display: flex; justify-content: space-between; padding: 3px 0; font-size: 12.5px; }
          .grand { border-top: 2px solid #0f2b46; border-bottom: 1px solid #cbd5e1; padding: 7px 0; margin: 6px 0; font-size: 16px; font-weight: 800; color: #0f2b46; }
          .footer { margin-top: 24px; border-top: 1px dashed #cbd5e1; padding-top: 10px; text-align: center; color: #64748b; font-size: 11px; }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="shop">${escapeHtml(shopName || 'CyclePro ERP')}</h1>
            <p class="sub">Tax Invoice / Retail Bill</p>
          </div>
          <div class="inv-box">
            <p class="inv-no">${escapeHtml(invoiceNo || 'DRAFT')}</p>
            <p class="sub">Date: ${escapeHtml(dateLabel)}</p>
          </div>
        </div>

        <div class="cust">
          <div><strong>Customer:</strong> ${escapeHtml(customerName || 'Walk-in Customer')}</div>
          ${phone ? `<div style="margin-top:3px;font-size:12px;color:#334155;"><strong>Mobile:</strong> ${escapeHtml(phone)}</div>` : ''}
          ${paymentMode ? `<div style="margin-top:3px;font-size:12px;color:#334155;"><strong>Payment Mode:</strong> ${escapeHtml(paymentMode)}</div>` : ''}
        </div>

        <table>
          <thead>
            <tr>
              <th style="text-align:left;width:30px;">#</th>
              <th style="text-align:left;">Item / Frame Details</th>
              <th style="text-align:center;width:44px;">Qty</th>
              <th style="text-align:right;width:96px;">Amount</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        <div class="totals">
          ${Number(subtotal) > 0 ? `<div class="tot-row"><span>Subtotal</span><span>${formatINR(subtotal)}</span></div>` : ''}
          ${Number(discountAmount) > 0 ? `<div class="tot-row"><span>Discount</span><span>-${formatINR(discountAmount)}</span></div>` : ''}
          ${Number(gstTotal) > 0 ? `<div class="tot-row"><span>${escapeHtml(gstRateLabel || 'GST')}</span><span>${formatINR(gstTotal)}</span></div>` : ''}
          <div class="tot-row grand"><span>Grand Total</span><span>${formatINR(grandTotal)}</span></div>
          <div class="tot-row"><span>Paid</span><span style="color:#16a34a;font-weight:700;">${formatINR(paidAmount)}</span></div>
          <div class="tot-row"><span>Balance Due</span><span style="color:${Number(balanceAmount) > 0 ? '#dc2626' : '#0f172a'};font-weight:700;">${formatINR(balanceAmount)}</span></div>
        </div>

        <div class="footer">
          Thank you for riding with ${escapeHtml(shopName || 'us')}! • Powered by CyclePro ERP
        </div>
      </body>
    </html>
  `;
}

export async function printReceipt(receiptProps) {
  const html = buildReceiptHtml(receiptProps);
  await Print.printAsync({ html });
}

export async function shareReceiptPdf(receiptProps) {
  const html = buildReceiptHtml(receiptProps);
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Receipt ${receiptProps.invoiceNo || ''}` });
  }
  return uri;
}

/**
 * Formats low-stock variants (bulk_qty <= 2) / damaged/returned units for Supplier reorder.
 * Strictly NEVER includes purchase_price, landing_cost, or profit.
 */
export async function shareLowStockList({ variants = [], units = [], shopName = 'CyclePro Shop' }) {
  const lowVars = variants.filter((v) => Number(v.bulk_qty || 0) <= 2);
  const flaggedUnits = units.filter((u) => ['DAMAGED', 'RETURNED', 'REPAIR'].includes(String(u.status || '').toUpperCase()));

  const lines = [
    `*${shopName} — Low Stock & Reorder List*`,
    `Date: ${formatShortDate(new Date().toISOString())}`,
    '------------------------',
  ];

  if (lowVars.length > 0) {
    lines.push('*Low Stock Models (Qty <= 2):*');
    lowVars.slice(0, 30).forEach((v, idx) => {
      const title = [v.brand_name, v.model_name].filter(Boolean).join(' ').trim() || v.sku || 'Cycle';
      const spec = [v.size, v.color].filter(Boolean).join(' / ');
      lines.push(`${idx + 1}. ${title}${spec ? ` (${spec})` : ''} — Qty: ${Number(v.bulk_qty || 0)}`);
    });
  }

  if (flaggedUnits.length > 0) {
    lines.push('');
    lines.push('*Damaged / Returned Units:*');
    flaggedUnits.slice(0, 20).forEach((u, idx) => {
      const title = [u.brand_name, u.model_name].filter(Boolean).join(' ').trim() || 'Cycle';
      lines.push(`${idx + 1}. ${title} • ${u.frame_number} (${u.status})`);
    });
  }

  if (lowVars.length === 0 && flaggedUnits.length === 0) {
    lines.push('All models are sufficiently stocked right now.');
  } else {
    lines.push('------------------------');
    lines.push('Please confirm availability & dispatch timeline.');
  }

  const message = lines.join('\n');
  try {
    await Share.share({ message, title: 'Low Stock List' });
  } catch {
    await Linking.openURL(`https://wa.me/?text=${encodeURIComponent(message)}`);
  }
  return message;
}
