import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import en from './locales/en.json';
import mr from './locales/mr.json';
import { DASHBOARD_STRINGS } from './dashboardStrings';
import { LEDGER_STRINGS } from './ledgerStrings';
import { APP_NAV_GROUP_LABELS, APP_NAV_LABELS, SETTINGS_STRINGS } from './settingsStrings';

const LANGUAGE_KEY = 'cyclepro_lang';
const LOCALES = {
  en: {
    ...en,
    nav: { groups: APP_NAV_GROUP_LABELS.en, items: APP_NAV_LABELS.en },
    dashboard: DASHBOARD_STRINGS.en,
    ledger: LEDGER_STRINGS.en,
    settings: {
      ...en.settings,
      title: SETTINGS_STRINGS.en.pageTitle,
      subtitle: SETTINGS_STRINGS.en.pageSubtitle,
      readOnly: SETTINGS_STRINGS.en.readOnlyBanner,
      saved: SETTINGS_STRINGS.en.savedSuccess,
      sections: SETTINGS_STRINGS.en.sections,
    },
  },
  mr: {
    ...mr,
    nav: { groups: APP_NAV_GROUP_LABELS.mr, items: APP_NAV_LABELS.mr },
    dashboard: DASHBOARD_STRINGS.mr,
    ledger: LEDGER_STRINGS.mr,
    settings: {
      ...mr.settings,
      title: SETTINGS_STRINGS.mr.pageTitle,
      subtitle: SETTINGS_STRINGS.mr.pageSubtitle,
      readOnly: SETTINGS_STRINGS.mr.readOnlyBanner,
      saved: SETTINGS_STRINGS.mr.savedSuccess,
      sections: SETTINGS_STRINGS.mr.sections,
    },
  },
};
const LanguageContext = createContext(null);

function storedLanguage() {
  try {
    const saved = localStorage.getItem(LANGUAGE_KEY);
    return saved === 'mr' ? 'mr' : 'en';
  } catch (_error) {
    return 'en';
  }
}

function getPath(source, path) {
  return path.split('.').reduce((value, key) => value?.[key], source);
}

export function LanguageProvider({ children }) {
  const [language, setLanguageState] = useState(storedLanguage);

  const setLanguage = useCallback((next) => {
    const safeLanguage = next === 'mr' ? 'mr' : 'en';
    setLanguageState(safeLanguage);
    try {
      localStorage.setItem(LANGUAGE_KEY, safeLanguage);
    } catch (_error) {
      // Keep the language change active for this session if storage is unavailable.
    }
  }, []);

  const toggleLanguage = useCallback(() => setLanguage(language === 'en' ? 'mr' : 'en'), [language, setLanguage]);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      localStorage.setItem(LANGUAGE_KEY, language);
    } catch (_error) {
      // Keep the language change active for this session if storage is unavailable.
    }
  }, [language]);

  const value = useMemo(() => ({
    language,
    locale: LOCALES[language] || en,
    setLanguage,
    toggleLanguage,
    t: (path) => getPath(LOCALES[language], path) ?? getPath(en, path) ?? path,
  }), [language, setLanguage, toggleLanguage]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used within LanguageProvider');
  return context;
}
