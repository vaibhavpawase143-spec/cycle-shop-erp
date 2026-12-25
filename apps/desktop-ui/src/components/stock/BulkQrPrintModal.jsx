import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';
import {
  ArrowLeftRight,
  Barcode,
  Copy,
  MoveDiagonal2,
  Pencil,
  Printer,
  QrCode,
  RotateCcw,
  Settings2,
  X,
} from 'lucide-react';
import { buildUnitQrPayload } from '../../utils/barcodeAndWhatsapp';
import { useNotifications } from '../../context/NotificationContext';
import { useLanguage } from '../../i18n/LanguageContext';

const SETTINGS_STORAGE_KEY = 'cyclepro_label_print_settings_v2';
const PX_PER_MM = 96 / 25.4;

const FORMAT_PRESETS = [
  { id: 'a4-grid', label: 'A4 Sticker Sheet (64×34mm)', labelMr: 'A4 स्टिकर शीट (64×34mm)', isThermal: false, widthMm: 64, heightMm: 34 },
  { id: 'a4-24', label: 'A4 24-Label (3×8)', labelMr: 'A4 24-लेबल (3×8)', isThermal: false, widthMm: 64, heightMm: 33.8 },
  { id: 'thermal-80x40', label: 'Thermal 80 × 40 mm', labelMr: 'थर्मल 80 × 40 mm', isThermal: true, widthMm: 80, heightMm: 40 },
  { id: 'thermal-58x30', label: 'Thermal 58 × 30 mm', labelMr: 'थर्मल 58 × 30 mm', isThermal: true, widthMm: 58, heightMm: 30 },
  { id: 'thermal-50x30', label: 'Thermal 50 × 30 mm', labelMr: 'थर्मल 50 × 30 mm', isThermal: true, widthMm: 50, heightMm: 30 },
  { id: 'thermal-50x25', label: 'Thermal 50 × 25 mm', labelMr: 'थर्मल 50 × 25 mm', isThermal: true, widthMm: 50, heightMm: 25 },
  { id: 'thermal-40x25', label: 'Thermal 40 × 25 mm', labelMr: 'थर्मल 40 × 25 mm', isThermal: true, widthMm: 40, heightMm: 25 },
  { id: 'thermal-38x25', label: 'Thermal 38 × 25 mm', labelMr: 'थर्मल 38 × 25 mm', isThermal: true, widthMm: 38, heightMm: 25 },
  { id: 'custom-thermal', label: 'Custom Roll Size (mm)', labelMr: 'कस्टम रोल आकार (mm)', isThermal: true, widthMm: 60, heightMm: 40 },
];

export const DEFAULT_LABEL_PRINT_SETTINGS = {
  format: 'a4-grid',
  a4Columns: 3,
  a4GapMm: 2,
  customWidthMm: 64,
  customHeightMm: 34,
  stickerPaddingMm: 1.5,
  showPrice: true,
  showMrp: false,
  showShopName: true,
  showModelVariant: true,
  showFrameNumber: true,
  showBorder: true,
  qrSizeMm: 16,
  qrMargin: 1,
  qrPosition: 'right',
  barcodeHeightPx: 26,
  barcodeWidth: 1.2,
  showBarcodeText: true,
  fontScale: 1,
  copiesPerUnit: 1,
  customShopName: '',
  pricePrefix: '₹',
  customNote: '',
};

function loadSavedSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_LABEL_PRINT_SETTINGS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_LABEL_PRINT_SETTINGS, ...parsed };
  } catch {
    return DEFAULT_LABEL_PRINT_SETTINGS;
  }
}

function Code128Barcode({ value, heightPx = 26, barWidth = 1.2, displayValue = true, fontSize = 9 }) {
  const svgRef = useRef(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    try {
      if (!svgRef.current) return;
      JsBarcode(svgRef.current, String(value || ''), {
        format: 'CODE128',
        displayValue: Boolean(displayValue),
        fontSize,
        height: heightPx,
        margin: 0,
        width: barWidth,
        lineColor: '#000000',
        background: '#ffffff',
      });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [value, heightPx, barWidth, displayValue, fontSize]);

  if (failed) return <span style={{ fontSize: '8px', color: '#dc2626' }}>Barcode unavailable</span>;
  return (
    <svg
      ref={svgRef}
      className="max-w-full w-full h-auto block mx-auto"
      aria-label={`Code-128 barcode ${value}`}
    />
  );
}

export default function BulkQrPrintModal({
  units = [],
  activeShop,
  initialMode = 'qr',
  onClose,
}) {
  const { pushToast } = useNotifications();
  const { language } = useLanguage();
  const mr = language === 'mr';

  const [labelMode, setLabelMode] = useState(initialMode || 'qr'); // 'qr' | 'barcode' | 'both'
  const [settings, setSettings] = useState(loadSavedSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editingField, setEditingField] = useState(null); // 'shop' | 'note' | null
  const [dragInfo, setDragInfo] = useState(null); // active drag label for live feedback
  const [qrMap, setQrMap] = useState({});

  useEffect(() => {
    if (initialMode) {
      setLabelMode(initialMode);
    }
  }, [initialMode, units]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore storage errors
    }
  }, [settings]);

  const defaultShopName = activeShop?.shop_name || 'CyclePro Showroom';
  const effectiveShopName = (settings.customShopName || '').trim() || defaultShopName;
  const shopCode = activeShop?.shop_code || 'SHOP';

  const activeFormat = FORMAT_PRESETS.find((item) => item.id === settings.format) || FORMAT_PRESETS[0];
  const isThermal = activeFormat.isThermal;

  const cardWidthMm = useMemo(() => {
    const customW = Number(settings.customWidthMm);
    if (customW >= 25 && customW <= 130) return Math.round(customW * 10) / 10;
    return activeFormat.widthMm;
  }, [settings.customWidthMm, activeFormat.widthMm]);

  const cardHeightMm = useMemo(() => {
    const customH = Number(settings.customHeightMm);
    if (customH >= 15 && customH <= 90) return Math.round(customH * 10) / 10;
    return activeFormat.heightMm;
  }, [settings.customHeightMm, activeFormat.heightMm]);

  const effectiveQrMm = useMemo(() => {
    const maxQr = Math.max(8, Math.min(cardWidthMm - 8, cardHeightMm - (labelMode === 'both' ? 11 : 4)));
    return Math.min(Number(settings.qrSizeMm) || 16, isThermal ? maxQr : Number(settings.qrSizeMm) || 16);
  }, [isThermal, cardWidthMm, cardHeightMm, labelMode, settings.qrSizeMm]);

  const expandedUnits = useMemo(() => {
    const copies = Math.max(1, Math.min(5, Number(settings.copiesPerUnit) || 1));
    if (copies === 1) return units;
    const out = [];
    units.forEach((u) => {
      for (let i = 0; i < copies; i += 1) {
        out.push({ ...u, _copyIndex: i });
      }
    });
    return out;
  }, [units, settings.copiesPerUnit]);

  useEffect(() => {
    let cancelled = false;
    async function generateAll() {
      const next = {};
      const failures = [];
      for (const unit of units) {
        const key = unit.id || unit.frame_number || unit.sku;
        const hasFrameNumber = Boolean(String(unit.frame_number || '').trim());
        const payload = hasFrameNumber || !unit.sku
          ? buildUnitQrPayload(unit.shop_code || shopCode, unit.frame_number, unit.id)
          : JSON.stringify({
              type: 'SPARE_PART',
              shop: unit.shop_code || shopCode,
              sku: unit.sku || key,
              unit: unit.unit_code || 'PC',
            });
        try {
          next[key] = await QRCode.toDataURL(payload, {
            margin: Number(settings.qrMargin ?? 1),
            width: 240,
            errorCorrectionLevel: 'M',
          });
        } catch (error) {
          console.error(`Failed to generate QR code for ${key || 'unit'}`, error);
          failures.push(key || 'unit');
          next[key] = '';
        }
      }
      if (!cancelled) {
        setQrMap(next);
        if (failures.length > 0) {
          pushToast({
            type: 'error',
            title: mr ? 'QR कोड तयार करता आला नाही' : 'QR code generation failed',
            message: failures.length === 1
              ? `${failures[0]} could not be encoded.`
              : `${failures.length} labels could not be encoded.`,
          });
        }
      }
    }
    if (units.length > 0 && (labelMode === 'qr' || labelMode === 'both')) {
      generateAll();
    }
    return () => {
      cancelled = true;
    };
  }, [units, shopCode, labelMode, settings.qrMargin, pushToast, mr]);

  if (!units || units.length === 0) return null;

  const updateSetting = (patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const handleFormatChange = (newFormatId) => {
    const preset = FORMAT_PRESETS.find((item) => item.id === newFormatId);
    if (!preset) {
      updateSetting({ format: newFormatId });
      return;
    }
    updateSetting({
      format: newFormatId,
      customWidthMm: preset.widthMm,
      customHeightMm: preset.heightMm,
      a4Columns: newFormatId === 'a4-grid' && preset.widthMm > 70 ? 2 : settings.a4Columns,
    });
  };

  function startMouseDrag(kind, e) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startWidthMm = cardWidthMm;
    const startHeightMm = cardHeightMm;
    const startQrMm = Number(settings.qrSizeMm) || 16;
    const startBarcodePx = Number(settings.barcodeHeightPx) || 26;
    const startPadMm = Number(settings.stickerPaddingMm ?? 1.5);

    const onMove = (moveEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const dMmX = dx / PX_PER_MM;
      const dMmY = dy / PX_PER_MM;

      if (kind === 'width') {
        const nextW = Math.round(Math.max(30, Math.min(110, startWidthMm + dMmX)));
        updateSetting({ customWidthMm: nextW });
        setDragInfo(`${nextW} × ${cardHeightMm} mm`);
      } else if (kind === 'height') {
        const nextH = Math.round(Math.max(20, Math.min(70, startHeightMm + dMmY)));
        updateSetting({ customHeightMm: nextH });
        setDragInfo(`${cardWidthMm} × ${nextH} mm`);
      } else if (kind === 'corner') {
        const nextW = Math.round(Math.max(30, Math.min(110, startWidthMm + dMmX)));
        const nextH = Math.round(Math.max(20, Math.min(70, startHeightMm + dMmY)));
        updateSetting({ customWidthMm: nextW, customHeightMm: nextH });
        setDragInfo(`${nextW} × ${nextH} mm`);
      } else if (kind === 'qr') {
        const delta = Math.max(dMmX, dMmY);
        const nextQr = Math.round(Math.max(10, Math.min(28, startQrMm + delta)));
        updateSetting({ qrSizeMm: nextQr });
        setDragInfo(`QR: ${nextQr} mm`);
      } else if (kind === 'barcode') {
        const nextBh = Math.round(Math.max(14, Math.min(44, startBarcodePx + dy)) / 2) * 2;
        updateSetting({ barcodeHeightPx: nextBh });
        setDragInfo(`Barcode: ${nextBh} px`);
      } else if (kind === 'crop') {
        const delta = (dMmX + dMmY) / 2;
        const nextPad = Math.round(Math.max(0, Math.min(5, startPadMm + delta)) * 2) / 2;
        updateSetting({ stickerPaddingMm: nextPad });
        setDragInfo(`Crop/Pad: ${nextPad} mm`);
      }
    };

    const onUp = () => {
      setDragInfo(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function renderSticker(unit, idx, isInteractive = false) {
    const codeValue = unit.frame_number || unit.sku || unit.id || '';
    const key = unit.id || unit.frame_number || unit.sku;
    const renderKey = isInteractive ? `sample-${key}` : `${key}-${unit._copyIndex || 0}-${idx}`;
    const sellingPrice = Number(unit.selling_price || unit.mrp || 0);
    const mrpPrice = Number(unit.mrp || unit.selling_price || 0);
    const modelVariant = unit.frame_number
      ? [
          unit.brand_name ? `${unit.brand_name} ${unit.model_name || ''}`.trim() : unit.model_name,
          [unit.size, unit.color].filter(Boolean).join(' / '),
        ].filter(Boolean).join(' • ')
      : [unit.name, unit.unit_code, unit.category].filter(Boolean).join(' • ');

    const baseScale = (isThermal ? 0.82 : 1) * (Number(settings.fontScale) || 1);
    const shopFontPx = Math.round(8.5 * baseScale * 10) / 10;
    const modelFontPx = Math.round(9 * baseScale * 10) / 10;
    const frameFontPx = Math.round(9.5 * baseScale * 10) / 10;
    const priceFontPx = Math.round(10 * baseScale * 10) / 10;

    const barcodeHeight = isThermal
      ? Math.min(settings.barcodeHeightPx, labelMode === 'both' ? 18 : 26)
      : settings.barcodeHeightPx;
    const barcodeBarWidth = isThermal ? Math.min(settings.barcodeWidth, 1.3) : settings.barcodeWidth;

    const borderStyle = settings.showBorder ? '1px solid #cbd5e1' : '1px dashed transparent';
    const padMm = Math.max(0, Math.min(6, Number(settings.stickerPaddingMm ?? 1.5)));
    const qrOnLeft = settings.qrPosition === 'left';

    const qrElement = (
      <div
        className={`relative shrink-0 group ${isInteractive ? 'ring-1 ring-blue-300/70 rounded-xs' : ''}`}
        style={{
          width: `${effectiveQrMm}mm`,
          height: `${effectiveQrMm}mm`,
        }}
      >
        {qrMap[key] ? (
          <img
            src={qrMap[key]}
            alt={`QR ${codeValue}`}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
            }}
            className="object-contain pointer-events-none select-none"
          />
        ) : (
          <span style={{ fontSize: '7px', color: '#dc2626' }}>QR...</span>
        )}
        {isInteractive && (
          <>
            <div
              onPointerDown={(e) => startMouseDrag('qr', e)}
              title={mr ? 'QR आकार बदलण्यासाठी माऊसने खेचा' : 'Drag with mouse to resize QR'}
              className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 rounded-full bg-[#0F3D91] border-2 border-white shadow cursor-nwse-resize flex items-center justify-center"
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const order = ['right', 'center', 'left'];
                const nextPos = order[(order.indexOf(settings.qrPosition || 'right') + 1) % order.length];
                updateSetting({ qrPosition: nextPos });
              }}
              title={mr ? 'QR जागा बदला (उजवी / मध्य / डावी)' : 'Cycle QR Position (Right / Middle / Left)'}
              className="absolute -top-2 -right-2 rounded-full bg-white border border-slate-300 p-0.5 shadow hover:bg-blue-50 cursor-pointer"
              style={{ color: '#0F3D91' }}
            >
              <ArrowLeftRight className="w-2.5 h-2.5" />
            </button>
          </>
        )}
      </div>
    );

    const shopDisplayName = (settings.customShopName || '').trim() || unit.shop_name || effectiveShopName;

    const detailsElement = (
      <div className={`min-w-0 flex-1 overflow-hidden ${settings.qrPosition === 'center' ? 'text-center w-full' : 'text-left'}`}>
        {settings.showShopName && (
          isInteractive && editingField === 'shop' ? (
            <input
              type="text"
              autoFocus
              value={settings.customShopName || effectiveShopName}
              onChange={(e) => updateSetting({ customShopName: e.target.value })}
              onBlur={() => setEditingField(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') setEditingField(null);
              }}
              style={{ color: '#0f172a', backgroundColor: '#eff6ff', fontSize: `${shopFontPx}px` }}
              className="w-full rounded border border-blue-400 px-1 py-0.5 font-bold uppercase"
            />
          ) : (
            <p
              onClick={() => {
                if (isInteractive) setEditingField('shop');
              }}
              title={isInteractive ? (mr ? 'नाव बदलण्यासाठी क्लिक करा' : 'Click to edit shop name') : undefined}
              className={`font-bold uppercase tracking-wide truncate m-0 leading-tight ${
                isInteractive ? 'cursor-text hover:underline decoration-dotted' : ''
              }`}
              style={{ fontSize: `${shopFontPx}px`, color: '#334155' }}
            >
              {shopDisplayName}
            </p>
          )
        )}
        {settings.showModelVariant && (
          <p
            className="font-semibold truncate m-0 leading-tight mt-0.5"
            style={{ fontSize: `${modelFontPx}px`, color: '#0f172a' }}
          >
            {modelVariant || 'Cycle'}
          </p>
        )}
        {settings.showFrameNumber && (
          <p
            className="font-mono font-extrabold truncate m-0 leading-tight mt-0.5"
            style={{ fontSize: `${frameFontPx}px`, color: '#0F3D91' }}
          >
            {codeValue}
          </p>
        )}
        {(settings.showPrice || settings.showMrp) && (
          <div className={`flex items-baseline gap-1.5 flex-wrap mt-0.5 ${settings.qrPosition === 'center' ? 'justify-center' : ''}`}>
            {settings.showPrice && (
              <span
                className="font-extrabold leading-tight"
                style={{ fontSize: `${priceFontPx}px`, color: '#0f172a' }}
              >
                {settings.pricePrefix ?? '₹'}{sellingPrice.toLocaleString('en-IN')}
              </span>
            )}
            {settings.showMrp && (
              <span
                className="font-semibold leading-tight"
                style={{ fontSize: `${Math.max(7, priceFontPx - 1.5)}px`, color: '#475569' }}
              >
                MRP ₹{mrpPrice.toLocaleString('en-IN')}
              </span>
            )}
          </div>
        )}
        {isInteractive && editingField === 'note' ? (
          <input
            type="text"
            autoFocus
            value={settings.customNote}
            onChange={(e) => updateSetting({ customNote: e.target.value })}
            onBlur={() => setEditingField(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setEditingField(null);
            }}
            placeholder="Tagline..."
            style={{ color: '#0f172a', backgroundColor: '#eff6ff', fontSize: `${Math.max(7, shopFontPx)}px` }}
            className="w-full rounded border border-blue-400 px-1 py-0.5 mt-0.5"
          />
        ) : (
          (settings.customNote || isInteractive) && (
            <p
              onClick={() => {
                if (isInteractive) setEditingField('note');
              }}
              className={`font-medium truncate m-0 leading-tight mt-0.5 ${
                isInteractive ? 'cursor-text hover:underline decoration-dotted' : ''
              }`}
              style={{
                fontSize: `${Math.max(6.5, shopFontPx - 1)}px`,
                color: settings.customNote ? '#475569' : '#94a3b8',
              }}
            >
              {settings.customNote || (isInteractive ? (mr ? '+ टीप लिहा' : '+ Add note') : '')}
            </p>
          )
        )}
      </div>
    );

    const cardBody = (
      <article
        key={renderKey}
        className={`label-sticker-card relative ${isThermal ? 'label-thermal-card' : 'label-a4-card'}`}
        style={{
          width: `${cardWidthMm}mm`,
          minHeight: `${cardHeightMm}mm`,
          border: borderStyle,
          padding: `${padMm}mm`,
          backgroundColor: '#ffffff',
          color: '#0f172a',
          overflow: isInteractive ? 'visible' : 'hidden',
        }}
      >
        {labelMode === 'barcode' ? (
          <div className="flex flex-col justify-between h-full gap-0.5 text-center">
            <div>
              {settings.showShopName && (
                <p
                  onClick={() => {
                    if (isInteractive) setEditingField('shop');
                  }}
                  className={`font-bold uppercase tracking-wide truncate m-0 leading-tight ${
                    isInteractive ? 'cursor-text hover:underline' : ''
                  }`}
                  style={{ fontSize: `${shopFontPx}px`, color: '#334155' }}
                >
                  {shopDisplayName}
                </p>
              )}
              {settings.showModelVariant && (
                <p
                  className="font-bold truncate m-0 leading-tight mt-0.5"
                  style={{ fontSize: `${modelFontPx}px`, color: '#0f172a' }}
                >
                  {modelVariant || 'Cycle'}
                </p>
              )}
            </div>

            <div className="relative my-0.5 min-w-0 overflow-visible">
              <Code128Barcode
                value={codeValue}
                heightPx={barcodeHeight}
                barWidth={barcodeBarWidth}
                displayValue={settings.showBarcodeText && settings.showFrameNumber}
                fontSize={Math.max(7, Math.round(8.5 * baseScale))}
              />
              {isInteractive && (
                <div
                  onPointerDown={(e) => startMouseDrag('barcode', e)}
                  title={mr ? 'बारकोड उंची बदलण्यासाठी माऊसने खाली/वर खेचा' : 'Drag bottom edge to resize barcode height'}
                  className="mx-auto mt-0.5 h-1.5 w-10 rounded-full bg-blue-500/70 hover:bg-[#0F3D91] cursor-ns-resize"
                />
              )}
            </div>

            {(settings.showPrice || settings.showMrp || (settings.showFrameNumber && !settings.showBarcodeText) || settings.customNote) && (
              <div className="flex items-center justify-center gap-2 border-t border-dashed border-slate-200 pt-0.5 flex-wrap">
                {settings.showFrameNumber && !settings.showBarcodeText && (
                  <span
                    className="font-mono font-bold"
                    style={{ fontSize: `${frameFontPx}px`, color: '#0F3D91' }}
                  >
                    {codeValue}
                  </span>
                )}
                {settings.showMrp && (
                  <span className="font-semibold" style={{ fontSize: `${Math.max(7.5, priceFontPx - 1)}px`, color: '#475569' }}>
                    MRP: ₹{mrpPrice.toLocaleString('en-IN')}
                  </span>
                )}
                {settings.showPrice && (
                  <span className="font-extrabold" style={{ fontSize: `${priceFontPx}px`, color: '#0f172a' }}>
                    {settings.pricePrefix ?? '₹'}{sellingPrice.toLocaleString('en-IN')}
                  </span>
                )}
                {settings.customNote && (
                  <span className="font-medium" style={{ fontSize: `${Math.max(6.5, shopFontPx - 1)}px`, color: '#475569' }}>
                    {settings.customNote}
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-col justify-between h-full gap-1">
            {settings.qrPosition === 'center' ? (
              <div className="flex flex-col items-center justify-center gap-1 min-w-0 flex-1 text-center">
                {qrElement}
                {detailsElement}
              </div>
            ) : (
              <div className={`flex items-center justify-between gap-1.5 min-w-0 flex-1 ${qrOnLeft ? 'flex-row-reverse' : ''}`}>
                {detailsElement}
                {qrElement}
              </div>
            )}

            {labelMode === 'both' && (
              <div className="relative min-w-0 overflow-visible pt-0.5 border-t border-slate-100">
                <Code128Barcode
                  value={codeValue}
                  heightPx={barcodeHeight}
                  barWidth={barcodeBarWidth}
                  displayValue={settings.showBarcodeText}
                  fontSize={Math.max(6.5, Math.round(7.5 * baseScale))}
                />
                {isInteractive && (
                  <div
                    onPointerDown={(e) => startMouseDrag('barcode', e)}
                    title={mr ? 'बारकोड उंची बदलण्यासाठी माऊसने खेचा' : 'Drag to resize barcode height'}
                    className="mx-auto mt-0.5 h-1.5 w-10 rounded-full bg-blue-500/70 hover:bg-[#0F3D91] cursor-ns-resize"
                  />
                )}
              </div>
            )}

            {!isInteractive && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(qrPayload).catch(() => {});
                  pushToast({
                    type: 'success',
                    title: mr ? 'QR डेटा कॉपी झाला' : 'QR Payload Copied',
                    message: qrPayload,
                  });
                }}
                style={{ color: '#0F3D91', backgroundColor: '#f8fafc' }}
                className="label-copy-btn print:hidden inline-flex w-max items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-[9px] font-medium hover:bg-blue-50 cursor-pointer"
              >
                <Copy className="w-2.5 h-2.5" />
                Copy QR
              </button>
            )}
          </div>
        )}

        {/* Mouse Drag Handles for Interactive Sticker Preview */}
        {isInteractive && (
          <>
            {/* Top-left inner padding / crop handle */}
            <div
              onPointerDown={(e) => startMouseDrag('crop', e)}
              title={mr ? 'मार्जिन / क्रॉप बदलण्यासाठी खेचा' : 'Drag to adjust inner crop/padding'}
              className="absolute top-0 left-0 w-3 h-3 bg-amber-500/85 hover:bg-amber-600 rounded-br cursor-nwse-resize z-10"
            />
            {/* Right edge width resize handle */}
            <div
              onPointerDown={(e) => startMouseDrag('width', e)}
              title={mr ? 'रुंदी बदलण्यासाठी माऊसने खेचा' : 'Drag right edge to resize width'}
              className="absolute top-2 bottom-2 -right-1.5 w-2.5 rounded-full bg-blue-500/35 hover:bg-[#0F3D91] cursor-ew-resize z-10"
            />
            {/* Bottom edge height resize handle */}
            <div
              onPointerDown={(e) => startMouseDrag('height', e)}
              title={mr ? 'उंची बदलण्यासाठी माऊसने खेचा' : 'Drag bottom edge to resize height'}
              className="absolute left-2 right-2 -bottom-1.5 h-2.5 rounded-full bg-blue-500/35 hover:bg-[#0F3D91] cursor-ns-resize z-10"
            />
            {/* Bottom-right corner resize handle */}
            <div
              onPointerDown={(e) => startMouseDrag('corner', e)}
              title={mr ? 'लांबी व रुंदी दोन्ही बदलण्यासाठी खेचा' : 'Drag corner to resize width & height'}
              className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-[#0F3D91] border-2 border-white shadow cursor-nwse-resize flex items-center justify-center z-20"
            >
              <MoveDiagonal2 className="w-2.5 h-2.5 text-white" />
            </div>
          </>
        )}
      </article>
    );

    if (!isInteractive) return cardBody;

    return (
      <div className="relative inline-block p-2">
        {cardBody}
      </div>
    );
  }

  const modalTitle =
    labelMode === 'qr'
      ? mr ? 'QR लेबल प्रिंट' : 'Print QR Labels'
      : labelMode === 'barcode'
      ? mr ? 'बारकोड लेबल प्रिंट' : 'Print Barcode Labels'
      : mr ? 'QR + बारकोड लेबल प्रिंट' : 'Print QR + Barcode Labels';

  return createPortal(
    <div
      id="bulk-qr-print-root"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 print:static print:block print:bg-white print:p-0 print:m-0"
    >
      <style>{`
        @page {
          size: ${isThermal ? `${cardWidthMm}mm ${cardHeightMm}mm` : 'A4'};
          margin: ${isThermal ? '0' : '5mm'};
        }
        @media print {
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
          }
          body > *:not(#bulk-qr-print-root) {
            display: none !important;
            visibility: hidden !important;
          }
          #bulk-qr-print-root,
          #bulk-qr-print-root * {
            visibility: visible !important;
          }
          #bulk-qr-print-root [class*="print:hidden"] {
            display: none !important;
          }
          #bulk-qr-print-root {
            position: static !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            background: #ffffff !important;
          }
          #bulk-qr-print-area {
            position: static !important;
            width: 100% !important;
            height: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            overflow: visible !important;
            max-height: none !important;
            background: #ffffff !important;
          }
          .label-a4-grid {
            display: grid !important;
            grid-template-columns: repeat(${settings.a4Columns}, ${cardWidthMm}mm) !important;
            gap: ${settings.a4GapMm}mm !important;
            justify-content: start !important;
          }
          .label-a4-card {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .label-thermal-card {
            width: ${cardWidthMm}mm !important;
            height: ${cardHeightMm}mm !important;
            min-height: ${cardHeightMm}mm !important;
            max-height: ${cardHeightMm}mm !important;
            overflow: hidden !important;
            page-break-after: always;
            break-after: page;
            break-inside: avoid;
          }
          .label-thermal-card:last-child {
            page-break-after: auto;
            break-after: auto;
          }
          .label-copy-btn { display: none !important; }
        }
        .label-sticker-card {
          box-sizing: border-box;
          overflow: hidden;
          background: #ffffff !important;
          color: #0f172a !important;
          border-radius: ${isThermal ? '0' : '4px'};
        }
      `}</style>

      <div className="bg-white rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden print:overflow-visible print:shadow-none print:max-h-none print:rounded-none">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 bg-slate-50 print:hidden">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              {labelMode === 'barcode' ? (
                <Barcode className="w-5 h-5 text-[#0F3D91]" />
              ) : (
                <QrCode className="w-5 h-5 text-[#0F3D91]" />
              )}
              {modalTitle} ({expandedUnits.length} {mr ? 'स्टिकर' : `label${expandedUnits.length === 1 ? '' : 's'}`})
            </h3>
            <p className="text-xs text-slate-500">
              {cardWidthMm} × {cardHeightMm} mm • {labelMode === 'barcode'
                ? mr ? 'Code-128 फ्रेम बारकोड' : 'Code-128 Frame Barcode'
                : `QR: CP|${shopCode}|<FRAME_NO>`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Separate QR / Barcode / Both Switcher */}
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setLabelMode('qr')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 cursor-pointer transition ${
                  labelMode === 'qr' ? 'bg-[#0F3D91] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                QR
              </button>
              <button
                type="button"
                onClick={() => setLabelMode('barcode')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 cursor-pointer transition ${
                  labelMode === 'barcode' ? 'bg-[#0F3D91] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                <Barcode className="w-3.5 h-3.5" />
                Barcode
              </button>
              <button
                type="button"
                onClick={() => setLabelMode('both')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 cursor-pointer transition ${
                  labelMode === 'both' ? 'bg-[#0F3D91] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {mr ? 'दोन्ही' : 'QR + Barcode'}
              </button>
            </div>

            {/* Label Format Quick Selector */}
            <select
              value={settings.format}
              onChange={(e) => handleFormatChange(e.target.value)}
              aria-label="Label Print Format"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              {FORMAT_PRESETS.map((item) => (
                <option key={item.id} value={item.id}>
                  {mr ? item.labelMr : item.label}
                </option>
              ))}
            </select>

            {/* Quick Price Toggle Pill */}
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={settings.showPrice}
                onChange={(e) => updateSetting({ showPrice: e.target.checked })}
                className="accent-[#0F3D91]"
              />
              {mr ? 'किंमत दाखवा' : 'Show Price'}
            </label>

            {/* Print Settings Button */}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-blue-50 hover:border-blue-300 hover:text-[#0F3D91] cursor-pointer"
            >
              <Settings2 className="w-4 h-4" />
              {mr ? 'प्रिंट सेटिंग्ज' : 'Print Settings'}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              {mr ? `प्रिंट करा (${expandedUnits.length})` : `Print (${expandedUnits.length})`}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close print modal"
              className="text-slate-400 hover:text-slate-700 cursor-pointer ml-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Preview Area */}
        <div id="bulk-qr-print-area" className="p-6 overflow-y-auto bg-slate-100 print:bg-white print:p-0">
          <div
            className={
              isThermal
                ? 'flex flex-col items-center gap-3 print:gap-0'
                : 'label-a4-grid grid justify-center'
            }
            style={
              isThermal
                ? undefined
                : {
                    gridTemplateColumns: `repeat(${settings.a4Columns}, ${cardWidthMm}mm)`,
                    gap: `${settings.a4GapMm}mm`,
                  }
            }
          >
            {expandedUnits.map((unit, idx) => renderSticker(unit, idx, false))}
          </div>
        </div>
      </div>

      {/* Print Settings Popup Modal */}
      {settingsOpen && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 print:hidden"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-[#0F3D91]" />
                <h4 className="text-sm font-bold text-slate-900">
                  {mr ? 'QR / बारकोड प्रिंट सेटिंग्ज आणि स्टिकर एडिटर' : 'QR & Barcode Print Settings & Sticker Editor'}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close print settings"
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {/* Mouse-Interactive Live Sticker Preview */}
              <div className="rounded-xl border border-slate-200 bg-slate-100 p-3 flex flex-col items-center gap-2">
                <div className="flex items-center justify-between w-full text-[11px] text-slate-600">
                  <span className="font-semibold">
                    {mr ? 'माऊसने थेट स्टिकर एडिट करा (Drag & Click)' : 'Interactive Sticker Canvas (Drag Handles & Click Text)'}
                  </span>
                  <span className="font-mono text-[#0F3D91] font-bold">
                    {dragInfo || `${cardWidthMm}mm × ${cardHeightMm}mm • Pad: ${settings.stickerPaddingMm}mm • Crop: ${settings.qrMargin}`}
                  </span>
                </div>
                {renderSticker(units[0], 0, true)}
                <div className="flex flex-wrap items-center justify-center gap-3 text-[10px] text-slate-500">
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-[#0F3D91]" />
                    {mr ? 'निळा हँडल: स्टिकर / QR / बारकोड साईज बदला' : 'Blue handles: Drag to resize Sticker / QR / Barcode'}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="inline-block w-2.5 h-2.5 rounded-xs bg-amber-500" />
                    {mr ? 'पिवळा कोपरा: क्रॉप/पॅडिंग' : 'Amber corner: Drag Crop/Padding'}
                  </span>
                  <span className="flex items-center gap-1">
                    <Pencil className="w-2.5 h-2.5" />
                    {mr ? 'नावावर क्लिक: नाव एडिट' : 'Click text: Edit Name/Note'}
                  </span>
                </div>
              </div>

              {/* Name & Custom Text Editor */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5 bg-blue-50/30">
                <p className="font-bold text-slate-800">
                  {mr ? 'नाव आणि मजकूर संपादन (Name & Text Edit)' : 'Name & Label Text Editor'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'दुकानाचे नाव (Shop Name)' : 'Shop Name Override'}
                    </label>
                    <input
                      type="text"
                      value={settings.customShopName}
                      onChange={(e) => updateSetting({ customShopName: e.target.value })}
                      placeholder={defaultShopName}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'किंमत लेबल (Price Prefix)' : 'Price Prefix'}
                    </label>
                    <input
                      type="text"
                      value={settings.pricePrefix}
                      onChange={(e) => updateSetting({ pricePrefix: e.target.value })}
                      placeholder="₹ / Offer ₹"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'अतिरिक्त टीप (Tagline)' : 'Custom Footer Note'}
                    </label>
                    <input
                      type="text"
                      value={settings.customNote}
                      onChange={(e) => updateSetting({ customNote: e.target.value })}
                      placeholder={mr ? 'उदा. 1 Yr Warranty' : 'e.g. 1 Yr Warranty'}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Dimension & Crop Adjustment */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3">
                <p className="font-bold text-slate-800">
                  {mr ? 'स्टिकर आकार व क्रॉप (Dimensions & Crop)' : 'Sticker Dimensions & Crop Adjustments'}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'पेपर / स्टिकर प्रीसेट' : 'Paper / Sticker Preset'}
                    </label>
                    <select
                      value={settings.format}
                      onChange={(e) => handleFormatChange(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                    >
                      {FORMAT_PRESETS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {mr ? item.labelMr : item.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'प्रती (प्रत्येक सायकलसाठी)' : 'Copies per Cycle'}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={settings.copiesPerUnit}
                      onChange={(e) =>
                        updateSetting({ copiesPerUnit: Math.max(1, Math.min(5, Number(e.target.value) || 1)) })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-semibold text-slate-700 mb-1">
                      <span>{mr ? 'रुंदी (Sticker Width)' : 'Sticker Width (mm)'}</span>
                      <span className="text-[#0F3D91] font-mono">{cardWidthMm} mm</span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={110}
                      step={1}
                      value={cardWidthMm}
                      onChange={(e) => updateSetting({ customWidthMm: Number(e.target.value) })}
                      className="w-full accent-[#0F3D91]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-semibold text-slate-700 mb-1">
                      <span>{mr ? 'उंची (Sticker Height)' : 'Sticker Height (mm)'}</span>
                      <span className="text-[#0F3D91] font-mono">{cardHeightMm} mm</span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={70}
                      step={1}
                      value={cardHeightMm}
                      onChange={(e) => updateSetting({ customHeightMm: Number(e.target.value) })}
                      className="w-full accent-[#0F3D91]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-semibold text-slate-700 mb-1">
                      <span>{mr ? 'अंतर्गत मार्जिन / क्रॉप (Padding)' : 'Inner Padding / Crop'}</span>
                      <span className="text-[#0F3D91] font-mono">{settings.stickerPaddingMm} mm</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={5}
                      step={0.5}
                      value={settings.stickerPaddingMm}
                      onChange={(e) => updateSetting({ stickerPaddingMm: Number(e.target.value) })}
                      className="w-full accent-[#0F3D91]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-semibold text-slate-700 mb-1">
                      <span>{mr ? 'QR बॉर्डर क्रॉप (Quiet Zone)' : 'QR Border Crop (Quiet Zone)'}</span>
                      <span className="text-[#0F3D91] font-mono">
                        {settings.qrMargin === 0 ? 'Tight Crop (0)' : settings.qrMargin}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={3}
                      step={1}
                      value={settings.qrMargin}
                      onChange={(e) => updateSetting({ qrMargin: Number(e.target.value) })}
                      className="w-full accent-[#0F3D91]"
                    />
                  </div>

                  {!isThermal && (
                    <>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {mr ? 'A4 एका ओळीत स्टिकर्स (Columns)' : 'A4 Columns per Row'}
                        </label>
                        <select
                          value={settings.a4Columns}
                          onChange={(e) => updateSetting({ a4Columns: Number(e.target.value) || 3 })}
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
                        >
                          <option value={2}>2 Columns</option>
                          <option value={3}>3 Columns</option>
                          <option value={4}>4 Columns</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">
                          {mr ? `स्टिकरमधील अंतर: ${settings.a4GapMm} mm` : `Sticker Gap: ${settings.a4GapMm} mm`}
                        </label>
                        <input
                          type="range"
                          min={0}
                          max={6}
                          step={1}
                          value={settings.a4GapMm}
                          onChange={(e) => updateSetting({ a4GapMm: Number(e.target.value) })}
                          className="w-full accent-[#0F3D91]"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* QR & Barcode Size Sliders */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-3 bg-slate-50/70">
                <p className="font-bold text-slate-800">
                  {mr ? 'QR, बारकोड व फॉन्ट आकार' : 'QR, Barcode & Font Size Adjustments'}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex justify-between font-semibold text-slate-700 mb-1">
                      <span>{mr ? 'QR कोड आकार (mm)' : 'QR Code Size'}</span>
                      <span className="text-[#0F3D91] font-mono">{settings.qrSizeMm} mm</span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={28}
                      step={1}
                      value={settings.qrSizeMm}
                      onChange={(e) => updateSetting({ qrSizeMm: Number(e.target.value) })}
                      className="w-full accent-[#0F3D91]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between font-semibold text-slate-700 mb-1">
                      <span>{mr ? 'बारकोड उंची (px)' : 'Barcode Height'}</span>
                      <span className="text-[#0F3D91] font-mono">{settings.barcodeHeightPx} px</span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={44}
                      step={2}
                      value={settings.barcodeHeightPx}
                      onChange={(e) => updateSetting({ barcodeHeightPx: Number(e.target.value) })}
                      className="w-full accent-[#0F3D91]"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'QR जागा (Position)' : 'QR Alignment'}
                    </label>
                    <select
                      value={settings.qrPosition}
                      onChange={(e) => updateSetting({ qrPosition: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value="right">{mr ? 'उजवीकडे (Right)' : 'Right Side'}</option>
                      <option value="center">{mr ? 'मध्यभागी (Middle)' : 'Middle (Center)'}</option>
                      <option value="left">{mr ? 'डावीकडे (Left)' : 'Left Side'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'बारकोड रेषेची जाडी' : 'Barcode Bar Thickness'}
                    </label>
                    <select
                      value={settings.barcodeWidth}
                      onChange={(e) => updateSetting({ barcodeWidth: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value={1}>Thin (1.0)</option>
                      <option value={1.2}>Normal (1.2)</option>
                      <option value={1.5}>Medium Bold (1.5)</option>
                      <option value={1.8}>Bold (1.8)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {mr ? 'अक्षरांचा आकार (Font Size)' : 'Text Font Size'}
                    </label>
                    <select
                      value={settings.fontScale}
                      onChange={(e) => updateSetting({ fontScale: Number(e.target.value) })}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    >
                      <option value={0.85}>{mr ? 'लहान (Small)' : 'Small'}</option>
                      <option value={1}>{mr ? 'मध्यम (Medium)' : 'Medium'}</option>
                      <option value={1.15}>{mr ? 'मोठा (Large)' : 'Large'}</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Visibility Toggles */}
              <div className="rounded-xl border border-slate-200 p-3.5 space-y-2.5">
                <p className="font-bold text-slate-800">
                  {mr ? 'स्टिकरवर कोणती माहिती प्रिंट करायची' : 'Fields to Include on Sticker'}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {[
                    ['showPrice', mr ? 'विक्री किंमत (Price ₹)' : 'Show Selling Price (₹)'],
                    ['showMrp', mr ? 'MRP किंमत दाखवा' : 'Show MRP'],
                    ['showShopName', mr ? 'दुकानाचे नाव' : 'Show Shop Name'],
                    ['showModelVariant', mr ? 'मॉडेल / रंग / आकार' : 'Show Model & Variant'],
                    ['showFrameNumber', mr ? 'फ्रेम क्रमांक' : 'Show Frame Number'],
                    ['showBarcodeText', mr ? 'बारकोडखाली नंबर' : 'Text Under Barcode'],
                    ['showBorder', mr ? 'स्टिकर बॉर्डर' : 'Show Sticker Border'],
                  ].map(([key, label]) => (
                    <label
                      key={key}
                      className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(settings[key])}
                        onChange={(e) => updateSetting({ [key]: e.target.checked })}
                        className="accent-[#0F3D91]"
                      />
                      <span className="font-medium text-slate-700">{label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between px-5 py-3.5 border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => setSettings(DEFAULT_LABEL_PRINT_SETTINGS)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {mr ? 'डिफॉल्ट सेटिंग्ज' : 'Reset Default'}
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="rounded-lg bg-[#0F3D91] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                {mr ? 'सेव्ह करा व लागू करा' : 'Apply & Save Settings'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
