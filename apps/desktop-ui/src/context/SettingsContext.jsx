import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import apiClient, { getApiScopeEpoch } from '../api/client';
import { getStoredToken } from '../utils/authStorage';

const CACHE_KEY = 'cyclepro_settings_cache_v1';
const THEME_STORAGE_KEY = 'cyclepro_theme_override';

export function clearSettingsCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch (_e) {
    // ignore storage errors
  }
}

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
  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY);
    } catch (_e) {
      return null;
    }
  })();
  const initialPrefs = cached?.userPrefs
    ? { ...cached.userPrefs, ...(savedTheme ? { theme: savedTheme } : {}) }
    : { ...FALLBACK_PREFS, ...(savedTheme ? { theme: savedTheme } : {}) };

  const [shopProfile, setShopProfile] = useState(cached?.shopProfile || null);
  const [shopSettings, setShopSettings] = useState(cached?.shopSettings || FALLBACK_SETTINGS);
  const [userPrefs, setUserPrefs] = useState(initialPrefs);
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
    const token = getStoredToken();
    if (!token) return;
    const reqEpoch = getApiScopeEpoch();
    setLoading(true);
    try {
      const bust = { params: { _t: Date.now() } };
      const [shopRes, prefRes] = await Promise.all([
        apiClient.get('/settings/shop', bust),
        apiClient.get('/settings/user-preferences', bust).catch(() => ({ data: { preferences: FALLBACK_PREFS } })),
      ]);
      if (reqEpoch !== getApiScopeEpoch()) return;

      const nextProfile = shopRes.data?.shop_profile || null;
      const nextSettings = shopRes.data?.settings || FALLBACK_SETTINGS;
      const nextTemplates = shopRes.data?.templates || [];
      const nextAccess = shopRes.data?.access || { is_owner: false, can_manage_settings: false };
      let themeOverride = null;
      try {
        themeOverride = localStorage.getItem(THEME_STORAGE_KEY);
      } catch (_e) {
        themeOverride = null;
      }
      const fetchedPrefs = prefRes.data?.preferences || FALLBACK_PREFS;
      const nextPrefs = themeOverride ? { ...fetchedPrefs, theme: themeOverride } : fetchedPrefs;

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

  useEffect(() => {
    const onScopeChanged = () => {
      clearSettingsCache();
      setTemplates([]);
      refreshSettings();
    };
    const onStorageSync = (e) => {
      if (e.key === CACHE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (parsed?.shopSettings) setShopSettings(parsed.shopSettings);
          if (parsed?.shopProfile) setShopProfile(parsed.shopProfile);
          if (Array.isArray(parsed?.templates)) setTemplates(parsed.templates);
          if (parsed?.access) setAccess(parsed.access);
          if (parsed?.userPrefs) setUserPrefs(parsed.userPrefs);
        } catch (_e) {
          // ignore malformed storage entry
        }
      }
    };
    window.addEventListener('cyclepro:scope-changed', onScopeChanged);
    window.addEventListener('storage', onStorageSync);
    return () => {
      window.removeEventListener('cyclepro:scope-changed', onScopeChanged);
      window.removeEventListener('storage', onStorageSync);
    };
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
    root.setAttribute('data-font-size', effectiveFontSize);
    root.setAttribute('data-density', effectiveDensity);
  }, [effectiveFontSize, effectiveDensity]);

  const updateShopSection = async (section, payload) => {
    const res = await apiClient.patch(`/settings/shop/${section}`, payload);
    const updated = res.data?.settings;
    if (updated) {
      let mergedSettings = updated;
      setShopSettings((prev) => {
        mergedSettings = {
          ...(prev || FALLBACK_SETTINGS),
          ...updated,
          custom_bill_fields: Array.isArray(updated.custom_bill_fields)
            ? updated.custom_bill_fields
            : Array.isArray(prev?.custom_bill_fields)
              ? prev.custom_bill_fields
              : [],
          ux_preferences:
            updated.ux_preferences && typeof updated.ux_preferences === 'object'
              ? updated.ux_preferences
              : prev?.ux_preferences && typeof prev.ux_preferences === 'object'
                ? prev.ux_preferences
                : {},
        };
        persistCache({
          shopProfile,
          shopSettings: mergedSettings,
          templates,
          access,
          userPrefs,
        });
        return mergedSettings;
      });
      window.dispatchEvent(new CustomEvent('cyclepro:settings-updated', { detail: { section, settings: mergedSettings } }));
      return mergedSettings;
    }
    await refreshSettings();
    window.dispatchEvent(new CustomEvent('cyclepro:settings-updated', { detail: { section } }));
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
      window.dispatchEvent(new Event('cyclepro:settings-updated'));
    }
    return updated;
  };

  const saveUserPrefs = async (payload) => {
    const optimistic = { ...userPrefs, ...payload };
    if (optimistic.theme) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, optimistic.theme);
      } catch (_e) {
        // ignore
      }
    }
    setUserPrefs(optimistic);
    persistCache({
      shopProfile,
      shopSettings,
      templates,
      access,
      userPrefs: optimistic,
    });

    const token = getStoredToken();
    if (!token) return optimistic;

    try {
      const res = await apiClient.put('/settings/user-preferences', optimistic);
      const saved = res.data?.preferences;
      if (saved) {
        const synced = { ...saved, theme: optimistic.theme || saved.theme };
        setUserPrefs(synced);
        persistCache({
          shopProfile,
          shopSettings,
          templates,
          access,
          userPrefs: synced,
        });
        return synced;
      }
    } catch (_err) {
      // keep optimistic offline preference in local cache
    }
    return optimistic;
  };

  const toggleTheme = async () => {
    const nextTheme = effectiveTheme === 'dark' ? 'light' : 'dark';
    return saveUserPrefs({ theme: nextTheme });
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
    toggleTheme,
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
