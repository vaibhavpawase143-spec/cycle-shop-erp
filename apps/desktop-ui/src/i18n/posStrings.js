import en from './locales/en.json';
import mr from './locales/mr.json';

const extra = {
  en: {
    cityVillage: 'City / Village', customerGstin: 'Customer GSTIN (B2B)', brandExample: 'Brand (e.g. Hero)', modelExample: 'Model (e.g. Sprint 26T)',
    frameAuto: 'Frame No. (Auto)', sizeExample: '26T', toggleECycle: 'Toggle E-Cycle (HSN 87116010)', batteryOptional: 'Battery Serial (Opt.)',
    motorOptional: 'Motor Serial (Opt.)', nextPrice: 'Next: Price', removeRow: 'Remove Row', gstInvoice: 'GST Tax Invoice',
    compositionBill: 'Composition Bill', nonGstBill: 'Non-GST Bill', printA4: 'Print: A4 Invoice', printA5: 'Print: A5 Invoice',
    printThermal: 'Print: 80mm Thermal', add: '+ Add',
  },
  mr: {
    cityVillage: 'शहर / गाव', customerGstin: 'ग्राहक जीएसटीआयएन (B2B)', brandExample: 'ब्रँड (उदा. हिरो)', modelExample: 'मॉडेल (उदा. Sprint 26T)',
    frameAuto: 'फ्रेम क्रमांक (स्वयं)', sizeExample: '२६टी', toggleECycle: 'ई-सायकल बदला (HSN 87116010)', batteryOptional: 'बॅटरी अनुक्रमांक (वैकल्पिक)',
    motorOptional: 'मोटर अनुक्रमांक (वैकल्पिक)', nextPrice: 'पुढे: किंमत', removeRow: 'ओळ काढा', gstInvoice: 'जीएसटी कर पावती',
    compositionBill: 'कंपोझिशन बिल', nonGstBill: 'नॉन-जीएसटी बिल', printA4: 'छापा: A4 पावती', printA5: 'छापा: A5 पावती',
    printThermal: 'छापा: 80mm थर्मल', add: '+ जोडा',
  },
};
export const POS_STRINGS = { en: { ...en.pos, ...extra.en }, mr: { ...mr.pos, ...extra.mr } };
