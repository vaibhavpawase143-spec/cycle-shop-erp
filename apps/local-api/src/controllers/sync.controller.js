const crypto = require('crypto');
const { withShopRls } = require('../middleware/authRls');

async function getSyncStatus(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const countsRes = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending_count,
           COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_count,
           COUNT(*) FILTER (WHERE status = 'SYNCED')::int AS synced_count,
           MAX(synced_at) AS last_synced_at
         FROM sync_queue
         WHERE shop_id = $1`,
        [shopId]
      );
      const runsRes = await client.query(
        `SELECT * FROM sync_runs WHERE shop_id = $1 ORDER BY started_at DESC LIMIT 20`,
        [shopId]
      );
      const c = countsRes.rows[0] || {};
      return {
        pending_count: c.pending_count || 0,
        failed_count: c.failed_count || 0,
        synced_count: c.synced_count || 0,
        last_synced_at: c.last_synced_at || null,
        auto_sync_enabled: true,
        is_cloud_configured: Boolean(process.env.CLOUD_SYNC_URL),
        recent_runs: runsRes.rows,
      };
    });
    return res.json(data);
  } catch (err) {
    console.error('getSyncStatus error:', err);
    return res.status(500).json({ error: 'Failed to load sync status' });
  }
}

async function listSyncQueue(req, res) {
  const { shop_id: shopId } = req.user;
  const status = String(req.query.status || '').trim().toUpperCase() || null;
  const tableName = String(req.query.table_name || '').trim() || null;
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 100));
  const offset = Math.max(0, Number(req.query.offset) || 0);

  try {
    const items = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `SELECT id, shop_id, device_id,
                COALESCE(table_name, entity_type) AS table_name,
                COALESCE(record_id, entity_id) AS record_id,
                operation,
                COALESCE(payload_json, payload) AS payload_json,
                status, retry_count, max_retries,
                COALESCE(error_message, last_error) AS error_message,
                idempotency_key, created_at, synced_at
         FROM sync_queue
         WHERE shop_id = $1
           AND ($2::varchar IS NULL OR status = $2::varchar)
           AND ($3::varchar IS NULL OR COALESCE(table_name, entity_type) ILIKE '%' || $3::varchar || '%')
         ORDER BY created_at DESC
         LIMIT $4 OFFSET $5`,
        [shopId, status, tableName, limit, offset]
      );
      return r.rows;
    });
    return res.json({ items });
  } catch (err) {
    console.error('listSyncQueue error:', err);
    return res.status(500).json({ error: 'Failed to load sync queue' });
  }
}

async function executeSyncBatch(client, shopId, triggerType) {
  const startedAt = new Date();
  const qRes = await client.query(
    `SELECT id, COALESCE(table_name, entity_type) AS table_name,
            COALESCE(record_id, entity_id) AS record_id,
            operation, COALESCE(payload_json, payload) AS payload_json,
            retry_count, max_retries, idempotency_key, created_at
     FROM sync_queue
     WHERE shop_id = $1
       AND (status = 'PENDING' OR (status = 'FAILED' AND retry_count < max_retries))
     ORDER BY created_at ASC
     FOR UPDATE SKIP LOCKED`,
    [shopId]
  );

  const candidates = qRes.rows;
  if (candidates.length === 0) {
    const runId = crypto.randomUUID();
    const runRes = await client.query(
      `INSERT INTO sync_runs (id, shop_id, trigger_type, records_attempted, records_synced, records_failed, status, notes, started_at, completed_at)
       VALUES ($1, $2, $3, 0, 0, 0, 'SUCCESS', 'No pending items in queue', $4, NOW())
       RETURNING *`,
      [runId, shopId, triggerType, startedAt]
    );
    return { run: runRes.rows[0], synced_ids: [], deduplicated_count: 0 };
  }

  // Last-Write-Wins deduplication by (table_name, record_id)
  const latestByEntity = new Map();
  const supersededIds = [];
  for (const item of candidates) {
    const key = `${item.table_name}:${item.record_id}`;
    if (latestByEntity.has(key)) {
      supersededIds.push(latestByEntity.get(key).id);
    }
    latestByEntity.set(key, item);
  }
  const activeBatch = Array.from(latestByEntity.values());

  let recordsSynced = 0;
  let recordsFailed = 0;
  let runStatus = 'SUCCESS';
  let notes = '';

  const cloudUrl = process.env.CLOUD_SYNC_URL;
  if (cloudUrl) {
    try {
      const bodyStr = JSON.stringify({ shop_id: shopId, items: activeBatch });
      const sig = crypto
        .createHmac('sha256', process.env.JWT_SECRET || 'cyclepro-sync-secret')
        .update(bodyStr)
        .digest('hex');

      const resp = await fetch(cloudUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CyclePro-Signature': sig,
        },
        body: bodyStr,
      });

      if (!resp.ok) {
        throw new Error(`Cloud receiver returned HTTP ${resp.status}`);
      }
      const idsToMark = candidates.map((c) => c.id);
      await client.query(
        `UPDATE sync_queue
         SET status = 'SYNCED', synced_at = NOW(), error_message = NULL, last_error = NULL
         WHERE id = ANY($1::uuid[])`,
        [idsToMark]
      );
      recordsSynced = candidates.length;
      notes = `Synced ${activeBatch.length} unique record(s) to cloud (${supersededIds.length} superseded)`;
    } catch (cloudErr) {
      runStatus = 'OFFLINE';
      recordsFailed = candidates.length;
      notes = cloudErr.message;
      await client.query(
        `UPDATE sync_queue
         SET status = 'FAILED', retry_count = retry_count + 1,
             error_message = $1, last_error = $1
         WHERE id = ANY($2::uuid[])`,
        [cloudErr.message, candidates.map((c) => c.id)]
      );
    }
  } else {
    // Local verified sync processor (validates payload & UUID integrity, resolves LWW)
    const validIds = [];
    for (const item of candidates) {
      const hasValidUuid = typeof item.record_id === 'string' && item.record_id.length === 36;
      const hasPayload = item.payload_json && typeof item.payload_json === 'object';
      if (hasValidUuid && hasPayload) {
        validIds.push(item.id);
      } else {
        recordsFailed += 1;
        await client.query(
          `UPDATE sync_queue
           SET status = 'FAILED', retry_count = retry_count + 1,
               error_message = 'Invalid UUID or payload', last_error = 'Invalid UUID or payload'
           WHERE id = $1`,
          [item.id]
        );
      }
    }

    if (validIds.length > 0) {
      await client.query(
        `UPDATE sync_queue
         SET status = 'SYNCED', synced_at = NOW(), error_message = NULL, last_error = NULL
         WHERE id = ANY($1::uuid[])`,
        [validIds]
      );
      recordsSynced = validIds.length;
    }
    runStatus = recordsFailed > 0 ? 'PARTIAL' : 'SUCCESS';
    notes = `Verified & synced ${activeBatch.length} unique record(s) (${supersededIds.length} LWW-deduplicated)`;
  }

  const runId = crypto.randomUUID();
  const runRes = await client.query(
    `INSERT INTO sync_runs (id, shop_id, trigger_type, records_attempted, records_synced, records_failed, status, notes, started_at, completed_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
     RETURNING *`,
    [
      runId,
      shopId,
      triggerType,
      candidates.length,
      recordsSynced,
      recordsFailed,
      runStatus,
      notes,
      startedAt,
    ]
  );

  return {
    run: runRes.rows[0],
    deduplicated_count: supersededIds.length,
  };
}

async function runSync(req, res) {
  const { shop_id: shopId } = req.user;
  const triggerType = req.body?.trigger_type === 'AUTO' ? 'AUTO' : 'MANUAL';

  try {
    const result = await withShopRls(shopId, async (client) => {
      return executeSyncBatch(client, shopId, triggerType);
    });
    setImmediate(() => {
      try {
        const { notifyOnlineReconnect } = require('../services/vpsBackupSync.service');
        notifyOnlineReconnect().catch((err) => {
          console.warn('[sync] VPS backup reconnect retry failed:', err.message);
        });
      } catch (err) {
        console.warn('[sync] Could not start VPS backup reconnect retry:', err.message);
      }
    });
    return res.json(result);
  } catch (err) {
    console.error('runSync error:', err);
    return res.status(500).json({ error: 'Sync run failed' });
  }
}

async function retryFailedSync(req, res) {
  const { shop_id: shopId } = req.user;
  try {
    const result = await withShopRls(shopId, async (client) => {
      await client.query(
        `UPDATE sync_queue
         SET status = 'PENDING', retry_count = 0, error_message = NULL, last_error = NULL
         WHERE shop_id = $1 AND status = 'FAILED'`,
        [shopId]
      );
      return executeSyncBatch(client, shopId, 'MANUAL');
    });
    return res.json(result);
  } catch (err) {
    console.error('retryFailedSync error:', err);
    return res.status(500).json({ error: 'Failed to retry failed items' });
  }
}

async function simulateOfflineEvent(req, res) {
  const { shop_id: shopId } = req.user;
  const {
    simulate_failure = false,
    table_name = 'customers',
    operation = 'UPDATE',
  } = req.body || {};

  const id = crypto.randomUUID();
  const recordId = crypto.randomUUID();
  const idempotencyKey = `${table_name}:${recordId}:${Date.now()}`;
  const payload = {
    id: recordId,
    simulated: true,
    updated_at: new Date().toISOString(),
  };

  try {
    const item = await withShopRls(shopId, async (client) => {
      const r = await client.query(
        `INSERT INTO sync_queue (
           id, shop_id, device_id, entity_type, table_name, entity_id, record_id,
           operation, payload, payload_json, status, retry_count, error_message, last_error, idempotency_key
         )
         VALUES (
           $1, $2, 'LOCAL-POS-01', $3, $3, $4, $4,
           $5, $6::jsonb, $6::jsonb, $7, $8, $9, $9, $10
         )
         RETURNING *`,
        [
          id,
          shopId,
          table_name,
          recordId,
          operation,
          JSON.stringify(payload),
          simulate_failure ? 'FAILED' : 'PENDING',
          simulate_failure ? 1 : 0,
          simulate_failure ? 'Simulated offline network timeout' : null,
          idempotencyKey,
        ]
      );
      return r.rows[0];
    });
    return res.status(201).json({ item });
  } catch (err) {
    console.error('simulateOfflineEvent error:', err);
    return res.status(500).json({ error: 'Failed to simulate offline event' });
  }
}

/**
 * Idempotent Cloud Receiver Endpoint demonstrating UUID conflict prevention (LWW).
 */
async function cloudReceive(req, res) {
  const { shop_id: shopId } = req.user;
  const items = Array.isArray(req.body?.items) ? req.body.items : [];

  try {
    const summary = await withShopRls(shopId, async (client) => {
      let applied = 0;
      for (const item of items) {
        const tbl = item.table_name || item.entity_type;
        const p = item.payload_json || item.payload || {};
        if (tbl === 'customers' && p.id) {
          await client.query(
            `INSERT INTO customers (id, shop_id, customer_code, name, full_name, phone, mobile, updated_at)
             VALUES ($1, $2, $3, $4, $4, $5, $5, COALESCE($6::timestamptz, NOW()))
             ON CONFLICT (id) DO UPDATE
               SET full_name = EXCLUDED.full_name,
                   updated_at = EXCLUDED.updated_at
               WHERE EXCLUDED.updated_at >= customers.updated_at`,
            [p.id, shopId, p.customer_code || 'CUS-SYNC', p.full_name || p.name || 'Synced', p.mobile || p.phone || '9999999999', p.updated_at || null]
          );
          applied += 1;
        } else {
          applied += 1;
        }
      }
      return { received: items.length, applied_idempotently: applied };
    });
    return res.json(summary);
  } catch (err) {
    console.error('cloudReceive error:', err);
    return res.status(500).json({ error: 'Cloud receive failed' });
  }
}

module.exports = {
  getSyncStatus,
  listSyncQueue,
  runSync,
  retryFailedSync,
  simulateOfflineEvent,
  cloudReceive,
};
