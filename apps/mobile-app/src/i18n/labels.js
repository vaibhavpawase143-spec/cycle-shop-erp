import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getSavedLanguage, saveLanguage } from '../storage/secure';

export const STRINGS = {
  EN: {
    // Tabs
    tab_home: 'Home',
    tab_stock: 'Stock',
    tab_udhaari: 'Udhaari',
    tab_more: 'More',
    tab_bill: 'Bill',
    tab_today: 'Today',

    // Headers
    hdr_owner_home: 'Owner Home',
    hdr_stock: 'Stock & Scan',
    hdr_udhaari: 'Udhaari Dues',
    hdr_more: 'Reports & Admin',
    hdr_bills_reports: 'Bills & Reports',
    hdr_ledger: 'Ledger & Balances',
    hdr_purchase: 'Purchase / Stock Inward',
    hdr_quick_bill: 'Quick Bill',
    hdr_stock_check: 'Stock Check',
    hdr_my_today: 'My Today & Sync',

    // Period Filter
    period_today: 'Today',
    period_week: 'Weekly',
    period_month: 'Monthly',
    period_all: 'All',

    // Sync
    sync_online_lan: 'Online LAN',
    sync_online_vps: 'Online VPS',
    sync_offline: 'Offline',
    sync_btn: 'Sync',
    sync_syncing: 'Syncing',
    sync_last: 'Last synced',
    sync_done: 'Synced with desktop server',
    sync_failed: 'Sync failed — saved locally',

    // Owner Home & Quick Actions
    sale_suffix: 'Sale',
    collected: 'Collected',
    est_profit: 'Est. Profit',
    total_bills: 'Total Bills',
    pending_udhaari: 'Pending Udhaari',
    low_stock: 'Low Stock',
    quick_actions: 'Quick Actions',
    owner_shortcuts: 'Owner Shortcuts',
    qa_new_sale: 'New Sale',
    qa_scan_qr: 'Scan QR',
    qa_bills_reports: 'Bills & Reports',
    qa_ledger: 'Ledger',
    qa_purchase: 'Purchase',
    qa_return: 'Return',
    view_all: 'View All',

    // Buttons & Labels
    collect: 'Collect',
    remind: 'Remind',
    scan: 'Scan',
    inward: 'Inward',
    share_low_stock: 'Share Low Stock',
    collect_payment: 'Collect Payment',
    save_payment: 'Save Payment',
    language: 'Language',
    logout: 'Logout',
    manual_sync: 'Manual Sync Now',
  },
  MR: {
    // Tabs
    tab_home: 'होम',
    tab_stock: 'स्टॉक',
    tab_udhaari: 'उधारी',
    tab_more: 'अधिक',
    tab_bill: 'बिल',
    tab_today: 'आज',

    // Headers
    hdr_owner_home: 'ओनर होम',
    hdr_stock: 'स्टॉक व स्कॅन',
    hdr_udhaari: 'उधारी येणे',
    hdr_more: 'रिपोर्ट्स व सेटिंग्ज',
    hdr_bills_reports: 'बिले व रिपोर्ट्स',
    hdr_ledger: 'लेजर व शिल्लक',
    hdr_purchase: 'खरेदी / स्टॉक आवक',
    hdr_quick_bill: 'क्विक बिल',
    hdr_stock_check: 'स्टॉक तपासणी',
    hdr_my_today: 'माझे आजचे काम',

    // Period Filter
    period_today: 'आज',
    period_week: 'आठवडा',
    period_month: 'महिना',
    period_all: 'सर्व',

    // Sync
    sync_online_lan: 'ऑनलाइन LAN',
    sync_online_vps: 'ऑनलाइन VPS',
    sync_offline: 'ऑफलाइन',
    sync_btn: 'सिंक',
    sync_syncing: 'सिंक होत आहे',
    sync_last: 'शेवटचे सिंक',
    sync_done: 'डेस्कटॉपशी सिंक पूर्ण',
    sync_failed: 'सिंक अयशस्वी — लोकल सेव्ह',

    // Owner Home & Quick Actions
    sale_suffix: 'विक्री',
    collected: 'वसुली',
    est_profit: 'अंदाजित नफा',
    total_bills: 'एकूण बिले',
    pending_udhaari: 'बाकी उधारी',
    low_stock: 'कमी स्टॉक',
    quick_actions: 'क्विक अॅक्शन',
    owner_shortcuts: 'ओनर शॉर्टकट',
    qa_new_sale: 'नवीन बिल',
    qa_scan_qr: 'QR स्कॅन',
    qa_bills_reports: 'बिले व रिपोर्ट्स',
    qa_ledger: 'लेजर',
    qa_purchase: 'खरेदी',
    qa_return: 'परतावा',
    view_all: 'सर्व पहा',

    // Buttons & Labels
    collect: 'वसुली',
    remind: 'रिमाइंडर',
    scan: 'स्कॅन',
    inward: 'आवक',
    share_low_stock: 'कमी स्टॉक शेअर',
    collect_payment: 'पेमेंट घ्या',
    save_payment: 'पेमेंट सेव्ह करा',
    language: 'भाषा',
    logout: 'लॉगआउट',
    manual_sync: 'मॅन्युअल सिंक करा',
  },
};

const I18nContext = createContext({
  lang: 'EN',
  setLang: async () => {},
  toggleLang: async () => {},
  t: (key, fallback) => STRINGS.EN[key] || fallback || key,
});

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState('EN');

  useEffect(() => {
    getSavedLanguage().then((saved) => {
      if (saved === 'MR' || saved === 'EN') setLangState(saved);
    });
  }, []);

  const setLang = useCallback(async (next) => {
    const clean = next === 'MR' ? 'MR' : 'EN';
    setLangState(clean);
    await saveLanguage(clean);
  }, []);

  const toggleLang = useCallback(async () => {
    const next = lang === 'MR' ? 'EN' : 'MR';
    await setLang(next);
    return next;
  }, [lang, setLang]);

  const t = useCallback(
    (key, fallback) => {
      return STRINGS[lang]?.[key] || STRINGS.EN[key] || fallback || key;
    },
    [lang]
  );

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
