import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Laptop,
  LogOut,
  Plus,
  Printer,
  Shield,
  UserPlus,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import { emitDataUpdated } from '../utils/dataSync';
import apiClient from '../api/client';
import { emptyIfZero, sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const TABS = [
  { id: 'directory', label: 'Staff Directory' },
  { id: 'roles', label: 'Roles & Permissions' },
  { id: 'attendance', label: 'Daily Attendance' },
  { id: 'payroll', label: 'Attendance & Payroll' },
  { id: 'leaves', label: 'Leave Requests' },
  { id: 'salaries', label: 'Monthly Salary & Slips' },
];

const PERMISSION_MODULES = [
  { key: 'pos', label: 'POS Billing' },
  { key: 'inventory', label: 'Cycle Inventory' },
  { key: 'purchases', label: 'Purchases & Transport' },
  { key: 'customers', label: 'Customers' },
  { key: 'accounting', label: 'Accounting & Expenses' },
  { key: 'staff', label: 'Staff & Attendance' },
  { key: 'reports', label: 'Reports (Profit / Cost)', isSpecial: true },
];

function StaffManagementContent({ profile, activeShop }) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].staff;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const [activeTab, setActiveTab] = useState('directory');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Staff Directory
  const [staffList, setStaffList] = useState([]);
  const [ownerShops, setOwnerShops] = useState([]);
  const [roles, setRoles] = useState([]);
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [newStaff, setNewStaff] = useState({
    full_name: '',
    phone: '',
    role_id: '',
    designation: '',
    base_salary: '15000',
    password: 'password123',
    shop_ids: [],
  });

  // Roles & Permissions
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [rolePerms, setRolePerms] = useState({});
  const [savingRole, setSavingRole] = useState(false);
  const [newRoleName, setNewRoleName] = useState('');

  // Attendance & Payroll (Batch 2)
  const [payrollMonth, setPayrollMonth] = useState(new Date().toISOString().slice(0, 7));
  const [payrollDate, setPayrollDate] = useState(new Date().toISOString().slice(0, 10));
  const [payrollRows, setPayrollRows] = useState([]);
  const [payrollPayments, setPayrollPayments] = useState([]);
  const [dailyAttMap, setDailyAttMap] = useState({});
  const [salaryEdits, setSalaryEdits] = useState({});
  const [payrollPayForm, setPayrollPayForm] = useState({
    user_id: '',
    payment_type: 'ADVANCE',
    entry_type: 'ADVANCE',
    amount: '',
    payment_mode: 'CASH',
    reason: '',
    notes: '',
  });
  const [historyStaffFilter, setHistoryStaffFilter] = useState('ALL');
  const [staffPhotoFile, setStaffPhotoFile] = useState(null);
  const [staffPhotoPreview, setStaffPhotoPreview] = useState('');

  async function loadPayrollAndAttendance(monthVal = payrollMonth, dateVal = payrollDate) {
    try {
      const [prRes, attRes] = await Promise.all([
        apiClient.get('/staff/payroll', { params: { month: monthVal } }),
        apiClient.get('/staff/attendance', { params: { date: dateVal } }),
      ]);
      const rows = prRes.data.payroll || [];
      setPayrollRows(rows);
      setPayrollPayments(prRes.data.payments || []);
      const salMap = {};
      rows.forEach((r) => {
        salMap[r.user_id] = String(r.base_salary || 0);
      });
      setSalaryEdits(salMap);
      if (!payrollPayForm.user_id && rows.length > 0) {
        setPayrollPayForm((p) => ({ ...p, user_id: rows[0].user_id }));
      }
      const attMap = {};
      (attRes.data.records || []).forEach((r) => {
        if (r.status) attMap[r.user_id] = r.status;
      });
      setDailyAttMap(attMap);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (activeTab === 'payroll') {
      loadPayrollAndAttendance(payrollMonth, payrollDate);
    }
  }, [activeTab, payrollMonth, payrollDate]);

  // Attendance
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attRecords, setAttRecords] = useState([]);
  const [myToday, setMyToday] = useState(null);

  // Leaves
  const [leaves, setLeaves] = useState([]);
  const [leaveModalOpen, setLeaveModalOpen] = useState(false);
  const [leaveForm, setLeaveForm] = useState({
    leave_type: 'CASUAL',
    from_date: new Date().toISOString().slice(0, 10),
    to_date: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  // Salaries
  const [salaryMonth, setSalaryMonth] = useState(new Date().toISOString().slice(0, 7));
  const [salaries, setSalaries] = useState([]);
  const [payModalUser, setPayModalUser] = useState(null);
  const [payForm, setPayForm] = useState({
    base_salary: '15000',
    advance_amount: '0',
    deductions: '0',
    payment_mode: 'CASH',
    notes: '',
  });
  const [slipRecord, setSlipRecord] = useState(null);

  // Active Devices & Ownership Transfer
  const [devices, setDevices] = useState([]);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [transferForm, setTransferForm] = useState({ to_name: '', to_mobile: '' });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadAllBase() {
    try {
      const [staffRes, rolesRes, devRes] = await Promise.all([
        apiClient.get('/staff'),
        apiClient.get('/staff/roles'),
        apiClient.get('/staff/devices'),
      ]);
      setStaffList(staffRes.data.staff || []);
      setOwnerShops(staffRes.data.owner_shops || []);
      const loadedRoles = rolesRes.data.roles || [];
      setRoles(loadedRoles);
      setDevices(devRes.data.devices || []);

      if (!newStaff.role_id && loadedRoles.length > 0) {
        const cashier = loadedRoles.find((r) => r.name === 'CASHIER') || loadedRoles[0];
        setNewStaff((prev) => ({
          ...prev,
          role_id: cashier.id,
          shop_ids: activeShop?.id ? [activeShop.id] : [],
        }));
      }
      if (!selectedRoleId && loadedRoles.length > 0) {
        const cashier = loadedRoles.find((r) => r.name === 'CASHIER') || loadedRoles[0];
        setSelectedRoleId(cashier.id);
        setRolePerms(cashier.permissions_json || {});
      }
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load staff data"));
    }
  }

  async function loadAttendance(dateVal = attDate) {
    try {
      const { data } = await apiClient.get(`/staff/attendance?date=${dateVal}`);
      setAttRecords(data.records || []);
      setMyToday(data.my_today || null);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load attendance"));
    }
  }

  async function loadLeaves() {
    try {
      const { data } = await apiClient.get('/staff/leaves');
      setLeaves(data.leaves || []);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load leaves"));
    }
  }

  async function loadSalaries(monthVal = salaryMonth) {
    try {
      const { data } = await apiClient.get(`/staff/salaries?month=${monthVal}`);
      setSalaries(data.salaries || []);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load salaries"));
    }
  }

  useEffect(() => {
    loadAllBase();
    loadAttendance();
    loadLeaves();
    loadSalaries();
  }, []);

  // Handlers
  async function handleCreateStaff(e) {
    e.preventDefault();
    setCreatingStaff(true);
    try {
      const res = await apiClient.post('/staff', {
        ...newStaff,
        base_salary: Number(newStaff.base_salary) || 0,
      });
      const createdId = res?.data?.staff?.id;
      if (createdId && staffPhotoFile) {
        const fd = new FormData();
        fd.append('photo', staffPhotoFile);
        await apiClient.post(`/staff/${createdId}/photo`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        }).catch(() => {});
      }
      setAddDrawerOpen(false);
      setStaffPhotoFile(null);
      setStaffPhotoPreview('');
      setNewStaff((prev) => ({
        ...prev,
        full_name: '',
        phone: '',
        designation: '',
        base_salary: '15000',
        password: 'password123',
      }));
      await loadAllBase();
      await loadAttendance();
      emitDataUpdated('staff');
      notify('success', tr("Staff member created and assigned."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to create staff"));
    } finally {
      setCreatingStaff(false);
    }
  }

  const [staffConfirmModal, setStaffConfirmModal] = useState(null);
  const [staffConfirmStep, setStaffConfirmStep] = useState(1);
  const [staffConfirmChecked, setStaffConfirmChecked] = useState(false);

  async function handleToggleStatus(staff) {
    if (staff.is_active) {
      setStaffConfirmModal({
        type: 'DEACTIVATE_STAFF',
        title: tr('Deactivate {{name}}', { name: staff.full_name }),
        summary: tr('This will disable login access for {{name}} ({{role}}).', {
          name: staff.full_name,
          role: staff.role_name,
        }),
        payload: { staff },
      });
      setStaffConfirmStep(1);
      setStaffConfirmChecked(false);
      return;
    }
    try {
      await apiClient.patch(`/staff/${staff.id}/status`, { is_active: true });
      await loadAllBase();
      notify('success', tr('{{name}} activated.', { name: staff.full_name }));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update status"));
    }
  }

  function handleSelectRole(roleId) {
    setSelectedRoleId(roleId);
    const r = roles.find((item) => item.id === roleId);
    setRolePerms(r?.permissions_json || {});
  }

  function togglePerm(modKey, actionKey) {
    setRolePerms((prev) => ({
      ...prev,
      [modKey]: {
        ...(prev[modKey] || {}),
        [actionKey]: !prev[modKey]?.[actionKey],
      },
    }));
  }

  async function handleSaveRolePermissions() {
    if (!selectedRoleId) return;
    setSavingRole(true);
    try {
      await apiClient.put(`/staff/roles/${selectedRoleId}`, {
        permissions_json: rolePerms,
      });
      await loadAllBase();
      notify('success', tr("Role permissions updated."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update permissions"));
    } finally {
      setSavingRole(false);
    }
  }

  async function handleCreateCustomRole(e) {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    try {
      const { data } = await apiClient.post('/staff/roles', {
        name: newRoleName.trim(),
        description: 'Custom shop role',
        permissions_json: {
          pos: { view: true, create: false, edit: false, delete: false },
          inventory: { view: true, create: false, edit: false, delete: false },
          reports: { view: false, profit: false, landing_cost: false },
        },
      });
      setNewRoleName('');
      await loadAllBase();
      setSelectedRoleId(data.role.id);
      setRolePerms(data.role.permissions_json);
      notify('success', tr('Custom role {{name}} created.', { name: data.role.name }));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to create role"));
    }
  }

  async function handleSelfCheck(action) {
    try {
      await apiClient.post('/staff/attendance/check-in', { action });
      await loadAttendance(attDate);
      notify('success', action === 'CHECK_IN' ? tr("Checked in for today.") : tr("Checked out."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Attendance action failed"));
    }
  }

  async function handleMarkAttendance(userId, status) {
    try {
      await apiClient.post('/staff/attendance/manual', {
        user_id: userId,
        attendance_date: attDate,
        status,
      });
      await loadAttendance(attDate);
      notify('success', tr('Marked {{status}}.', { status }));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to mark attendance"));
    }
  }

  async function handleApplyLeave(e) {
    e.preventDefault();
    try {
      await apiClient.post('/staff/leaves', leaveForm);
      setLeaveModalOpen(false);
      setLeaveForm({ ...leaveForm, reason: '' });
      await loadLeaves();
      notify('success', tr("Leave request submitted."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to submit leave"));
    }
  }

  async function handleLeaveDecision(id, status) {
    try {
      await apiClient.patch(`/staff/leaves/${id}/status`, { status });
      await loadLeaves();
      notify('success', tr('Leave {{status}}.', { status: status.toLowerCase() }));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update leave"));
    }
  }

  async function handlePaySalary(e) {
    e.preventDefault();
    if (!payModalUser) return;
    try {
      await apiClient.post('/staff/salaries', {
        user_id: payModalUser.id,
        salary_month: salaryMonth,
        base_salary: Number(payForm.base_salary) || 0,
        advance_amount: Number(payForm.advance_amount) || 0,
        deductions: Number(payForm.deductions) || 0,
        payment_mode: payForm.payment_mode,
        notes: payForm.notes,
      });
      setPayModalUser(null);
      await loadSalaries(salaryMonth);
      notify(
        'success',
        tr('Salary paid for {{name}} and posted to expenses.', { name: payModalUser.full_name })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to pay salary"));
    }
  }

  async function handleForceLogout(deviceId) {
    try {
      await apiClient.post(`/staff/devices/${deviceId}/logout`);
      await loadAllBase();
      notify('success', tr("Device session forced out."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to logout device"));
    }
  }

  async function handleOwnershipTransfer(e) {
    e.preventDefault();
    try {
      await apiClient.post('/staff/ownership-transfer', transferForm);
      setTransferModalOpen(false);
      setTransferForm({ to_name: '', to_mobile: '' });
      notify('success', tr("Ownership transfer request submitted (PENDING Super Admin approval)."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to submit ownership transfer"));
    }
  }

  const netPayPreview =
    (Number(payForm.base_salary) || 0) -
    (Number(payForm.advance_amount) || 0) -
    (Number(payForm.deductions) || 0);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
          <p className="text-sm text-slate-500">{tr("Manage store team, granular role permissions, attendance, leaves, and monthly salaries.")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {profile?.user?.role === 'OWNER' && (
            <button
              type="button"
              onClick={() => setTransferModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
            >
              <Shield className="w-3.5 h-3.5" />{tr("Ownership Transfer")}</button>
          )}
          <button
            type="button"
            onClick={() => setAddDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <UserPlus className="w-4 h-4" />{tr("Add Staff")}</button>
        </div>
      </div>

      {feedback.text && (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 5 Horizontal Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#0F3D91] text-[#0F3D91]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr(tab.label)}
          </button>
        ))}
      </div>

      {/* TAB 1: Staff Directory */}
      {activeTab === 'directory' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">{tr("Name & Mobile")}</th>
                <th className="px-4 py-3">{tr("Role")}</th>
                <th className="px-4 py-3">{tr("Multi-Shop Access")}</th>
                <th className="px-4 py-3">{tr("Base Salary")}</th>
                <th className="px-4 py-3">{tr("Status")}</th>
                <th className="px-4 py-3 text-right">{tr("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffList.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{s.full_name}</p>
                    <p className="text-xs text-slate-500">
                      {s.phone} {s.designation ? `• ${s.designation}` : ''}
                    </p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-xs font-semibold text-[#0F3D91]">
                      {s.role_name}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(s.shop_access || []).map((sa) => (
                        <span
                          key={sa.shop_id}
                          className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                        >
                          {sa.shop_code}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-medium text-slate-800">
                    ₹{Number(s.base_salary || 0).toLocaleString('en-IN')}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                        s.is_active
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {s.is_active ? tr("Active") : tr("Inactive")}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {s.role_name !== 'OWNER' && (
                      <button
                        type="button"
                        onClick={() => handleToggleStatus(s)}
                        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {s.is_active ? tr("Deactivate") : tr("Activate")}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: Roles & Permissions */}
      {activeTab === 'roles' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">{tr("Roles")}</h3>
            <div className="space-y-1.5">
              {roles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => handleSelectRole(r.id)}
                  className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                    selectedRoleId === r.id
                      ? 'bg-[#0F3D91] text-white'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {r.name}
                </button>
              ))}
            </div>
            <form onSubmit={handleCreateCustomRole} className="pt-2 border-t border-slate-100 flex gap-2">
              <input
                type="text"
                value={newRoleName}
                onChange={(e) => setNewRoleName(e.target.value)}
                placeholder={tr("New custom role...")}
                className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:border-[#0F3D91] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{tr("Permission Matrix —")}{roles.find((r) => r.id === selectedRoleId)?.name}
              </h3>
              <button
                type="button"
                disabled={savingRole}
                onClick={handleSaveRolePermissions}
                className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
              >
                {savingRole ? tr("Saving...") : tr("Save Permissions")}
              </button>
            </div>

            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2 text-left">{tr("Module")}</th>
                  <th className="px-3 py-2 text-center">{tr("View")}</th>
                  <th className="px-3 py-2 text-center">{tr("Create")}</th>
                  <th className="px-3 py-2 text-center">{tr("Edit")}</th>
                  <th className="px-3 py-2 text-center">{tr("Delete")}</th>
                  <th className="px-3 py-2 text-center">{tr("Profit / Cost")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PERMISSION_MODULES.map((mod) => (
                  <tr key={mod.key}>
                    <td className="px-3 py-2.5 font-medium text-slate-800">{mod.label}</td>
                    {['view', 'create', 'edit', 'delete'].map((act) => (
                      <td key={act} className="px-3 py-2.5 text-center">
                        {!mod.isSpecial || act === 'view' ? (
                          <input
                            type="checkbox"
                            checked={Boolean(rolePerms[mod.key]?.[act])}
                            onChange={() => togglePerm(mod.key, act)}
                            className="h-4 w-4 accent-[#0F3D91]"
                          />
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                    ))}
                    <td className="px-3 py-2.5 text-center">
                      {mod.isSpecial ? (
                        <input
                          type="checkbox"
                          aria-label={tr("View Profit and Cost")}
                          checked={Boolean(rolePerms.reports?.profit)}
                          onChange={() => {
                            const nextVal = !rolePerms.reports?.profit;
                            setRolePerms((prev) => ({
                              ...prev,
                              reports: {
                                ...(prev.reports || {}),
                                profit: nextVal,
                                landing_cost: nextVal,
                              },
                            }));
                          }}
                          className="h-4 w-4 accent-[#0F3D91]"
                        />
                      ) : (
                        <span className="text-slate-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: Daily Attendance */}
      {activeTab === 'attendance' && (
        <div className="space-y-4">
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Clock className="w-5 h-5 text-[#0F3D91]" />
              <div>
                <p className="text-sm font-bold text-slate-900">{tr("Today's Self Check-In / Out")}</p>
                <p className="text-xs text-slate-600">{tr("Status:")}{myToday?.status || tr("Not checked in yet")}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleSelfCheck('CHECK_IN')}
                className="rounded-lg bg-[#0F3D91] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >{tr("Check In")}</button>
              <button
                type="button"
                onClick={() => handleSelfCheck('CHECK_OUT')}
                className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
              >{tr("Check Out")}</button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">{tr("Attendance Register")}</h3>
              <input
                type="date"
                value={attDate}
                onChange={(e) => {
                  setAttDate(e.target.value);
                  loadAttendance(e.target.value);
                }}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>

            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">{tr("Staff")}</th>
                  <th className="px-4 py-2.5">{tr("Status")}</th>
                  <th className="px-4 py-2.5 text-right">{tr("Quick Mark")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {attRecords.map((rec) => (
                  <tr key={rec.user_id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{rec.full_name}</p>
                      <p className="text-xs text-slate-500">{rec.role_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        {rec.status || tr("UNMARKED")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      {['PRESENT', 'ABSENT', 'HALF_DAY', 'LATE'].map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => handleMarkAttendance(rec.user_id, st)}
                          className={`rounded px-2 py-1 text-[11px] font-semibold border cursor-pointer ${
                            rec.status === st
                              ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                              : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {st.replace('_', ' ')}
                        </button>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: Leave Requests */}
      {activeTab === 'leaves' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">{tr("Leave Requests")}</h3>
            <button
              type="button"
              onClick={() => setLeaveModalOpen(true)}
              className="rounded-lg bg-[#0F3D91] px-3.5 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >{tr("+ Apply Leave")}</button>
          </div>

          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">{tr("Staff")}</th>
                <th className="px-4 py-2.5">{tr("Dates & Type")}</th>
                <th className="px-4 py-2.5">{tr("Reason")}</th>
                <th className="px-4 py-2.5">{tr("Status")}</th>
                <th className="px-4 py-2.5 text-right">{tr("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leaves.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">{tr("No leave requests yet.")}</td>
                </tr>
              ) : (
                leaves.map((lv) => (
                  <tr key={lv.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{lv.full_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {lv.leave_type} ({lv.from_date?.slice(0, 10)} → {lv.to_date?.slice(0, 10)})
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{lv.reason}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          lv.status === 'APPROVED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : lv.status === 'REJECTED'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {lv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      {lv.status === 'PENDING' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleLeaveDecision(lv.id, 'APPROVED')}
                            className="rounded bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                          >{tr("Approve")}</button>
                          <button
                            type="button"
                            onClick={() => handleLeaveDecision(lv.id, 'REJECTED')}
                            className="rounded bg-red-600 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer"
                          >{tr("Reject")}</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: Monthly Salary & Slips */}
      {activeTab === 'salaries' && (
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">{tr("Monthly Salary & Slips")}</h3>
            <input
              type="month"
              value={salaryMonth}
              onChange={(e) => {
                setSalaryMonth(e.target.value);
                loadSalaries(e.target.value);
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">{tr("Staff")}</th>
                <th className="px-4 py-2.5">{tr("Base")}</th>
                <th className="px-4 py-2.5">{tr("Advance")}</th>
                <th className="px-4 py-2.5">{tr("Deductions")}</th>
                <th className="px-4 py-2.5">{tr("Net Payable")}</th>
                <th className="px-4 py-2.5 text-right">{tr("Action")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {staffList.map((s) => {
                const paid = salaries.find((sal) => sal.user_id === s.id);
                return (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{s.full_name}</p>
                      <p className="text-xs text-slate-500">{s.role_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      ₹{Number(paid ? paid.base_salary : s.base_salary || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      ₹{Number(paid?.advance_amount || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3">
                      ₹{Number(paid?.deductions || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900">
                      ₹
                      {Number(paid ? paid.net_payable : s.base_salary || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {paid ? (
                        <button
                          type="button"
                          onClick={() => setSlipRecord({ ...paid, shopName: activeShop?.name })}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5" />{tr("Salary Slip")}</button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setPayModalUser(s);
                            setPayForm({
                              base_salary: String(s.base_salary || 15000),
                              advance_amount: '0',
                              deductions: '0',
                              payment_mode: 'CASH',
                              notes: '',
                            });
                          }}
                          className="rounded-lg bg-[#0F3D91] px-3 py-1 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                        >{tr("Pay Salary")}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Active Devices Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Laptop className="w-4 h-4 text-[#0F3D91]" />
          <h3 className="text-sm font-bold text-slate-900">{tr("Active Devices & Sessions")}</h3>
        </div>
        <div className="divide-y divide-slate-100">
          {devices.map((d) => (
            <div key={d.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-semibold text-slate-800">
                  {d.full_name} ({d.role_name}) — {d.device_name || tr("Desktop App")}
                </p>
                <p className="text-slate-500">{tr("IP:")}{d.ip_address} &bull; Last login: {new Date(d.last_login_at).toLocaleString()}
                </p>
              </div>
              {d.is_active ? (
                <button
                  type="button"
                  onClick={() => handleForceLogout(d.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" />{tr("Force Logout")}</button>
              ) : (
                <span className="text-slate-400 font-medium">{tr("Logged Out")}</span>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Add Staff Slide-over Drawer */}
      {addDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <h3 className="text-lg font-bold text-slate-900">{tr("Add Staff Member")}</h3>
                <button
                  type="button"
                  onClick={() => setAddDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form id="add-staff-form" onSubmit={handleCreateStaff} className="mt-4 space-y-3.5">
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  {staffPhotoPreview ? (
                    <img
                      src={staffPhotoPreview}
                      alt="Staff Preview"
                      className="w-12 h-12 rounded-full object-cover border border-slate-300 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-[#0F3D91]/10 text-[#0F3D91] font-bold text-sm flex items-center justify-center shrink-0">
                      {(newStaff.full_name || 'ST').slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {tr("Staff Photo (Optional)")}
                    </label>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setStaffPhotoFile(file);
                        if (file) {
                          setStaffPhotoPreview(URL.createObjectURL(file));
                        } else {
                          setStaffPhotoPreview('');
                        }
                      }}
                      className="block w-full text-xs text-slate-600 file:mr-2 file:rounded-md file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-100"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Full Name *")}</label>
                  <input
                    type="text"
                    required
                    value={newStaff.full_name}
                    onChange={(e) => setNewStaff({ ...newStaff, full_name: e.target.value })}
                    placeholder={tr("e.g. Rohan Sharma")}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Mobile Number *")}</label>
                  <input
                    type="tel"
                    required
                    maxLength={10}
                    value={newStaff.phone}
                    onChange={(e) =>
                      setNewStaff({ ...newStaff, phone: e.target.value.replace(/\D/g, '') })
                    }
                    placeholder={tr("10-digit mobile")}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Role *")}</label>
                    <select
                      value={newStaff.role_id}
                      onChange={(e) => setNewStaff({ ...newStaff, role_id: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {roles.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Base Salary (₹)")}</label>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={newStaff.base_salary}
                      onChange={(e) => setNewStaff({ ...newStaff, base_salary: sanitizeNumericInput(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Designation")}</label>
                  <input
                    type="text"
                    value={newStaff.designation}
                    onChange={(e) => setNewStaff({ ...newStaff, designation: e.target.value })}
                    placeholder={tr("e.g. POS Cashier")}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Temp Password *")}</label>
                  <input
                    type="text"
                    required
                    minLength={6}
                    value={newStaff.password}
                    onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Shop Access")}</label>
                  <div className="space-y-1.5">
                    {ownerShops.map((sh) => (
                      <label key={sh.id} className="flex items-center gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={newStaff.shop_ids.includes(sh.id)}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...newStaff.shop_ids, sh.id]
                              : newStaff.shop_ids.filter((id) => id !== sh.id);
                            setNewStaff({ ...newStaff, shop_ids: next });
                          }}
                        />
                        {sh.name} ({sh.shop_code})
                      </label>
                    ))}
                  </div>
                </div>
              </form>
            </div>

            <div className="pt-4 border-t border-slate-200 flex gap-3">
              <button
                type="button"
                onClick={() => setAddDrawerOpen(false)}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                form="add-staff-form"
                disabled={creatingStaff}
                className="flex-1 rounded-lg bg-[#0F3D91] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >
                {creatingStaff ? tr("Saving...") : tr("Create Staff")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pay Salary Modal */}
      {payModalUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handlePaySalary}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">{tr("Pay Salary —")}{payModalUser.full_name} ({salaryMonth})
            </h3>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Base (₹)")}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={payForm.base_salary}
                  onChange={(e) => setPayForm({ ...payForm, base_salary: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Advance (₹)")}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={payForm.advance_amount}
                  onChange={(e) => setPayForm({ ...payForm, advance_amount: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Deductions (₹)")}</label>
                <input
                  type="number"
                  placeholder="0.00"
                  value={payForm.deductions}
                  onChange={(e) => setPayForm({ ...payForm, deductions: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                />
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 flex justify-between text-sm font-bold">
              <span>{tr("Net Payable:")}</span>
              <span className="text-[#0F3D91]">₹{netPayPreview.toLocaleString('en-IN')}</span>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Payment Mode")}</label>
              <select
                value={payForm.payment_mode}
                onChange={(e) => setPayForm({ ...payForm, payment_mode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="CASH">{tr("Cash")}</option>
                <option value="UPI">{tr("UPI")}</option>
                <option value="BANK_TRANSFER">{tr("Bank Transfer")}</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayModalUser(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >{tr("Confirm & Pay Salary")}</button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Salary Slip Modal */}
      {slipRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="border-b border-slate-200 pb-3 flex justify-between items-center">
              <div>
                <h3 className="font-bold text-slate-900">{slipRecord.shopName}</h3>
                <p className="text-xs text-slate-500">{tr("Salary Slip —")}{' '}{slipRecord.salary_month}</p>
              </div>
              <button
                type="button"
                onClick={() => setSlipRecord(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-sm space-y-1.5">
              <p><strong>{tr("Employee:")}</strong> {slipRecord.full_name} ({slipRecord.role_name})</p>
              <p><strong>{tr("Base Salary:")}</strong> ₹{Number(slipRecord.base_salary).toLocaleString('en-IN')}</p>
              <p><strong>{tr("Advance Adjusted:")}</strong> -₹{Number(slipRecord.advance_amount).toLocaleString('en-IN')}</p>
              <p><strong>{tr("Deductions:")}</strong> -₹{Number(slipRecord.deductions).toLocaleString('en-IN')}</p>
              <p className="text-base font-bold text-[#0F3D91] pt-2 border-t border-slate-100">{tr("Net Paid: ₹")}{Number(slipRecord.net_payable).toLocaleString('en-IN')} ({slipRecord.payment_mode})
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />{tr("Print Slip")}</button>
            </div>
          </div>
        </div>
      )}

      {/* Apply Leave Modal */}
      {leaveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleApplyLeave}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">{tr("Apply Leave")}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Leave Type")}</label>
              <select
                value={leaveForm.leave_type}
                onChange={(e) => setLeaveForm({ ...leaveForm, leave_type: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="CASUAL">{tr("Casual")}</option>
                <option value="SICK">{tr("Sick")}</option>
                <option value="EARNED">{tr("Earned")}</option>
                <option value="UNPAID">{tr("Unpaid")}</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("From")}</label>
                <input
                  type="date"
                  required
                  value={leaveForm.from_date}
                  onChange={(e) => setLeaveForm({ ...leaveForm, from_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{tr("To")}</label>
                <input
                  type="date"
                  required
                  value={leaveForm.to_date}
                  onChange={(e) => setLeaveForm({ ...leaveForm, to_date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Reason")}</label>
              <textarea
                rows={2}
                required
                value={leaveForm.reason}
                onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLeaveModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >{tr("Submit Leave")}</button>
            </div>
          </form>
        </div>
      )}

      {/* TAB: Attendance & Payroll (Batch 2) */}
      {activeTab === 'payroll' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 bg-white rounded-xl border border-slate-200 p-4 text-xs">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Payroll Month")}</label>
                <input
                  type="month"
                  value={payrollMonth}
                  onChange={(e) => setPayrollMonth(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Mark Attendance Date")}</label>
                <input
                  type="date"
                  value={payrollDate}
                  onChange={(e) => setPayrollDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const targetStaff = payrollRows.find((r) => r.user_id === payrollPayForm.user_id);
                setStaffConfirmModal({
                  type: 'RECORD_PAYMENT',
                  title: tr('Confirm {{type}} Payment', { type: payrollPayForm.payment_type }),
                  summary: tr('Record ₹{{amount}} ({{type}} via {{mode}}) for {{name}}.', {
                    amount: Number(payrollPayForm.amount || 0).toLocaleString('en-IN'),
                    type: payrollPayForm.payment_type,
                    mode: payrollPayForm.payment_mode,
                    name: targetStaff?.full_name || 'staff member',
                  }),
                  payload: { ...payrollPayForm, amount: Number(payrollPayForm.amount), salary_month: payrollMonth },
                });
                setStaffConfirmStep(1);
                setStaffConfirmChecked(false);
              }}
            >
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Staff Member")}</label>
                <select
                  value={payrollPayForm.user_id}
                  onChange={(e) => setPayrollPayForm({ ...payrollPayForm, user_id: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 bg-white"
                >
                  {payrollRows.map((r) => (
                    <option key={r.user_id} value={r.user_id}>{r.full_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Entry Type")}</label>
                <select
                  value={payrollPayForm.entry_type || payrollPayForm.payment_type}
                  onChange={(e) => setPayrollPayForm({
                    ...payrollPayForm,
                    entry_type: e.target.value,
                    payment_type: e.target.value === 'ADVANCE' ? 'ADVANCE' : 'SALARY',
                  })}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 bg-white"
                >
                  <option value="ADVANCE">{tr("Advance")}</option>
                  <option value="SALARY_PAYOUT">{tr("Salary Payout")}</option>
                  <option value="ADVANCE_ADJUSTMENT">{tr("Advance Adjustment")}</option>
                  <option value="BONUS">{tr("Bonus")}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Mode")}</label>
                <select
                  value={payrollPayForm.payment_mode}
                  onChange={(e) => setPayrollPayForm({ ...payrollPayForm, payment_mode: e.target.value })}
                  className="rounded-lg border border-slate-300 px-2.5 py-2 bg-white"
                >
                  <option value="CASH">{tr("Cash")}</option>
                  <option value="UPI">{tr("UPI")}</option>
                  <option value="BANK">{tr("Bank")}</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Amount (₹)")}</label>
                <input
                  type="number"
                  required
                  min="1"
                  value={payrollPayForm.amount}
                  onChange={(e) => setPayrollPayForm({ ...payrollPayForm, amount: sanitizeNumericInput(e.target.value) })}
                  placeholder="2000"
                  className="w-24 rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Reason / Notes")}</label>
                <input
                  type="text"
                  value={payrollPayForm.reason || ''}
                  onChange={(e) => setPayrollPayForm({ ...payrollPayForm, reason: e.target.value })}
                  placeholder={tr("e.g. Festival advance")}
                  className="w-40 rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >{tr("Record Payment")}</button>
            </form>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3">{tr("Staff")}</th>
                  <th className="px-4 py-3">{tr("Base Salary (₹/mo)")}</th>
                  <th className="px-4 py-3">{tr("Mark (")}{payrollDate})</th>
                  <th className="px-4 py-3">{tr("Present / Half")}</th>
                  <th className="px-4 py-3 text-right">{tr("Earned")}</th>
                  <th className="px-4 py-3 text-right">{tr("Advance")}</th>
                  <th className="px-4 py-3 text-right">{tr("Paid")}</th>
                  <th className="px-4 py-3 text-right">{tr("Remaining")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payrollRows.map((r) => (
                  <tr key={r.user_id}>
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{r.full_name}</p>
                      <p className="text-[11px] text-slate-500">{r.role_name}</p>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          placeholder="0.00"
                          value={salaryEdits[r.user_id] ?? emptyIfZero(r.base_salary)}
                          onChange={(e) => setSalaryEdits({ ...salaryEdits, [r.user_id]: sanitizeNumericInput(e.target.value) })}
                          className="w-24 rounded border border-slate-300 px-2 py-1 text-xs"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiClient.put(`/staff/${r.user_id}`, {
                                monthly_salary: Number(salaryEdits[r.user_id] || 0),
                              });
                              await loadPayrollAndAttendance(payrollMonth, payrollDate);
                              notify('success', tr('Salary updated for {{name}}.', { name: r.full_name }));
                            } catch (err) {
                              notify('error', err.response?.data?.error || tr("Failed to update salary"));
                            }
                          }}
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] font-semibold hover:bg-slate-50 cursor-pointer"
                        >{tr("Save")}</button>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {['PRESENT', 'HALF_DAY', 'ABSENT'].map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              try {
                                await apiClient.post('/staff/attendance', {
                                  user_id: r.user_id,
                                  attendance_date: payrollDate,
                                  status: st,
                                });
                                await loadPayrollAndAttendance(payrollMonth, payrollDate);
                                notify(
                                  'success',
                                  tr('{{name}} marked {{status}} for {{date}}.', {
                                    name: r.full_name,
                                    status: st,
                                    date: payrollDate,
                                  })
                                );
                              } catch (err) {
                                notify('error', err.response?.data?.error || tr("Failed to mark attendance"));
                              }
                            }}
                            className={`rounded px-2 py-1 text-[10px] font-bold cursor-pointer ${
                              dailyAttMap[r.user_id] === st
                                ? st === 'PRESENT'
                                  ? 'bg-emerald-600 text-white'
                                  : st === 'HALF_DAY'
                                    ? 'bg-amber-500 text-white'
                                    : 'bg-red-600 text-white'
                                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                            }`}
                          >
                            {st === 'HALF_DAY' ? tr("Half") : st === 'PRESENT' ? tr("P") : 'A'}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {r.present_days} P / {r.half_days}{tr("H")}</td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹{Number(r.earned_salary).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right text-amber-700 font-semibold">
                      ₹{Number(r.total_advance).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-700 font-semibold">
                      ₹{Number(r.salary_paid).toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {Number(r.over_advance_amount || 0) > 0 ? (
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-800">
                            -₹{Number(r.over_advance_amount).toLocaleString('en-IN')} (₹{Number(r.over_advance_amount).toLocaleString('en-IN')} Over-Advance)
                          </span>
                          {r.payout_reason && (
                            <p className="max-w-xs text-[10px] leading-4 text-rose-700 text-right">
                              {r.payout_reason}
                            </p>
                          )}
                        </div>
                      ) : (
                        <div className="inline-flex flex-col items-end gap-0.5">
                          <span className="font-bold text-[#0F3D91]">
                            ₹{Number(r.net_payable ?? r.remaining_balance ?? 0).toLocaleString('en-IN')}
                          </span>
                          {r.payout_reason && (
                            <p className="max-w-xs text-[10px] leading-4 text-slate-500 text-right">
                              {r.payout_reason}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase text-slate-700">
                {tr("Staff Payment & Advance History (")}{payrollMonth})
              </p>
              <select
                value={historyStaffFilter}
                onChange={(e) => setHistoryStaffFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              >
                <option value="ALL">{tr("All Staff Members")}</option>
                {payrollRows.map((r) => (
                  <option key={r.user_id} value={r.user_id}>{r.full_name}</option>
                ))}
              </select>
            </div>
            {payrollPayments.filter((p) => historyStaffFilter === 'ALL' || p.user_id === historyStaffFilter).length === 0 ? (
              <p className="text-xs text-slate-500">{tr("No staff payments or advances recorded for this filter.")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[10px]">
                    <tr>
                      <th className="px-3 py-2">{tr("Date")}</th>
                      <th className="px-3 py-2">{tr("Staff")}</th>
                      <th className="px-3 py-2">{tr("Entry Type")}</th>
                      <th className="px-3 py-2">{tr("Mode")}</th>
                      <th className="px-3 py-2 text-right">{tr("Amount (₹)")}</th>
                      <th className="px-3 py-2">{tr("Reason / Remarks")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payrollPayments
                      .filter((p) => historyStaffFilter === 'ALL' || p.user_id === historyStaffFilter)
                      .map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 whitespace-nowrap text-slate-600">
                            {new Date(p.payment_date).toLocaleDateString('en-IN')}
                          </td>
                          <td className="px-3 py-2 font-semibold text-slate-900">{p.staff_name}</td>
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              (p.entry_type || p.payment_type) === 'ADVANCE'
                                ? 'bg-amber-100 text-amber-800'
                                : (p.entry_type || p.payment_type) === 'BONUS'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-blue-100 text-blue-800'
                            }`}>
                              {p.entry_type || p.payment_type}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-600">{p.payment_mode}</td>
                          <td className="px-3 py-2 text-right font-bold text-slate-900">
                            ₹{Number(p.amount).toLocaleString('en-IN')}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{p.reason || p.notes || '—'}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2-Step Dual Confirmation Modal for Staff Deactivation / Salary & Advance Payments */}
      {staffConfirmModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl text-xs">
            <h3 className="text-base font-bold text-slate-900">
              {staffConfirmModal.title}{' '}{tr("— Step")}{' '}{staffConfirmStep}{tr("of 2")}</h3>
            {staffConfirmStep === 1 ? (
              <div className="space-y-3">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
                  {staffConfirmModal.summary}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setStaffConfirmModal(null)}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
                  >{tr("Cancel")}</button>
                  <button
                    type="button"
                    onClick={() => setStaffConfirmStep(2)}
                    className="rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white cursor-pointer"
                  >
                    Proceed to Final Confirmation &rarr;
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <label className="flex items-start gap-2 rounded-lg border border-blue-200 bg-blue-50 p-3 text-slate-800 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={staffConfirmChecked}
                    onChange={(e) => setStaffConfirmChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>{tr("I have verified the details and confirm executing this action.")}</span>
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setStaffConfirmStep(1)}
                    className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
                  >
                    &larr; Back
                  </button>
                  <button
                    type="button"
                    disabled={!staffConfirmChecked}
                    onClick={async () => {
                      try {
                        if (staffConfirmModal.type === 'DEACTIVATE_STAFF') {
                          const s = staffConfirmModal.payload.staff;
                          await apiClient.patch(`/staff/${s.id}/status`, {
                            is_active: false,
                            confirm_step_1: true,
                            confirm_step_2: true,
                          });
                          await loadAllBase();
                          notify('success', tr('{{name}} deactivated.', { name: s.full_name }));
                        } else if (staffConfirmModal.type === 'RECORD_PAYMENT') {
                          await apiClient.post('/staff/payments', {
                            ...staffConfirmModal.payload,
                            confirm_step_1: true,
                            confirm_step_2: true,
                          });
                          setPayrollPayForm((p) => ({ ...p, amount: '', notes: '' }));
                          await loadPayrollAndAttendance(payrollMonth, payrollDate);
                          emitDataUpdated('staff');
                          notify(
                            'success',
                            tr('{{type}} payment recorded.', {
                              type: staffConfirmModal.payload.payment_type,
                            })
                          );
                        }
                        setStaffConfirmModal(null);
                      } catch (err) {
                        notify('error', err.response?.data?.error || tr("Action failed"));
                      }
                    }}
                    className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >{tr("Confirm & Execute")}</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Ownership Transfer Modal */}
      {transferModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleOwnershipTransfer}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <h3 className="text-lg font-bold text-slate-900">{tr("Request Ownership Transfer")}</h3>
            <p className="text-xs text-slate-500">{tr("Creates a PENDING transfer request for Super Admin approval.")}</p>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("New Owner Name")}</label>
              <input
                type="text"
                required
                value={transferForm.to_name}
                onChange={(e) => setTransferForm({ ...transferForm, to_name: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("New Owner Mobile")}</label>
              <input
                type="tel"
                required
                maxLength={10}
                value={transferForm.to_mobile}
                onChange={(e) =>
                  setTransferForm({ ...transferForm, to_mobile: e.target.value.replace(/\D/g, '') })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >{tr("Submit Transfer Request")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function StaffManagementPage() {
  return (
    <AppShell>
      {({ profile, activeShop }) => (
        <StaffManagementContent profile={profile} activeShop={activeShop} />
      )}
    </AppShell>
  );
}
