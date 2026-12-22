import type { RecoveryKpis } from '@/store/selectors';
import type { AuditLogEntry } from '@/types/audit';
import type { GuardrailConfig } from '@/types/config';

/** Exact CSV column header specified in Architecture §9. */
export const AUDIT_CSV_HEADERS = [
  'audit_id',
  'batch_run_id',
  'timestamp',
  'transaction_id',
  'customer_name',
  'amount_inr',
  'detection_summary',
  'root_cause_diagnosis',
  'intervention_chosen',
  'guardrail_results',
  'previous_status',
  'new_status',
  'outcome',
  'amount_recovered_inr',
] as const;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * RFC-4180 CSV field escaping with spreadsheet formula-injection neutralization (EC-EXP-03/04).
 */
export function escapeCsvField(raw: string | number): string {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : '0';
  }
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Serialize audit entries into an Excel-compatible UTF-8 (with BOM) CSV string
 * matching Architecture §9.
 */
export function exportAuditCSV(entries: readonly AuditLogEntry[]): string {
  const sorted = [...entries].sort((a, b) => a.sequence - b.sequence);
  const lines: string[] = [AUDIT_CSV_HEADERS.join(',')];

  for (const entry of sorted) {
    const guardrailSummary = entry.guardrail_checks
      .map((check) => `${check.rule}:${check.result}`)
      .join(' | ');

    const row: Array<string | number> = [
      entry.audit_id,
      entry.batch_run_id,
      entry.timestamp,
      entry.transaction_id,
      entry.customer_name,
      entry.amount,
      entry.detection_summary,
      entry.root_cause_diagnosis,
      entry.intervention_chosen,
      guardrailSummary,
      entry.previous_status,
      entry.new_status,
      entry.outcome,
      entry.amount_recovered,
    ];

    lines.push(row.map(escapeCsvField).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}`;
}

export interface AuditExportJsonPayload {
  exported_at: string;
  summary: {
    total_events_evaluated: number;
    total_revenue_recovered_inr: number;
    recovery_rate_percent: number | null;
    escalated_count: number;
    stopped_opt_out_count: number;
    stopped_max_retries_count: number;
    stopped_deferral_limit_count: number;
  };
  guardrail_config_snapshot: {
    maxRetries: number;
    highValueThresholdINR: number;
    escalateEnterpriseOnFail: boolean;
    simulatedHourIST: number;
    gatewayHealth: GuardrailConfig['gatewayHealth'];
  };
  audit_logs: AuditLogEntry[];
}

/**
 * Serialize audit entries, KPI summary, and guardrail config snapshot into formatted JSON
 * matching Architecture §9.
 */
export function exportAuditJSON(
  entries: readonly AuditLogEntry[],
  kpis: RecoveryKpis,
  config: GuardrailConfig,
  exportedAt: string = new Date().toISOString(),
): string {
  const sorted = [...entries].sort((a, b) => a.sequence - b.sequence);
  const payload: AuditExportJsonPayload = {
    exported_at: exportedAt,
    summary: {
      total_events_evaluated: sorted.length,
      total_revenue_recovered_inr: kpis.recoveredAmount,
      recovery_rate_percent: kpis.recoveryRatePercent,
      escalated_count: kpis.escalatedCount,
      stopped_opt_out_count: kpis.stoppedOptOutCount,
      stopped_max_retries_count: kpis.stoppedMaxRetriesCount,
      stopped_deferral_limit_count: kpis.stoppedDeferralLimitCount,
    },
    guardrail_config_snapshot: {
      maxRetries: config.maxRetries,
      highValueThresholdINR: config.highValueThresholdINR,
      escalateEnterpriseOnFail: config.escalateEnterpriseOnFail,
      simulatedHourIST: config.simulatedHourIST,
      gatewayHealth: config.gatewayHealth,
    },
    audit_logs: sorted,
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Build a filesystem-safe export filename (no colons) with optional transaction ID (EC-EXP-06/09).
 */
export function buildExportFilename(
  format: 'csv' | 'json',
  txId?: string,
  nowIso: string = new Date().toISOString(),
): string {
  const safeTimestamp = nowIso.replace(/\.\d{3}Z$/, 'Z').replace(/:/g, '-');
  const scope = txId ? `${txId}_` : '';
  return `revenue_recovery_audit_${scope}${safeTimestamp}.${format}`;
}

/** Trigger a client-side file download via Blob + temporary object URL. */
export function downloadFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
