import { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileJson,
  FileSpreadsheet,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { selectAuditForTx, selectKpis, useRecoveryStore } from '@/store';
import type { AuditLogEntry, GuardrailCheck } from '@/types/audit';
import {
  buildExportFilename,
  downloadFile,
  exportAuditCSV,
  exportAuditJSON,
} from '@/utils/exporters';
import { formatINR, formatIST, formatSimulatedHourIST } from '@/utils/formatters';

function GuardrailPill({ check }: { check: GuardrailCheck }) {
  if (check.result === 'PASSED') {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-recovered/25 bg-recovered/10 px-2.5 py-1.5 text-xs">
        <span className="pill shrink-0 bg-recovered/20 text-recovered ring-recovered/40">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          PASSED
        </span>
        <div className="min-w-0">
          <span className="font-mono font-semibold text-slate-200">{check.rule}</span>
          <p className="text-[11px] text-slate-300">{check.detail}</p>
        </div>
      </div>
    );
  }
  if (check.result === 'BLOCKED') {
    return (
      <div className="flex items-start gap-2 rounded-lg border border-stopped/30 bg-stopped/10 px-2.5 py-1.5 text-xs">
        <span className="pill shrink-0 bg-stopped/20 text-stopped ring-stopped/40">
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          BLOCKED
        </span>
        <div className="min-w-0">
          <span className="font-mono font-semibold text-white">{check.rule}</span>
          <p className="text-[11px] text-slate-200">{check.detail}</p>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2 rounded-lg border border-atRisk/30 bg-atRisk/10 px-2.5 py-1.5 text-xs">
      <span className="pill shrink-0 bg-atRisk/20 text-atRisk ring-atRisk/40">
        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
        FLAGGED
      </span>
      <div className="min-w-0">
        <span className="font-mono font-semibold text-white">{check.rule}</span>
        <p className="text-[11px] text-slate-200">{check.detail}</p>
      </div>
    </div>
  );
}

function AuditTimelineCard({ entry }: { entry: AuditLogEntry }) {
  const isGuardrailBlocked =
    entry.intervention_chosen === 'NONE' &&
    (entry.outcome === 'STOPPED' || entry.outcome === 'SKIPPED');

  return (
    <article
      data-testid="audit-timeline-entry"
      className="relative rounded-xl border border-navy-700 bg-navy-900 p-4 text-xs"
    >
      {/* Top Row: Batch ID + Audit ID + Outcome */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-navy-700/80 pb-2">
        <div className="flex items-center gap-2">
          <span className="pill bg-brand/20 text-cyan-accent ring-brand/40 font-mono">
            {entry.batch_run_id}
          </span>
          <span className="font-mono text-[11px] text-slate-400">{entry.audit_id}</span>
        </div>
        <span className="pill bg-navy-800 text-slate-200 ring-navy-600 font-mono">
          {entry.previous_status} → {entry.new_status}
        </span>
      </div>

      {/* 6 Chronological Stages */}
      <ol className="space-y-3">
        {/* 1. Detection */}
        <li>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            1. Detection
          </p>
          <p className="mt-0.5 text-slate-200">{entry.detection_summary}</p>
        </li>

        {/* 2. Root Cause Diagnosis */}
        <li>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            2. Root Cause Diagnosis
          </p>
          <p className="mt-0.5 text-slate-200">
            {isGuardrailBlocked
              ? `Skipped (guardrail blocked) — ${entry.root_cause_diagnosis}`
              : entry.root_cause_diagnosis}
          </p>
        </li>

        {/* 3. Intervention Chosen */}
        <li>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            3. Intervention Chosen
          </p>
          <p className="mt-0.5 font-mono text-cyan-accent">
            {isGuardrailBlocked ? 'Skipped (guardrail blocked)' : entry.intervention_chosen}
          </p>
          {entry.queued_for && (
            <p className="mt-0.5 text-[11px] text-atRisk">Queued for {entry.queued_for}</p>
          )}
          {entry.grace_retry_scheduled_at && (
            <p className="mt-0.5 text-[11px] text-slate-400">
              Grace retry scheduled: {formatIST(entry.grace_retry_scheduled_at)}
            </p>
          )}
        </li>

        {/* 4. Guardrail Checks */}
        <li>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            4. Guardrail Checks
          </p>
          {entry.guardrail_checks.length === 0 ? (
            <p className="text-[11px] text-slate-500">No guardrail checks recorded.</p>
          ) : (
            <div className="space-y-1.5">
              {entry.guardrail_checks.map((check, idx) => (
                <GuardrailPill key={`${check.rule}-${idx}`} check={check} />
              ))}
            </div>
          )}
        </li>

        {/* 5. Outcome */}
        <li>
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            5. Outcome
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span
              className={`pill font-mono ${
                entry.outcome === 'RECOVERED'
                  ? 'bg-recovered/15 text-recovered ring-recovered/30'
                  : entry.outcome === 'ESCALATED'
                    ? 'bg-escalated/15 text-escalated ring-escalated/30'
                    : entry.outcome === 'STOPPED'
                      ? 'bg-stopped/15 text-stopped ring-stopped/30'
                      : 'bg-atRisk/15 text-atRisk ring-atRisk/30'
              }`}
            >
              {entry.outcome}
            </span>
            {entry.amount_recovered > 0 && (
              <span className="num font-semibold text-recovered">
                +{formatINR(entry.amount_recovered)} recovered
              </span>
            )}
            <span className="num text-[11px] text-slate-400">
              Attempts: {entry.attempts_before} → {entry.attempts_after}
            </span>
          </div>
        </li>

        {/* 6. Timestamp */}
        <li className="border-t border-navy-700/70 pt-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            6. Timestamp
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1 num text-slate-200">
              <Clock className="h-3 w-3 text-cyan-accent" aria-hidden="true" />
              {formatIST(entry.timestamp)}
            </span>
            <span className="font-mono text-slate-500">{entry.timestamp}</span>
            <span className="text-slate-400">
              Sim clock: {formatSimulatedHourIST(entry.simulated_hour_ist)}
            </span>
          </div>
        </li>
      </ol>
    </article>
  );
}

/**
 * Right-hand slide-over drawer displaying the full chronological compliance audit trail
 * for the selected transaction, with per-transaction CSV/JSON export.
 */
export function AuditTrailDrawer() {
  const selectedTxId = useRecoveryStore((s) => s.selectedTxId);
  const transactions = useRecoveryStore((s) => s.transactions);
  const auditLogs = useRecoveryStore((s) => s.auditLogs);
  const config = useRecoveryStore((s) => s.config);
  const initialAtRiskTotal = useRecoveryStore((s) => s.initialAtRiskTotal);
  const selectTransaction = useRecoveryStore((s) => s.selectTransaction);

  const tx = selectedTxId
    ? transactions.find((t) => t.transaction_id === selectedTxId) ?? null
    : null;

  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!selectedTxId) return;
    closeButtonRef.current?.focus();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        selectTransaction(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedTxId, selectTransaction]);

  if (!tx) {
    return null;
  }

  const entries = selectAuditForTx({ auditLogs }, tx.transaction_id);
  const kpis = selectKpis({ transactions, auditLogs, initialAtRiskTotal });

  const handleExportTxCSV = () => {
    const csv = exportAuditCSV(entries);
    downloadFile(csv, buildExportFilename('csv', tx.transaction_id), 'text/csv;charset=utf-8;');
  };

  const handleExportTxJSON = () => {
    const json = exportAuditJSON(entries, kpis, config);
    downloadFile(
      json,
      buildExportFilename('json', tx.transaction_id),
      'application/json;charset=utf-8;',
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="presentation">
      {/* Backdrop */}
      <div
        data-testid="drawer-backdrop"
        className="fixed inset-0 bg-navy-950/75 backdrop-blur-xs"
        onClick={() => selectTransaction(null)}
      />

      {/* Slide-over Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Audit trail for ${tx.transaction_id}`}
        className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-navy-700 bg-navy-950 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-navy-700 bg-navy-900 p-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-mono text-base font-bold text-cyan-accent">
                {tx.transaction_id}
              </h2>
              <span className="pill bg-navy-800 text-slate-200 ring-navy-600">
                {tx.customer_tier}
              </span>
              <span className="pill bg-navy-800 text-slate-300 ring-navy-600 font-mono text-[10px]">
                {tx.workflow_type}
              </span>
            </div>
            <p className="truncate text-sm font-medium text-white">{tx.customer_name}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
              <span className="num font-semibold text-white">{formatINR(tx.amount)}</span>
              <span>{tx.payment_method}</span>
              <span className="font-mono text-slate-300">{tx.failure_code}</span>
              <span className="num">
                Attempts: {tx.attempts_made}/{config.maxRetries}
              </span>
              <span className="font-semibold text-slate-200">{tx.status}</span>
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close audit drawer"
            onClick={() => selectTransaction(null)}
            className="rounded-lg border border-navy-600 bg-navy-950 p-1.5 text-slate-400 transition-colors hover:border-brand hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Reason Banners */}
        {(tx.escalation_reason || tx.stop_reason) && (
          <div className="space-y-2 border-b border-navy-700 bg-navy-900/50 px-4 py-3">
            {tx.escalation_reason && (
              <div
                data-testid="drawer-escalation-banner"
                className="flex items-start gap-2 rounded-lg border border-escalated/40 bg-escalated/15 px-3 py-2 text-xs text-slate-100"
              >
                <UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-escalated" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-escalated">Escalated to Human Account Manager</p>
                  <p className="mt-0.5 text-slate-200">{tx.escalation_reason}</p>
                </div>
              </div>
            )}
            {tx.stop_reason && (
              <div
                data-testid="drawer-stop-banner"
                className="flex items-start gap-2 rounded-lg border border-stopped/40 bg-stopped/15 px-3 py-2 text-xs text-slate-100"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-stopped" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-stopped">Recovery Stopped</p>
                  <p className="mt-0.5 text-slate-200">{tx.stop_reason}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Timeline Body */}
        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {entries.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-navy-700 bg-navy-900/40 px-6 py-12 text-center">
              <ShieldCheck className="h-8 w-8 text-slate-600" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-300">
                No agent actions yet — run a recovery batch.
              </p>
              <p className="text-xs text-slate-500">
                Every detection, diagnosis, guardrail check, and outcome will appear here in real
                time.
              </p>
            </div>
          ) : (
            entries.map((entry) => <AuditTimelineCard key={entry.audit_id} entry={entry} />)
          )}
        </div>

        {/* Footer Export Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-navy-700 bg-navy-900 p-4">
          <span className="flex items-center gap-1.5 text-xs text-slate-400">
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export this transaction
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-ghost py-1.5 text-xs"
              disabled={entries.length === 0}
              onClick={handleExportTxCSV}
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-recovered" aria-hidden="true" />
              CSV
            </button>
            <button
              type="button"
              className="btn-ghost py-1.5 text-xs"
              disabled={entries.length === 0}
              onClick={handleExportTxJSON}
            >
              <FileJson className="h-3.5 w-3.5 text-cyan-accent" aria-hidden="true" />
              JSON
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
