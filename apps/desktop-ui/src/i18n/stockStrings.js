import en from './locales/en.json';
import mr from './locales/mr.json';

const extra = {
  en: {
    pcsOnly: 'PCS Only', allAgeing: 'All Ageing', ageingColumns: 'Ageing (0-30 / 31-60 / 61-90 / 90+)', valuation: 'Valuation',
    selectAllUnits: 'Select all available units', printBarcode: 'Print Barcode Sticker', damagedReturnedTitle: 'Damaged & Returned Units',
    noDamaged: 'No damaged or returned units.', adjustmentHistory: 'Stock Adjustment Audit History', frameNumber: 'Frame Number',
    modelVariant: 'Model / Variant', typeStatusChange: 'Type & Status Change', reason: 'Reason', approval: 'Approval',
    reconciliationInstruction: 'Enter one Frame Number per line (or comma-separated) to verify against system AVAILABLE stock.',
    runReconciliation: 'Run Reconciliation', missingInShop: 'Missing in Shop:', unrecordedFrames: 'Unrecorded Frame Nos:',
    bulkHint: 'Download sample CSV template, fill Frame Numbers & costs, upload to preview and import.', downloadSample: 'Download Sample CSV',
    rowsReady: 'row(s) ready to import', importOpening: 'Import Opening Stock', inserted: 'Inserted:', skippedDuplicates: 'Skipped Duplicates:',
    landingCostBreakdown: 'Landing Cost Breakdown', purchasePrice: 'Purchase Price', gstAmount: 'GST Amount', transportCost: 'Transport Cost',
    fittingCost: 'Fitting Cost', lockBellCost: 'Lock/Bell Cost', totalLandingCost: 'Total Landing Cost', updateUnit: 'Update Cycle Unit',
    replacementHistory: 'E-Cycle Part Replacement History', replacePart: 'Replace E-Cycle Part', replaceBattery: '+ Replace Battery / Motor / Charger',
    batterySerial: 'Battery Serial No', chargerSerial: 'Charger Serial No', motorSerial: 'Motor Serial No', partType: 'Part Type',
    newSerial: 'New Serial Number', replacementDate: 'Replacement Date', saveReplacement: 'Save Replacement',
    charger: 'Charger', battery: 'Battery', motor: 'Motor', openingUnit: 'Add Opening Stock Unit', cycleVariant: 'Cycle Variant',
    frameRequired: 'Frame Number', hsnCode: 'HSN Code', sellingPriceLabel: 'Selling Price (₹)', purchasePriceLabel: 'Purchase Price (₹)',
    gstAmountLabel: 'GST Amount (₹)', batterySerialE: 'Battery Serial (E-Cycle)', chargerSerialE: 'Charger Serial (E-Cycle)',
    motorSerialE: 'Motor Serial (E-Cycle)', saveOpening: 'Save Opening Unit', adjustStatus: 'Adjust Stock Status', cycleUnit: 'Cycle Unit',
    adjustmentType: 'Adjustment Type', newStatus: 'New Status', damaged: 'DAMAGED', returned: 'RETURNED', found: 'FOUND', correction: 'CORRECTION',
    saveAdjustment: 'Save Adjustment', reasonRequired: 'Reason',
    partReplaced: 'replaced for', unitUpdated: 'Unit updated.', unitAdded: 'Opening stock unit added.', adjustmentRecorded: 'Stock adjustment recorded',
  },
  mr: {
    pcsOnly: 'फक्त नग', allAgeing: 'सर्व वयोत्तर', ageingColumns: 'वयोत्तर (०-३० / ३१-६० / ६१-९० / ९०+)', valuation: 'मूल्यांकन',
    selectAllUnits: 'सर्व उपलब्ध नग निवडा', printBarcode: 'बारकोड स्टिकर छापा', damagedReturnedTitle: 'नुकसानग्रस्त आणि परत केलेले नग',
    noDamaged: 'नुकसानग्रस्त किंवा परत आलेले नग नाहीत.', adjustmentHistory: 'साठा समायोजन ऑडिट इतिहास', frameNumber: 'फ्रेम क्रमांक',
    modelVariant: 'मॉडेल / प्रकार', typeStatusChange: 'प्रकार आणि स्थिती बदल', reason: 'कारण', approval: 'मंजुरी',
    reconciliationInstruction: 'प्रणालीतील उपलब्ध साठ्यासह पडताळण्यासाठी प्रत्येक ओळीत एक फ्रेम क्रमांक लिहा किंवा स्वल्पविरामाने वेगळे करा.',
    runReconciliation: 'पडताळणी करा', missingInShop: 'दुकानात गहाळ:', unrecordedFrames: 'नोंद नसलेले फ्रेम क्रमांक:',
    bulkHint: 'नमुना CSV टेम्पलेट डाउनलोड करा, फ्रेम क्रमांक आणि खर्च भरा, पूर्वावलोकन व आयात करा.', downloadSample: 'नमुना CSV डाउनलोड करा',
    rowsReady: 'ओळी आयातसाठी तयार', importOpening: 'प्रारंभिक साठा आयात करा', inserted: 'जोडले:', skippedDuplicates: 'डुप्लिकेट वगळले:',
    landingCostBreakdown: 'एकूण खरेदी खर्च तपशील', purchasePrice: 'खरेदी किंमत', gstAmount: 'जीएसटी रक्कम', transportCost: 'वाहतूक खर्च',
    fittingCost: 'फिटिंग खर्च', lockBellCost: 'लॉक/बेल खर्च', totalLandingCost: 'एकूण खरेदी खर्च', updateUnit: 'सायकल नग अद्ययावत करा',
    replacementHistory: 'ई-सायकल भाग बदलण्याचा इतिहास', replacePart: 'ई-सायकल भाग बदला', replaceBattery: '+ बॅटरी / मोटर / चार्जर बदला',
    batterySerial: 'बॅटरी अनुक्रमांक', chargerSerial: 'चार्जर अनुक्रमांक', motorSerial: 'मोटर अनुक्रमांक', partType: 'भागाचा प्रकार',
    newSerial: 'नवीन अनुक्रमांक', replacementDate: 'बदलण्याची तारीख', saveReplacement: 'बदल जतन करा',
    charger: 'चार्जर', battery: 'बॅटरी', motor: 'मोटर', openingUnit: 'प्रारंभिक साठा नग जोडा', cycleVariant: 'सायकल प्रकार',
    frameRequired: 'फ्रेम क्रमांक', hsnCode: 'एचएसएन क्रमांक', sellingPriceLabel: 'विक्री किंमत (₹)', purchasePriceLabel: 'खरेदी किंमत (₹)',
    gstAmountLabel: 'जीएसटी रक्कम (₹)', batterySerialE: 'बॅटरी अनुक्रमांक (ई-सायकल)', chargerSerialE: 'चार्जर अनुक्रमांक (ई-सायकल)',
    motorSerialE: 'मोटर अनुक्रमांक (ई-सायकल)', saveOpening: 'प्रारंभिक नग जतन करा', adjustStatus: 'साठा स्थिति समायोजित करा', cycleUnit: 'सायकल नग',
    adjustmentType: 'समायोजन प्रकार', newStatus: 'नवीन स्थिति', damaged: 'नुकसानग्रस्त', returned: 'परत केलेले', found: 'सापडले', correction: 'सुधारणा',
    saveAdjustment: 'समायोजन जतन करा', reasonRequired: 'कारण',
    partReplaced: 'साठी बदलले', unitUpdated: 'नग अद्ययावत केला.', unitAdded: 'प्रारंभिक साठा नग जोडला.', adjustmentRecorded: 'साठा समायोजन नोंदवले',
  },
};

export const STOCK_STRINGS = {
  en: { ...en.stock, ...extra.en },
  mr: { ...mr.stock, ...extra.mr },
};
