import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Calculator,
  FileCode2,
  FileSpreadsheet,
  RefreshCw,
  Scale,
  TrendingUp,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { GST_STRINGS } from '../i18n/gstStrings';
import { useLanguage } from '../i18n/LanguageContext';
import { formatINR } from '../utils/formatters';
import Gstr1Tab from '../components/gst/Gstr1Tab';
import Gstr3bTab from '../components/gst/Gstr3bTab';
import Gstr2bTab from '../components/gst/Gstr2bTab';
import HsnExpenseItcTab from '../components/gst/HsnExpenseItcTab';
import AccountingTab from '../components/gst/AccountingTab';
import AuditEInvoiceTab from '../components/gst/AuditEInvoiceTab';

function getCurrentIndianFy() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

function buildFyOptions() {
  const curStart = Number(getCurrentIndianFy().split('-')[0]);
  return [curStart - 1, curStart, curStart + 1].map(
    (s) => `${s}-${String((s + 1) % 100).padStart(2, '0')}`
  );
}

function buildMonthOptions(fy, language = 'en') {
  const startYear = Number(fy.split('-')[0]);
  const months = language === 'mr'
    ? [[4,'एप्रिल'],[5,'मे'],[6,'जून'],[7,'जुलै'],[8,'ऑगस्ट'],[9,'सप्टेंबर'],[10,'ऑक्टोबर'],[11,'नोव्हेंबर'],[12,'डिसेंबर'],[1,'जानेवारी'],[2,'फेब्रुवारी'],[3,'मार्च']]
    : [[4,'Apr'],[5,'May'],[6,'Jun'],[7,'Jul'],[8,'Aug'],[9,'Sep'],[10,'Oct'],[11,'Nov'],[12,'Dec'],[1,'Jan'],[2,'Feb'],[3,'Mar']];
  return months.map(([m, label]) => {
    const yr = m >= 4 ? startYear : startYear + 1;
    const code = `${String(m).padStart(2, '0')}-${yr}`;
    return { value: code, label: `${label} ${yr} (${code})` };
  });
}

function GstAccountingContent({ activeShop, activeFirm }) {
  const shopId = activeShop?.id || '';
  const firmId = activeFirm?.id || '';
  const { language } = useLanguage();
  const strings = GST_STRINGS[language] || GST_STRINGS.en;

  const [fy, setFy] = useState(getCurrentIndianFy);
  const [period, setPeriod] = useState('FULL_FY');
  const [activeTab, setActiveTab] = useState('gstr1');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [exportingJson, setExportingJson] = useState(false);

  const [summary, setSummary] = useState(null);
  const [gstr1, setGstr1] = useState(null);
  const [gstr3b, setGstr3b] = useState(null);
  const [gstr2b, setGstr2b] = useState(null);
  const [rates, setRates] = useState([]);
  const [expenseItc, setExpenseItc] = useState(null);
  const [pnl, setPnl] = useState(null);
  const [trialBalance, setTrialBalance] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  const fyOptions = useMemo(() => buildFyOptions(), []);
  const monthOptions = useMemo(() => buildMonthOptions(fy, language), [fy, language]);

  const queryParams = useMemo(() => {
    const p = { fy };
    if (period && period !== 'FULL_FY') p.period = period;
    return p;
  }, [fy, period]);

  const fetchAllData = useCallback(async () => {
    if (!shopId) return;
    setLoading(true);
    setError('');
    try {
      const [
        sumRes,
        g1Res,
        g3Res,
        g2Res,
        rateRes,
        expRes,
        pnlRes,
        tbRes,
        audRes,
      ] = await Promise.all([
        apiClient.get('/gst/summary', { params: queryParams }),
        apiClient.get('/gst/gstr1', { params: queryParams }),
        apiClient.get('/gst/gstr3b', { params: queryParams }),
        apiClient.get('/gst/gstr2b', { params: queryParams }),
        apiClient.get('/gst/rates'),
        apiClient.get('/gst/expense-itc', { params: queryParams }),
        apiClient.get('/gst/accounting/pnl', { params: { fy } }),
        apiClient.get('/gst/accounting/trial-balance', { params: { fy } }),
        apiClient.get('/gst/audit-trail', { params: { limit: 50 } }),
      ]);

      setSummary(sumRes.data);
      setGstr1(g1Res.data);
      setGstr3b(g3Res.data);
      setGstr2b(g2Res.data);
      setRates(rateRes.data?.rates || []);
      setExpenseItc(expRes.data);
      setPnl(pnlRes.data);
      setTrialBalance(tbRes.data);
      setAuditLogs(audRes.data?.logs || []);
    } catch (err) {
      setError(err?.response?.data?.message || err.message || (language === 'mr' ? 'जीएसटी आणि लेखा माहिती लोड करता आली नाही' : 'Failed to load GST & Accounting data'));
    } finally {
      setLoading(false);
    }
  }, [queryParams, fy, shopId, firmId]);

  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const handleExportGstr1Json = async () => {
    setExportingJson(true);
    try {
      const res = await apiClient.get('/gst/gstr1/export-json', { params: queryParams });
      const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `GSTR1_${fy}_${period}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(err?.response?.data?.message || err.message || (language === 'mr' ? 'निर्यात अयशस्वी' : 'Export failed'));
    } finally {
      setExportingJson(false);
    }
  };

  const handleExportCaPack = () => {
    const pack = {
      generated_at: new Date().toISOString(),
      financial_year: fy,
      return_period: period,
      summary,
      gstr1,
      gstr3b,
      expense_itc: expenseItc,
      profit_and_loss: pnl,
      trial_balance: trialBalance,
    };
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `CA_Statutory_Pack_FY_${fy}_${period}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImport2b = async (payload) => {
    await apiClient.post('/gst/gstr2b/import', payload);
    await fetchAllData();
  };

  const handleUpdateEligibility = async (id, body) => {
    await apiClient.patch(`/gst/gstr2b/${id}`, body);
    await fetchAllData();
  };

  const handleCreatePurchaseFrom2b = async (id) => {
    await apiClient.post(`/gst/gstr2b/${id}/create-purchase`);
    await fetchAllData();
  };

  const handleSaveRate = async (payload) => {
    if (payload.id) {
      await apiClient.put(`/gst/rates/${payload.id}`, payload);
    } else {
      await apiClient.post('/gst/rates', payload);
    }
    await fetchAllData();
  };

  const handleDeleteRate = async (id) => {
    if (!window.confirm(language === 'mr' ? 'हा HSN जीएसटी दर निष्क्रिय करायचा?' : 'Deactivate this HSN GST rate?')) return;
    await apiClient.delete(`/gst/rates/${id}`);
    await fetchAllData();
  };

  const handlePreviewEInvoice = async (invoiceId) => {
    const res = await apiClient.get(`/gst/einvoice/${invoiceId}/preview-json`);
    return res.data;
  };

  const gstMode = summary?.shop_profile?.gst_mode || 'REGULAR';
  const modeLabel =
    gstMode === 'COMPOSITION'
      ? strings.gstModeComposition
      : gstMode === 'NON_GST'
      ? strings.gstModeNonGst
      : strings.gstModeRegular;

  const netPayableAmount = summary?.composition_summary?.applicable
    ? summary.composition_summary.total_payable
    : summary?.net_payable?.total_net_payable || 0;

  const tabs = [
    { key: 'gstr1', label: strings.tabGstr1 },
    { key: 'gstr3b', label: strings.tabGstr3b },
    { key: 'gstr2b', label: strings.tabGstr2b },
    { key: 'hsn', label: strings.tabHsnItc },
    { key: 'accounting', label: strings.tabAccounting },
    { key: 'audit', label: strings.tabAuditEinvoice },
  ];

  return (
    <div className="space-y-6">
      {/* Top Control Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">{strings.pageTitle}</h1>
            <span
              className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                gstMode === 'REGULAR'
                  ? 'bg-emerald-100 text-emerald-800'
                  : gstMode === 'COMPOSITION'
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-slate-200 text-slate-700'
              }`}
            >
              {modeLabel}
              {summary?.shop_profile?.gstin ? ` · ${summary.shop_profile.gstin}` : ''}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">{strings.pageSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={fy}
            onChange={(e) => {
              setFy(e.target.value);
              setPeriod('FULL_FY');
            }}
            aria-label={strings.fyLabel}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            {fyOptions.map((opt) => (
              <option key={opt} value={opt}>
                FY {opt}
              </option>
            ))}
          </select>

          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            aria-label={strings.periodLabel}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
          >
            <option value="FULL_FY">{strings.fullFy} (Apr–Mar)</option>
            <option value="Q1">{language === 'mr' ? 'तिमाही १ (एप्रिल–जून)' : 'Q1 (Apr–Jun)'}</option>
            <option value="Q2">{language === 'mr' ? 'तिमाही २ (जुलै–सप्टेंबर)' : 'Q2 (Jul–Sep)'}</option>
            <option value="Q3">{language === 'mr' ? 'तिमाही ३ (ऑक्टोबर–डिसेंबर)' : 'Q3 (Oct–Dec)'}</option>
            <option value="Q4">{language === 'mr' ? 'तिमाही ४ (जानेवारी–मार्च)' : 'Q4 (Jan–Mar)'}</option>
            {monthOptions.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={fetchAllData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            {strings.refreshData}
          </button>

          <button
            type="button"
            onClick={handleExportGstr1Json}
            disabled={exportingJson}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-700 disabled:opacity-50"
          >
            <FileCode2 className="w-3.5 h-3.5" />
            {strings.exportGstr1Json}
          </button>

          <button
            type="button"
            onClick={handleExportCaPack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
          >
            <Archive className="w-3.5 h-3.5" />
            {strings.exportCaPack}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-800">
          {error}
        </div>
      )}

      {/* Top 5 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{strings.kpiOutputTax}</span>
            <FileSpreadsheet className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
            {formatINR(summary?.output_tax?.total)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Turnover: {formatINR(summary?.output_tax?.taxable_turnover)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{strings.kpiInputItc}</span>
            <Calculator className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 text-xl font-bold text-emerald-700 tabular-nums">
            {formatINR(summary?.input_itc?.total)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {strings.kpiPurchasesExpenses}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{strings.kpiNetPayable}</span>
            <Scale className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 text-xl font-bold text-amber-700 tabular-nums">
            {formatINR(netPayableAmount)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            {strings.kpiCarryForward}: {formatINR(summary?.net_payable?.carry_forward_itc?.total)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{strings.kpiUnmatched2b}</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-2 text-xl font-bold text-rose-700 tabular-nums">
            {summary?.gstr2b_unmatched_count ?? 0}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Mismatched / Missing Invoices
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{strings.kpiNetProfit}</span>
            <TrendingUp className="w-4 h-4 text-slate-700" />
          </div>
          <div className="mt-2 text-xl font-bold text-slate-900 tabular-nums">
            {pnl?.profit_restricted ? strings.kpiRestricted : formatINR(pnl?.net_profit)}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            FY {fy}
          </div>
        </div>
      </div>

      {/* 6 Navigation Tabs */}
      <div className="bg-white border border-slate-200 rounded-xl p-1.5 flex flex-wrap gap-1">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === tab.key
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Tab Content */}
      {loading && !summary ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
          {strings.loading}
        </div>
      ) : (
        <>
          {activeTab === 'gstr1' && (
            <Gstr1Tab
              data={gstr1}
              strings={strings}
              onExportJson={handleExportGstr1Json}
              exportingJson={exportingJson}
            />
          )}
          {activeTab === 'gstr3b' && (
            <Gstr3bTab gstr3b={gstr3b} summary={summary} strings={strings} />
          )}
          {activeTab === 'gstr2b' && (
            <Gstr2bTab
              data={gstr2b}
              strings={strings}
              defaultPeriod={period}
              onImport2b={handleImport2b}
              onUpdateEligibility={handleUpdateEligibility}
              onCreatePurchase={handleCreatePurchaseFrom2b}
            />
          )}
          {activeTab === 'hsn' && (
            <HsnExpenseItcTab
              rates={rates}
              expenseItc={expenseItc}
              strings={strings}
              onSaveRate={handleSaveRate}
              onDeleteRate={handleDeleteRate}
            />
          )}
          {activeTab === 'accounting' && (
            <AccountingTab pnl={pnl} trialBalance={trialBalance} strings={strings} />
          )}
          {activeTab === 'audit' && (
            <AuditEInvoiceTab
              auditLogs={auditLogs}
              gstr1={gstr1}
              onPreviewEInvoice={handlePreviewEInvoice}
              strings={strings}
            />
          )}
        </>
      )}
    </div>
  );
}

export default function GstAccountingPage() {
  return (
    <AppShell>
      {({ activeShop, activeFirm }) => (
        <GstAccountingContent activeShop={activeShop} activeFirm={activeFirm} />
      )}
    </AppShell>
  );
}
