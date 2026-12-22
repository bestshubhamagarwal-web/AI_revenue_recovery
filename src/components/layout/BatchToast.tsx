import { useEffect, useState } from 'react';
import { CheckCircle2, Info, X } from 'lucide-react';
import { useRecoveryStore } from '@/store';
import { formatINR } from '@/utils/formatters';

/**
 * Non-intrusive bottom-right toast notification emitted when a batch run completes.
 * Handles zero-recovery batches cleanly (EC-RUN-11) and clears on reset.
 */
export function BatchToast() {
  const lastSummary = useRecoveryStore((s) => s.batch.lastSummary);
  const [dismissedId, setDismissedId] = useState<string | null>(null);

  const summaryKey = lastSummary ? `${lastSummary.batch_run_id}-${lastSummary.completed_at}` : null;

  useEffect(() => {
    if (!summaryKey) {
      setDismissedId(null);
      return;
    }
    const timer = setTimeout(() => {
      setDismissedId(summaryKey);
    }, 6500);
    return () => clearTimeout(timer);
  }, [summaryKey]);

  if (!lastSummary || !summaryKey || dismissedId === summaryKey) {
    return null;
  }

  const recovered = lastSummary.metrics.recovered_amount;
  const deferred =
    lastSummary.metrics.outreach_queued_count + lastSummary.metrics.deferred_count;
  const isZero = recovered === 0;

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="batch-completion-toast"
      className="fixed bottom-4 right-4 z-40 flex max-w-md items-start gap-3 rounded-xl border border-navy-600 bg-navy-900/95 p-3.5 text-xs shadow-2xl backdrop-blur"
    >
      {isZero ? (
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-atRisk" aria-hidden="true" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-recovered" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="font-semibold text-white">
          Batch {lastSummary.batch_run_id} Complete
        </p>
        <p className="text-slate-300">
          Recovered{' '}
          <strong className={`num ${isZero ? 'text-slate-200' : 'text-recovered'}`}>
            {formatINR(recovered)}
          </strong>{' '}
          (<span className="num">{lastSummary.recovery_rate_percent.toFixed(1)}%</span>)
          {deferred > 0 && <span className="text-atRisk"> — {deferred} deferred</span>}
        </p>
      </div>
      <button
        type="button"
        aria-label="Dismiss batch notification"
        onClick={() => setDismissedId(summaryKey)}
        className="rounded p-1 text-slate-400 transition-colors hover:bg-navy-800 hover:text-white"
      >
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}
