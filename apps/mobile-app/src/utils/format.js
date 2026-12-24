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

export async function shareReceiptPdf({ invoiceNo, shopName, customerName, items = [], grandTotal, paidAmount, balanceAmount, gstTotal = 0 }) {
  const rowsHtml = items
    .map(
      (it, idx) => `
      <tr>
        <td style="padding:6px;border-bottom:1px solid #e2e8f0;">${idx + 1}</td>
        <td style="padding:6px;border-bottom:1px solid #e2e8f0;">
          <strong>${it.brand_name || ''} ${it.model_name || 'Cycle'}</strong><br/>
          <small>Frame: ${it.frame_number || 'BULK'}${it.battery_no ? ` | Bat: ${it.battery_no}` : ''}</small>
        </td>
        <td style="padding:6px;border-bottom:1px solid #e2e8f0;text-align:right;">${formatINR(it.line_total || it.selling_price)}</td>
      </tr>`
    )
    .join('');

  const html = `
    <html>
      <body style="font-family:sans-serif;padding:24px;color:#0f172a;">
        <h2 style="margin:0;color:#0f2b46;">${shopName || 'CyclePro ERP'}</h2>
        <p style="margin:4px 0 16px;color:#64748b;">Digital Receipt • ${invoiceNo} • ${formatShortDate(new Date().toISOString())}</p>
        <p><strong>Customer:</strong> ${customerName || 'Walk-in Customer'}</p>
        <table style="width:100%;border-collapse:collapse;margin-top:12px;">
          <thead>
            <tr style="background:#f4f7fb;text-align:left;">
              <th style="padding:8px;">#</th>
              <th style="padding:8px;">Item / Frame</th>
              <th style="padding:8px;text-align:right;">Amount</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div style="margin-top:16px;text-align:right;">
          ${Number(gstTotal) > 0 ? `<p>GST Included: ${formatINR(gstTotal)}</p>` : ''}
          <h3 style="margin:4px 0;color:#0f2b46;">Grand Total: ${formatINR(grandTotal)}</h3>
          <p style="margin:2px 0;">Paid: ${formatINR(paidAmount)} | Due: ${formatINR(balanceAmount)}</p>
        </div>
      </body>
    </html>
  `;

  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Receipt ${invoiceNo}` });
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
