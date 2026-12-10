import { useState } from 'react';
import { Download, FileCode2 } from 'lucide-react';
import { formatINR, formatIndianDate } from '../../utils/formatters';
import { downloadCsvFile } from '../../i18n/gstStrings';

export default function Gstr1Tab({ data, strings, onExportJson, exportingJson }) {
  const [subTab, setSubTab] = useState('b2b');

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
        {strings.noData}
      </div>
    );
  }

  const subTabs = [
    { key: 'b2b', label: strings.gstr1SubB2B, count: data.b2b?.length || 0 },
    { key: 'b2cl', label: strings.gstr1SubB2CL, count: data.b2cl?.length || 0 },
    { key: 'b2cs', label: strings.gstr1SubB2CS, count: data.b2cs?.length || 0 },
    { key: 'cdn', label: strings.gstr1SubCdn, count: (data.cdnr?.length || 0) + (data.cdnur?.length || 0) },
    { key: 'hsn', label: strings.gstr1SubHsn, count: data.hsn_summary?.length || 0 },
    { key: 'docs', label: strings.gstr1SubDocs, count: data.docs_issued?.length || 0 },
  ];

  const handleExportCsv = () => {
    if (subTab === 'b2b') {
      const rows = [];
      (data.b2b || []).forEach((g) => {
        (g.invoices || []).forEach((inv) => {
          rows.push([g.ctin, g.customer_name, inv.inum, inv.idt, inv.pos, inv.txval, inv.cgst, inv.sgst, inv.igst, inv.val]);
        });
      });
      downloadCsvFile(
        `GSTR1_B2B_${data.period_bounds?.fy || 'FY'}.csv`,
        ['Buyer GSTIN', 'Buyer Name', 'Invoice No', 'Date', 'POS', 'Taxable', 'CGST', 'SGST', 'IGST', 'Invoice Value'],
        rows
      );
    } else if (subTab === 'b2cl') {
      downloadCsvFile(
        `GSTR1_B2CL_${data.period_bounds?.fy || 'FY'}.csv`,
        ['Invoice No', 'Date', 'POS Code', 'State', 'Taxable', 'IGST', 'Invoice Value'],
        (data.b2cl || []).map((r) => [r.inum, r.idt, r.pos, r.pos_state, r.txval, r.igst, r.val])
      );
    } else if (subTab === 'b2cs') {
      downloadCsvFile(
        `GSTR1_B2CS_${data.period_bounds?.fy || 'FY'}.csv`,
        ['POS Code', 'State', 'Type', 'Rate %', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total Value'],
        (data.b2cs || []).map((r) => [r.pos_code, r.pos_state, r.supply_type, r.gst_rate, r.taxable_value, r.cgst_amount, r.sgst_amount, r.igst_amount, r.total_value])
      );
    } else if (subTab === 'cdn') {
      const allNotes = [...(data.cdnr || []), ...(data.cdnur || [])];
      downloadCsvFile(
        `GSTR1_CDN_${data.period_bounds?.fy || 'FY'}.csv`,
        ['Note No', 'Date', 'Original Invoice', 'Customer', 'GSTIN', 'Type', 'Refund Amount', 'Reason'],
        allNotes.map((n) => [n.note_no, n.note_date, n.orig_invoice_no, n.customer_name, n.customer_gstin || 'URP', n.note_type, n.refund_amount, n.reason || ''])
      );
    } else if (subTab === 'hsn') {
      downloadCsvFile(
        `GSTR1_HSN_${data.period_bounds?.fy || 'FY'}.csv`,
        ['HSN Code', 'UQC', 'Total Qty', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total Value'],
        (data.hsn_summary || []).map((h) => [h.hsn_code, h.uqc, h.total_qty, h.taxable_value, h.cgst_amount, h.sgst_amount, h.igst_amount, h.total_value])
      );
    } else {
      downloadCsvFile(
        `GSTR1_DOCS_${data.period_bounds?.fy || 'FY'}.csv`,
        ['Document Type', 'Sr. No From', 'Sr. No To', 'Total Issued', 'Cancelled', 'Net Issued'],
        (data.docs_issued || []).map((d) => [d.doc_type, d.from_serial, d.to_serial, d.total_issued, d.cancelled, d.net_issued])
      );
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {subTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                subTab === t.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${
                  subTab === t.key ? 'bg-slate-700 text-slate-100' : 'bg-white text-slate-600'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-3.5 h-3.5" />
            {strings.exportCsv}
          </button>
          <button
            type="button"
            onClick={onExportJson}
            disabled={exportingJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {strings.exportGstr1Json}
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {subTab === 'b2b' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">{strings.gstinBuyer}</th>
                  <th className="px-4 py-3 text-left">{strings.invoiceNo}</th>
                  <th className="px-4 py-3 text-left">{strings.date}</th>
                  <th className="px-4 py-3 text-center">{strings.pos}</th>
                  <th className="px-4 py-3 text-right">{strings.taxable}</th>
                  <th className="px-4 py-3 text-right">{strings.cgst}</th>
                  <th className="px-4 py-3 text-right">{strings.sgst}</th>
                  <th className="px-4 py-3 text-right">{strings.igst}</th>
                  <th className="px-4 py-3 text-right">{strings.invoiceValue}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.b2b || []).length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      {strings.noData}
                    </td>
                  </tr>
                ) : (
                  (data.b2b || []).flatMap((grp) =>
                    (grp.invoices || []).map((inv) => (
                      <tr key={inv.invoice_id || inv.inum} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5">
                          <div className="font-mono text-xs font-semibold text-indigo-700">{grp.ctin}</div>
                          <div className="text-xs text-slate-600">{grp.customer_name}</div>
                        </td>
                        <td className="px-4 py-2.5 font-medium text-slate-800">{inv.inum}</td>
                        <td className="px-4 py-2.5 text-slate-600">{formatIndianDate(inv.idt)}</td>
                        <td className="px-4 py-2.5 text-center font-mono text-xs">{inv.pos}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(inv.txval)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(inv.cgst)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(inv.sgst)}</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(inv.igst)}</td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(inv.val)}</td>
                      </tr>
                    ))
                  )
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'b2cl' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Invoice No</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Place of Supply</th>
                  <th className="px-4 py-3 text-right">Taxable Value</th>
                  <th className="px-4 py-3 text-right">IGST</th>
                  <th className="px-4 py-3 text-right">Invoice Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.b2cl || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {strings.noData}
                    </td>
                  </tr>
                ) : (
                  (data.b2cl || []).map((r) => (
                    <tr key={r.invoice_id || r.inum} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium">{r.inum}</td>
                      <td className="px-4 py-2.5">{formatIndianDate(r.idt)}</td>
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-xs mr-1.5 text-slate-500">{r.pos}</span>
                        {r.pos_state}
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.txval)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.igst)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(r.val)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'b2cs' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">State / POS</th>
                  <th className="px-4 py-3 text-center">Supply Type</th>
                  <th className="px-4 py-3 text-right">GST Rate</th>
                  <th className="px-4 py-3 text-right">Taxable Value</th>
                  <th className="px-4 py-3 text-right">CGST</th>
                  <th className="px-4 py-3 text-right">SGST</th>
                  <th className="px-4 py-3 text-right">IGST</th>
                  <th className="px-4 py-3 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.b2cs || []).length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {strings.noData}
                    </td>
                  </tr>
                ) : (
                  (data.b2cs || []).map((r, i) => (
                    <tr key={`${r.pos_code}-${r.gst_rate}-${i}`} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <span className="font-mono text-xs text-slate-500 mr-1.5">{r.pos_code}</span>
                        <span className="font-medium text-slate-800">{r.pos_state}</span>
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                          {r.supply_type}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{r.gst_rate}%</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.taxable_value)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.cgst_amount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.sgst_amount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(r.igst_amount)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(r.total_value)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'cdn' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Table</th>
                  <th className="px-4 py-3 text-left">Note No</th>
                  <th className="px-4 py-3 text-left">Note Date</th>
                  <th className="px-4 py-3 text-left">Orig. Invoice</th>
                  <th className="px-4 py-3 text-left">Customer / GSTIN</th>
                  <th className="px-4 py-3 text-right">Note Value</th>
                  <th className="px-4 py-3 text-left">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.cdnr || []).length + (data.cdnur || []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      {strings.noData}
                    </td>
                  </tr>
                ) : (
                  [
                    ...(data.cdnr || []).map((n) => ({ ...n, grp: 'CDNR' })),
                    ...(data.cdnur || []).map((n) => ({ ...n, grp: 'CDNUR' })),
                  ].map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5">
                        <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-xs font-semibold">
                          {n.grp}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium">{n.note_no}</td>
                      <td className="px-4 py-2.5">{formatIndianDate(n.note_date)}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{n.orig_invoice_no}</td>
                      <td className="px-4 py-2.5">
                        <div>{n.customer_name}</div>
                        <div className="font-mono text-xs text-slate-500">{n.customer_gstin || 'Unregistered'}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(n.refund_amount)}</td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">{n.reason || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'hsn' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">HSN Code</th>
                  <th className="px-4 py-3 text-center">UQC</th>
                  <th className="px-4 py-3 text-right">Total Qty</th>
                  <th className="px-4 py-3 text-right">Taxable Value</th>
                  <th className="px-4 py-3 text-right">CGST</th>
                  <th className="px-4 py-3 text-right">SGST</th>
                  <th className="px-4 py-3 text-right">IGST</th>
                  <th className="px-4 py-3 text-right">Total Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.hsn_summary || []).length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      {strings.noData}
                    </td>
                  </tr>
                ) : (
                  (data.hsn_summary || []).map((h) => (
                    <tr key={h.hsn_code} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">{h.hsn_code}</td>
                      <td className="px-4 py-2.5 text-center">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 text-xs font-semibold">
                          {h.uqc || 'PCS'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums font-medium">{h.total_qty}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(h.taxable_value)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(h.cgst_amount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(h.sgst_amount)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(h.igst_amount)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{formatINR(h.total_value)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {subTab === 'docs' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600 uppercase">
                <tr>
                  <th className="px-4 py-3 text-left">Nature of Document</th>
                  <th className="px-4 py-3 text-left">Sr. No From</th>
                  <th className="px-4 py-3 text-left">Sr. No To</th>
                  <th className="px-4 py-3 text-right">Total Issued</th>
                  <th className="px-4 py-3 text-right">Cancelled</th>
                  <th className="px-4 py-3 text-right">Net Issued</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data.docs_issued || []).length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {strings.noData}
                    </td>
                  </tr>
                ) : (
                  (data.docs_issued || []).map((d) => (
                    <tr key={d.doc_type} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-medium text-slate-800">{d.doc_type}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{d.from_serial}</td>
                      <td className="px-4 py-2.5 font-mono text-xs">{d.to_serial}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{d.total_issued}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-rose-600">{d.cancelled}</td>
                      <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-700">{d.net_issued}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
