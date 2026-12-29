const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const controller = require('../controllers/dashboard.controller');

const router = express.Router();

router.use(authenticateJwt);

// 1-5: KPIs, Charts, Quick Search, Multi-Shop Ranking, Business Health & Notifications
router.get('/overview', controller.getOverview);
router.get('/charts', controller.getCharts);
router.get('/quick-search', controller.quickSearch);
router.get('/multi-shop-ranking', controller.getMultiShopRanking);
router.get('/health', controller.getHealth);
router.get('/notifications', controller.getNotifications);

// 6: Notice Board & Business Calendar
router.get('/notices', controller.listNotices);
router.post('/notices', controller.createNotice);
router.patch('/notices/:id', controller.updateNotice);
router.delete('/notices/:id', controller.deleteNotice);

router.get('/calendar', controller.listCalendarEvents);
router.post('/calendar', controller.createCalendarEvent);
router.patch('/calendar/:id', controller.updateCalendarEvent);
router.delete('/calendar/:id', controller.deleteCalendarEvent);

// 7: Shop Documents Manager (with 90-day Recycle Bin)
router.get('/documents', controller.listDocuments);
router.post('/documents', controller.uploadDocument);
router.get('/documents/:id/download', controller.downloadDocument);
router.delete('/documents/:id', controller.softDeleteDocument);
router.post('/documents/:id/restore', controller.restoreDocument);

// 8: Tamper-Proof Audit Log Viewer (Read-Only; no PUT/PATCH/DELETE endpoints)
router.get('/audit-logs', controller.listAuditLogs);

// 9: Support Tickets, Feedback & Electron App Version
router.get('/support', controller.listSupportAndFeedback);
router.post('/support', controller.createSupportTicket);
router.post('/support/tickets', controller.createSupportTicket);
router.post('/support/feedback', controller.createUserFeedback);
router.get('/app-version', controller.getAppVersion);
router.post('/app-version/check-update', controller.checkAppVersionUpdate);

module.exports = router;
