const pool = require('../db/pool');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Safely checks which tables exist in the current database schema without
 * causing PostgreSQL transaction aborts on missing future-module tables.
 */
async function getExistingTables(client, tableNames) {
  const res = await client.query(
    `SELECT name, to_regclass('public.' || name) IS NOT NULL AS exists
     FROM unnest($1::text[]) AS name`,
    [tableNames]
  );
  const map = {};
  for (const row of res.rows) {
    map[row.name] = Boolean(row.exists);
  }
  return map;
}

/**
 * Safely checks whether a column exists on a given table.
 */
async function columnExists(client, tableName, columnName) {
  const res = await client.query(
    `SELECT EXISTS (
       SELECT 1
       FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = $1
         AND column_name = $2
     ) AS exists`,
    [tableName, columnName]
  );
  return Boolean(res.rows[0]?.exists);
}

/**
 * Verifies that the authenticated user is authorized to access `requestedShopId`.
 * Falls back to `req.user.shop_id` when omitted.
 */
async function resolveAuthorizedShopId(reqUser, requestedShopId) {
  const activeShopId = reqUser.shop_id;
  if (!requestedShopId || requestedShopId === activeShopId) {
    return activeShopId;
  }

  if (!UUID_REGEX.test(requestedShopId)) {
    const err = new Error('Invalid shopId parameter');
    err.statusCode = 400;
    throw err;
  }

  const res = await pool.query(
    `SELECT s.id
     FROM shops s
     LEFT JOIN user_shop_access usa
       ON usa.shop_id = s.id AND usa.user_id = $2
     WHERE s.id = $1
       AND (s.owner_id = $3 OR usa.user_id IS NOT NULL)
     LIMIT 1`,
    [requestedShopId, reqUser.user_id, reqUser.owner_id || null]
  );

  if (res.rows.length === 0) {
    const err = new Error('Forbidden: you do not have access to this shop');
    err.statusCode = 403;
    throw err;
  }

  return requestedShopId;
}

/**
 * Loads the logged-in user's role and effective permissions inside an RLS transaction.
 */
async function getUserAccessContext(client, userId) {
  const [hasUserPermsCol, hasRolePermsJsonCol] = await Promise.all([
    columnExists(client, 'users', 'permissions_json'),
    columnExists(client, 'roles', 'permissions_json'),
  ]);

  const userPermsExpr = hasUserPermsCol ? 'u.permissions_json AS user_permissions' : 'NULL::jsonb AS user_permissions';
  const rolePermsJsonExpr = hasRolePermsJsonCol
    ? 'r.permissions_json AS role_permissions_json'
    : 'NULL::jsonb AS role_permissions_json';

  const query = `
    SELECT u.id, u.full_name, u.username, r.name AS role_name,
           r.permissions AS role_permissions,
           ${rolePermsJsonExpr},
           ${userPermsExpr}
    FROM users u
    JOIN roles r ON r.id = u.role_id
    WHERE u.id = $1
    LIMIT 1
  `;

  const res = await client.query(query, [userId]);
  const row = res.rows[0];

  if (!row) {
    return {
      role: 'STAFF',
      permissions: {},
      isOwner: false,
      canViewProfit: false,
      canViewPurchasePrice: false,
    };
  }

  const rolePerms = row.role_permissions && typeof row.role_permissions === 'object' ? row.role_permissions : {};
  const rolePermsJson =
    row.role_permissions_json && typeof row.role_permissions_json === 'object'
      ? row.role_permissions_json
      : {};
  const userPerms = row.user_permissions && typeof row.user_permissions === 'object' ? row.user_permissions : {};
  const permissions = { ...rolePerms, ...rolePermsJson, ...userPerms };

  const isOwner = String(row.role_name || '').toUpperCase() === 'OWNER' || permissions.all === true;
  const canViewProfit =
    isOwner || permissions.view_profit === true || permissions.reports?.profit === true;
  const canViewPurchasePrice =
    isOwner || permissions.view_purchase_price === true || permissions.reports?.landing_cost === true;
  const canManageSettings =
    isOwner || permissions.manage_settings === true || permissions.system?.settings === true;

  return {
    role: row.role_name,
    permissions,
    isOwner,
    canViewProfit,
    canViewPurchasePrice,
    canManageSettings,
  };
}

/**
 * Normalizes date range query params (`from`, `to`) with sensible defaults (last 30 days).
 */
function normalizeDateRange(fromRaw, toRaw) {
  const today = new Date();
  const toDate = toRaw && /^\d{4}-\d{2}-\d{2}$/.test(String(toRaw).trim())
    ? String(toRaw).trim()
    : today.toISOString().slice(0, 10);

  const defaultFrom = new Date(today);
  defaultFrom.setDate(defaultFrom.getDate() - 29);

  const fromDate = fromRaw && /^\d{4}-\d{2}-\d{2}$/.test(String(fromRaw).trim())
    ? String(fromRaw).trim()
    : defaultFrom.toISOString().slice(0, 10);

  return fromDate <= toDate
    ? { from: fromDate, to: toDate }
    : { from: toDate, to: fromDate };
}

module.exports = {
  UUID_REGEX,
  getExistingTables,
  columnExists,
  resolveAuthorizedShopId,
  getUserAccessContext,
  normalizeDateRange,
};
