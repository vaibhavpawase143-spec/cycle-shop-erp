import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export const INDIAN_STATES_WITH_CODES = [
  { code: '01', name: 'Jammu and Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra and Nagar Haveli and Daman and Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '28', name: 'Andhra Pradesh (Old)' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export default function SearchableStateSelect({
  value = '',
  onChange,
  placeholder = 'Select State (e.g. 27 - Maharashtra)',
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

  const selectedEntry = useMemo(() => {
    const clean = String(value || '').trim().toLowerCase();
    if (!clean) return null;
    return INDIAN_STATES_WITH_CODES.find(
      (s) => s.name.toLowerCase() === clean || s.code === clean || `${s.code} - ${s.name}`.toLowerCase() === clean
    ) || null;
  }, [value]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return INDIAN_STATES_WITH_CODES;
    return INDIAN_STATES_WITH_CODES.filter(
      (s) => s.name.toLowerCase().includes(q) || s.code.includes(q)
    );
  }, [query]);

  const displayValue = selectedEntry ? `${selectedEntry.code} - ${selectedEntry.name}` : value || '';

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
        <span className={displayValue ? 'truncate' : 'truncate text-slate-400'}>
          {displayValue || placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0">
          {value && !required && !disabled && (
            <X
              className="w-3.5 h-3.5 text-slate-400 hover:text-slate-700"
              onClick={(e) => {
                e.stopPropagation();
                onChange?.('', '');
              }}
            />
          )}
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </span>
      </button>

      {required && (
        <input
          tabIndex={-1}
          value={value || ''}
          onChange={() => {}}
          required
          className="sr-only"
          aria-hidden="true"
        />
      )}

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1 rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
          <div className="p-1.5 border-b border-slate-100 flex items-center gap-1.5">
            <Search className="w-3.5 h-3.5 text-slate-400 ml-1 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search state or GST code..."
              className="w-full text-xs px-1 py-1 focus:outline-none"
            />
          </div>
          <div className="max-h-52 overflow-y-auto divide-y divide-slate-50">
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs text-slate-400">No matching state</div>
            ) : (
              filtered.map((s) => (
                <button
                  key={s.code}
                  type="button"
                  onClick={() => {
                    onChange?.(s.name, s.code);
                    setOpen(false);
                  }}
                  className={`w-full text-left px-3 py-1.5 text-xs flex items-center justify-between hover:bg-blue-50 cursor-pointer ${
                    selectedEntry?.code === s.code ? 'bg-blue-50 font-semibold text-[#0F3D91]' : 'text-slate-700'
                  }`}
                >
                  <span>{s.code} - {s.name}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
