import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Layers,
  Plus,
  Printer,
  QrCode,
  ScanLine,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import apiClient from '../../api/client';
import { sanitizeNumericInput } from '../../utils/numericInput';
import { useLanguage } from '../../i18n/LanguageContext';

export default function BulkStockModal({ isOpen, onClose, activeShop, onSuccess }) {
  const { language } = useLanguage();
  const mr = language === 'mr';
  const [models, setModels] = useState([]);
  const [firms, setFirms] = useState([]);
  const [loadingMeta, setLoadingMeta] = useState(false);

  const [modelId, setModelId] = useState('');
  const [firmId, setFirmId] = useState('');
  const [hsnCode, setHsnCode] = useState('87120010');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [mrp, setMrp] = useState('');

  const [entryMode, setEntryMode] = useState('series'); // 'series' | 'scanner'

  // Auto-Series Generator state
  const [prefix, setPrefix] = useState('HERO-26-');
  const [startNumber, setStartNumber] = useState('101');
  const [digits, setDigits] = useState('3');
  const [quantity, setQuantity] = useState('5');

  // Rapid Scanner / Paste Mode state
  const [scanInput, setScanInput] = useState('');
  const [pasteInput, setPasteInput] = useState('');
  const [scanWarning, setScanWarning] = useState('');
  const scanInputRef = useRef(null);

  // Editable preview rows
  const [rows, setRows] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setScanWarning('');
    setLoadingMeta(true);
    Promise.all([apiClient.get('/masters/models'), apiClient.get('/firms')])
      .then(([mRes, fRes]) => {
        const modelList = mRes.data?.models || mRes.data || [];
        const firmList = fRes.data?.firms || fRes.data || [];
        setModels(modelList);
        setFirms(firmList);
        if (modelList.length > 0 && !modelId) {
          const first = modelList[0];
          setModelId(first.id);
          setHsnCode(first.hsn_code || '87120010');
        }
        if (firmList.length > 0 && !firmId) {
          const defFirm = firmList.find((f) => f.is_default || f.is_active) || firmList[0];
          setFirmId(defFirm.id);
        }
      })
      .catch(() => {
        setError(mr ? 'सायकल मॉडेल किंवा फर्म लोड करता आले नाहीत.' : 'Failed to load cycle models or firms.');
      })
      .finally(() => setLoadingMeta(false));
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && entryMode === 'scanner') {
      setTimeout(() => scanInputRef.current?.focus(), 60);
    }
  }, [isOpen, entryMode]);

  const selectedModel = useMemo(
    () => models.find((m) => m.id === modelId) || null,
    [models, modelId]
  );

  function handleModelChange(nextId) {
    setModelId(nextId);
    const m = models.find((item) => item.id === nextId);
    if (m) {
      setHsnCode(m.hsn_code || '87120010');
    }
  }

  // Detect duplicate frame numbers inside the preview table in real time
  const duplicateFrameSet = useMemo(() => {
    const counts = new Map();
    for (const r of rows) {
      const f = String(r.frame_number || '').trim().toUpperCase();
      if (!f) continue;
      counts.set(f, (counts.get(f) || 0) + 1);
    }
    const dups = new Set();
    counts.forEach((c, f) => {
      if (c > 1) dups.add(f);
    });
    return dups;
  }, [rows]);

  function handleGenerateSeries() {
    setError('');
    setScanWarning('');
    const qty = Math.max(1, Math.min(200, Number(quantity) || 1));
    const start = Math.max(0, Number(startNumber) || 1);
    const padLen = Math.max(1, Math.min(10, Number(digits) || 3));
    const cleanPrefix = String(prefix || '').trim().toUpperCase();

    const existingSet = new Set(rows.map((r) => String(r.frame_number || '').trim().toUpperCase()));
    const generated = [];
    for (let i = 0; i < qty; i += 1) {
      const numStr = String(start + i).padStart(padLen, '0');
      const frame = `${cleanPrefix}${numStr}`;
      if (!existingSet.has(frame)) {
        existingSet.add(frame);
        generated.push({
          key: `${frame}-${Date.now()}-${i}`,
          frame_number: frame,
          color: selectedModel?.variant_color || '',
          battery_serial: '',
          motor_serial: '',
          charger_serial: '',
        });
      }
    }
    setRows((prev) => [...prev, ...generated].slice(0, 200));
  }

  function appendScannedFrames(rawLines) {
    setScanWarning('');
    const tokens = rawLines
      .map((t) => String(t || '').trim().toUpperCase())
      .filter(Boolean);
    if (tokens.length === 0) return;

    const existingSet = new Set(rows.map((r) => String(r.frame_number || '').trim().toUpperCase()));
    const added = [];
    const skippedDups = [];

    for (const tok of tokens) {
      if (existingSet.has(tok)) {
        skippedDups.push(tok);
      } else {
        existingSet.add(tok);
        added.push({
          key: `${tok}-${Date.now()}-${added.length}`,
          frame_number: tok,
          color: selectedModel?.variant_color || '',
          battery_serial: '',
          motor_serial: '',
          charger_serial: '',
        });
      }
    }

    if (added.length > 0) {
      setRows((prev) => [...prev, ...added].slice(0, 200));
    }
    if (skippedDups.length > 0) {
      setScanWarning(`Skipped duplicate frame(s): ${skippedDups.join(', ')}`);
    }
  }

  function handleScannerKeyDown(e) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (!scanInput.trim()) return;
    appendScannedFrames([scanInput]);
    setScanInput('');
  }

  function handlePasteAppend() {
    const lines = pasteInput.split(/[\r\n,;]+/);
    appendScannedFrames(lines);
    setPasteInput('');
  }

  function updateRow(idx, field, value) {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, [field]: value } : r))
    );
  }

  function removeRow(idx) {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  }

  async function handleSubmit(printAfterSave) {
    setError('');
    if (!modelId) {
      setError(mr ? 'सायकल मॉडेल निवडा.' : 'Please select a Cycle Model.');
      return;
    }
    if (rows.length === 0) {
      setError(mr ? 'किमान १ सायकल फ्रेम क्रमांक तयार करा किंवा स्कॅन करा.' : 'Please generate or scan at least 1 cycle frame number.');
      return;
    }
    if (duplicateFrameSet.size > 0) {
      setError(
        `Please resolve duplicate frame numbers in the list: ${Array.from(duplicateFrameSet).join(', ')}`
      );
      return;
    }

    const pur = Number(purchasePrice) || 0;
    const sell = Number(sellingPrice) || 0;
    const mrpVal = Number(mrp) || sell;
    if (pur < 0 || sell < 0 || mrpVal < 0) {
      setError(mr ? 'किंमत शून्यापेक्षा कमी असू शकत नाही.' : 'Prices cannot be negative.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        model_id: modelId,
        firm_id: firmId || undefined,
        hsn_code: hsnCode.trim() || '87120010',
        purchase_price: Number(purchasePrice) || 0,
        selling_price: Number(sellingPrice) || 0,
        mrp: Number(mrp) || Number(sellingPrice) || 0,
        units: rows.map((r) => ({
          frame_number: String(r.frame_number || '').trim().toUpperCase(),
          color: String(r.color || '').trim() || undefined,
          battery_serial: String(r.battery_serial || '').trim() || undefined,
          motor_serial: String(r.motor_serial || '').trim() || undefined,
          charger_serial: String(r.charger_serial || '').trim() || undefined,
        })),
      };

      const { data } = await apiClient.post('/stock/bulk-add', payload);
      setRows([]);
      onSuccess?.(data, printAfterSave);
    } catch (err) {
      setError(err.response?.data?.error || (mr ? 'एकत्रित सायकल साठा जतन करता आला नाही.' : 'Failed to save bulk cycle stock.'));
    } finally {
      setSubmitting(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="bg-white rounded-xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Layers className="w-5 h-5 text-[#0F3D91]" />
              {mr ? 'सायकलची एकत्रित नोंद (फ्रेम मालिका आणि QR लेबल)' : 'Bulk Add Cycles (Frame Series & QR Labels)'}
            </h3>
            <p className="text-xs text-slate-500">
              {activeShop?.shop_name || 'CyclePro Shop'} &bull; {mr ? 'एका बॅचमध्ये २०० पर्यंत अनोख्या सायकली / ई-सायकली जोडा' : 'Add up to 200 unique bicycles / E-Cycles in one batch'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Top Model & Pricing Fields */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mr ? 'सायकल मॉडेल *' : 'Cycle Model *'}
              </label>
              <select
                value={modelId}
                onChange={(e) => handleModelChange(e.target.value)}
                disabled={loadingMeta}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">{mr ? 'सायकल मॉडेल निवडा...' : 'Select Cycle Model...'}</option>
                {models.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.brand_name} — {m.name}
                    {m.variant_size ? ` (${m.variant_size})` : ''}
                    {m.is_electric ? ' [E-Cycle]' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mr ? 'फर्म / बिलिंग संस्था' : 'Firm / Billing Entity'}
              </label>
              <select
                value={firmId}
                onChange={(e) => setFirmId(e.target.value)}
                disabled={loadingMeta}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">{mr ? 'डिफॉल्ट सक्रिय फर्म' : 'Default Active Firm'}</option>
                {firms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.firm_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mr ? 'HSN क्रमांक' : 'HSN Code'}
              </label>
              <input
                type="text"
                value={hsnCode}
                onChange={(e) => setHsnCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mr ? 'खरेदी किंमत (₹)' : 'Purchase Price (₹)'}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={purchasePrice}
                onChange={(e) => setPurchasePrice(sanitizeNumericInput(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mr ? 'विक्री किंमत (₹)' : 'Selling Price (₹)'}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={sellingPrice}
                onChange={(e) => setSellingPrice(sanitizeNumericInput(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {mr ? 'कमाल विक्री किंमत (₹)' : 'MRP (₹)'}
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={mrp}
                onChange={(e) => setMrp(sanitizeNumericInput(e.target.value))}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Entry Mode Tabs */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEntryMode('series')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    entryMode === 'series'
                      ? 'bg-[#0F3D91] text-white'
                      : 'bg-white text-slate-700 border border-slate-300'
                  }`}
                >
                  {mr ? 'स्वयं-मालिका निर्मिती' : 'Auto-Series Generator'}
                </button>
                <button
                  type="button"
                  onClick={() => setEntryMode('scanner')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    entryMode === 'scanner'
                      ? 'bg-[#0F3D91] text-white'
                      : 'bg-white text-slate-700 border border-slate-300'
                  }`}
                >
                  <ScanLine className="w-3.5 h-3.5" />
                  {mr ? 'जलद स्कॅनर / पेस्ट मोड' : 'Rapid Scanner / Paste Mode'}
                </button>
              </div>
              {rows.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRows([])}
                  className="text-xs font-semibold text-red-600 hover:underline cursor-pointer"
                >
                  {mr ? 'सर्व साफ करा' : 'Clear All'} ({rows.length})
                </button>
              )}
            </div>

            {entryMode === 'series' ? (
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 items-end">
                <div className="col-span-2 md:col-span-1">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {mr ? 'फ्रेम उपसर्ग' : 'Frame Prefix'}
                  </label>
                  <input
                    type="text"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="HERO-26-"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {mr ? 'सुरुवात क्रमांक' : 'Start Number'}
                  </label>
                  <input
                    type="number"
                    min="0"
                    placeholder="1"
                    value={startNumber}
                    onChange={(e) => setStartNumber(sanitizeNumericInput(e.target.value, { allowDecimal: false }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {mr ? 'अंक / पॅडिंग' : 'Digits / Padding'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    placeholder="3"
                    value={digits}
                    onChange={(e) => setDigits(sanitizeNumericInput(e.target.value, { allowDecimal: false }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {mr ? 'संख्या (जास्तीत जास्त २००)' : 'Quantity (Max 200)'}
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    placeholder="1"
                    value={quantity}
                    onChange={(e) => setQuantity(sanitizeNumericInput(e.target.value, { allowDecimal: false }))}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleGenerateSeries}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {mr ? 'ओळी तयार करा' : 'Generate Rows'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {mr ? 'फ्रेम बारकोड स्कॅन करा (Enter दाबा)' : 'Scan Frame Barcode (Press Enter)'}
                  </label>
                  <input
                    ref={scanInputRef}
                    type="text"
                    value={scanInput}
                    onChange={(e) => setScanInput(e.target.value)}
                    onKeyDown={handleScannerKeyDown}
                    placeholder={mr ? 'येथे फोकस करा आणि फ्रेम बारकोड स्कॅन करा...' : 'Focus here & scan frame barcode...'}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {mr ? 'किंवा अनेक फ्रेम क्रमांक पेस्ट करा (प्रति ओळ एक)' : 'Or Paste Multiple Frame Numbers (One per line)'}
                  </label>
                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      value={pasteInput}
                      onChange={(e) => setPasteInput(e.target.value)}
                      placeholder="FRAME-001&#10;FRAME-002"
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono uppercase"
                    />
                    <button
                      type="button"
                      onClick={handlePasteAppend}
                      className="rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-900 cursor-pointer self-start"
                    >
                      {mr ? 'ओळी जोडा' : 'Add Lines'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {scanWarning && (
              <p className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                {scanWarning}
              </p>
            )}
          </div>

          {/* Preview Table */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                {mr ? 'नग पूर्वावलोकन' : 'Preview Units'} ({rows.length})
                {selectedModel?.is_electric && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 border border-amber-200">
                    <Zap className="w-3 h-3" /> {mr ? 'ई-सायकल अनुक्रमांक सक्रिय' : 'E-Cycle Serials Enabled'}
                  </span>
                )}
              </h4>
            </div>

            {rows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
                {mr ? <>वरील 'स्वयं-मालिका निर्मिती' किंवा 'जलद स्कॅनर' वापरून सायकल नग भरा.</> : <>Use <strong>Auto-Series Generator</strong> or <strong>Rapid Scanner</strong> above to populate cycle units.</>}
              </div>
            ) : (
              <div className="border border-slate-200 rounded-xl overflow-x-auto max-h-64">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 w-10">#</th>
                      <th className="px-3 py-2">{mr ? 'फ्रेम क्रमांक *' : 'Frame Number *'}</th>
                      <th className="px-3 py-2">{mr ? 'रंग' : 'Color'}</th>
                      {selectedModel?.is_electric && (
                        <>
                          <th className="px-3 py-2">{mr ? 'बॅटरी अनुक्रमांक' : 'Battery Serial'}</th>
                          <th className="px-3 py-2">{mr ? 'मोटर अनुक्रमांक' : 'Motor Serial'}</th>
                          <th className="px-3 py-2">{mr ? 'चार्जर अनुक्रमांक' : 'Charger Serial'}</th>
                        </>
                      )}
                      <th className="px-3 py-2 text-right w-12">{mr ? 'हटवा' : 'Del'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((r, idx) => {
                      const cleanF = String(r.frame_number || '').trim().toUpperCase();
                      const isDup = duplicateFrameSet.has(cleanF);
                      return (
                        <tr key={r.key} className={isDup ? 'bg-red-50' : 'hover:bg-slate-50'}>
                          <td className="px-3 py-1.5 text-slate-400">{idx + 1}</td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={r.frame_number}
                              onChange={(e) => updateRow(idx, 'frame_number', e.target.value.toUpperCase())}
                              className={`w-full rounded border px-2 py-1 font-mono font-semibold uppercase ${
                                isDup ? 'border-red-500 bg-white text-red-700' : 'border-slate-300'
                              }`}
                            />
                          </td>
                          <td className="px-3 py-1.5">
                            <input
                              type="text"
                              value={r.color}
                              onChange={(e) => updateRow(idx, 'color', e.target.value)}
                              placeholder="Standard"
                              className="w-full rounded border border-slate-300 px-2 py-1"
                            />
                          </td>
                          {selectedModel?.is_electric && (
                            <>
                              <td className="px-3 py-1.5">
                                <input
                                  type="text"
                                  value={r.battery_serial}
                                  onChange={(e) => updateRow(idx, 'battery_serial', e.target.value)}
                                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
                                />
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  type="text"
                                  value={r.motor_serial}
                                  onChange={(e) => updateRow(idx, 'motor_serial', e.target.value)}
                                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
                                />
                              </td>
                              <td className="px-3 py-1.5">
                                <input
                                  type="text"
                                  value={r.charger_serial}
                                  onChange={(e) => updateRow(idx, 'charger_serial', e.target.value)}
                                  className="w-full rounded border border-slate-300 px-2 py-1 font-mono"
                                />
                              </td>
                            </>
                          )}
                          <td className="px-3 py-1.5 text-right">
                            <button
                              type="button"
                              onClick={() => removeRow(idx)}
                              className="text-slate-400 hover:text-red-600 cursor-pointer"
                              title={mr ? 'ओळ हटवा' : 'Remove row'}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {mr ? 'रद्द करा' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={submitting || rows.length === 0}
            onClick={() => handleSubmit(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#0F3D91] bg-white px-4 py-2 text-sm font-semibold text-[#0F3D91] hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            {mr ? 'साठा जतन करा' : 'Save Stock'} ({rows.length})
          </button>
          <button
            type="button"
            disabled={submitting || rows.length === 0}
            onClick={() => handleSubmit(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            {mr ? 'जतन करा आणि सर्व QR लेबल छापा' : 'Save & Print All QR Labels'}
          </button>
        </div>
      </div>
    </div>
  );
}
