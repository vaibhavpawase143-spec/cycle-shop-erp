import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Eye, FileText, Plus, Printer, X } from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { formatINR, formatIndianDate } from '../utils/formatters';
import { sanitizeNumericInput } from '../utils/numericInput';
import { useLanguage } from '../i18n/LanguageContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';
import QuotationPrintModal from '../components/sales/QuotationPrintModal';

function QuotationsContent({ activeShop }) {
  const { language } = useLanguage();
  const s = REMAINING_STRINGS[language].quotations;
  const tr = (value) => remainingText(s, value);
  const navigate = useNavigate();
  const shopId = activeShop?.id || '';

  const [quotations, setQuotations] = useState([]);
  const [variants, setVariants] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [availableUnits, setAvailableUnits] = useState([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [qForm, setQForm] = useState({
    customer_id: '',
    valid_until: '',
    notes: '',
    items: [{ variant_id: '', qty: 1, selling_price: '', gst_rate: '5' }],
  });

  const [convertModal, setConvertModal] = useState(null); // quotation object
  const [selectedUnits, setSelectedUnits] = useState({});
  const [converting, setConverting] = useState(false);
  const [previewQuotation, setPreviewQuotation] = useState(null);
  const [autoPrintQuotation, setAutoPrintQuotation] = useState(false);

  const loadAll = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    try {
      const [qRes, vRes, cRes, uRes] = await Promise.all([
        apiClient.get('/sales/quotations'),
        apiClient.get('/masters/variants'),
        apiClient.get('/sales/customers-quick'),
        apiClient.get('/sales/available-units'),
      ]);
      setQuotations(qRes.data.quotations || []);
      setVariants(vRes.data.variants || []);
      setCustomers(cRes.data.customers || []);
      setAvailableUnits(uRes.data.units || []);
    } catch (_err) {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [shopId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleCreateQuotation(e) {
    e.preventDefault();
    try {
      const items = qForm.items
        .filter((it) => it.variant_id)
        .map((it) => {
          const v = variants.find((item) => item.id === it.variant_id);
          return {
            variant_id: it.variant_id,
            model_name: v?.model_name || '',
            sku: v?.sku_code || v?.sku || '',
            qty: Number(it.qty) || 1,
            selling_price: Number(it.selling_price) || 0,
            gst_rate: Number(it.gst_rate) || 5,
          };
        });
      await apiClient.post('/sales/quotations', {
        customer_id: qForm.customer_id || undefined,
        is_walkin: !qForm.customer_id,
        valid_until: qForm.valid_until || undefined,
        notes: qForm.notes,
        items,
      });
      setCreateOpen(false);
      loadAll();
    } catch (err) {
      alert(err.response?.data?.error || tr("Failed to create quotation"));
    }
  }

  async function handleConvert(e) {
    e.preventDefault();
    if (!convertModal) return;
    setConverting(true);
    try {
      const items = (convertModal.items_json || []).map((it, idx) => ({
        cycle_unit_id: selectedUnits[idx],
        selling_price: Number(it.selling_price) || 0,
        gst_rate: Number(it.gst_rate) || 5,
      }));
      if (items.some((i) => !i.cycle_unit_id)) {
        alert(tr("Please select an available Frame Number for every item."));
        setConverting(false);
        return;
      }

      await apiClient.post(`/sales/quotations/${convertModal.id}/convert`, {
        invoice_type: 'RETAIL',
        billing_mode: 'GST',
        items,
      });
      setConvertModal(null);
      navigate('/sales');
    } catch (err) {
      alert(err.response?.data?.error || tr("Failed to convert quotation"));
    } finally {
      setConverting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/sales" className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <h2 className="text-base font-bold text-slate-900">{s.title}</h2>
            <p className="text-xs text-slate-500">{s.subtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" /> {s.newQuotation}
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {loading ? (
          <p className="text-xs text-slate-500 p-10 text-center">{tr("Loading quotations...")}</p>
        ) : quotations.length === 0 ? (
          <p className="text-xs text-slate-500 p-10 text-center">{tr("No quotations created yet.")}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">{tr("Quotation #")}</th>
                  <th className="py-3 px-4">{tr("Customer")}</th>
                  <th className="py-3 px-4">{tr("Date & Validity")}</th>
                  <th className="py-3 px-4">{tr("Items")}</th>
                  <th className="py-3 px-4 text-right">{tr("Estimate Total")}</th>
                  <th className="py-3 px-4">{tr("Status")}</th>
                  <th className="py-3 px-4 text-right">{tr("Action")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {quotations.map((q) => (
                  <tr key={q.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono font-bold text-[#0F3D91]">{q.quotation_no}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{q.customer_name}</p>
                      <p className="text-[11px] text-slate-500">{q.customer_mobile}</p>
                    </td>
                    <td className="py-3 px-4">
                      <p>{formatIndianDate(q.quotation_date)}</p>
                      {q.valid_until && <p className="text-[11px] text-slate-500">{tr("Valid till")}{' '}{formatIndianDate(q.valid_until)}</p>}
                    </td>
                    <td className="py-3 px-4">
                      {(q.items_json || []).map((it, i) => (
                        <p key={i} className="text-[11px]">
                          {it.model_name || it.sku} ({it.qty} PCS)
                        </p>
                      ))}
                    </td>
                    <td className="py-3 px-4 text-right font-bold">{formatINR(q.grand_total)}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          q.status === 'OPEN'
                            ? 'bg-blue-50 text-[#0F3D91]'
                            : q.status === 'CONVERTED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {tr(q.status)}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setAutoPrintQuotation(false);
                          setPreviewQuotation(q);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Eye className="w-3 h-3" /> {tr("Preview")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAutoPrintQuotation(true);
                          setPreviewQuotation(q);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
                      >
                        <Printer className="w-3 h-3" /> {tr("Print")}
                      </button>
                      {q.status === 'OPEN' && (
                        <button
                          type="button"
                          onClick={() => {
                            setConvertModal(q);
                            setSelectedUnits({});
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                        >{tr("Convert to Bill")}<ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Quotation Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={() => setCreateOpen(false)}>
          <form
            onSubmit={handleCreateQuotation}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-[#0F3D91]" />{tr("New Cycle Quotation")}</h3>
              <button type="button" onClick={() => setCreateOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Customer (Optional)")}</label>
                <select
                  value={qForm.customer_id}
                  onChange={(e) => setQForm({ ...qForm, customer_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="">{tr("Walk-in Customer")}</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>{c.full_name} ({c.mobile})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{tr("Valid Until")}</label>
                <input
                  type="date"
                  value={qForm.valid_until}
                  onChange={(e) => setQForm({ ...qForm, valid_until: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block font-semibold text-slate-700">{tr("Cycle Variant & Quoted Price")}</label>
              {qForm.items.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    required
                    value={it.variant_id}
                    onChange={(e) => {
                      const v = variants.find((item) => item.id === e.target.value);
                      setQForm((prev) => ({
                        ...prev,
                        items: prev.items.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                variant_id: e.target.value,
                                selling_price: Number(v?.default_selling_price || v?.mrp || 0),
                                gst_rate: Number(v?.default_gst_rate ?? 5),
                              }
                            : row
                        ),
                      }));
                    }}
                    className="col-span-7 rounded-lg border border-slate-300 px-2 py-1.5"
                  >
                    <option value="">{tr("Select Variant")}</option>
                    {variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.model_name} — {v.sku_code || v.sku} ({v.color})
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={it.selling_price}
                    onChange={(e) =>
                      setQForm((prev) => ({
                        ...prev,
                        items: prev.items.map((row, i) => (i === idx ? { ...row, selling_price: sanitizeNumericInput(e.target.value) } : row)),
                      }))
                    }
                    className="col-span-3 rounded-lg border border-slate-300 px-2 py-1.5"
                    placeholder={tr("Price ₹")}
                  />
                  <input
                    type="number"
                    min={0}
                    value={it.gst_rate}
                    onChange={(e) =>
                      setQForm((prev) => ({
                        ...prev,
                        items: prev.items.map((row, i) => (i === idx ? { ...row, gst_rate: sanitizeNumericInput(e.target.value) } : row)),
                      }))
                    }
                    className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5"
                    placeholder={tr("GST %")}
                  />
                </div>
              ))}
            </div>

            <textarea
              rows={2}
              value={qForm.notes}
              onChange={(e) => setQForm({ ...qForm, notes: e.target.value })}
              placeholder={tr("Quotation notes...")}
              className="w-full rounded-lg border border-slate-300 px-3 py-2"
            />

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold cursor-pointer">{tr("Cancel")}</button>
              <button type="submit" className="rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white cursor-pointer">{tr("Save Quotation")}</button>
            </div>
          </form>
        </div>
      )}

      {/* Convert to Bill Modal */}
      {convertModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={() => setConvertModal(null)}>
          <form
            onSubmit={handleConvert}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full p-5 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{tr("Convert")}{convertModal.quotation_no}{tr("to Live Invoice")}</h3>
              <button type="button" onClick={() => setConvertModal(null)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {(convertModal.items_json || []).map((it, idx) => {
                const matchingUnits = availableUnits.filter(
                  (u) => !it.variant_id || u.variant_id === it.variant_id
                );
                return (
                  <div key={idx} className="rounded-lg border border-slate-200 p-3 space-y-1.5">
                    <p className="font-bold text-slate-900">
                      {it.model_name || it.sku} — {formatINR(it.selling_price)}
                    </p>
                    <select
                      required
                      value={selectedUnits[idx] || ''}
                      onChange={(e) => setSelectedUnits({ ...selectedUnits, [idx]: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 font-mono"
                    >
                      <option value="">{tr("Assign Available Frame Number *")}</option>
                      {matchingUnits.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.frame_number} ({u.model_name} • {u.color})
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setConvertModal(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold cursor-pointer">{tr("Cancel")}</button>
              <button
                type="submit"
                disabled={converting}
                className="rounded-lg bg-emerald-600 px-4 py-1.5 font-semibold text-white hover:bg-emerald-700 cursor-pointer"
              >
                {converting ? tr("Converting...") : tr("Confirm & Generate Invoice")}
              </button>
            </div>
          </form>
        </div>
      )}

      <QuotationPrintModal
        open={Boolean(previewQuotation)}
        onClose={() => {
          setPreviewQuotation(null);
          setAutoPrintQuotation(false);
        }}
        data={previewQuotation}
        activeShop={activeShop}
        autoPrint={autoPrintQuotation}
      />
    </div>
  );
}

export default function QuotationsPage() {
  return (
    <AppShell>
      {({ activeShop }) => <QuotationsContent activeShop={activeShop} />}
    </AppShell>
  );
}
