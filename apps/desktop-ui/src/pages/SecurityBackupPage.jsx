import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  DatabaseBackup,
  Download,
  HardDrive,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlink,
  Upload,
  X,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';
import { useSettings } from '../context/SettingsContext';
import { useAuth } from '../context/AuthContext';
import { REMAINING_STRINGS, remainingText } from '../i18n/remainingStrings';
import { emitDataUpdated } from '../utils/dataSync';
import {
  clearFailedBackups,
  enqueuePendingBackup,
  flushPendingBackups,
  listPendingBackups,
  runSilentAutoBackup,
  uploadBackupBytes,
} from '../utils/backupUploadQueue';

const TABS = [
  { id: 'backup', label: 'Backup & Health' },
  { id: 'restore', label: 'Restore Wizard (Selective & PITR)' },
  { id: 'dr', label: 'Monthly DR Testing' },
  { id: 'audit', label: 'Tamper-Proof Audit Logs' },
  { id: 'clean-data', label: 'Selective Clean DB / Reset' },
];

const CLEAN_CATEGORIES = [
  { id: 'sales', label: 'Sales Invoices, Estimations & Customer Payments', countKey: 'sales' },
  { id: 'purchases', label: 'Purchases / GRN & Supplier Payments', countKey: 'purchases' },
  { id: 'stock', label: 'Serialized Frames (cycle_units) & Bulk Quantities', countKey: 'stock' },
  { id: 'customers', label: 'Customer Records', countKey: 'customers' },
  { id: 'suppliers', label: 'Supplier Records', countKey: 'suppliers' },
  { id: 'masters', label: 'Cycle Models & Variants (Masters)', countKey: 'masters' },
  { id: 'expenses', label: 'Expenses & Cashbook Entries', countKey: 'expenses' },
];

function SecurityBackupContent() {
  const { language } = useLanguage();
  const { shopSettings, refreshSettings } = useSettings();
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const s = REMAINING_STRINGS[language].security;
  const tr = (value, replacements) => remainingText(s, value, replacements);
  const [activeTab, setActiveTab] = useState(() =>
    searchParams.get('tab') === 'clean-data' ? 'clean-data' : 'backup'
  );
  const [status, setStatus] = useState(null);
  const [autoStatus, setAutoStatus] = useState(null);
  const [gdrive, setGdrive] = useState({
    is_connected: false,
    linked_email: null,
    drive_folder_name: null,
    auto_backup_on_close: true,
    pending_upload_count: 0,
  });
  const [backups, setBackups] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [feedback, setFeedback] = useState({ type: '', text: '' });
  const [runningBackup, setRunningBackup] = useState(false);

  // Clean Trial / Test Data state (all unchecked by default)
  const [cleanCounts, setCleanCounts] = useState(null);
  const [cleanDeps, setCleanDeps] = useState(null);
  const [selectedCleanCats, setSelectedCleanCats] = useState([]);
  const [resetInvoiceSeq, setResetInvoiceSeq] = useState(false);
  const [cleanModalOpen, setCleanModalOpen] = useState(false);
  const [cleanPassword, setCleanPassword] = useState('');
  const [cleanConfirmText, setCleanConfirmText] = useState('');
  const [cleaningBusy, setCleaningBusy] = useState(false);

  async function loadCleanCounts() {
    try {
      const { data } = await apiClient.get('/security/clean-data/counts');
      setCleanCounts(data.counts || null);
      setCleanDeps(data.dependencies || null);
    } catch {
      setCleanCounts(null);
    }
  }

  useEffect(() => {
    if (activeTab === 'clean-data') {
      loadCleanCounts();
    }
  }, [activeTab]);

  function toggleCleanCat(id) {
    setSelectedCleanCats((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleConfirmCleanData(e) {
    e.preventDefault();
    setCleaningBusy(true);
    try {
      const { data } = await apiClient.post('/security/clean-data', {
        categories: selectedCleanCats,
        password: cleanPassword,
        confirm_text: cleanConfirmText.trim(),
        reset_invoice_seq: selectedCleanCats.includes('sales') && resetInvoiceSeq,
      });
      setCleanModalOpen(false);
      setCleanPassword('');
      setCleanConfirmText('');
      setSelectedCleanCats([]);
      setResetInvoiceSeq(false);
      await Promise.all([loadCleanCounts(), loadAll()]);
      emitDataUpdated('stock');
      emitDataUpdated('sales');
      const folderInfo = data.backup_relative_folder || data.backup_folder || 'pre_clean';
      setFeedback({
        type: 'success',
        text: `Pre-clean backup saved in ${folderInfo} (${data.backup_file}). Cleaned selected categories successfully.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err.response?.data?.error || 'Failed to clean selected data',
      });
    } finally {
      setCleaningBusy(false);
    }
  }

  // Google Drive connect & validation state
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkEmail, setLinkEmail] = useState('');
  const [backupEmail, setBackupEmail] = useState('');
  const [backupEmailDraft, setBackupEmailDraft] = useState('');
  const [editingBackupEmail, setEditingBackupEmail] = useState(false);
  const [savingBackupEmail, setSavingBackupEmail] = useState(false);
  const [pendingQueue, setPendingQueue] = useState([]);
  const [queueStatus, setQueueStatus] = useState('idle');
  const [uploadingQueue, setUploadingQueue] = useState(false);
  const [accountPickerOpen, setAccountPickerOpen] = useState(false);
  const [pickerEmailInput, setPickerEmailInput] = useState('');
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [gdriveFiles, setGdriveFiles] = useState([]);
  const [gdriveFilesLoading, setGdriveFilesLoading] = useState(false);

  // Restore Wizard state
  const [restoreForm, setRestoreForm] = useState({
    backup_id: '',
    cloud_file_id: '',
    cloud_file_name: '',
    restore_mode: 'SELECTIVE',
    modules: ['CUSTOMERS', 'SUPPLIERS'],
    confirm_token: '',
  });
  const [restorePreview, setRestorePreview] = useState(null);
  const [uploadedFile, setUploadedFile] = useState({ name: '', base64: '' });
  const [restoreDateFilter, setRestoreDateFilter] = useState('');
  const [crossShopConfirmed, setCrossShopConfirmed] = useState(false);
  const [supportBestEffort, setSupportBestEffort] = useState(true);

  // Audit Log filters
  const [auditFilter, setAuditFilter] = useState({ module_name: '', action_type: '' });

  function notify(type, text) {
    setFeedback({ type, text });
  }

  async function loadAll() {
    try {
      const [stRes, gdRes, logsRes, auditRes, autoRes] = await Promise.all([
        apiClient.get('/security/status'),
        apiClient.get('/security/gdrive/status'),
        apiClient.get('/security/backup/logs'),
        apiClient.get('/security/audit-logs', {
          params: {
            module_name: auditFilter.module_name || undefined,
            action_type: auditFilter.action_type || undefined,
          },
        }),
        apiClient.get('/system/auto-status').catch(() => ({ data: null })),
      ]);
      setStatus(stRes.data);
      setGdrive(gdRes.data);
      setAutoStatus(autoRes?.data || null);
      if (gdRes.data?.is_connected) {
        loadGdriveFiles().catch(() => {});
      } else {
        setGdriveFiles([]);
      }
      const rawList = logsRes.data.backups || [];
      const parseBackupTs = (b) => {
        if (Number.isFinite(Number(b?.sort_ts_ms)) && Number(b.sort_ts_ms) > 0) return Number(b.sort_ts_ms);
        const m = String(b?.file_name || '').match(/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/);
        if (m) {
          const parsed = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`);
          if (Number.isFinite(parsed) && parsed > 0) return parsed;
        }
        const t = b?.created_at ? new Date(b.created_at).getTime() : 0;
        return Number.isFinite(t) ? t : 0;
      };
      const list = [...rawList].sort((a, b) => {
        const diff = parseBackupTs(b) - parseBackupTs(a);
        if (diff !== 0) return diff;
        return String(b?.file_name || '').localeCompare(String(a?.file_name || ''));
      });
      setBackups(list);
      setAuditLogs(auditRes.data.audit_logs || []);
      if (!restoreForm.backup_id && list.length > 0) {
        setRestoreForm((prev) => ({ ...prev, backup_id: list[0].id }));
      }
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to load security & backup data"));
    }
  }

  const linkedBackupEmail = shopSettings?.ux_preferences?.backup_email || '';
  const linkedBackupAt = shopSettings?.ux_preferences?.backup_email_linked_at || null;
  const loggedInEmail = user?.email || status?.shop?.owner_email || '';
  const activeShopId = status?.shop?.id || user?.shop_id || 'default';

  async function refreshPendingQueue() {
    const items = await listPendingBackups(activeShopId);
    setPendingQueue(items);
    if (items.some((i) => i.status === 'uploading')) setQueueStatus('uploading');
    else if (items.some((i) => i.status === 'failed')) setQueueStatus('failed');
    else if (items.length > 0) setQueueStatus('queued');
    else setQueueStatus('');
  }

  async function handleSaveBackupEmail(nextEmail) {
    const clean = String(nextEmail || '').trim().toLowerCase();
    if (clean && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      notify('error', tr('Please enter a valid email address.'));
      return;
    }
    setSavingBackupEmail(true);
    try {
      const { data } = await apiClient.patch('/settings/shop/ux_preferences', {
        ux_preferences: {
          backup_email: clean || '',
          backup_email_linked_at: clean ? new Date().toISOString() : null,
        },
      });
      if (clean) {
        try {
          const prevKnown = JSON.parse(localStorage.getItem('cyclepro_known_backup_emails') || '[]');
          const nextKnown = [...new Set([clean, ...(Array.isArray(prevKnown) ? prevKnown : [])])].slice(0, 6);
          localStorage.setItem('cyclepro_known_backup_emails', JSON.stringify(nextKnown));
        } catch {
          // ignore storage errors
        }
      }
      if (typeof refreshSettings === 'function') await refreshSettings();
      setEditingBackupEmail(false);
      setAccountPickerOpen(false);
      setBackupEmailDraft(clean);
      const sentNote = data?.confirmation_email?.sent ? ' Confirmation email sent.' : '';
      if (clean) {
        runSilentAutoBackup({ shopId: activeShopId, backupEmail: clean, force: true })
          .then(async () => {
            await refreshPendingQueue();
            await loadAll();
          })
          .catch(() => {});
      }
      notify(
        'success',
        clean
          ? `${tr('Backup email linked ({{email}}).', { email: clean })}${sentNote}`
          : tr('Backup email link cleared.')
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to update backup email link'));
    } finally {
      setSavingBackupEmail(false);
    }
  }

  async function handleChooseGoogleAccount() {
    setDriveConnecting(true);
    try {
      const candidate = (backupEmailDraft || linkedBackupEmail || loggedInEmail || '').trim().toLowerCase();
      if (candidate && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)) {
        const { data } = await apiClient.get('/security/google-drive/auth-url', {
          params: { backup_email: candidate },
        });
        if (data?.oauth_configured && data?.auth_url) {
          window.open(data.auth_url, '_blank', 'noopener,noreferrer');
          return;
        }
      }
    } catch {
      // Fall back cleanly to browser account picker
    } finally {
      setDriveConnecting(false);
    }
    setPickerEmailInput(backupEmailDraft || linkedBackupEmail || loggedInEmail || '');
    setAccountPickerOpen(true);
  }

  async function handleFlushQueue(silent = false) {
    if (uploadingQueue) return;
    setUploadingQueue(true);
    setQueueStatus('uploading');
    try {
      const res = await flushPendingBackups({
        shopId: activeShopId,
        backupEmail: linkedBackupEmail,
        onStatusChange: (ev) => setQueueStatus(ev.status),
      });
      await refreshPendingQueue();
      if (res.uploaded > 0) {
        setQueueStatus('synced');
        await loadAll();
        if (!silent) {
          notify('success', tr('Uploaded {{count}} queued backup(s) to Vault.', { count: res.uploaded }));
        }
      } else if (res.failed > 0) {
        setQueueStatus('failed');
        if (!silent) notify('error', tr('Some queued backups failed to upload; will retry automatically.'));
      } else if (!silent && res.offline) {
        setQueueStatus('queued');
        notify('error', tr('You are offline. Backups remain queued and will auto-upload on reconnect.'));
      }
    } finally {
      setUploadingQueue(false);
    }
  }

  useEffect(() => {
    refreshPendingQueue();
  }, [activeShopId]);

  useEffect(() => {
    const triggerAutoFlush = () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      listPendingBackups(activeShopId).then((items) => {
        if (items.length > 0) handleFlushQueue(true);
      });
    };
    window.addEventListener('online', triggerAutoFlush);
    window.addEventListener('focus', triggerAutoFlush);
    document.addEventListener('visibilitychange', triggerAutoFlush);
    return () => {
      window.removeEventListener('online', triggerAutoFlush);
      window.removeEventListener('focus', triggerAutoFlush);
      document.removeEventListener('visibilitychange', triggerAutoFlush);
    };
  }, [activeShopId, linkedBackupEmail]);

  useEffect(() => {
    loadAll();
    const params = new URLSearchParams(window.location.search);
    if (params.get('drive_connected') === '1' || params.get('gdrive') === 'connected') {
      notify('success', tr('Google Drive verified and connected! Backups will sync automatically.'));
      window.history.replaceState({}, '', window.location.pathname);
    } else if (params.get('drive_error')) {
      const errCode = params.get('drive_error');
      const msg =
        errCode === 'email_mismatch'
          ? tr('Selected Google account email did not match the entered backup email. Please try again.')
          : tr('Google Drive connection failed ({{code}}). Please try again.', { code: errCode });
      notify('error', msg);
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  async function handleBackupNow() {
    setRunningBackup(true);
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/security/backup/now', {
        backup_type: 'MANUAL_LOCAL',
      });
      // Stream gzip-compressed + SHA-256 to Vault or queue in IndexedDB if offline/transient failure
      try {
        const dlRes = await apiClient.get(`/security/backup/download/${data.backup.id}`, {
          responseType: 'arraybuffer',
        });
        const bytes = new Uint8Array(dlRes.data);
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          await enqueuePendingBackup({
            id: data.backup.id,
            shopId: activeShopId,
            fileName: data.backup.file_name,
            bytes,
            backupEmail: linkedBackupEmail,
          });
          setQueueStatus('queued');
          await refreshPendingQueue();
        } else {
          try {
            setQueueStatus('uploading');
            await uploadBackupBytes({
              bytes,
              fileName: data.backup.file_name,
              backupEmail: linkedBackupEmail,
            });
            setQueueStatus('synced');
          } catch {
            await enqueuePendingBackup({
              id: data.backup.id,
              shopId: activeShopId,
              fileName: data.backup.file_name,
              bytes,
              backupEmail: linkedBackupEmail,
            });
            setQueueStatus('queued');
            await refreshPendingQueue();
          }
        }
      } catch {
        // local backup still succeeded
      }
      await loadAll();
      notify(
        'success',
        tr('AES-256-GCM encrypted backup created: {{file}} (Cloud: {{status}}).', {
          file: data.backup.file_name,
          status: data.backup.cloud_upload_status,
        })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Backup creation failed"));
    } finally {
      setRunningBackup(false);
    }
  }

  async function handleLinkGoogleDrive(e) {
    if (e?.preventDefault) e.preventDefault();
    const email = backupEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      notify('error', tr('Please enter a valid Google/Gmail address'));
      return;
    }
    setDriveConnecting(true);
    try {
      const { data } = await apiClient.get('/security/google-drive/auth-url', {
        params: { backup_email: email },
      });
      if (data.oauth_configured && data.auth_url) {
        window.location.href = data.auth_url;
        return;
      }
      notify('error', tr('Google Drive OAuth is not configured on this server.'));
    } catch (err) {
      notify(
        'error',
        err.response?.data?.error || tr('Failed to start Google Drive OAuth verification')
      );
    } finally {
      setDriveConnecting(false);
    }
  }

  async function handleLinkLocalSubmit(e) {
    e.preventDefault();
    try {
      const { data } = await apiClient.post('/security/gdrive/link-local', {
        linked_email: linkEmail.trim(),
      });
      setLinkModalOpen(false);
      setLinkEmail('');
      await loadAll();
      notify(
        'success',
        tr('Google Drive linked ({{email}} → {{folder}}).', {
          email: data.config.linked_email,
          folder: data.config.drive_folder_name,
        })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to link Google Drive"));
    }
  }

  async function handleDisconnectDrive() {
    try {
      await apiClient.post('/security/gdrive/disconnect');
      await loadAll();
      notify('success', tr("Google Drive disconnected."));
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to disconnect Google Drive"));
    }
  }

  async function handleToggleAutoClose(nextVal) {
    try {
      await apiClient.patch('/security/gdrive/settings', { auto_backup_on_close: nextVal });
      await loadAll();
      notify(
        'success',
        tr('Auto-Backup on Software Close turned {{status}}.', {
          status: tr(nextVal ? 'ON' : 'OFF'),
        })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to update Auto-Backup setting"));
    }
  }

  async function handleRetryPendingUploads() {
    try {
      const { data } = await apiClient.post('/security/gdrive/retry-pending');
      await loadAll();
      notify(
        'success',
        tr('Uploaded {{count}} pending backup(s) to Google Drive.', { count: data.uploaded_count })
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to sync pending backups"));
    }
  }

  async function handleVerifyDr(backupId) {
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post(`/security/backup/verify/${backupId}`);
      await loadAll();
      notify(
        'success',
        tr(
          'DR Verification {{status}} for {{file}} (SHA-256 checksum & AES-256 decryption verified).',
          { status: tr('PASSED'), file: data.backup.file_name }
        )
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("DR Verification failed"));
    }
  }

  async function handleDownloadBackup(backup) {
    try {
      const response = await apiClient.get(`/security/backup/download/${backup.id}`, {
        responseType: 'blob',
      });
      const blob = new Blob([response.data], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = backup.file_name || 'cyclepro_backup.enc';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to download backup file'));
    }
  }

  function handleUploadBackupFile(e) {
    const file = e.target.files?.[0];
    if (!file) {
      setUploadedFile({ name: '', base64: '' });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : '';
      setUploadedFile({ name: file.name, base64 });
      setRestorePreview(null);
      setCrossShopConfirmed(false);
      if (!base64) return;
      try {
        const { data } = await apiClient.post('/security/backup/restore', {
          uploaded_file_name: file.name,
          uploaded_file_base64: base64,
          restore_mode: restoreForm.restore_mode,
          modules: restoreForm.modules,
          preview: true,
        });
        setRestorePreview(data);
      } catch (err) {
        notify('error', err.response?.data?.error || tr('Failed to preview backup snapshot'));
      }
    };
    reader.readAsDataURL(file);
  }

  async function loadGdriveFiles() {
    setGdriveFilesLoading(true);
    try {
      const { data } = await apiClient.get('/security/gdrive/files');
      setGdriveFiles(Array.isArray(data.files) ? data.files : []);
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to load Google Drive backup list'));
    } finally {
      setGdriveFilesLoading(false);
    }
  }

  async function handleRestoreFromDrive(file) {
    setUploadedFile({ name: '', base64: '' });
    setRestoreForm((prev) => ({
      ...prev,
      cloud_file_id: file.id,
      cloud_file_name: file.name,
      confirm_token: '',
    }));
    setTab('restore');
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/security/backup/restore', {
        cloud_file_id: file.id,
        restore_mode: restoreForm.restore_mode,
        modules: restoreForm.modules,
        preview: true,
      });
      setRestorePreview(data);
    } catch (err) {
      notify('error', err.response?.data?.error || tr('Failed to preview Google Drive backup'));
    }
  }

  async function handleRestorePreview() {
    if (!restoreForm.backup_id && !restoreForm.cloud_file_id && !uploadedFile.base64) return;
    setFeedback({ type: '', text: '' });
    try {
      const { data } = await apiClient.post('/security/backup/restore', {
        backup_id: uploadedFile.base64 || restoreForm.cloud_file_id ? undefined : restoreForm.backup_id,
        cloud_file_id: uploadedFile.base64 ? undefined : (restoreForm.cloud_file_id || undefined),
        uploaded_file_name: uploadedFile.base64 ? uploadedFile.name : undefined,
        uploaded_file_base64: uploadedFile.base64 || undefined,
        restore_mode: restoreForm.restore_mode,
        modules: restoreForm.modules,
        preview: true,
      });
      setRestorePreview(data);
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Failed to preview backup snapshot"));
    }
  }

  async function handleExecuteRestore(e) {
    e.preventDefault();
    const ok = window.confirm(
      tr('Restore {{file}} ({{mode}}) now?', {
        file: restorePreview?.backup_file || uploadedFile.name || 'backup',
        mode: restoreForm.restore_mode,
      })
    );
    if (!ok) return;
    try {
      const { data } = await apiClient.post('/security/backup/restore', {
        ...restoreForm,
        backup_id: uploadedFile.base64 || restoreForm.cloud_file_id ? undefined : restoreForm.backup_id,
        cloud_file_id: uploadedFile.base64 ? undefined : (restoreForm.cloud_file_id || undefined),
        uploaded_file_name: uploadedFile.base64 ? uploadedFile.name : undefined,
        uploaded_file_base64: uploadedFile.base64 || undefined,
        allow_cross_shop: Boolean(restorePreview?.is_cross_shop && crossShopConfirmed),
        support_best_effort: Boolean(supportBestEffort),
        preview: false,
      });
      setRestorePreview(null);
      setUploadedFile({ name: '', base64: '' });
      setRestoreForm((prev) => ({ ...prev, cloud_file_id: '', cloud_file_name: '', confirm_token: '' }));
      await loadAll();
      const extraNotes = [];
      if (data.pre_restore_backup_file) extraNotes.push(`Pre-restore safety snapshot: ${data.pre_restore_backup_file}`);
      if (Array.isArray(data.skipped_empty_tables) && data.skipped_empty_tables.length > 0) {
        extraNotes.push(`Skipped empty tables: ${data.skipped_empty_tables.join(', ')}`);
      }
      if (Array.isArray(data.skipped_rows) && data.skipped_rows.length > 0) {
        extraNotes.push(`Skipped ${data.skipped_rows.length} conflicting row(s)`);
      }
      notify(
        'success',
        tr('Restore executed ({{mode}}): {{count}} record(s) restored.', {
          mode: data.restore_mode,
          count: data.restored_records,
        }) + (extraNotes.length ? ` (${extraNotes.join(' · ')})` : '')
      );
    } catch (err) {
      notify('error', err.response?.data?.error || tr("Restore failed"));
    }
  }

  const toIstYmd = (rawTs) => {
    if (!rawTs) return '';
    const d = new Date(rawTs);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  };

  const formatIstDate = (rawTs) => {
    if (!rawTs) return '';
    const d = new Date(rawTs);
    if (Number.isNaN(d.getTime())) return '';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d);
  };

  const filteredRestoreBackups = backups.filter((b) => {
    if (!restoreDateFilter) return true;
    const istYmd = toIstYmd(b?.sort_ts_ms || b?.created_at);
    return istYmd === restoreDateFilter;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{s.title}</h2>
          <p className="text-sm text-slate-500">{tr("AES-256-GCM encrypted local snapshots, Google Drive cloud backup, Monthly DR verification & tamper-proof audit trail.")}</p>
        </div>

        <button
          type="button"
          disabled={runningBackup}
          onClick={handleBackupNow}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F3D91] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-60 cursor-pointer"
        >
          <DatabaseBackup className="w-4 h-4" />
          {runningBackup ? tr("Encrypting Backup...") : tr("Backup Now (AES-256)")}
        </button>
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

      {/* 4 Horizontal Tabs */}
      <div className="border-b border-slate-200 flex flex-wrap gap-6">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`pb-3 text-sm font-semibold border-b-2 transition cursor-pointer ${
              activeTab === tab.id
                ? 'border-[#0F3D91] text-[#0F3D91]'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {tr(tab.label)}
          </button>
        ))}
      </div>

      {/* TAB 1: Backup & Health */}
      {activeTab === 'backup' && (
        <div className="space-y-5">
          {/* Passive Zero-Touch Auto-Update & Oracle VPS Auto-Backup Status */}
          {autoStatus && (
            <div className="bg-slate-50 rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5" />{tr("Auto-Update:")}{autoStatus.auto_updater?.manifest_configured ? tr("Active") : tr("Not Configured")} (v
                  {autoStatus.current_version || '1.0.0'})
                </span>
                {autoStatus.auto_updater?.staged_version && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 border border-blue-200 px-2.5 py-1 font-semibold text-blue-700">
                    v{autoStatus.auto_updater.staged_version}{tr("Ready on Restart")}</span>
                )}
                {autoStatus.shop_account_type === 'REGISTERED' && autoStatus.license_status === 'ACTIVE' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 border border-indigo-200 px-3 py-1 font-semibold text-indigo-700">
                    <Cloud className="w-3.5 h-3.5" />
                    {autoStatus.vps_backup?.vps_configured
                      ? tr("Oracle VPS Auto-Backup: Active")
                      : tr("Oracle VPS Auto-Backup: Not Configured")}
                    {autoStatus.vps_backup?.vps_configured && autoStatus.vps_backup?.last_auto_backup_at
                      ? tr(' • Last Auto-Synced {{date}}', {
                          date: new Date(autoStatus.vps_backup.last_auto_backup_at).toLocaleString(),
                        })
                      : autoStatus.vps_backup?.vps_configured
                        ? tr(" • Automatic (Every 6h & Close)")
                        : ''}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 font-semibold text-amber-800">{tr("Local Auto-Backup Only (Free Trial)")}</span>
                )}
              </div>
              <span className="text-[11px] text-slate-500">{tr("DB Migrations:")}{autoStatus.applied_migrations_count || 0}{tr("applied automatically")}</span>
            </div>
          )}

          {/* Unified Backup Email & Vault Sync Card (Single Email Link + OAuth / Browser Account Picker + Auto-Upload) */}
          <div className="bg-white rounded-xl border border-indigo-200 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                    linkedBackupEmail || gdrive.is_connected
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-indigo-50 text-[#0F3D91]'
                  }`}
                >
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">
                      {tr('Backup Email & Vault Sync')}
                    </h3>
                    {linkedBackupEmail || gdrive.is_connected ? (
                      <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        {tr('Linked')}
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">
                        {tr('Not Linked')}
                      </span>
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-semibold border ${
                        status?.drive_webhook_configured
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {status?.drive_webhook_configured ? 'Drive Webhook: Active' : 'Drive Webhook: Local Vault Only'}
                    </span>
                    {queueStatus !== 'idle' && (
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          queueStatus === 'synced'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : queueStatus === 'uploading'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : queueStatus === 'failed'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {queueStatus === 'synced'
                          ? 'Vault Synced'
                          : queueStatus === 'uploading'
                          ? 'Uploading (gzip + SHA-256)...'
                          : queueStatus === 'failed'
                          ? `Upload Failed (${pendingQueue.length} queued)`
                          : `Queued Offline (${pendingQueue.length})`}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {linkedBackupEmail ? (
                      <>
                        Linked to <strong>{linkedBackupEmail}</strong>
                        {linkedBackupAt ? ` • Linked ${new Date(linkedBackupAt).toLocaleString()}` : ''}
                        {gdrive.is_connected && gdrive.drive_folder_name ? ` • Drive: ${gdrive.drive_folder_name}` : ''}
                      </>
                    ) : gdrive.is_connected ? (
                      <>
                        Account: <strong>{gdrive.linked_email}</strong> &bull; Folder:{' '}
                        <span className="font-mono font-semibold">{gdrive.drive_folder_name}</span>
                      </>
                    ) : (
                      tr('Link your existing login email or choose a Google account. Encrypted backups queue offline and auto-upload when online.')
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(gdrive.auto_backup_on_close)}
                    onChange={(e) => handleToggleAutoClose(e.target.checked)}
                  />
                  {tr('Auto-Backup on Software Close')}
                </label>
                {pendingQueue.length > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={uploadingQueue}
                      onClick={() => handleFlushQueue(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      {uploadingQueue ? 'Uploading...' : `Upload Now (${pendingQueue.length})`}
                    </button>
                    {queueStatus === 'failed' && (
                      <button
                        type="button"
                        disabled={uploadingQueue}
                        onClick={async () => {
                          await clearFailedBackups(activeShopId);
                          await refreshPendingQueue();
                          notify('success', tr('Cleared failed backup queue items.'));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                      >
                        {tr('Clear Failed')}
                      </button>
                    )}
                  </>
                )}
                {(linkedBackupEmail || gdrive.linked_email) && (
                  <a
                    href={`mailto:${encodeURIComponent(linkedBackupEmail || gdrive.linked_email)}?subject=${encodeURIComponent(
                      `CyclePro Backup Notice (${status?.shop?.shop_code || 'Shop'})`
                    )}&body=${encodeURIComponent(
                      `Backup ready for ${status?.shop?.name || 'CyclePro Shop'}. Latest file: ${backups[0]?.file_name || 'latest_backup.enc'}`
                    )}`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Mail className="w-3.5 h-3.5" /> Email Fallback (mailto)
                  </a>
                )}
              </div>
            </div>

            {(!linkedBackupEmail || editingBackupEmail) ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                {loggedInEmail && (
                  <button
                    type="button"
                    disabled={savingBackupEmail}
                    onClick={() => handleSaveBackupEmail(loggedInEmail)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Use My Login Email ({loggedInEmail})
                  </button>
                )}
                <input
                  type="email"
                  value={backupEmailDraft}
                  onChange={(e) => setBackupEmailDraft(e.target.value)}
                  placeholder="Enter backup email address"
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={savingBackupEmail || !backupEmailDraft.trim()}
                  onClick={() => handleSaveBackupEmail(backupEmailDraft)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  Save Email Link
                </button>
                {editingBackupEmail && (
                  <button
                    type="button"
                    onClick={() => setEditingBackupEmail(false)}
                    className="rounded-lg px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Cancel
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setBackupEmailDraft(linkedBackupEmail);
                    setEditingBackupEmail(true);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Edit Backup Email
                </button>
                <button
                  type="button"
                  disabled={savingBackupEmail}
                  onClick={() => handleSaveBackupEmail('')}
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer"
                >
                  Clear Link
                </button>
              </div>
            )}
          </div>

          {accountPickerOpen && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
              <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">Choose Backup Account</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Select an existing account email or enter any email to link encrypted backups immediately.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAccountPickerOpen(false)}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-2">
                  {(() => {
                    let stored = [];
                    try {
                      stored = JSON.parse(localStorage.getItem('cyclepro_known_backup_emails') || '[]');
                    } catch {
                      stored = [];
                    }
                    const options = [
                      ...new Set(
                        [loggedInEmail, status?.shop?.owner_email, gdrive?.linked_email, ...(Array.isArray(stored) ? stored : [])]
                          .map((e) => String(e || '').trim().toLowerCase())
                          .filter(Boolean)
                      ),
                    ];
                    return options.map((optEmail) => (
                      <button
                        key={optEmail}
                        type="button"
                        disabled={savingBackupEmail}
                        onClick={() => handleSaveBackupEmail(optEmail)}
                        className="w-full flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs hover:border-[#0F3D91] hover:bg-blue-50/50 cursor-pointer"
                      >
                        <span className="font-semibold text-slate-800">{optEmail}</span>
                        <span className="rounded bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-[#0F3D91]">
                          Select
                        </span>
                      </button>
                    ));
                  })()}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSaveBackupEmail(pickerEmailInput);
                  }}
                  className="flex items-center gap-2 border-t border-slate-200 pt-3"
                >
                  <input
                    type="email"
                    required
                    value={pickerEmailInput}
                    onChange={(e) => setPickerEmailInput(e.target.value)}
                    placeholder="another-email@gmail.com"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={savingBackupEmail}
                    className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
                  >
                    Link Email
                  </button>
                </form>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Last Local Backup")}</p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                {status?.latest_local_backup
                  ? new Date(status.latest_local_backup.created_at).toLocaleString()
                  : tr("No backups yet")}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Encryption")}</p>
              <p className="text-sm font-bold text-emerald-700 mt-1 flex items-center gap-1">
                <Lock className="w-4 h-4" />
                {status?.encryption_algo || 'AES-256-GCM'}{tr("Active")}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Retention Policy")}</p>
              <p className="text-sm font-bold text-slate-900 mt-1">
                {status?.retention_days || 30}{tr("Days (Auto + Manual)")}</p>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <p className="text-xs font-medium text-slate-500 uppercase">{tr("Last Monthly DR Test")}</p>
              <p className="text-sm font-bold text-[#0F3D91] mt-1">
                {status?.last_dr_test
                  ? `${status.last_dr_test.dr_test_status} (${new Date(
                      status.last_dr_test.dr_tested_at
                    ).toLocaleDateString()})`
                  : tr("UNTESTED")}
              </p>
            </div>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 text-xs text-[#0F3D91] flex items-center justify-between">
            <span>
              <strong>{tr("Sync Queue Order:")}</strong> {status?.pending_sync_count || 0}{tr("pending offline record(s) queued before next cloud snapshot.")}</span>
            <HardDrive className="w-4 h-4 shrink-0" />
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tr("Backup File & Trigger")}</th>
                  <th className="px-4 py-3">{tr("Local Status")}</th>
                  <th className="px-4 py-3">{tr("Google Drive Status")}</th>
                  <th className="px-4 py-3">{tr("DR Status")}</th>
                  <th className="px-4 py-3 text-right">{tr("Download")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {backups.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">{tr("Click \"Backup Now (AES-256)\" to create your first encrypted snapshot.")}</td>
                  </tr>
                ) : (
                  backups.map((b) => (
                    <tr key={b.id}>
                      <td className="px-4 py-3">
                        <p className="font-mono font-bold text-slate-900">{b.file_name}</p>
                        <p className="text-slate-500">
                          {new Date(b.created_at).toLocaleString()} &bull; {b.trigger_source || tr("MANUAL")}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">{tr("LOCAL VERIFIED (")}{(Number(b.file_size_bytes) / 1024).toFixed(1)} KB)
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {b.cloud_upload_status === 'UPLOADED' ? (
                          <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 font-semibold text-[#0F3D91]">{tr("GOOGLE DRIVE UPLOADED")}</span>
                        ) : b.cloud_upload_status === 'PENDING_UPLOAD' ? (
                          <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 font-semibold text-amber-800">{tr("PENDING UPLOAD")}</span>
                        ) : status?.drive_webhook_configured || linkedBackupEmail ? (
                          <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 font-semibold text-emerald-700">{tr("AUTO DRIVE READY")}</span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-semibold text-slate-600">{tr("NOT LINKED")}</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 font-semibold ${
                            b.dr_test_status === 'PASSED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-800'
                          }`}
                        >
                          {b.dr_test_status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleDownloadBackup(b)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          {tr("Download")}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: Restore Wizard */}
      {activeTab === 'restore' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>{tr("Safety Warning:")}</strong>{tr("Always preview a backup snapshot before executing a Selective or PITR restore. All restore actions are logged in the tamper-proof audit trail.")}</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-slate-700">{tr("Select Backup Snapshot")}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={restoreDateFilter}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setRestoreDateFilter(nextDate);
                      setRestorePreview(null);
                    }}
                    aria-label={tr("Filter snapshots by date")}
                    className="rounded border border-slate-300 px-2 py-0.5 text-[11px] bg-white text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreDateFilter('');
                      if (backups[0]?.id) {
                        setRestoreForm((prev) => ({ ...prev, backup_id: backups[0].id, cloud_file_id: '', cloud_file_name: '' }));
                        setRestorePreview(null);
                      }
                    }}
                    className="rounded border border-slate-300 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {tr("Latest first")}
                  </button>
                  {restoreDateFilter && (
                    <button
                      type="button"
                      onClick={() => {
                        setRestoreDateFilter('');
                        setRestorePreview(null);
                      }}
                      className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      {tr("Clear")}
                    </button>
                  )}
                </div>
              </div>
              <select
                value={restoreForm.backup_id}
                onChange={(e) => setRestoreForm({ ...restoreForm, backup_id: e.target.value, cloud_file_id: '', cloud_file_name: '' })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="">{tr("Select backup file")}</option>
                {filteredRestoreBackups.map((b) => {
                  const tsLabel = b.created_at ? new Date(b.created_at).toLocaleString() : '';
                  const srcLabel = b.trigger_source || b.backup_type || '';
                  return (
                    <option key={b.id} value={b.id}>
                      {tsLabel ? `${tsLabel} • ` : ''}{b.file_name} ({srcLabel || b.dr_test_status})
                    </option>
                  );
                })}
              </select>
              {backups.length === 0 && (
                <p className="mt-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600">
                  {tr("No backups created for this shop yet — click Backup Now (AES-256) above to create your first snapshot.")}
                </p>
              )}
              {backups.length > 0 && restoreDateFilter && filteredRestoreBackups.length === 0 && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                  <span>
                    {`No backups on ${formatIstDate(`${restoreDateFilter}T00:00:00+05:30`)} — latest available: ${formatIstDate(backups[0].sort_ts_ms || backups[0].created_at)}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setRestoreDateFilter('');
                      setRestoreForm((prev) => ({ ...prev, backup_id: backups[0].id, cloud_file_id: '', cloud_file_name: '' }));
                      setRestorePreview(null);
                    }}
                    className="font-bold text-[#0F3D91] underline cursor-pointer"
                  >
                    {tr("Jump to latest")}
                  </button>
                </div>
              )}
              {restoreForm.cloud_file_id && (
                <p className="mt-1 text-[11px] font-semibold text-[#0F3D91]">
                  {tr('Restoring directly from Google Drive:')} <span className="font-mono">{restoreForm.cloud_file_name || restoreForm.cloud_file_id}</span>
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {tr("Or Upload Backup File (.enc / .json)")}
              </label>
              <label className="flex items-center justify-between gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-700 cursor-pointer hover:bg-slate-100">
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Upload className="w-3.5 h-3.5 text-[#0F3D91] shrink-0" />
                  {uploadedFile.name || tr("Choose .enc or .json backup file...")}
                </span>
                <input
                  type="file"
                  accept=".enc,.json"
                  onChange={handleUploadBackupFile}
                  className="hidden"
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-500">
                {tr("Tip: Select a .enc or .json file from your Downloads folder or VPS Vault / Drive backup export.")}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">{tr("Restore Mode")}</label>
              <select
                value={restoreForm.restore_mode}
                onChange={(e) => setRestoreForm({ ...restoreForm, restore_mode: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="SELECTIVE">{tr("Selective Module Restore")}</option>
                <option value="PITR">{tr("PITR / Full Snapshot Restore")}</option>
              </select>
            </div>
          </div>

          {restoreForm.restore_mode === 'SELECTIVE' && (
            <div className="flex flex-wrap gap-4">
              {['MASTERS', 'CUSTOMERS', 'SUPPLIERS', 'STOCK'].map((mod) => (
                <label key={mod} className="flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={restoreForm.modules.includes(mod)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...restoreForm.modules, mod]
                        : restoreForm.modules.filter((m) => m !== mod);
                      setRestoreForm({ ...restoreForm, modules: next });
                    }}
                  />
                  {mod}
                </label>
              ))}
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleRestorePreview}
              className="rounded-lg border border-[#0F3D91] px-4 py-2 text-xs font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
            >{tr("Preview Snapshot")}</button>
          </div>

          {restorePreview && (
            <form onSubmit={handleExecuteRestore} className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3 text-xs">
              <p className="font-bold text-slate-900">
                {tr("Snapshot Preview:")} {restorePreview.backup_file} ({restorePreview.restore_mode})
              </p>
              {restorePreview.diagnostic_only ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 space-y-1.5 text-blue-900">
                  <p className="font-semibold">{tr('Support / Diagnostic Inspect (Non-Table Payload)')}</p>
                  <p className="text-[11px] text-blue-800">
                    {tr('This .enc file decrypted cleanly, but does not contain restorable snapshot.tables (for example, a test/vault ping payload).')}
                  </p>
                  {restorePreview.diagnostic_info?.sha256 && (
                    <p className="font-mono text-[11px] break-all">SHA-256: {restorePreview.diagnostic_info.sha256}</p>
                  )}
                  {restorePreview.diagnostic_info?.top_level_keys?.length > 0 && (
                    <p className="text-[11px]">Keys: {restorePreview.diagnostic_info.top_level_keys.join(', ')}</p>
                  )}
                  {restorePreview.diagnostic_info?.payload_preview && (
                    <pre className="mt-1 max-h-28 overflow-auto rounded bg-white/80 p-2 font-mono text-[11px] text-slate-700 border border-blue-100">
                      {restorePreview.diagnostic_info.payload_preview}
                    </pre>
                  )}
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {Object.entries(restorePreview.table_counts || {}).map(([tbl, cnt]) => (
                      <div key={tbl} className="bg-white rounded border border-slate-200 p-2">
                        <span className="text-slate-500 block">{tbl}</span>
                        <span className="font-bold text-slate-900">{cnt}{' '}{tr("rows")}</span>
                      </div>
                    ))}
                  </div>
                  {restorePreview.diagnostic_info && (
                    <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-[11px] text-slate-600 space-y-1">
                      <p className="font-semibold text-slate-800">{tr('Support / Diagnostic Inspect')}</p>
                      {restorePreview.diagnostic_info.sha256 && (
                        <p className="font-mono break-all">SHA-256: {restorePreview.diagnostic_info.sha256}</p>
                      )}
                      {restorePreview.diagnostic_info.table_keys?.length > 0 && (
                        <p>Tables: {restorePreview.diagnostic_info.table_keys.join(', ')}</p>
                      )}
                    </div>
                  )}
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={supportBestEffort}
                      onChange={(e) => setSupportBestEffort(e.target.checked)}
                    />
                    {tr('Support Restore (Best-Effort / Empty-Table Guard)')}
                  </label>
                </>
              )}
              {restorePreview.is_cross_shop && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2 text-amber-900">
                  <p className="font-semibold">
                    {tr('Cross-Shop / Support Restore')}: {restorePreview.source_shop_name || 'Another Shop'} ({restorePreview.source_shop_code || restorePreview.source_shop_id})
                  </p>
                  <label className="flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={crossShopConfirmed}
                      onChange={(e) => setCrossShopConfirmed(e.target.checked)}
                    />
                    {tr('Confirm Cross-Shop / Support Restore into current shop')}
                  </label>
                </div>
              )}
              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={Boolean(restorePreview.diagnostic_only || (restorePreview.is_cross_shop && !crossShopConfirmed))}
                  className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >{tr("Execute Restore")}</button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* TAB 3: Monthly DR Testing */}
      {activeTab === 'dr' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">{tr("Monthly Disaster Recovery (DR) Verification")}</h3>
          <p className="text-xs text-slate-500">{tr("Decrypts the selected AES-256-GCM backup file and validates its SHA-256 checksum to guarantee zero silent corruption.")}</p>
          <div className="divide-y divide-slate-100">
            {backups.map((b) => (
              <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-mono font-bold text-slate-900">{b.file_name}</p>
                  <p className="text-slate-500">{tr("Status:")}{b.dr_test_status}{' '}
                    {b.dr_tested_at
                      ? tr('• Tested {{date}}', { date: new Date(b.dr_tested_at).toLocaleString() })
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleVerifyDr(b.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />{tr("Run DR Verification Test")}</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: Tamper-Proof Audit Logs */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ShieldCheck className="w-3.5 h-3.5" />{tr("Append-Only Enforced: UPDATE / DELETE Locked at PostgreSQL Trigger")}</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={auditFilter.module_name}
                onChange={(e) => setAuditFilter({ ...auditFilter, module_name: e.target.value })}
                placeholder={tr("Filter module...")}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={loadAll}
                className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
              >{tr("Filter")}</button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 border-b border-slate-200 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">{tr("Timestamp")}</th>
                  <th className="px-4 py-3">{tr("User")}</th>
                  <th className="px-4 py-3">{tr("Module & Action")}</th>
                  <th className="px-4 py-3">{tr("Payload / Diff")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((al) => (
                  <tr key={al.id}>
                    <td className="px-4 py-3 text-slate-600">
                      {new Date(al.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{al.actor_name}</td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-blue-50 px-2 py-0.5 font-semibold text-[#0F3D91]">
                        {al.module}
                      </span>{' '}
                      <span className="font-mono text-slate-700">{al.action_name}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 max-w-md truncate">
                      {JSON.stringify(al.diff_new || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'clean-data' && (
        <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-rose-600" />
                Clean Trial / Test Data (Owner-Only)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Select only the test categories you want to remove. A mandatory encrypted backup is created automatically before deletion.
              </p>
            </div>
            <button
              type="button"
              onClick={loadCleanCounts}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh Counts
            </button>
          </div>

          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
            <strong>Always Protected:</strong> Your Shop profile, Firms / GST settings, Owner &amp; Staff accounts, License, Financial Years, and Audit Logs are never deleted here.
          </div>

          {!linkedBackupEmail && loggedInEmail && (
            <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-900">
              <span>
                <strong>Tip:</strong> Link your login email ({loggedInEmail}) so pre-clean backups auto-sync when online (no OTP needed).
              </span>
              <button
                type="button"
                disabled={savingBackupEmail}
                onClick={() => handleSaveBackupEmail(loggedInEmail)}
                className="rounded-lg bg-[#0F3D91] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
              >
                Use My Login Email
              </button>
            </div>
          )}

          <div className="space-y-2.5">
            {CLEAN_CATEGORIES.map((cat) => {
              const checked = selectedCleanCats.includes(cat.id);
              const countVal = cleanCounts?.[cat.countKey] ?? 0;
              const depHint =
                cat.id === 'stock' && cleanDeps?.has_sales_linked_stock && !selectedCleanCats.includes('sales')
                  ? 'Requires selecting Sales Invoices (units linked to bills)'
                  : cat.id === 'customers' && cleanDeps?.has_sales && !selectedCleanCats.includes('sales')
                  ? 'Requires selecting Sales Invoices'
                  : cat.id === 'suppliers' && cleanDeps?.has_purchases && !selectedCleanCats.includes('purchases')
                  ? 'Requires selecting Purchases'
                  : cat.id === 'masters' &&
                    ((cleanDeps?.has_sales && !selectedCleanCats.includes('sales')) ||
                      (cleanDeps?.has_purchases && !selectedCleanCats.includes('purchases')) ||
                      (cleanDeps?.has_stock && !selectedCleanCats.includes('stock')))
                  ? 'Requires clearing Stock, Purchases & Sales Invoices first'
                  : '';
              return (
                <label
                  key={cat.id}
                  className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 cursor-pointer transition ${
                    checked ? 'border-rose-400 bg-rose-50/50' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCleanCat(cat.id)}
                      className="mt-0.5"
                    />
                    <div>
                      <p className="text-sm font-semibold text-slate-800">{cat.label}</p>
                      {depHint && <p className="text-[11px] text-amber-700 mt-0.5">{depHint}</p>}
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-700">
                    {countVal} records
                  </span>
                </label>
              );
            })}
          </div>

          {selectedCleanCats.includes('sales') && (
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={resetInvoiceSeq}
                onChange={(e) => setResetInvoiceSeq(e.target.checked)}
              />
              Reset invoice numbers to 0001 for the active Financial Year
            </label>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              disabled={selectedCleanCats.length === 0}
              onClick={() => setCleanModalOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Review &amp; Clean Selected ({selectedCleanCats.length})
            </button>
          </div>
        </div>
      )}

      {/* Double-Confirmation Modal for Clean Trial / Test Data */}
      {cleanModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleConfirmCleanData}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between">
              <h3 className="text-base font-bold text-rose-700 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" />
                Confirm Backup &amp; Clean Data
              </h3>
              <button
                type="button"
                onClick={() => setCleanModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <p className="font-semibold text-slate-800">
                Selected to delete: {selectedCleanCats.join(', ')}
              </p>
              <p className="text-emerald-700">
                Kept safe: Shop, Firms, Users, License, Financial Years &amp; Audit Logs. An encrypted backup will be saved first.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Owner Password *</label>
              <input
                type="password"
                required
                value={cleanPassword}
                onChange={(e) => setCleanPassword(e.target.value)}
                placeholder="Enter your Owner password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Type <code>CLEAN</code> to confirm *
              </label>
              <input
                type="text"
                required
                value={cleanConfirmText}
                onChange={(e) => setCleanConfirmText(e.target.value.toUpperCase())}
                placeholder="CLEAN"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono uppercase"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCleanModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cleaningBusy || !cleanPassword || cleanConfirmText.trim() !== 'CLEAN'}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                {cleaningBusy ? 'Backing up & Cleaning...' : 'Backup & Clean Selected Data'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Link Google Drive Modal (Local/Dev Mode when GOOGLE_CLIENT_ID is not set) */}
      {linkModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleLinkLocalSubmit}
            className="bg-white rounded-xl max-w-md w-full p-6 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">{tr("Link Google Drive Account")}</h3>
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">{tr("Enter your Gmail address to link your shop's Google Drive backup folder (")}<code>{tr("CyclePro_Backups_...")}</code>).
            </p>
            <input
              type="email"
              required
              value={linkEmail}
              onChange={(e) => setLinkEmail(e.target.value)}
              placeholder={tr("e.g. patilcycles@gmail.com")}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkModalOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
              >{tr("Cancel")}</button>
              <button
                type="submit"
                className="rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white cursor-pointer"
              >{tr("Connect Google Drive")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function SecurityBackupPage() {
  return (
    <AppShell>
      {() => <SecurityBackupContent />}
    </AppShell>
  );
}
