import { apiClient, pingServer } from '../api/client';
import { getAuthSession, getPairingConfig } from '../storage/secure';
import {
  getDb,
  getMeta,
  setMeta,
  updateLocalDraftToServerInvoice,
  upsertSyncPullData,
} from '../db/sqlite';
import { getPendingSyncItems, markSyncItemResult } from '../db/syncQueue';

export async function getConnectionStatus() {
  const pairing = await getPairingConfig();
  const lastSynced = await getMeta('last_synced_at');
  const modeLabel = pairing?.mode === 'VPS' ? 'Online VPS' : 'Online LAN';

  if (!pairing?.activeUrl) {
    return { online: false, label: 'Not Paired', lastSynced };
  }

  try {
    await pingServer(pairing.activeUrl);
    return { online: true, label: modeLabel, lastSynced };
  } catch {
    return { online: false, label: 'Offline', lastSynced };
  }
}

export async function runFullSync() {
  const [session, pairing] = await Promise.all([getAuthSession(), getPairingConfig()]);
  if (!session?.token || !pairing?.activeUrl) {
    return { ok: false, reason: 'NOT_AUTHENTICATED' };
  }

  const isOwner = String(session.role || '').toUpperCase() === 'OWNER';
  const pendingRows = await getPendingSyncItems();
  const pushable = pendingRows.filter((r) => r.status === 'PENDING' || r.status === 'FAILED');

  let pushedCount = 0;
  let conflictCount = 0;
  let failedCount = 0;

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
          await markSyncItemResult(resItem.client_tx_id, {
            status: 'CONFLICT',
            error: resItem.reason || 'Sync conflict detected',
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
              resItem.reason || 'Double-sell conflict',
              new Date().toISOString(),
            ]
          );
        } else {
          failedCount += 1;
          await markSyncItemResult(resItem.client_tx_id, {
            status: 'FAILED',
            error: resItem.error || 'Sync failed',
          });
        }
      }
    } catch (err) {
      return {
        ok: false,
        offline: Boolean(err.isOffline),
        error: err.friendlyMessage || err.message,
      };
    }
  }

  // Pull delta
  try {
    const since = await getMeta('last_synced_at');
    const pullRes = await apiClient.get('/api/mobile/sync/pull', {
      params: since ? { since } : {},
    });
    await upsertSyncPullData(pullRes.data || {}, isOwner);
    const serverTime = pullRes.data?.server_time || new Date().toISOString();
    await setMeta('last_synced_at', serverTime);

    return {
      ok: true,
      pushedCount,
      conflictCount,
      failedCount,
      serverTime,
    };
  } catch (err) {
    return {
      ok: false,
      offline: Boolean(err.isOffline),
      pushedCount,
      conflictCount,
      failedCount,
      error: err.friendlyMessage || err.message,
    };
  }
}
