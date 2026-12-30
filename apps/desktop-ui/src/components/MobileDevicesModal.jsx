import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bike,
  Check,
  IndianRupee,
  Receipt,
  RefreshCw,
  Save,
  Settings,
  Smartphone,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import apiClient from '../api/client';
import { formatINR } from '../utils/formatters';

const PERIODS = [
  { key: 'TODAY', label: 'Today' },
  { key: 'WEEK', label: '7 Days' },
  { key: 'MONTH', label: 'This Month' },
  { key: 'ALL', label: 'All Time' },
];

function resolvePhotoUrl(photoUrl) {
  if (!photoUrl) return '';
  if (/^https?:\/\//i.test(photoUrl)) return photoUrl;
  const base = (apiClient.defaults.baseURL || 'http://localhost:5000/api').replace(/\/api\/?$/, '');
  return `${base}${photoUrl}`;
}

export default function MobileDevicesModal({
  isOpen,
  onClose,
  onDevicesUpdated,
  billAlertsEnabled = true,
  onToggleBillAlerts,
}) {
  const [devices, setDevices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actioningId, setActioningId] = useState('');
  const onDevicesUpdatedRef = useRef(onDevicesUpdated);
  onDevicesUpdatedRef.current = onDevicesUpdated;

  // Second popup state: Staff Device Dashboard, Bills & Side Discount Settings
  const [selectedDevice, setSelectedDevice] = useState(null);
  const [period, setPeriod] = useState('MONTH');
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  // Side Settings panel state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [discLimitType, setDiscLimitType] = useState('PERCENT');
  const [discLimitVal, setDiscLimitVal] = useState('10');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState('');

  const loadDevices = useCallback(async () => {
    if (!isOpen) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiClient.get('/mobile/devices');
      const all = res?.data?.devices || [];
      const mobileOnly = all.filter(
        (d) => !String(d.device_name || '').toLowerCase().startsWith('desktop')
      );
      setDevices(mobileOnly);
      onDevicesUpdatedRef.current?.(mobileOnly);
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to load mobile devices');
    } finally {
      setLoading(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setSelectedDevice(null);
      setReport(null);
      setSettingsOpen(false);
      return undefined;
    }
    loadDevices();
    const timer = setInterval(loadDevices, 5000);
    return () => clearInterval(timer);
  }, [isOpen, loadDevices]);

  const loadDeviceReport = useCallback(async (device, nextPeriod) => {
    if (!device?.id) return;
    setReportLoading(true);
    setReportError('');
    try {
      const res = await apiClient.get(`/mobile/devices/${device.id}/report`, {
        params: { period: nextPeriod },
      });
      setReport(res.data);
      const dev = res.data?.device;
      if (dev) {
        setDiscLimitType(String(dev.discount_limit_type || 'PERCENT').toUpperCase());
        setDiscLimitVal(String(dev.discount_limit_value ?? 10));
      }
    } catch (err) {
      setReportError(err?.response?.data?.error || 'Failed to load staff dashboard & bills');
    } finally {
      setReportLoading(false);
    }
  }, []);

  useEffect(() => {
    if (selectedDevice?.id) {
      setSettingsMsg('');
      setDiscLimitType(String(selectedDevice.discount_limit_type || 'PERCENT').toUpperCase());
      setDiscLimitVal(String(selectedDevice.discount_limit_value ?? 10));
      loadDeviceReport(selectedDevice, period);
    }
  }, [selectedDevice, period, loadDeviceReport]);

  if (!isOpen) return null;

  const handleApprove = async (e, deviceId) => {
    e.stopPropagation();
    setActioningId(deviceId);
    setError('');
    try {
      await apiClient.post('/mobile/devices/approve', { device_id: deviceId });
      await loadDevices();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to approve device');
    } finally {
      setActioningId('');
    }
  };

  const handleReject = async (e, deviceId) => {
    e.stopPropagation();
    if (!window.confirm('Reject this mobile login request?')) return;
    setActioningId(deviceId);
    setError('');
    try {
      await apiClient.post('/mobile/devices/reject', { device_id: deviceId });
      await loadDevices();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to reject device');
    } finally {
      setActioningId('');
    }
  };

  const handleRevoke = async (e, deviceId) => {
    e.stopPropagation();
    if (!window.confirm('Revoke this mobile device? Staff will need approval again to log in.')) return;
    setActioningId(deviceId);
    setError('');
    try {
      await apiClient.post('/mobile/devices/revoke', { device_id: deviceId });
      await loadDevices();
    } catch (err) {
      setError(err?.response?.data?.error || 'Failed to revoke device');
    } finally {
      setActioningId('');
    }
  };

  const handleSaveStaffSettings = async (e) => {
    e.preventDefault();
    if (!selectedDevice?.user_id) return;
    setSavingSettings(true);
    setSettingsMsg('');
    setReportError('');
    try {
      const numericVal = Math.max(0, Number(discLimitVal) || 0);
      await apiClient.put(`/staff/${selectedDevice.user_id}/discount-settings`, {
        discount_limit_type: discLimitType,
        discount_limit_value: numericVal,
      });
      setSettingsMsg(
        discLimitType === 'PERCENT'
          ? `Saved! Max discount limit set to ${numericVal}%.`
          : `Saved! Max discount limit set to ${formatINR(numericVal)}.`
      );
      setSelectedDevice((prev) =>
        prev ? { ...prev, discount_limit_type: discLimitType, discount_limit_value: numericVal } : prev
      );
      await loadDevices();
    } catch (err) {
      setReportError(err?.response?.data?.error || 'Failed to save staff discount settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const pendingCount = devices.filter((d) => d.approval_status === 'PENDING').length;
  const activeCount = devices.filter((d) => d.is_active && d.approval_status !== 'PENDING').length;

  return (
    <>
      {/* First Popup: Circular Staff & Mobile Devices Grid */}
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-[#0F3D91]/10 text-[#0F3D91] flex items-center justify-center">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Mobile App Devices ({devices.length})
                </h2>
                <p className="text-xs text-slate-500">
                  {pendingCount > 0 ? `${pendingCount} pending approval • ` : ''}
                  {activeCount} active device{activeCount === 1 ? '' : 's'} — Click any staff circle to open Dashboard, Bills &amp; Settings
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <label className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(billAlertsEnabled)}
                  onChange={(e) => onToggleBillAlerts?.(e.target.checked)}
                  className="rounded border-slate-300 text-[#0F3D91] focus:ring-[#0F3D91]"
                />
                <span>Mobile Bill Popups</span>
              </label>
              <button
                type="button"
                onClick={loadDevices}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="p-5 overflow-y-auto flex-1 space-y-4">
            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}

            {devices.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center space-y-2">
                <Smartphone className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">No Mobile App Devices Paired Yet</p>
                <p className="text-xs text-slate-500">
                  Go to Settings → 8. Mobile App Pairing &amp; Sync, scan the QR on your phone, and log in to appear here for approval.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
                {devices.map((d) => {
                  const isPending = d.approval_status === 'PENDING';
                  const isRejected = d.approval_status === 'REJECTED';
                  const photoSrc = resolvePhotoUrl(d.profile_photo_url);
                  const initials = String(d.user_name || 'ST').slice(0, 2).toUpperCase();
                  return (
                    <div
                      key={d.id}
                      onClick={() => {
                        setSettingsOpen(false);
                        setSelectedDevice(d);
                      }}
                      className={`group rounded-2xl border p-4 flex flex-col items-center text-center cursor-pointer transition-all hover:shadow-md ${
                        isPending
                          ? 'border-amber-300 bg-amber-50/70 hover:bg-amber-50'
                          : d.is_active
                          ? 'border-slate-200 bg-white hover:border-[#0F3D91]/50 hover:bg-blue-50/20'
                          : 'border-slate-200 bg-slate-50/80 opacity-85 hover:opacity-100'
                      }`}
                    >
                      {/* Circular Staff Photo / Avatar */}
                      <div className="relative">
                        {photoSrc ? (
                          <img
                            src={photoSrc}
                            alt={d.user_name || 'Staff'}
                            className={`w-20 h-20 rounded-full object-cover border-3 ${
                              isPending
                                ? 'border-amber-400'
                                : d.is_active
                                ? 'border-emerald-500'
                                : 'border-slate-300'
                            }`}
                          />
                        ) : (
                          <div
                            className={`w-20 h-20 rounded-full flex items-center justify-center text-xl font-bold border-3 ${
                              isPending
                                ? 'bg-amber-100 text-amber-800 border-amber-400'
                                : d.is_active
                                ? 'bg-[#0F3D91]/10 text-[#0F3D91] border-emerald-500'
                                : 'bg-slate-200 text-slate-600 border-slate-300'
                            }`}
                          >
                            {initials}
                          </div>
                        )}
                        <span
                          className={`absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full px-2 py-0.5 text-[9px] font-bold whitespace-nowrap shadow-xs ${
                            isPending
                              ? 'bg-amber-500 text-white'
                              : isRejected
                              ? 'bg-rose-600 text-white'
                              : d.is_active
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-500 text-white'
                          }`}
                        >
                          {isPending
                            ? 'Pending'
                            : isRejected
                            ? 'Rejected'
                            : d.is_active
                            ? 'Active'
                            : 'Revoked'}
                        </span>
                      </div>

                      {/* Staff Name & Role Below Circle */}
                      <div className="mt-3 w-full">
                        <div className="text-sm font-bold text-slate-900 truncate">
                          {d.user_name || 'Staff User'}
                        </div>
                        <div className="mt-0.5 flex items-center justify-center gap-1">
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-[#0F3D91]">
                            {d.role_name || 'EMPLOYEE'}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 truncate mt-1" title={d.device_name}>
                          {d.device_name || 'CyclePro Mobile'}
                        </div>
                      </div>

                      {/* Quick Approve/Reject or Revoke Controls */}
                      <div className="mt-3 flex items-center justify-center gap-1.5 w-full">
                        {isPending ? (
                          <>
                            <button
                              type="button"
                              disabled={actioningId === d.id}
                              onClick={(e) => handleApprove(e, d.id)}
                              className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={actioningId === d.id}
                              onClick={(e) => handleReject(e, d.id)}
                              className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                            >
                              Reject
                            </button>
                          </>
                        ) : (
                          d.is_active && (
                            <button
                              type="button"
                              disabled={actioningId === d.id}
                              onClick={(e) => handleRevoke(e, d.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Revoke
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Second Popup: Staff Device Dashboard, Sales, Bills + Side Settings Panel */}
      {selectedDevice && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setSelectedDevice(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                {resolvePhotoUrl(selectedDevice.profile_photo_url) ? (
                  <img
                    src={resolvePhotoUrl(selectedDevice.profile_photo_url)}
                    alt={selectedDevice.user_name || 'Staff'}
                    className="w-10 h-10 rounded-full object-cover border border-slate-300"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-[#0F3D91]/10 text-[#0F3D91] font-bold text-xs flex items-center justify-center">
                    {String(selectedDevice.user_name || 'ST').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">
                      {selectedDevice.user_name || 'Staff'} — Mobile Dashboard &amp; Bills
                    </h3>
                    <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#0F3D91]">
                      {selectedDevice.role_name || 'EMPLOYEE'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    {selectedDevice.device_name} • {selectedDevice.user_phone || '—'} • Max Discount:{' '}
                    <span className="font-semibold text-slate-700">
                      {discLimitType === 'AMOUNT' ? formatINR(discLimitVal) : `${discLimitVal}%`}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                  {PERIODS.map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setPeriod(p.key)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                        period === p.key
                          ? 'bg-[#0F3D91] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    settingsOpen
                      ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                  }`}
                >
                  <Settings className="w-3.5 h-3.5" />
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setSelectedDevice(null);
                  }}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex flex-1 min-h-0 overflow-hidden">
              {/* Main Dashboard & Bills Area */}
              <div className="p-5 overflow-y-auto flex-1 space-y-5">
                {reportError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                    {reportError}
                  </div>
                )}

                {reportLoading && !report ? (
                  <div className="py-12 text-center text-sm text-slate-500">Loading staff dashboard &amp; bills...</div>
                ) : (
                  <>
                    {/* Mini Dashboard KPI Cards */}
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                          <span>Total Sales</span>
                          <IndianRupee className="w-4 h-4 text-[#0F3D91]" />
                        </div>
                        <p className="text-xl font-bold text-slate-900 mt-1">
                          {formatINR(report?.summary?.total_sales || 0)}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {report?.summary?.total_bills || 0} Bills Created
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                          <span>Cycles Sold</span>
                          <Bike className="w-4 h-4 text-emerald-600" />
                        </div>
                        <p className="text-xl font-bold text-emerald-700 mt-1">
                          {report?.summary?.cycles_sold_qty || 0} PCS
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">Bicycles &amp; E-Cycles</p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                          <span>Spare Parts Sold</span>
                          <Wrench className="w-4 h-4 text-indigo-600" />
                        </div>
                        <p className="text-xl font-bold text-indigo-700 mt-1">
                          {report?.summary?.spare_parts_sold_qty || 0} Qty
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">Counter &amp; Mobile</p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                          <span>Collected</span>
                          <Receipt className="w-4 h-4 text-teal-600" />
                        </div>
                        <p className="text-xl font-bold text-slate-900 mt-1">
                          {formatINR(report?.summary?.total_collected || 0)}
                        </p>
                        <p className="text-[10px] text-slate-500 mt-0.5">
                          Cash {formatINR(report?.summary?.cash_collected || 0)} • UPI {formatINR(report?.summary?.upi_collected || 0)}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                        <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                          <span>Due (Udhar)</span>
                          <IndianRupee className="w-4 h-4 text-rose-600" />
                        </div>
                        <p className="text-xl font-bold text-rose-700 mt-1">
                          {formatINR(report?.summary?.total_due || 0)}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">Pending balance</p>
                      </div>
                    </div>

                    {/* Staff Bills List */}
                    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                          Bills Created by {selectedDevice.user_name || 'Staff'} ({(report?.bills || []).length})
                        </h4>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                            <tr>
                              <th className="px-3 py-2.5">Invoice No</th>
                              <th className="px-3 py-2.5">Date</th>
                              <th className="px-3 py-2.5">Customer</th>
                              <th className="px-3 py-2.5">Cycles / Spares</th>
                              <th className="px-3 py-2.5 text-right">Total</th>
                              <th className="px-3 py-2.5 text-right">Paid</th>
                              <th className="px-3 py-2.5 text-right">Due</th>
                              <th className="px-3 py-2.5">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {(report?.bills || []).length === 0 ? (
                              <tr>
                                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                                  No bills created by this staff member in the selected period.
                                </td>
                              </tr>
                            ) : (
                              report.bills.map((b) => (
                                <tr key={b.id} className="hover:bg-slate-50">
                                  <td className="px-3 py-2.5 font-mono font-bold text-[#0F3D91]">
                                    {b.invoice_no}
                                  </td>
                                  <td className="px-3 py-2.5 text-slate-600">
                                    {b.invoice_date ? new Date(b.invoice_date).toLocaleDateString('en-IN') : '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-slate-800">
                                    <div className="font-medium">{b.customer_name}</div>
                                    {b.customer_phone && (
                                      <div className="text-[10px] text-slate-500">{b.customer_phone}</div>
                                    )}
                                  </td>
                                  <td className="px-3 py-2.5 text-slate-700">
                                    {b.cycles_qty > 0 && (
                                      <span className="inline-block mr-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                        {b.cycles_qty} Cycle
                                      </span>
                                    )}
                                    {b.spare_parts_qty > 0 && (
                                      <span className="inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                                        {b.spare_parts_qty} Spare
                                      </span>
                                    )}
                                    {b.cycles_qty === 0 && b.spare_parts_qty === 0 && '—'}
                                  </td>
                                  <td className="px-3 py-2.5 text-right font-semibold text-slate-900">
                                    {formatINR(b.grand_total)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-emerald-700 font-medium">
                                    {formatINR(b.paid_amount)}
                                  </td>
                                  <td className="px-3 py-2.5 text-right text-rose-700 font-medium">
                                    {formatINR(b.balance_amount)}
                                  </td>
                                  <td className="px-3 py-2.5">
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                        b.payment_status === 'PAID'
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : b.payment_status === 'PARTIAL'
                                          ? 'bg-amber-50 text-amber-800'
                                          : 'bg-rose-50 text-rose-700'
                                      }`}
                                    >
                                      {b.payment_status || 'PAID'}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Side Staff Discount Settings Panel */}
              {settingsOpen && (
                <aside className="w-80 shrink-0 border-l border-slate-200 bg-slate-50 p-5 overflow-y-auto space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Staff Discount Settings</h4>
                      <p className="text-[11px] text-slate-500">
                        Control how much discount {selectedDevice.user_name || 'this staff'} can give on POS &amp; Mobile App.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleSaveStaffSettings} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Discount Mode
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setDiscLimitType('PERCENT')}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                            discLimitType === 'PERCENT'
                              ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Percentage (%)
                        </button>
                        <button
                          type="button"
                          onClick={() => setDiscLimitType('AMOUNT')}
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold cursor-pointer ${
                            discLimitType === 'AMOUNT'
                              ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                          }`}
                        >
                          Money (₹)
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {discLimitType === 'PERCENT'
                          ? 'Maximum Discount Allowed (%)'
                          : 'Maximum Discount Allowed (₹)'}
                      </label>
                      <input
                        type="number"
                        min="0"
                        max={discLimitType === 'PERCENT' ? 100 : undefined}
                        step={discLimitType === 'PERCENT' ? '0.5' : '1'}
                        required
                        value={discLimitVal}
                        onChange={(e) => setDiscLimitVal(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                      />
                      <p className="text-[11px] text-slate-500 mt-1">
                        {discLimitType === 'PERCENT'
                          ? 'Bills exceeding this % will be blocked for this staff member.'
                          : 'Bills with total discount exceeding this ₹ amount will be blocked.'}
                      </p>
                    </div>

                    {settingsMsg && (
                      <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                        {settingsMsg}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={savingSettings}
                      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3174] disabled:opacity-50 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingSettings ? 'Saving...' : 'Save Discount Settings'}
                    </button>
                  </form>
                </aside>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
