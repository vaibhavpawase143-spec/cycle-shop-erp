import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  CreditCard,
  IndianRupee,
  Landmark,
  Plus,
  Receipt,
  Search,
  Wallet,
} from 'lucide-react';
import AppShell from '../components/AppShell';
import { emitDataUpdated, useAutoRefresh } from '../utils/dataSync';
import apiClient from '../api/client';
import { formatINR, formatINRCompact, formatIndianDate } from '../utils/formatters';
import { useLanguage } from '../i18n/LanguageContext';
import PaymentEntryModal from '../components/ledger/PaymentEntryModal';
import PartyLedgerTab from '../components/ledger/PartyLedgerTab';
import CashBookDayBookTab from '../components/ledger/CashBookDayBookTab';
import ExpensesTab from '../components/ledger/ExpensesTab';
import AccountsTab from '../components/ledger/AccountsTab';

function LedgerContent({ activeShop }) {
  const [searchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'payments';

  const { locale, language } = useLanguage();
  const t = locale.ledger;
  const shopId = activeShop?.id || '';

  const [tab, setTab] = useState(initialTab);
  const [summary, setSummary] = useState({
    cash_in_hand: 0,
    bank_upi_balance: 0,
    total_customer_receivable: 0,
    total_supplier_payable: 0,
    today_expenses: 0,
    current_fy: '2026-27',
  });
  const [accounts, setAccounts] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [suppliers, setSuppliers] = useState([]);

  // Payments Register state
  const [payments, setPayments] = useState([]);
  const [payQ, setPayQ] = useState('');
  const [payTypeFilter, setPayTypeFilter] = useState('ALL');
  const [payFrom, setPayFrom] = useState('');
  const [payTo, setPayTo] = useState('');
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingPay, setLoadingPay] = useState(true);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payModalMode, setPayModalMode] = useState('RECEIPT');

  const loadCoreData = useCallback(async () => {
    if (!shopId) return;
    try {
      const [sumRes, accRes, custRes, supRes] = await Promise.all([
        apiClient.get('/ledger/summary'),
        apiClient.get('/ledger/accounts'),
        apiClient.get('/sales/customers-quick'),
        apiClient.get('/suppliers', { params: { limit: 100 } }),
      ]);
      setSummary(sumRes.data);
      setAccounts(accRes.data.accounts || []);
      setCustomers(custRes.data.customers || []);
      setSuppliers(supRes.data.suppliers || []);
    } catch (_err) {
      // ignore
    }
  }, [shopId]);

  const loadPayments = useCallback(
    async ({ append = false, cursor = null } = {}) => {
      if (!shopId) return;
      setLoadingPay(true);
      try {
        const { data } = await apiClient.get('/ledger/payments', {
          params: {
            q: payQ.trim() || undefined,
            paymentType: payTypeFilter !== 'ALL' ? payTypeFilter : undefined,
            from: payFrom || undefined,
            to: payTo || undefined,
            cursor: cursor || undefined,
            limit: 25,
          },
        });
        setPayments((prev) => (append ? [...prev, ...(data.payments || [])] : data.payments || []));
        setNextCursor(data.next_cursor || null);
        setHasMore(Boolean(data.has_more));
      } catch (_err) {
        if (!append) setPayments([]);
      } finally {
        setLoadingPay(false);
      }
    },
    [shopId, payQ, payTypeFilter, payFrom, payTo]
  );

  useEffect(() => {
    loadCoreData();
  }, [loadCoreData]);

  useEffect(() => {
    if (searchParams.get('receive') === '1') {
      setPayModalMode('RECEIPT');
      setPayModalOpen(true);
    }
  }, [searchParams]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadPayments({ append: false, cursor: null });
    }, 180);
    return () => clearTimeout(timer);
  }, [loadPayments]);

  function refreshAll() {
    loadCoreData();
    loadPayments({ append: false, cursor: null });
    emitDataUpdated('suppliers');
  }

  useAutoRefresh(
    ['sales', 'purchases', 'suppliers'],
    () => {
      loadCoreData();
      loadPayments({ append: false, cursor: null });
    },
    { enabled: Boolean(shopId) }
  );

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0F3D91]/10 text-[#0F3D91] flex items-center justify-center">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-900">{t.title}</h2>
            <p className="text-xs text-slate-500">{t.subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setPayModalMode('RECEIPT');
              setPayModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F3D91] px-4 py-1.5 font-semibold text-white hover:bg-[#0c3176] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {t.newPayment.replace('+ ', '')}
          </button>
        </div>
      </div>

      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.summary.cashInHand}</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(summary.cash_in_hand)}</p>
          <p className="text-[11px] text-slate-500">{formatINR(summary.cash_in_hand)}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.summary.bankUpi}</span>
            <Landmark className="w-4 h-4 text-[#0F3D91]" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(summary.bank_upi_balance)}</p>
          <p className="text-[11px] text-slate-500">{formatINR(summary.bank_upi_balance)}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.summary.receivable}</span>
            <IndianRupee className="w-4 h-4 text-sky-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(summary.total_customer_receivable)}</p>
          <p className="text-[11px] text-slate-500">{language === 'mr' ? 'ग्राहकाला उधारी बाकी' : 'Customer Due'}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.summary.payable}</span>
            <CreditCard className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(summary.total_supplier_payable)}</p>
          <p className="text-[11px] text-slate-500">{language === 'mr' ? 'पुरवठादाराला क्रेडिट बाकी' : 'Vendor credit due'}</p>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>{t.summary.todayExpenses}</span>
            <Receipt className="w-4 h-4 text-red-500" />
          </div>
          <p className="text-xl font-bold text-slate-900">{formatINRCompact(summary.today_expenses)}</p>
          <p className="text-[11px] text-slate-500">FY {summary.current_fy}</p>
        </div>
      </div>

      {/* Payment Mode Collection Summary Bar */}
      <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs">
        <span className="font-bold text-slate-700 uppercase tracking-wide">
          {language === 'mr' ? 'देयक माध्यम जमा सारांश' : 'Payment Mode Collection Summary'}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span>{language === 'mr' ? 'रोख:' : 'Cash:'} <strong className="text-emerald-700">{formatINR(summary.cash_collected || 0)}</strong></span>
          <span>UPI: <strong className="text-sky-700">{formatINR(summary.upi_collected || 0)}</strong></span>
          <span>{language === 'mr' ? 'कार्ड:' : 'Card:'} <strong className="text-indigo-700">{formatINR(summary.card_collected || 0)}</strong></span>
          <span>{language === 'mr' ? 'बँक:' : 'Bank:'} <strong className="text-slate-800">{formatINR(summary.bank_collected || 0)}</strong></span>
          <span className="border-l border-slate-200 pl-3">
            {language === 'mr' ? 'एकूण जमा:' : 'Total Collected:'} <strong className="text-[#0F3D91]">{formatINR(summary.total_collected || 0)}</strong>
          </span>
        </div>
      </div>

      {/* 5 Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2 text-xs">
        {[
          { id: 'payments', label: t.tabs.payments },
          { id: 'party', label: t.tabs.partyLedger },
          { id: 'books', label: t.tabs.cashDayBook },
          { id: 'expenses', label: t.tabs.expenses },
          { id: 'accounts', label: t.tabs.accounts },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-lg px-3.5 py-2 font-semibold transition cursor-pointer ${
              tab === item.id
                ? 'bg-[#0F3D91] text-white'
                : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Tab 1: Payments Register */}
      {tab === 'payments' && (
        <div className="space-y-4 text-xs">
          <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-4 relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={payQ}
                onChange={(e) => setPayQ(e.target.value)}
                placeholder={language === 'mr' ? 'व्हाउचर क्रमांक, UTR/Ref, ग्राहक किंवा पुरवठादार शोधा...' : 'Search Voucher #, UTR/Ref, Customer or Supplier...'}
                className="w-full rounded-lg border border-slate-300 pl-8 pr-3 py-2"
              />
            </div>
            <div className="md:col-span-4">
              <select
                value={payTypeFilter}
                onChange={(e) => setPayTypeFilter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2"
              >
                <option value="ALL">{language === 'mr' ? 'सर्व प्रकार' : 'All Types'}</option>
                <option value="RECEIPT">{language === 'mr' ? 'ग्राहक पावत्या' : 'Customer Receipts'}</option>
                <option value="PAYMENT">{language === 'mr' ? 'पुरवठादार देयके' : 'Supplier Payments'}</option>
                <option value="ADVANCE">{language === 'mr' ? 'ग्राहक आगाऊ' : 'Customer Advance'}</option>
                <option value="CONTRA">{language === 'mr' ? 'आंतर-खाते हस्तांतरण' : 'Contra Transfers'}</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <input type="date" value={payFrom} onChange={(e) => setPayFrom(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
            </div>
            <div className="md:col-span-2">
              <input type="date" value={payTo} onChange={(e) => setPayTo(e.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2" />
            </div>
            {(payQ || payTypeFilter !== 'ALL' || payFrom || payTo) && (
              <div className="md:col-span-12 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setPayQ('');
                    setPayTypeFilter('ALL');
                    setPayFrom('');
                    setPayTo('');
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Clear Filter
                </button>
              </div>
            )}
          </div>

          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            {loadingPay && payments.length === 0 ? (
              <p className="p-10 text-center text-slate-500">{language === 'mr' ? 'देयक नोंदवही लोड होत आहे...' : 'Loading payments register...'}</p>
            ) : payments.length === 0 ? (
              <p className="p-10 text-center text-slate-400">{language === 'mr' ? 'अजून देयके किंवा पावत्या नोंदवलेल्या नाहीत.' : 'No payments or receipts recorded yet.'}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                    <tr>
                      <th className="py-3 px-4">{language === 'mr' ? 'व्हाउचर क्रमांक आणि तारीख' : 'Voucher # & Date'}</th>
                      <th className="py-3 px-4">{language === 'mr' ? 'प्रकार' : 'Type'}</th>
                      <th className="py-3 px-4">{language === 'mr' ? 'पक्ष' : 'Party'}</th>
                      <th className="py-3 px-4">{language === 'mr' ? 'खाते आणि माध्यम' : 'Account & Mode'}</th>
                      <th className="py-3 px-4">{language === 'mr' ? 'संदर्भ / टीप' : 'Ref / Remarks'}</th>
                      <th className="py-3 px-4 text-right">{language === 'mr' ? 'रक्कम' : 'Amount'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payments.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <p className="font-mono font-bold text-[#0F3D91]">{p.payment_no}</p>
                          <p className="text-[11px] text-slate-500">{formatIndianDate(p.payment_date)}</p>
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              p.payment_type === 'RECEIPT' || p.payment_type === 'ADVANCE'
                                ? 'bg-emerald-50 text-emerald-700'
                                : p.payment_type === 'CONTRA'
                                ? 'bg-purple-50 text-purple-700'
                                : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {p.payment_type}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {p.payment_type === 'CONTRA'
                            ? `${p.account_name} → ${p.to_account_name || ''}`
                            : p.party_name}
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium">{p.account_name}</p>
                          <p className="text-[11px] text-slate-500">{p.payment_mode}</p>
                        </td>
                        <td className="py-3 px-4 text-slate-600">
                          {p.transaction_ref_no && <p className="font-mono text-[11px]">Ref: {p.transaction_ref_no}</p>}
                          <p>{p.remarks || '—'}</p>
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900">
                          {formatINR(p.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {hasMore && (
              <div className="p-3 border-t border-slate-100 flex justify-center">
                <button
                  type="button"
                  onClick={() => loadPayments({ append: true, cursor: nextCursor })}
                  className="rounded-lg border border-slate-300 px-4 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  {language === 'mr' ? 'अधिक लोड करा' : 'Load More'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'party' && (
        <PartyLedgerTab customers={customers} suppliers={suppliers} currentFy={summary.current_fy} />
      )}

      {tab === 'books' && <CashBookDayBookTab accounts={accounts} />}

      {tab === 'expenses' && <ExpensesTab accounts={accounts} onChanged={refreshAll} />}

      {tab === 'accounts' && (
        <AccountsTab
          accounts={accounts}
          onChanged={refreshAll}
          onOpenContra={() => {
            setPayModalMode('CONTRA');
            setPayModalOpen(true);
          }}
        />
      )}

      <PaymentEntryModal
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        onSaved={refreshAll}
        initialMode={payModalMode}
        initialPartyId={searchParams.get('customerId') || ''}
        accounts={accounts}
        customers={customers}
        suppliers={suppliers}
      />
    </div>
  );
}

export default function LedgerPage() {
  return (
    <AppShell>
      {({ activeShop }) => <LedgerContent activeShop={activeShop} />}
    </AppShell>
  );
}
