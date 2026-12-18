import { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, ShieldCheck } from 'lucide-react';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../i18n/LanguageContext';

function computeIndianFyChoices() {
  const now = new Date();
  const y = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1;
  return [
    {
      fy_code: `${y}-${String((y + 1) % 100).padStart(2, '0')}`,
      label: `FY ${y}-${String((y + 1) % 100).padStart(2, '0')} (Current Indian FY)`,
      start_date: `${y}-04-01`,
      end_date: `${y + 1}-03-31`,
    },
    {
      fy_code: `${y - 1}-${String(y % 100).padStart(2, '0')}`,
      label: `FY ${y - 1}-${String(y % 100).padStart(2, '0')} (Previous FY)`,
      start_date: `${y - 1}-04-01`,
      end_date: `${y}-03-31`,
    },
  ];
}

export default function FyOnboardingModal() {
  const { authUser, fyConfigured, refreshSession, refreshFinancialYears, selectFinancialYear } = useAuth();
  const { language } = useLanguage();
  const choices = useMemo(() => computeIndianFyChoices(), []);

  const [selectedPreset, setSelectedPreset] = useState(choices[0].fy_code);
  const [customMode, setCustomMode] = useState(false);
  const [customCode, setCustomCode] = useState(choices[0].fy_code);
  const [startDate, setStartDate] = useState(choices[0].start_date);
  const [endDate, setEndDate] = useState(choices[0].end_date);
  const [startingRetailSeq, setStartingRetailSeq] = useState('1');
  const [startingWholesaleSeq, setStartingWholesaleSeq] = useState('1');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!authUser || authUser.role === 'SUPER_ADMIN' || fyConfigured) {
    return null;
  }

  const handlePresetChange = (code) => {
    setSelectedPreset(code);
    const match = choices.find((c) => c.fy_code === code);
    if (match) {
      setCustomCode(match.fy_code);
      setStartDate(match.start_date);
      setEndDate(match.end_date);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const fyCode = customMode ? customCode.trim() : selectedPreset;
      const { data } = await apiClient.post('/financial-years/select-active', {
        code: fyCode,
        fy_code: fyCode,
        start_date: startDate,
        end_date: endDate,
        starting_retail_seq: Math.max(1, parseInt(startingRetailSeq, 10) || 1),
        starting_wholesale_seq: Math.max(1, parseInt(startingWholesaleSeq, 10) || 1),
      });
      const createdFy = data?.fy || data?.financial_year;
      if (createdFy?.id) {
        selectFinancialYear(createdFy.id);
      }
      await refreshFinancialYears();
      await refreshSession(null, { background: true });
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to configure active financial year');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="bg-gradient-to-r from-[#0F3D91] to-[#1D4ED8] px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5" />
            <div>
              <h2 className="text-base font-bold">
                {language === 'mr' ? 'सक्रिय आर्थिक वर्ष निवडा' : 'Select Active Financial Year'}
              </h2>
              <p className="text-xs text-blue-100">
                {language === 'mr'
                  ? 'बिल क्रमांक व खातेवही सुरू करण्यापूर्वी आर्थिक वर्ष निश्चित करा.'
                  : 'Required once after shop registration to initialize GST invoice numbering & books.'}
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wide text-slate-600">
              {language === 'mr' ? 'आर्थिक वर्ष (Financial Year)' : 'Financial Year'}
            </label>
            <div className="grid grid-cols-1 gap-2">
              {choices.map((c) => (
                <label
                  key={c.fy_code}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 cursor-pointer transition ${
                    !customMode && selectedPreset === c.fy_code
                      ? 'border-[#0F3D91] bg-blue-50/70 text-[#0F3D91]'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name="fy_preset"
                      checked={!customMode && selectedPreset === c.fy_code}
                      onChange={() => {
                        setCustomMode(false);
                        handlePresetChange(c.fy_code);
                      }}
                    />
                    <div>
                      <p className="text-sm font-bold">{c.label}</p>
                      <p className="text-[11px] text-slate-500">
                        {c.start_date} to {c.end_date}
                      </p>
                    </div>
                  </div>
                  {!customMode && selectedPreset === c.fy_code && <CheckCircle2 className="w-4 h-4 text-[#0F3D91]" />}
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setCustomMode((v) => !v)}
              className="text-xs font-semibold text-[#0F3D91] hover:underline cursor-pointer"
            >
              {customMode ? 'Use standard Indian FY preset' : 'Customize FY dates or code'}
            </button>
          </div>

          {customMode && (
            <div className="grid grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">FY Code</label>
                <input
                  type="text"
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  placeholder="2026-27"
                  required
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Start Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">End Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Starting Retail Invoice Seq
              </label>
              <input
                type="number"
                min="1"
                value={startingRetailSeq}
                onChange={(e) => setStartingRetailSeq(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Starting Wholesale Invoice Seq
              </label>
              <input
                type="number"
                min="1"
                value={startingWholesaleSeq}
                onChange={(e) => setStartingWholesaleSeq(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-800">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Invoices will be formatted as{' '}
              <strong>
                RET/{(customMode ? customCode : selectedPreset).replace(/^20/, '')}/0001
              </strong>{' '}
              and{' '}
              <strong>
                WHL/{(customMode ? customCode : selectedPreset).replace(/^20/, '')}/0001
              </strong>.
            </span>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-[#0F3D91] py-2.5 text-sm font-bold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
          >
            {saving ? 'Activating Financial Year...' : 'Confirm & Start Billing'}
          </button>
        </form>
      </div>
    </div>
  );
}
