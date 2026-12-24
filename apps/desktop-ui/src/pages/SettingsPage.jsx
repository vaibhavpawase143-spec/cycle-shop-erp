import { useCallback, useEffect, useState } from 'react';
import { emitDataUpdated } from '../utils/dataSync';
import { useSearchParams } from 'react-router-dom';
import {
  Bell,
  Building2,
  CalendarClock,
  CheckCircle2,
  Database,
  Info,
  Languages,
  Lock,
  Printer,
  Receipt,
  Settings2,
  Sliders,
  Smartphone,
  Volume2,
  WifiOff,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useSettings } from '../context/SettingsContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import {
  AppearancePanel,
  ExperienceAudioPanel,
  GeneralSettingsPanel,
  ShopProfilePanel,
} from '../components/settings/GeneralAndProfilePanels';
import TechVisionBrand from '../components/TechVisionBrand';
import BillingInvoicePanel from '../components/settings/BillingInvoicePanel';
import MobilePairingPanel from '../components/settings/MobilePairingPanel';
import {
  LanguageSettingsPanel,
  OfflineSyncPanel,
  PrinterSettingsPanel,
  RegionalFormatPanel,
} from '../components/settings/RegionalPrinterSyncPanels';
import {
  AdvancedDiagnosticsPanel,
  NotificationsPanel,
  UserPreferencesPanel,
} from '../components/settings/NotificationsPrefsAdvancedPanels';

const SECTION_ICONS = {
  general: Settings2,
  profile: Building2,
  billing: Receipt,
  language: Languages,
  regional: CalendarClock,
  printer: Printer,
  offline_sync: WifiOff,
  mobile_pairing: Smartphone,
  notifications: Bell,
  preferences: Sliders,
  experience: Volume2,
  advanced: Database,
  about: Info,
};

function SettingsContent({ reloadProfile }) {
  const [searchParams] = useSearchParams();
  const {
    shopProfile,
    shopSettings,
    userPrefs,
    templates,
    access,
    refreshSettings,
    updateShopSection,
    updateShopProfile,
    saveUserPrefs,
  } = useSettings();

  const { locale, setLanguage } = useLanguage();
  const { setMode } = useTheme();
  const strings = locale.settings;
  const [activeSection, setActiveSection] = useState(searchParams.get('section') || 'general');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [systemInfo, setSystemInfo] = useState(null);

  useEffect(() => {
    const section = searchParams.get('section');
    if (section) setActiveSection(section);
  }, [searchParams]);

  const canManage = Boolean(access?.can_manage_settings || access?.is_owner);

  const loadSystemInfo = useCallback(async () => {
    try {
      const res = await apiClient.get('/settings/system-info');
      let data = res.data;
      if (window.electronAPI?.getPrinters) {
        try {
          const ep = await window.electronAPI.getPrinters();
          if (Array.isArray(ep) && ep.length > 0) {
            data = {
              ...data,
              electron_ipc_available: true,
              printers: ep.map((p) => ({
                name: p.name,
                driver: p.displayName || 'Electron Printer',
                is_default: Boolean(p.isDefault),
              })),
            };
          }
        } catch (_e) {
          // keep server-detected printers
        }
      }
      setSystemInfo(data);
    } catch (_err) {
      // ignore diagnostics failure offline
    }
  }, []);

  useEffect(() => {
    refreshSettings();
    loadSystemInfo();
  }, [refreshSettings, loadSystemInfo]);

  const notifySaved = (msg = strings.saved) => {
    setError('');
    setNotice(msg);
    setTimeout(() => setNotice(''), 3500);
  };

  const runAction = async (fn, successMsg) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await fn();
      emitDataUpdated('settings');
      notifySaved(successMsg);
    } catch (err) {
      setError(err?.response?.data?.error || err.message || strings.operationFailed);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{strings.title}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{strings.subtitle}</p>
        </div>
      </div>

      {!canManage && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex items-center gap-2.5 text-xs text-amber-900">
          <Lock className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{strings.readOnly}</span>
        </div>
      )}

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 flex items-center gap-2 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-3.5 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* 10-Section Sidebar + Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-2 space-y-1">
          {strings.sections.map((sec) => {
            const Icon = SECTION_ICONS[sec.key] || Settings2;
            const active = activeSection === sec.key;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => setActiveSection(sec.key)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#0F3D91] text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{sec.label}</span>
              </button>
            );
          })}
        </aside>

        <section className="lg:col-span-9">
          {activeSection === 'general' && (
            <GeneralSettingsPanel
              data={shopSettings?.general}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('general', patch))}
            />
          )}

          {activeSection === 'profile' && (
            <ShopProfilePanel
              profile={shopProfile}
              canManage={canManage}
              saving={saving}
              onSave={(patch) =>
                runAction(async () => {
                  await updateShopProfile(patch);
                  await reloadProfile?.();
                })
              }
            />
          )}

          {activeSection === 'billing' && (
            <BillingInvoicePanel
              billing={shopSettings?.billing}
              approvalRules={shopSettings?.approval_rules}
              templates={templates}
              shopProfile={shopProfile}
              canManage={canManage}
              saving={saving}
              onSaveBilling={(patch) => runAction(() => updateShopSection('billing', patch))}
              customBillFields={shopSettings?.custom_bill_fields}
              onSaveCustomBillFields={(fields) => runAction(() => updateShopSection('custom_bill_fields', { custom_bill_fields: fields }))}
              onSaveApprovals={(patch) => runAction(() => updateShopSection('approval_rules', patch))}
              onCreateTemplate={(tpl) =>
                runAction(async () => {
                  await apiClient.post('/settings/invoice-templates', tpl);
                  await refreshSettings();
                }, strings.templateCreated)
              }
              onUpdateTemplate={(id, tpl) =>
                runAction(async () => {
                  await apiClient.put(`/settings/invoice-templates/${id}`, tpl);
                  await refreshSettings();
                }, strings.templateUpdated)
              }
              onSetDefaultTemplate={(id) =>
                runAction(async () => {
                  await apiClient.patch(`/settings/invoice-templates/${id}/set-default`);
                  await refreshSettings();
                }, strings.defaultTemplateUpdated)
              }
              onDeleteTemplate={(id) => {
                if (!window.confirm(strings.deleteTemplateConfirm)) return;
                runAction(async () => {
                  await apiClient.delete(`/settings/invoice-templates/${id}`);
                  await refreshSettings();
                }, strings.templateDeleted);
              }}
            />
          )}

          {activeSection === 'language' && (
            <LanguageSettingsPanel
              regional={shopSettings?.regional}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('regional', patch))}
            />
          )}

          {activeSection === 'regional' && (
            <RegionalFormatPanel
              regional={shopSettings?.regional}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('regional', patch))}
            />
          )}

          {activeSection === 'printer' && (
            <PrinterSettingsPanel
              printer={shopSettings?.printer}
              printersList={systemInfo?.printers}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('printer', patch))}
            />
          )}

          {activeSection === 'offline_sync' && (
            <OfflineSyncPanel
              offlineSync={shopSettings?.offline_sync}
              systemInfo={systemInfo}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('offline_sync', patch))}
            />
          )}

          {activeSection === 'mobile_pairing' && (
            <MobilePairingPanel
              offlineSync={shopSettings?.offline_sync}
              isOwner={Boolean(access?.is_owner)}
              canManage={canManage}
              saving={saving}
              onSaveVpsUrl={(mobile_vps_url) =>
                runAction(() =>
                  updateShopSection('offline_sync', {
                    ...shopSettings?.offline_sync,
                    mobile_vps_url,
                  })
                )
              }
            />
          )}

          {activeSection === 'notifications' && (
            <NotificationsPanel
              notifications={shopSettings?.notifications}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('notifications', patch))}
            />
          )}

          {activeSection === 'preferences' && (
            <>
              <AppearancePanel strings={strings} />
              <UserPreferencesPanel
                preferences={userPrefs}
                saving={saving}
                onSave={(patch) =>
                  runAction(async () => {
                    await saveUserPrefs(patch);
                    if (
                      patch.language !== userPrefs?.language &&
                      (patch.language === 'en' || patch.language === 'mr')
                    ) {
                      setLanguage(patch.language);
                    }
                    if (patch.theme) setMode(patch.theme, { syncPreference: false });
                  }, strings.personalPreferencesSaved)
                }
              />
            </>
          )}

          {activeSection === 'experience' && (
            <ExperienceAudioPanel
              preferences={shopSettings?.ux_preferences}
              canManage={canManage}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('ux_preferences', { ux_preferences: patch }))}
            />
          )}

          {activeSection === 'about' && (
            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6">
              <TechVisionBrand />
              <div className="border-t border-slate-200 pt-4">
                <h2 className="text-lg font-bold text-slate-900">About CyclePro ERP</h2>
                <p className="mt-2 text-sm text-slate-600">CyclePro ERP is built for complete bicycle and e-cycle retailers.</p>
                <p className="mt-3 text-sm font-semibold text-indigo-700">CyclePro ERP by Tech Vision</p>
              </div>
            </section>
          )}

          {activeSection === 'advanced' && (
            <AdvancedDiagnosticsPanel
              advanced={shopSettings?.advanced}
              systemInfo={systemInfo}
              canManage={canManage}
              isOwner={Boolean(access?.is_owner)}
              saving={saving}
              onSave={(patch) => runAction(() => updateShopSection('advanced', patch))}
              onRefreshSystemInfo={() => loadSystemInfo()}
              onClearSyncCache={() =>
                runAction(async () => {
                  const res = await apiClient.post('/settings/system-info/clear-cache');
                  await loadSystemInfo();
                  return res;
                }, strings.syncCachePurged)
              }
              onResetTransactionalData={async ({ confirmation_text, current_password }) => {
                const { data } = await apiClient.post('/settings/reset-transactional-data', {
                  confirmation_text,
                  current_password,
                });
                setError('');
                setNotice(
                  `${data.message} (${data.backup_file})`
                );
                await Promise.all([refreshSettings(), loadSystemInfo()]);
                if (typeof reloadProfile === 'function') await reloadProfile();
                return data;
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <AppShell>
      {({ reloadProfile }) => <SettingsContent reloadProfile={reloadProfile} />}
    </AppShell>
  );
}
