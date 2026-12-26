import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export const INDIAN_BANKS = [
  'State Bank of India (SBI)',
  'HDFC Bank',
  'ICICI Bank',
  'Axis Bank',
  'Kotak Mahindra Bank',
  'Bank of Baroda',
  'Punjab National Bank (PNB)',
  'Union Bank of India',
  'Canara Bank',
  'Bank of India',
  'IDBI Bank',
  'Yes Bank',
  'IndusInd Bank',
  'Federal Bank',
  'Central Bank of India',
  'Indian Bank',
  'UCO Bank',
  'Bank of Maharashtra',
  'Maharashtra Gramin Bank',
  'IDFC FIRST Bank',
  'RBL Bank',
  'South Indian Bank',
  'Cooperative / Other',
];

export default function SearchableBankSelect({
  value = '',
  onChange,
  placeholder = 'Select or type Bank Name',
  className = '',
  disabled = false,
  required = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return INDIAN_BANKS;
    return INDIAN_BANKS.filter((b) => b.toLowerCase().includes(q));
  }, [query]);

  const showCustomOption =
    query.trim().length > 0 &&
    !INDIAN_BANKS.some((b) => b.toLowerCase() === query.trim().toLowerCase());

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setQuery('');
          setOpen((v) => !v);
        }}
        className="w-full flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-left text-xs text-slate-900 focus:border-[#0F3D91] focus:outline-none disabled:opacity-50 cursor-pointer"
      >
        <span className={value ? 'truncate' : 'truncate text-slate-400'}>
          {value || placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && !required && !disabled && (
            <X
              className="w-3.5 h-3.5 text-slate-400 hover:text-slate-700"
              onClick={(e) => {
                e.stopPropagation();
                onChange?.('');
              }}
            />
          )}
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </span>
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1 rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
          <div className="p-1.5 border-b border-slate-100 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 ml-1 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const pick = filtered[0] || query.trim();
                  if (pick) {
                    onChange?.(pick);
                    setOpen(false);
                  }
                }
              }}
              placeholder="Search or enter custom bank..."
              className="w-full text-xs px-1 py-1 focus:outline-none"
            />
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-50">
            {filtered.map((bank) => (
              <button
                key={bank}
                type="button"
                onClick={() => {
                  onChange?.(bank);
                  setOpen(false);
                }}
                className={`w-full text-left px-3 py-1.5 text-xs hover:bg-blue-50 cursor-pointer ${
                  value === bank ? 'bg-blue-50 font-semibold text-[#0F3D91]' : 'text-slate-700'
                }`}
              >
                {bank}
              </button>
            ))}
            {showCustomOption && (
              <button
                type="button"
                onClick={() => {
                  onChange?.(query.trim());
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 text-xs text-[#0F3D91] font-semibold bg-blue-50/40 hover:bg-blue-50 cursor-pointer"
              >
                Use custom: "{query.trim()}"
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
