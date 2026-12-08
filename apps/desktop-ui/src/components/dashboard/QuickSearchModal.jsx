import { useEffect, useRef, useState } from 'react';
import { Bike, FileText, Search, User, X, Tag } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR, formatIndianDate } from '../../utils/formatters';

export default function QuickSearchModal({ open, onClose, shopId }) {
  const inputRef = useRef(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState({
    frames: [],
    invoices: [],
    customers: [],
    models: [],
  });

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 40);
    } else {
      setQuery('');
      setResults({ frames: [], invoices: [], customers: [], models: [] });
    }
  }, [open]);

  useEffect(() => {
    if (!open || !shopId) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults({ frames: [], invoices: [], customers: [], models: [] });
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const { data } = await apiClient.get('/dashboard/quick-search', {
          params: { shopId, q: trimmed },
        });
        setResults(data);
      } catch (_err) {
        setResults({ frames: [], invoices: [], customers: [], models: [] });
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [query, open, shopId]);

  if (!open) return null;

  const totalHits =
    (results.frames?.length || 0) +
    (results.invoices?.length || 0) +
    (results.customers?.length || 0) +
    (results.models?.length || 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex items-start justify-center pt-16 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
          <Search className="w-4 h-4 text-[#0F3D91]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Frame No, Battery/Motor No, Invoice #, Customer, or Model..."
            className="w-full text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-4 space-y-4">
          {!query.trim() && (
            <p className="text-xs text-slate-500 text-center py-6">
              Type a frame number (e.g. <code className="font-mono">HSN26</code>), customer name, mobile, invoice number, or model name.
            </p>
          )}

          {loading && (
            <p className="text-xs text-slate-500 text-center py-6">Searching shop records...</p>
          )}

          {!loading && query.trim() && totalHits === 0 && (
            <p className="text-xs text-slate-500 text-center py-6">
              No matching records found for &ldquo;{query.trim()}&rdquo;.
            </p>
          )}

          {!loading && results.frames?.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <Bike className="w-3.5 h-3.5" />
                Cycle Units &amp; Frame Numbers
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {results.frames.map((f) => (
                  <div key={f.id} className="px-3 py-2.5 flex items-center justify-between text-xs bg-white hover:bg-slate-50">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {f.frame_number}{' '}
                        <span className="text-slate-500 font-normal">&bull; {f.model_name}</span>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        SKU: {f.sku} {f.color ? `• ${f.color}` : ''} {f.battery_no ? `• Battery: ${f.battery_no}` : ''}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold bg-blue-50 text-[#0F3D91]">
                        {f.status}
                      </span>
                      <p className="text-[11px] font-semibold text-slate-700 mt-0.5">
                        {formatINR(f.selling_price || f.mrp)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loading && results.invoices?.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5" />
                Sales Invoices
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {results.invoices.map((inv) => (
                  <div key={inv.id} className="px-3 py-2.5 flex items-center justify-between text-xs bg-white hover:bg-slate-50">
                    <div>
                      <p className="font-semibold text-slate-900">{inv.invoice_number}</p>
                      <p className="text-[11px] text-slate-500">
                        {inv.customer_name || 'Walk-in'} &bull; {formatIndianDate(inv.invoice_date)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-slate-900">{formatINR(inv.total_amount)}</p>
                      <span className="text-[10px] font-semibold text-slate-500">{inv.payment_status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loading && results.customers?.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5" />
                Customers
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {results.customers.map((c) => (
                  <div key={c.id} className="px-3 py-2.5 flex items-center justify-between text-xs bg-white hover:bg-slate-50">
                    <div>
                      <p className="font-semibold text-slate-900">{c.name}</p>
                      <p className="text-[11px] text-slate-500">{c.city || c.state || 'Local Customer'}</p>
                    </div>
                    <span className="font-mono text-slate-700">{c.phone}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loading && results.models?.length > 0 && (
            <div>
              <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5" />
                Cycle Models &amp; Variants
              </h4>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                {results.models.map((m, idx) => (
                  <div key={`${m.id}-${m.sku || idx}`} className="px-3 py-2.5 flex items-center justify-between text-xs bg-white hover:bg-slate-50">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {m.model_name}
                        {m.is_e_cycle && (
                          <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            E-Cycle
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {m.brand_name} &bull; {m.sku || 'No SKU'} {m.wheel_size ? `• ${m.wheel_size}` : ''}
                      </p>
                    </div>
                    <span className="font-semibold text-slate-800">{formatINR(m.mrp)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>Complete Bicycles &amp; E-Cycles (PCS)</span>
          <span>Press ESC to close</span>
        </div>
      </div>
    </div>
  );
}
