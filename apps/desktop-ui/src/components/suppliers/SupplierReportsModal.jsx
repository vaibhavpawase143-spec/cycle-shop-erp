import { useEffect, useState } from 'react';
import { BarChart3, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatINR } from '../../utils/formatters';

export default function SupplierReportsModal({ open, onClose }) {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    apiClient
      .get('/suppliers/reports/outstanding')
      .then(({ data }) => setReport(data))
      .catch(() => setReport(null))
      .finally(() => setLoading(false));
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-4xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-[#0F3D91]" />
            <h3 className="text-sm font-bold text-slate-900">
              Supplier Outstanding, State-Wise &amp; Ageing Report
            </h3>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {loading || !report ? (
            <p className="text-slate-500 text-center py-10">Loading supplier outstanding analytics...</p>
          ) : (
            <>
              {/* Ageing Buckets */}
              <div>
                <h4 className="font-bold text-slate-700 uppercase text-[11px] mb-2">
                  Payable Ageing Buckets (Overdue Purchase Bills)
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(report.ageing || []).map((a) => (
                    <div key={a.bucket} className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                      <p className="text-slate-500 font-semibold">{a.bucket}</p>
                      <p className="text-base font-bold text-slate-900 mt-1">{formatINR(a.amount)}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* State-wise Summary */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 font-bold text-slate-700">
                    State-Wise Vendor Summary
                  </div>
                  <table className="w-full text-left">
                    <thead className="border-b border-slate-200 text-slate-500 text-[11px]">
                      <tr>
                        <th className="py-2 px-3">State</th>
                        <th className="py-2 px-3 text-right">Vendors</th>
                        <th className="py-2 px-3 text-right">Payable</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(report.state_summary || []).map((st) => (
                        <tr key={st.state}>
                          <td className="py-2 px-3 font-medium text-slate-800">{st.state}</td>
                          <td className="py-2 px-3 text-right">{st.supplier_count}</td>
                          <td className="py-2 px-3 text-right font-semibold text-slate-900">
                            {formatINR(st.total_payable)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Brand-wise Supplier Count */}
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 font-bold text-slate-700">
                    Brand-Wise Mapped Suppliers
                  </div>
                  {(report.brand_summary || []).length === 0 ? (
                    <p className="p-4 text-slate-500 text-center">No brands mapped yet.</p>
                  ) : (
                    <table className="w-full text-left">
                      <thead className="border-b border-slate-200 text-slate-500 text-[11px]">
                        <tr>
                          <th className="py-2 px-3">Brand</th>
                          <th className="py-2 px-3">Company</th>
                          <th className="py-2 px-3 text-right">Suppliers</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {report.brand_summary.map((b) => (
                          <tr key={b.brand_id}>
                            <td className="py-2 px-3 font-semibold text-[#0F3D91]">{b.brand_name}</td>
                            <td className="py-2 px-3 text-slate-600">{b.company_name}</td>
                            <td className="py-2 px-3 text-right font-semibold">{b.supplier_count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
