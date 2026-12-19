import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  HelpCircle,
  Mail,
  MessageCircle,
  Phone,
  PlayCircle,
  Video,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';

const WALKTHROUGH_MODULES = [
  {
    id: 1,
    duration: '4 min',
    route: '/license',
    titleEn: '1. First-Time Shop Setup, License Activation, Profile & Theme/Audio Customization',
    titleMr: '१. प्रथमच दुकान सेटअप, परवाना सक्रियण, प्रोफाइल आणि थीम/ऑडिओ कस्टमायझेशन',
    stepsEn: [
      'Click "Start Free Trial (Instant Demo Company)" or convert to a Registered Shop using 6-digit Email OTP.',
      'Open License & Plan, copy your Shop Code (CSM-XXXX), and activate your shop-bound CPRO-XXXX-XXXX-XXXX key.',
      'Visit My Profile to upload your profile photo and set your name/email.',
      'Toggle Light/Dark theme in the header and configure Startup Chime & Voice Welcome in Settings.',
    ],
    stepsMr: [
      '"Start Free Trial (Instant Demo Company)" वर क्लिक करा किंवा ६-अंकी ईमेल OTP वापरून नोंदणीकृत दुकानात रूपांतरित करा.',
      'परवाना व योजना उघडून तुमचा Shop Code कॉपी करा आणि Tech Vision कडून मिळालेली CPRO-XXXX-XXXX-XXXX की सक्रिय करा.',
      'माझी प्रोफाइल मध्ये तुमचा फोटो अपलोड करा आणि नाव/ईमेल अपडेट करा.',
      'हेडरमधून Light/Dark थीम बदला आणि सेटिंग्जमध्ये स्टार्टअप चाइम व व्हॉइस वेलकम सुरू करा.',
    ],
  },
  {
    id: 2,
    duration: '5 min',
    route: '/stock',
    titleEn: '2. Bulk Cycle Stock Entry & Thermal/A4 QR Sticker Printing',
    titleMr: '२. बल्क सायकल स्टॉक नोंदणी आणि थर्मल / A4 QR स्टिकर प्रिंटिंग',
    stepsEn: [
      'Go to Stock & Frame No. and click "Bulk Add Cycles".',
      'Select Cycle Model, Firm, HSN Code, Purchase Price, Selling Price, and MRP.',
      'Use Auto-Series Generator (Prefix, Start Number, Padding, Quantity) or Rapid Barcode Scanner mode.',
      'Click "Save & Print All QR Labels" to print 50x30mm Thermal stickers or A4 3x8 sticker sheets.',
    ],
    stepsMr: [
      'साठा व फ्रेम क्रमांक पेजवर जाऊन "Bulk Add Cycles" वर क्लिक करा.',
      'सायकल मॉडेल, फर्म, HSN कोड, खरेदी किंमत, विक्री किंमत आणि MRP निवडा.',
      'Auto-Series Generator किंवा Rapid Barcode Scanner मोड वापरून फ्रेम क्रमांक तयार करा.',
      '"Save & Print All QR Labels" क्लिक करून 50x30mm थर्मल किंवा A4 (3x8) QR स्टिकर्स प्रिंट करा.',
    ],
  },
  {
    id: 3,
    duration: '6 min',
    route: '/sales/new',
    titleEn: '3. Fast POS Billing, QR Scanning, Custom Dynamic Bill Fields & WhatsApp Invoice',
    titleMr: '३. वेगवान POS बिलिंग, QR स्कॅनिंग, कस्टम बिल फील्ड्स आणि WhatsApp बिल',
    stepsEn: [
      'Press F2 or open POS Billing. Scan a cycle QR sticker or type the Frame Number to add it to cart.',
      'Fill shop-defined Custom Dynamic Bill Fields (configured in Settings -> Billing & Invoice).',
      'Enter Split Payments (Cash / UPI / Bank / Card); any remaining amount is posted to Customer Due.',
      'Save & Print A4/80mm Thermal invoice or click "Send Bill on WhatsApp" for one-click sharing.',
    ],
    stepsMr: [
      'F2 दाबा किंवा POS बिलिंग उघडा. सायकलचा QR कोड स्कॅन करा किंवा फ्रेम नंबर टाइप करा.',
      'सेटिंग्जमधून तयार केलेले कस्टम डायनॅमिक बिल फील्ड्स (उदा. सेल्समन नाव) भरा.',
      'रोख / UPI / बँक / कार्ड पेमेंट टाका; उर्वरित रक्कम आपोआप ग्राहक उधार खात्यात जमा होईल.',
      'A4 किंवा 80mm थर्मल बिल प्रिंट करा किंवा एका क्लिकवर WhatsApp वर बिल पाठवा.',
    ],
  },
  {
    id: 4,
    duration: '5 min',
    route: '/sales/quotations',
    titleEn: '4. Kaccha Bill (Estimations), Customer Due Ledger & Payments',
    titleMr: '४. कच्चे बिल (अंदाजपत्रक), ग्राहक उधार खातेवही आणि देयके',
    stepsEn: [
      'Open Sales -> Quotations / Kaccha Bill (or press F8 in POS) to create price estimates without deducting stock.',
      'Convert any open Estimation into a confirmed tax/non-GST invoice with one click.',
      'Open Customers or Ledger & Payments to view customer ageing and record Due recovery receipts.',
    ],
    stepsMr: [
      'स्टॉक कमी न करता ग्राहकांना कोटेशन देण्यासाठी विक्री -> कच्चे बिल (किंवा F8) वापरा.',
      'कोणतेही खुले अंदाजपत्रक एका क्लिकवर पक्क्या बिलामध्ये रूपांतरित करा.',
      'ग्राहक किंवा खातेवही व देयके मध्ये जाऊन उधार बाकी पहा आणि वसुलीची नोंद करा.',
    ],
  },
  {
    id: 5,
    duration: '4 min',
    route: '/stock',
    titleEn: '5. E-Cycle Battery, Motor & Charger Serial Tracking',
    titleMr: '५. ई-सायकल बॅटरी, मोटर आणि चार्जर सीरियल ट्रॅकिंग',
    stepsEn: [
      'Mark Electric Cycle models in Masters to enable Battery, Motor, and Charger serial tracking.',
      'Record all three component serials during Purchase Inward or Bulk Stock Entry.',
      'Click any E-Cycle in Stock and use "Replace Part" to log warranty replacements with full history.',
    ],
    stepsMr: [
      'मास्टर माहितीमध्ये ई-सायकल मॉडेल निवडून बॅटरी, मोटर आणि चार्जर सीरियल ट्रॅकिंग सुरू करा.',
      'खरेदी किंवा बल्क स्टॉक नोंदवताना तिन्ही भागांचे सीरियल नंबर टाका.',
      'वॉरंटीमध्ये भाग बदलल्यास स्टॉक ड्रॉवरमधील "Replace Part" द्वारे नवीन सीरियल नोंदवा.',
    ],
  },
  {
    id: 6,
    duration: '4 min',
    route: '/staff',
    titleEn: '6. Staff Attendance, Payroll & Role-Based Permissions',
    titleMr: '६. कर्मचारी हजेरी, पगारपत्रक आणि भूमिका-आधारित परवानग्या',
    stepsEn: [
      'Add Cashiers or Managers in Staff & Roles with granular module permissions (purchase cost stays hidden from staff).',
      'Set monthly salary per staff member and mark daily Present / Half-Day / Absent attendance.',
      'Track Earned Salary, Advances, Paid Salary, and Remaining Balance in the Payroll tab.',
    ],
    stepsMr: [
      'कर्मचारी व भूमिका मध्ये कॅशियर/मॅनेजर जोडा आणि मर्यादित परवानग्या द्या (खरेदी किंमत व नफा लपवलेला राहतो).',
      'प्रत्येक कर्मचाऱ्याचा मासिक पगार सेट करा आणि दररोजची हजेरी नोंदवा.',
      'पगारपत्रक टॅबमध्ये कमावलेला पगार, अ‍ॅडव्हान्स, दिलेला पगार आणि उर्वरित रक्कम पहा.',
    ],
  },
  {
    id: 7,
    duration: '7 min',
    route: '/reports',
    titleEn: '7. All-Shop Cycle Overview, Sales, Accounts (Cashbook/P&L), GST (GSTR-1/2/3B) Reports & Oracle VPS Backup Vault',
    titleMr: '७. संपूर्ण दुकान आढावा, विक्री, खातेवही (कॅशबुक/नफा-तोटा), GST अहवाल आणि Oracle VPS बॅकअप व्हॉल्ट',
    stepsEn: [
      'Open Reports & Analytics to view the All-Shop Cycle Overview (Source -> Sale -> Profit) for every frame number.',
      'Review Daily Cashbook, Profit & Loss Statement, Stock Aging, and GSTR-1 / GSTR-2 / GSTR-3B summaries.',
      'Export any report cleanly to CSV or Print HTML.',
      'Registered & Active Licensed shops sync AES-256 encrypted backups automatically to the Oracle VPS Vault.',
    ],
    stepsMr: [
      'अहवाल व विश्लेषण मध्ये प्रत्येक सायकलचा संपूर्ण दुकान आढावा (खरेदी -> विक्री -> नफा) पहा.',
      'दैनिक कॅशबुक, नफा-तोटा पत्रक, स्टॉक एजिंग आणि GSTR-1/2/3B अहवाल तपासा.',
      'कोणताही अहवाल CSV किंवा Print स्वरूपात डाउनलोड करा.',
      'नोंदणीकृत व सक्रिय परवाना असलेल्या दुकानांचा AES-256 एन्क्रिप्टेड बॅकअप आपोआप Oracle VPS वर सुरक्षित राहतो.',
    ],
  },
];

const API_ORIGIN = (apiClient.defaults.baseURL || 'http://localhost:5000/api').replace(/\/api\/?$/, '');

function resolveHelpVideoUrl(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url) || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  if (url.startsWith('/')) {
    return `${API_ORIGIN}${url}`;
  }
  return url;
}

function getEmbedInfo(url) {
  const resolvedUrl = resolveHelpVideoUrl(url);
  if (!resolvedUrl) return { kind: 'none', src: '' };
  const ytMatch = resolvedUrl.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{6,})/);
  if (ytMatch) {
    return { kind: 'iframe', src: `https://www.youtube.com/embed/${ytMatch[1]}?autoplay=1` };
  }
  const driveMatch = resolvedUrl.match(/drive\.google\.com\/file\/d\/([^/]+)/);
  if (driveMatch) {
    return { kind: 'iframe', src: `https://drive.google.com/file/d/${driveMatch[1]}/preview` };
  }
  if (/\.(mp4|webm|ogg|mov)(\?.*)?$/i.test(resolvedUrl) || resolvedUrl.includes('/uploads/help-videos/') || resolvedUrl.includes('/bundled-help-videos/')) {
    return { kind: 'video', src: resolvedUrl };
  }
  return { kind: 'external', src: resolvedUrl };
}

export default function HelpAndGuidePage() {
  const { language } = useLanguage();
  const mr = language === 'mr';
  const [resources, setResources] = useState(null);
  const [loading, setLoading] = useState(true);
  const [downloadingManual, setDownloadingManual] = useState(false);
  const [manualNotice, setManualNotice] = useState('');
  const [activeVideo, setActiveVideo] = useState(null);
  const [videoError, setVideoError] = useState('');
  const [videoLangByModule, setVideoLangByModule] = useState({});

  function getModuleVideoLang(modId) {
    return videoLangByModule[modId] || (language === 'mr' ? 'mr' : 'en');
  }

  function setModuleVideoLang(modId, nextLang) {
    setVideoLangByModule((prev) => ({
      ...prev,
      [modId]: nextLang === 'mr' ? 'mr' : 'en',
    }));
  }

  useEffect(() => {
    let mounted = true;
    apiClient
      .get(`/system/help-resources?lang=${language || 'en'}`)
      .then((res) => {
        if (mounted) setResources(res.data || null);
      })
      .catch(() => {
        if (mounted) setResources(null);
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [language]);

  async function handleOpenUserManual() {
    setManualNotice('');
    // 1. Desktop Electron native openPath if exposed
    if (window.cycleproDesktop?.openUserManual) {
      try {
        const res = await window.cycleproDesktop.openUserManual();
        if (res?.ok) return;
      } catch {
        // Fallback to HTTP blob download
      }
    }

    // 2. Browser / HTTP fallback via authenticated API endpoint
    setDownloadingManual(true);
    try {
      const response = await apiClient.get('/system/user-manual', { responseType: 'blob' });
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = 'CyclePro_ERP_User_Manual.pdf';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (err) {
      setManualNotice(
        err.response?.data?.error ||
          (mr ? 'युजर मॅन्युअल PDF लोड करता आला नाही.' : 'Could not open User Manual PDF.')
      );
    } finally {
      setDownloadingManual(false);
    }
  }

  const videoResourceMap = {};
  for (const v of resources?.videos || []) {
    videoResourceMap[v.id] = v;
  }

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Hero Header */}
        <div className="bg-gradient-to-r from-[#0F3D91] to-[#1E56C5] rounded-2xl p-6 text-white shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold">
              <HelpCircle className="w-3.5 h-3.5" />
              {mr ? 'Tech Vision द्वारे मदत व प्रशिक्षण केंद्र' : 'CyclePro ERP by Tech Vision — Help & Training Center'}
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold">
              {mr ? 'मदत, व्हिडिओ गाईड आणि युजर मॅन्युअल' : 'Help, Recorded Video Guide & User Manual'}
            </h1>
            <p className="text-xs sm:text-sm text-blue-100 max-w-2xl">
              {mr
                ? 'CyclePro ERP मधील प्रत्येक मॉड्यूलसाठी पायरी-पायरीने मार्गदर्शन, डेमो व्हिडिओ आणि संपूर्ण PDF युजर मॅन्युअल येथे उपलब्ध आहे.'
                : 'Step-by-step operational walkthroughs for all 7 core workflows, recorded demo videos, keyboard shortcuts, and the bundled PDF User Manual.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenUserManual}
              disabled={downloadingManual}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs sm:text-sm font-bold text-[#0F3D91] hover:bg-blue-50 shadow-sm cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              {downloadingManual
                ? mr
                  ? 'उघडत आहे...'
                  : 'Opening PDF...'
                : mr
                ? 'युजर मॅन्युअल उघडा / डाउनलोड करा (PDF)'
                : 'Open / Download User Manual (PDF)'}
            </button>
          </div>
        </div>

        {manualNotice && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
            {manualNotice}
          </div>
        )}

        {/* Quick Shortcuts & Support Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F3D91]">
              <FileText className="w-4 h-4" />
              {mr ? 'बंडल केलेले PDF मॅन्युअल' : 'Bundled User Manual PDF'}
            </div>
            <p className="text-xs text-slate-600">
              {mr
                ? 'सिस्टम आवश्यकता, Windows इंस्टॉलेशन, परवाना सक्रियण, मराठी/इंग्रजी सेटिंग्ज आणि Oracle VPS बॅकअप माहिती.'
                : 'Covers Windows PC setup, License Activation, Marathi UI switch, Theme/Audio, Shortcuts & Oracle VPS Backup.'}
            </p>
            <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {loading
                ? mr ? 'तपासत आहे...' : 'Checking bundle...'
                : resources?.manual_available !== false
                ? mr ? 'ऑफलाइन PDF उपलब्ध (CyclePro_ERP_User_Manual.pdf)' : 'Offline PDF Ready (CyclePro_ERP_User_Manual.pdf)'
                : mr ? 'PDF तयार करा: npm run build:manual' : 'Generate PDF via npm run build:manual'}
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F3D91]">
              <BookOpen className="w-4 h-4" />
              {mr ? 'कीबोर्ड शॉर्टकट्स (Keyboard Shortcuts)' : 'Quick Keyboard Shortcuts'}
            </div>
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-center">
                <span className="font-extrabold text-slate-900">F2</span>
                <p className="text-slate-500">{mr ? 'नवीन POS बिल' : 'New POS Bill'}</p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-center">
                <span className="font-extrabold text-slate-900">F4</span>
                <p className="text-slate-500">{mr ? 'खरेदी / प्रिंट' : 'Purchases / Print'}</p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-2.5 py-1.5 text-center">
                <span className="font-extrabold text-slate-900">F8</span>
                <p className="text-slate-500">{mr ? 'कच्चे बिल' : 'Estimation'}</p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#0F3D91]">
              <Phone className="w-4 h-4" />
              {mr ? 'Tech Vision सपोर्ट संपर्क' : 'Tech Vision Support Contact'}
            </div>
            <div className="text-xs text-slate-600 space-y-1">
              <p className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{resources?.support?.phone || '+91 96993 53648, +91 96042 31760, +91 76660 84107'}</span>
              </p>
              <p className="flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>WhatsApp: {resources?.support?.whatsapp || '+91 96993 53648, +91 96042 31760, +91 76660 84107'}</span>
              </p>
              <p className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{resources?.support?.email || 'admin@cyclepro.in'}</span>
              </p>
            </div>
          </div>
        </div>

        {/* 7 Module Walkthrough Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {WALKTHROUGH_MODULES.map((mod) => {
            const steps = mr ? mod.stepsMr : mod.stepsEn;
            const title = mr ? mod.titleMr : mod.titleEn;
            const cardVideoLang = getModuleVideoLang(mod.id);
            const modResource = videoResourceMap[mod.id];
            const enUrl = modResource?.videos_by_lang?.en?.url || modResource?.video_url_en || null;
            const mrUrl = modResource?.videos_by_lang?.mr?.url || modResource?.video_url_mr || null;
            const selectedEntryUrl =
              modResource?.videos_by_lang?.[cardVideoLang]?.url ||
              (cardVideoLang === 'mr' ? mrUrl : enUrl) ||
              modResource?.video_url ||
              null;

            return (
              <div
                key={mod.id}
                className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col justify-between gap-4 shadow-xs"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <h2 className="text-sm font-bold text-slate-900 leading-snug">{title}</h2>
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F3D91] shrink-0">
                      <Clock className="w-3 h-3" />
                      {mod.duration}
                    </span>
                  </div>

                  {/* Video Player & Video Voice Language Selector */}
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800">
                      <Video className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>
                        {cardVideoLang === 'mr'
                          ? mr
                            ? 'मराठी गाईड व्हिडिओ तयार आहे'
                            : 'Marathi Guide Video Ready'
                          : mr
                            ? 'English गाईड व्हिडिओ तयार आहे'
                            : 'English Walkthrough Video Ready'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div
                        className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs"
                        role="group"
                        aria-label={mr ? 'व्हिडिओ आवाज भाषा' : 'Video Voice Language'}
                      >
                        {[
                          { key: 'en', label: 'EN' },
                          { key: 'mr', label: 'मराठी' },
                        ].map((opt) => {
                          const selected = cardVideoLang === opt.key;
                          return (
                            <button
                              key={opt.key}
                              type="button"
                              onClick={() => setModuleVideoLang(mod.id, opt.key)}
                              className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                                selected
                                  ? 'bg-[#0F3D91] text-white shadow-xs'
                                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setVideoError('');
                          setActiveVideo({ id: mod.id });
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0c3176] cursor-pointer"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        {selectedEntryUrl
                          ? cardVideoLang === 'mr'
                            ? 'मराठी व्हिडिओ पहा'
                            : 'Watch English Video'
                          : mr
                            ? 'गाईड उघडा'
                            : 'Watch / Preview'}
                      </button>
                    </div>
                  </div>

                  <ol className="space-y-1.5 text-xs text-slate-700 list-decimal list-inside">
                    {steps.map((step, i) => (
                      <li key={i} className="leading-relaxed">
                        {step}
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400 font-mono">
                    {mr ? `मॉड्यूल #${mod.id}` : `Module #${mod.id}`}
                  </span>
                  <Link
                    to={mod.route}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#0F3D91] hover:underline"
                  >
                    {mr ? 'संबंधित पेज उघडा' : 'Open Module'}
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Video Player Modal */}
      {activeVideo && (() => {
        const modObj = WALKTHROUGH_MODULES.find((m) => m.id === activeVideo.id) || WALKTHROUGH_MODULES[0];
        const modResource = videoResourceMap[modObj.id];
        const activeModalLang = getModuleVideoLang(modObj.id);
        const modalMr = activeModalLang === 'mr';
        const modalTitle = modalMr ? modObj.titleMr : modObj.titleEn;
        const modalSteps = modalMr ? modObj.stepsMr : modObj.stepsEn;
        const chosenEntry = modResource?.videos_by_lang?.[activeModalLang];
        const fallbackEntry = modResource?.videos_by_lang?.[activeModalLang === 'mr' ? 'en' : 'mr'];
        const activeUrl = chosenEntry?.url || fallbackEntry?.url || null;
        const usingFallbackLang = !chosenEntry?.url && Boolean(fallbackEntry?.url);

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveVideo(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/75 p-4 backdrop-blur-sm"
          >
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full overflow-hidden shadow-2xl border border-slate-200 dark:border-slate-700">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">{modalTitle}</h3>
                  {usingFallbackLang && (
                    <p className="text-[11px] text-amber-600 dark:text-amber-400">
                      {modalMr
                        ? 'निवडलेल्या भाषेचा व्हिडिओ नसल्याने पर्यायी भाषा चालू आहे.'
                        : 'Selected language video missing; showing alternate language.'}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 border border-slate-200 dark:border-slate-700">
                    {[
                      { key: 'en', label: 'English' },
                      { key: 'mr', label: 'मराठी' },
                    ].map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setModuleVideoLang(modObj.id, opt.key)}
                        className={`rounded-md px-2.5 py-1 text-xs font-bold transition cursor-pointer ${
                          activeModalLang === opt.key
                            ? 'bg-[#0F3D91] text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveVideo(null)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-4 bg-slate-950">
                {(() => {
                  if (!activeUrl) {
                    return (
                      <div className="p-6 bg-slate-900 rounded-xl text-white space-y-4">
                        <div className="flex items-center gap-2 text-amber-300 text-xs font-semibold">
                          <Video className="w-4 h-4" />
                          <span>
                            {modalMr
                              ? 'या भाषेसाठी अद्याप व्हिडिओ उपलब्ध नाही.'
                              : 'Video is not available for this language yet.'}
                          </span>
                        </div>
                        <ol className="space-y-2 text-xs text-slate-200 list-decimal list-inside">
                          {modalSteps.map((st, idx) => (
                            <li key={idx}>{st}</li>
                          ))}
                        </ol>
                        <div className="pt-2 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={handleOpenUserManual}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white hover:bg-[#0c3176] cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            {modalMr ? 'युजर मॅन्युअल PDF उघडा' : 'Open User Manual (PDF)'}
                          </button>
                        </div>
                      </div>
                    );
                  }
                  const embed = getEmbedInfo(activeUrl);
                  if (embed.kind === 'iframe') {
                    return (
                      <iframe
                        key={embed.src}
                        title={modalTitle}
                        src={embed.src}
                        className="w-full aspect-video rounded-lg"
                        allow="autoplay; fullscreen"
                        allowFullScreen
                      />
                    );
                  }
                  if (embed.kind === 'video') {
                    if (videoError) {
                      return (
                        <div className="p-5 sm:p-6 bg-slate-900 text-slate-100 space-y-4">
                          <div className="flex items-start justify-between gap-2 border-b border-slate-700 pb-3">
                            <div>
                              <p className="text-sm font-bold text-rose-300">
                                {modalMr
                                  ? 'व्हिडिओ फाइल सापडली नाही किंवा प्ले होऊ शकली नाही.'
                                  : 'Video file not found or could not be played.'}
                              </p>
                              <p className="text-xs text-slate-400 mt-1">{videoError}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setVideoError('')}
                              className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer shrink-0"
                            >
                              {modalMr ? 'पुन्हा प्रयत्न करा' : 'Retry'}
                            </button>
                          </div>
                          <ol className="space-y-2 text-xs text-slate-200 list-decimal list-inside">
                            {modalSteps.map((st, idx) => (
                              <li key={idx}>{st}</li>
                            ))}
                          </ol>
                          <div className="pt-1 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={handleOpenUserManual}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white hover:bg-[#0c3176] cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              {modalMr ? 'युजर मॅन्युअल PDF उघडा' : 'Open User Manual (PDF)'}
                            </button>
                          </div>
                        </div>
                      );
                    }
                    return (
                      <video
                        key={embed.src}
                        src={embed.src}
                        controls
                        autoPlay
                        playsInline
                        preload="metadata"
                        onError={() =>
                          setVideoError(
                            modalMr
                              ? `स्रोत: ${embed.src}`
                              : `Source could not be loaded: ${embed.src}`
                          )
                        }
                        className="w-full aspect-video rounded-lg bg-black"
                      />
                    );
                  }
                  return (
                    <div className="py-12 text-center text-white space-y-3">
                      <p className="text-xs text-slate-300">
                        {modalMr ? 'बाह्य लिंकवर व्हिडिओ उघडा:' : 'Open external video link:'}
                      </p>
                      <a
                        href={embed.src}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-bold text-white"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        {embed.src}
                      </a>
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        );
      })()}
    </AppShell>
  );
}
