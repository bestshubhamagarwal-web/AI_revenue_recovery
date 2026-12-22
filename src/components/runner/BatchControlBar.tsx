import { Gauge, Loader2, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { useRecoveryStore } from '@/store';
import { BATCH_SPEED_PRESETS } from '@/types/config';
import { formatINR } from '@/utils/formatters';

const SPEED_OPTIONS = [
  { label: 'Slow', ms: BATCH_SPEED_PRESETS.SLOW },
  { label: 'Normal', ms: BATCH_SPEED_PRESETS.NORMAL },
  { label: 'Instant', ms: BATCH_SPEED_PRESETS.INSTANT },
] as const;

/**
 * Primary batch runner control bar: Run / Resume, Pause, Reset, Speed selector,
 * live progress indicator, and last-batch completion summary.
 */
export function BatchControlBar() {
  const transactions = useRecoveryStore((s) => s.transactions);
  const batch = useRecoveryStore((s) => s.batch);
  const batchSpeedMs = useRecoveryStore((s) => s.config.batchSpeedMs);
  const runBatch = useRecoveryStore((s) => s.runBatch);
  const pauseBatch = useRecoveryStore((s) => s.pauseBatch);
  const resetData = useRecoveryStore((s) => s.resetData);
  const updateConfig = useRecoveryStore((s) => s.updateConfig);

  const atRiskCount = transactions.filter((t) => t.status === 'AT_RISK').length;
  const queueEmpty = atRiskCount === 0 && !batch.isRunning && !batch.isPaused;
  const runDisabled = batch.isRunning || queueEmpty;

  const progressPct =
    batch.total > 0 ? Math.min(100, Math.round((batch.processed / batch.total) * 100)) : 0;

  const summary = batch.lastSummary;
  const deferredInSummary = summary
    ? summary.metrics.outreach_queued_count + summary.metrics.deferred_count
    : 0;

  return (
    <section aria-label="Batch simulation runner" className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: Primary CTA + Pause + Reset */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            className="btn-primary"
            disabled={runDisabled}
            onClick={() => void runBatch()}
          >
            {batch.isRunning ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Running…</span>
              </>
            ) : batch.isPaused ? (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Resume Batch</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Run Recovery Agent Batch</span>
              </>
            )}
          </button>

          {batch.isRunning && (
            <button type="button" className="btn-ghost" onClick={pauseBatch}>
              <Pause className="h-4 w-4" aria-hidden="true" />
              <span>Pause</span>
            </button>
          )}

          <button
            type="button"
            className="btn-ghost"
            onClick={() => resetData()}
            title="Reset dataset and audit logs to initial seed state"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>

        {/* Right: Speed Selector */}
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 text-xs text-slate-400">
            <Gauge className="h-3.5 w-3.5" aria-hidden="true" />
            Speed
          </span>
          <div
            className="inline-flex rounded-lg border border-navy-600 bg-navy-900 p-0.5"
            role="group"
            aria-label="Simulation speed"
          >
            {SPEED_OPTIONS.map((opt) => {
              const active = batchSpeedMs === opt.ms;
              return (
                <button
                  key={opt.label}
                  type="button"
                  disabled={batch.isRunning}
                  onClick={() => updateConfig({ batchSpeedMs: opt.ms })}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? 'bg-brand text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Empty queue notice (EC-BND-04) */}
      {queueEmpty && (
        <div className="flex items-center gap-2 rounded-lg border border-recovered/30 bg-recovered/10 px-3 py-2 text-xs text-recovered">
          <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>No AT_RISK transactions — all recovered, escalated, or stopped.</span>
        </div>
      )}

      {/* Live Progress Bar */}
      {(batch.isRunning || batch.isPaused || batch.processed > 0) && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-300">
              <span className="font-semibold text-white">{batch.runId ?? 'BATCH'}</span>
              <span className="num text-slate-400">
                Processed {batch.processed} / {batch.total}
              </span>
              {batch.currentTxId && (
                <span className="pill bg-recovering/15 text-recovering ring-recovering/30 font-mono">
                  Evaluating {batch.currentTxId}
                </span>
              )}
              {batch.isPaused && (
                <span className="pill bg-atRisk/15 text-atRisk ring-atRisk/30">Paused</span>
              )}
            </div>
            <span className="num text-recovered">
              This run: {formatINR(batch.recoveredThisRun)}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-navy-950">
            <div
              className="h-full rounded-full bg-brand transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      )}

      {/* Completion Summary Banner (handles zero-recovery cleanly per EC-RUN-11) */}
      {summary && !batch.isRunning && !batch.isPaused && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-navy-700 bg-navy-900 px-3 py-2 text-xs text-slate-300"
        >
          <span>
            Batch <strong className="text-white">{summary.batch_run_id}</strong> recovered{' '}
            <strong className="num text-recovered">
              {formatINR(summary.metrics.recovered_amount)}
            </strong>{' '}
            (<span className="num">{summary.recovery_rate_percent.toFixed(1)}%</span>)
            {deferredInSummary > 0 && (
              <span className="text-atRisk"> — {deferredInSummary} deferred</span>
            )}
          </span>
          <span className="num text-slate-400">
            Escalated: {summary.metrics.escalated_count} · Stopped:{' '}
            {summary.metrics.stopped_opt_out_count + summary.metrics.stopped_max_retries_count}
          </span>
        </div>
      )}
    </section>
  );
}
