import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Download, Edit3, Eye, LayoutTemplate, MessageCircle, MessageSquare, Printer, X } from 'lucide-react';
import apiClient from '../../api/client';
import DynamicInvoiceRenderer from './DynamicInvoiceRenderer';
import { buildSmsInvoiceUrl, downloadStyledInvoicePdf, shareInvoiceWhatsAppWithPdf } from '../../utils/barcodeAndWhatsapp';

function getSavedPrintLanguage() {
  try {
    return localStorage.getItem('cyclepro_invoice_lang') === 'mr' ? 'mr' : 'en';
  } catch (_error) {
    return 'en';
  }
}

export default function InvoicePrintModal({
  open,
  onClose,
  invoice,
  paperSizeOverride = null,
  initialTemplateId = null,
  isDraftPreview = false,
  onEdit = null,
  onSaveBeforeWhatsapp = null,
}) {
  const [templates, setTemplates] = useState([]);
  const [selectedTplId, setSelectedTplId] = useState('');
  const [paperOverride, setPaperOverride] = useState(paperSizeOverride || '');
  const [zoom, setZoom] = useState(0.85);
  const [printLanguage, setPrintLanguage] = useState(getSavedPrintLanguage);
  const [showWholesaleFrames, setShowWholesaleFrames] = useState(false);

  function changePrintLanguage(nextLanguage) {
    const safeLanguage = nextLanguage === 'mr' ? 'mr' : 'en';
    setPrintLanguage(safeLanguage);
    try {
      localStorage.setItem('cyclepro_invoice_lang', safeLanguage);
    } catch (_error) {
      // The selected language remains active for this preview.
    }
  }

  useEffect(() => {
    setPaperOverride(paperSizeOverride || '');
  }, [paperSizeOverride, open]);

  useEffect(() => {
    if (!open || !invoice) return;
    let mounted = true;
    apiClient
      .get('/settings/invoice-templates')
      .then(({ data }) => {
        if (!mounted) return;
        const list = data?.templates || [];
        setTemplates(list);
        const preferredId =
          initialTemplateId ||
          invoice.default_template?.id ||
          invoice.invoice_template?.id ||
          list.find((t) => t.is_default)?.id ||
          list[0]?.id ||
          '';
        setSelectedTplId(preferredId);
      })
      .catch(() => {
        if (!mounted) return;
        setTemplates([]);
      });
    return () => {
      mounted = false;
    };
  }, [open, invoice?.id, initialTemplateId]);

  const activeTemplate = useMemo(() => {
    if (templates.length > 0 && selectedTplId) {
      const found = templates.find((t) => t.id === selectedTplId);
      if (found) return found;
    }
    return invoice?.default_template || invoice?.invoice_template || null;
  }, [templates, selectedTplId, invoice]);

  const [whatsappNotice, setWhatsappNotice] = useState('');
  const [whatsappBadge, setWhatsappBadge] = useState('');
  const [sharingWhatsapp, setSharingWhatsapp] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [waMobile, setWaMobile] = useState('');

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setWhatsappNotice('');
    try {
      const res = await downloadStyledInvoicePdf({
        invoice,
        printableElement: printRef.current,
      });
      if (res.ok) {
        setWhatsappNotice(`PDF saved: ${res.filePath}`);
        setWhatsappBadge('PDF downloaded');
      } else {
        setWhatsappNotice(res.error || 'Save invoice first to download PDF.');
      }
    } finally {
      setDownloadingPdf(false);
    }
  };

  useEffect(() => {
    setWaMobile(String(invoice?.customer_mobile || invoice?.customer_phone || ''));
    setWhatsappNotice('');
    setWhatsappBadge('');
  }, [invoice?.id, invoice?.customer_mobile, invoice?.customer_phone]);

  if (!open || !invoice) return null;

  const canSendWhatsapp = Boolean(invoice?.id || onSaveBeforeWhatsapp);

  const handleShareWhatsApp = async () => {
    setSharingWhatsapp(true);
    setWhatsappNotice('');
    setWhatsappBadge('');
    try {
      let targetInvoice = invoice;
      if (!targetInvoice?.id && isDraftPreview && onSaveBeforeWhatsapp) {
        const saved = await onSaveBeforeWhatsapp();
        if (!saved?.id) {
          setWhatsappNotice('Could not save invoice yet — please complete required fields first.');
          setWhatsappBadge('Save required');
          return;
        }
        targetInvoice = saved;
      }
      const res = await shareInvoiceWhatsAppWithPdf({
        invoice: targetInvoice,
        printableElement: printRef.current,
        mobileOverride: waMobile.trim() || null,
      });
      if (res.badge) setWhatsappBadge(res.badge);
      if (res.mode === 'CLOUD_API_SENT' || res.mode === 'RELAY_SENT') {
        setWhatsappNotice(`Sent via WhatsApp API to ${res.displayMobile || waMobile || 'customer'} (${res.filePath}).`);
      } else if (res.mode === 'WEB_SHARE_SENT') {
        setWhatsappNotice(`PDF shared (${res.filePath}).`);
      } else if (res.mode === 'ELECTRON_PDF' && res.filePath) {
        setWhatsappNotice(`PDF downloaded — attach in WhatsApp: ${res.filePath}`);
      } else if (res.mode === 'BROWSER_PDF_DOWNLOAD' && res.filePath) {
        setWhatsappNotice(`PDF downloaded (${res.filePath}) — attach in WhatsApp.`);
      } else if (res.mode === 'UNSAVED_DRAFT') {
        setWhatsappNotice(res.error);
      } else if (res.mode === 'BROWSER_PRINT') {
        setWhatsappNotice('WhatsApp opened — click "Print / Save PDF" to attach the PDF.');
      } else {
        setWhatsappNotice('WhatsApp opened with bill text.');
      }
    } finally {
      setSharingWhatsapp(false);
    }
  };

  const effectivePaper = paperOverride || activeTemplate?.paper_size || 'A4';

  return createPortal(
    <div
      id="invoice-print-portal-root"
      className="print-modal-backdrop fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <style>{`
        @media print {
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            background: #ffffff !important;
          }
          body > *:not(#invoice-print-portal-root) {
            display: none !important;
            visibility: hidden !important;
          }
          #invoice-print-portal-root {
            position: static !important;
            display: block !important;
            width: 100% !important;
            height: auto !important;
            padding: 0 !important;
            margin: 0 !important;
            background: #ffffff !important;
          }
          #invoice-print-portal-root,
          #invoice-print-portal-root * {
            visibility: visible !important;
          }
          #invoice-print-portal-root .print-modal-shell,
          #invoice-print-portal-root .print-modal-scroll {
            max-height: none !important;
            height: auto !important;
            overflow: visible !important;
            border: none !important;
            box-shadow: none !important;
            padding: 0 !important;
            margin: 0 !important;
            background: transparent !important;
            display: block !important;
          }
          #invoice-print-portal-root .no-print,
          #invoice-print-portal-root .no-print * {
            display: none !important;
            visibility: hidden !important;
          }
        }
      `}</style>
      <div
        className="print-modal-shell bg-white rounded-2xl border border-slate-200 max-w-5xl w-full max-h-[94vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Toolbar (Hidden when printing) */}
        <div className="no-print px-5 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#0F3D91]" />
              Print Preview — {invoice.invoice_no} ({effectivePaper})
              {isDraftPreview && (
                <span className="rounded bg-amber-100 text-amber-800 px-2 py-0.5 text-[10px] font-bold">
                  DRAFT PREVIEW (NOT SAVED YET)
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-500">
              Mode: {invoice.billing_mode} &bull; Type: {invoice.invoice_type}
              {activeTemplate?.template_name ? ` • Template: ${activeTemplate.template_name}` : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="flex items-center gap-1.5" role="group" aria-label="Bill Print Language">
              <span className="text-[11px] font-semibold text-slate-600">
                {printLanguage === 'mr' ? 'बिल प्रिंट भाषा' : 'Bill Print Language'}
              </span>
              <button
                type="button"
                aria-pressed={printLanguage === 'en'}
                onClick={() => changePrintLanguage('en')}
                className={`rounded-lg border px-2.5 py-1.5 font-semibold ${
                  printLanguage === 'en' ? 'bg-[#0F3D91] text-white' : 'bg-white text-slate-700'
                }`}
              >
                English
              </button>
              <button
                type="button"
                aria-pressed={printLanguage === 'mr'}
                onClick={() => changePrintLanguage('mr')}
                className={`rounded-lg border px-2.5 py-1.5 font-semibold ${
                  printLanguage === 'mr' ? 'bg-[#0F3D91] text-white' : 'bg-white text-slate-700'
                }`}
              >
                मराठी
              </button>
            </div>

            {/* Template Switcher */}
            {templates.length > 0 && (
              <select
                value={selectedTplId}
                onChange={(e) => {
                  setSelectedTplId(e.target.value);
                  setPaperOverride('');
                }}
                title="Switch Bill Template"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-800"
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.template_name} ({t.paper_size}){t.is_default ? ' ★' : ''}
                  </option>
                ))}
              </select>
            )}

            {/* Paper Size Switcher */}
            <select
              value={paperOverride}
              onChange={(e) => setPaperOverride(e.target.value)}
              title="Paper Size Override"
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold text-slate-700"
            >
              <option value="">Size: Template ({activeTemplate?.paper_size || 'A4'})</option>
              <option value="A4">Force A4</option>
              <option value="A5">Force A5</option>
              <option value="THERMAL_80MM">Force 80mm Thermal</option>
            </select>

            {/* Preview Zoom */}
            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
              {[
                [0.65, '65%'],
                [0.85, '85%'],
                [1, '100%'],
              ].map(([z, label]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setZoom(z)}
                  className={`px-2 py-1 rounded font-semibold cursor-pointer ${
                    zoom === z ? 'bg-[#0F3D91] text-white' : 'text-slate-600'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {invoice?.invoice_type === 'WHOLESALE' && (
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showWholesaleFrames}
                  onChange={(e) => setShowWholesaleFrames(e.target.checked)}
                />
                Show Frame Nos.
              </label>
            )}

            <Link
              to="/sales/templates"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
            >
              <LayoutTemplate className="w-3.5 h-3.5 text-[#0F3D91]" /> Customize
            </Link>

            <>
              <input
                type="tel"
                value={waMobile}
                onChange={(e) => setWaMobile(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                aria-label="Customer WhatsApp mobile"
                className="w-32 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[11px] font-mono text-slate-800"
              />
              <button
                type="button"
                disabled={sharingWhatsapp || !canSendWhatsapp}
                title={
                  !canSendWhatsapp
                    ? 'Save invoice first to send PDF on WhatsApp'
                    : isDraftPreview
                    ? 'Saves invoice first, then sends Tax Invoice PDF on WhatsApp'
                    : 'Send Tax Invoice PDF on WhatsApp'
                }
                onClick={handleShareWhatsApp}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                {sharingWhatsapp
                  ? isDraftPreview
                    ? 'Saving & Sending...'
                    : 'Sending PDF...'
                  : isDraftPreview
                  ? 'Save & Send WhatsApp'
                  : 'WhatsApp (PDF)'}
              </button>
              {whatsappBadge && (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  whatsappBadge.includes('API') ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}>
                  {whatsappBadge}
                </span>
              )}
              {!isDraftPreview && (
                <a
                  href={buildSmsInvoiceUrl(invoice)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 font-semibold text-white hover:bg-sky-700 cursor-pointer"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> SMS
                </a>
              )}
            </>
            {!isDraftPreview && onEdit && invoice.status !== 'CANCELLED' && invoice.status !== 'RETURNED' && (
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 font-semibold text-[#0F3D91] hover:bg-blue-100 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> {printLanguage === 'mr' ? 'बिल संपादित करा' : 'Edit Bill'}
              </button>
            )}
            <button
              type="button"
              disabled={downloadingPdf || !invoice?.id}
              onClick={handleDownloadPdf}
              title={!invoice?.id ? 'Save invoice first to download PDF' : 'Download Classic Boxed GST A4 PDF'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-[#0F3D91]" />
              {downloadingPdf ? 'Saving...' : 'Download PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Print / Save PDF
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {whatsappNotice && (
          <div className="no-print bg-emerald-50 border-b border-emerald-200 px-5 py-2 text-xs font-medium text-emerald-800 flex items-center justify-between gap-2">
            <span>{whatsappNotice}</span>
            <button
              type="button"
              onClick={() => setWhatsappNotice('')}
              className="text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        {/* Scrollable Paper Sheet Preview */}
        <div className="print-modal-scroll flex-1 overflow-y-auto p-6 bg-slate-200/80 flex justify-center items-start">
          <DynamicInvoiceRenderer
            invoice={invoice}
            showWholesaleFrames={showWholesaleFrames}
            templateConfig={activeTemplate}
            paperSizeOverride={paperOverride || null}
            printable
            previewZoom={zoom}
            language={printLanguage}
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
