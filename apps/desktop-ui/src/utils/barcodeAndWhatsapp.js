import { formatINR } from './formatters';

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

/**
 * Formats a WhatsApp `wa.me` URL pre-filled with the formatted invoice summary.
 */
export function buildWhatsAppInvoiceUrl(invoice, shopNameFallback = 'CyclePro Showroom') {
  if (!invoice) return 'https://wa.me/';
  const { text, phonePrefix } = buildInvoiceShareContext(invoice, shopNameFallback);
  const encoded = encodeURIComponent(text);
  return phonePrefix ? `https://wa.me/${phonePrefix}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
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
