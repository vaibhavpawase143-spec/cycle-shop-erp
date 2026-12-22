const test = require('node:test');
const assert = require('node:assert/strict');

// Pure logic mirrors of apps/mobile-app/src/utils/format.js for Node verification
function extractFrameNumber(raw) {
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

function formatINR(amount) {
  const num = Number(amount || 0);
  if (Number.isNaN(num)) return '₹0';
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

test('Mobile QR/Barcode frame extraction handles CP|, CYC:, and raw payloads', () => {
  assert.equal(extractFrameNumber('CP|SHOP01|FR-12345'), 'FR-12345');
  assert.equal(extractFrameNumber('CYC:FR-99887'), 'FR-99887');
  assert.equal(extractFrameNumber('  FR-44556  '), 'FR-44556');
  assert.equal(extractFrameNumber(''), '');
});

test('Mobile INR formatting formats Indian numbering accurately', () => {
  assert.equal(formatINR(35000), '₹35,000');
  assert.equal(formatINR(125000.5), '₹1,25,000.50');
  assert.equal(formatINR(0), '₹0');
});
