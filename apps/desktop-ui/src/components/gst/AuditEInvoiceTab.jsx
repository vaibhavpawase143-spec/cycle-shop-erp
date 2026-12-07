import { useEffect, useState } from 'react';
import { Code2, Copy, Eye, ShieldCheck, X } from 'lucide-react';
import apiClient from '../../api/client';
import { formatDateTime, formatINR, formatIndianDate } from '../../utils/formatters';

export default function AuditEInvoiceTab({ auditLogs, gstr1, onPreviewEInvoice, strings }) {
  const [recentInvoices, setRecentInvoices] = useState([]);
  const [diffModalLog, setDiffModalLog] = useState(null);
  const [einvoiceModal, setEinvoiceModal] = useState(null);
  const [loadingInvId, setLoadingInvId] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient
      .get('/sales/invoices', { params: { limit: 15 } })
      .then((res) => {
        if (active) {
          setRecentInvoices(res.data?.invoices || res.data?.data || []);
        }
      })
      .catch(() => {
        if (active) setRecentInvoices([]);
      });
    return () => {
      active = false;
    };
  }, []);

  // Merge B2B invoices from GSTR-1 with recent invoices so user always has selectable invoices
  const b2bList = (gstr1?.b2b || []).flatMap((grp) =>
    (grp.invoices || []).map((inv) => ({
      id: inv.invoice_id,
      invoice_no: inv.inum,
      invoice_date: inv.idt,
      customer_name: grp.customer_name,
      customer_gstin: grp.ctin,
      grand_total: inv.val,
      is_b2b: true,
    }))
  );

  const invoiceMap = new Map();
  b2bList.forEach((b) => invoiceMap.set(b.id, b));
  recentInvoices.forEach((r) => {
    if (!invoiceMap.has(r.id)) {
      invoiceMap.set(r.id, {
        id: r.id,
        invoice_no: r.invoice_no || r.invoice_number,
        invoice_date: r.invoice_date,
        customer_name: r.customer_name || 'Walk-in Customer',
        customer_gstin: r.customer_gstin || null,
        grand_total: r.grand_total || r.total_amount || 0,
        is_b2b: Boolean(r.customer_gstin),
      });
    }
  });
  const invoiceChoices = Array.from(invoiceMap.values()).slice(0, 20);

  const handleOpenPreview = async (invId) => {
    setLoadingInvId(invId);
    try {
      const payload = await onPreviewEInvoice(invId);
      setEinvoiceModal(payload);
      setCopied(false);
    } catch (err) {
      alert(err?.response?.data?.message || err.message || 'Unable to generate E-Invoice JSON');
    } finally {
      setLoadingInvId(null);
    }
  };

  const handleCopyJson = () => {
    if (!einvoiceModal) return;
    navigator.clipboard?.writeText(JSON.stringify(einvoiceModal.nic_payload, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* E-Invoice & E-Way Bill Schema Preview */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-sm text-slate-800">{strings.einvoiceTitle}</h3>
            <p className="text-xs text-slate-500">
              NIC v1.1 JSON Schema (B2B E-Invoice / IRN & E-Way Bill for inter/intra-state consignments ≥ ₹50,000)
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-700 text-xs font-medium">
            <ShieldCheck className="w-3.5 h-3.5" /> NIC v1.1 Ready
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Invoice No</th>
                <th className="px-4 py-2.5 text-left">Date</th>
                <th className="px-4 py-2.5 text-left">Customer / GSTIN</th>
                <th className="px-4 py-2.5 text-right">Invoice Value</th>
                <th className="px-4 py-2.5 text-center">E-Way / B2B</th>
                <th className="px-4 py-2.5 text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoiceChoices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    {strings.noData}
                  </td>
                </tr>
              ) : (
                invoiceChoices.map((inv) => {
                  const needsEway = Number(inv.grand_total || 0) >= 50000;
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-800">{inv.invoice_no}</td>
                      <td className="px-4 py-2.5">{formatIndianDate(inv.invoice_date)}</td>
                      <td className="px-4 py-2.5">
                        <div>{inv.customer_name}</div>
                        <div className="font-mono text-xs text-slate-500">
                          {inv.customer_gstin || 'URP (Retail)'}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                        {formatINR(inv.grand_total)}
                      </td>
                      <td className="px-4 py-2.5 text-center space-x-1">
                        {inv.is_b2b && (
                          <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold">
                            B2B IRN
                          </span>
                        )}
                        {needsEway && (
                          <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 text-[11px] font-semibold">
                            E-Way Req
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={loadingInvId === inv.id}
                          onClick={() => handleOpenPreview(inv.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Code2 className="w-3.5 h-3.5" />
                          {loadingInvId === inv.id ? 'Loading...' : strings.previewJsonBtn}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Trail */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-semibold text-sm text-slate-800">
          {strings.auditTrailTitle}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 border-b border-slate-200 text-xs text-slate-600 uppercase">
              <tr>
                <th className="px-4 py-2.5 text-left">Timestamp</th>
                <th className="px-4 py-2.5 text-left">Module</th>
                <th className="px-4 py-2.5 text-left">Action</th>
                <th className="px-4 py-2.5 text-left">User</th>
                <th className="px-4 py-2.5 text-left">Record ID</th>
                <th className="px-4 py-2.5 text-right">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(auditLogs || []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    {strings.noData}
                  </td>
                </tr>
              ) : (
                (auditLogs || []).map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTime(log.created_at)}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-semibold">
                        {log.module_name || 'GST'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{log.action_type}</td>
                    <td className="px-4 py-2.5 text-slate-600">{log.user_name || 'System'}</td>
                    <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                      {log.record_id ? `${String(log.record_id).slice(0, 8)}...` : '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => setDiffModalLog(log)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs text-slate-700 hover:bg-slate-100"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {strings.viewDiffBtn}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* E-Invoice JSON Modal */}
      {einvoiceModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-800">NIC E-Invoice JSON Schema (v1.1)</h3>
                <p className="text-xs text-slate-500">
                  Status: {einvoiceModal.einvoice_status} · IRN: {einvoiceModal.irn || 'Not Generated'} · E-Way:{' '}
                  {einvoiceModal.eway_bill_no || 'N/A'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyJson}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copied ? 'Copied!' : 'Copy JSON'}
                </button>
                <button
                  type="button"
                  onClick={() => setEinvoiceModal(null)}
                  className="p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <pre className="p-5 bg-slate-950 text-emerald-300 text-xs font-mono overflow-auto flex-1">
              {JSON.stringify(einvoiceModal.nic_payload, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {/* Audit Diff Modal */}
      {diffModalLog && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-slate-800">
                  Audit Diff: {diffModalLog.action_type}
                </h3>
                <p className="text-xs text-slate-500">
                  {formatDateTime(diffModalLog.created_at)} · {diffModalLog.user_name || 'System'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDiffModalLog(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 overflow-auto flex-1">
              <div>
                <div className="text-xs font-semibold text-rose-700 mb-1">Before (old_value_json)</div>
                <pre className="p-3 rounded-lg bg-slate-950 text-rose-200 text-xs font-mono overflow-auto max-h-80">
                  {JSON.stringify(diffModalLog.old_value_json || null, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-xs font-semibold text-emerald-700 mb-1">After (new_value_json)</div>
                <pre className="p-3 rounded-lg bg-slate-950 text-emerald-200 text-xs font-mono overflow-auto max-h-80">
                  {JSON.stringify(diffModalLog.new_value_json || null, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
