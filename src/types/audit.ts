import type { InterventionType, RecoveryStatus } from './transaction';

/** Audit trail schema (Architecture §4.2). */

export const GUARDRAIL_RULES = [
  'ALREADY_RECOVERED',
  'OPT_OUT_COMPLIANCE',
  'MAX_RETRIES',
  'HIGH_VALUE_ESCALATION',
  'ENTERPRISE_ESCALATION',
  'QUIET_HOURS_IST',
  'GATEWAY_HEALTH',
] as const;
export type GuardrailRule = (typeof GUARDRAIL_RULES)[number];

export const GUARDRAIL_RESULTS = ['PASSED', 'BLOCKED', 'FLAGGED'] as const;
export type GuardrailResult = (typeof GUARDRAIL_RESULTS)[number];

export interface GuardrailCheck {
  rule: GuardrailRule;
  result: GuardrailResult;
  /** Plain-language explanation shown in the audit drawer. */
  detail: string;
}

/** The chronological stages rendered in the audit timeline. */
export const AUDIT_STAGES = [
  'DETECTION',
  'ROOT_CAUSE_DIAGNOSIS',
  'INTERVENTION_CHOSEN',
  'GUARDRAIL_CHECK',
  'OUTCOME',
  'SYSTEM',
] as const;
export type AuditStage = (typeof AUDIT_STAGES)[number];

export const AUDIT_OUTCOMES = [
  'RECOVERED',
  'RETRY_FAILED',
  'OUTREACH_QUEUED',
  /** Smart Retry deferred because the gateway was degraded (no attempt used). */
  'RETRY_DEFERRED',
  'ESCALATED',
  'STOPPED',
  /** Already-recovered transaction skipped (hard stop: success). */
  'SKIPPED',
] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export interface AuditLogEntry {
  /** e.g. "AUD_9001" */
  audit_id: string;
  /** e.g. "BATCH_01" */
  batch_run_id: string;
  /** Monotonic order across the whole session (stable sorting / export). */
  sequence: number;
  /** "AGENT" for normal decisions, "SYSTEM" for housekeeping notes (e.g. state repair on load). */
  entry_type: 'AGENT' | 'SYSTEM';
  transaction_id: string;
  customer_name: string;
  amount: number;
  /** e.g. "Detected AT_RISK UPI failure (₹18,500)" */
  detection_summary: string;
  /** e.g. "Transient issuer/gateway outage (BANK_DOWNTIME)" */
  root_cause_diagnosis: string;
  intervention_chosen: InterventionType;
  guardrail_checks: GuardrailCheck[];
  previous_status: RecoveryStatus;
  new_status: RecoveryStatus;
  outcome: AuditOutcome;
  /** > 0 only when outcome === "RECOVERED"; always an integer. */
  amount_recovered: number;
  /** Attempts before / after this evaluation. */
  attempts_before: number;
  attempts_after: number;
  /** Simulated IST hour in effect when the decision was made. */
  simulated_hour_ist: number;
  /** Populated when outreach is deferred by quiet hours (e.g. "9:00 AM IST (next day)"). */
  queued_for?: string;
  /** Populated for NUDGE_AND_GRACE_RETRY (simulated ISO timestamp 24-48h later). */
  grace_retry_scheduled_at?: string;
  escalation_reason?: string;
  stop_reason?: string;
  /** ISO-8601 timestamp */
  timestamp: string;
}
