import { useState } from 'react';
import { Search, ShieldCheck, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatIndianDate } from '../../utils/formatters';
import { useLanguage } from '../../i18n/LanguageContext';

export default function WarrantyCheckDrawer({ open, onClose }) {
  const { language } = useLanguage();
  const mr = language === 'mr';
  const [frameNo, setFrameNo] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  if (!open) return null;

  async function handleCheck(e) {
    e.preventDefault();
    if (!frameNo.trim()) return;
    setLoading(true);
    try {
      const { data } = await apiClient.get('/sales/warranty/check', {
        params: { frameNo: frameNo.trim() },
      });
      setResult(data);
    } catch (_err) {
      setResult({ found: false, warranties: [] });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex justify-end" onClick={onClose}>
      <div
        className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">{mr ? 'त्वरित वॉरंटी वैधता तपासणी' : 'Instant Warranty Validity Lookup'}</h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs flex-1 overflow-y-auto">
          <form onSubmit={handleCheck} className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={frameNo}
                onChange={(e) => setFrameNo(e.target.value.toUpperCase())}
                placeholder={mr ? 'फ्रेम क्रमांक लिहा (उदा. HSN26-2026-0001)' : 'Enter Frame Number (e.g. HSN26-2026-0001)'}
                className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2 font-mono uppercase"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-[#0F3D91] px-4 py-2 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              {loading ? '...' : (mr ? 'तपासा' : 'Check')}
            </button>
          </form>

          {result && !result.found && (
            <p className="text-center text-slate-500 py-6 border border-dashed border-slate-200 rounded-xl">
              {mr ? 'या फ्रेम क्रमांकासह सायकल नग सापडला नाही.' : 'No cycle unit found with that Frame Number.'}
            </p>
          )}

          {result?.found && (
            <div className="space-y-3">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                <p className="font-mono font-bold text-sm text-[#0F3D91]">{result.unit.frame_number}</p>
                <p className="font-semibold text-slate-900">
                  {result.unit.brand_name} {result.unit.model_name} ({result.unit.sku})
                </p>
                <p className="text-[11px] text-slate-500">
                  {mr ? 'स्थिती: ' : 'Status: '}<strong>{result.unit.status}</strong>
                  {result.unit.battery_no ? ` • ${mr ? 'बॅटरी:' : 'Battery:'} ${result.unit.battery_no}` : ''}
                </p>
              </div>

              {(result.warranties || []).length === 0 ? (
                <p className="text-slate-500 text-center py-4">
                  {mr ? 'हा नग अजून विकला नाही किंवा सक्रिय वॉरंटी नोंद नाही.' : 'Unit is not sold yet or has no active warranty records.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {result.warranties.map((w) => (
                    <div key={w.id} className="rounded-xl border border-slate-200 p-3 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900">{w.warranty_type.replace(/_/g, ' ')}</span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            w.status === 'ACTIVE' && w.days_remaining > 0
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {w.status === 'ACTIVE' && w.days_remaining > 0 ? `${w.days_remaining}d left` : w.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600">
                        {mr ? 'ग्राहक: ' : 'Customer: '}{w.customer_name || '—'} ({w.customer_mobile || '—'})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {mr ? 'पावती: ' : 'Invoice: '}{w.invoice_no || '—'} &bull; {mr ? 'वैध ' : 'Valid '}{formatIndianDate(w.start_date)} {mr ? 'ते ' : 'to '}
                        {formatIndianDate(w.end_date || w.expiry_date)}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
