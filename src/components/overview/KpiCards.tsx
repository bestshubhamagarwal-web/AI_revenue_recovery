import { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert, UserCheck } from 'lucide-react';
import { useCountUp } from '@/hooks/useCountUp';
import { selectKpis, useRecoveryStore } from '@/store';
import { formatINR } from '@/utils/formatters';

/**
 * 4-card Recovery Command Center KPI overview (Architecture §8).
 */
export function KpiCards() {
  const transactions = useRecoveryStore((s) => s.transactions);
  const auditLogs = useRecoveryStore((s) => s.auditLogs);
  const initialAtRiskTotal = useRecoveryStore((s) => s.initialAtRiskTotal);

  const kpis = useMemo(
    () => selectKpis({ transactions, auditLogs, initialAtRiskTotal }),
    [transactions, auditLogs, initialAtRiskTotal],
  );
  const animatedRecovered = useCountUp(kpis.recoveredAmount);
  const rateText =
    kpis.recoveryRatePercent !== null ? `${kpis.recoveryRatePercent.toFixed(1)}%` : '—';
  const progressWidth =
    kpis.recoveryRatePercent !== null ? Math.min(100, Math.max(0, kpis.recoveryRatePercent)) : 0;

  return (
    <section aria-label="Key recovery metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. Total Revenue at Risk */}
      <article className="card flex flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Total Revenue at Risk
          </p>
          <span className="rounded-lg bg-atRisk/10 p-1.5 text-atRisk">
            <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-3">
          <p data-testid="kpi-at-risk-amount" className="num text-2xl font-bold text-white">
            {formatINR(kpis.atRiskAmount)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            <span className="num text-atRisk">{kpis.atRiskCount}</span> active transactions in queue
          </p>
        </div>
      </article>

      {/* 2. Measured Revenue Recovered */}
      <article className="card flex flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Measured Revenue Recovered
          </p>
          <span className="rounded-lg bg-recovered/10 p-1.5 text-recovered">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-3">
          <div className="flex items-baseline justify-between gap-2">
            <p data-testid="kpi-recovered-amount" className="num text-2xl font-bold text-recovered">
              {formatINR(animatedRecovered)}
            </p>
            <span
              data-testid="kpi-recovered-rate"
              className="pill bg-recovered/15 text-recovered ring-recovered/30 num"
            >
              {rateText}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-navy-950">
            <div
              className="h-full rounded-full bg-recovered transition-all duration-300"
              style={{ width: `${progressWidth}%` }}
            />
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            <span className="num text-slate-200">{kpis.recoveredCount}</span> recovered of{' '}
            <span className="num">{formatINR(kpis.initialAtRiskTotal)}</span> baseline
          </p>
        </div>
      </article>

      {/* 3. Escalated to Human */}
      <article className="card flex flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Escalated to Human
          </p>
          <span className="rounded-lg bg-escalated/10 p-1.5 text-escalated">
            <UserCheck className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-3">
          <p data-testid="kpi-escalated-amount" className="num text-2xl font-bold text-white">
            {formatINR(kpis.escalatedAmount)}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            <span data-testid="kpi-escalated-count" className="num text-escalated">
              {kpis.escalatedCount}
            </span>{' '}
            routed to Account Managers
          </p>
        </div>
      </article>

      {/* 4. Stopped (Compliance / Max Retries) */}
      <article className="card flex flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Stopped (Compliance/Max Retries)
          </p>
          <span className="rounded-lg bg-stopped/10 p-1.5 text-stopped">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="mt-3">
          <p data-testid="kpi-stopped-count" className="num text-2xl font-bold text-white">
            {kpis.stoppedCount}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Opt-Out: <span className="num text-stopped">{kpis.stoppedOptOutCount}</span> · Max
            Retries: <span className="num text-slate-200">{kpis.stoppedMaxRetriesCount}</span>
            {kpis.stoppedDeferralLimitCount > 0 && (
              <>
                {' '}
                · Deferral: <span className="num text-slate-200">{kpis.stoppedDeferralLimitCount}</span>
              </>
            )}
          </p>
        </div>
      </article>
    </section>
  );
}
