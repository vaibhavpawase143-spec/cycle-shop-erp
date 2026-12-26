import { useEffect, useRef } from 'react';

const DATA_UPDATED_EVENT = 'cyclepro:data-updated';
const SCOPE_CHANGED_EVENT = 'cyclepro:scope-changed';

/**
 * Broadcasts a domain-scoped data update event so other mounted pages
 * and widgets can refresh silently in the background.
 *
 * @param {string} [domain='*'] - e.g. 'stock', 'sales', 'purchases', 'suppliers', 'staff', 'settings', or '*'
 */
export function emitDataUpdated(domain = '*') {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(DATA_UPDATED_EVENT, {
      detail: { domain, timestamp: Date.now() },
    })
  );
}

/**
 * Broadcasts a firm/shop scope switch event so contexts, stores, and pages
 * clear cached firm data and re-fetch immediately.
 */
export function emitScopeChanged({ shopId = '', firmId = '', scopeEpoch = 0, reason = 'firm-switch' } = {}) {
  if (typeof window === 'undefined') return;
  const detail = { shopId, firmId, scopeEpoch, reason, timestamp: Date.now() };
  window.dispatchEvent(new CustomEvent(SCOPE_CHANGED_EVENT, { detail }));
  window.dispatchEvent(new CustomEvent('firm-switched', { detail }));
  emitDataUpdated('*');
}

/**
 * Automatically invokes `reloadFn` when a matching `cyclepro:data-updated`
 * event fires OR when the browser/Electron window regains focus.
 *
 * @param {string|string[]} domains - Domain(s) to listen for (e.g. ['stock', 'sales'])
 * @param {Function} reloadFn - Background refresh callback
 * @param {object} [options]
 * @param {boolean} [options.enabled=true]
 * @param {number} [options.focusCooldownMs=1500]
 */
export function useAutoRefresh(domains, reloadFn, { enabled = true, focusCooldownMs = 1500 } = {}) {
  const reloadRef = useRef(reloadFn);
  reloadRef.current = reloadFn;

  const domainKey = Array.isArray(domains) ? domains.join('|') : String(domains || '*');

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;

    const domainList = domainKey
      .split('|')
      .map((d) => d.trim())
      .filter(Boolean);

    let lastFocusRefresh = 0;

    const handleDataUpdated = (event) => {
      const incoming = event?.detail?.domain;
      const matches =
        domainList.length === 0 ||
        domainList.includes('*') ||
        !incoming ||
        incoming === '*' ||
        domainList.includes(incoming);

      if (matches && typeof reloadRef.current === 'function') {
        reloadRef.current(event?.detail);
      }
    };

    const handleWindowWake = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastFocusRefresh < focusCooldownMs) return;
      lastFocusRefresh = now;
      if (typeof reloadRef.current === 'function') {
        reloadRef.current({ domain: 'focus', timestamp: now });
      }
    };

    const handleScopeChanged = (event) => {
      if (typeof reloadRef.current === 'function') {
        reloadRef.current({ domain: 'scope-changed', ...event?.detail });
      }
    };

    window.addEventListener(DATA_UPDATED_EVENT, handleDataUpdated);
    window.addEventListener(SCOPE_CHANGED_EVENT, handleScopeChanged);
    window.addEventListener('focus', handleWindowWake);
    document.addEventListener('visibilitychange', handleWindowWake);

    return () => {
      window.removeEventListener(DATA_UPDATED_EVENT, handleDataUpdated);
      window.removeEventListener(SCOPE_CHANGED_EVENT, handleScopeChanged);
      window.removeEventListener('focus', handleWindowWake);
      document.removeEventListener('visibilitychange', handleWindowWake);
    };
  }, [enabled, domainKey, focusCooldownMs]);
}
