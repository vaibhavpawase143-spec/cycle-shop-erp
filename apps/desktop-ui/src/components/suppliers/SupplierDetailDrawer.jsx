import { useEffect, useState } from 'react';
import {
  Bike,
  Building2,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Landmark,
  Plus,
  Printer,
  Receipt,
  Search,
  Tags,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function SupplierDetailDrawer({
  open,
  onClose,
  supplierId,
  companies = [],
  brands = [],
  onAddBranch,
  onEditSupplier,
  onChanged,
}) {
  const [tab, setTab] = useState('profile'); // 'profile' | 'brands' | 'rates' | 'frames' | 'ledger'
  const [loading, setLoading] = useState(true);
  const [supplier, setSupplier] = useState(null);
  const [revealSensitive, setRevealSensitive] = useState(false);

  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [selectedBrandId, setSelectedBrandId] = useState('');

  const [rateData, setRateData] = useState({ rate_history: [], model_summary: [] });
  const [frameQuery, setFrameQuery] = useState('');
  const [frameData, setFrameData] = useState({ frames: [], status_counts: {} });

  const [stmtFrom, setStmtFrom] = useState('');
  const [stmtTo, setStmtTo] = useState('');
  const [statement, setStatement] = useState(null);
  const [ledgerData, setLedgerData] = useState(null);
  const [ledgerFilter, setLedgerFilter] = useState('ALL');
  const [docPreview, setDocPreview] = useState(null);

  async function loadProfile() {
    if (!supplierId) return;
    setLoading(true);
    try {
      const { data } = await apiClient.get(`/suppliers/${supplierId}`);
      setSupplier(data.supplier);
    } catch (_err) {
      setSupplier(null);
    } finally {
      setLoading(false);
    }
  }

  async function loadRates() {
    if (!supplierId) return;
    try {
      const { data } = await apiClient.get(`/suppliers/${supplierId}/rate-history`);
      setRateData(data);
    } catch (_err) {
      setRateData({ rate_history: [], model_summary: [] });
    }
  }

  async function loadFrames(q = '') {
    if (!supplierId) return;
    try {
      const { data } = await apiClient.get(`/suppliers/${supplierId}/frames`, {
        params: q ? { q } : undefined,
      });
      setFrameData(data);
    } catch (_err) {
      setFrameData({ frames: [], status_counts: {} });
    }
  }

  async function loadStatement() {
    if (!supplierId) return;
    try {
      const [stmtRes, ledRes] = await Promise.all([
        apiClient.get(`/suppliers/${supplierId}/statement`, {
          params: stmtFrom && stmtTo ? { from: stmtFrom, to: stmtTo } : undefined,
        }),
        apiClient.get(`/suppliers/${supplierId}/ledger`).catch(() => ({ data: null })),
      ]);
      setStatement(stmtRes.data);
      setLedgerData(ledRes.data);
    } catch (_err) {
      setStatement(null);
      setLedgerData(null);
    }
  }

  async function openDocPreview(docId, title) {
    if (!docId) return;
    try {
      const res = await apiClient.get(`/suppliers/docs/${docId}`, { responseType: 'blob' });
      const mimeType = res.headers['content-type'] || res.data?.type || 'application/octet-stream';
      const url = URL.createObjectURL(res.data);
      setDocPreview({ url, mimeType, title });
    } catch {
      alert('Failed to open attached document');
    }
  }

  useEffect(() => {
    if (!open || !supplierId) return;
    setTab('profile');
    setRevealSensitive(false);
    setFrameQuery('');
    loadProfile();
  }, [open, supplierId]);

  useEffect(() => {
    if (!open || !supplierId) return;
    if (tab === 'rates') loadRates();
    if (tab === 'frames') loadFrames(frameQuery);
    if (tab === 'ledger') loadStatement();
  }, [tab, open, supplierId]);

  useEffect(() => {
    if (!open || tab !== 'brands') return;
    const activeComp = companies.find((c) => c.is_active !== false);
    setSelectedCompanyId(activeComp?.id || '');
    const activeBr = brands.find((b) => b.company_id === activeComp?.id && b.is_active !== false);
    setSelectedBrandId(activeBr?.id || '');
  }, [open, tab, companies, brands]);

  if (!open) return null;

  async function handleAddBrand() {
    if (!selectedBrandId) return;
    try {
      await apiClient.post(`/suppliers/${supplierId}/brands`, {
        company_id: selectedCompanyId,
        brand_id: selectedBrandId,
      });
      await loadProfile();
      onChanged?.();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to map brand');
    }
  }

  async function handleRemoveBrand(mapId) {
    try {
      await apiClient.delete(`/suppliers/${supplierId}/brands/${mapId}`);
      await loadProfile();
      onChanged?.();
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to remove brand');
    }
  }

  function handleExportStatementCsv() {
    if (!statement) return;
    const rows = [
      ['Date', 'Type', 'Reference', 'Debit (Paid/Return)', 'Credit (Purchase)', 'Running Balance', 'Type'],
      ...(statement.ledger || []).map((l) => [
        formatIndianDate(l.date),
        l.type,
        l.reference || '',
        l.debit,
        l.credit,
        l.running_balance,
        l.running_type,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(supplier?.supplier_name || 'supplier').replace(/\s+/g, '_')}_statement.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const companyBrands = brands.filter(
    (b) => b.company_id === selectedCompanyId && b.is_active !== false
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-4xl bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              {supplier?.supplier_name || 'Supplier 360° Profile'}
            </h3>
            <p className="text-xs text-slate-500">
              {supplier?.supplier_type} {supplier?.branch_name ? `• ${supplier.branch_name}` : ''} &bull;{' '}
              {supplier?.state} {supplier?.gstin ? `• GSTIN: ${supplier.gstin}` : ''}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {supplier && (
              <>
                <button
                  type="button"
                  onClick={() => onAddBranch(supplier)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-2.5 py-1.5 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
                >
                  <GitBranch className="w-3.5 h-3.5" />
                  + Add State Branch
                </button>
                <button
                  type="button"
                  onClick={() => onEditSupplier(supplier)}
                  className="rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  Edit
                </button>
              </>
            )}
            <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-slate-100 text-slate-500 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 5 Tabs */}
        <div className="px-6 pt-3 flex flex-wrap gap-4 border-b border-slate-200 text-xs font-semibold">
          {[
            { id: 'profile', label: 'Profile & Bank', icon: Building2 },
            { id: 'brands', label: 'Companies & Brands', icon: Tags },
            { id: 'rates', label: 'Purchase Rate History', icon: TrendingUp },
            { id: 'frames', label: 'Frame-to-Supplier', icon: Bike },
            { id: 'ledger', label: 'Outstanding & Ledger', icon: FileSpreadsheet },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`pb-2.5 inline-flex items-center gap-1.5 border-b-2 cursor-pointer ${
                  tab === t.id
                    ? 'border-[#0F3D91] text-[#0F3D91]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-6 text-xs space-y-5">
          {loading ? (
            <p className="text-slate-500 text-center py-10">Loading supplier 360° details...</p>
          ) : !supplier ? (
            <p className="text-red-600 text-center py-10">Supplier not found.</p>
          ) : (
            <>
              {/* Tab 1: Profile & Bank Details */}
              {tab === 'profile' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px]">Tax &amp; Contact Information</h4>
                      <div className="grid grid-cols-2 gap-y-1.5">
                        <span className="text-slate-500">Contact Person:</span>
                        <span className="font-semibold text-slate-900">{supplier.contact_person || '—'}</span>
                        <span className="text-slate-500">Mobile / WhatsApp:</span>
                        <span className="font-semibold text-slate-900">
                          {supplier.mobile || '—'} {supplier.whatsapp ? ` / WA: ${supplier.whatsapp}` : ''}
                        </span>
                        <span className="text-slate-500">Email:</span>
                        <span className="font-semibold text-slate-900">{supplier.email || '—'}</span>
                        <span className="text-slate-500">GSTIN:</span>
                        <span className="font-mono font-semibold text-slate-900">{supplier.gstin || 'Unregistered'}</span>
                        <span className="text-slate-500">PAN:</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {revealSensitive && !supplier.sensitive_restricted
                            ? supplier.pan || '—'
                            : supplier.pan_masked || '—'}
                        </span>
                        <span className="text-slate-500">MSME Udyam:</span>
                        <span className="font-mono font-semibold text-slate-900">{supplier.msme_udyam_no || '—'}</span>
                        <span className="text-slate-500">Address:</span>
                        <span className="text-slate-800">
                          {supplier.address || '—'} {supplier.pincode ? `- ${supplier.pincode}` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                          <Landmark className="w-3.5 h-3.5 text-[#0F3D91]" />
                          Bank &amp; Settlement Details
                        </h4>
                        {!supplier.sensitive_restricted && (
                          <button
                            type="button"
                            onClick={() => setRevealSensitive((r) => !r)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F3D91] cursor-pointer"
                          >
                            {revealSensitive ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            {revealSensitive ? 'Mask' : 'Reveal'}
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-y-1.5">
                        <span className="text-slate-500">Bank Name:</span>
                        <span className="font-semibold text-slate-900">{supplier.bank_details_masked?.bank_name || '—'}</span>
                        <span className="text-slate-500">Account Holder:</span>
                        <span className="font-semibold text-slate-900">{supplier.bank_details_masked?.account_holder || '—'}</span>
                        <span className="text-slate-500">Account Number:</span>
                        <span className="font-mono font-semibold text-slate-900">
                          {revealSensitive && !supplier.sensitive_restricted
                            ? supplier.bank_details_json?.account_no || '—'
                            : supplier.bank_details_masked?.account_no_masked || '—'}
                        </span>
                        <span className="text-slate-500">IFSC Code:</span>
                        <span className="font-mono font-semibold text-slate-900">{supplier.bank_details_masked?.ifsc_code || '—'}</span>
                        <span className="text-slate-500">UPI ID:</span>
                        <span className="font-semibold text-slate-900">{supplier.bank_details_masked?.upi_id || '—'}</span>
                        <span className="text-slate-500">Credit Terms:</span>
                        <span className="font-semibold text-slate-900">{supplier.credit_days || 0} Day(s)</span>
                        <span className="text-slate-500">Current Balance:</span>
                        <span
                          className={`font-bold ${
                            supplier.current_balance_type === 'ADVANCE' ? 'text-emerald-700' : 'text-amber-800'
                          }`}
                        >
                          {formatINR(supplier.current_outstanding)} ({supplier.current_balance_type})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Multi-State Branches */}
                  <div className="rounded-xl border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
                        <GitBranch className="w-3.5 h-3.5 text-[#0F3D91]" />
                        State Branches &amp; Linked Depots ({supplier.branches?.length || 1})
                      </h4>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {(supplier.branches || []).map((b) => (
                        <div
                          key={b.id}
                          className={`rounded-lg border p-3 ${
                            b.id === supplier.id ? 'border-[#0F3D91] bg-blue-50/40' : 'border-slate-200'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <p className="font-bold text-slate-900">{b.branch_name || b.state}</p>
                            <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                              {b.state} ({b.state_code || '--'})
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-slate-600 mt-1">
                            GSTIN: {b.gstin || 'N/A'}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Tab 2: Mapped Companies & Brands */}
              {tab === 'brands' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <div className="sm:col-span-5">
                      <label className="block font-semibold text-slate-700 mb-1">Company</label>
                      <select
                        value={selectedCompanyId}
                        onChange={(e) => {
                          const cId = e.target.value;
                          setSelectedCompanyId(cId);
                          const firstBr = brands.find((b) => b.company_id === cId && b.is_active !== false);
                          setSelectedBrandId(firstBr?.id || '');
                        }}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                      >
                        <option value="">Select Company</option>
                        {companies.filter((c) => c.is_active !== false).map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-5">
                      <label className="block font-semibold text-slate-700 mb-1">Brand</label>
                      <select
                        value={selectedBrandId}
                        onChange={(e) => setSelectedBrandId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
                      >
                        <option value="">Select Brand</option>
                        {companyBrands.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <button
                        type="button"
                        onClick={handleAddBrand}
                        disabled={!selectedBrandId}
                        className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-2 font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add
                      </button>
                    </div>
                  </div>

                  {(supplier.mapped_brands || []).length === 0 ? (
                    <p className="text-slate-500 text-center py-8 border border-dashed border-slate-200 rounded-xl">
                      No brands mapped to this supplier yet.
                    </p>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <tr>
                            <th className="py-2.5 px-3">Company</th>
                            <th className="py-2.5 px-3">Brand</th>
                            <th className="py-2.5 px-3 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {supplier.mapped_brands.map((m) => (
                            <tr key={m.map_id}>
                              <td className="py-2.5 px-3 font-medium text-slate-800">{m.company_name}</td>
                              <td className="py-2.5 px-3 font-semibold text-[#0F3D91]">{m.brand_name}</td>
                              <td className="py-2.5 px-3 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBrand(m.map_id)}
                                  className="p-1 rounded text-slate-400 hover:text-red-600 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Purchase Rate History */}
              {tab === 'rates' && (
                <div className="space-y-4">
                  {(rateData.model_summary || []).length === 0 ? (
                    <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-slate-500">
                      No purchase invoices recorded for this supplier yet. Rate trends will populate automatically from Module 6 Purchases.
                    </div>
                  ) : (
                    <>
                      <div className="border border-slate-200 rounded-xl overflow-hidden">
                        <table className="w-full text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                            <tr>
                              <th className="py-2 px-3">Model / SKU</th>
                              <th className="py-2 px-3 text-right">Total Qty</th>
                              <th className="py-2 px-3 text-right">Min Rate</th>
                              <th className="py-2 px-3 text-right">Max Rate</th>
                              <th className="py-2 px-3 text-right">Latest Rate</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rateData.model_summary.map((ms) => (
                              <tr key={ms.variant_id}>
                                <td className="py-2 px-3">
                                  <p className="font-semibold text-slate-900">{ms.model_name}</p>
                                  <p className="text-[11px] text-slate-500">{ms.brand_name} &bull; {ms.sku}</p>
                                </td>
                                <td className="py-2 px-3 text-right font-semibold">{ms.total_qty} PCS</td>
                                <td className="py-2 px-3 text-right">{ms.min_price !== null ? formatINR(ms.min_price) : 'Masked'}</td>
                                <td className="py-2 px-3 text-right">{ms.max_price !== null ? formatINR(ms.max_price) : 'Masked'}</td>
                                <td className="py-2 px-3 text-right font-bold text-[#0F3D91]">
                                  {ms.latest_price !== null ? formatINR(ms.latest_price) : 'Masked'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      <div className="border border-slate-200 rounded-xl overflow-hidden">
                        <table className="w-full text-left">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                            <tr>
                              <th className="py-2 px-3">Date</th>
                              <th className="py-2 px-3">Invoice #</th>
                              <th className="py-2 px-3">Model</th>
                              <th className="py-2 px-3 text-right">Qty</th>
                              <th className="py-2 px-3 text-right">Unit Rate</th>
                              <th className="py-2 px-3 text-right">GST %</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {rateData.rate_history.map((rh, i) => (
                              <tr key={`${rh.purchase_id}-${rh.variant_id}-${i}`}>
                                <td className="py-2 px-3">{formatIndianDate(rh.purchase_date)}</td>
                                <td className="py-2 px-3 font-mono">{rh.invoice_number}</td>
                                <td className="py-2 px-3 font-medium">{rh.model_name} ({rh.sku})</td>
                                <td className="py-2 px-3 text-right">{rh.quantity}</td>
                                <td className="py-2 px-3 text-right font-semibold">
                                  {rh.unit_price !== null ? formatINR(rh.unit_price) : 'Masked'}
                                </td>
                                <td className="py-2 px-3 text-right">{rh.gst_rate}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Tab 4: Frame-to-Supplier Tracker */}
              {tab === 'frames' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[220px]">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        value={frameQuery}
                        onChange={(e) => {
                          setFrameQuery(e.target.value);
                          loadFrames(e.target.value);
                        }}
                        placeholder="Search Frame No, Battery No, Motor No, or Purchase Invoice..."
                        className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 text-xs"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                      <span className="rounded bg-emerald-50 text-emerald-700 px-2 py-1">
                        Available: {frameData.status_counts?.AVAILABLE || 0}
                      </span>
                      <span className="rounded bg-blue-50 text-[#0F3D91] px-2 py-1">
                        Sold: {frameData.status_counts?.SOLD || 0}
                      </span>
                      <span className="rounded bg-amber-50 text-amber-800 px-2 py-1">
                        Returned/Damaged: {(frameData.status_counts?.RETURNED || 0) + (frameData.status_counts?.DAMAGED || 0)}
                      </span>
                    </div>
                  </div>

                  {(frameData.frames || []).length === 0 ? (
                    <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-slate-500">
                      No frame-tracked cycle units linked to purchases from this supplier yet.
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <tr>
                            <th className="py-2 px-3">Frame No.</th>
                            <th className="py-2 px-3">Model &amp; Variant</th>
                            <th className="py-2 px-3">Purchase Invoice</th>
                            <th className="py-2 px-3">Status</th>
                            <th className="py-2 px-3 text-right">Selling Price</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {frameData.frames.map((f) => (
                            <tr key={f.id}>
                              <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                                {f.frame_number}
                                {f.battery_no && (
                                  <p className="text-[10px] text-slate-500 font-normal">Bat: {f.battery_no}</p>
                                )}
                              </td>
                              <td className="py-2 px-3">
                                <p className="font-medium text-slate-800">{f.model_name}</p>
                                <p className="text-[11px] text-slate-500">{f.sku} {f.color ? `• ${f.color}` : ''}</p>
                              </td>
                              <td className="py-2 px-3">
                                <p className="font-mono">{f.invoice_number || '—'}</p>
                                <p className="text-[11px] text-slate-500">{formatIndianDate(f.purchase_date)}</p>
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    f.status === 'AVAILABLE'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : f.status === 'SOLD'
                                      ? 'bg-blue-50 text-[#0F3D91]'
                                      : 'bg-red-50 text-red-700'
                                  }`}
                                >
                                  {f.status}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-right font-semibold">
                                {formatINR(f.selling_price || f.mrp)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 5: Outstanding & Ledger Statement */}
              {tab === 'ledger' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <input
                        type="date"
                        value={stmtFrom}
                        onChange={(e) => setStmtFrom(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <span className="text-slate-400">to</span>
                      <input
                        type="date"
                        value={stmtTo}
                        onChange={(e) => setStmtTo(e.target.value)}
                        className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={loadStatement}
                        className="rounded-lg bg-slate-100 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        Apply
                      </button>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExportStatementCsv}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" /> Export CSV
                      </button>
                      <button
                        type="button"
                        onClick={() => window.print()}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" /> Print
                      </button>
                    </div>
                  </div>

                  {statement?.summary && (
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                      <div className="rounded-xl border border-slate-200 p-3">
                        <p className="text-[11px] text-slate-500">Opening ({statement.summary.opening_type})</p>
                        <p className="text-sm font-bold text-slate-900">{formatINR(statement.summary.opening_balance)}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 p-3">
                        <p className="text-[11px] text-slate-500">Purchases (+)</p>
                        <p className="text-sm font-bold text-slate-900">{formatINR(statement.summary.total_purchases)}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 p-3">
                        <p className="text-[11px] text-slate-500">Payments (-)</p>
                        <p className="text-sm font-bold text-emerald-700">{formatINR(statement.summary.total_payments)}</p>
                      </div>
                      <div className="rounded-xl border border-slate-200 p-3">
                        <p className="text-[11px] text-slate-500">Returns (-)</p>
                        <p className="text-sm font-bold text-slate-900">{formatINR(statement.summary.total_returns)}</p>
                      </div>
                      <div className="rounded-xl border border-[#0F3D91]/30 bg-blue-50/40 p-3">
                        <p className="text-[11px] text-[#0F3D91] font-semibold">
                          Closing ({statement.summary.closing_type})
                        </p>
                        <p className="text-sm font-bold text-[#0F3D91]">{formatINR(statement.summary.closing_balance)}</p>
                      </div>
                    </div>
                  )}

                  {(ledgerData?.history || []).length > 0 && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {[
                            { id: 'ALL', label: 'All' },
                            { id: 'UNPAID', label: 'Unpaid' },
                            { id: 'PARTIAL', label: 'Partial' },
                            { id: 'PAID', label: 'Paid' },
                            { id: 'MISSING_PHOTO', label: 'Missing Photo' },
                          ].map((pill) => (
                            <button
                              key={pill.id}
                              type="button"
                              onClick={() => setLedgerFilter(pill.id)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border cursor-pointer ${
                                ledgerFilter === pill.id
                                  ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {pill.label}
                            </button>
                          ))}
                        </div>
                        {ledgerData?.overdue_count > 0 && (
                          <span className="rounded-full bg-rose-100 border border-rose-200 px-2.5 py-0.5 text-[11px] font-bold text-rose-700">
                            {ledgerData.overdue_count} Overdue Bill(s)
                          </span>
                        )}
                      </div>
                      <div className="border border-slate-200 rounded-xl overflow-hidden">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                            <tr>
                              <th className="py-2 px-3">Date</th>
                              <th className="py-2 px-3">Ref / Mode</th>
                              <th className="py-2 px-3">Due / CD</th>
                              <th className="py-2 px-3 text-right">Billed (+)</th>
                              <th className="py-2 px-3 text-right">Paid (-)</th>
                              <th className="py-2 px-3 text-right">Balance</th>
                              <th className="py-2 px-3 text-center">Docs</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {ledgerData.history
                              .filter((h) => {
                                if (ledgerFilter === 'ALL') return true;
                                if (ledgerFilter === 'MISSING_PHOTO') {
                                  return h.entry_type !== 'OPENING_BALANCE' && h.missing_photo;
                                }
                                return h.entry_type === 'PURCHASE' && h.payment_status === ledgerFilter;
                              })
                              .map((h) => (
                                <tr key={`${h.entry_type}-${h.id}`}>
                                  <td className="py-2 px-3">{h.date ? formatIndianDate(h.date) : '—'}</td>
                                  <td className="py-2 px-3">
                                    <span className="font-mono font-semibold">{h.reference_no}</span>
                                    {h.rrn_utr_no && (
                                      <span className="block text-[10px] text-slate-500">UTR: {h.rrn_utr_no}</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3">
                                    {h.entry_type === 'PURCHASE' ? (
                                      <div className="flex flex-wrap gap-1">
                                        {h.payment_status && (
                                          <span
                                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                              h.payment_status === 'PAID'
                                                ? 'bg-emerald-100 text-emerald-700'
                                                : h.payment_status === 'PARTIAL'
                                                ? 'bg-amber-100 text-amber-800'
                                                : 'bg-rose-100 text-rose-700'
                                            }`}
                                          >
                                            {h.payment_status}
                                          </span>
                                        )}
                                        {h.cd_slab_note && (
                                          <span className="rounded bg-blue-50 text-[#0F3D91] px-1.5 py-0.5 text-[10px] font-semibold">
                                            CD: {h.cd_slab_note}
                                          </span>
                                        )}
                                      </div>
                                    ) : (
                                      <span className="text-slate-400">{h.payment_mode}</span>
                                    )}
                                  </td>
                                  <td className="py-2 px-3 text-right">{h.billed_amount > 0 ? formatINR(h.billed_amount) : '—'}</td>
                                  <td className="py-2 px-3 text-right text-emerald-700">
                                    {h.paid_amount > 0 ? formatINR(h.paid_amount) : '—'}
                                  </td>
                                  <td className="py-2 px-3 text-right font-bold">{formatINR(h.running_balance)}</td>
                                  <td className="py-2 px-3 text-center">
                                    {h.bill_doc_id && (
                                      <button
                                        type="button"
                                        onClick={() => openDocPreview(h.bill_doc_id, `Bill ${h.reference_no}`)}
                                        title="View Supplier Bill"
                                        className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                                      >
                                        <FileText className="w-3 h-3" /> Bill
                                      </button>
                                    )}
                                    {h.receipt_doc_id && (
                                      <button
                                        type="button"
                                        onClick={() => openDocPreview(h.receipt_doc_id, `Receipt ${h.reference_no}`)}
                                        title="View Payment Receipt"
                                        className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                      >
                                        <Receipt className="w-3 h-3" /> Receipt
                                      </button>
                                    )}
                                    {!h.bill_doc_id && !h.receipt_doc_id && h.entry_type !== 'OPENING_BALANCE' && (
                                      <span className="text-[10px] text-amber-600 font-medium">No Photo</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {(statement?.ledger || []).length === 0 ? (
                    <div className="border border-dashed border-slate-200 rounded-xl p-8 text-center text-slate-500">
                      No purchases or payment entries in this period. Showing Opening Balance.
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <table className="w-full text-left">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                          <tr>
                            <th className="py-2 px-3">Date</th>
                            <th className="py-2 px-3">Entry Type</th>
                            <th className="py-2 px-3">Reference</th>
                            <th className="py-2 px-3 text-right">Debit (-)</th>
                            <th className="py-2 px-3 text-right">Credit (+)</th>
                            <th className="py-2 px-3 text-right">Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {statement.ledger.map((row) => (
                            <tr key={`${row.type}-${row.id}`}>
                              <td className="py-2 px-3">{formatIndianDate(row.date)}</td>
                              <td className="py-2 px-3 font-semibold">{row.type}</td>
                              <td className="py-2 px-3 font-mono">{row.reference || '—'}</td>
                              <td className="py-2 px-3 text-right text-emerald-700">
                                {row.debit > 0 ? formatINR(row.debit) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right text-slate-900">
                                {row.credit > 0 ? formatINR(row.credit) : '—'}
                              </td>
                              <td className="py-2 px-3 text-right font-bold">
                                {formatINR(row.running_balance)} {row.running_type === 'ADVANCE' ? 'Adv' : 'Dr'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {docPreview && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 bg-slate-50">
              <h4 className="text-sm font-bold text-slate-900">{docPreview.title}</h4>
              <div className="flex items-center gap-2">
                <a
                  href={docPreview.url}
                  download={docPreview.title}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </a>
                <button
                  type="button"
                  onClick={() => {
                    URL.revokeObjectURL(docPreview.url);
                    setDocPreview(null);
                  }}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 bg-slate-100 flex items-center justify-center">
              {String(docPreview.mimeType || '').includes('pdf') ? (
                <iframe src={docPreview.url} title={docPreview.title} className="w-full h-[72vh] rounded-lg bg-white" />
              ) : (
                <img src={docPreview.url} alt={docPreview.title} className="max-h-[75vh] max-w-full rounded-lg shadow" />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
