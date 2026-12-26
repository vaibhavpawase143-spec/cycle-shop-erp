import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  GitMerge,
  MessageCircle,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import BulkImportWizardModal from '../components/BulkImportWizardModal';
import apiClient from '../api/client';
import SearchableStateSelect from '../components/common/SearchableStateSelect';
import { emptyIfZero, sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';

const DETAIL_TABS = [
  { id: 'profile', label: 'Profile' },
  { id: 'ledger', label: 'Ledger & Due Ageing' },
  { id: 'advance', label: 'Advance & Refund' },
  { id: 'warranty', label: 'Warranty History' },
];

function CustomersContent({ activeShop }) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].customers;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const [customers, setCustomers] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [activeTab, setActiveTab] = useState('profile');
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Detail states
  const [profileForm, setProfileForm] = useState({});
  const [ledgerData, setLedgerData] = useState({
    entries: [],
    ageing: { bucket_0_30: 0, bucket_31_60: 0, bucket_61_90: 0, bucket_90_plus: 0 },
  });
  const [warranties, setWarranties] = useState([]);
  const [waPreviewOpen, setWaPreviewOpen] = useState(false);

  // Advance / Refund form
  const [advForm, setAdvForm] = useState({
    action: 'ADD_ADVANCE',
    amount: '',
    payment_mode: 'UPI',
    notes: '',
  });

  // Modals: + Add Customer, Merge Customers, CSV Import/Export
  const [addDrawerOpen, setAddDrawerOpen] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [newCust, setNewCust] = useState({
    full_name: '',
    mobile: '',
    whatsapp_no: '',
    village_city: '',
    state: 'Maharashtra',
    gstin: '',
    credit_limit: '10000',
    opening_balance: '0',
    is_walkin: false,
  });

  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeForm, setMergeForm] = useState({
    source_customer_id: '',
    target_customer_id: '',
  });

  const [csvModalOpen, setCsvModalOpen] = useState(false);

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadCustomers(searchVal = search) {
    try {
      const { data } = await apiClient.get('/customers', {
        params: { search: searchVal || undefined },
      });
      const list = data.customers || [];
      setCustomers(list);
      if (list.length > 0) {
        const nextId = selectedId && list.some((c) => c.id === selectedId) ? selectedId : list[0].id;
        setSelectedId(nextId);
      }
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load customers"));
    }
  }

  async function loadCustomerDetail(custId) {
    if (!custId) return;
    const cust = customers.find((c) => c.id === custId);
    if (cust) {
      setProfileForm({
        full_name: cust.full_name || '',
        mobile: cust.mobile || '',
        whatsapp_no: cust.whatsapp_no || cust.mobile || '',
        village_city: cust.village_city || '',
        state: cust.state || '',
        gstin: cust.gstin || '',
        credit_limit: cust.credit_limit ?? 0,
        notes: cust.notes || '',
      });
    }

    try {
      const [ledRes, warRes] = await Promise.all([
        apiClient.get(`/customers/${custId}/ledger`),
        apiClient.get(`/customers/${custId}/warranties`),
      ]);
      setLedgerData(ledRes.data);
      setWarranties(warRes.data.warranties || []);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load customer details"));
    }
  }

  useEffect(() => {
    loadCustomers();
  }, []);

  useEffect(() => {
    if (selectedId) {
      loadCustomerDetail(selectedId);
    }
  }, [selectedId, customers.length]);

  async function handleCreateCustomer(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/customers', {
        ...newCust,
        credit_limit: Number(newCust.credit_limit) || 0,
        opening_balance: Number(newCust.opening_balance) || 0,
      });
      setAddDrawerOpen(false);
      setNewCust({
        full_name: '',
        mobile: '',
        whatsapp_no: '',
        village_city: '',
        state: 'Maharashtra',
        gstin: '',
        credit_limit: '10000',
        opening_balance: '0',
        is_walkin: false,
      });
      await loadCustomers('');
      setSelectedId(data.customer.id);
      notify(
        'success',
        tr('Customer {{code}} ({{name}}) created.', {
          code: data.customer.customer_code,
          name: data.customer.full_name,
        })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to create customer"));
    }
  }

  async function handleUpdateProfile(e) {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await apiClient.put(`/customers/${selectedId}`, profileForm);
      await loadCustomers();
      notify('success', tr("Customer profile updated."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update customer"));
    }
  }

  async function handleAdvanceSubmit(e) {
    e.preventDefault();
    if (!selectedId) return;
    try {
      await apiClient.post(`/customers/${selectedId}/advance`, {
        ...advForm,
        amount: Number(advForm.amount) || 0,
      });
      setAdvForm((prev) => ({ ...prev, amount: '', notes: '' }));
      await loadCustomers();
      await loadCustomerDetail(selectedId);
      notify(
        'success',
        advForm.action === 'ADD_ADVANCE' ? tr('Advance received.') : tr('Advance refunded.')
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to process advance/refund"));
    }
  }

  async function handleMerge(e) {
    e.preventDefault();
    try {
      await apiClient.post('/customers/merge', mergeForm);
      setMergeModalOpen(false);
      await loadCustomers();
      setSelectedId(mergeForm.target_customer_id);
      notify('success', tr("Customers merged successfully."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to merge customers"));
    }
  }

  async function handleExportCsv() {
    try {
      const response = await apiClient.get('/customers/export', { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([response.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'customers_export.csv';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      notify('error', tr("Failed to export CSV"));
    }
  }

  function handleCsvUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const text = String(ev.target?.result || '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) return;
      const headers = lines[0].split(',').map((h) => h.trim());
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim());
        const obj = {};
        headers.forEach((h, idx) => {
          obj[h] = cols[idx] || '';
        });
        return obj;
      });
      try {
        const { data } = await apiClient.post('/customers/import-bulk', { rows });
        setCsvModalOpen(false);
        await loadCustomers();
        notify('success', tr('Imported {{count}} customer(s).', { count: data.inserted_count }));
      } catch (err) {
        notify('error', err.response?.data?.error || tr("CSV import failed"));
      }
    };
    reader.readAsText(file);
  }

  const selectedCustomer = customers.find((c) => c.id === selectedId);
  const waNumber = (selectedCustomer?.whatsapp_no || selectedCustomer?.mobile || '').replace(/\D/g, '');
  const pendingUdhar = Number(selectedCustomer?.current_balance || 0);
  const waMessage = selectedCustomer
    ? tr(
        'Namaste {{customer}} ji, gentle reminder from {{shop}}. Your pending cycle balance (Due) is ₹{{balance}}. कृपया आपली थकीत रक्कम लवकरात लवकर जमा करावी. Thank you!',
        {
          customer: selectedCustomer.full_name,
          shop: activeShop?.name || 'CyclePro Shop',
          balance: pendingUdhar.toLocaleString('en-IN'),
        }
      )
    : '';
  const waLink = `https://wa.me/91${waNumber}?text=${encodeURIComponent(waMessage)}`;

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
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            &uarr; Bulk Import (Excel)
          </button>
          <button
            type="button"
            onClick={() => setCsvModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            {language === 'mr' ? 'CSV आयात/निर्यात' : 'CSV Import/Export'}
          </button>
          <button
            type="button"
            onClick={() => setMergeModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <GitMerge className="w-3.5 h-3.5" />
            {s.mergeCustomers}
          </button>
          <button
            type="button"
            onClick={() => setAddDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            {s.addCustomer}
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

      {/* Split Master-Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Panel */}
        <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="p-3 border-b border-slate-200 flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  loadCustomers(e.target.value);
                }}
                placeholder={language === 'mr' ? 'नाव, मोबाईल, CUS क्रमांक किंवा शहराने शोधा...' : s.searchPlaceholder}
                className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs"
              />
            </div>
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  loadCustomers('');
                }}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
              >
                Clear Filter
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto">
            {customers.map((c) => {
              const active = c.id === selectedId;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  className={`w-full text-left p-3.5 transition cursor-pointer ${
                    active ? 'bg-blue-50/80 border-l-4 border-[#0F3D91]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-bold text-sm text-slate-900">{c.full_name}</p>
                      <p className="text-xs text-slate-500">
                        {c.mobile} {c.village_city ? `• ${c.village_city}` : ''}
                      </p>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-700">
                      {c.customer_code}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {c.is_walkin && (
                      <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-700">{tr("Walk-in")}</span>
                    )}
                    {Number(c.current_balance || 0) > 0 && (
                      <span className="rounded bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">{tr("Due: ₹")}{Number(c.current_balance).toLocaleString('en-IN')}
                      </span>
                    )}
                    {Number(c.advance_balance || 0) > 0 && (
                      <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">{tr("Advance: ₹")}{Number(c.advance_balance).toLocaleString('en-IN')}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Panel: 4 Horizontal Tabs */}
        <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200 p-5 space-y-5">
          {!selectedCustomer ? (
            <p className="text-sm text-slate-500">{tr("Select or add a customer.")}</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-lg font-bold text-slate-900">{selectedCustomer.full_name}</h3>
                    <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-xs font-bold text-[#0F3D91]">
                      {selectedCustomer.customer_code}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{tr("Mobile:")}{selectedCustomer.mobile} &bull; {selectedCustomer.village_city || '—'},{' '}
                    {selectedCustomer.state}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWaPreviewOpen(!waPreviewOpen)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />{tr("WhatsApp Reminder")}</button>
                </div>
              </div>

              {waPreviewOpen && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 space-y-2 text-xs">
                  <p className="font-bold text-emerald-900">{tr("WhatsApp Payment Reminder Preview")}</p>
                  <p className="text-emerald-800 bg-white rounded-lg p-3 border border-emerald-100">
                    {waMessage}
                  </p>
                  <div className="flex justify-end gap-2">
                    <Link
                      to={`/ledger?tab=payments&receive=1&customerId=${selectedCustomer.id}`}
                      className="rounded-lg bg-[#0F3D91] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0c3176]"
                    >
                      {tr("+ Receive Due")}
                    </Link>
                    <a
                      href={waLink}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                    >{tr("Open in WhatsApp (wa.me)")}</a>
                  </div>
                </div>
              )}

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
                    {tab.id === 'profile' ? s.profile : tab.id === 'ledger' ? s.ledger : tab.id === 'advance' ? s.advance : s.warranty}
                  </button>
                ))}
              </div>

              {/* TAB 1: Profile */}
              {activeTab === 'profile' && (
                <form onSubmit={handleUpdateProfile} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{s.fullName}</label>
                      <input
                        type="text"
                        value={profileForm.full_name || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, full_name: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{s.mobile}</label>
                      <input
                        type="tel"
                        value={profileForm.mobile || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, mobile: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{language === 'mr' ? 'व्हॉट्सअॅप क्रमांक' : 'WhatsApp No'}</label>
                      <input
                        type="tel"
                        value={profileForm.whatsapp_no || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, whatsapp_no: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{s.villageCity}</label>
                      <input
                        type="text"
                        value={profileForm.village_city || ''}
                        onChange={(e) => setProfileForm({ ...profileForm, village_city: e.target.value })}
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
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("GSTIN")}</label>
                      <input
                        type="text"
                        value={profileForm.gstin || ''}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, gstin: e.target.value.toUpperCase() })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Credit Limit (₹)")}</label>
                      <input
                        type="number"
                        placeholder="0.00"
                        value={emptyIfZero(profileForm.credit_limit)}
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, credit_limit: sanitizeNumericInput(e.target.value) })
                        }
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >
                      {s.saveProfile}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: Ledger & Udhar Ageing */}
              {activeTab === 'ledger' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                      <p className="text-slate-500">{tr("0-30 Days")}</p>
                      <p className="text-base font-bold text-slate-900">
                        ₹{Number(ledgerData.ageing?.bucket_0_30 || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                      <p className="text-amber-700">{tr("31-60 Days")}</p>
                      <p className="text-base font-bold text-amber-900">
                        ₹{Number(ledgerData.ageing?.bucket_31_60 || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded-lg bg-orange-50 border border-orange-200 p-3">
                      <p className="text-orange-700">{tr("61-90 Days")}</p>
                      <p className="text-base font-bold text-orange-900">
                        ₹{Number(ledgerData.ageing?.bucket_61_90 || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="rounded-lg bg-red-50 border border-red-200 p-3">
                      <p className="text-red-700">{tr("90+ Days")}</p>
                      <p className="text-base font-bold text-red-900">
                        ₹{Number(ledgerData.ageing?.bucket_90_plus || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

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
                      {ledgerData.entries.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-4 text-center text-slate-500">{tr("No ledger entries yet.")}</td>
                        </tr>
                      ) : (
                        ledgerData.entries.map((le) => (
                          <tr key={le.id}>
                            <td className="px-3 py-2">{le.entry_date?.slice(0, 10)}</td>
                            <td className="px-3 py-2">{le.description}</td>
                            <td className="px-3 py-2">₹{Number(le.debit_amount).toLocaleString('en-IN')}</td>
                            <td className="px-3 py-2">₹{Number(le.credit_amount).toLocaleString('en-IN')}</td>
                            <td className="px-3 py-2 font-bold text-slate-900">
                              ₹{Number(le.running_balance).toLocaleString('en-IN')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* TAB 3: Advance & Refund */}
              {activeTab === 'advance' && (
                <div className="space-y-4">
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between">
                    <div>
                      <p className="text-xs font-medium text-emerald-700 uppercase">{tr("Current Advance Balance")}</p>
                      <p className="text-2xl font-bold text-emerald-900">
                        ₹{Number(selectedCustomer.advance_balance || 0).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleAdvanceSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Action")}</label>
                      <select
                        value={advForm.action}
                        onChange={(e) => setAdvForm({ ...advForm, action: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                      >
                        <option value="ADD_ADVANCE">{tr("Receive Advance")}</option>
                        <option value="REFUND_ADVANCE">{tr("Issue Refund")}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Amount (₹)")}</label>
                      <input
                        type="number"
                        required
                        min={1}
                        placeholder="0.00"
                        value={advForm.amount}
                        onChange={(e) => setAdvForm({ ...advForm, amount: sanitizeNumericInput(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Mode")}</label>
                      <select
                        value={advForm.payment_mode}
                        onChange={(e) => setAdvForm({ ...advForm, payment_mode: e.target.value })}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
                      >
                        <option value="CASH">{tr("Cash")}</option>
                        <option value="UPI">{tr("UPI")}</option>
                        <option value="BANK_TRANSFER">{tr("Bank Transfer")}</option>
                        <option value="CARD">{tr("Card")}</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
                    >{tr("Submit")}</button>
                  </form>
                </div>
              )}

              {/* TAB 4: Warranty History */}
              {activeTab === 'warranty' && (
                <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                  <thead className="bg-slate-50 text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2">{tr("Frame No")}</th>
                      <th className="px-3 py-2">{tr("Cycle Model")}</th>
                      <th className="px-3 py-2">{tr("Expiry Date")}</th>
                      <th className="px-3 py-2">{tr("Status")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {warranties.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-4 text-center text-slate-500">{tr("No warranty records yet.")}</td>
                      </tr>
                    ) : (
                      warranties.map((w) => (
                        <tr key={w.id}>
                          <td className="px-3 py-2 font-mono font-bold">{w.frame_number}</td>
                          <td className="px-3 py-2">{w.model_name} ({w.size} / {w.color})</td>
                          <td className="px-3 py-2">{w.expiry_date?.slice(0, 10)}</td>
                          <td className="px-3 py-2">{w.status}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </>
          )}
        </div>
      </div>

      {/* + Add Customer Drawer */}
      {addDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-md bg-white h-full overflow-y-auto p-6 shadow-xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-slate-200">
                <h3 className="text-lg font-bold text-slate-900">{tr("Add Customer")}</h3>
                <button
                  type="button"
                  onClick={() => setAddDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form id="add-cust-form" onSubmit={handleCreateCustomer} className="mt-4 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Full Name *")}</label>
                  <input
                    type="text"
                    required
                    value={newCust.full_name}
                    onChange={(e) => setNewCust({ ...newCust, full_name: e.target.value })}
                    placeholder={tr("e.g. Mahesh Deshmukh")}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Mobile *")}</label>
                    <input
                      type="tel"
                      required
                      maxLength={10}
                      value={newCust.mobile}
                      onChange={(e) =>
                        setNewCust({ ...newCust, mobile: e.target.value.replace(/\D/g, '') })
                      }
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Village / City")}</label>
                    <input
                      type="text"
                      value={newCust.village_city}
                      onChange={(e) => setNewCust({ ...newCust, village_city: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">{tr("State")}</label>
                  <SearchableStateSelect
                    value={newCust.state}
                    onChange={(stateName) => setNewCust({ ...newCust, state: stateName })}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Credit Limit (₹)")}</label>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={newCust.credit_limit}
                      onChange={(e) => setNewCust({ ...newCust, credit_limit: sanitizeNumericInput(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Opening Due (₹)")}</label>
                    <input
                      type="number"
                      placeholder="0.00"
                      value={newCust.opening_balance}
                      onChange={(e) => setNewCust({ ...newCust, opening_balance: sanitizeNumericInput(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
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
                form="add-cust-form"
                className="flex-1 rounded-lg bg-[#0F3D91] px-4 py-2 text-sm font-semibold text-white cursor-pointer"
              >{tr("Create Customer")}</button>
            </div>
          </div>
        </div>
      )}

      {/* Merge Customers Modal */}
      {mergeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleMerge} className="bg-white rounded-xl max-w-md w-full p-6 space-y-3.5 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">{tr("Merge Duplicate Customers")}</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Duplicate (Source)")}</label>
              <select
                required
                value={mergeForm.source_customer_id}
                onChange={(e) => setMergeForm({ ...mergeForm, source_customer_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">{tr("Select duplicate")}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Primary (Target)")}</label>
              <select
                required
                value={mergeForm.target_customer_id}
                onChange={(e) => setMergeForm({ ...mergeForm, target_customer_id: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">{tr("Select primary")}</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setMergeModalOpen(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer">{tr("Cancel")}</button>
              <button type="submit" className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer">{tr("Merge Now")}</button>
            </div>
          </form>
        </div>
      )}

      {/* CSV Import / Export Modal */}
      {csvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">{tr("Customer CSV Import / Export")}</h3>
              <button type="button" onClick={() => setCsvModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="w-full flex items-center justify-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-4 h-4" />{tr("Export Customer Directory CSV")}</button>
            <label className="flex items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 p-5 text-xs font-medium text-slate-600 hover:border-[#0F3D91] cursor-pointer">
              <Upload className="w-4 h-4 text-[#0F3D91]" />
              <span>{tr("Upload CSV (full_name,mobile,village_city,state)")}</span>
              <input type="file" accept=".csv" onChange={handleCsvUpload} className="hidden" />
            </label>
          </div>
        </div>
      )}
      <BulkImportWizardModal
        open={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        moduleName="CUSTOMERS"
        title="Customers Bulk Import (Excel)"
        onImported={loadCustomers}
      />
    </div>
  );
}

export default function CustomersPage() {
  return (
    <AppShell>
      {({ activeShop }) => <CustomersContent activeShop={activeShop} />}
    </AppShell>
  );
}
