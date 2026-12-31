const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

function normalizeIndianMobile(raw) {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '');
  let digits = cleaned.replace(/^\+/, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  if (!INDIAN_MOBILE_REGEX.test(digits)) {
    return null;
  }
  return {
    digits,
    waPhone: `91${digits}`,
    e164: `+91${digits}`,
    display: `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`,
  };
}

module.exports = {
  INDIAN_MOBILE_REGEX,
  normalizeIndianMobile,
};
