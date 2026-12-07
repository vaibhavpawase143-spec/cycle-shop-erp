import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Building2,
  Edit2,
  Eye,
  GitBranch,
  IndianRupee,
  Languages,
  MapPin,
  Plus,
  Power,
  Search,
  Truck,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { formatINR, formatINRCompact } from '../utils/formatters';
import { INDIAN_STATES_AND_UTS } from '../utils/indianStates';
import { SUPPLIER_STRINGS } from '../i18n/supplierStrings';
import SupplierFormModal from '../components/suppliers/SupplierFormModal';
import SupplierDetailDrawer from '../components/suppliers/SupplierDetailDrawer';
import SupplierReportsModal from '../components/suppliers/SupplierReportsModal';

const SUPPLIER_TYPES = ['Manufacturer', 'Distributor', 'Wholesaler', 'Importer', 'Other'];

function SuppliersContent({ activeShop }) {
  const [lang, setLang] = useState('en');
  const t = SUPPLIER_STRINGS[lang];

  const [suppliers, setSuppliers] = useState([]);
  const [kpis, setKpis] = useState({
    total_active_suppliers: 0,
    total_payable_outstanding: 0,
    msme_suppliers_count: 0,
    states_covered_count: 0,
  });
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  // Masters for brand filter & mapping
  const [companies, setCompanies] = useState([]);
  const [brands, setBrands] = useState([]);

  // Filters
  const [q, setQ] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [brandFilter, setBrandFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('true');

  // Modals / Drawers
  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [branchParent, setBranchParent] = useState(null);

  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedSupplierId, setSelectedSupplierId] = useState(null);
  const [reportsOpen, setReportsOpen] = useState(false);

  const shopId = activeShop?.id || '';

  const loadMasters = useCallback(async () => {
    try {
      const [compRes, brRes] = await Promise.all([
        apiClient.get('/masters/companies'),
        apiClient.get('/masters/brands'),
      ]);
      setCompanies(compRes.data.companies || []);
      setBrands(brRes.data.brands || []);
    } catch (_err) {
      // Masters might be empty initially
    }
  }, []);

  const loadSuppliers = useCallback(
    async ({ append = false, cursor = null } = {}) => {
      if (!shopId) return;
      setLoading(true);
      try {
        const { data } = await apiClient.get('/suppliers', {
          params: {
            q: q.trim() || undefined,
            state: stateFilter !== 'ALL' ? stateFilter : undefined,
            supplier_type: typeFilter !== 'ALL' ? typeFilter : undefined,
            brandId: brandFilter || undefined,
            is_active: statusFilter,
            cursor: cursor || undefined,
            limit: 25,
          },
        });
        setSuppliers((prev) => (append ? [...prev, ...(data.suppliers || [])] : data.suppliers || []));
        if (data.kpis) setKpis(data.kpis);
        setNextCursor(data.next_cursor || null);
        setHasMore(Boolean(data.has_more));
      } catch (_err) {
        if (!append) setSuppliers([]);
      } finally {
        setLoading(false);
      }
    },
    [shopId, q, stateFilter, typeFilter, brandFilter, statusFilter]
  );

  useEffect(() => {
    loadMasters();
  }, [loadMasters]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadSuppliers({ append: false, cursor: null });
    }, 180);
    return () => clearTimeout(timer);
  }, [loadSuppliers]);

  function openAddModal() {
    setEditingSupplier(null);
    setBranchParent(null);
    setFormModalOpen(true);
  }

  function openEditModal(sup) {
    setDetailOpen(false);
    setBranchParent(null);
    setEditingSupplier(sup);
    setFormModalOpen(true);
  }

  function openAddBranchModal(parentSup) {
    setDetailOpen(false);
    setEditingSupplier(null);
    setBranchParent(parentSup);
    setFormModalOpen(true);
  }

  function openDetail(supId) {
    setSelectedSupplierId(supId);
    setDetailOpen(true);
  }

  async function handleToggleStatus(sup) {
    const nextActive = !sup.is_active;
    try {
      await apiClient.patch(`/suppliers/${sup.id}/status`, { is_active: nextActive });
      loadSuppliers({ append: false, cursor: null });
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to update supplier status');
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F3D91]/10 text-[#0F3D91] flex items-center justify-center">
            <Truck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">{t.title}</h2>
            <p className="text-xs text-slate-500">{t.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLang((l) => (l === 'en' ? 'mr' : 'en'))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <Languages className="w-3.5 h-3.5 text-[#0F3D91]" />
            {lang === 'en' ? 'EN / मराठी' : 'मराठी / EN'}
          </button>

          <button
            type="button"
            onClick={() => setReportsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <BarChart3 className="w-3.5 h-3.5 text-[#0F3D91]" />
            {t.outstandingReport}
          </button>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.addSupplier.replace('+ ', '')}
          </button>
        </div>
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.activeSuppliers}</span>
            <Building2 className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">{kpis.total_active_suppliers}</p>
          <p className="text-[11px] text-slate-500">Active vendor accounts</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.payableOutstanding}</span>
            <IndianRupee className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">
            {formatINRCompact(kpis.total_payable_outstanding)}
          </p>
          <p className="text-[11px] text-slate-500">{formatINR(kpis.total_payable_outstanding)}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.msmeVendors}</span>
            <Award className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{kpis.msme_suppliers_count}</p>
          <p className="text-[11px] text-slate-500">Udyam compliant suppliers</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>{t.kpis.statesCovered}</span>
            <MapPin className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">{kpis.states_covered_count}</p>
          <p className="text-[11px] text-slate-500">CGST/SGST &amp; IGST supply states</p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-3 text-xs">
        <div className="md:col-span-4 relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 focus:border-[#0F3D91] focus:outline-none"
          />
        </div>

        <div className="md:col-span-2">
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="ALL">{t.allStates}</option>
            {INDIAN_STATES_AND_UTS.map((s) => (
              <option key={s.code} value={s.name}>{s.name}</option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="ALL">{t.allTypes}</option>
            {SUPPLIER_TYPES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="">{t.allBrands}</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
          >
            <option value="true">{t.activeOnly}</option>
            <option value="false">{t.inactiveOnly}</option>
            <option value="all">{t.allStatus}</option>
          </select>
        </div>
      </div>

      {/* Suppliers Data Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading && suppliers.length === 0 ? (
          <p className="text-xs text-slate-500 p-10 text-center">Loading suppliers...</p>
        ) : suppliers.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500 space-y-3">
            <p>No suppliers found matching the current filters.</p>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add First Supplier
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Supplier &amp; Branch</th>
                  <th className="py-3 px-4">State &amp; GSTIN</th>
                  <th className="py-3 px-4">Mapped Brands</th>
                  <th className="py-3 px-4">Contact</th>
                  <th className="py-3 px-4 text-right">Current Balance</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((sup) => (
                  <tr key={sup.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => openDetail(sup.id)}
                        className="text-left font-bold text-slate-900 hover:text-[#0F3D91] cursor-pointer"
                      >
                        {sup.supplier_name}
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          {sup.supplier_type}
                        </span>
                        {sup.branch_name && <span>&bull; {sup.branch_name}</span>}
                        {!sup.is_active && (
                          <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-700">
                            Inactive
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-800">
                        {sup.state} {sup.state_code ? `(${sup.state_code})` : ''}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {sup.gstin || 'Unregistered'}
                      </p>
                    </td>

                    <td className="py-3 px-4">
                      {(sup.mapped_brands || []).length === 0 ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {sup.mapped_brands.slice(0, 3).map((m) => (
                            <span
                              key={m.map_id}
                              className="rounded-full bg-blue-50 text-[#0F3D91] px-2 py-0.5 text-[10px] font-semibold"
                            >
                              {m.brand_name}
                            </span>
                          ))}
                          {sup.mapped_brands.length > 3 && (
                            <span className="text-[10px] text-slate-500">
                              +{sup.mapped_brands.length - 3} more
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-800">{sup.contact_person || '—'}</p>
                      <p className="font-mono text-[11px] text-slate-500">{sup.mobile || '—'}</p>
                    </td>

                    <td className="py-3 px-4 text-right">
                      <p
                        className={`font-bold ${
                          sup.current_balance_type === 'ADVANCE' ? 'text-emerald-700' : 'text-slate-900'
                        }`}
                      >
                        {formatINR(sup.current_outstanding)}
                      </p>
                      <p className="text-[10px] font-semibold text-slate-400">
                        {sup.current_balance_type}
                      </p>
                    </td>

                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          title="360° Supplier Profile"
                          onClick={() => openDetail(sup.id)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Edit Supplier"
                          onClick={() => openEditModal(sup)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Add State Branch"
                          onClick={() => openAddBranchModal(sup)}
                          className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-blue-50 hover:text-[#0F3D91] cursor-pointer"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title={sup.is_active ? 'Deactivate' : 'Reactivate'}
                          onClick={() => handleToggleStatus(sup)}
                          className={`p-1.5 rounded-lg border border-slate-200 cursor-pointer ${
                            sup.is_active
                              ? 'text-slate-600 hover:bg-red-50 hover:text-red-600'
                              : 'text-emerald-600 hover:bg-emerald-50'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {hasMore && (
          <div className="p-3 border-t border-slate-100 flex justify-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => loadSuppliers({ append: true, cursor: nextCursor })}
              className="rounded-lg border border-slate-300 px-4 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {loading ? 'Loading...' : 'Load More Suppliers'}
            </button>
          </div>
        )}
      </div>

      <SupplierFormModal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        onSaved={() => loadSuppliers({ append: false, cursor: null })}
        initialSupplier={editingSupplier}
        branchParent={branchParent}
        companies={companies}
        brands={brands}
      />

      <SupplierDetailDrawer
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        supplierId={selectedSupplierId}
        companies={companies}
        brands={brands}
        onAddBranch={openAddBranchModal}
        onEditSupplier={openEditModal}
        onChanged={() => loadSuppliers({ append: false, cursor: null })}
      />

      <SupplierReportsModal open={reportsOpen} onClose={() => setReportsOpen(false)} />
    </div>
  );
}

export default function SuppliersPage() {
  return (
    <AppShell>
      {({ activeShop }) => <SuppliersContent activeShop={activeShop} />}
    </AppShell>
  );
}
