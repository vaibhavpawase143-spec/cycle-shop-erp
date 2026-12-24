import { apiClient } from '../api/client';
import {
  deleteLocalDraftInvoice,
  findUnitByFrameLocal,
  releaseLocalUnit,
  setMeta,
  updateLocalDraftInvoiceTotals,
} from '../db/sqlite';
import {
  deleteSyncItem,
  getPendingSyncItems,
  resetFailedItemToPending,
  updateSyncItemPayload,
} from '../db/syncQueue';
import { recalculateDraftPayload, resolveUnitGstRate } from '../utils/tax';
import { runFullSync } from './syncEngine';

export function isGstOrTotalMismatchError(errorMsg) {
  const msg = String(errorMsg || '');
  return /cannot exceed grand total|grand total|gst rate|overpay|mismatch/i.test(msg);
}

function safeParsePayload(payloadJson) {
  try {
    const parsed = JSON.parse(payloadJson || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function removeQueueItemWithCleanup(queueItem) {
  if (!queueItem?.client_tx_id) return;
  const payload = safeParsePayload(queueItem.payload_json);

  await deleteSyncItem(queueItem.client_tx_id);

  if (queueItem.local_ref_no) {
    await deleteLocalDraftInvoice(queueItem.local_ref_no);
  }

  if (String(queueItem.tx_type || '').toUpperCase() === 'SALE') {
    for (const it of Array.isArray(payload.items) ? payload.items : []) {
      if (it?.frame_number) {
        await releaseLocalUnit(it.frame_number);
      }
    }
  }

  const remaining = await getPendingSyncItems();
  const stillBad = remaining.filter((r) => r.status === 'FAILED' || r.status === 'CONFLICT');
  if (stillBad.length === 0) {
    await setMeta('last_sync_error', '');
  } else {
    const summary = stillBad
      .slice(0, 2)
      .map((fi) => `${fi.local_ref_no || fi.tx_type}: ${fi.last_error || fi.status}`)
      .join(' | ');
    await setMeta('last_sync_error', summary);
  }
}

export async function recalculateAndRetryQueueItem(queueItem) {
  if (!queueItem?.client_tx_id) {
    return { ok: false, error: 'Invalid queue item.' };
  }

  const txType = String(queueItem.tx_type || '').toUpperCase();
  if (txType !== 'SALE') {
    await resetFailedItemToPending(queueItem.client_tx_id);
    const syncRes = await runFullSync();
    return { ok: Boolean(syncRes?.ok && !(syncRes.failedCount > 0)), syncRes };
  }

  const payload = safeParsePayload(queueItem.payload_json);
  const billingMode = String(payload.billing_mode || 'GST').toUpperCase();
  const oldItems = Array.isArray(payload.items) ? payload.items : [];
  if (oldItems.length === 0) {
    return { ok: false, error: 'Draft has no cycle items to recalculate.' };
  }

  const updatedItems = [];
  for (const it of oldItems) {
    let freshUnit = null;
    if (it?.frame_number) {
      try {
        const res = await apiClient.get(`/api/stock/by-frame/${encodeURIComponent(it.frame_number)}`);
        freshUnit = res.data?.unit || res.data || null;
      } catch {
        // Offline or unreachable — fall back to local SQLite cache
      }
      if (!freshUnit) {
        freshUnit = await findUnitByFrameLocal(it.frame_number, false);
      }
    }
    updatedItems.push({
      ...it,
      hsn_code: freshUnit?.hsn_code || it.hsn_code || '87120010',
      selling_price: it.selling_price ?? freshUnit?.selling_price ?? freshUnit?.mrp ?? 0,
      gst_rate: resolveUnitGstRate(freshUnit || it, billingMode),
    });
  }

  const recalculated = recalculateDraftPayload(payload, updatedItems);
  await updateSyncItemPayload(queueItem.client_tx_id, recalculated.payload);

  if (queueItem.local_ref_no) {
    await updateLocalDraftInvoiceTotals(queueItem.local_ref_no, {
      grand_total: recalculated.totals.grandTotal,
      paid_amount: recalculated.paidAmount,
      balance_amount: recalculated.balanceAmount,
    });
  }

  const syncRes = await runFullSync();
  const matchingFail = (syncRes?.failedItems || []).find(
    (fi) => fi.client_tx_id === queueItem.client_tx_id
  );
  return {
    ok: Boolean(syncRes?.ok && !matchingFail),
    recalculated,
    syncRes,
    error: matchingFail?.error || (!syncRes?.ok ? syncRes?.error : null),
  };
}
