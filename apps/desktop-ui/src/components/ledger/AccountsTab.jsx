import { useState } from 'react';
import { ArrowLeftRight, Landmark, Plus, QrCode, Wallet, X } from 'lucide-react';
import apiClient from '../../api/client';
import { useLanguage } from '../../i18n/LanguageContext';
import { formatINR } from '../../utils/formatters';

export default function AccountsTab({ accounts = [], onChanged, onOpenContra }) {
  const { language } = useLanguage();
  const mr = language === 'mr';
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    account_name: '',
    account_type: 'BANK',
    bank_name: '',
    account_no: '',
    ifsc_code: '',
    upi_id: '',
    opening_balance: 0,
    is_default: false,
  });
  const [saving, setSaving] = useState(false);

  async function handleCreateAccount(e) {
    e.preventDefault();
    setSaving(true);
    try {
      await apiClient.post('/ledger/accounts', {
        ...form,
        opening_balance: Number(form.opening_balance) || 0,
      });
      setModalOpen(false);
      setForm({
        account_name: '',
        account_type: 'BANK',
        bank_name: '',
        account_no: '',
        ifsc_code: '',
        upi_id: '',
        opening_balance: 0,
        is_default: false,
      });
      onChanged?.();
    } catch (err) {
      alert(err.response?.data?.error || (mr ? 'खाते जोडता आले नाही' : 'Failed to add account'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4 text-xs">
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900">{mr ? 'रोख, बँक आणि UPI खाती' : 'Cash, Bank & UPI Accounts'}</h3>
          <p className="text-slate-500">{mr ? 'शोरूम रोखपेटी, चालू खाती आणि UPI QR रिसीव्हर व्यवस्थापित करा' : 'Manage showroom cash drawers, current accounts & UPI QR receivers'}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onOpenContra}
            className="inline-flex items-center gap-1 rounded-lg border border-[#0F3D91] px-3 py-1.5 font-semibold text-[#0F3D91] hover:bg-blue-50 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" /> Contra Transfer
          </button>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0F3D91] px-3.5 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Add Account
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {accounts.map((acc) => {
          const Icon = acc.account_type === 'UPI' ? QrCode : acc.account_type === 'BANK' ? Landmark : Wallet;
          return (
            <div key={acc.id} className="bg-white rounded-xl border border-slate-200 p-4 space-y-2.5">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#0F3D91] flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-900">{acc.display_name || acc.name}</p>
                    <p className="text-[11px] text-slate-500">{acc.account_type}</p>
                  </div>
                </div>
                {acc.is_default && (
                  <span className="rounded bg-blue-50 text-[#0F3D91] px-2 py-0.5 text-[10px] font-bold">
                    Default
                  </span>
                )}
              </div>

              <div className="pt-1">
                <p className="text-[11px] text-slate-500">{mr ? 'सध्याची शिल्लक' : 'Current Balance'}</p>
                <p className="text-xl font-extrabold text-slate-900">{formatINR(acc.current_balance)}</p>
                <p className="text-[11px] text-slate-400">Opening: {formatINR(acc.opening_balance)}</p>
              </div>

              {(acc.bank_name || acc.upi_id) && (
                <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5">
                  {acc.bank_name && <p>{acc.bank_name} &bull; A/c: {acc.account_no || '—'}</p>}
                  {acc.ifsc_code && <p className="font-mono">IFSC: {acc.ifsc_code}</p>}
                  {acc.upi_id && <p className="font-mono">UPI: {acc.upi_id}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4" onClick={() => setModalOpen(false)}>
          <form
            onSubmit={handleCreateAccount}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h4 className="text-sm font-bold text-slate-900">{mr ? 'रोख / बँक / UPI खाते जोडा' : 'Add Cash / Bank / UPI Account'}</h4>
              <button type="button" onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-700 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">{mr ? 'खात्याचे नाव *' : 'Account Name *'}</label>
              <input
                required
                value={form.account_name}
                onChange={(e) => setForm({ ...form, account_name: e.target.value })}
                placeholder={mr ? 'उदा. SBI चालू खाते' : 'e.g. SBI Current Account'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{mr ? 'खात्याचा प्रकार' : 'Account Type'}</label>
                <select
                  value={form.account_type}
                  onChange={(e) => setForm({ ...form, account_type: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2"
                >
                  <option value="CASH">CASH</option>
                  <option value="BANK">BANK</option>
                  <option value="UPI">UPI</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">{mr ? 'प्रारंभिक शिल्लक (₹)' : 'Opening Balance (₹)'}</label>
                <input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  value={form.opening_balance}
                  onChange={(e) => setForm({ ...form, opening_balance: e.target.value.replace(/^0+(?=\d)/, '') })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            {form.account_type === 'BANK' && (
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={form.bank_name}
                  onChange={(e) => setForm({ ...form, bank_name: e.target.value })}
                  placeholder={mr ? 'बँकेचे नाव' : 'Bank Name'}
                  className="col-span-2 rounded-lg border border-slate-300 px-3 py-2"
                />
                <input
                  value={form.account_no}
                  onChange={(e) => setForm({ ...form, account_no: e.target.value })}
                  placeholder={mr ? 'खाते क्रमांक' : 'Account No.'}
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
                <input
                  value={form.ifsc_code}
                  onChange={(e) => setForm({ ...form, ifsc_code: e.target.value.toUpperCase() })}
                  placeholder={mr ? 'IFSC क्रमांक' : 'IFSC Code'}
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono uppercase"
                />
              </div>
            )}

            {form.account_type === 'UPI' && (
              <input
                value={form.upi_id}
                onChange={(e) => setForm({ ...form, upi_id: e.target.value })}
                placeholder={mr ? 'UPI ID (उदा. shop@okicici)' : 'UPI ID (e.g. shop@okicici)'}
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            )}

            <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={form.is_default}
                onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
              />
              Set as default account
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-slate-300 px-3.5 py-1.5 font-semibold cursor-pointer">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white cursor-pointer">
                {saving ? 'Saving...' : 'Create Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
