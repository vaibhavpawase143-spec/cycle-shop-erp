import { useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from 'recharts';
import { formatINRCompact, formatINR } from '../../utils/formatters';

const PAYMENT_COLORS = ['#0F3D91', '#0EA5E9', '#10B981', '#F59E0B', '#64748B'];
const AGEING_COLORS = ['#10B981', '#0EA5E9', '#F59E0B', '#EF4444'];

export default function DashboardCharts({ charts, loading }) {
  const [chart4View, setChart4View] = useState('models');

  if (loading) {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="bg-white rounded-xl border border-slate-200 p-5 h-72 animate-pulse">
            <div className="h-4 w-44 bg-slate-200 rounded mb-4" />
            <div className="h-52 bg-slate-100 rounded-lg" />
          </div>
        ))}
      </div>
    );
  }

  const trend = charts?.trend || [];
  const paymentModes = charts?.payment_modes || [];
  const categories = charts?.category_distribution || [];
  const topModels = charts?.top_models || [];
  const ageing = charts?.stock_ageing || [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {/* Chart 1: Sales vs Purchase vs Expense Trend */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Sales vs. Purchase vs. Expense Trend</h3>
            <p className="text-xs text-slate-500">
              {charts?.granularity === 'monthly' ? 'Monthly' : 'Daily'} cashflow movement
            </p>
          </div>
        </div>
        {trend.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-slate-400">
            No summary transactions recorded in this date range yet.
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis tickFormatter={(v) => formatINRCompact(v)} tick={{ fontSize: 11, fill: '#64748B' }} width={64} />
                <Tooltip formatter={(val) => formatINR(val)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area type="monotone" dataKey="sales" name="Sales" stroke="#0F3D91" fill="#0F3D91" fillOpacity={0.18} strokeWidth={2} />
                <Area type="monotone" dataKey="purchases" name="Purchases" stroke="#0EA5E9" fill="#0EA5E9" fillOpacity={0.12} strokeWidth={2} />
                <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#F59E0B" fill="#F59E0B" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Chart 2: Payment Mode Breakdown */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="mb-3">
          <h3 className="text-sm font-bold text-slate-900">Payment Mode Breakdown</h3>
          <p className="text-xs text-slate-500">Cash vs. UPI vs. Bank Transfer collections</p>
        </div>
        {paymentModes.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-slate-400">
            No payment mode collections recorded for this period.
          </div>
        ) : (
          <div className="h-56 grid grid-cols-1 sm:grid-cols-2 items-center gap-2">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={paymentModes}
                  dataKey="amount"
                  nameKey="mode"
                  cx="50%"
                  cy="50%"
                  innerRadius={45}
                  outerRadius={76}
                  paddingAngle={3}
                >
                  {paymentModes.map((entry, idx) => (
                    <Cell key={entry.mode} fill={PAYMENT_COLORS[idx % PAYMENT_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val) => formatINR(val)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-2 pr-2">
              {paymentModes.map((pm, idx) => (
                <div key={pm.mode} className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: PAYMENT_COLORS[idx % PAYMENT_COLORS.length] }}
                    />
                    <span className="font-medium text-slate-700">{pm.mode.replace('_', ' ')}</span>
                  </div>
                  <span className="font-semibold text-slate-900">{formatINRCompact(pm.amount)}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Chart 3: Category / Brand Distribution */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="mb-3">
          <h3 className="text-sm font-bold text-slate-900">Category Stock &amp; Sales Split</h3>
          <p className="text-xs text-slate-500">Complete Bicycles &amp; E-Cycles (Units in PCS)</p>
        </div>
        {categories.length === 0 ? (
          <div className="h-56 flex items-center justify-center text-xs text-slate-400">
            No categories or cycle units available yet.
          </div>
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categories} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="category" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="available_units" name="Available PCS" fill="#0F3D91" radius={[4, 4, 0, 0]} />
                <Bar dataKey="sold_units" name="Sold PCS" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Chart 4: Top Selling Models / Slow-Moving Stock Ageing */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              {chart4View === 'models' ? 'Top Cycle Models (Stock & Sales)' : 'Slow-Moving Stock Ageing'}
            </h3>
            <p className="text-xs text-slate-500">
              {chart4View === 'models' ? 'Leading models by sold & available units' : 'Available inventory age buckets (30 / 60 / 90+ days)'}
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setChart4View('models')}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                chart4View === 'models' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'
              }`}
            >
              Top Models
            </button>
            <button
              type="button"
              onClick={() => setChart4View('ageing')}
              className={`px-2.5 py-1 rounded-md cursor-pointer ${
                chart4View === 'ageing' ? 'bg-white text-[#0F3D91] shadow-xs' : 'text-slate-600'
              }`}
            >
              Ageing
            </button>
          </div>
        </div>

        {chart4View === 'models' ? (
          topModels.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-400">
              No cycle models stocked yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topModels} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis dataKey="model" type="category" width={120} tick={{ fontSize: 11, fill: '#334155' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="available_units" name="In Stock (PCS)" fill="#0F3D91" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="sold_units" name="Sold (PCS)" fill="#10B981" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )
        ) : (
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={ageing} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="bucket" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  formatter={(value, name) => (name === 'value' ? formatINR(value) : `${value} PCS`)}
                />
                <Bar dataKey="units" name="Available PCS" radius={[4, 4, 0, 0]}>
                  {ageing.map((b, idx) => (
                    <Cell key={b.bucket} fill={AGEING_COLORS[idx % AGEING_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
