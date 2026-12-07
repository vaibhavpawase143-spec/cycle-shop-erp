import { useEffect, useState } from 'react';
import {
  Building2,
  Plus,
  X,
  CheckCircle2,
  AlertCircle,
  Link2,
  Unlink,
  FileText,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';

const INDIAN_STATES = [
  'Andhra Pradesh',
  'Assam',
  'Bihar',
  'Chhattisgarh',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Madhya Pradesh',
  'Maharashtra',
  'Odisha',
  'Punjab',
  'Rajasthan',
  'Tamil Nadu',
  'Telangana',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

function FirmManagementContent({ activeFirm, reloadProfile }) {
  const [activeTab, setActiveTab] = useState('all');
  const [firmsData, setFirmsData] = useState({
    active_firm_id: '',
    firms: [],
    owner_firms: [],
  });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Drawer state for + Add New Firm
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newFirm, setNewFirm] = useState({
    legal_name: '',
    trade_name: '',
    gst_registration_type: 'REGULAR',
    gstin: '',
    pan: '',
    msme_udyam_no: '',
    state: 'Maharashtra',
    address: '',
    invoice_prefix_retail: 'RET-',
    invoice_prefix_wholesale: 'WHL-',
    purchase_prefix: 'PUR-',
    is_default: false,
  });

  // Tab 3 state
  const [configFirmId, setConfigFirmId] = useState('');
  const [configForm, setConfigForm] = useState({
    invoice_prefix_retail: 'RET-',
    invoice_prefix_wholesale: 'WHL-',
    purchase_prefix: 'PUR-',
    bank_name: '',
    account_no: '',
    ifsc_code: '',
    upi_id: '',
    jurisdiction_city: '',
    pan: '',
    msme_udyam_no: '',
    stamp_url: '',
  });
  const [savingConfig, setSavingConfig] = useState(false);

  async function fetchFirms(preferredFirmId) {
    try {
      const { data } = await apiClient.get('/firms');
      setFirmsData(data);
      const targetId = preferredFirmId || activeFirm?.id || configFirmId || data.firms[0]?.id || '';
      setConfigFirmId(targetId);
      const targetFirm = data.firms.find((f) => f.id === targetId) || data.firms[0];
      if (targetFirm) {
        syncConfigForm(targetFirm);
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || 'Failed to load firms',
      });
    } finally {
      setLoading(false);
    }
  }

  function syncConfigForm(firm) {
    setConfigForm({
      invoice_prefix_retail: firm.invoice_prefix_retail || 'RET-',
      invoice_prefix_wholesale: firm.invoice_prefix_wholesale || 'WHL-',
      purchase_prefix: firm.purchase_prefix || 'PUR-',
      bank_name: firm.bank_name || '',
      account_no: firm.account_no || '',
      ifsc_code: firm.ifsc_code || '',
      upi_id: firm.upi_id || '',
      jurisdiction_city: firm.jurisdiction_city || '',
      pan: firm.pan || '',
      msme_udyam_no: firm.msme_udyam_no || '',
      stamp_url: firm.stamp_url || '',
    });
  }

  useEffect(() => {
    fetchFirms(activeFirm?.id);
  }, [activeFirm?.id]);

  function handleSelectConfigFirm(id) {
    setConfigFirmId(id);
    const f = firmsData.firms.find((item) => item.id === id);
    if (f) syncConfigForm(f);
  }

  async function handleCreateFirm(e) {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    setCreating(true);
    try {
      await apiClient.post('/firms', newFirm);
      setDrawerOpen(false);
      setNewFirm({
        legal_name: '',
        trade_name: '',
        gst_registration_type: 'REGULAR',
        gstin: '',
        pan: '',
        msme_udyam_no: '',
        state: 'Maharashtra',
        address: '',
        invoice_prefix_retail: 'RET-',
        invoice_prefix_wholesale: 'WHL-',
        purchase_prefix: 'PUR-',
        is_default: false,
      });
      await fetchFirms();
      await reloadProfile();
      setFeedback({ type: 'success', text: 'New firm created and mapped to active shop.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || 'Failed to create firm',
      });
    } finally {
      setCreating(false);
    }
  }

  async function handleMapFirm(firmId) {
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.post('/firms/map', { firm_id: firmId });
      await fetchFirms();
      await reloadProfile();
      setFeedback({ type: 'success', text: 'Firm linked to current shop.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || 'Failed to link firm',
      });
    }
  }

  async function handleUnmapFirm(firmId) {
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.delete(`/firms/map/${firmId}`);
      await fetchFirms();
      await reloadProfile();
      setFeedback({ type: 'success', text: 'Firm unlinked from current shop.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || 'Failed to unlink firm',
      });
    }
  }

  async function handleSaveConfig(e) {
    e.preventDefault();
    if (!configFirmId) return;
    setFeedback({ type: '', text: '' });
    setSavingConfig(true);
    try {
      await apiClient.put(`/firms/${configFirmId}`, configForm);
      await fetchFirms();
      await reloadProfile();
      setFeedback({
        type: 'success',
        text: 'Invoice prefixes and bank details updated.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || 'Failed to update firm details',
      });
    } finally {
      setSavingConfig(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Firm Management</h2>
          <p className="text-sm text-slate-500">
            Manage legal entities, GST registrations, shop-firm mappings, and invoice series.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Add New Firm
        </button>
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

      {/* 3 Horizontal Tabs */}
      <div className="border-b border-slate-200 flex gap-6">
        {[
          { id: 'all', label: 'All Firms' },
          { id: 'mapping', label: 'Shop-Firm Mapping' },
          { id: 'billing', label: 'Invoice Series & Bank Details' },
        ].map((tab) => (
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
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="text-sm text-slate-500 py-8">Loading firms...</div>
      ) : (
        <>
          {/* TAB 1: All Firms */}
          {activeTab === 'all' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {firmsData.firms.map((firm) => {
                const isActive = firm.id === (activeFirm?.id || firmsData.active_firm_id);
                return (
                  <div
                    key={firm.id}
                    className={`rounded-xl bg-white border p-5 space-y-3 ${
                      isActive ? 'border-[#0F3D91] ring-1 ring-[#0F3D91]/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Building2 className="w-4 h-4 text-[#0F3D91]" />
                          <h3 className="font-bold text-slate-900">{firm.legal_name}</h3>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {firm.state} &bull; {firm.gst_registration_type}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {firm.map_is_default && (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                            Default
                          </span>
                        )}
                        {isActive && (
                          <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F3D91]">
                            Active
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1">
                      <div>
                        <span className="text-slate-400 block">GSTIN</span>
                        <span className="font-medium text-slate-800">
                          {firm.gstin || 'Unregistered / Non-GST'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Prefixes (Ret / Whl / Pur)</span>
                        <span className="font-medium text-slate-800">
                          {firm.invoice_prefix_retail} / {firm.invoice_prefix_wholesale} /{' '}
                          {firm.purchase_prefix}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB 2: Shop-Firm Mapping */}
          {activeTab === 'mapping' && (
            <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-200">
              {firmsData.owner_firms.map((firm) => (
                <div
                  key={firm.id}
                  className="p-4 flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <p className="font-semibold text-slate-900 text-sm">{firm.legal_name}</p>
                    <p className="text-xs text-slate-500">
                      {firm.gst_registration_type} {firm.gstin ? `• ${firm.gstin}` : ''} &bull;{' '}
                      {firm.state}
                    </p>
                  </div>
                  <div>
                    {firm.is_mapped_to_shop ? (
                      <button
                        type="button"
                        onClick={() => handleUnmapFirm(firm.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 cursor-pointer"
                      >
                        <Unlink className="w-3.5 h-3.5" />
                        Unlink from Shop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleMapFirm(firm.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
                      >
                        <Link2 className="w-3.5 h-3.5" />
                        Link to Shop
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* TAB 3: Invoice Series & Bank Details */}
          {activeTab === 'billing' && (
            <form
              onSubmit={handleSaveConfig}
              className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#0F3D91]" />
                  <h3 className="font-bold text-slate-900 text-sm">
                    Configure Billing &amp; Bank Details
                  </h3>
                </div>
                <select
                  aria-label="Select Firm to Configure"
                  value={configFirmId}
                  onChange={(e) => handleSelectConfigFirm(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
                >
                  {firmsData.firms.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.legal_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Retail Invoice Prefix
                  </label>
                  <input
                    type="text"
                    value={configForm.invoice_prefix_retail}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, invoice_prefix_retail: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Wholesale Invoice Prefix
                  </label>
                  <input
                    type="text"
                    value={configForm.invoice_prefix_wholesale}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, invoice_prefix_wholesale: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Purchase Prefix
                  </label>
                  <input
                    type="text"
                    value={configForm.purchase_prefix}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, purchase_prefix: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Bank Name
                  </label>
                  <input
                    type="text"
                    value={configForm.bank_name}
                    onChange={(e) => setConfigForm({ ...configForm, bank_name: e.target.value })}
                    placeholder="e.g. HDFC Bank"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Account Number
                  </label>
                  <input
                    type="text"
                    value={configForm.account_no}
                    onChange={(e) => setConfigForm({ ...configForm, account_no: e.target.value })}
                    placeholder="e.g. 50200012345678"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    IFSC Code
                  </label>
                  <input
                    type="text"
                    value={configForm.ifsc_code}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, ifsc_code: e.target.value.toUpperCase() })
                    }
                    placeholder="e.g. HDFC0000123"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    UPI ID
                  </label>
                  <input
                    type="text"
                    value={configForm.upi_id}
                    onChange={(e) => setConfigForm({ ...configForm, upi_id: e.target.value })}
                    placeholder="e.g. shop@hdfcbank"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Legal Jurisdiction City
                  </label>
                  <input
                    type="text"
                    value={configForm.jurisdiction_city}
                    onChange={(e) =>
                      setConfigForm({ ...configForm, jurisdiction_city: e.target.value })
                    }
                    placeholder="e.g. Pune"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    MSME / Udyam No.
                  </label>
                  <input
                    type="text"
                    value={configForm.msme_udyam_no}
                    onChange={(e) =>
                      setConfigForm({
                        ...configForm,
                        msme_udyam_no: e.target.value.toUpperCase(),
                      })
                    }
                    placeholder="e.g. UDYAM-MH-26-0012345"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingConfig}
                  className="rounded-lg bg-[#0F3D91] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
                >
                  {savingConfig ? 'Saving...' : 'Save Billing & Bank Config'}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {/* Slide-over Drawer: + Add New Firm */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <h3 className="text-lg font-bold text-slate-900">Add New Firm</h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form id="create-firm-form" onSubmit={handleCreateFirm} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Legal Firm Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newFirm.legal_name}
                    onChange={(e) => setNewFirm({ ...newFirm, legal_name: e.target.value })}
                    placeholder="e.g. Patil E-Mobility LLP"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      GST Registration Type
                    </label>
                    <select
                      value={newFirm.gst_registration_type}
                      onChange={(e) =>
                        setNewFirm({ ...newFirm, gst_registration_type: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
                    >
                      <option value="REGULAR">Regular</option>
                      <option value="COMPOSITION">Composition</option>
                      <option value="NON_GST">Non-GST</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      State
                    </label>
                    <select
                      value={newFirm.state}
                      onChange={(e) => setNewFirm({ ...newFirm, state: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#0F3D91] focus:outline-none"
                    >
                      {INDIAN_STATES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {newFirm.gst_registration_type !== 'NON_GST' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      15-Digit GSTIN *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={15}
                      value={newFirm.gstin}
                      onChange={(e) =>
                        setNewFirm({ ...newFirm, gstin: e.target.value.toUpperCase() })
                      }
                      placeholder="27AABCP8888F1Z5"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-[#0F3D91] focus:outline-none"
                    />
                  </div>
                )}

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Retail Prefix
                    </label>
                    <input
                      type="text"
                      value={newFirm.invoice_prefix_retail}
                      onChange={(e) =>
                        setNewFirm({ ...newFirm, invoice_prefix_retail: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Wholesale Prefix
                    </label>
                    <input
                      type="text"
                      value={newFirm.invoice_prefix_wholesale}
                      onChange={(e) =>
                        setNewFirm({ ...newFirm, invoice_prefix_wholesale: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Purchase Prefix
                    </label>
                    <input
                      type="text"
                      value={newFirm.purchase_prefix}
                      onChange={(e) =>
                        setNewFirm({ ...newFirm, purchase_prefix: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Registered Address
                  </label>
                  <textarea
                    rows={2}
                    value={newFirm.address}
                    onChange={(e) => setNewFirm({ ...newFirm, address: e.target.value })}
                    placeholder="Full billing address"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
                  />
                </div>
              </form>
            </div>

            <div className="pt-5 border-t border-slate-200 flex gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="create-firm-form"
                disabled={creating}
                className="flex-1 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
              >
                {creating ? 'Creating...' : 'Create Firm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function FirmManagementPage() {
  return (
    <AppShell>
      {({ activeFirm, reloadProfile }) => (
        <FirmManagementContent activeFirm={activeFirm} reloadProfile={reloadProfile} />
      )}
    </AppShell>
  );
}
