import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { selectByFailureCode, selectByPaymentMethod, useRecoveryStore } from '@/store';
import { formatINR } from '@/utils/formatters';

const FAILURE_LABELS: Record<string, string> = {
  BANK_DOWNTIME: 'Bank Down',
  SOFT_DECLINE: 'Soft Decline',
  INSUFFICIENT_FUNDS: 'Low Funds',
  MANDATE_EXPIRED: 'Mandate Exp',
  CARD_EXPIRED: 'Card Exp',
};

function formatCompactINR(value: number): string {
  if (value >= 100_000) {
    return `₹${(value / 100_000).toFixed(1)}L`;
  }
  if (value >= 1_000) {
    return `₹${Math.round(value / 1_000)}k`;
  }
  return `₹${value}`;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string;
  payload?: Array<{
    name?: string;
    value?: number;
    color?: string;
  }>;
}

function InrChartTooltip({ active, label, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-navy-600 bg-navy-950/95 px-3 py-2 text-xs shadow-card">
      <p className="mb-1.5 font-semibold text-white">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-slate-300">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color }}
                aria-hidden="true"
              />
              {entry.name}
            </span>
            <span className="num font-semibold text-white">
              {formatINR(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * 2-column stacked bar charts breaking down Recovered / Escalated / Outstanding ₹
 * by failure_code and payment_method.
 */
export function RecoveryCharts() {
  const transactions = useRecoveryStore((s) => s.transactions);

  const byFailure = useMemo(
    () =>
      selectByFailureCode({ transactions }).map((bucket) => ({
        ...bucket,
        label: FAILURE_LABELS[bucket.key] ?? bucket.key,
      })),
    [transactions],
  );

  const byMethod = useMemo(
    () =>
      selectByPaymentMethod({ transactions }).map((bucket) => ({
        ...bucket,
        label: bucket.key,
      })),
    [transactions],
  );

  return (
    <section
      aria-label="Recovery performance analytics"
      className="grid grid-cols-1 gap-4 lg:grid-cols-2"
    >
      {/* Chart 1: By Failure Code */}
      <article className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Recovery by Failure Code</h2>
            <p className="text-xs text-slate-400">
              Recovered vs. escalated &amp; outstanding revenue (₹)
            </p>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={byFailure} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
              <CartesianGrid stroke="#1E2D4F" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#1E2D4F' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatCompactINR}
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip content={<InrChartTooltip />} cursor={{ fill: 'rgba(37,99,235,0.08)' }} />
              <Legend wrapperStyle={{ fontSize: '12px', color: '#CBD5E1' }} />
              <Bar dataKey="recovered" name="Recovered" stackId="a" fill="#10B981" radius={[0, 0, 0, 0]} />
              <Bar dataKey="escalated" name="Escalated" stackId="a" fill="#8B5CF6" />
              <Bar
                dataKey="outstanding"
                name="Outstanding"
                stackId="a"
                fill="#F59E0B"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>

      {/* Chart 2: By Payment Method */}
      <article className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Recovery by Payment Method</h2>
            <p className="text-xs text-slate-400">
              UPI, Card, NetBanking &amp; Auto-Mandate breakdown (₹)
            </p>
          </div>
        </div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <BarChart data={byMethod} margin={{ top: 8, right: 8, left: 4, bottom: 4 }}>
              <CartesianGrid stroke="#1E2D4F" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={{ stroke: '#1E2D4F' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatCompactINR}
                tick={{ fill: '#94A3B8', fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={54}
              />
              <Tooltip content={<InrChartTooltip />} cursor={{ fill: 'rgba(37,99,235,0.08)' }} />
              <Legend wrapperStyle={{ fontSize: '12px', color: '#CBD5E1' }} />
              <Bar dataKey="recovered" name="Recovered" stackId="b" fill="#10B981" />
              <Bar dataKey="escalated" name="Escalated" stackId="b" fill="#8B5CF6" />
              <Bar
                dataKey="outstanding"
                name="Outstanding"
                stackId="b"
                fill="#F59E0B"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </article>
    </section>
  );
}
