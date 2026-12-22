/** Guardrail, simulation and batch-metrics schema (Architecture §4.3). */

export const GATEWAY_HEALTH_STATES = ['HEALTHY', 'DEGRADED'] as const;
export type GatewayHealth = (typeof GATEWAY_HEALTH_STATES)[number];

export interface GuardrailConfig {
  /** Hard stop once attempts_made >= maxRetries. Default 3. */
  maxRetries: number;
  /** Failed transactions at or above this INR amount go to a human AM. Default ₹50,000. */
  highValueThresholdINR: number;
  /** Escalate any failed Enterprise transaction. Default true. */
  escalateEnterpriseOnFail: boolean;
  /** Simulated IST hour, 0–23.99 (e.g. 14 = 2:00 PM, 22.5 = 10:30 PM). Default 14. */
  simulatedHourIST: number;
  /** Simulated payment-gateway health. Default "HEALTHY". */
  gatewayHealth: GatewayHealth;
  /** Delay per transaction during a batch run (ms). Default 120. */
  batchSpeedMs: number;
}

export const DEFAULT_GUARDRAIL_CONFIG: Readonly<GuardrailConfig> = Object.freeze({
  maxRetries: 3,
  highValueThresholdINR: 50_000,
  escalateEnterpriseOnFail: true,
  simulatedHourIST: 14,
  gatewayHealth: 'HEALTHY',
  batchSpeedMs: 120,
});

/** Allowed outreach window in IST: 9:00 AM (inclusive) – 8:00 PM (exclusive). */
export const BUSINESS_HOURS_IST = Object.freeze({ startHour: 9, endHour: 20 });

/** Batch speed presets used by the runner controls. */
export const BATCH_SPEED_PRESETS = Object.freeze({ SLOW: 400, NORMAL: 120, INSTANT: 0 });

/** Aggregated counters for one batch run (or the whole session). */
export interface BatchMetrics {
  evaluated: number;
  recovered_count: number;
  recovered_amount: number;
  retry_failed_count: number;
  outreach_queued_count: number;
  deferred_count: number;
  escalated_count: number;
  escalated_amount: number;
  stopped_opt_out_count: number;
  stopped_max_retries_count: number;
  skipped_count: number;
}

export const EMPTY_BATCH_METRICS: Readonly<BatchMetrics> = Object.freeze({
  evaluated: 0,
  recovered_count: 0,
  recovered_amount: 0,
  retry_failed_count: 0,
  outreach_queued_count: 0,
  deferred_count: 0,
  escalated_count: 0,
  escalated_amount: 0,
  stopped_opt_out_count: 0,
  stopped_max_retries_count: 0,
  skipped_count: 0,
});

export type BatchRunStatus = 'COMPLETED' | 'PAUSED' | 'CANCELLED';

export interface BatchRunSummary {
  /** e.g. "BATCH_01" */
  batch_run_id: string;
  status: BatchRunStatus;
  /** ISO-8601 timestamps */
  started_at: string;
  completed_at: string;
  /** Size of the AT_RISK queue snapshot taken when the batch started. */
  queue_size: number;
  metrics: BatchMetrics;
  /** ₹ at risk in the original dataset (denominator for recovery rate). */
  initial_at_risk_amount: number;
  /** recovered_amount in this run ÷ initial_at_risk_amount × 100, 1 decimal. */
  recovery_rate_percent: number;
  config_snapshot: GuardrailConfig;
}
