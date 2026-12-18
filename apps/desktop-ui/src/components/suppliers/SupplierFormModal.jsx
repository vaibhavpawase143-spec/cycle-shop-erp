import { useEffect, useState } from 'react';
import { AlertCircle, Building2, Landmark, Tags, X } from 'lucide-react';
import apiClient from '../../api/client';
import { emptyIfZero, sanitizeNumericInput } from '../../utils/numericInput';
import { extractFromGstin, INDIAN_STATES_AND_UTS } from '../../utils/indianStates';
import { useLanguage } from '../../i18n/LanguageContext';
import { REMAINING_STRINGS } from '../../i18n/remainingStrings';

const SUPPLIER_TYPES = ['Manufacturer', 'Distributor', 'Wholesaler', 'Importer', 'Other'];

const EMPTY_FORM = {
  parent_supplier_id: null,
  supplier_name: '',
  supplier_type: 'Distributor',
  branch_name: '',
  contact_person: '',
  mobile: '',
  whatsapp: '',
  email: '',
  address: '',
  state: 'Maharashtra',
  pincode: '',
  gstin: '',
  pan: '',
  msme_udyam_no: '',
  credit_days: '45',
  opening_balance: '',
  balance_type: 'PAYABLE',
  bank_details_json: {
    bank_name: '',
    account_holder: '',
    account_no: '',
    ifsc_code: '',
    branch: '',
    upi_id: '',
  },
  brand_mappings: [],
};

export default function SupplierFormModal({
  open,
  onClose,
  onSaved,
  initialSupplier = null,
  branchParent = null,
  companies = [],
  brands = [],
}) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].suppliers;
  const [tab, setTab] = useState('basic'); // 'basic' | 'bank' | 'brands'
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [selectedBrandId, setSelectedBrandId] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setTab('basic');

    if (initialSupplier) {
      setForm({
        parent_supplier_id: initialSupplier.parent_supplier_id || null,
        supplier_name: initialSupplier.supplier_name || initialSupplier.name || '',
        supplier_type: initialSupplier.supplier_type || 'Distributor',
        branch_name: initialSupplier.branch_name || '',
        contact_person: initialSupplier.contact_person || '',
        mobile: initialSupplier.mobile || initialSupplier.phone || '',
        whatsapp: initialSupplier.whatsapp || '',
        email: initialSupplier.email || '',
        address: initialSupplier.address || '',
        state: initialSupplier.state || 'Maharashtra',
        pincode: initialSupplier.pincode || '',
        gstin: initialSupplier.gstin || '',
        pan: initialSupplier.pan || '',
        msme_udyam_no: initialSupplier.msme_udyam_no || '',
        credit_days: emptyIfZero(initialSupplier.credit_days),
        opening_balance: emptyIfZero(initialSupplier.opening_balance),
        balance_type: initialSupplier.balance_type || 'PAYABLE',
        bank_details_json: {
          bank_name: initialSupplier.bank_details_json?.bank_name || initialSupplier.bank_name || '',
          account_holder: initialSupplier.bank_details_json?.account_holder || '',
          account_no: initialSupplier.bank_details_json?.account_no || initialSupplier.account_no || '',
          ifsc_code: initialSupplier.bank_details_json?.ifsc_code || initialSupplier.ifsc_code || '',
          branch: initialSupplier.bank_details_json?.branch || '',
          upi_id: initialSupplier.bank_details_json?.upi_id || initialSupplier.upi_id || '',
        },
        brand_mappings: (initialSupplier.mapped_brands || []).map((m) => ({
          company_id: m.company_id,
          company_name: m.company_name,
          brand_id: m.brand_id,
          brand_name: m.brand_name,
        })),
      });
    } else if (branchParent) {
      setForm({
        ...EMPTY_FORM,
        parent_supplier_id: branchParent.parent_supplier_id || branchParent.id,
        supplier_name: branchParent.supplier_name || '',
        supplier_type: branchParent.supplier_type || 'Distributor',
        pan: branchParent.pan || '',
        credit_days: branchParent.credit_days || 0,
        state: 'Gujarat',
        brand_mappings: (branchParent.mapped_brands || []).map((m) => ({
          company_id: m.company_id,
          company_name: m.company_name,
          brand_id: m.brand_id,
          brand_name: m.brand_name,
        })),
      });
    } else {
      setForm(EMPTY_FORM);
    }

    const activeComp = companies.find((c) => c.is_active !== false);
    setSelectedCompanyId(activeComp?.id || '');
    const activeBrand = brands.find((b) => b.company_id === activeComp?.id && b.is_active !== false);
    setSelectedBrandId(activeBrand?.id || '');
  }, [open, initialSupplier, branchParent, companies, brands]);

  if (!open) return null;

  function handleGstinChange(rawVal) {
    const val = rawVal.toUpperCase();
    const parsed = extractFromGstin(val);
    if (parsed) {
      setForm((prev) => ({
        ...prev,
        gstin: parsed.gstin,
        state: parsed.stateName || prev.state,
        pan: parsed.pan || prev.pan,
      }));
    } else {
      setForm((prev) => ({ ...prev, gstin: val }));
    }
  }

  function handleAddBrandMapping() {
    if (!selectedCompanyId || !selectedBrandId) return;
    const exists = form.brand_mappings.some(
      (m) => m.company_id === selectedCompanyId && m.brand_id === selectedBrandId
    );
    if (exists) return;
    const comp = companies.find((c) => c.id === selectedCompanyId);
    const br = brands.find((b) => b.id === selectedBrandId);
    if (!comp || !br) return;
    setForm((prev) => ({
      ...prev,
      brand_mappings: [
        ...prev.brand_mappings,
        {
          company_id: comp.id,
          company_name: comp.name,
          brand_id: br.id,
          brand_name: br.name,
        },
      ],
    }));
  }

  function handleRemoveBrandMapping(companyId, brandId) {
    setForm((prev) => ({
      ...prev,
      brand_mappings: prev.brand_mappings.filter(
        (m) => !(m.company_id === companyId && m.brand_id === brandId)
      ),
    }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const b = form.bank_details_json || {};
    const missing = [];
    if (!String(form.supplier_name || '').trim()) missing.push('Supplier Name');
    if (String(form.credit_days ?? '').trim() === '' || Number(form.credit_days) < 0) missing.push('Credit Days (MSME)');
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(String(form.gstin || '').trim().toUpperCase())) missing.push('Valid 15-char GSTIN');
    if (!String(form.msme_udyam_no || '').trim()) missing.push('MSME / Udyam No');
    if (!String(b.bank_name || '').trim()) missing.push('Bank Name');
    if (!/^\d{9,18}$/.test(String(b.account_no || '').replace(/\s+/g, ''))) missing.push('Account No (9-18 digits)');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(String(b.ifsc_code || '').trim().toUpperCase())) missing.push('Valid IFSC Code');
    if (!/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(String(b.upi_id || '').trim())) missing.push('Valid UPI ID');
    if (missing.length > 0) {
      setError(`Required (only Branch Name is optional): ${missing.join(', ')}`);
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...form,
        bank_name: b.bank_name,
        account_no: b.account_no,
        ifsc_code: b.ifsc_code,
        upi_id: b.upi_id,
        credit_days: Number(form.credit_days),
        opening_balance: Number(form.opening_balance) || 0,
        brand_mappings: form.brand_mappings.map((m) => ({
          company_id: m.company_id,
          brand_id: m.brand_id,
        })),
      };

      if (initialSupplier) {
        await apiClient.put(`/suppliers/${initialSupplier.id}`, payload);
      } else {
        await apiClient.post('/suppliers', payload);
      }
      onSaved();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save supplier');
    } finally {
      setSaving(false);
    }
  }

  const companyBrands = brands.filter(
    (b) => b.company_id === selectedCompanyId && b.is_active !== false
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {initialSupplier
                ? `Edit Supplier — ${initialSupplier.supplier_name}`
                : branchParent
                ? `Add New State Branch — ${branchParent.supplier_name}`
                : 'Add New Cycle / E-Cycle Supplier'}
            </h3>
            <p className="text-xs text-slate-500">
              GST state auto-detection, bank details &amp; company-brand links
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pt-3 flex gap-4 border-b border-slate-200 text-xs font-semibold">
          {[
            { id: 'basic', label: '1. Basic & Tax Info', icon: Building2 },
            { id: 'bank', label: '2. Bank & Opening Balance', icon: Landmark },
            { id: 'brands', label: `3. Company & Brands (${form.brand_mappings.length})`, icon: Tags },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`pb-2.5 inline-flex items-center gap-1.5 border-b-2 cursor-pointer ${
                  tab === item.id
                    ? 'border-[#0F3D91] text-[#0F3D91]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {tab === 'basic' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Supplier Legal / Trade Name *</label>
                <input
                  required
                  value={form.supplier_name}
                  onChange={(e) => setForm({ ...form, supplier_name: e.target.value })}
                  placeholder="e.g. Hero Cycles Distributors Pvt Ltd"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-[#0F3D91] focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Supplier Type</label>
                <select
                  value={form.supplier_type}
                  onChange={(e) => setForm({ ...form, supplier_type: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {SUPPLIER_TYPES.map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Branch / Depot Name</label>
                <input
                  value={form.branch_name}
                  onChange={(e) => setForm({ ...form, branch_name: e.target.value })}
                  placeholder="e.g. Pune Regional Depot / HO"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  GSTIN (15-Char — Auto-fills State &amp; PAN) <span className="text-red-600">*</span>
                </label>
                <input
                  maxLength={15}
                  value={form.gstin}
                  onChange={(e) => handleGstinChange(e.target.value)}
                  placeholder="e.g. 27AABCH1234D1Z9"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">State (Place of Supply) *</label>
                <select
                  required
                  value={form.state}
                  onChange={(e) => setForm({ ...form, state: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  {INDIAN_STATES_AND_UTS.map((s) => (
                    <option key={s.code} value={s.name}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">PAN Number</label>
                <input
                  maxLength={10}
                  value={form.pan}
                  onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                  placeholder="AABCH1234D"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  MSME Udyam Number <span className="text-red-600">*</span>
                </label>
                <input
                  value={form.msme_udyam_no}
                  onChange={(e) => setForm({ ...form, msme_udyam_no: e.target.value.toUpperCase() })}
                  placeholder="UDYAM-MH-26-0098112"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Contact Person</label>
                <input
                  value={form.contact_person}
                  onChange={(e) => setForm({ ...form, contact_person: e.target.value })}
                  placeholder="Manager / Sales Rep name"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mobile Number</label>
                <input
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  placeholder="98XXXXXXXX"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">WhatsApp Number</label>
                <input
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  placeholder="98XXXXXXXX"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="accounts@supplier.in"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Pincode</label>
                <input
                  maxLength={6}
                  value={form.pincode}
                  onChange={(e) => setForm({ ...form, pincode: e.target.value.replace(/\D/g, '') })}
                  placeholder="411030"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Credit Days (MSME) <span className="text-red-600">*</span>
                </label>
                <input
                  type="number"
                  min={0}
                  placeholder="0"
                  value={form.credit_days}
                  onChange={(e) => setForm({ ...form, credit_days: sanitizeNumericInput(e.target.value, { allowDecimal: false }) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Full Address</label>
                <textarea
                  rows={2}
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="MIDC Plot, Warehouse / Road, City"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
          )}

          {tab === 'bank' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Bank Name <span className="text-red-600">*</span>
                </label>
                <input
                  value={form.bank_details_json.bank_name}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bank_details_json: { ...form.bank_details_json, bank_name: e.target.value },
                    })
                  }
                  placeholder="e.g. HDFC Bank"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Account Holder Name</label>
                <input
                  value={form.bank_details_json.account_holder}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bank_details_json: { ...form.bank_details_json, account_holder: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Account Number <span className="text-red-600">*</span>
                </label>
                <input
                  value={form.bank_details_json.account_no}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bank_details_json: { ...form.bank_details_json, account_no: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  IFSC Code <span className="text-red-600">*</span>
                </label>
                <input
                  maxLength={11}
                  value={form.bank_details_json.ifsc_code}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bank_details_json: {
                        ...form.bank_details_json,
                        ifsc_code: e.target.value.toUpperCase(),
                      },
                    })
                  }
                  placeholder="HDFC0000123"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Bank Branch</label>
                <input
                  value={form.bank_details_json.branch}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bank_details_json: { ...form.bank_details_json, branch: e.target.value },
                    })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  UPI ID <span className="text-red-600">*</span>
                </label>
                <input
                  value={form.bank_details_json.upi_id}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      bank_details_json: { ...form.bank_details_json, upi_id: e.target.value },
                    })
                  }
                  placeholder="supplier@okicici"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Opening Balance (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0.00"
                  value={form.opening_balance}
                  onChange={(e) => setForm({ ...form, opening_balance: sanitizeNumericInput(e.target.value) })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Balance Type</label>
                <select
                  value={form.balance_type}
                  onChange={(e) => setForm({ ...form, balance_type: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="PAYABLE">PAYABLE (To Pay Supplier)</option>
                  <option value="ADVANCE">ADVANCE (Paid in Advance)</option>
                </select>
              </div>
            </div>
          )}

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
                    onClick={handleAddBrandMapping}
                    disabled={!selectedCompanyId || !selectedBrandId}
                    className="w-full rounded-lg bg-[#0F3D91] px-3 py-2 font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                  >
                    Link
                  </button>
                </div>
              </div>

              {form.brand_mappings.length === 0 ? (
                <p className="text-slate-500 text-center py-6 border border-dashed border-slate-200 rounded-xl">
                  No companies or brands linked yet. Add links from Module 4 Masters above.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {form.brand_mappings.map((m) => (
                    <span
                      key={`${m.company_id}-${m.brand_id}`}
                      className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-[#0F3D91]"
                    >
                      {m.company_name} &rarr; {m.brand_name}
                      <button
                        type="button"
                        onClick={() => handleRemoveBrandMapping(m.company_id, m.brand_id)}
                        className="text-blue-700 hover:text-red-600 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : initialSupplier ? 'Update Supplier' : 'Save Supplier'}
          </button>
        </div>
      </form>
    </div>
  );
}
