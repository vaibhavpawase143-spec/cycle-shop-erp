import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import apiClient from '../api/client';

const CACHE_KEY = 'cyclepro_settings_cache_v1';

const FALLBACK_SETTINGS = {
  general: {
    startup_screen: '/dashboard',
    default_financial_year: '2026-27',
    auto_logout_minutes: 0,
    barcode_scanner_mode: 'USB_HID',
    default_unit: 'PCS',
    currency: 'INR',
  },
  regional: {
    language: 'en',
    date_format: 'DD/MM/YYYY',
    time_format: '12H',
    number_format: 'en-IN',
    currency_symbol: '₹',
    timezone: 'Asia/Kolkata',
  },
};

const FALLBACK_PREFS = {
  language: 'en',
  theme: 'light',
  font_size: 'medium',
  ui_density: 'comfortable',
  shortcuts_json: {
    new_sale: 'F2',
    new_purchase: 'F4',
    quick_search: 'Ctrl+K',
    open_settings: 'Ctrl+,',
  },
};

const SettingsContext = createContext(null);

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_e) {
    return null;
  }
}

export function SettingsProvider({ children }) {
  const cached = readCache();
  const [shopProfile, setShopProfile] = useState(cached?.shopProfile || null);
  const [shopSettings, setShopSettings] = useState(cached?.shopSettings || FALLBACK_SETTINGS);
  const [userPrefs, setUserPrefs] = useState(cached?.userPrefs || FALLBACK_PREFS);
  const [templates, setTemplates] = useState(cached?.templates || []);
  const [access, setAccess] = useState(cached?.access || { is_owner: false, can_manage_settings: false });
  const [loading, setLoading] = useState(false);

  const persistCache = useCallback((next) => {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(next));
    } catch (_e) {
      // ignore storage quota failures
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) return;
    setLoading(true);
    try {
      const [shopRes, prefRes] = await Promise.all([
        apiClient.get('/settings/shop'),
        apiClient.get('/settings/user-preferences').catch(() => ({ data: { preferences: FALLBACK_PREFS } })),
      ]);

      const nextProfile = shopRes.data?.shop_profile || null;
      const nextSettings = shopRes.data?.settings || FALLBACK_SETTINGS;
      const nextTemplates = shopRes.data?.templates || [];
      const nextAccess = shopRes.data?.access || { is_owner: false, can_manage_settings: false };
      const nextPrefs = prefRes.data?.preferences || FALLBACK_PREFS;

      setShopProfile(nextProfile);
      setShopSettings(nextSettings);
      setTemplates(nextTemplates);
      setAccess(nextAccess);
      setUserPrefs(nextPrefs);

      persistCache({
        shopProfile: nextProfile,
        shopSettings: nextSettings,
        templates: nextTemplates,
        access: nextAccess,
        userPrefs: nextPrefs,
      });
    } catch (_err) {
      // keep cached offline defaults
    } finally {
      setLoading(false);
    }
  }, [persistCache]);

  useEffect(() => {
    refreshSettings();
  }, [refreshSettings]);

  const effectiveLanguage = userPrefs?.language || shopSettings?.regional?.language || 'en';
  const rawTheme = userPrefs?.theme || 'light';
  const effectiveTheme =
    rawTheme === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)')?.matches
        ? 'dark'
        : 'light'
      : rawTheme;
  const effectiveFontSize = userPrefs?.font_size || 'medium';
  const effectiveDensity = userPrefs?.ui_density || 'comfortable';

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', effectiveTheme);
    root.setAttribute('data-font-size', effectiveFontSize);
    root.setAttribute('data-density', effectiveDensity);
    root.setAttribute('lang', effectiveLanguage === 'mr' ? 'mr' : 'en');
  }, [effectiveTheme, effectiveFontSize, effectiveDensity, effectiveLanguage]);

  const updateShopSection = async (section, payload) => {
    const res = await apiClient.patch(`/settings/shop/${section}`, payload);
    const updated = res.data?.settings;
    if (updated) {
      setShopSettings(updated);
      persistCache({
        shopProfile,
        shopSettings: updated,
        templates,
        access,
        userPrefs,
      });
    }
    return updated;
  };

  const updateShopProfile = async (payload) => {
    const res = await apiClient.put('/settings/shop-profile', payload);
    const updated = res.data?.shop_profile;
    if (updated) {
      setShopProfile(updated);
      persistCache({
        shopProfile: updated,
        shopSettings,
        templates,
        access,
        userPrefs,
      });
    }
    return updated;
  };

  const saveUserPrefs = async (payload) => {
    const res = await apiClient.put('/settings/user-preferences', payload);
    const saved = res.data?.preferences;
    if (saved) {
      setUserPrefs(saved);
      persistCache({
        shopProfile,
        shopSettings,
        templates,
        access,
        userPrefs: saved,
      });
    }
    return saved;
  };

  const value = {
    loading,
    shopProfile,
    shopSettings,
    userPrefs,
    templates,
    setTemplates,
    access,
    language: effectiveLanguage,
    theme: effectiveTheme,
    fontSize: effectiveFontSize,
    uiDensity: effectiveDensity,
    regionalConfig: shopSettings?.regional || FALLBACK_SETTINGS.regional,
    refreshSettings,
    updateShopSection,
    updateShopProfile,
    saveUserPrefs,
  };

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    return {
      loading: false,
      shopProfile: null,
      shopSettings: FALLBACK_SETTINGS,
      userPrefs: FALLBACK_PREFS,
      templates: [],
      setTemplates: () => {},
      access: { is_owner: false, can_manage_settings: false },
      language: 'en',
      theme: 'light',
      fontSize: 'medium',
      uiDensity: 'comfortable',
      regionalConfig: FALLBACK_SETTINGS.regional,
      refreshSettings: async () => {},
      updateShopSection: async () => {},
      updateShopProfile: async () => {},
      saveUserPrefs: async () => {},
    };
  }
  return ctx;
}
