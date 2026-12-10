export default function TechVisionBrand({ compact = false, className = '' }) {
  return (
    <div className={`inline-flex items-center gap-2.5 ${className}`}>
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-800 text-[11px] font-black tracking-tight text-white shadow-sm">
        TV
      </div>
      <div className="min-w-0">
        <p className="truncate text-xs font-bold text-slate-800">
          CyclePro ERP by <span className="text-indigo-700">Tech Vision</span>
        </p>
        {!compact && <p className="text-[10px] text-slate-500">Thoughtful tools for cycle retailers</p>}
      </div>
    </div>
  );
}
