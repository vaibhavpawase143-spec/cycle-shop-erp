import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Download,
  FileJson,
  Lock,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { REPORTS_STRINGS } from '../i18n/reportsStrings';

function getDateRangePreset(preset) {
  const now = new Date();
  const iso = (d) => d.toISOString().slice(0, 10);
  const today = iso(now);

  if (preset === 'TODAY') return { from: today, to: today };
  if (preset === 'WEEK') {
    const start = new Date(now);
    start.setDate(now.getDate() - 7);
    return { from: iso(start), to: today };
  }
  if (preset === 'MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: iso(start), to: today };
  }
  if (preset === 'QUARTER') {
    const qMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qMonth, 1);
    return { from: iso(start), to: today };
  }
  if (preset === 'FY') {
    const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return { from: `${fyYear}-04-01`, to: today };
  }
  if (preset === 'ALL_TIME') {
    return { from: '2020-01-01', to: today };
  }
  return { from: '2020-01-01', to: today };
}

function ReportsContent({ profile }) {
  const { language } = useLanguage();
  const t = REPORTS_STRINGS[language] || REPORTS_STRINGS.en;
  const [categories, setCategories] = useState({});
  const [customSources, setCustomSources] = useState({});
  const [activeCat, setActiveCat] = useState('SALES');
  const [activeReport, setActiveReport] = useState(null);
  const [reportResult, setReportResult] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Top Filter Bar
  const [preset, setPreset] = useState('FY');
  const [fromDate, setFromDate] = useState(getDateRangePreset('FY').from);
  const [toDate, setToDate] = useState(getDateRangePreset('FY').to);
  const [firmId, setFirmId] = useState('');
  const [scope, setScope] = useState('SINGLE_SHOP');
  const [overviewStatus, setOverviewStatus] = useState('ALL');
  const [overviewSearch, setOverviewSearch] = useState('');

  // Saved Templates & Custom Builder
  const [templates, setTemplates] = useState([]);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [customForm, setCustomForm] = useState({
    template_name: '',
    data_source: 'STOCK',
    columns: ['frame_number', 'model_name', 'size', 'age_bucket', 'selling_price'],
    from_date: '',
    to_date: '',
    status: '',
    state: '',
    group_by: '',
    agg_func: 'COUNT',
    agg_column: '',
  });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadCatalogAndTemplates() {
    try {
      const [catRes, tplRes] = await Promise.all([
        apiClient.get('/reports/catalog'),
        apiClient.get('/reports/templates'),
      ]);
      setCategories(catRes.data.categories || {});
      setCustomSources(catRes.data.custom_sources || {});
      setTemplates(tplRes.data.templates || []);

      const defaultRep = catRes.data.categories?.SALES?.reports?.[0] || catRes.data.categories?.PURCHASE?.reports?.[0];
      if (defaultRep) {
        const defaultCat = catRes.data.categories?.SALES?.reports?.[0] ? 'SALES' : 'PURCHASE';
        runReport(defaultCat, defaultRep);
      }
    } catch (err) {
      notify('error', err.response?.data?.error || t.failedCatalog);
    }
  }

  useEffect(() => {
    loadCatalogAndTemplates();
  }, []);

  // Auto-refresh active report when window regains focus, filters change, or data-updated fires
  useEffect(() => {
    function autoRefresh() {
      if (activeCat && activeReport) {
        runReport(activeCat, activeReport);
      }
    }
    window.addEventListener('focus', autoRefresh);
    window.addEventListener('cyclepro:data-updated', autoRefresh);
    return () => {
      window.removeEventListener('focus', autoRefresh);
      window.removeEventListener('cyclepro:data-updated', autoRefresh);
    };
  }, [activeCat, activeReport, fromDate, toDate, firmId, scope]);

  useEffect(() => {
    if (activeReport?.key === 'all-shop-cycle-overview') {
      runAllShopOverview();
    } else if (activeCat && activeReport) {
      runReport(activeCat, activeReport);
    }
  }, [fromDate, toDate, firmId, scope, overviewStatus]);

  function handlePresetChange(nextPreset) {
    setPreset(nextPreset);
    if (nextPreset !== 'CUSTOM') {
      const r = getDateRangePreset(nextPreset);
      setFromDate(r.from);
      setToDate(r.to);
    }
  }

  function handleClearFilters() {
    const fy = getDateRangePreset('FY');
    setPreset('FY');
    setFromDate(fy.from);
    setToDate(fy.to);
    setFirmId('');
    setScope('SINGLE_SHOP');
    setOverviewStatus('ALL');
    setOverviewSearch('');
    if (activeReport?.key === 'all-shop-cycle-overview') {
      runAllShopOverview('', 'ALL', { fromDate: fy.from, toDate: fy.to, firmId: '', scope: 'SINGLE_SHOP' });
    } else if (activeCat && activeReport) {
      runReport(activeCat, activeReport, { fromDate: fy.from, toDate: fy.to, firmId: '', scope: 'SINGLE_SHOP' });
    }
  }

  async function runAllShopOverview(overrideSearch = overviewSearch, overrideStatus = overviewStatus, overrideParams = {}) {
    setActiveCat('OVERVIEW');
    setActiveReport({
      key: 'all-shop-cycle-overview',
      title: t.allShopOverview?.title || 'All-Shop Cycle Overview (Source -> Sale -> Profit)',
    });
    setLoadingReport(true);
    try {
      const { data } = await apiClient.get('/reports/all-shop-cycle-overview', {
        params: {
          from_date: overrideParams.fromDate ?? fromDate,
          to_date: overrideParams.toDate ?? toDate,
          firm_id: (overrideParams.firmId ?? firmId) || undefined,
          scope: overrideParams.scope ?? scope,
          status: overrideStatus,
          search: overrideSearch || undefined,
        },
      });
      setReportResult({
        title: t.allShopOverview?.title || 'All-Shop Cycle Overview (Source -> Sale -> Profit)',
        ...data,
      });
    } catch (err) {
      notify('error', err.response?.data?.error || t.failedReport);
    } finally {
      setLoadingReport(false);
    }
  }

  async function runReport(catKey, rep, overrideParams = {}) {
    setActiveCat(catKey);
    setActiveReport(rep);
    setLoadingReport(true);
    try {
      const { data } = await apiClient.get(`/reports/run/${catKey}/${rep.key}`, {
        params: {
          from_date: overrideParams.fromDate ?? fromDate,
          to_date: overrideParams.toDate ?? toDate,
          firm_id: (overrideParams.firmId ?? firmId) || undefined,
          scope: overrideParams.scope ?? scope,
        },
      });
      setReportResult({ title: t.reportTitles?.[rep.key] || rep.title, ...data });
    } catch (err) {
      notify('error', err.response?.data?.error || t.failedReport);
    } finally {
      setLoadingReport(false);
    }
  }

  async function handleRunCustomReport(cfg = customForm) {
    setLoadingReport(true);
    try {
      const { data } = await apiClient.post('/reports/custom', cfg);
      setReportResult({
        title: cfg.template_name || `Custom ${cfg.data_source} Report`,
        ...data,
        meta: { scope: 'SINGLE_SHOP', is_custom: true },
      });
      setBuilderOpen(false);
    } catch (err) {
      notify('error', err.response?.data?.error || t.failedCustom);
    } finally {
      setLoadingReport(false);
    }
  }

  async function handleSaveTemplate() {
    if (!customForm.template_name.trim()) {
      notify('error', t.templateNameRequired);
      return;
    }
    try {
      await apiClient.post('/reports/templates', {
        template_name: customForm.template_name.trim(),
        data_source: customForm.data_source,
        config_json: customForm,
      });
      const tplRes = await apiClient.get('/reports/templates');
      setTemplates(tplRes.data.templates || []);
      notify('success', `Template "${customForm.template_name}" saved.`);
    } catch (err) {
      notify('error', err.response?.data?.error || t.failedTemplate);
    }
  }

  async function handleDeleteTemplate(id) {
    try {
      await apiClient.delete(`/reports/templates/${id}`);
      setTemplates((prev) => prev.filter((t) => t.id !== id));
      notify('success', 'Template deleted.');
    } catch (err) {
      notify('error', t.failedDelete);
    }
  }

  async function handleExport(format) {
    if (!reportResult) return;
    try {
      const response = await apiClient.post(
        '/reports/export',
        {
          format,
          title: reportResult.title,
          columns: reportResult.columns,
          rows: reportResult.rows,
          totals_row: reportResult.totals_row || null,
        },
        { responseType: 'blob' }
      );
      if (format === 'PRINT_HTML') {
        const htmlText = await response.data.text();
        const w = window.open('', '_blank');
        if (w) {
          w.document.write(htmlText);
          w.document.close();
          w.print();
        }
        notify('success', 'Print-ready report opened.');
        return;
      }
      const ext = format === 'JSON' ? 'json' : 'csv';
      const url = URL.createObjectURL(new Blob([response.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportResult.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
      notify('success', `Exported ${format} successfully.`);
    } catch (err) {
      notify('error', 'Export failed');
    }
  }

  const catKeys = Object.keys(categories);
  const currentSourceCols = customSources[customForm.data_source]?.columns || {};

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{t.title}</h2>
          <p className="text-sm text-slate-500">
            {t.subtitle}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setBuilderOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t.builder}
        </button>
      </div>

      {/* Top Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'TODAY', label: t.today },
            { id: 'WEEK', label: t.week },
            { id: 'MONTH', label: t.month },
            { id: 'QUARTER', label: t.quarter },
            { id: 'FY', label: t.fy },
            { id: 'ALL_TIME', label: t.allTime || 'All Time' },
            { id: 'CUSTOM', label: t.custom },
          ].map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => handlePresetChange(p.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                preset === p.id
                  ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                  : 'bg-white text-slate-600 border-slate-300'
              }`}
            >
              {p.label}
            </button>
          ))}
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setPreset('CUSTOM');
              setFromDate(e.target.value);
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setPreset('CUSTOM');
              setToDate(e.target.value);
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t.filterFirm}
            value={firmId}
            onChange={(e) => setFirmId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
          >
            <option value="">{t.allFirms}</option>
            {(profile?.firms || []).map((f) => (
              <option key={f.id} value={f.id}>
                {f.legal_name}
              </option>
            ))}
          </select>

          <select
            aria-label={t.reportScope}
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
          >
            <option value="SINGLE_SHOP">{t.thisShop}</option>
            <option value="ALL_SHOPS">{t.allShops}</option>
          </select>

          {(preset !== 'FY' || firmId || scope !== 'SINGLE_SHOP' || overviewStatus !== 'ALL' || overviewSearch) && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear Filter
            </button>
          )}
          {activeReport && (
            <button
              type="button"
              onClick={() =>
                activeReport.key === 'all-shop-cycle-overview'
                  ? runAllShopOverview()
                  : runReport(activeCat, activeReport)
              }
              className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
            >
              {t.refresh}
            </button>
          )}
        </div>
      </div>

      {feedback.text && (
        <div
          className={`flex items-center gap-2 rounded-lg border p-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-700'
              : 'border-emerald-200 bg-emerald-50 text-emerald-700'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Saved Custom Templates Strip */}
      {templates.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-500 uppercase mr-2">{t.savedTemplates}</span>
          {templates.map((tpl) => (
            <span
              key={tpl.id}
              className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-xs font-semibold text-[#0F3D91]"
            >
              <button
                type="button"
                onClick={() => handleRunCustomReport({ ...tpl.config_json, template_name: tpl.template_name })}
                className="hover:underline cursor-pointer"
              >
                {tpl.template_name} ({tpl.data_source})
              </button>
              <button
                type="button"
                onClick={() => handleDeleteTemplate(tpl.id)}
                className="text-blue-400 hover:text-red-600 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Primary Overview Entry: All-Shop Cycle Overview (Source -> Sale -> Profit) */}
      <div
        className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 transition ${
          activeReport?.key === 'all-shop-cycle-overview'
            ? 'border-[#0F3D91] bg-blue-50/80 ring-1 ring-[#0F3D91]/20'
            : 'border-indigo-200 bg-gradient-to-r from-indigo-50/70 to-blue-50/50'
        }`}
      >
        <div>
          <h3 className="text-sm font-bold text-[#0F3D91]">
            {t.allShopOverview?.title || 'All-Shop Cycle Overview (Source -> Sale -> Profit)'}
          </h3>
          <p className="text-xs text-slate-600 mt-0.5">
            {t.allShopOverview?.subtitle ||
              'Complete frame-by-frame lifecycle: where each cycle came from, where it sold, or days in stock'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => runAllShopOverview()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
        >
          <BarChart3 className="w-4 h-4" />
          {t.allShopOverview?.openBtn || 'Open All-Shop Overview'}
        </button>
      </div>

      {/* 5 Category Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {catKeys.map((k) => {
          const cat = categories[k];
          return (
            <button
              key={k}
              type="button"
              onClick={() => setActiveCat(k)}
              className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
                activeCat === k
                  ? 'border-[#0F3D91] text-[#0F3D91]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.categories?.[k] || cat.label} ({cat.reports.length})
            </button>
          );
        })}
      </div>

      {/* Report Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {(categories[activeCat]?.reports || []).map((rep) => {
          const isSelected = activeReport?.key === rep.key;
          return (
            <button
              key={rep.key}
              type="button"
              onClick={() => runReport(activeCat, rep)}
              className={`text-left rounded-xl border p-4 transition cursor-pointer ${
                isSelected
                  ? 'border-[#0F3D91] bg-blue-50/70 ring-1 ring-[#0F3D91]/20'
                  : 'border-slate-200 bg-white hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-bold text-sm text-slate-900">{t.reportTitles?.[rep.key] || rep.title}</p>
                {rep.ownerOnly && (
                  <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" title={t.ownerPermission} />
                )}
              </div>
              <p className="text-xs text-slate-500 mt-1">{rep.description}</p>
            </button>
          );
        })}
      </div>

      {/* Report Output Panel */}
      {reportResult && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-[#0F3D91]" />
              <h3 className="text-base font-bold text-slate-900">{reportResult.title}</h3>
              {reportResult.meta?.is_offline_snapshot && (
                <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800">
                  {language === 'mr' ? 'ऑफलाइन प्रतिमान' : 'Offline Snapshot'} ({new Date(reportResult.meta.last_synced_at).toLocaleTimeString()})
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => handleExport('CSV')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                {language === 'mr' ? 'CSV निर्यात करा' : 'Export CSV'}
              </button>
              <button
                type="button"
                onClick={() => handleExport('JSON')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5" />
                {language === 'mr' ? 'JSON निर्यात करा' : 'Export JSON'}
              </button>
              <button
                type="button"
                onClick={() => handleExport('PRINT_HTML')}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {language === 'mr' ? 'छापा / PDF' : 'Print / PDF'}
              </button>
            </div>
          </div>

          {/* All-Shop Overview: 4 Lifecycle KPI Cards + Filter Pills & Search */}
          {activeReport?.key === 'all-shop-cycle-overview' && reportResult.overview_cards && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-slate-500 font-semibold">
                    {t.allShopOverview?.purchasedCard || 'Total Purchased'}
                  </p>
                  <p className="text-lg font-bold text-slate-900 mt-0.5">
                    {reportResult.overview_cards.total_purchased_qty} PCS
                  </p>
                  {reportResult.overview_cards.total_purchase_cost !== undefined && (
                    <p className="text-xs text-slate-600">
                      ₹{Number(reportResult.overview_cards.total_purchase_cost || 0).toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
                <div className="rounded-lg bg-blue-50/70 border border-blue-200 p-3">
                  <p className="text-[11px] uppercase text-blue-700 font-semibold">
                    {t.allShopOverview?.soldCard || 'Total Sold Revenue'}
                  </p>
                  <p className="text-lg font-bold text-[#0F3D91] mt-0.5">
                    {reportResult.overview_cards.total_sold_qty} PCS
                  </p>
                  <p className="text-xs text-blue-800">
                    ₹{Number(reportResult.overview_cards.total_selling_revenue || 0).toLocaleString('en-IN')}
                  </p>
                </div>
                <div className="rounded-lg bg-amber-50/70 border border-amber-200 p-3">
                  <p className="text-[11px] uppercase text-amber-800 font-semibold">
                    {t.allShopOverview?.inStockCard || 'In Stock (Blocked Capital)'}
                  </p>
                  <p className="text-lg font-bold text-amber-900 mt-0.5">
                    {reportResult.overview_cards.in_stock_qty} PCS
                  </p>
                  {reportResult.overview_cards.in_stock_blocked_cost !== undefined && (
                    <p className="text-xs text-amber-800">
                      ₹{Number(reportResult.overview_cards.in_stock_blocked_cost || 0).toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
                {reportResult.overview_cards.realized_profit_amount !== undefined && (
                  <div
                    className={`rounded-lg border p-3 ${
                      Number(reportResult.overview_cards.realized_profit_amount || 0) >= 0
                        ? 'bg-emerald-50/80 border-emerald-200'
                        : 'bg-red-50/80 border-red-200'
                    }`}
                  >
                    <p className="text-[11px] uppercase text-slate-600 font-semibold">
                      {t.allShopOverview?.profitCard || 'Realized Profit'}
                    </p>
                    <p
                      className={`text-lg font-bold mt-0.5 ${
                        Number(reportResult.overview_cards.realized_profit_amount || 0) >= 0
                          ? 'text-emerald-700'
                          : 'text-red-700'
                      }`}
                    >
                      ₹{Number(reportResult.overview_cards.realized_profit_amount || 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-xs font-semibold text-slate-700">
                      {reportResult.overview_cards.realized_profit_percent}% Margin
                    </p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: 'ALL', label: t.allShopOverview?.allCycles || 'All Cycles' },
                    { id: 'SOLD', label: t.allShopOverview?.soldOnly || 'Sold Only' },
                    { id: 'IN_STOCK', label: t.allShopOverview?.inStockOnly || 'In Stock Only' },
                    { id: 'LOSS', label: t.allShopOverview?.lossAlert || 'Loss Alert' },
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setOverviewStatus(pill.id)}
                      className={`rounded-full px-3 py-1 text-xs font-semibold border cursor-pointer ${
                        overviewStatus === pill.id
                          ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAllShopOverview(overviewSearch, overviewStatus);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={overviewSearch}
                    onChange={(e) => setOverviewSearch(e.target.value)}
                    placeholder={t.allShopOverview?.searchPlaceholder || 'Search Frame No, Brand/Model, Supplier or Customer...'}
                    className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
                  >
                    Search
                  </button>
                  {(overviewSearch || overviewStatus !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setOverviewSearch('');
                        setOverviewStatus('ALL');
                        runAllShopOverview('', 'ALL');
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Clear Filter
                    </button>
                  )}
                </form>
              </div>
            </div>
          )}

          {/* Summary KPIs */}
          {Object.keys(reportResult.summary_kpis || {}).length > 0 && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {Object.entries(reportResult.summary_kpis).map(([k, v]) => (
                <div key={k} className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[11px] uppercase text-slate-500 font-medium">
                    {k.replace(/_/g, ' ')}
                  </p>
                  <p className="text-lg font-bold text-[#0F3D91] mt-0.5">
                    {typeof v === 'number' && !k.includes('count') && !k.includes('pcs') && !k.includes('invoices') && !k.includes('bills') && !k.includes('variants')
                      ? `₹${v.toLocaleString('en-IN')}`
                      : v}
                  </p>
                </div>
              ))}
            </div>
          )}

          {loadingReport ? (
            <p className="text-xs text-slate-500 py-4">{t.running}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border border-slate-200 rounded-lg overflow-hidden">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    {(reportResult.columns || []).map((col) => (
                      <th key={col.key} className="px-3 py-2.5">
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(reportResult.rows || []).length === 0 ? (
                    <tr>
                      <td
                        colSpan={(reportResult.columns || []).length || 1}
                        className="px-3 py-6 text-center text-slate-500"
                      >
                        {language === 'mr' ? 'निवडलेल्या फिल्टरसाठी नोंदी नाहीत.' : 'No matching records for the selected filters.'}
                      </td>
                    </tr>
                  ) : (
                    reportResult.rows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50">
                        {reportResult.columns.map((col) => {
                          const val = row[col.key];
                          if (activeReport?.key === 'all-shop-cycle-overview') {
                            if (col.key === 'net_profit' || col.key === 'margin_percent') {
                              if (val === null || val === undefined || val === '') {
                                return (
                                  <td key={col.key} className="px-3 py-2 text-slate-400">
                                    —
                                  </td>
                                );
                              }
                              const num = Number(val);
                              return (
                                <td
                                  key={col.key}
                                  className={`px-3 py-2 font-semibold ${
                                    num >= 0 ? 'text-emerald-700' : 'text-red-700'
                                  }`}
                                >
                                  {col.key === 'net_profit' ? `₹${num.toLocaleString('en-IN')}` : `${num}%`}
                                </td>
                              );
                            }
                            if (col.key === 'status') {
                              return (
                                <td key={col.key} className="px-3 py-2">
                                  <span
                                    className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                      val === 'SOLD'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                        : val === 'IN_STOCK'
                                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                        : 'bg-slate-100 text-slate-700'
                                    }`}
                                  >
                                    {val === 'IN_STOCK' ? `IN STOCK (${row.days_in_shop}d)` : val}
                                  </span>
                                </td>
                              );
                            }
                          }
                          return (
                            <td key={col.key} className="px-3 py-2 text-slate-800">
                              {val ?? '—'}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                  )}
                </tbody>
                {reportResult.totals_row && (reportResult.rows || []).length > 0 && (
                  <tfoot className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                    <tr>
                      {(reportResult.columns || []).map((col, cIdx) => {
                        const val = reportResult.totals_row[col.key];
                        return (
                          <td key={col.key} className="px-3 py-2.5">
                            {cIdx === 0 && (val === 'Total' || !val)
                              ? t.totalLabel || 'Total'
                              : val !== '' && val !== null && val !== undefined
                              ? typeof val === 'number'
                                ? val.toLocaleString('en-IN')
                                : val
                              : ''}
                          </td>
                        );
                      })}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </div>
      )}

      {/* Custom Report Builder Modal */}
      {builderOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40">
          <div className="w-full max-w-lg bg-white h-full overflow-y-auto p-6 shadow-xl flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="text-lg font-bold text-slate-900">{t.builderTitle}</h3>
                <button
                  type="button"
                  onClick={() => setBuilderOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {language === 'mr' ? 'नमुना नाव (जतनासाठी)' : 'Template Name (for saving)'}
                </label>
                <input
                  type="text"
                  value={customForm.template_name}
                  onChange={(e) => setCustomForm({ ...customForm, template_name: e.target.value })}
                  placeholder={language === 'mr' ? 'उदा. उपलब्ध ई-सायकल मूल्यांकन' : 'e.g. Available E-Cycle Valuation'}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">{t.dataSource}</label>
                <select
                  value={customForm.data_source}
                  onChange={(e) => {
                    const ds = e.target.value;
                    const cols = Object.keys(customSources[ds]?.columns || {}).slice(0, 4);
                    setCustomForm({
                      ...customForm,
                      data_source: ds,
                      columns: cols,
                      group_by: '',
                      agg_column: '',
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {Object.keys(customSources).map((ds) => (
                    <option key={ds} value={ds}>
                      {ds}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {language === 'mr' ? 'स्तंभ निवडा' : 'Select Columns'}
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {Object.entries(currentSourceCols).map(([colKey, colDef]) => (
                    <label key={colKey} className="flex items-center gap-2 text-xs text-slate-700">
                      <input
                        type="checkbox"
                        checked={customForm.columns.includes(colKey)}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...customForm.columns, colKey]
                            : customForm.columns.filter((c) => c !== colKey);
                          setCustomForm({ ...customForm, columns: next });
                        }}
                      />
                      {colDef.label}
                    </label>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {language === 'mr' ? 'गट करा (वैकल्पिक)' : 'Group By (optional)'}
                  </label>
                  <select
                    value={customForm.group_by}
                    onChange={(e) => setCustomForm({ ...customForm, group_by: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                  >
                    <option value="">{t.noneDetailed}</option>
                    {Object.entries(currentSourceCols).map(([colKey, colDef]) => (
                      <option key={colKey} value={colKey}>
                        {colDef.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {language === 'mr' ? 'एकत्रीकरण' : 'Aggregation'}
                  </label>
                  <select
                    value={customForm.agg_func}
                    onChange={(e) => setCustomForm({ ...customForm, agg_func: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                  >
                    <option value="COUNT">{t.count}</option>
                    <option value="SUM">{t.sum}</option>
                    <option value="AVG">{t.avg}</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex gap-2">
              <button
                type="button"
                onClick={handleSaveTemplate}
                className="flex-1 rounded-lg border border-[#0F3D91] px-4 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
              >
                {language === 'mr' ? 'नमुना म्हणून जतन करा' : 'Save as Template'}
              </button>
              <button
                type="button"
                onClick={() => handleRunCustomReport(customForm)}
                className="flex-1 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                {language === 'mr' ? 'पूर्वावलोकन चालवा' : 'Run Preview'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ReportsPage() {
  return (
    <AppShell>
      {({ profile }) => <ReportsContent profile={profile} />}
    </AppShell>
  );
}
