import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from './SettingsContext';

const MODE_KEY = 'cyclepro_mode';
const BRAND_KEY = 'cyclepro_brand_color';
export const BRAND_PRESETS = [
  { key: 'classicBlue', name: 'Classic Blue', value: '#0F3D91' },
  { key: 'emeraldGreen', name: 'Emerald Green', value: '#047857' },
  { key: 'rubyRed', name: 'Ruby Red', value: '#B91C1C' },
  { key: 'sunsetOrange', name: 'Sunset Orange', value: '#C2410C' },
  { key: 'royalIndigo', name: 'Royal Indigo', value: '#4338CA' },
  { key: 'teal', name: 'Teal', value: '#0F766E' },
];
const ThemeContext = createContext(null);

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (_error) {
    return null;
  }
}

function validHex(value) {
  return /^#[0-9a-fA-F]{6}$/.test(value || '');
}

function colorLuminance(channels) {
  return channels
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
}

function hexChannels(hex) {
  return hex.slice(1).match(/.{2}/g).map((part) => parseInt(part, 16) / 255);
}

function readableForeground(hex) {
  return colorLuminance(hexChannels(hex)) > 0.42 ? '#0F172A' : '#FFFFFF';
}

function brandTextColor(hex, mode) {
  const channels = hexChannels(hex);
  if (mode === 'light') {
    return colorLuminance(channels) > 0.18 ? '#0F172A' : hex;
  }
  if (colorLuminance(channels) > 0.27) return hex;
  for (let amount = 0.2; amount <= 1; amount += 0.1) {
    const lightened = channels.map((channel) => channel + (1 - channel) * amount);
    if (colorLuminance(lightened) > 0.27) {
      return `#${lightened.map((channel) => Math.round(channel * 255).toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return '#BFDBFE';
}

function systemMode() {
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }) {
  const { theme: savedPreference, saveUserPrefs } = useSettings();
  const modeStorageExists = useRef(readStorage(MODE_KEY) !== null);
  const userSelectedMode = useRef(false);
  const [mode, setModeState] = useState(() => {
    const saved = readStorage(MODE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (saved === 'system') return systemMode();
    if (savedPreference === 'dark' || savedPreference === 'light') {
      try {
        localStorage.setItem(MODE_KEY, savedPreference);
      } catch (_error) {
        // Keep the saved preference active for this session if storage is unavailable.
      }
      return savedPreference;
    }
    if (savedPreference === 'system') return systemMode();
    try {
      localStorage.setItem(MODE_KEY, 'light');
    } catch (_error) {
      // Keep the default mode active for this session if storage is unavailable.
    }
    return 'light';
  });
  const [brandColor, setBrandColorState] = useState(() => {
    const saved = readStorage(BRAND_KEY);
    if (validHex(saved)) return saved.toUpperCase();
    try {
      localStorage.setItem(BRAND_KEY, BRAND_PRESETS[0].value);
    } catch (_error) {
      // Keep the default brand color active for this session if storage is unavailable.
    }
    return BRAND_PRESETS[0].value;
  });

  const setMode = useCallback((nextMode, { syncPreference = true } = {}) => {
    const resolved = nextMode === 'system' ? systemMode() : nextMode === 'dark' ? 'dark' : 'light';
    userSelectedMode.current = true;
    setModeState(resolved);
    try {
      localStorage.setItem(MODE_KEY, nextMode === 'system' ? 'system' : resolved);
    } catch (_error) {
      // Keep the mode active for this session if storage is unavailable.
    }
    if (syncPreference && savedPreference !== nextMode) {
      saveUserPrefs({ theme: nextMode });
    }
  }, [saveUserPrefs, savedPreference]);

  useEffect(() => {
    if (modeStorageExists.current || userSelectedMode.current) return;
    const preference = ['light', 'dark', 'system'].includes(savedPreference) ? savedPreference : 'light';
    setModeState(preference === 'system' ? systemMode() : preference);
    try {
      localStorage.setItem(MODE_KEY, preference);
    } catch (_error) {
      // Keep the saved preference active for this session if storage is unavailable.
    }
  }, [savedPreference]);

  const toggleMode = useCallback(() => setMode(mode === 'dark' ? 'light' : 'dark'), [mode, setMode]);

  const setBrandColor = useCallback((color) => {
    if (!validHex(color)) return false;
    const normalized = color.toUpperCase();
    setBrandColorState(normalized);
    try {
      localStorage.setItem(BRAND_KEY, normalized);
    } catch (_error) {
      // Keep the color active for this session if storage is unavailable.
    }
    return true;
  }, []);

  const resetBrandColor = useCallback(() => setBrandColor(BRAND_PRESETS[0].value), [setBrandColor]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.classList.toggle('dark', mode === 'dark');
    root.style.setProperty('--brand-color', brandColor);
    root.style.setProperty('--theme-primary', brandColor);
    root.style.setProperty('--theme-primary-hover', `color-mix(in srgb, ${brandColor} 84%, #000000)`);
    root.style.setProperty(
      '--theme-border',
      `color-mix(in srgb, ${brandColor} ${mode === 'dark' ? '22%' : '12%'}, ${mode === 'dark' ? '#334155' : '#CBD5E1'})`
    );
    root.style.setProperty('--theme-focus-ring', `color-mix(in srgb, ${brandColor} 30%, transparent)`);
    root.style.setProperty(
      '--theme-soft-bg',
      `color-mix(in srgb, ${brandColor} ${mode === 'dark' ? '20%' : '8%'}, ${mode === 'dark' ? '#1E293B' : '#FFFFFF'})`
    );
    root.style.setProperty('--brand-foreground', readableForeground(brandColor));
    root.style.setProperty('--brand-text-color', brandTextColor(brandColor, mode));
  }, [mode, brandColor]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return undefined;
    const onChange = () => {
      if (readStorage(MODE_KEY) === 'system') {
        setModeState(systemMode());
      }
    };
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, [savedPreference]);

  const value = useMemo(() => ({
    mode,
    brandColor,
    presets: BRAND_PRESETS,
    setMode,
    toggleMode,
    setBrandColor,
    resetBrandColor,
  }), [mode, brandColor, setMode, toggleMode, setBrandColor, resetBrandColor]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme must be used within ThemeProvider');
  return context;
}
