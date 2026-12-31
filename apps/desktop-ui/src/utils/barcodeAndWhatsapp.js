import { formatINR } from './formatters';
import apiClient from '../api/client';

// Code-39 encoding table (9 elements per char: 5 bars + 4 spaces; 'w' = wide, 'n' = narrow)
const CODE39_MAP = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
};

/**
 * Generates SVG bar rectangles for a Code-39 barcode.
 */
export function buildCode39Bars(rawText) {
  const clean = `*${String(rawText || '')
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, '-')}*`;

  const bars = [];
  let x = 0;
  const narrow = 1.6;
  const wide = 3.8;
  const gap = 1.6;

  for (let c = 0; c < clean.length; c += 1) {
    const pattern = CODE39_MAP[clean[c]] || CODE39_MAP['-'];
    for (let i = 0; i < pattern.length; i += 1) {
      const w = pattern[i] === 'w' ? wide : narrow;
      const isBar = i % 2 === 0;
      if (isBar) {
        bars.push({ x, w });
      }
      x += w;
    }
    x += gap;
  }

  return { bars, totalWidth: Math.max(x, 40) };
}

/**
 * Formats shared invoice/estimation summary text and normalizes customer phone.
 */
function buildInvoiceShareContext(invoice, shopNameFallback = 'CyclePro Showroom') {
  const shopName = invoice.firm_legal_name || invoice.shop_name || shopNameFallback;
  const invoiceNo = invoice.invoice_no || invoice.invoice_number || invoice.estimate_no || 'Invoice';
  const customerName = invoice.customer_name || 'Customer';

  const itemsList = Array.isArray(invoice.items) && invoice.items.length > 0
    ? invoice.items
        .map(
          (it) =>
            `${it.model_name_snapshot || it.model_name || it.description || 'Cycle'} (${
              it.frame_number_snapshot || it.frame_number || ''
            })`
        )
        .join(', ')
    : Array.isArray(invoice.frames) && invoice.frames.length > 0
      ? invoice.frames.join(', ')
      : 'Complete Bicycle';

  const grandTotal = Number(invoice.grand_total || 0);
  const paidAmount = Number(
    invoice.paid_amount ??
      (Number(invoice.cash_paid || 0) +
        Number(invoice.upi_paid || 0) +
        Number(invoice.bank_paid || 0) +
        Number(invoice.card_paid || 0) +
        Number(invoice.advance_adjusted || 0))
  );
  const udharBalance = Number(invoice.balance_amount ?? Math.max(0, grandTotal - paidAmount));

  const lines = [
    `*${shopName}*`,
    `${invoice.estimate_no ? 'Estimate No' : 'Invoice No'}: *${invoiceNo}*`,
    `Customer: ${customerName}`,
    `Cycle & Frame No: ${itemsList}`,
    `Grand Total: *${formatINR(grandTotal)}*`,
    ...(invoice.estimate_no
      ? []
      : [`Paid: ${formatINR(paidAmount)}`, `Due Balance: *${formatINR(udharBalance)}*`]),
    '',
    'Thank you for riding with us!',
  ];

  const digits = String(invoice.customer_mobile || '').replace(/\D/g, '');
  let phonePrefix = '';
  if (digits.length === 10) {
    phonePrefix = `91${digits}`;
  } else if (digits.length === 12 && digits.startsWith('91')) {
    phonePrefix = digits;
  } else if (digits.length > 10) {
    phonePrefix = digits;
  }

  return { text: lines.join('\n'), phonePrefix };
}

export function normalizeIndianMobile(raw) {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '');
  let digits = cleaned.replace(/^\+/, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return {
    digits,
    waPhone: `91${digits}`,
    e164: `+91${digits}`,
    display: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
  };
}

/**
 * Formats a WhatsApp `wa.me` URL pre-filled with the formatted invoice summary.
 */
export function buildWhatsAppInvoiceUrl(invoice, shopNameFallback = 'CyclePro Showroom', mobileOverride = null) {
  if (!invoice) return 'https://wa.me/';
  const { text, phonePrefix } = buildInvoiceShareContext(invoice, shopNameFallback);
  const norm = mobileOverride ? normalizeIndianMobile(mobileOverride) : null;
  const finalPhone = norm ? norm.waPhone : phonePrefix;
  const encoded = encodeURIComponent(text);
  return finalPhone ? `https://wa.me/${finalPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

export function buildPrintableInvoiceHtml(printableElement, title = 'CyclePro Invoice') {
  if (!printableElement || typeof document === 'undefined') return '';
  const styleTags = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
    .map((el) => el.outerHTML)
    .join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${String(title).replace(/[<>]/g, '')}</title>
  ${styleTags}
  <style>
    body { margin: 0; padding: 12px; background: #ffffff; }
    @page { size: auto; margin: 6mm; }
  </style>
</head>
<body>
  ${printableElement.outerHTML}
</body>
</html>`;
}

/**
 * Opens WhatsApp with the formatted bill text AND exports the bill PDF
 * (direct PDF file in Downloads via Electron IPC, or browser print-to-PDF fallback).
 */
export function getInvoicePdfFilename(invoice = {}) {
  const raw = String(invoice?.invoice_no || invoice?.invoice_number || invoice?.estimate_no || 'INVOICE').trim();
  const safe = raw.replace(/[\\/]+/g, '_').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^_+|_+$/g, '') || 'INVOICE';
  return `CyclePro_${safe}.pdf`;
}

export async function downloadStyledInvoicePdf({ invoice, printableElement = null }) {
  const filename = getInvoicePdfFilename(invoice);
  if (printableElement && window?.cycleproDesktop?.exportInvoicePdf) {
    const html = buildPrintableInvoiceHtml(printableElement, filename.replace(/\.pdf$/i, ''));
    if (html) {
      const res = await window.cycleproDesktop.exportInvoicePdf({
        html,
        filename,
        revealInFolder: true,
      });
      if (res?.ok) return { ok: true, mode: 'ELECTRON_PDF', filePath: res.filePath || filename };
    }
  }
  if (invoice?.id && typeof document !== 'undefined') {
    const pdfRes = await apiClient.get(`/sales/invoices/${invoice.id}/pdf`, { responseType: 'blob' });
    const blobUrl = URL.createObjectURL(new Blob([pdfRes.data], { type: 'application/pdf' }));
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    return { ok: true, mode: 'BROWSER_PDF_DOWNLOAD', filePath: filename };
  }
  return { ok: false, mode: 'UNSAVED_DRAFT', error: 'Save invoice first to download PDF.' };
}

export async function shareInvoiceWhatsAppWithPdf({
  invoice,
  shopNameFallback = 'CyclePro Showroom',
  printableElement = null,
  mobileOverride = null,
}) {
  if (!invoice?.id) {
    return {
      ok: false,
      mode: 'UNSAVED_DRAFT',
      error: 'Please save the invoice before sending PDF on WhatsApp.',
      filePath: null,
    };
  }

  const effectiveMobile = mobileOverride || invoice?.customer_mobile || invoice?.customer_phone || '';
  const norm = effectiveMobile ? normalizeIndianMobile(effectiveMobile) : null;
  const waUrl = buildWhatsAppInvoiceUrl(invoice, shopNameFallback, effectiveMobile);
  const rawInvNo = String(invoice?.invoice_no || invoice?.invoice_number || invoice?.estimate_no || 'INVOICE').trim();
  const filename = getInvoicePdfFilename(invoice);

  // Priority 1: Direct WhatsApp Cloud API or configured backend relay (no manual attach needed)
  if (norm) {
    try {
      const apiRes = await apiClient.post(`/sales/invoices/${invoice.id}/send-whatsapp`, {
        mobile: norm.e164,
      });
      if (apiRes?.data?.mode === 'CLOUD_API_SENT' || apiRes?.data?.mode === 'RELAY_SENT') {
        return {
          ok: true,
          mode: apiRes.data.mode,
          badge: 'Sent via WhatsApp API',
          waUrl: apiRes.data.wa_url || waUrl,
          filePath: apiRes.data.filename || filename,
          displayMobile: apiRes.data.display_mobile || norm.display,
        };
      }
    } catch {
      // fall through gracefully to PDF download + Web Share / wa.me
    }
  }

  // Fallback: Download real Tax Invoice PDF cleanly
  let pdfResult = { ok: false, mode: 'TEXT_ONLY', filePath: null };
  let pdfBlob = null;

  if (printableElement && window?.cycleproDesktop?.exportInvoicePdf) {
    const html = buildPrintableInvoiceHtml(printableElement, `Invoice_${safeInvNo}`);
    if (html) {
      pdfResult = await window.cycleproDesktop.exportInvoicePdf({
        html,
        filename,
        revealInFolder: true,
      });
      if (pdfResult?.ok) {
        pdfResult.mode = 'ELECTRON_PDF';
        pdfResult.badge = 'PDF downloaded — attach in WhatsApp';
      } else {
        pdfResult.mode = 'TEXT_ONLY';
      }
    }
  }

  if (pdfResult.mode === 'TEXT_ONLY' && typeof document !== 'undefined') {
    try {
      const pdfRes = await apiClient.get(`/sales/invoices/${invoice.id}/pdf`, { responseType: 'blob' });
      pdfBlob = new Blob([pdfRes.data], { type: 'application/pdf' });
      const blobUrl = URL.createObjectURL(pdfBlob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      pdfResult = {
        ok: true,
        mode: 'BROWSER_PDF_DOWNLOAD',
        badge: 'PDF downloaded — attach in WhatsApp',
        filePath: filename,
      };
    } catch {
      pdfResult = { ok: false, mode: 'BROWSER_PRINT', badge: 'Text ready — print/save PDF to attach', filePath: null };
    }
  }

  // Try native Web Share API with file attachment when supported (mobile/modern browsers)
  if (pdfBlob && typeof navigator !== 'undefined' && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const pdfFile = new File([pdfBlob], filename, { type: 'application/pdf' });
      if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [pdfFile] })) {
        const { text } = buildInvoiceShareContext(invoice, shopNameFallback);
        await navigator.share({ title: `Tax Invoice ${rawInvNo}`, text: text.replace(/\*/g, ''), files: [pdfFile] });
        return {
          ...pdfResult,
          mode: 'WEB_SHARE_SENT',
          badge: 'Shared PDF via device share sheet',
          waUrl,
        };
      }
    } catch {
      // user cancelled or unsupported — fall back to wa.me
    }
  }

  let openedWin = null;
  if (typeof window !== 'undefined') {
    openedWin = window.open(waUrl, '_blank', 'noopener,noreferrer');
  }

  return {
    waUrl,
    popupBlocked: !openedWin,
    ...pdfResult,
    badge: pdfResult.badge || 'PDF downloaded — attach in WhatsApp',
  };
}

/**
 * Formats a standard `sms:` URI pre-filled with the plain-text invoice summary.
 */
export function buildSmsInvoiceUrl(invoice, shopNameFallback = 'CyclePro Showroom') {
  if (!invoice) return 'sms:';
  const { text, phonePrefix } = buildInvoiceShareContext(invoice, shopNameFallback);
  const plainText = text.replace(/\*/g, '');
  const encoded = encodeURIComponent(plainText);
  return phonePrefix ? `sms:+${phonePrefix}?body=${encoded}` : `sms:?body=${encoded}`;
}

/**
 * Builds the canonical CyclePro QR code payload for a physical cycle unit.
 */
export function buildUnitQrPayload(shopCode, frameNumber, unitId) {
  const cleanShop = String(shopCode || 'SHOP').trim().toUpperCase();
  const cleanFrame =
    String(frameNumber || '').trim().toUpperCase() ||
    `AUTO-${String(unitId || 'UNKNOWN').trim().toUpperCase()}`;
  return `CP|${cleanShop}|${cleanFrame}`;
}

/**
 * Extracts the raw frame number from either a CyclePro QR payload (`CP|<shop_code>|<frame_number>`)
 * or a plain barcode/frame string.
 */
export function parseScannedUnitCode(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';
  if (/^CP\|/i.test(trimmed)) {
    const parts = trimmed.split('|');
    if (parts.length >= 3) {
      return parts.slice(2).join('|').trim().toUpperCase();
    }
  }
  return trimmed.toUpperCase();
}
