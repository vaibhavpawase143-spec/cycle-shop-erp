export const GST_STRINGS = {
  en: {
    pageTitle: 'GST & Accounting',
    pageSubtitle: 'Statutory GST Filings (GSTR-1, GSTR-3B, GSTR-2B), HSN & ITC, P&L, Trial Balance & E-Invoice',
    fyLabel: 'Financial Year',
    periodLabel: 'Return Period',
    fullFy: 'Full FY',
    gstModeRegular: 'REGULAR GST',
    gstModeComposition: 'COMPOSITION',
    gstModeNonGst: 'NON-GST',
    exportGstr1Json: 'Export GSTR-1 JSON',
    exportCaPack: 'Export CA Report Pack',
    refreshData: 'Refresh',
    loading: 'Loading GST & accounting data...',
    noData: 'No records found for selected period.',
    // Top 5 KPIs
    kpiOutputTax: 'Total Output GST',
    kpiInputItc: 'Eligible Input ITC',
    kpiNetPayable: 'Net Cash GST Payable',
    kpiUnmatched2b: 'GSTR-2B Unmatched',
    kpiNetProfit: 'FY Net Profit',
    kpiRestricted: 'Owner Only',
    kpiCarryForward: 'ITC Carry Forward',
    kpiPurchasesExpenses: 'Purchases + Expenses',
    // Tabs
    tabGstr1: 'GSTR-1 Outward',
    tabGstr3b: 'GSTR-3B & Set-Off',
    tabGstr2b: 'GSTR-2B Reconcile',
    tabHsnItc: 'HSN & Expense ITC',
    tabAccounting: 'P&L & Trial Balance',
    tabAuditEinvoice: 'Audit Trail & E-Invoice',
    // GSTR-1
    gstr1SubB2B: 'B2B Invoices',
    gstr1SubB2CL: 'B2CL (> ₹2.5L)',
    gstr1SubB2CS: 'B2CS Summary',
    gstr1SubCdn: 'Credit / Debit Notes',
    gstr1SubHsn: 'HSN Summary (PCS)',
    gstr1SubDocs: 'Docs Issued',
    exportCsv: 'Export CSV',
    // GSTR-3B
    table31Title: 'Table 3.1 — Outward & Reverse Charge Supplies',
    table32Title: 'Table 3.2 — Inter-State Supplies to Unregistered / Composition / UIN',
    table4Title: 'Table 4 — Eligible Input Tax Credit (ITC)',
    table61Title: 'Table 6.1 — Payment of Tax & Statutory ITC Set-Off (IGST → IGST/CGST/SGST)',
    compositionBannerTitle: 'Composition Dealer Summary (Section 10)',
    compositionBannerDesc: 'Under Composition Scheme, ITC is not claimed and flat composition tax applies on taxable turnover.',
    // GSTR-2B
    upload2bBtn: 'Import GSTR-2B JSON',
    paste2bPlaceholder: 'Paste GSTN GSTR-2B JSON (or { "entries": [...] }) here...',
    loadSample2b: 'Load Sample 2B JSON',
    runImport2b: 'Import & Reconcile',
    statusMatched: 'Matched',
    statusMismatched: 'Mismatched',
    statusMissingInBooks: 'Missing in Books',
    statusMissingIn2b: 'Missing in 2B',
    statusPending: 'Pending',
    createPurchaseBtn: 'Create Purchase',
    // HSN & Expense ITC
    hsnMasterTitle: 'HSN / SAC GST Rate Master (Bicycles & E-Cycles)',
    addHsnBtn: 'Add HSN Rate',
    expenseItcTitle: 'GST-Eligible Business Expense ITC Register',
    // Accounting
    pnlTitle: 'Trading & Profit & Loss Account',
    trialBalanceTitle: 'Trial Balance',
    profitMaskedNotice: 'Profit figures and stock cost valuations are restricted to Shop Owner / Authorized Accountant role.',
    // Audit & E-Invoice
    auditTrailTitle: 'Financial & Statutory Audit Trail',
    einvoiceTitle: 'B2B E-Invoice (NIC JSON) & E-Way Bill Preview',
    previewJsonBtn: 'Preview NIC JSON',
    viewDiffBtn: 'JSON Diff',
  },
  mr: {
    pageTitle: 'जीएसटी आणि लेखा (GST & Accounting)',
    pageSubtitle: 'वैधानिक जीएसटी विवरणपत्रे (GSTR-1, GSTR-3B, GSTR-2B), HSN व ITC, नफा-तोटा आणि ट्रायल बॅलन्स',
    fyLabel: 'आर्थिक वर्ष',
    periodLabel: 'रिटर्न कालावधी',
    fullFy: 'संपूर्ण वर्ष',
    gstModeRegular: 'रेग्युलर जीएसटी',
    gstModeComposition: 'कंपोझिशन',
    gstModeNonGst: 'नॉन-जीएसटी',
    exportGstr1Json: 'GSTR-1 JSON निर्यात',
    exportCaPack: 'CA रिपोर्ट पॅक निर्यात',
    refreshData: 'रिफ्रेश',
    loading: 'जीएसटी आणि लेखा माहिती लोड होत आहे...',
    noData: 'निवडलेल्या कालावधीसाठी नोंदी आढळल्या नाहीत.',
    kpiOutputTax: 'एकूण आउटपुट जीएसटी',
    kpiInputItc: 'पात्र इनपुट आयटीसी (ITC)',
    kpiNetPayable: 'निव्वळ रोख जीएसटी देय',
    kpiUnmatched2b: 'GSTR-2B न जुळलेले',
    kpiNetProfit: 'निव्वळ नफा',
    kpiRestricted: 'फक्त मालकासाठी',
    kpiCarryForward: 'पुढील आयटीसी शिल्लक',
    kpiPurchasesExpenses: 'खरेदी + खर्च आयटीसी',
    tabGstr1: 'GSTR-1 विक्री',
    tabGstr3b: 'GSTR-3B व सेट-ऑफ',
    tabGstr2b: 'GSTR-2B जुळवणी',
    tabHsnItc: 'HSN व खर्च आयटीसी',
    tabAccounting: 'नफा-तोटा व ट्रायल बॅलन्स',
    tabAuditEinvoice: 'ऑडिट लॉग व ई-इन्व्हॉइस',
    gstr1SubB2B: 'B2B बिले',
    gstr1SubB2CL: 'B2CL (> ₹2.5 लाख)',
    gstr1SubB2CS: 'B2CS सारांश',
    gstr1SubCdn: 'क्रेडिट / डेबिट नोट्स',
    gstr1SubHsn: 'HSN सारांश (PCS)',
    gstr1SubDocs: 'जारी केलेली बिले',
    exportCsv: 'CSV निर्यात',
    table31Title: 'तक्ता 3.1 — विक्री आणि रिव्हर्स चार्ज पुरवठा',
    table32Title: 'तक्ता 3.2 — आंतरराज्य अनोंदीकृत पुरवठा',
    table4Title: 'तक्ता 4 — पात्र इनपुट टॅक्स क्रेडिट (ITC)',
    table61Title: 'तक्ता 6.1 — कर भरणा आणि वैधानिक ITC सेट-ऑफ',
    compositionBannerTitle: 'कंपोझिशन योजना सारांश (कलम 10)',
    compositionBannerDesc: 'कंपोझिशन योजनेत ITC दावा करता येत नाही आणि उलाढालीवर ठराविक कर लागू होतो.',
    upload2bBtn: 'GSTR-2B JSON आयात करा',
    paste2bPlaceholder: 'GSTN GSTR-2B JSON येथे पेस्ट करा...',
    loadSample2b: 'नमुना 2B JSON भरा',
    runImport2b: 'आयात व जुळवणी करा',
    statusMatched: 'जुळलेले',
    statusMismatched: 'तफावत',
    statusMissingInBooks: 'खरेदीत नाही',
    statusMissingIn2b: '2B मध्ये नाही',
    statusPending: 'प्रलंबित',
    createPurchaseBtn: 'खरेदी नोंदवा',
    hsnMasterTitle: 'HSN जीएसटी दर मास्टर (सायकल व ई-सायकल)',
    addHsnBtn: 'नवीन HSN दर जोडा',
    expenseItcTitle: 'जीएसटी-पात्र व्यवसाय खर्च आयटीसी नोंदवही',
    pnlTitle: 'व्यापार व नफा-तोटा पत्रक (P&L)',
    trialBalanceTitle: 'तेरीज पत्रक (Trial Balance)',
    profitMaskedNotice: 'नफा व स्टॉक मूल्यांकन आकडे फक्त दुकान मालक / अधिकृत अकाउंटंटसाठी उपलब्ध आहेत.',
    auditTrailTitle: 'आर्थिक व वैधानिक ऑडिट लॉग',
    einvoiceTitle: 'B2B ई-इन्व्हॉइस (NIC JSON) व ई-वे बिल पूर्वावलोकन',
    previewJsonBtn: 'NIC JSON पहा',
    viewDiffBtn: 'JSON बदल पहा',
  },
};

export function downloadCsvFile(filename, headers, rows) {
  const escape = (val) => {
    const str = String(val ?? '');
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.map(escape).join(','),
    ...rows.map((r) => r.map(escape).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
