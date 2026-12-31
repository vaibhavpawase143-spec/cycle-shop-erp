import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  CheckCircle2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import BulkImportWizardModal from '../components/BulkImportWizardModal';
import { emitDataUpdated } from '../utils/dataSync';
import apiClient from '../api/client';
import SearchableStateSelect, { INDIAN_STATES_WITH_CODES } from '../components/common/SearchableStateSelect';
import SearchableBankSelect from '../components/common/SearchableBankSelect';
import { sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const DETAIL_TABS = [
  { id: 'profile', label: 'Profile & Bank' },
  { id: 'brands', label: 'Brand Mapping' },
  { id: 'history', label: 'Rate & Frame History' },
  { id: 'ledger', label: 'Ledger & Due Dates' },
];

function SuppliersContent() {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].suppliers;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const [suppliers, setSuppliers] = useState([]);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState(''); // '' | 'CYCLE' | 'SPARE_PARTS' | 'BOTH'
  const [sparePartsEnabled, setSparePartsEnabled] = useState(true);
  const [selectedId, setSelectedId] = useState('');
  const [activeTab, setActiveTab] = useState('profile');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Detail states
  const [profileForm, setProfileForm] = useState({});
  const [brandMappings, setBrandMappings] = useState([]);
  const [allCompanies, setAllCompanies] = useState([]);
  const [allBrands, setAllBrands] = useState([]);
  const [mapBrandId, setMapBrandId] = useState('');
  const [rateHistory, setRateHistory] = useState([]);
  const [frames, setFrames] = useState([]);
  const [canViewCost, setCanViewCost] = useState(false);
  const [ledgerData, setLedgerData] = useState({
    entries: [],
    unpaid_invoices: [],
    overdue_count: 0,
  });

  // + Add Supplier / Branch Slide-over Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [newSup, setNewSup] = useState({
    parent_supplier_id: '',
    name: '',
    branch_name: '',
    supplier_type: 'DISTRIBUTOR',
    supply_scope: 'CYCLE',
    gstin: '',
    pan: '',
    msme_udyam_no: '',
    state: 'Maharashtra',
    city: '',
    phone: '',
    email: '',
    credit_days: '45',
    opening_balance: '',
  });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadSuppliers(searchVal = search, scopeVal = scopeFilter) {
    try {
      const [supRes, compRes, brRes] = await Promise.all([
        apiClient.get('/suppliers', {
          params: {
            search: searchVal || undefined,
            type: scopeVal || undefined,
          },
        }),
        apiClient.get('/masters/companies'),
        apiClient.get('/masters/brands'),
      ]);
      const list = supRes.data.suppliers || [];
      setSuppliers(list);
      setAllCompanies(compRes.data.companies || []);
      const activeBrands = (brRes.data.brands || []).filter((b) => b.is_active);
      setAllBrands(activeBrands);
      if (!mapBrandId && activeBrands.length > 0) {
        setMapBrandId(activeBrands[0].id);
      }

      if (list.length > 0) {
        const nextId = selectedId && list.some((s) => s.id === selectedId) ? selectedId : list[0].id;
        setSelectedId(nextId);
      }
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load suppliers"));
    }
  }

  async function loadSupplierDetail(supId) {
    if (!supId) return;
    const sup = suppliers.find((s) => s.id === supId);
    if (sup) {
      setProfileForm({
        name: sup.name || '',
        branch_name: sup.branch_name || '',
        supplier_type: sup.supplier_type || 'DISTRIBUTOR',
        supply_scope: sup.supply_scope || 'CYCLE',
        gstin: sup.gstin || '',
        pan: sup.pan || '',
        msme_udyam_no: sup.msme_udyam_no || '',
        state: sup.state || '',
        city: sup.city || '',
        phone: sup.phone || '',
        email: sup.email || '',
        credit_days: sup.credit_days ?? 45,
        bank_name: sup.bank_name || '',
        account_no: sup.account_no || '',
        ifsc_code: sup.ifsc_code || '',
        upi_id: sup.upi_id || '',
      });
    }

    try {
      const [brRes, rateRes, frRes, ledRes] = await Promise.all([
        apiClient.get(`/suppliers/${supId}/brands`),
        apiClient.get(`/suppliers/${supId}/rate-history`),
        apiClient.get(`/suppliers/${supId}/frames`),
        apiClient.get(`/suppliers/${supId}/ledger`),
      ]);
      setBrandMappings(brRes.data.mappings || []);
      setRateHistory(rateRes.data.rate_history || []);
      setFrames(frRes.data.frames || []);
      setCanViewCost(Boolean(frRes.data.can_view_cost));
      setLedgerData(ledRes.data);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load supplier details"));
    }
  }

  useEffect(() => {
    loadSuppliers();
    apiClient
      .get('/spare-parts')
      .then(() => setSparePartsEnabled(true))
      .catch((err) => {
        if (err?.response?.status === 403 && err?.response?.data?.code === 'PLAN_UPGRADE_REQUIRED') {
          setSparePartsEnabled(false);
          setScopeFilter((prev) => (prev === 'SPARE_PARTS' || prev === 'BOTH' ? '' : prev));
        }
      });
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadSupplierDetail(selectedId);
    }
  }, [selectedId, suppliers.length]);

  async function handleCreateSupplier(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/suppliers', {
        ...newSup,
        parent_supplier_id: newSup.parent_supplier_id || null,
        credit_days: Number(newSup.credit_days) || 45,
        opening_balance: Number(newSup.opening_balance) || 0,
      });
      setDrawerOpen(false);
      setNewSup({
        parent_supplier_id: '',
        name: '',
        branch_name: '',
        supplier_type: 'DISTRIBUTOR',
        supply_scope: 'CYCLE',
        gstin: '',
        pan: '',
        msme_udyam_no: '',
        state: 'Maharashtra',
        city: '',
        phone: '',
        email: '',
        credit_days: 45,
        opening_balance: 0,
      });
      await loadSuppliers('');
      emitDataUpdated('suppliers');
      setSelectedId(data.supplier.id);
      notify('success', tr('Supplier "{{name}}" created.', { name: data.supplier.name }));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to create supplier"));
    }
  }

  async function handleUpdateProfile(e) {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await apiClient.put(`/suppliers/${selectedId}`, profileForm);
      await loadSuppliers();
      emitDataUpdated('suppliers');
      notify('success', tr("Supplier profile & bank details updated."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update supplier"));
    }
  }

  async function handleMapBrand(e) {
    e.preventDefault();
    if (!selectedId || !mapBrandId) return;
    const br = allBrands.find((b) => b.id === mapBrandId);
    try {
      await apiClient.post(`/suppliers/${selectedId}/brands`, {
        company_id: br?.company_id || null,
        brand_id: mapBrandId,
      });
      await loadSupplierDetail(selectedId);
      notify('success', tr("Brand mapped to supplier."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to map brand"));
    }
  }

  async function handleUnmapBrand(mapId) {
    try {
      await apiClient.delete(`/suppliers/${selectedId}/brands/${mapId}`);
      await loadSupplierDetail(selectedId);
      notify('success', tr("Brand unmapped."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to unmap brand"));
    }
  }

  const selectedSupplier = suppliers.find((s) => s.id === selectedId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
          <p className="text-sm text-slate-500">
            {s.subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setExcelImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            &uarr; Bulk Import (Excel)
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {language === 'mr' ? '+ पुरवठादार / शाखा जोडा' : 'Add Supplier / Branch'}
          </button>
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

      {/* Split Master-Detail Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Panel: Searchable Supplier List */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-200 space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  loadSuppliers(e.target.value, scopeFilter);
                }}
                placeholder={language === 'mr' ? 'नाव, GSTIN, राज्य किंवा शहराने शोधा...' : s.searchPlaceholder}
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[
                { key: '', label: tr('All') },
                { key: 'CYCLE', label: tr('Cycle') },
                ...(sparePartsEnabled
                  ? [
                      { key: 'SPARE_PARTS', label: tr('Spare Parts') },
                      { key: 'BOTH', label: tr('Both') },
                    ]
                  : []),
              ].map((opt) => (
                <button
                  key={opt.key || 'ALL'}
                  type="button"
                  onClick={() => {
                    setScopeFilter(opt.key);
                    loadSuppliers(search, opt.key);
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer ${
                    scopeFilter === opt.key
                      ? 'bg-[#0F3D91] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              {(search || scopeFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setScopeFilter('');
                    loadSuppliers('', '');
                  }}
                  className="px-2.5 py-1 rounded-full text-[11px] font-semibold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Clear Filter
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {suppliers.map((s) => {
              const active = s.id === selectedId;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedId(s.id)}
                  className={`w-full text-left p-3.5 transition cursor-pointer ${
                    active ? 'bg-blue-50/80 border-l-4 border-[#0F3D91]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-500">
                        {s.branch_name ? `${s.branch_name} • ` : ''}
                        {s.city ? `${s.city}, ` : ''}
                        {s.state}
                      </p>
                    </div>
                    <p className="text-xs font-bold text-slate-900">
                      ₹{Number(s.current_balance || 0).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {s.supplier_type}
                    </span>
                    <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F3D91]">
                      {s.supply_scope || 'CYCLE'}
                    </span>
                    {s.msme_udyam_no && (
                      <span className="rounded bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F3D91]">{tr("MSME")}</span>
                    )}
                    {s.overdue_invoice_count > 0 && (
                      <span className="rounded bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                        {s.overdue_invoice_count}{tr("Overdue")}</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Panel: 4 Horizontal Tabs */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
          {!selectedSupplier ? (
            <p className="text-sm text-slate-500">{tr("Select a supplier from the left list.")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {selectedSupplier.name}
                    {selectedSupplier.branch_name ? ` — ${selectedSupplier.branch_name}` : ''}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedSupplier.parent_supplier_name
                      ? tr('Branch of {{name}} • ', { name: selectedSupplier.parent_supplier_name })
                      : ''}{tr("GSTIN:")}{selectedSupplier.gstin || tr("Unregistered")} &bull; Credit:{' '}
                    {selectedSupplier.credit_days}{tr("days")}</p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] uppercase text-slate-400 font-semibold">{tr("Outstanding")}</p>
                  <p className="text-lg font-bold text-[#0F3D91]">
                    ₹{Number(selectedSupplier.current_balance || 0).toLocaleString('en-IN')}
                  </p>
                </div>
              </div>

              <div className="border-b border-slate-200 flex flex-wrap gap-5">
                {DETAIL_TABS.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`pb-2.5 text-xs font-semibold border-b-2 transition cursor-pointer ${
                      activeTab === tab.id
                        ? 'border-[#0F3D91] text-[#0F3D91]'
                        : 'border-transparent text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {tab.id === 'profile' ? s.profile : tab.id === 'brands' ? s.brands : tab.id === 'history' ? s.history : s.ledger}
                  </button>
                ))}
              </div>

              {/* TAB 1: Profile & Bank */}
              {activeTab === 'profile' && (
                <form onSubmit={handleUpdateProfile} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'पुरवठादाराचे नाव' : 'Supplier Name'}</label>
                      <input
                        type="text"
                        value={profileForm.name || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'शाखेचे नाव' : tr("Branch Name")}</label>
                      <input
                        type="text"
                        value={profileForm.branch_name || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, branch_name: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'क्रेडिट दिवस (MSME)' : 'Credit Days (MSME)'}</label>
                      <input
                        type="number"
                        placeholder="45"
                        value={profileForm.credit_days ?? ''}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, credit_days: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'राज्य' : 'State'}</label>
                      <SearchableStateSelect
                        value={profileForm.state || ''}
                        onChange={(stateName) => setProfileForm({ ...profileForm, state: stateName })}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN <span className="text-slate-400">(optional)</span></label>
                      <input
                        type="text"
                        value={profileForm.gstin || ''}
                        onChange={(e) => {
                          const nextGstin = e.target.value.toUpperCase();
                          const patch = { gstin: nextGstin };
                          if (!profileForm.state && nextGstin.length >= 2) {
                            const matched = INDIAN_STATES_WITH_CODES.find((st) => st.code === nextGstin.slice(0, 2));
                            if (matched) patch.state = matched.name;
                          }
                          setProfileForm({ ...profileForm, ...patch });
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Supply Scope")}</label>
                      <select
                        value={profileForm.supply_scope || 'CYCLE'}
                        onChange={(e) => setProfileForm({ ...profileForm, supply_scope: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                      >
                        <option value="CYCLE">{tr("CYCLE")}</option>
                        {(sparePartsEnabled || profileForm.supply_scope === 'SPARE_PARTS') && (
                          <option value="SPARE_PARTS">{tr("SPARE_PARTS")}</option>
                        )}
                        {(sparePartsEnabled || profileForm.supply_scope === 'BOTH') && (
                          <option value="BOTH">{tr("BOTH")}</option>
                        )}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'MSME / उद्यम क्रमांक' : 'MSME / Udyam No'}</label>
                      <input
                        type="text"
                        value={profileForm.msme_udyam_no || ''}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            msme_udyam_no: e.target.value.toUpperCase(),
                          })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'बँकेचे नाव' : 'Bank Name'} <span className="text-slate-400">(optional)</span></label>
                      <SearchableBankSelect
                        value={profileForm.bank_name || ''}
                        onChange={(val) => setProfileForm({ ...profileForm, bank_name: val })}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'खाते क्रमांक' : 'Account No'}</label>
                      <input
                        type="text"
                        value={profileForm.account_no || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, account_no: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("IFSC Code")}</label>
                      <input
                        type="text"
                        value={profileForm.ifsc_code || ''}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, ifsc_code: e.target.value.toUpperCase() })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {tr("Email")} <span className="text-slate-400">(optional)</span>
                      </label>
                      <input
                        type="email"
                        value={profileForm.email || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, email: e.target.value })}
                        placeholder="supplier@example.com"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("UPI ID")}</label>
                      <input
                        type="text"
                        value={profileForm.upi_id || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, upi_id: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      {language === 'mr' ? 'प्रोफाइल आणि बँक जतन करा' : 'Save Profile & Bank'}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: Brand Mapping */}
              {activeTab === 'brands' && (
                <div className="space-y-4">
                  <form onSubmit={handleMapBrand} className="flex gap-2">
                    <select
                      value={mapBrandId}
                      onChange={(e) => setMapBrandId(e.target.value)}
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      {allBrands.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({b.company_name})
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >{tr("Map Brand")}</button>
                  </form>

                  <div className="flex flex-wrap gap-2">
                    {brandMappings.length === 0 ? (
                      <p className="text-xs text-slate-500">{tr("No brands mapped yet.")}</p>
                    ) : (
                      brandMappings.map((m) => (
                        <span
                          key={m.id}
                          className="inline-flex items-center gap-2 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-[#0F3D91]"
                        >
                          {m.brand_name} ({m.company_name})
                          <button
                            type="button"
                            onClick={() => handleUnmapBrand(m.id)}
                            className="text-blue-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: Rate & Frame History */}
              {activeTab === 'history' && (
                <div className="space-y-5">
                  <div>
                    <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">{tr("Purchase Rate History (")}{rateHistory.length})
                    </h4>
                    <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                      <thead className="bg-slate-50 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2">{tr("Invoice & Date")}</th>
                          <th className="px-3 py-2">{tr("Variant")}</th>
                          <th className="px-3 py-2">{tr("Rate (₹)")}</th>
                          <th className="px-3 py-2">{tr("Qty")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {rateHistory.map((rh) => (
                          <tr key={rh.id}>
                            <td className="px-3 py-2 font-semibold text-slate-800">
                              {rh.internal_pur_no} ({rh.invoice_date?.slice(0, 10)})
                            </td>
                            <td className="px-3 py-2">
                              {rh.model_name} ({rh.size} / {rh.color})
                            </td>
                            <td className="px-3 py-2 font-bold">
                              ₹{Number(rh.unit_price).toLocaleString('en-IN')}
                            </td>
                            <td className="px-3 py-2">
                              {rh.received_qty}/{rh.invoiced_qty} PCS
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div>
                    <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">{tr("Frame-to-Supplier Tracking (")}{frames.length})
                    </h4>
                    <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                      <thead className="bg-slate-50 text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2">{tr("Frame No")}</th>
                          <th className="px-3 py-2">{tr("Model")}</th>
                          {canViewCost && <th className="px-3 py-2">{tr("Landing Cost")}</th>}
                          <th className="px-3 py-2">{tr("Status")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {frames.map((fr) => (
                          <tr key={fr.id}>
                            <td className="px-3 py-2 font-mono font-bold text-[#0F3D91]">
                              {fr.frame_number}
                            </td>
                            <td className="px-3 py-2">
                              {fr.model_name} ({fr.size} / {fr.color})
                            </td>
                            {canViewCost && (
                              <td className="px-3 py-2 font-semibold">
                                ₹{Number(fr.landing_cost).toLocaleString('en-IN')}
                              </td>
                            )}
                            <td className="px-3 py-2">{fr.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* TAB 4: Ledger & Due Dates */}
              {activeTab === 'ledger' && (
                <div className="space-y-4">
                  {ledgerData.overdue_count > 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                      <AlertTriangle className="w-4 h-4 shrink-0" />{tr("MSME 45-Day Alert:")}{ledgerData.overdue_count}{tr("unpaid invoice(s) past due date!")}</div>
                  )}

                  <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-50 text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-2">{tr("Date")}</th>
                        <th className="px-3 py-2">{tr("Particulars")}</th>
                        <th className="px-3 py-2">{tr("Debit (₹)")}</th>
                        <th className="px-3 py-2">{tr("Credit (₹)")}</th>
                        <th className="px-3 py-2">{tr("Balance (₹)")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ledgerData.entries.map((le) => (
                        <tr key={le.id}>
                          <td className="px-3 py-2">{le.entry_date?.slice(0, 10)}</td>
                          <td className="px-3 py-2">{le.description}</td>
                          <td className="px-3 py-2">₹{Number(le.debit_amount).toLocaleString('en-IN')}</td>
                          <td className="px-3 py-2">₹{Number(le.credit_amount).toLocaleString('en-IN')}</td>
                          <td className="px-3 py-2 font-bold text-slate-900">
                            ₹{Number(le.running_balance).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* + Add Supplier / Branch Slide-over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <h3 className="text-lg font-bold text-slate-900">{tr("Add Supplier / State Branch")}</h3>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form id="create-sup-form" onSubmit={handleCreateSupplier} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Parent Supplier (optional — for State Branch)")}</label>
                  <select
                    value={newSup.parent_supplier_id}
                    onChange={(e) => {
                      const parent = suppliers.find((s) => s.id === e.target.value);
                      setNewSup({
                        ...newSup,
                        parent_supplier_id: e.target.value,
                        name: parent ? parent.name : newSup.name,
                      });
                    }}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">{tr("None (Head Office / Independent)")}</option>
                    {suppliers
                      .filter((s) => !s.parent_supplier_id)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Supplier Name *")}</label>
                  <input
                    type="text"
                    required
                    value={newSup.name}
                    onChange={(e) => setNewSup({ ...newSup, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Branch Name")}</label>
                    <input
                      type="text"
                      value={newSup.branch_name}
                      onChange={(e) => setNewSup({ ...newSup, branch_name: e.target.value })}
                      placeholder={tr("e.g. Delhi Branch")}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Type")}</label>
                    <select
                      value={newSup.supplier_type}
                      onChange={(e) => setNewSup({ ...newSup, supplier_type: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="MANUFACTURER">{tr("MANUFACTURER")}</option>
                      <option value="DISTRIBUTOR">{tr("DISTRIBUTOR")}</option>
                      <option value="WHOLESALER">{tr("WHOLESALER")}</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Supply Scope")}</label>
                  <select
                    value={newSup.supply_scope}
                    onChange={(e) => setNewSup({ ...newSup, supply_scope: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="CYCLE">{tr("CYCLE")}</option>
                    {sparePartsEnabled && <option value="SPARE_PARTS">{tr("SPARE_PARTS")}</option>}
                    {sparePartsEnabled && <option value="BOTH">{tr("BOTH")}</option>}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("State *")}</label>
                    <SearchableStateSelect
                      value={newSup.state}
                      onChange={(stateName) => setNewSup({ ...newSup, state: stateName })}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("City")}</label>
                    <input
                      type="text"
                      value={newSup.city}
                      onChange={(e) => setNewSup({ ...newSup, city: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Phone")}</label>
                    <input
                      type="text"
                      value={newSup.phone}
                      onChange={(e) => setNewSup({ ...newSup, phone: e.target.value })}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {tr("Email")} <span className="text-slate-400">(optional)</span>
                    </label>
                    <input
                      type="email"
                      value={newSup.email}
                      onChange={(e) => setNewSup({ ...newSup, email: e.target.value })}
                      placeholder="supplier@example.com"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">GSTIN</label>
                    <input
                      type="text"
                      value={newSup.gstin}
                      onChange={(e) => setNewSup({ ...newSup, gstin: e.target.value.toUpperCase() })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Opening Balance (₹)")}</label>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={newSup.opening_balance}
                      onChange={(e) => setNewSup({ ...newSup, opening_balance: sanitizeNumericInput(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </form>
            </div>

            <div className="pt-4 border-t border-slate-200 flex gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                form="create-sup-form"
                className="flex-1 rounded-lg bg-[#0F3D91] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >{tr("Create Supplier")}</button>
            </div>
          </div>
        </div>
      )}
      <BulkImportWizardModal
        open={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        moduleName="SUPPLIERS"
        title="Suppliers Bulk Import (Excel)"
        onImported={() => {
          loadSuppliers();
          emitDataUpdated('suppliers');
        }}
      />
    </div>
  );
}

export default function SuppliersPage() {
  return (
    <AppShell>
      {() => <SuppliersContent />}
    </AppShell>
  );
}
