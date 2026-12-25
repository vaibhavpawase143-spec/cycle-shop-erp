import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Printer, ShoppingBag, X } from 'lucide-react';
import { buildCode39Bars } from '../../utils/barcodeAndWhatsapp';
import { useLanguage } from '../../i18n/LanguageContext';

export default function BarcodeLabelModal({ open, onClose, unit, shopName = 'CyclePro Showroom' }) {
  const { language } = useLanguage();
  const mr = language === 'mr';
  const navigate = useNavigate();
  const [labelSize, setLabelSize] = useState('50X30'); // '50X30' | '38X25'
  const [copies, setCopies] = useState(1);

  const { bars, totalWidth } = useMemo(
    () => buildCode39Bars(unit?.frame_number || ''),
    [unit?.frame_number]
  );

  if (!open || !unit) return null;

  const modelTitle = [unit.brand_name, unit.model_name].filter(Boolean).join(' ') || unit.model_name;
  const priceVal = Number(unit.selling_price || unit.mrp || 0);
  const mrpVal = Number(unit.mrp || unit.selling_price || 0);

  return createPortal(
    <div
      id="barcode-label-print-root"
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:static print:block print:bg-white print:p-0"
      onClick={onClose}
    >
      <style>{`
        @page { size: ${labelSize === '38X25' ? '38mm 25mm' : '50mm 30mm'}; margin: 0; }
        @media print {
          body > *:not(#barcode-label-print-root) { display: none !important; }
          #barcode-label-print-root { position: static !important; background: #fff !important; padding: 0 !important; }
          #barcode-label-print-root .print\\:hidden { display: none !important; }
        }
      `}</style>
      <div
        className="bg-white rounded-2xl border border-slate-200 max-w-xl w-full overflow-hidden shadow-2xl print:border-0 print:shadow-none print:rounded-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50 print:hidden">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {mr ? 'बारकोड / थर्मल लेबल छाप' : 'Barcode / Thermal Label Print'} — {unit.frame_number}
            </h3>
            <p className="text-[11px] text-slate-500">
              {mr ? 'फ्रेम/हँडलबार टॅगिंगसाठी थर्मल स्टिकर छापा किंवा थेट POS बिलिंगमध्ये स्कॅन करा.' : 'Print thermal sticker for frame/handlebar tagging or scan directly into POS Billing.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 print:p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs print:hidden">
            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-600">{mr ? 'स्टिकर आकार:' : 'Sticker Size:'}</label>
              <select
                value={labelSize}
                onChange={(e) => setLabelSize(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
              >
                <option value="50X30">{mr ? '50mm x 30mm (मानक)' : '50mm x 30mm (Standard)'}</option>
                <option value="38X25">{mr ? '38mm x 25mm (लघु)' : '38mm x 25mm (Compact)'}</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label className="font-semibold text-slate-600">{mr ? 'प्रती:' : 'Copies:'}</label>
              <input
                type="number"
                min={1}
                max={12}
                value={copies}
                onChange={(e) => setCopies(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                className="w-16 rounded-lg border border-slate-300 px-2.5 py-1.5 text-center"
              />
            </div>
          </div>

          <div className="bg-slate-100 rounded-xl p-4 max-h-[46vh] overflow-y-auto flex flex-wrap justify-center gap-3">
            {Array.from({ length: copies }).map((_, idx) => (
              <div
                key={idx}
                className={`bg-white border border-slate-300 rounded-md p-2.5 text-center text-slate-900 shadow-xs ${
                  labelSize === '38X25' ? 'w-[220px]' : 'w-[280px]'
                }`}
              >
                <p className="text-[10px] font-bold uppercase tracking-wide text-slate-600 truncate">
                  {shopName}
                </p>
                <p className="text-xs font-extrabold text-slate-900 truncate mt-0.5">
                  {modelTitle}
                </p>
                <p className="text-[10px] text-slate-500">
                  {[unit.size, unit.color].filter(Boolean).join(' • ') || (mr ? '१ नग' : '1 PCS')}
                </p>

                <div className="my-1.5 px-1">
                  <svg
                    viewBox={`0 0 ${totalWidth} 44`}
                    className="w-full h-11"
                    preserveAspectRatio="none"
                    aria-label={`Barcode ${unit.frame_number}`}
                  >
                    <rect x="0" y="0" width={totalWidth} height="44" fill="#ffffff" />
                    {bars.map((b, bIdx) => (
                      <rect key={bIdx} x={b.x} y="2" width={b.w} height="40" fill="#000000" />
                    ))}
                  </svg>
                </div>

                <p className="font-mono text-xs font-bold tracking-wider text-slate-900">
                  {unit.frame_number}
                </p>
                <div className="mt-1 pt-1 border-t border-dashed border-slate-300 flex items-center justify-between text-[10px] font-bold">
                  <span className="text-slate-500">
                    {mr ? 'कमाल किंमत:' : 'MRP:'} ₹{mrpVal.toLocaleString('en-IN')}
                  </span>
                  <span className="text-[#0F3D91]">
                    {mr ? 'किंमत:' : 'Price:'} ₹{priceVal.toLocaleString('en-IN')}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 print:hidden">
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate(`/sales/new?frame=${encodeURIComponent(unit.frame_number)}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3D91] px-3.5 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              {mr ? 'POS मध्ये स्कॅन / बिल करा' : 'Scan / Bill in POS'}
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {mr ? 'बंद करा' : 'Close'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {mr ? 'स्टिकर छापा' : 'Print Sticker'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
