import * as Crypto from 'expo-crypto';
import { apiClient } from './client';
import { getMeta, setMeta } from '../db/sqlite';

const RECENT_ST_KEY = 'spare_recent_stocktakes_v1';

export function makeIdempotencyKey(prefix = 'sp') {
  try {
    return `${prefix}-${Crypto.randomUUID()}`;
  } catch {
    return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

export function isPlanLockedError(err) {
  const status = err?.response?.status;
  const code = err?.response?.data?.code;
  if (status === 403 && code === 'PLAN_UPGRADE_REQUIRED') {
    return {
      locked: true,
      currentPlan: err.response.data?.current_plan || 'BASIC',
      message:
        err.response.data?.error ||
        'Spare Parts module is locked on your current plan. Upgrade to unlock.',
    };
  }
  return { locked: false };
}

export async function listSpareParts(search = '') {
  const res = await apiClient.get('/api/spare-parts', {
    params: search && String(search).trim() ? { search: String(search).trim() } : {},
  });
  return Array.isArray(res.data?.items) ? res.data.items : [];
}

export async function createSparePart(payload) {
  const res = await apiClient.post('/api/spare-parts', payload);
  return res.data?.item || null;
}

export async function splitSparePartPair(id, { qty = 1, unit_mode = 'PC', reason = 'Counter pair split', idempotency_key } = {}) {
  const res = await apiClient.post(`/api/spare-parts/${id}/split-pair`, {
    qty: Number(qty || 1),
    unit_mode,
    reason,
    idempotency_key: idempotency_key || makeIdempotencyKey('split'),
  });
  return res.data;
}

export async function createSparePartSale(payload) {
  const res = await apiClient.post('/api/spare-parts/sales', {
    ...payload,
    idempotency_key: payload?.idempotency_key || makeIdempotencyKey('sp-sale'),
  });
  return res.data;
}

export async function createStocktake() {
  const res = await apiClient.post('/api/spare-parts/stocktakes', {});
  return res.data?.stocktake || null;
}

export async function submitStocktake(stocktakeId, items) {
  const res = await apiClient.post(`/api/spare-parts/stocktakes/${stocktakeId}/submit`, { items });
  return res.data;
}

export async function approveStocktake(stocktakeId, idempotency_key) {
  const res = await apiClient.post(`/api/spare-parts/stocktakes/${stocktakeId}/approve`, {
    idempotency_key: idempotency_key || makeIdempotencyKey('sp-st-app'),
  });
  return res.data;
}

export async function rejectStocktake(stocktakeId) {
  const res = await apiClient.post(`/api/spare-parts/stocktakes/${stocktakeId}/reject`, {});
  return res.data;
}

export async function listSparePartReturns() {
  const res = await apiClient.get('/api/spare-parts/returns');
  return Array.isArray(res.data?.returns) ? res.data.returns : [];
}

export async function createSparePartReturn(payload) {
  const res = await apiClient.post('/api/spare-parts/returns', {
    ...payload,
    idempotency_key: payload?.idempotency_key || makeIdempotencyKey('sp-ret'),
  });
  return res.data;
}

export async function listSparePartGrns() {
  const res = await apiClient.get('/api/spare-parts/grns');
  return Array.isArray(res.data?.grns) ? res.data.grns : [];
}

export async function getSparePartGrn(id) {
  const res = await apiClient.get(`/api/spare-parts/grns/${id}`);
  return res.data;
}

export async function createSparePartGrn(payload) {
  const res = await apiClient.post('/api/spare-parts/grns', {
    ...payload,
    idempotency_key: payload?.idempotency_key || makeIdempotencyKey('sp-grn'),
  });
  return res.data;
}

export async function listSuppliersByScope(scope = '', search = '') {
  const params = {};
  if (scope && ['CYCLE', 'SPARE_PARTS', 'BOTH'].includes(String(scope).toUpperCase())) {
    params.type = String(scope).toUpperCase();
  }
  if (search && String(search).trim()) {
    params.search = String(search).trim();
  }
  const res = await apiClient.get('/api/suppliers', { params });
  return Array.isArray(res.data?.suppliers) ? res.data.suppliers : [];
}

// Local recent stocktake tracker (since GET /api/spare-parts/stocktakes is not mounted on backend yet)
export async function getRecentStocktakes() {
  try {
    const raw = await getMeta(RECENT_ST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function saveRecentStocktake(entry) {
  if (!entry?.id) return [];
  const prev = await getRecentStocktakes();
  const next = [entry, ...prev.filter((r) => r.id !== entry.id)].slice(0, 15);
  await setMeta(RECENT_ST_KEY, JSON.stringify(next));
  return next;
}
