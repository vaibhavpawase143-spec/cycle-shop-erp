import * as Crypto from 'expo-crypto';
import { getDb } from './sqlite';

export function generateLocalRef(prefix = 'DRAFT') {
  const num = Math.floor(100 + Math.random() * 900);
  const ts = Date.now().toString().slice(-3);
  return `${prefix}-${ts}${num}`;
}

export async function enqueueSyncTx({ txType, payload, localRefNo = null }) {
  const db = await getDb();
  const id = Crypto.randomUUID();
  const clientTxId = Crypto.randomUUID();
  const now = new Date().toISOString();
  const ref = localRefNo || (txType === 'RETURN' ? generateLocalRef('DRAFT-RET') : generateLocalRef('DRAFT'));

  await db.runAsync(
    `INSERT INTO pending_sync (id, client_tx_id, tx_type, local_ref_no, payload_json, status, retry_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'PENDING', 0, ?, ?)`,
    [id, clientTxId, txType, ref, JSON.stringify(payload), now, now]
  );

  return { id, client_tx_id: clientTxId, tx_type: txType, local_ref_no: ref };
}

export async function getPendingSyncItems() {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT * FROM pending_sync WHERE status IN ('PENDING', 'FAILED', 'CONFLICT') ORDER BY created_at ASC`
  );
}

export async function getPendingSyncCount() {
  const db = await getDb();
  const countRow = await db.getFirstAsync(
    `SELECT COUNT(*) AS cnt FROM pending_sync WHERE status IN ('PENDING', 'FAILED')`
  );
  return Number(countRow?.cnt || 0);
}

export async function markSyncItemResult(clientTxId, { status, serverRefNo = null, error = null }) {
  const db = await getDb();
  const now = new Date().toISOString();
  await db.runAsync(
    `UPDATE pending_sync
     SET status = ?,
         server_ref_no = COALESCE(?, server_ref_no),
         last_error = ?,
         retry_count = CASE WHEN ? IN ('FAILED', 'CONFLICT') THEN retry_count + 1 ELSE retry_count END,
         updated_at = ?
     WHERE client_tx_id = ?`,
    [status, serverRefNo, error, status, now, clientTxId]
  );
}

export async function resetFailedItemToPending(clientTxId) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE pending_sync SET status = 'PENDING', last_error = NULL, updated_at = ? WHERE client_tx_id = ?`,
    [new Date().toISOString(), clientTxId]
  );
}

export async function updateSyncItemPayload(clientTxId, nextPayload) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE pending_sync SET payload_json = ?, status = 'PENDING', last_error = NULL, updated_at = ? WHERE client_tx_id = ?`,
    [JSON.stringify(nextPayload), new Date().toISOString(), clientTxId]
  );
}

export async function deleteSyncItem(clientTxId) {
  const db = await getDb();
  await db.runAsync(`DELETE FROM pending_sync WHERE client_tx_id = ?`, [clientTxId]);
}
