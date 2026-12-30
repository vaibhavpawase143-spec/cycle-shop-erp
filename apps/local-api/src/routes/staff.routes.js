const express = require('express');
const { authenticateJwt } = require('../middleware/authRls');
const { requireOwner } = require('../middleware/roleGuard');
const { avatarUploadMiddleware } = require('../utils/avatarUpload');
const {
  listStaff,
  createStaff,
  updateStaff,
  deleteStaff,
  toggleStaffStatus,
  uploadStaffPhoto,
  updateStaffDiscountSettings,
  listRoles,
  createRole,
  updateRole,
  getAttendance,
  selfCheckInOut,
  markManualAttendance,
  listLeaves,
  applyLeave,
  updateLeaveStatus,
  listSalaries,
  paySalary,
  getStaffPayroll,
  recordStaffPayment,
  listDevices,
  forceLogoutDevice,
  requestOwnershipTransfer,
} = require('../controllers/staff.controller');

const router = express.Router();

router.use(authenticateJwt);

// Roles & Permissions
router.get('/roles', listRoles);
router.post('/roles', createRole);
router.put('/roles/:id', updateRole);

// Attendance
router.get('/attendance', getAttendance);
router.post('/attendance', markManualAttendance);
router.post('/attendance/check-in', selfCheckInOut);
router.post('/attendance/manual', markManualAttendance);

// Payroll & Advances
router.get('/payroll', getStaffPayroll);
router.post('/payments', recordStaffPayment);

// Leaves
router.get('/leaves', listLeaves);
router.post('/leaves', applyLeave);
router.patch('/leaves/:id/status', updateLeaveStatus);

// Monthly Salary
router.get('/salaries', listSalaries);
router.post('/salaries', paySalary);

// Active Devices & Security
router.get('/devices', listDevices);
router.post('/devices/:id/logout', forceLogoutDevice);

// Ownership Transfer
router.post('/ownership-transfer', requestOwnershipTransfer);

// Staff Directory (keep :id routes last)
router.get('/', listStaff);
router.post('/', createStaff);
router.put('/:id', updateStaff);
router.delete('/:id', deleteStaff);
router.patch('/:id/status', toggleStaffStatus);
router.post('/:id/photo', avatarUploadMiddleware, uploadStaffPhoto);
router.put('/:id/discount-settings', requireOwner, updateStaffDiscountSettings);

module.exports = router;
