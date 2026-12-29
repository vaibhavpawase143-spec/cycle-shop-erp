const dashboardService = require('../services/dashboard.service');
const { checkForBackgroundUpdate } = require('../services/autoUpdater.service');
const { withShopRls } = require('../middleware/authRls');
const { resolveAuthorizedShopId, UUID_REGEX } = require('../utils/schemaHelpers');

const NOTICE_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const CALENDAR_TYPES = ['PAYMENT_DUE', 'GST_FILING', 'LICENSE_RENEWAL', 'HOLIDAY', 'REMINDER', 'OTHER'];
const SUPPORT_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

function getRequestMeta(req) {
  return {
    ipAddress: req.ip || req.socket?.remoteAddress || '127.0.0.1',
    deviceId: String(req.headers['x-device-id'] || req.headers['user-agent'] || 'desktop-app').slice(0, 150),
  };
}

function handleError(res, err, fallbackMessage) {
  if (err.statusCode) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  console.error(`${fallbackMessage}:`, err);
  return res.status(500).json({ error: fallbackMessage });
}

async function getOverview(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const data = await dashboardService.getOverview({
      shopId,
      userId: req.user.user_id,
      from: req.query.from,
      to: req.query.to,
      firmId: (req.query.firmId && UUID_REGEX.test(req.query.firmId) ? req.query.firmId : req.user.firm_id) || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load dashboard overview');
  }
}

async function getCharts(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const data = await dashboardService.getCharts({
      shopId,
      userId: req.user.user_id,
      from: req.query.from,
      to: req.query.to,
      firmId: (req.query.firmId && UUID_REGEX.test(req.query.firmId) ? req.query.firmId : req.user.firm_id) || null,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load dashboard charts');
  }
}

async function quickSearch(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const data = await dashboardService.quickSearch({
      shopId,
      q: req.query.q || '',
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Quick search failed');
  }
}

async function getMultiShopRanking(req, res) {
  try {
    const data = await dashboardService.getMultiShopRanking({
      userId: req.user.user_id,
      ownerId: req.user.owner_id,
      activeShopId: req.user.shop_id,
      from: req.query.from,
      to: req.query.to,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load multi-shop ranking');
  }
}

async function getHealth(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const data = await dashboardService.getHealth({ shopId });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load business health');
  }
}

// ----------------------------------------------------------------------------
// Notice Board
// ----------------------------------------------------------------------------

async function listNotices(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const notices = await dashboardService.listNotices({ shopId });
    return res.json({ notices });
  } catch (err) {
    return handleError(res, err, 'Failed to load notices');
  }
}

async function createNotice(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const title = String(req.body?.title || '').trim();
    const content = String(req.body?.content || '').trim();
    const priority = String(req.body?.priority || 'NORMAL').toUpperCase();

    if (!title || !content) {
      return res.status(400).json({ error: 'Notice title and content are required' });
    }
    if (!NOTICE_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: 'Invalid notice priority' });
    }

    const meta = getRequestMeta(req);
    const notice = await dashboardService.createNotice({
      shopId,
      userId: req.user.user_id,
      data: {
        title,
        content,
        priority,
        is_pinned: Boolean(req.body?.is_pinned),
        expires_at: req.body?.expires_at || null,
      },
      ...meta,
    });

    return res.status(201).json({ notice });
  } catch (err) {
    return handleError(res, err, 'Failed to create notice');
  }
}

async function updateNotice(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid notice id' });
    }
    if (req.body?.priority !== undefined && !NOTICE_PRIORITIES.includes(String(req.body.priority).toUpperCase())) {
      return res.status(400).json({ error: 'Invalid notice priority' });
    }

    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const meta = getRequestMeta(req);
    const patch = { ...req.body };
    if (patch.priority !== undefined) patch.priority = String(patch.priority).toUpperCase();

    const notice = await dashboardService.updateNotice({
      shopId,
      userId: req.user.user_id,
      noticeId: id,
      patch,
      ...meta,
    });
    if (!notice) {
      return res.status(404).json({ error: 'Notice not found' });
    }
    return res.json({ notice });
  } catch (err) {
    return handleError(res, err, 'Failed to update notice');
  }
}

async function deleteNotice(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid notice id' });
    }

    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const meta = getRequestMeta(req);
    const deleted = await dashboardService.deleteNotice({
      shopId,
      userId: req.user.user_id,
      noticeId: id,
      ...meta,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Notice not found' });
    }
    return res.json({ success: true });
  } catch (err) {
    return handleError(res, err, 'Failed to delete notice');
  }
}

// ----------------------------------------------------------------------------
// Business Calendar
// ----------------------------------------------------------------------------

async function listCalendarEvents(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const events = await dashboardService.listCalendarEvents({
      shopId,
      from: req.query.from,
      to: req.query.to,
    });
    return res.json({ events });
  } catch (err) {
    return handleError(res, err, 'Failed to load calendar events');
  }
}

async function createCalendarEvent(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const title = String(req.body?.title || '').trim();
    const eventType = String(req.body?.event_type || 'REMINDER').toUpperCase();
    const eventDate = String(req.body?.event_date || '').trim();

    if (!title || !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) {
      return res.status(400).json({ error: 'Valid event title and YYYY-MM-DD event_date are required' });
    }
    if (!CALENDAR_TYPES.includes(eventType)) {
      return res.status(400).json({ error: 'Invalid event_type' });
    }

    const meta = getRequestMeta(req);
    const event = await dashboardService.createCalendarEvent({
      shopId,
      userId: req.user.user_id,
      data: {
        title,
        event_type: eventType,
        event_date: eventDate,
        reminder_flag: req.body?.reminder_flag,
        notes: req.body?.notes ? String(req.body.notes).trim() : null,
      },
      ...meta,
    });
    return res.status(201).json({ event });
  } catch (err) {
    return handleError(res, err, 'Failed to create calendar event');
  }
}

async function updateCalendarEvent(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid event id' });
    }
    if (req.body?.event_type !== undefined && !CALENDAR_TYPES.includes(String(req.body.event_type).toUpperCase())) {
      return res.status(400).json({ error: 'Invalid event_type' });
    }
    if (req.body?.event_date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(req.body.event_date))) {
      return res.status(400).json({ error: 'Invalid event_date format (YYYY-MM-DD)' });
    }

    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const meta = getRequestMeta(req);
    const patch = { ...req.body };
    if (patch.event_type !== undefined) patch.event_type = String(patch.event_type).toUpperCase();

    const event = await dashboardService.updateCalendarEvent({
      shopId,
      userId: req.user.user_id,
      eventId: id,
      patch,
      ...meta,
    });
    if (!event) {
      return res.status(404).json({ error: 'Calendar event not found' });
    }
    return res.json({ event });
  } catch (err) {
    return handleError(res, err, 'Failed to update calendar event');
  }
}

async function deleteCalendarEvent(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid event id' });
    }

    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const meta = getRequestMeta(req);
    const deleted = await dashboardService.deleteCalendarEvent({
      shopId,
      userId: req.user.user_id,
      eventId: id,
      ...meta,
    });
    if (!deleted) {
      return res.status(404).json({ error: 'Calendar event not found' });
    }
    return res.json({ success: true });
  } catch (err) {
    return handleError(res, err, 'Failed to delete calendar event');
  }
}

// ----------------------------------------------------------------------------
// Shop Documents Manager
// ----------------------------------------------------------------------------

async function listDocuments(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const meta = getRequestMeta(req);
    const data = await dashboardService.listDocuments({
      shopId,
      category: req.query.category || null,
      folder: req.query.folder || null,
      deleted: req.query.deleted === 'true',
      userId: req.user.user_id,
      ...meta,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load shop documents');
  }
}

async function uploadDocument(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const category = String(req.body?.category || 'General').trim();
    const fileName = String(req.body?.file_name || '').trim();
    const expiryDate = req.body?.expiry_date ? String(req.body.expiry_date).trim() : null;

    if (!fileName) {
      return res.status(400).json({ error: 'file_name is required' });
    }
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      return res.status(400).json({ error: 'expiry_date must be YYYY-MM-DD' });
    }

    const meta = getRequestMeta(req);
    const document = await dashboardService.uploadDocument({
      shopId,
      userId: req.user.user_id,
      data: {
        category,
        folder_path: req.body?.folder_path || `/${category}`,
        file_name: fileName,
        file_url: req.body?.file_url || '',
        file_size: req.body?.file_size || 0,
        file_content_base64: req.body?.file_content_base64 || null,
        expiry_date: expiryDate,
      },
      ...meta,
    });

    return res.status(201).json({ document });
  } catch (err) {
    return handleError(res, err, 'Failed to upload document');
  }
}

async function downloadDocument(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid document id' });
    }
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const result = await dashboardService.getDocumentForDownload({ shopId, docId: id });
    if (!result) {
      return res.status(404).json({ error: 'Document not found' });
    }

    if (result.fullPath) {
      return res.download(result.fullPath, result.doc.file_name);
    }

    if (result.doc.file_url && result.doc.file_url.startsWith('data:')) {
      const match = result.doc.file_url.match(/^data:([^;]+);base64,(.*)$/);
      if (match) {
        const mimeType = match[1];
        const buffer = Buffer.from(match[2], 'base64');
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${result.doc.file_name}"`);
        return res.send(buffer);
      }
    }

    return res.json({ document: result.doc });
  } catch (err) {
    return handleError(res, err, 'Failed to download document');
  }
}

async function softDeleteDocument(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid document id' });
    }
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const meta = getRequestMeta(req);
    const document = await dashboardService.softDeleteDocument({
      shopId,
      userId: req.user.user_id,
      docId: id,
      ...meta,
    });
    if (!document) {
      return res.status(404).json({ error: 'Active document not found' });
    }
    return res.json({ document });
  } catch (err) {
    return handleError(res, err, 'Failed to move document to recycle bin');
  }
}

async function restoreDocument(req, res) {
  try {
    const { id } = req.params;
    if (!UUID_REGEX.test(id)) {
      return res.status(400).json({ error: 'Invalid document id' });
    }
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const meta = getRequestMeta(req);
    const document = await dashboardService.restoreDocument({
      shopId,
      userId: req.user.user_id,
      docId: id,
      ...meta,
    });
    if (!document) {
      return res.status(404).json({ error: 'Document not found or 90-day restore window expired' });
    }
    return res.json({ document });
  } catch (err) {
    return handleError(res, err, 'Failed to restore document');
  }
}

// ----------------------------------------------------------------------------
// Tamper-Proof Audit Log Viewer (Read-Only)
// ----------------------------------------------------------------------------

async function listAuditLogs(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const data = await dashboardService.listAuditLogs({
      shopId,
      moduleName: req.query.module || null,
      userId: req.query.userId && UUID_REGEX.test(req.query.userId) ? req.query.userId : null,
      from: req.query.from || null,
      to: req.query.to || null,
      cursor: req.query.cursor || null,
      limit: req.query.limit || 25,
    });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load audit logs');
  }
}

// ----------------------------------------------------------------------------
// Support, Feedback & App Version
// ----------------------------------------------------------------------------

async function listSupportAndFeedback(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.query.shopId);
    const data = await dashboardService.listSupportAndFeedback({ shopId });
    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load support items');
  }
}

async function createSupportTicket(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const subject = String(req.body?.subject || '').trim();
    const description = String(req.body?.description || '').trim();
    const category = String(req.body?.category || 'GENERAL').trim().toUpperCase();
    const priority = String(req.body?.priority || 'MEDIUM').trim().toUpperCase();

    if (!subject || !description) {
      return res.status(400).json({ error: 'Subject and description are required' });
    }
    if (!SUPPORT_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: 'Invalid ticket priority' });
    }

    const meta = getRequestMeta(req);
    const ticket = await dashboardService.createSupportTicket({
      shopId,
      userId: req.user.user_id,
      data: { subject, category, description, priority },
      ...meta,
    });
    return res.status(201).json({ ticket });
  } catch (err) {
    return handleError(res, err, 'Failed to submit support ticket');
  }
}

async function createUserFeedback(req, res) {
  try {
    const shopId = await resolveAuthorizedShopId(req.user, req.body?.shopId || req.query.shopId);
    const subject = String(req.body?.subject || '').trim();
    const description = String(req.body?.description || '').trim();
    const category = String(req.body?.category || 'FEATURE_REQUEST').trim().toUpperCase();
    const priority = String(req.body?.priority || 'MEDIUM').trim().toUpperCase();

    if (!subject || !description) {
      return res.status(400).json({ error: 'Subject and description are required' });
    }
    if (!SUPPORT_PRIORITIES.includes(priority)) {
      return res.status(400).json({ error: 'Invalid feedback priority' });
    }

    const meta = getRequestMeta(req);
    const feedback = await dashboardService.createUserFeedback({
      shopId,
      userId: req.user.user_id,
      data: { subject, category, description, priority },
      ...meta,
    });
    return res.status(201).json({ feedback });
  } catch (err) {
    return handleError(res, err, 'Failed to submit feedback');
  }
}

async function getAppVersion(_req, res) {
  try {
    const info = dashboardService.getAppVersionInfo();
    return res.json(info);
  } catch (err) {
    return handleError(res, err, 'Failed to check app version');
  }
}

async function checkAppVersionUpdate(_req, res) {
  try {
    const updaterStatus = await checkForBackgroundUpdate();
    const checkStatus = updaterStatus.check_in_progress
      ? 'CHECK_IN_PROGRESS'
      : updaterStatus.last_check_status === 'UPDATE_STAGED'
        ? 'UPDATE_AVAILABLE'
        : updaterStatus.last_check_status;
    return res.json({ ...updaterStatus, check_status: checkStatus });
  } catch (err) {
    return handleError(res, err, 'Failed to check for Electron updates');
  }
}

async function getNotifications(req, res) {
  const shopId = req.user.shop_id;
  try {
    const data = await withShopRls(shopId, async (client) => {
      const notifications = [];

      // Check shop notification preferences
      let inAppPrefs = { low_stock_alert: true, auto_backup_status: true };
      const prefRes = await client.query(
        `SELECT notification_config_json FROM shop_settings WHERE shop_id = $1 LIMIT 1`,
        [shopId]
      );
      const rawInApp = prefRes.rows[0]?.notification_config_json?.in_app;
      if (rawInApp && typeof rawInApp === 'object') {
        inAppPrefs = { ...inAppPrefs, ...rawInApp };
      }

      // 1. Low-stock / out-of-stock variants
      if (inAppPrefs.low_stock_alert !== false) {
        try {
          const stockRes = await client.query(
            `SELECT cm.name AS model_name,
                    COALESCE(cv.size, cv.wheel_size, '') AS size,
                    COALESCE(cv.min_stock_alert, 2) AS min_alert,
                    COUNT(cu.id) FILTER (WHERE cu.status = 'AVAILABLE')::int AS available_count
             FROM cycle_variants cv
             JOIN cycle_models cm ON cm.id = cv.model_id
             LEFT JOIN cycle_units cu ON cu.variant_id = cv.id AND cu.shop_id = $1
             WHERE cv.shop_id = $1 AND COALESCE(cv.is_active, TRUE) = TRUE
             GROUP BY cv.id, cm.name, cv.size, cv.wheel_size, cv.min_stock_alert
             HAVING COUNT(cu.id) FILTER (WHERE cu.status = 'AVAILABLE') <= COALESCE(cv.min_stock_alert, 2)
             ORDER BY available_count ASC
             LIMIT 5`,
            [shopId]
          );
          for (const row of stockRes.rows) {
            const out = row.available_count === 0;
            notifications.push({
              id: `low-stock-${row.model_name}-${row.size}`,
              category: 'STOCK',
              severity: out ? 'warning' : 'info',
              title: out
                ? `Out of Stock: ${row.model_name} ${row.size}`.trim()
                : `Low Stock (${row.available_count} left): ${row.model_name} ${row.size}`.trim(),
              message: `Minimum alert threshold is ${row.min_alert}. Restock or inward purchase.`,
              route: '/stock',
              created_at: new Date().toISOString(),
            });
          }
        } catch (e) {
          console.error('getNotifications stock err:', e.message);
        }
      }

      // 2. Customers with pending Udhar balances
      try {
        const udharRes = await client.query(
          `SELECT id, COALESCE(full_name, name) AS customer_name, COALESCE(mobile, phone) AS mobile,
                  COALESCE(current_balance, 0) AS balance
           FROM customers
           WHERE shop_id = $1
             AND COALESCE(is_active, TRUE) = TRUE
             AND COALESCE(current_balance, 0) > 0
           ORDER BY current_balance DESC
           LIMIT 5`,
          [shopId]
        );
        for (const c of udharRes.rows) {
          notifications.push({
            id: `udhar-${c.id}`,
            category: 'UDHAR',
            severity: Number(c.balance) >= 5000 ? 'warning' : 'info',
            title: `Pending Udhar: ${c.customer_name} (₹${Number(c.balance).toLocaleString('en-IN')})`,
            message: c.mobile ? `Mobile: ${c.mobile} — Collect or send reminder.` : 'Pending customer receivable.',
            route: '/customers',
            created_at: new Date().toISOString(),
          });
        }
      } catch (e) {
        console.error('getNotifications udhar err:', e.message);
      }

      // 3. License expiry within 15 days (or expired)
      try {
        const licRes = await client.query(
          `SELECT plan_type, status, COALESCE(expiry_date, trial_ends_at) AS exp_date
           FROM licenses
           WHERE shop_id = $1
           ORDER BY created_at DESC
           LIMIT 1`,
          [shopId]
        );
        const lic = licRes.rows[0];
        if (lic?.exp_date) {
          const daysLeft = Math.ceil((new Date(lic.exp_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
          if (daysLeft <= 15) {
            notifications.push({
              id: 'license-expiry',
              category: 'LICENSE',
              severity: daysLeft <= 0 ? 'error' : 'warning',
              title:
                daysLeft <= 0
                  ? `License Expired (${lic.plan_type || 'TRIAL'})`
                  : `License Expiring in ${daysLeft} Day(s)`,
              message:
                daysLeft <= 0
                  ? 'Read-Only Mode active. Activate a shop-bound license key to resume billing.'
                  : 'Renew your CyclePro license key to avoid Read-Only interruption.',
              route: '/license',
              created_at: new Date().toISOString(),
            });
          }
        }
      } catch {
        // ignore
      }

      // 4. Recent backup or transactional reset confirmation events (last 7 days)
      if (inAppPrefs.auto_backup_status !== false) {
        try {
          const bRes = await client.query(
            `SELECT id, file_name, trigger_source, created_at
             FROM backup_logs
             WHERE shop_id = $1 AND status = 'SUCCESS'
               AND created_at >= NOW() - INTERVAL '7 days'
             ORDER BY created_at DESC
             LIMIT 2`,
            [shopId]
          );
          for (const b of bRes.rows) {
            notifications.push({
              id: `backup-${b.id}`,
              category: 'BACKUP',
              severity: 'success',
              title: `Backup Saved: ${b.file_name}`,
              message: `AES-256 encrypted snapshot (${b.trigger_source || 'MANUAL'}).`,
              route: '/security',
              created_at: b.created_at,
            });
          }
        } catch {
          // ignore
        }

        try {
          const rstRes = await client.query(
            `SELECT id, new_value_json, created_at
             FROM audit_logs
             WHERE shop_id = $1 AND action_type = 'TRANSACTIONAL_DATA_RESET'
               AND created_at >= NOW() - INTERVAL '7 days'
             ORDER BY created_at DESC
             LIMIT 1`,
            [shopId]
          );
          if (rstRes.rows[0]) {
            const r = rstRes.rows[0];
            notifications.push({
              id: `reset-${r.id}`,
              category: 'SECURITY',
              severity: 'info',
              title: 'Transactional Data Reset Completed',
              message: r.new_value_json?.backup_file
                ? `Pre-reset backup: ${r.new_value_json.backup_file}`
                : 'Transactional records reset safely.',
              route: '/security',
              created_at: r.created_at,
            });
          }
        } catch {
          // ignore
        }
      }

      return {
        notifications,
        unread_count: notifications.length,
      };
    });

    return res.json(data);
  } catch (err) {
    return handleError(res, err, 'Failed to load notifications');
  }
}

module.exports = {
  getOverview,
  getCharts,
  quickSearch,
  getMultiShopRanking,
  getHealth,
  getNotifications,
  listNotices,
  createNotice,
  updateNotice,
  deleteNotice,
  listCalendarEvents,
  createCalendarEvent,
  updateCalendarEvent,
  deleteCalendarEvent,
  listDocuments,
  uploadDocument,
  downloadDocument,
  softDeleteDocument,
  restoreDocument,
  listAuditLogs,
  listSupportAndFeedback,
  createSupportTicket,
  createUserFeedback,
  getAppVersion,
  checkAppVersionUpdate,
};
