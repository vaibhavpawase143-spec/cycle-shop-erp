import { Award, RefreshCw, Store } from 'lucide-react';
import { formatINRCompact, formatDateTime } from '../../utils/formatters';

export default function MultiShopRankingWidget({ rankingData, activeShopId }) {
  const shops = rankingData?.shops || [];
  if (shops.length <= 1) {
    return null;
  }

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[#0F3D91]/10 text-[#0F3D91] flex items-center justify-center">
            <Award className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">Multi-Shop Comparison &amp; Ranking</h3>
            <p className="text-xs text-slate-500">
              Comparing {shops.length} active branches across revenue, collection &amp; sync freshness
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500 uppercase text-[11px]">
              <th className="py-2 pr-3">Rank</th>
              <th className="py-2 pr-3">Shop</th>
              <th className="py-2 pr-3 text-right">Revenue</th>
              <th className="py-2 pr-3 text-right">Collection</th>
              {rankingData?.can_view_profit && <th className="py-2 pr-3 text-right">Est. Profit</th>}
              <th className="py-2 pr-3 text-right">Stock (PCS)</th>
              <th className="py-2 text-right">Last Synced</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shops.map((s) => {
              const isCurrent = s.shop_id === activeShopId;
              return (
                <tr key={s.shop_id} className={isCurrent ? 'bg-blue-50/40' : 'hover:bg-slate-50'}>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-[11px] font-bold ${
                        s.rank === 1
                          ? 'bg-amber-100 text-amber-800'
                          : s.rank === 2
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      #{s.rank}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="flex items-center gap-2">
                      <Store className="w-3.5 h-3.5 text-[#0F3D91]" />
                      <div>
                        <p className="font-semibold text-slate-900">
                          {s.shop_name}
                          {isCurrent && (
                            <span className="ml-1.5 rounded bg-[#0F3D91] px-1.5 py-0.5 text-[10px] text-white">
                              Active
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {s.shop_code} {s.city ? `• ${s.city}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                    {formatINRCompact(s.revenue)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-medium text-slate-700">
                    {formatINRCompact(s.collection)}
                  </td>
                  {rankingData?.can_view_profit && (
                    <td className="py-2.5 pr-3 text-right font-semibold text-emerald-700">
                      {formatINRCompact(s.estimated_profit || 0)}
                    </td>
                  )}
                  <td className="py-2.5 pr-3 text-right font-medium text-slate-700">{s.stock_units}</td>
                  <td className="py-2.5 text-right text-[11px] text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <RefreshCw className="w-3 h-3" />
                      {s.last_synced_at ? formatDateTime(s.last_synced_at) : `${s.pending_sync_count} pending`}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
