import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import { Copy, Printer, QrCode, X } from 'lucide-react';
import { buildUnitQrPayload } from '../../utils/barcodeAndWhatsapp';
import { useNotifications } from '../../context/NotificationContext';

const FORMATS = [
  { id: 'a4-grid', label: 'A4 Sticker Sheet', widthMm: 64, heightMm: 34 },
  { id: 'thermal-50x25', label: 'Thermal 50x25mm Label', widthMm: 50, heightMm: 25 },
];

function Code128Barcode({ value, compact }) {
  const svgRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    try {
      JsBarcode(svgRef.current, value, {
        format: 'CODE128',
        displayValue: true,
        fontSize: compact ? 7 : 9,
        height: compact ? 18 : 26,
        margin: 0,
        width: compact ? 1 : 1.2,
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [value, compact]);

  if (failed) return <span className="text-[8px] text-red-600">Barcode unavailable</span>;
  return <svg ref={svgRef} className="h-full w-full" aria-label={`Code-128 barcode ${value}`} />;
}

export default function BulkQrPrintModal({ units = [], activeShop, onClose }) {
  const { pushToast } = useNotifications();
  const [format, setFormat] = useState('a4-grid');
  const [qrMap, setQrMap] = useState({});

  const shopName = activeShop?.shop_name || 'CyclePro Showroom';
  const shopCode = activeShop?.shop_code || 'SHOP';
  const isThermal = format === 'thermal-50x25';
  const activeFormat = FORMATS.find((item) => item.id === format) || FORMATS[0];

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      const next = {};
      for (const unit of units) {
        const key = unit.id || unit.frame_number;
        const payload = buildUnitQrPayload(unit.shop_code || shopCode, unit.frame_number);
        try {
          next[key] = await QRCode.toDataURL(payload, {
            margin: 1,
            width: 140,
            errorCorrectionLevel: 'M',
          });
        } catch {
          next[key] = '';
        }
      }
      if (!cancelled) setQrMap(next);
    }
    if (units.length > 0) generateAll();
    return () => {
      cancelled = true;
    };
  }, [units, shopCode]);

  if (!units || units.length === 0) return null;

  function renderSticker(unit) {
    const key = unit.id || unit.frame_number;
    const qrPayload = buildUnitQrPayload(unit.shop_code || shopCode, unit.frame_number);
    const sellingPrice = Number(unit.selling_price || unit.mrp || 0);
    const modelVariant = [
      unit.model_name,
      [unit.size, unit.color].filter(Boolean).join(' / '),
    ].filter(Boolean).join(' • ');

    return (
      <article
        key={key}
        className={isThermal ? 'qr-thermal-card' : 'qr-a4-card'}
        style={{ width: `${activeFormat.widthMm}mm`, height: `${activeFormat.heightMm}mm` }}
      >
        <div className="qr-sticker-details">
          <p className="qr-sticker-shop">{unit.shop_name || shopName}</p>
          <p className="qr-sticker-model">{modelVariant || 'Cycle'}</p>
          <p className="qr-sticker-frame">{unit.frame_number}</p>
          <p className="qr-sticker-price">₹{sellingPrice.toLocaleString('en-IN')}</p>
        </div>
        {qrMap[key] ? (
          <img
            src={qrMap[key]}
            alt={`QR ${unit.frame_number}`}
            className="qr-sticker-qr"
          />
        ) : (
          <span className="qr-sticker-qr-error">QR unavailable</span>
        )}
        <div className="qr-sticker-barcode">
          <Code128Barcode value={unit.frame_number} compact={isThermal} />
        </div>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(qrPayload).catch(() => {});
            pushToast({
              type: 'success',
              title: 'QR Payload Copied',
              message: qrPayload,
            });
          }}
          className="qr-sticker-copy print:hidden"
        >
          <Copy className="w-3 h-3" />
          Copy QR Payload
        </button>
      </article>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:bg-white print:p-0">
      <style>{`
        @page {
          size: ${isThermal ? '50mm 25mm' : 'A4'};
          margin: ${isThermal ? '0' : '5mm'};
        }
        @media print {
          body * { visibility: hidden !important; }
          #bulk-qr-print-area,
          #bulk-qr-print-area * { visibility: visible !important; }
          #bulk-qr-print-area {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          .qr-a4-grid {
            display: grid !important;
            grid-template-columns: repeat(3, 64mm) !important;
            gap: 1mm !important;
          }
          .qr-a4-card {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .qr-thermal-card {
            page-break-after: always;
            break-after: page;
          }
          .qr-sticker-copy { display: none !important; }
        }
        .qr-a4-card, .qr-thermal-card {
          box-sizing: border-box;
          overflow: hidden;
          background: #fff;
          border: 1px solid #cbd5e1;
          color: #0f172a;
          display: grid;
          grid-template-columns: minmax(0, 1fr) 19mm;
          grid-template-rows: minmax(0, 1fr) 9mm auto;
          gap: 1mm;
          padding: 1.5mm;
        }
        .qr-thermal-card {
          grid-template-columns: minmax(0, 1fr) 14mm;
          grid-template-rows: minmax(0, 1fr) 7mm auto;
          gap: 0.5mm;
          padding: 1mm;
          border-radius: 0;
        }
        .qr-sticker-details { min-width: 0; overflow: hidden; }
        .qr-sticker-shop {
          margin: 0;
          font-size: ${isThermal ? '6px' : '9px'};
          font-weight: 700;
          line-height: 1.1;
          text-transform: uppercase;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .qr-sticker-model {
          margin: 1mm 0 0;
          font-size: ${isThermal ? '6px' : '9px'};
          font-weight: 600;
          line-height: 1.1;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .qr-sticker-frame {
          margin: 1mm 0 0;
          color: #0f3d91;
          font-family: monospace;
          font-size: ${isThermal ? '7px' : '10px'};
          font-weight: 800;
          line-height: 1.1;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .qr-sticker-price {
          margin: 1mm 0 0;
          font-size: ${isThermal ? '7px' : '10px'};
          font-weight: 700;
          line-height: 1.1;
        }
        .qr-sticker-qr {
          grid-column: 2;
          grid-row: 1;
          width: ${isThermal ? '13mm' : '18mm'};
          height: ${isThermal ? '13mm' : '18mm'};
          object-fit: contain;
          justify-self: center;
          align-self: center;
        }
        .qr-sticker-qr-error {
          grid-column: 2;
          grid-row: 1;
          align-self: center;
          font-size: 6px;
          color: #b91c1c;
        }
        .qr-sticker-barcode {
          grid-column: 1 / -1;
          grid-row: 2;
          min-width: 0;
          height: 100%;
          overflow: hidden;
        }
        .qr-sticker-copy {
          grid-column: 1 / -1;
          grid-row: 3;
          display: inline-flex;
          width: max-content;
          align-items: center;
          gap: 1mm;
          padding: 0.5mm 1mm;
          border: 1px solid #e2e8f0;
          border-radius: 1mm;
          background: #f8fafc;
          color: #0f3d91;
          font-size: 7px;
          cursor: pointer;
        }
      `}</style>

      <div className="bg-white rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden print:shadow-none print:max-h-none print:rounded-none">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50 print:hidden">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#0F3D91]" />
              Print QR + Code-128 Barcode ({units.length} label{units.length === 1 ? '' : 's'})
            </h3>
            <p className="text-xs text-slate-500">
              QR encodes <code className="font-mono">CP|{shopCode}|&lt;FRAME_NO&gt;</code>; barcode encodes the frame number
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              aria-label="Sticker Print Layout"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
            >
              {FORMATS.map((item) => (
                <option key={item.id} value={item.id}>{item.label}</option>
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
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700 cursor-pointer ml-1">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div id="bulk-qr-print-area" className="p-6 overflow-y-auto bg-slate-100 print:bg-white print:p-0">
          <div className={isThermal ? 'flex flex-col items-center gap-3 print:gap-0' : 'qr-a4-grid grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3'}>
            {units.map(renderSticker)}
          </div>
        </div>
      </div>
    </div>
  );
}
