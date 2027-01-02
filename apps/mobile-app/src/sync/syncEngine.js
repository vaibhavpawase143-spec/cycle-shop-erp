import { apiClient, pingServer } from '../api/client';
import { getAuthSession, getPairingConfig } from '../storage/secure';
import {
  clearShopCache,
  getCachedCounts,
  getDb,
  getMeta,
  setMeta,
  updateLocalDraftToServerInvoice,
  upsertSyncPullData,
} from '../db/sqlite';
import { getPendingSyncItems, markSyncItemResult } from '../db/syncQueue';

let syncInFlight = null;
let lastSyncAttemptTs = 0;
const syncListeners = new Set();

export function onSyncComplete(listener) {
  if (typeof listener !== 'function') return () => {};
  syncListeners.add(listener);
  return () => {
    syncListeners.delete(listener);
  };
}

function notifyListeners(result) {
  for (const fn of Array.from(syncListeners)) {
    try {
      fn(result);
    } catch {
      // ignore listener errors
    }
  }
}

export async function getConnectionStatus() {
  const [pairing, lastSynced, lastError] = await Promise.all([
    getPairingConfig(),
    getMeta('last_synced_at'),
    getMeta('last_sync_error'),
  ]);
  const modeLabel = pairing?.mode === 'VPS' ? 'Online VPS' : 'Online LAN';

  if (!pairing?.activeUrl) {
    return { online: false, label: 'Not Paired', lastSynced, lastError: lastError || null };
  }

  try {
    await pingServer(pairing.activeUrl);
    return { online: true, label: modeLabel, lastSynced, lastError: lastError || null };
  } catch {
    return { online: false, label: 'Offline', lastSynced, lastError: lastError || null };
  }
}

async function performFullSync() {
  const [session, pairing] = await Promise.all([getAuthSession(), getPairingConfig()]);
  if (!session?.token || !pairing?.activeUrl) {
    return { ok: false, reason: 'NOT_AUTHENTICATED', error: 'Not logged in or server not paired.' };
  }

  const isOwner = String(session.role || '').toUpperCase() === 'OWNER';
  const currentShopId = String(session.shop?.id || '');

  // If user switched to a different shop, clear cached shop data so tables never mix
  const lastShopId = await getMeta('last_synced_shop_id');
  if (currentShopId && lastShopId && lastShopId !== currentShopId) {
    await clearShopCache();
  }

  const pendingRows = await getPendingSyncItems();
  const pushable = pendingRows.filter((r) => r.status === 'PENDING' || r.status === 'FAILED');

  let pushedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;
  const failedItems = [];

  if (pushable.length > 0) {
    try {
      const items = pushable.map((r) => ({
        client_tx_id: r.client_tx_id,
        tx_type: r.tx_type,
        local_ref_no: r.local_ref_no,
        payload: JSON.parse(r.payload_json || '{}'),
      }));

      const pushRes = await apiClient.post('/api/mobile/sync/push', { items });
      const results = pushRes.data?.results || [];

      for (const resItem of results) {
        const matched = pushable.find((p) => p.client_tx_id === resItem.client_tx_id);
        if (resItem.status === 'APPLIED') {
          pushedCount += 1;
          await markSyncItemResult(resItem.client_tx_id, {
            status: 'SYNCED',
            serverRefNo: resItem.server_ref_no || null,
          });
          if (matched?.local_ref_no && resItem.invoice) {
            await updateLocalDraftToServerInvoice(matched.local_ref_no, resItem.invoice);
          }
        } else if (resItem.status === 'CONFLICT') {
          conflictCount += 1;
          const reason = resItem.reason || 'Sync conflict detected';
          failedItems.push({
            client_tx_id: resItem.client_tx_id,
            local_ref_no: matched?.local_ref_no || '',
            tx_type: matched?.tx_type || 'SALE',
            status: 'CONFLICT',
            error: reason,
          });
          await markSyncItemResult(resItem.client_tx_id, {
            status: 'CONFLICT',
            error: reason,
          });
          const db = await getDb();
          await db.runAsync(
            `INSERT OR REPLACE INTO conflicts_cache (id, client_tx_id, tx_type, frame_number, local_ref_no, reason, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'OPEN', ?)`,
            [
              resItem.conflict_id || resItem.client_tx_id,
              resItem.client_tx_id,
              matched?.tx_type || 'SALE',
              resItem.frame_number || '',
              matched?.local_ref_no || '',
              reason,
              new Date().toISOString(),
            ]
          );
        } else {
          failedCount += 1;
          const errMsg = resItem.error || 'Sync item rejected by server';
          failedItems.push({
            client_tx_id: resItem.client_tx_id,
            local_ref_no: matched?.local_ref_no || '',
            tx_type: matched?.tx_type || '',
            status: 'FAILED',
            error: errMsg,
          });
          await markSyncItemResult(resItem.client_tx_id, {
            status: 'FAILED',
            error: errMsg,
          });
        }
      }
    } catch (err) {
      const errMsg = err.friendlyMessage || err.message || 'Push sync failed';
      await setMeta('last_sync_error', errMsg);
      return {
        ok: false,
        offline: Boolean(err.isOffline),
        error: errMsg,
        failedItems,
      };
    }
  }

  // Pull full dataset if SQLite cache is empty, shop changed, or Owner upgraded before ledger/accounts/templates existed
  try {
    const [since, counts, gstRatesSynced, shopProfileSynced, templatesSynced] = await Promise.all([
      getMeta('last_synced_at'),
      getCachedCounts(),
      getMeta('gst_rates_synced_v2'),
      getMeta('shop_profile_synced_v1'),
      getMeta('templates_synced_v1'),
    ]);
    const forceFull =
      gstRatesSynced !== '1' ||
      shopProfileSynced !== '1' ||
      templatesSynced !== '1' ||
      counts.units === 0 ||
      (isOwner && counts.accounts === 0 && counts.ledgerEntries === 0 && counts.payments === 0) ||
      (currentShopId && lastShopId !== currentShopId);
    const pullParams = forceFull || !since ? {} : { since };

    const pullRes = await apiClient.get('/api/mobile/sync/pull', {
      params: pullParams,
    });
    const pullData = pullRes.data || {};
    const upsertInfo = await upsertSyncPullData(pullData, isOwner);
    const serverTime = pullData.server_time || new Date().toISOString();

    await setMeta('last_synced_at', serverTime);
    await setMeta('gst_rates_synced_v2', '1');
    await setMeta('shop_profile_synced_v1', '1');
    await setMeta('templates_synced_v1', '1');
    if (currentShopId) {
      await setMeta('last_synced_shop_id', currentShopId);
    }

    const pushSummaryErr =
      failedItems.length > 0
        ? failedItems
            .slice(0, 2)
            .map((fi) => `${fi.local_ref_no || fi.tx_type}: ${fi.error}`)
            .join(' | ')
        : upsertInfo.skippedCount > 0
        ? `Skipped ${upsertInfo.skippedCount} incomplete stock row(s)`
        : '';
    await setMeta('last_sync_error', pushSummaryErr);

    return {
      ok: true,
      pushedCount,
      conflictCount,
      failedCount,
      failedItems,
      pulledUnits: Array.isArray(pullData.cycle_units) ? pullData.cycle_units.length : 0,
      forceFull,
      skippedCount: upsertInfo.skippedCount,
      error: pushSummaryErr || null,
      serverTime,
    };
  } catch (err) {
    const errMsg = err.friendlyMessage || err.message || 'Pull sync failed';
    await setMeta('last_sync_error', errMsg);
    return {
      ok: false,
      offline: Boolean(err.isOffline),
      pushedCount,
      conflictCount,
      failedCount,
      failedItems,
      error: errMsg,
    };
  }
}

export function runFullSync() {
  if (syncInFlight) {
    return syncInFlight;
  }
  lastSyncAttemptTs = Date.now();
  syncInFlight = performFullSync()
    .then((result) => {
      notifyListeners(result);
      return result;
    })
    .catch(async (err) => {
      const msg = err?.message || 'Unexpected sync error';
      try {
        await setMeta('last_sync_error', msg);
      } catch {
        // ignore meta write error
      }
      const failRes = { ok: false, error: msg, failedItems: [] };
      notifyListeners(failRes);
      return failRes;
    })
    .finally(() => {
      syncInFlight = null;
    });
  return syncInFlight;
}

export function runAutoSyncIfStale(minIntervalMs = 20000) {
  if (syncInFlight) {
    return syncInFlight;
  }
  if (Date.now() - lastSyncAttemptTs < minIntervalMs) {
    return Promise.resolve({ ok: false, skipped: true });
  }
  return runFullSync();
}
