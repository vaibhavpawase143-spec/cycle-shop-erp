import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Building2,
  Camera,
  CheckCircle2,
  KeyRound,
  Lock,
  Save,
  Settings,
  ShieldCheck,
  Trash2,
  User,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import apiClient from '../api/client';
import { useLanguage } from '../i18n/LanguageContext';

const API_ORIGIN = (apiClient.defaults.baseURL || 'http://localhost:5000/api').replace(/\/api\/?$/, '');
const MAX_BYTES = 2 * 1024 * 1024;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const STRINGS = {
  en: {
    title: 'My Profile',
    subtitle: 'Manage your personal details, profile photo, and account password',
    photoTitle: 'Profile Photo',
    photoHint: 'JPG, PNG, or WEBP up to 2 MB',
    uploadPhoto: 'Upload / Change Photo',
    removePhoto: 'Remove Photo',
    personalInfo: 'Personal Information',
    nameLabel: 'Full Name *',
    emailLabel: 'Email Address',
    mobileLabel: 'Mobile Number',
    roleLabel: 'Role / Designation',
    lastLogin: 'Last Login',
    saveProfile: 'Save Profile',
    saving: 'Saving...',
    shopLicenseCard: 'Linked Shop & License Summary',
    shopName: 'Shop Name',
    shopCode: 'Shop Code',
    regType: 'Account Type',
    licensePlan: 'License Plan',
    licenseStatus: 'License Status',
    expiryDate: 'Expires On',
    gstin: 'GSTIN',
    location: 'Location',
    activeFirms: 'Active Billing Firms',
    manageLicense: 'Manage License',
    shopSettings: 'Shop Settings',
    assignedShop: 'Assigned Shop & Employment',
    permissionsTitle: 'Granted Permissions & Current-Month Attendance',
    grantedPerms: 'Granted Module Permissions',
    presentDays: 'Present Days',
    absentDays: 'Absent Days',
    halfDays: 'Half Days',
    leaveDays: 'Leave Days',
    changePasswordTitle: 'Change Password',
    currentPass: 'Current Password *',
    newPass: 'New Password (min 6 chars) *',
    confirmPass: 'Confirm New Password *',
    updatePassword: 'Update Password',
    ownerBadge: 'Shop Owner',
    staffBadge: 'Staff / Operator',
    invalidType: 'Only JPG, PNG, and WEBP image files are allowed.',
    tooLarge: 'Profile photo must be 2 MB or smaller.',
    passMismatch: 'New password and confirmation do not match.',
  },
  mr: {
    title: 'माझी प्रोफाइल',
    subtitle: 'तुमची वैयक्तिक माहिती, प्रोफाइल फोटो आणि पासवर्ड व्यवस्थापित करा',
    photoTitle: 'प्रोफाइल फोटो',
    photoHint: 'JPG, PNG किंवा WEBP (कमाल 2 MB)',
    uploadPhoto: 'फोटो अपलोड / बदला',
    removePhoto: 'फोटो काढा',
    personalInfo: 'वैयक्तिक माहिती',
    nameLabel: 'पूर्ण नाव *',
    emailLabel: 'ईमेल पत्ता',
    mobileLabel: 'मोबाईल नंबर',
    roleLabel: 'पद / भूमिका',
    lastLogin: 'शेवटचे लॉगिन',
    saveProfile: 'प्रोफाइल जतन करा',
    saving: 'जतन होत आहे...',
    shopLicenseCard: 'संलग्न दुकान व परवाना सारांश',
    shopName: 'दुकानाचे नाव',
    shopCode: 'दुकान कोड',
    regType: 'खाते प्रकार',
    licensePlan: 'परवाना योजना',
    licenseStatus: 'परवाना स्थिती',
    expiryDate: 'कालबाह्य तारीख',
    gstin: 'GSTIN',
    location: 'ठिकाण',
    activeFirms: 'सक्रिय बिलिंग फर्म',
    manageLicense: 'परवाना व्यवस्थापित करा',
    shopSettings: 'दुकान सेटिंग्ज',
    assignedShop: 'नेमलेले दुकान व नोकरी माहिती',
    permissionsTitle: 'दिलेल्या परवानग्या व चालू महिन्याची हजेरी',
    grantedPerms: 'मंजूर मॉड्यूल परवानग्या',
    presentDays: 'उपस्थित दिवस',
    absentDays: 'गैरहजर दिवस',
    halfDays: 'अर्धा दिवस',
    leaveDays: 'रजा दिवस',
    changePasswordTitle: 'पासवर्ड बदला',
    currentPass: 'सध्याचा पासवर्ड *',
    newPass: 'नवीन पासवर्ड (किमान ६ अक्षरे) *',
    confirmPass: 'नवीन पासवर्डची खात्री करा *',
    updatePassword: 'पासवर्ड अद्ययावत करा',
    ownerBadge: 'दुकान मालक',
    staffBadge: 'कर्मचारी / ऑपरेटर',
    invalidType: 'फक्त JPG, PNG किंवा WEBP फोटो फाइल्स अनुमत आहेत.',
    tooLarge: 'प्रोफाइल फोटो २ MB पेक्षा कमी असावा.',
    passMismatch: 'नवीन पासवर्ड आणि पुष्टी पासवर्ड जुळत नाहीत.',
  },
};

function resolvePhotoUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  return `${API_ORIGIN}${url}`;
}

function getInitials(name) {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function ProfileContent() {
  const { language } = useLanguage();
  const t = STRINGS[language] || STRINGS.en;
  const fileInputRef = useRef(null);

  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const [form, setForm] = useState({ name: '', email: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const [passForm, setPassForm] = useState({
    current_password: '',
    new_password: '',
    confirm_password: '',
  });
  const [changingPass, setChangingPass] = useState(false);

  async function loadProfile() {
    setLoading(true);
    try {
      const { data } = await apiClient.get('/profile');
      setProfile(data.profile);
      setForm({
        name: data.profile?.name || '',
        email: data.profile?.email || '',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to load profile' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadProfile();
  }, []);

  async function handleSaveProfile(e) {
    e.preventDefault();
    setSavingProfile(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.patch('/profile', {
        name: form.name.trim(),
        email: form.email.trim(),
      });
      await loadProfile();
      window.dispatchEvent(new Event('cyclepro:profile-updated'));
      setFeedback({ type: 'success', text: 'Profile updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to update profile' });
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePhotoSelected(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setFeedback({ type: '', text: '' });

    if (!ALLOWED_TYPES.includes(file.type)) {
      setFeedback({ type: 'error', text: t.invalidType });
      return;
    }
    if (file.size > MAX_BYTES) {
      setFeedback({ type: 'error', text: t.tooLarge });
      return;
    }

    const fd = new FormData();
    fd.append('photo', file);
    setUploadingPhoto(true);
    try {
      const { data } = await apiClient.post('/profile/photo', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setProfile((prev) => (prev ? { ...prev, profile_photo_url: data.profile_photo_url } : prev));
      window.dispatchEvent(new Event('cyclepro:profile-updated'));
      setFeedback({ type: 'success', text: 'Profile photo updated.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to upload photo' });
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleRemovePhoto() {
    setUploadingPhoto(true);
    setFeedback({ type: '', text: '' });
    try {
      await apiClient.delete('/profile/photo');
      setProfile((prev) => (prev ? { ...prev, profile_photo_url: null } : prev));
      window.dispatchEvent(new Event('cyclepro:profile-updated'));
      setFeedback({ type: 'success', text: 'Profile photo removed.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to remove photo' });
    } finally {
      setUploadingPhoto(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    if (passForm.new_password !== passForm.confirm_password) {
      setFeedback({ type: 'error', text: t.passMismatch });
      return;
    }
    setChangingPass(true);
    try {
      await apiClient.post('/profile/change-password', {
        current_password: passForm.current_password,
        new_password: passForm.new_password,
      });
      setPassForm({ current_password: '', new_password: '', confirm_password: '' });
      setFeedback({ type: 'success', text: 'Password updated successfully.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Failed to change password' });
    } finally {
      setChangingPass(false);
    }
  }

  if (loading) {
    return <div className="p-6 text-sm text-slate-500">Loading profile...</div>;
  }

  const isOwner = profile?.role === 'SHOP_OWNER';
  const photoSrc = resolvePhotoUrl(profile?.profile_photo_url);

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">{t.title}</h2>
        <p className="text-sm text-slate-500">{t.subtitle}</p>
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

      {/* Profile Photo Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {photoSrc ? (
            <img
              src={photoSrc}
              alt={profile?.name || 'Profile'}
              className="w-20 h-20 rounded-full object-cover border-2 border-[#0F3D91]/30"
            />
          ) : (
            <div className="w-20 h-20 rounded-full bg-[#0F3D91] text-white flex items-center justify-center text-xl font-bold">
              {getInitials(profile?.name)}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-bold text-slate-900">{profile?.name}</h3>
              <span className="rounded-full bg-blue-50 border border-blue-200 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F3D91]">
                {isOwner ? t.ownerBadge : profile?.designation || t.staffBadge}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">{t.photoTitle} &bull; {t.photoHint}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoSelected}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploadingPhoto}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
          >
            <Camera className="w-4 h-4" />
            {uploadingPhoto ? 'Uploading...' : t.uploadPhoto}
          </button>
          {profile?.profile_photo_url && (
            <button
              type="button"
              disabled={uploadingPhoto}
              onClick={handleRemovePhoto}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              {t.removePhoto}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Editable Personal Info */}
        <form onSubmit={handleSaveProfile} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <User className="w-4 h-4 text-[#0F3D91]" />
            {t.personalInfo}
          </h3>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t.nameLabel}</label>
            <input
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t.emailLabel}</label>
            <input
              type="email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="owner@cyclepro.in"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-slate-500">{t.mobileLabel}</p>
              <p className="font-semibold text-slate-900 mt-0.5">{profile?.mobile || '—'}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5">
              <p className="text-slate-500">{t.lastLogin}</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {profile?.last_login_at ? new Date(profile.last_login_at).toLocaleString() : 'Active Session'}
              </p>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0c3176] disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {savingProfile ? t.saving : t.saveProfile}
            </button>
          </div>
        </form>

        {/* Change Password Card */}
        <form onSubmit={handleChangePassword} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
            <Lock className="w-4 h-4 text-[#0F3D91]" />
            {t.changePasswordTitle}
          </h3>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t.currentPass}</label>
            <input
              type="password"
              required
              value={passForm.current_password}
              onChange={(e) => setPassForm({ ...passForm, current_password: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t.newPass}</label>
            <input
              type="password"
              required
              minLength={6}
              value={passForm.new_password}
              onChange={(e) => setPassForm({ ...passForm, new_password: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t.confirmPass}</label>
            <input
              type="password"
              required
              minLength={6}
              value={passForm.confirm_password}
              onChange={(e) => setPassForm({ ...passForm, confirm_password: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={changingPass}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              {changingPass ? t.saving : t.updatePassword}
            </button>
          </div>
        </form>
      </div>

      {/* Role-Specific Section */}
      {isOwner ? (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#0F3D91]" />
              {t.shopLicenseCard}
            </h3>
            <div className="flex gap-2">
              <Link
                to="/license"
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {t.manageLicense}
              </Link>
              <Link
                to="/settings"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Settings className="w-3.5 h-3.5" />
                {t.shopSettings}
              </Link>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.shopName}</p>
              <p className="font-bold text-slate-900 mt-0.5">{profile?.shop?.name || '—'}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.shopCode}</p>
              <p className="font-mono font-bold text-[#0F3D91] mt-0.5">{profile?.shop?.code || '—'}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.regType}</p>
              <p className="font-bold text-slate-900 mt-0.5">{profile?.shop?.registration_type || 'REGISTERED'}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.licensePlan} / {t.licenseStatus}</p>
              <p className="font-bold text-emerald-700 mt-0.5">
                {profile?.shop?.license_plan} ({profile?.shop?.license_status})
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.expiryDate}</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {profile?.shop?.license_expires_at
                  ? new Date(profile.shop.license_expires_at).toLocaleDateString()
                  : '—'}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.gstin}</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">{profile?.shop?.gstin || 'Non-GST'}</p>
            </div>
            <div className="col-span-2 rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-slate-500">{t.location}</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {[profile?.shop?.address, profile?.shop?.city, profile?.shop?.state].filter(Boolean).join(', ') || '—'}
              </p>
            </div>
          </div>

          {Array.isArray(profile?.firms) && profile.firms.length > 0 && (
            <div>
              <p className="text-xs font-semibold text-slate-700 mb-2">{t.activeFirms}</p>
              <div className="flex flex-wrap gap-2">
                {profile.firms.map((f) => (
                  <span
                    key={f.id}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800"
                  >
                    {f.firm_name} {f.gstin ? `(${f.gstin})` : ''}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
              <Building2 className="w-4 h-4 text-[#0F3D91]" />
              {t.assignedShop}
            </h3>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <p className="text-slate-500">{t.shopName}</p>
                <p className="font-bold text-slate-900 mt-0.5">{profile?.shop?.name || '—'}</p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <p className="text-slate-500">{t.shopCode}</p>
                <p className="font-mono font-bold text-[#0F3D91] mt-0.5">{profile?.shop?.code || '—'}</p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <p className="text-slate-500">{t.roleLabel}</p>
                <p className="font-semibold text-slate-900 mt-0.5">{profile?.designation || profile?.role}</p>
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
                <p className="text-slate-500">{t.location}</p>
                <p className="font-semibold text-slate-900 mt-0.5">{profile?.shop?.city || '—'}</p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2 border-b border-slate-100 pb-2.5">
              <ShieldCheck className="w-4 h-4 text-[#0F3D91]" />
              {t.permissionsTitle}
            </h3>
            <div>
              <p className="text-xs font-semibold text-slate-600 mb-1.5">{t.grantedPerms}</p>
              <div className="flex flex-wrap gap-1.5">
                {(profile?.granted_permissions || []).length > 0 ? (
                  profile.granted_permissions.map((perm, idx) => (
                    <span
                      key={idx}
                      className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700"
                    >
                      {perm}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">Standard Operator Access</span>
                )}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 pt-2 text-center text-xs">
              <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2">
                <p className="text-[11px] text-emerald-700">{t.presentDays}</p>
                <p className="text-base font-bold text-emerald-800">{profile?.attendance_summary?.present_days ?? 0}</p>
              </div>
              <div className="rounded-lg bg-red-50 border border-red-200 p-2">
                <p className="text-[11px] text-red-700">{t.absentDays}</p>
                <p className="text-base font-bold text-red-800">{profile?.attendance_summary?.absent_days ?? 0}</p>
              </div>
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-2">
                <p className="text-[11px] text-amber-700">{t.halfDays}</p>
                <p className="text-base font-bold text-amber-800">{profile?.attendance_summary?.half_days ?? 0}</p>
              </div>
              <div className="rounded-lg bg-blue-50 border border-blue-200 p-2">
                <p className="text-[11px] text-blue-700">{t.leaveDays}</p>
                <p className="text-base font-bold text-blue-800">{profile?.attendance_summary?.leave_days ?? 0}</p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ProfilePage() {
  return (
    <AppShell>
      <ProfileContent />
    </AppShell>
  );
}
