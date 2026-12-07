const crypto = require('crypto');

/**
 * Appends a tamper-proof audit log entry inside an active RLS transaction.
 */
async function recordAuditLog(
  client,
  {
    shopId,
    userId = null,
    moduleName,
    actionType,
    recordId = null,
    oldValue = null,
    newValue = null,
    ipAddress = null,
    deviceId = null,
  }
) {
  const id = crypto.randomUUID();
  const oldJson = oldValue !== undefined && oldValue !== null ? JSON.stringify(oldValue) : null;
  const newJson = newValue !== undefined && newValue !== null ? JSON.stringify(newValue) : null;

  await client.query(
    `INSERT INTO audit_logs (
       id, shop_id, user_id,
       action, entity_type, entity_id, old_values, new_values,
       module_name, action_type, record_id, old_value_json, new_value_json,
       ip_address, device_id
     )
     VALUES (
       $1, $2, $3,
       $4, $5, $6, $7::jsonb, $8::jsonb,
       $5, $4, $6, $7::jsonb, $8::jsonb,
       $9, $10
     )`,
    [
      id,
      shopId,
      userId,
      actionType,
      moduleName,
      recordId,
      oldJson,
      newJson,
      ipAddress ? String(ipAddress).slice(0, 45) : null,
      deviceId ? String(deviceId).slice(0, 150) : null,
    ]
  );

  return id;
}

/**
 * Enqueues an offline-first sync record within the same ACID transaction.
 */
async function enqueueSync(client, { shopId, entityType, entityId, operation, payload }) {
  const id = crypto.randomUUID();
  await client.query(
    `INSERT INTO sync_queue (id, shop_id, entity_type, entity_id, operation, payload, status)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'PENDING')`,
    [id, shopId, entityType, entityId, operation, JSON.stringify(payload || {})]
  );
  return id;
}

module.exports = {
  recordAuditLog,
  enqueueSync,
};
