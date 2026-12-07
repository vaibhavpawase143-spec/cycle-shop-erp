const GST_STATE_CODE_MAP = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
};

const STATE_NAME_TO_CODE = Object.fromEntries(
  Object.entries(GST_STATE_CODE_MAP).map(([code, name]) => [name.toLowerCase(), code])
);

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;
const UDYAM_REGEX = /^UDYAM-[A-Z]{2}-\d{2}-\d{7}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PINCODE_REGEX = /^\d{6}$/;

function getStateCodeByName(stateName) {
  const key = String(stateName || '').trim().toLowerCase();
  return STATE_NAME_TO_CODE[key] || null;
}

function getStateNameByCode(stateCode) {
  return GST_STATE_CODE_MAP[String(stateCode || '').trim()] || null;
}

function parseAndValidateGstin(rawGstin) {
  const clean = String(rawGstin || '').trim().toUpperCase();
  if (!clean) return { valid: true, gstin: null, stateCode: null, stateName: null, pan: null };

  if (!GSTIN_REGEX.test(clean)) {
    return { valid: false, error: 'Invalid 15-character GSTIN format (e.g. 27AABCP1234F1Z5)' };
  }

  const stateCode = clean.slice(0, 2);
  const stateName = getStateNameByCode(stateCode);
  if (!stateName) {
    return { valid: false, error: `Unknown GST state code "${stateCode}" in GSTIN` };
  }

  return {
    valid: true,
    gstin: clean,
    stateCode,
    stateName,
    pan: clean.slice(2, 12),
  };
}

function maskSensitiveValue(value, visibleTail = 4) {
  const str = String(value || '').trim();
  if (!str) return '';
  if (str.length <= visibleTail) return '*'.repeat(str.length);
  return `${'*'.repeat(Math.max(4, str.length - visibleTail))}${str.slice(-visibleTail)}`;
}

module.exports = {
  GST_STATE_CODE_MAP,
  GSTIN_REGEX,
  PAN_REGEX,
  UDYAM_REGEX,
  IFSC_REGEX,
  PINCODE_REGEX,
  getStateCodeByName,
  getStateNameByCode,
  parseAndValidateGstin,
  maskSensitiveValue,
};
