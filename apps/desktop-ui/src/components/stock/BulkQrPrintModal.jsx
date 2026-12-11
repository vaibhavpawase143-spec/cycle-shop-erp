import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Printer, QrCode, X } from 'lucide-react';
import { buildUnitQrPayload } from '../../utils/barcodeAndWhatsapp';
import { useNotifications } from '../../context/NotificationContext';

const FORMATS = [
  { id: 'thermal-50x30', label: 'Thermal Roll (50mm × 30mm)', widthMm: 50, heightMm: 30 },
  { id: 'thermal-38x25', label: 'Thermal Roll (38mm × 25mm)', widthMm: 38, heightMm: 25 },
  { id: 'a4-grid', label: 'A4 Sticker Sheet (3 × 8 = 24 / page)', widthMm: 210, heightMm: 297 },
];

export default function BulkQrPrintModal({ units = [], activeShop, onClose }) {
  const { pushToast } = useNotifications();
  const [format, setFormat] = useState('a4-grid');
  const [qrMap, setQrMap] = useState({});

  const shopName = activeShop?.shop_name || 'CyclePro Showroom';
  const shopCode = activeShop?.shop_code || 'SHOP';

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      const next = {};
      for (const u of units) {
        const code = u.shop_code || shopCode;
        const payload = buildUnitQrPayload(code, u.frame_number);
        try {
          next[u.id || u.frame_number] = await QRCode.toDataURL(payload, {
            margin: 1,
            width: 140,
            errorCorrectionLevel: 'M',
          });
        } catch {
          next[u.id || u.frame_number] = '';
        }
      }
      if (!cancelled) setQrMap(next);
    }
    if (units.length > 0) {
      generateAll();
    }
    return () => {
      cancelled = true;
    };
  }, [units, shopCode]);

  if (!units || units.length === 0) return null;

  const isThermal = format !== 'a4-grid';
  const activeFormat = FORMATS.find((f) => f.id === format) || FORMATS[2];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:bg-white print:p-0">
      <style>{`
        @media print {
          body * {
            visibility: hidden !important;
          }
          #bulk-qr-print-area,
          #bulk-qr-print-area * {
            visibility: visible !important;
          }
          #bulk-qr-print-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            background: #ffffff !important;
          }
          .qr-thermal-card {
            page-break-after: always;
            break-after: page;
          }
          .qr-a4-grid {
            display: grid !important;
            grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
            gap: 6px !important;
          }
        }
      `}</style>

      <div className="bg-white rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden print:shadow-none print:max-h-none print:rounded-none">
        {/* Modal Header (hidden in print) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50 print:hidden">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#0F3D91]" />
              Bulk QR Sticker Print ({units.length} Label{units.length > 1 ? 's' : ''})
            </h3>
            <p className="text-xs text-slate-500">
              QR encodes <code className="font-mono">CP|{shopCode}|&lt;FRAME_NO&gt;</code> for instant POS scanning
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              aria-label="Sticker Print Format"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              {FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print All ({units.length})
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 cursor-pointer ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Preview Area */}
        <div id="bulk-qr-print-area" data-bulk-qr-print="true" className="p-6 overflow-y-auto bg-slate-100 print:bg-white print:p-2">
          {isThermal ? (
            <div className="flex flex-col items-center gap-4 print:gap-0">
              {units.map((u) => {
                const key = u.id || u.frame_number;
                const priceDisplay = Number(u.mrp || u.selling_price || 0);
                const sellDisplay = Number(u.selling_price || u.mrp || 0);
                return (
                  <div
                    key={key}
                    className="qr-thermal-card bg-white border border-slate-300 print:border-0 rounded-lg p-2 flex items-center justify-between gap-2 shadow-sm print:shadow-none"
                    style={{
                      width: `${activeFormat.widthMm}mm`,
                      height: `${activeFormat.heightMm}mm`,
                    }}
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-[8px] font-bold uppercase tracking-wide text-slate-700 truncate">
                        {shopName}
                      </p>
                      <p className="text-[9px] font-bold text-slate-900 truncate leading-tight mt-0.5">
                        {u.model_name}
                        {u.size ? ` (${u.size})` : ''}
                      </p>
                      <p className="text-[9px] font-mono font-extrabold text-[#0F3D91] truncate mt-0.5">
                        {u.frame_number}
                      </p>
                      <p className="text-[9px] font-bold text-slate-900 mt-0.5">
                        {priceDisplay > sellDisplay && sellDisplay > 0
                          ? `MRP ₹${priceDisplay.toLocaleString('en-IN')} / ₹${sellDisplay.toLocaleString('en-IN')}`
                          : `₹${(sellDisplay || priceDisplay).toLocaleString('en-IN')}`}
                      </p>
                    </div>
                    {qrMap[key] && (
                      <img
                        src={qrMap[key]}
                        alt={`QR ${u.frame_number}`}
                        className="w-16 h-16 shrink-0 object-contain"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="qr-a4-grid grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 bg-white p-4 rounded-xl border border-slate-200 print:border-0 print:p-0">
              {units.map((u) => {
                const key = u.id || u.frame_number;
                const priceDisplay = Number(u.mrp || u.selling_price || 0);
                const sellDisplay = Number(u.selling_price || u.mrp || 0);
                return (
                  <div
                    key={key}
                    className="border border-slate-300 rounded-lg p-2.5 flex items-center justify-between gap-2 bg-white"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500 truncate">
                        {shopName}
                      </p>
                      <p className="text-xs font-bold text-slate-900 truncate mt-0.5">
                        {u.model_name}
                      </p>
                      <p className="text-[10px] text-slate-600 truncate">
                        {[u.size, u.color].filter(Boolean).join(' / ') || 'Standard'}
                      </p>
                      <p className="text-xs font-mono font-bold text-[#0F3D91] truncate mt-1">
                        {u.frame_number}
                      </p>
                      <p className="text-xs font-bold text-slate-900 mt-0.5">
                        {priceDisplay > sellDisplay && sellDisplay > 0
                          ? `MRP ₹${priceDisplay.toLocaleString('en-IN')} | ₹${sellDisplay.toLocaleString('en-IN')}`
                          : `₹${(sellDisplay || priceDisplay).toLocaleString('en-IN')}`}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const payload = buildUnitQrPayload(u.shop_code || shopCode, u.frame_number);
                          navigator.clipboard?.writeText(payload).catch(() => {});
                          pushToast({
                            type: 'success',
                            title: 'QR Payload Copied',
                            message: payload,
                          });
                        }}
                        className="mt-1.5 inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer print:hidden"
                      >
                        <Copy className="w-3 h-3" />
                        Copy QR Payload
                      </button>
                    </div>
                    {qrMap[key] && (
                      <img
                        src={qrMap[key]}
                        alt={`QR ${u.frame_number}`}
                        className="w-20 h-20 shrink-0 object-contain"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
