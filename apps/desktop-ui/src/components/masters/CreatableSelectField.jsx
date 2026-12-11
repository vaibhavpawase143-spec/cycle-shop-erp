import { useState } from 'react';
import { Plus, RotateCcw } from 'lucide-react';

const CUSTOM_SENTINEL = '__ADD_CUSTOM__';

export default function CreatableSelectField({
  label,
  value = '',
  options = [],
  placeholder = 'Type custom value...',
  selectPlaceholder = 'Select',
  quickPills = [],
  addLabel = '+ Add Custom',
  onChange,
  required = false,
}) {
  const cleanOptions = Array.from(
    new Set((options || []).map((o) => String(o || '').trim()).filter(Boolean))
  );
  const isCustomTyped = Boolean(value) && !cleanOptions.some((o) => o.toLowerCase() === String(value).trim().toLowerCase());
  const [customMode, setCustomMode] = useState(isCustomTyped);

  function handleSelectChange(e) {
    const next = e.target.value;
    if (next === CUSTOM_SENTINEL) {
      setCustomMode(true);
      onChange('');
      return;
    }
    setCustomMode(false);
    onChange(next);
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs font-medium text-slate-700">{label}</label>
        <button
          type="button"
          onClick={() => {
            if (customMode) {
              setCustomMode(false);
            } else {
              setCustomMode(true);
            }
          }}
          className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#0F3D91] hover:underline cursor-pointer"
        >
          {customMode ? (
            <>
              <RotateCcw className="w-3 h-3" />
              List
            </>
          ) : (
            <>
              <Plus className="w-3 h-3" />
              {addLabel.replace(/^\+\s*/, '')}
            </>
          )}
        </button>
      </div>

      {customMode ? (
        <input
          type="text"
          required={required}
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-blue-300 bg-blue-50/30 px-3 py-2 text-sm focus:border-[#0F3D91] focus:outline-none"
        />
      ) : (
        <select
          required={required}
          value={value || ''}
          onChange={handleSelectChange}
          className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">{selectPlaceholder}</option>
          {cleanOptions.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
          <option value={CUSTOM_SENTINEL}>+ Add Custom...</option>
        </select>
      )}

      {quickPills.length > 0 && (
        <div className="flex flex-wrap gap-1 pt-0.5">
          {quickPills.map((pill) => {
            const active = String(value || '').trim().toLowerCase() === pill.toLowerCase();
            return (
              <button
                key={pill}
                type="button"
                onClick={() => {
                  setCustomMode(false);
                  onChange(pill);
                }}
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold border transition cursor-pointer ${
                  active
                    ? 'bg-[#0F3D91] text-white border-[#0F3D91]'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {pill}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
