/**
 * Core transaction domain model (ProblemStatement §A, Architecture §4.1).
 *
 * Enum values are declared once as readonly tuples so that the union types,
 * runtime validation and seed coverage checks all share one source of truth.
 */

export const CUSTOMER_TIERS = ['SMB', 'Mid-Market', 'Enterprise'] as const;
export type CustomerTier = (typeof CUSTOMER_TIERS)[number];

export const PAYMENT_METHODS = ['UPI', 'Card', 'NetBanking', 'Auto-Mandate'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const FAILURE_CODES = [
  'INSUFFICIENT_FUNDS',
  'BANK_DOWNTIME',
  'MANDATE_EXPIRED',
  'CARD_EXPIRED',
  'SOFT_DECLINE',
] as const;
export type FailureCode = (typeof FAILURE_CODES)[number];

export const RECOVERY_STATUSES = ['AT_RISK', 'RECOVERING', 'RECOVERED', 'ESCALATED', 'STOPPED'] as const;
export type RecoveryStatus = (typeof RECOVERY_STATUSES)[number];

/** Statuses from which the agent never acts again. */
export const TERMINAL_STATUSES: readonly RecoveryStatus[] = ['RECOVERED', 'ESCALATED', 'STOPPED'];

export const INTERVENTION_TYPES = [
  'SMART_RETRY',
  'NUDGE_AND_GRACE_RETRY',
  'UPDATE_PAYMENT_METHOD_LINK',
  'HUMAN_ESCALATION',
  'NONE',
] as const;
export type InterventionType = (typeof INTERVENTION_TYPES)[number];

export const WORKFLOW_TYPES = ['PAYMENT_DEGRADATION', 'FAILED_SUBSCRIPTION'] as const;
export type WorkflowType = (typeof WORKFLOW_TYPES)[number];

export interface Transaction {
  // --- 12 required fields (ProblemStatement §A) ---
  /** e.g. "TXN_10492" */
  transaction_id: string;
  /** e.g. "CUST_2041" */
  customer_id: string;
  /** e.g. "Kaveri Logistics Pvt Ltd" */
  customer_name: string;
  customer_tier: CustomerTier;
  /** INR, integer, ₹499 – ₹1,25,000 */
  amount: number;
  payment_method: PaymentMethod;
  failure_code: FailureCode;
  /** 0 – 3 (values above maxRetries are treated as exhausted) */
  attempts_made: number;
  /** Whole days since the original failure, >= 0 */
  days_since_failure: number;
  status: RecoveryStatus;
  opt_out: boolean;
  /** ISO-8601 timestamp */
  last_updated: string;

  // --- Derived / runtime metadata (populated by the agent) ---
  workflow_type: WorkflowType;
  last_intervention?: InterventionType;
  quiet_hours_flagged?: boolean;
  /** Number of consecutive deferrals (quiet hours or degraded gateway) to enforce boundedness. */
  deferral_count?: number;
  escalation_reason?: string;
  stop_reason?: string;
}

/** Failure codes handled by the "Payment Degradation → Smart Retry" workflow. */
export const PAYMENT_DEGRADATION_CODES: readonly FailureCode[] = ['BANK_DOWNTIME', 'SOFT_DECLINE'];

/** `BANK_DOWNTIME` / `SOFT_DECLINE` → PAYMENT_DEGRADATION; everything else → FAILED_SUBSCRIPTION. */
export function deriveWorkflowType(code: FailureCode): WorkflowType {
  return PAYMENT_DEGRADATION_CODES.includes(code) ? 'PAYMENT_DEGRADATION' : 'FAILED_SUBSCRIPTION';
}

/**
 * Realistic payment-method / failure-code pairs (edge-case.md EC-DATA-10).
 * e.g. a UPI payment can never fail with CARD_EXPIRED.
 */
export const ALLOWED_METHODS_BY_FAILURE: Readonly<Record<FailureCode, readonly PaymentMethod[]>> = {
  BANK_DOWNTIME: ['UPI', 'NetBanking', 'Card'],
  SOFT_DECLINE: ['Card', 'UPI'],
  INSUFFICIENT_FUNDS: ['UPI', 'Card', 'NetBanking', 'Auto-Mandate'],
  MANDATE_EXPIRED: ['Auto-Mandate'],
  CARD_EXPIRED: ['Card', 'Auto-Mandate'],
};

/** Transaction amount bounds in INR. */
export const AMOUNT_MIN_INR = 499;
export const AMOUNT_MAX_INR = 125_000;
