const { GSTIN_REGEX, IFSC_REGEX, getStateNameByCode } = require('./indianTaxValidators');

// Accepts Indian Udyam (UDYAM-XX-00-0000000) or trimmed alphanumeric MSME IDs (6-30 chars)
const MSME_UDYAM_REGEX = /^(UDYAM-[A-Z]{2}-\d{2}-\d{7}|[A-Z0-9][A-Z0-9-]{5,29})$/;
const ACCOUNT_NO_REGEX = /^\d{9,18}$/;
const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/;
const MOBILE_10_REGEX = /^[6-9]\d{9}$/;

function cleanIndianMobile(raw) {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

/**
 * Strict validation for Supplier Create, Edit, and Bulk Excel Import.
 * ONLY `branch_name` (and `opening_balance`) may be left blank.
 * Returns { valid: boolean, errors: string[], normalized: object }.
 */
function validateStrictSupplier(input = {}, { requireMobile = false, requireCityOrAddress = false } = {}) {
  const errors = [];
  const bankObj = input.bank_details_json || {};

  const supplierName = String(input.supplier_name || input.name || '').trim();
  if (!supplierName) errors.push('Supplier Name is required');

  const branchName = String(input.branch_name || '').trim() || null;

  const rawCredit = input.credit_days;
  const creditDaysStr = rawCredit === undefined || rawCredit === null ? '' : String(rawCredit).trim();
  const creditDays = creditDaysStr === '' ? NaN : Number(creditDaysStr);
  if (!Number.isInteger(creditDays) || creditDays < 0) {
    errors.push('Credit Days (MSME) is required and must be a whole number >= 0');
  }

  const gstin = String(input.gstin || '').trim().toUpperCase();
  let derivedState = String(input.state || '').trim();
  let derivedStateCode = null;
  if (!gstin) {
    errors.push('GSTIN is required');
  } else if (!GSTIN_REGEX.test(gstin)) {
    errors.push('GSTIN must be a valid 15-character Indian GSTIN (e.g. 27AAXPT1234A1Z5)');
  } else {
    derivedStateCode = gstin.slice(0, 2);
    const stateFromGstin = getStateNameByCode(derivedStateCode);
    if (!stateFromGstin) {
      errors.push(`GSTIN state code "${derivedStateCode}" is invalid`);
    } else {
      derivedState = stateFromGstin;
    }
  }

  const msmeUdyamNo = String(input.msme_udyam_no || input.udyam_no || '').trim().toUpperCase();
  if (!msmeUdyamNo) {
    errors.push('MSME / Udyam No is required');
  } else if (!MSME_UDYAM_REGEX.test(msmeUdyamNo)) {
    errors.push('MSME / Udyam No must follow UDYAM-XX-00-0000000 or valid alphanumeric format');
  }

  const bankName = String(input.bank_name || bankObj.bank_name || '').trim();
  if (!bankName) errors.push('Bank Name is required');

  const accountNo = String(input.account_no || bankObj.account_no || '').replace(/\s+/g, '').trim();
  if (!accountNo) {
    errors.push('Account No is required');
  } else if (!ACCOUNT_NO_REGEX.test(accountNo)) {
    errors.push('Account No must be 9 to 18 digits only');
  }

  const ifscCode = String(input.ifsc_code || bankObj.ifsc_code || '').trim().toUpperCase();
  if (!ifscCode) {
    errors.push('IFSC Code is required');
  } else if (!IFSC_REGEX.test(ifscCode)) {
    errors.push('IFSC Code must match ^[A-Z]{4}0[A-Z0-9]{6}$ (e.g. KKBK0001753)');
  }

  const upiId = String(input.upi_id || bankObj.upi_id || '').trim();
  if (!upiId) {
    errors.push('UPI ID is required');
  } else if (!UPI_ID_REGEX.test(upiId)) {
    errors.push('UPI ID must be a valid handle@provider format (e.g. shop@okaxis)');
  }

  const rawMobile = input.mobile || input.phone || '';
  const cleanedMobile = cleanIndianMobile(rawMobile);
  if (requireMobile && !cleanedMobile) {
    errors.push('Mobile No is required');
  } else if (cleanedMobile && !MOBILE_10_REGEX.test(cleanedMobile)) {
    errors.push('Mobile No must be a valid 10-digit Indian mobile number');
  }

  const city = String(input.city || '').trim() || null;
  const address = String(input.address || '').trim() || null;
  if (requireCityOrAddress && !city && !address) {
    errors.push('Address or City is required');
  }

  const openingBalance =
    input.opening_balance === undefined || input.opening_balance === null || String(input.opening_balance).trim() === ''
      ? 0
      : Number(String(input.opening_balance).replace(/[₹,\s]/g, ''));
  if (!Number.isFinite(openingBalance) || openingBalance < 0) {
    errors.push('Opening Payable must be a non-negative number');
  }

  return {
    valid: errors.length === 0,
    errors,
    normalized: {
      supplier_name: supplierName,
      branch_name: branchName,
      credit_days: Number.isInteger(creditDays) ? creditDays : 45,
      gstin,
      state: derivedState || 'Maharashtra',
      state_code: derivedStateCode,
      msme_udyam_no: msmeUdyamNo,
      bank_name: bankName,
      account_no: accountNo,
      ifsc_code: ifscCode,
      upi_id: upiId,
      mobile: cleanedMobile || null,
      city,
      address,
      opening_balance: Number.isFinite(openingBalance) ? openingBalance : 0,
    },
  };
}

module.exports = {
  MSME_UDYAM_REGEX,
  ACCOUNT_NO_REGEX,
  UPI_ID_REGEX,
  MOBILE_10_REGEX,
  cleanIndianMobile,
  validateStrictSupplier,
};
