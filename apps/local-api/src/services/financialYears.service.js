const bcrypt = require('bcryptjs');
const { withShopRls } = require('../middleware/authRls');
const { createEncryptedDatabaseSnapshot } = require('../db/safetyBackup');
const { recordAuditLog } = require('../utils/auditLogger');
const { getUserAccessContext } = require('../utils/schemaHelpers');

function getDefaultIndianFyBounds(refDate = new Date()) {
  const istStr = refDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [yStr, mStr] = istStr.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const startYear = m >= 4 ? y : y - 1;
  const endYearShort = String(startYear + 1).slice(-2);
  const startYearShort = String(startYear).slice(-2);
  return {
    label: `FY ${startYear}-${endYearShort}`,
    code: `${startYearShort}-${endYearShort}`,
    start_date: `${startYear}-04-01`,
    end_date: `${startYear + 1}-03-31`,
  };
}

function computeNextFyBounds(currentEndDate) {
  const d = new Date(currentEndDate || new Date());
  const nextStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
  const startYear = nextStart.getUTCFullYear();
  const nextEnd = new Date(Date.UTC(startYear + 1, nextStart.getUTCMonth(), nextStart.getUTCDate() - 1));
  const startShort = String(startYear).slice(-2);
  const endShort = String(nextEnd.getUTCFullYear()).slice(-2);
  return {
    label: `FY ${startYear}-${endShort}`,
    code: `${startShort}-${endShort}`,
    start_date: nextStart.toISOString().slice(0, 10),
    end_date: nextEnd.toISOString().slice(0, 10),
  };
}

async function listFinancialYears(shopId) {
  return withShopRls(shopId, async (client) => {
    const shopRes = await client.query(
      `SELECT COALESCE(fy_configured, TRUE) AS fy_configured FROM shops WHERE id = $1 LIMIT 1`,
      [shopId]
    );
    const fyConfigured = Boolean(shopRes.rows[0]?.fy_configured ?? true);

    const fyRes = await client.query(
      `SELECT id, shop_id, firm_id, label, code, code AS fy_code,
              start_date::text AS start_date,
              end_date::text AS end_date,
              is_active, is_closed, is_locked, soft_unlock_until,
              (soft_unlock_until IS NOT NULL AND soft_unlock_until > NOW()) AS soft_unlocked,
              opening_notes, opening_stock_value, opening_customer_due, opening_supplier_payable,
              closed_at, created_at
       FROM financial_years
       WHERE shop_id = $1
       ORDER BY start_date DESC, created_at DESC`,
      [shopId]
    );

    const activeFy = fyRes.rows.find((r) => r.is_active) || fyRes.rows[0] || null;
    return {
      fy_configured: fyConfigured,
      active_fy: activeFy,
      financial_years: fyRes.rows,
      suggested_default: getDefaultIndianFyBounds(),
    };
  });
}

async function setupActiveFinancialYear(shopId, userId, payload = {}) {
  const defaults = getDefaultIndianFyBounds();
  const startDate = String(payload.start_date || defaults.start_date).slice(0, 10);
  const endDate = String(payload.end_date || defaults.end_date).slice(0, 10);
  if (startDate >= endDate) {
    const err = new Error('End date must be after start date');
    err.statusCode = 400;
    throw err;
  }
  const sShort = startDate.slice(2, 4);
  const eShort = endDate.slice(2, 4);
  const code = String(payload.code || `${sShort}-${eShort}`).trim().slice(0, 16);
  const label = String(payload.label || `FY ${startDate.slice(0, 4)}-${eShort}`).trim().slice(0, 40);

  return withShopRls(shopId, async (client) => {
    await client.query(`UPDATE financial_years SET is_active = FALSE WHERE shop_id = $1 AND is_active = TRUE`, [shopId]);
    const ins = await client.query(
      `INSERT INTO financial_years (
         shop_id, label, code, start_date, end_date, is_active,
         opening_notes, opening_stock_value, opening_customer_due, opening_supplier_payable
       )
       VALUES ($1, $2, $3, $4::date, $5::date, TRUE, $6, $7, $8, $9)
       ON CONFLICT (shop_id, code) DO UPDATE SET
         label = EXCLUDED.label,
         start_date = EXCLUDED.start_date,
         end_date = EXCLUDED.end_date,
         is_active = TRUE,
         opening_notes = EXCLUDED.opening_notes,
         opening_stock_value = EXCLUDED.opening_stock_value,
         opening_customer_due = EXCLUDED.opening_customer_due,
         opening_supplier_payable = EXCLUDED.opening_supplier_payable,
         updated_at = NOW()
       RETURNING id, shop_id, label, code, start_date::text AS start_date, end_date::text AS end_date,
                 is_active, is_closed, is_locked, opening_notes, opening_stock_value, opening_customer_due, opening_supplier_payable`,
      [
        shopId,
        label,
        code,
        startDate,
        endDate,
        String(payload.opening_notes || '').trim() || null,
        Number(payload.opening_stock_value) || 0,
        Number(payload.opening_customer_due) || 0,
        Number(payload.opening_supplier_payable) || 0,
      ]
    );
    const fy = ins.rows[0];

    await client.query(`UPDATE shops SET fy_configured = TRUE WHERE id = $1`, [shopId]);
    await client.query(`UPDATE sales_invoices SET financial_year_id = $2 WHERE shop_id = $1 AND financial_year_id IS NULL`, [shopId, fy.id]);
    await client.query(`UPDATE purchases SET financial_year_id = $2 WHERE shop_id = $1 AND financial_year_id IS NULL`, [shopId, fy.id]);
    await client.query(`UPDATE payments SET financial_year_id = $2 WHERE shop_id = $1 AND financial_year_id IS NULL`, [shopId, fy.id]);

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'FINANCIAL_YEAR',
      actionType: 'FY_CONFIGURED',
      recordId: fy.id,
      newValue: fy,
    });

    return { fy, fy_configured: true };
  });
}

async function closeAndCarryForwardFy(shopId, userId, fyId, payload = {}) {
  // 1. Mandatory local encrypted backup snapshot before closing
  let backupSnapshot;
  try {
    backupSnapshot = await withShopRls(shopId, async (client) =>
      createEncryptedDatabaseSnapshot(client, {
        type: 'PRE_FY_CLOSE_BACKUP',
        metadata: { closing_fy_id: fyId, triggered_by: userId },
      })
    );
  } catch (backupErr) {
    const err = new Error(`Pre-close backup failed; FY close aborted safely: ${backupErr.message}`);
    err.statusCode = 500;
    throw err;
  }

  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    if (!access.isOwner) {
      const err = new Error('Only Shop Owner can close a Financial Year');
      err.statusCode = 403;
      throw err;
    }
    const rawPass = payload.owner_password || payload.current_password;
    if (rawPass !== undefined) {
      const uRes = await client.query(`SELECT password_hash FROM users WHERE id = $1 LIMIT 1`, [userId]);
      const valid = await bcrypt.compare(String(rawPass || ''), uRes.rows[0]?.password_hash || '');
      if (!valid) {
        const err = new Error('Invalid Owner password');
        err.statusCode = 401;
        throw err;
      }
    }

    const curRes = await client.query(
      `SELECT * FROM financial_years WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [fyId, shopId]
    );
    if (curRes.rows.length === 0) {
      const err = new Error('Financial year not found');
      err.statusCode = 404;
      throw err;
    }
    const curFy = curRes.rows[0];
    if (curFy.is_closed) {
      const err = new Error('Financial year is already closed');
      err.statusCode = 400;
      throw err;
    }

    const nextDefaults = computeNextFyBounds(curFy.end_date);
    const nextStart = String(payload.next_start_date || nextDefaults.start_date).slice(0, 10);
    const nextEnd = String(payload.next_end_date || nextDefaults.end_date).slice(0, 10);
    const nextCode = String(payload.next_code || nextDefaults.code).trim().slice(0, 16);
    const nextLabel = String(payload.next_label || nextDefaults.label).trim().slice(0, 40);

    // Compute carry-forward totals
    const [custRes, supRes, frameRes, bulkRes] = await Promise.all([
      client.query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(current_balance), 0)::numeric(14,2) AS total_due
         FROM customers WHERE shop_id = $1 AND current_balance > 0`,
        [shopId]
      ),
      client.query(
        `SELECT COUNT(*)::int AS bill_cnt,
                COALESCE(SUM(GREATEST(0, total_amount - COALESCE(paid_amount, 0))), 0)::numeric(14,2) AS total_payable
         FROM purchases WHERE shop_id = $1 AND payment_status != 'PAID'`,
        [shopId]
      ),
      client.query(
        `SELECT COUNT(*)::int AS cnt, COALESCE(SUM(landing_cost), 0)::numeric(14,2) AS val
         FROM cycle_units WHERE shop_id = $1 AND UPPER(COALESCE(status, 'AVAILABLE')) IN ('AVAILABLE', 'IN_STOCK')`,
        [shopId]
      ),
      client.query(
        `SELECT COALESCE(SUM(bulk_qty), 0)::int AS qty,
                COALESCE(SUM(bulk_qty * COALESCE(default_selling_price, mrp, 0)), 0)::numeric(14,2) AS val
         FROM cycle_variants WHERE shop_id = $1 AND bulk_qty > 0`,
        [shopId]
      ),
    ]);

    const carryCustDue = Number(custRes.rows[0]?.total_due || 0);
    const carrySupPayable = Number(supRes.rows[0]?.total_payable || 0);
    const carryStockVal = Number(frameRes.rows[0]?.val || 0) + Number(bulkRes.rows[0]?.val || 0);

    await client.query(
      `UPDATE financial_years
       SET is_active = FALSE, is_closed = TRUE, is_locked = TRUE, closed_by = $3, closed_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND shop_id = $2`,
      [fyId, shopId, userId]
    );

    const nextIns = await client.query(
      `INSERT INTO financial_years (
         shop_id, label, code, start_date, end_date, is_active,
         opening_notes, opening_stock_value, opening_customer_due, opening_supplier_payable
       )
       VALUES ($1, $2, $3, $4::date, $5::date, TRUE, $6, $7, $8, $9)
       ON CONFLICT (shop_id, code) DO UPDATE SET
         is_active = TRUE,
         opening_stock_value = EXCLUDED.opening_stock_value,
         opening_customer_due = EXCLUDED.opening_customer_due,
         opening_supplier_payable = EXCLUDED.opening_supplier_payable,
         updated_at = NOW()
       RETURNING id, label, code, start_date::text AS start_date, end_date::text AS end_date,
                 is_active, is_closed, is_locked, opening_stock_value, opening_customer_due, opening_supplier_payable`,
      [
        shopId,
        nextLabel,
        nextCode,
        nextStart,
        nextEnd,
        `Carried forward from ${curFy.label} (${custRes.rows[0]?.cnt || 0} customers, ${supRes.rows[0]?.bill_cnt || 0} unpaid supplier bills, ${(frameRes.rows[0]?.cnt || 0) + (bulkRes.rows[0]?.qty || 0)} stock units)`,
        carryStockVal,
        carryCustDue,
        carrySupPayable,
      ]
    );
    const nextFy = nextIns.rows[0];
    await client.query(`UPDATE shops SET fy_configured = TRUE WHERE id = $1`, [shopId]);

    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'FINANCIAL_YEAR',
      actionType: 'FY_CLOSED_AND_CARRIED_FORWARD',
      recordId: fyId,
      newValue: {
        closed_fy: curFy.code,
        next_fy: nextFy.code,
        backup_file: backupSnapshot?.file_name || null,
        carried_customer_due: carryCustDue,
        carried_supplier_payable: carrySupPayable,
        carried_stock_value: carryStockVal,
      },
    });

    return {
      closed_fy_id: fyId,
      next_fy: nextFy,
      backup_file: backupSnapshot?.file_name || null,
      carry_forward_summary: {
        customer_due: carryCustDue,
        unpaid_supplier_bills_count: supRes.rows[0]?.bill_cnt || 0,
        supplier_payable: carrySupPayable,
        available_frames: frameRes.rows[0]?.cnt || 0,
        available_bulk_qty: bulkRes.rows[0]?.qty || 0,
        stock_value: carryStockVal,
      },
    };
  });
}

async function softUnlockFy(shopId, userId, fyId, { current_password, owner_password, unlock = true, minutes = 30, reason = '' }) {
  return withShopRls(shopId, async (client) => {
    const access = await getUserAccessContext(client, userId);
    if (!access.isOwner) {
      const err = new Error('Only Shop Owner can unlock a closed Financial Year');
      err.statusCode = 403;
      throw err;
    }
    const userRes = await client.query(
      `SELECT id, password_hash FROM users WHERE id = $1 LIMIT 1`,
      [userId]
    );
    const u = userRes.rows[0];
    const valid = await bcrypt.compare(String(owner_password || current_password || ''), u?.password_hash || '');
    if (!valid) {
      const err = new Error('Invalid Owner password / PIN');
      err.statusCode = 401;
      throw err;
    }
    const mins = Math.min(240, Math.max(5, Number(minutes) || 30));
    const upd = await client.query(
      `UPDATE financial_years
       SET soft_unlock_until = CASE WHEN $4 THEN NOW() + ($3 * INTERVAL '1 minute') ELSE NULL END,
           updated_at = NOW()
       WHERE id = $1 AND shop_id = $2
       RETURNING id, label, code, soft_unlock_until`,
      [fyId, shopId, mins, Boolean(unlock)]
    );
    if (upd.rows.length === 0) {
      const err = new Error('Financial year not found');
      err.statusCode = 404;
      throw err;
    }
    await recordAuditLog(client, {
      shopId,
      userId,
      moduleName: 'FINANCIAL_YEAR',
      actionType: 'FY_SOFT_UNLOCK',
      recordId: fyId,
      newValue: { minutes: mins, reason: String(reason || '').trim() || 'CA / Grace Period Edit', until: upd.rows[0].soft_unlock_until },
    });
    return upd.rows[0];
  });
}

async function getFyAuditPack(shopId, fyId) {
  return withShopRls(shopId, async (client) => {
    const fyRes = await client.query(
      `SELECT id, label, code, start_date::text AS start_date, end_date::text AS end_date,
              is_active, is_closed, opening_stock_value, opening_customer_due, opening_supplier_payable
       FROM financial_years WHERE id = $1 AND shop_id = $2 LIMIT 1`,
      [fyId, shopId]
    );
    if (fyRes.rows.length === 0) {
      const err = new Error('Financial year not found');
      err.statusCode = 404;
      throw err;
    }
    const fy = fyRes.rows[0];
    const [sales, purchases, customers, suppliers] = await Promise.all([
      client.query(
        `SELECT COALESCE(invoice_no, invoice_number) AS invoice_no,
                invoice_date::text AS invoice_date, invoice_type, billing_mode,
                taxable_amount,
                cgst_amount, sgst_amount, igst_amount,
                (COALESCE(cgst_amount, 0) + COALESCE(sgst_amount, 0) + COALESCE(igst_amount, 0))::numeric(14,2) AS gst_amount,
                COALESCE(grand_total, total_amount) AS grand_total,
                paid_amount, payment_status, status
         FROM sales_invoices
         WHERE shop_id = $1 AND (financial_year_id = $2 OR (invoice_date::date BETWEEN $3::date AND $4::date))
         ORDER BY invoice_date ASC`,
        [shopId, fyId, fy.start_date, fy.end_date]
      ),
      client.query(
        `SELECT internal_pur_no, invoice_number,
                COALESCE(invoice_date, purchase_date::date)::text AS invoice_date,
                due_date::text AS due_date,
                COALESCE(grand_total, total_amount) AS total_amount,
                paid_amount, payment_status
         FROM purchases
         WHERE shop_id = $1 AND (financial_year_id = $2 OR (COALESCE(invoice_date, purchase_date::date) BETWEEN $3::date AND $4::date))
         ORDER BY invoice_date ASC`,
        [shopId, fyId, fy.start_date, fy.end_date]
      ),
      client.query(
        `SELECT COALESCE(full_name, name) AS full_name,
                COALESCE(mobile, phone) AS mobile,
                current_balance, advance_balance
         FROM customers WHERE shop_id = $1 ORDER BY full_name ASC`,
        [shopId]
      ),
      client.query(
        `SELECT COALESCE(supplier_name, name) AS supplier_name, gstin, opening_balance, current_balance
         FROM suppliers WHERE shop_id = $1 ORDER BY supplier_name ASC`,
        [shopId]
      ),
    ]);

    return {
      generated_at: new Date().toISOString(),
      financial_year: fy,
      sales_register: sales.rows,
      purchase_register: purchases.rows,
      customer_ledgers: customers.rows,
      supplier_ledgers: suppliers.rows,
    };
  });
}

async function resolveActiveFinancialYear(client, shopId) {
  const res = await client.query(
    `SELECT id, label, code, code AS fy_code, start_date::text AS start_date, end_date::text AS end_date,
            is_active, is_closed, is_locked, soft_unlock_until
     FROM financial_years
     WHERE shop_id = $1
     ORDER BY is_active DESC, start_date DESC, created_at DESC
     LIMIT 1`,
    [shopId]
  );
  return res.rows[0] || null;
}

module.exports = {
  getDefaultIndianFyBounds,
  resolveActiveFinancialYear,
  listFinancialYears,
  setupActiveFinancialYear,
  closeAndCarryForwardFy,
  softUnlockFy,
  getFyAuditPack,
};
