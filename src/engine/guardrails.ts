import type { AuditOutcome, GuardrailCheck } from '@/types/audit';
import type { GuardrailConfig } from '@/types/config';
import type { InterventionType, RecoveryStatus, Transaction } from '@/types/transaction';
import { formatINR, formatSimulatedHourIST, isWithinBusinessHoursIST } from '@/utils/formatters';

/** Maximum number of deferrals (quiet hours / degraded gateway) before forcing a bounded end state. */
export const MAX_DEFERRALS = 5;

const OUTREACH_INTERVENTIONS: readonly InterventionType[] = [
  'NUDGE_AND_GRACE_RETRY',
  'UPDATE_PAYMENT_METHOD_LINK',
];

export interface PreActionGuardrailResult {
  blocked: boolean;
  checks: GuardrailCheck[];
  newStatus?: RecoveryStatus;
  outcome?: AuditOutcome;
  stopReason?: string;
}

/**
 * Step 1: Pre-action hard-stop guardrails in strict precedence order:
 * 1. ALREADY_RECOVERED
 * 2. Terminal state skip (ESCALATED / STOPPED)
 * 3. OPT_OUT_COMPLIANCE
 * 4. MAX_RETRIES
 */
export function checkPreActionGuardrails(
  tx: Transaction,
  config: GuardrailConfig,
): PreActionGuardrailResult {
  const checks: GuardrailCheck[] = [];

  // 1. Hard Stop (Success)
  if (tx.status === 'RECOVERED') {
    checks.push({
      rule: 'ALREADY_RECOVERED',
      result: 'BLOCKED',
      detail: 'Transaction already recovered — hard stop prevents duplicate outreach or double counting.',
    });
    return {
      blocked: true,
      checks,
      newStatus: 'RECOVERED',
      outcome: 'SKIPPED',
    };
  }

  checks.push({
    rule: 'ALREADY_RECOVERED',
    result: 'PASSED',
    detail: 'Transaction has not been recovered yet.',
  });

  // 2. Terminal-state skip (ESCALATED / STOPPED)
  if (tx.status === 'ESCALATED' || tx.status === 'STOPPED') {
    checks.push({
      rule: tx.status === 'ESCALATED' ? 'HIGH_VALUE_ESCALATION' : 'MAX_RETRIES',
      result: 'BLOCKED',
      detail: `Transaction is already in terminal state (${tx.status}) — skipped.`,
    });
    return {
      blocked: true,
      checks,
      newStatus: tx.status,
      outcome: 'SKIPPED',
    };
  }

  // 3. Hard Stop (Compliance / Opt-Out) — takes precedence over Max Retries and Escalation
  if (tx.opt_out) {
    checks.push({
      rule: 'OPT_OUT_COMPLIANCE',
      result: 'BLOCKED',
      detail: 'Customer opted out of automated recovery communications — halted immediately.',
    });
    return {
      blocked: true,
      checks,
      newStatus: 'STOPPED',
      outcome: 'STOPPED',
      stopReason: 'Customer Opted Out',
    };
  }

  checks.push({
    rule: 'OPT_OUT_COMPLIANCE',
    result: 'PASSED',
    detail: 'Customer has not opted out.',
  });

  // 4. Hard Stop (Max Retries)
  if (tx.attempts_made >= config.maxRetries) {
    checks.push({
      rule: 'MAX_RETRIES',
      result: 'BLOCKED',
      detail: `Retry limit reached (${tx.attempts_made}/${config.maxRetries}) — no further automated attempts permitted.`,
    });
    return {
      blocked: true,
      checks,
      newStatus: 'STOPPED',
      outcome: 'STOPPED',
      stopReason: `Max Retries Reached (${tx.attempts_made}/${config.maxRetries})`,
    };
  }

  checks.push({
    rule: 'MAX_RETRIES',
    result: 'PASSED',
    detail: `Attempts within limit (${tx.attempts_made}/${config.maxRetries}).`,
  });

  return {
    blocked: false,
    checks,
  };
}

export interface QuietHoursCheckResult {
  flagged: boolean;
  check: GuardrailCheck;
  queuedFor?: string;
}

/**
 * Step 3: IST Quiet Hours check (9:00 AM inclusive – 8:00 PM exclusive).
 * Applies only to customer-facing outreach interventions.
 */
export function checkQuietHours(
  intervention: InterventionType,
  config: GuardrailConfig,
): QuietHoursCheckResult {
  if (!OUTREACH_INTERVENTIONS.includes(intervention)) {
    return {
      flagged: false,
      check: {
        rule: 'QUIET_HOURS_IST',
        result: 'PASSED',
        detail: 'N/A (non-outreach intervention — no customer message dispatched).',
      },
    };
  }

  const normalizedHour = ((config.simulatedHourIST % 24) + 24) % 24;
  const formattedHour = formatSimulatedHourIST(normalizedHour);

  if (isWithinBusinessHoursIST(normalizedHour)) {
    return {
      flagged: false,
      check: {
        rule: 'QUIET_HOURS_IST',
        result: 'PASSED',
        detail: `${formattedHour} is within allowed business hours (9:00 AM – 8:00 PM IST).`,
      },
    };
  }

  const queuedFor =
    normalizedHour < 9 ? '9:00 AM IST (same day)' : '9:00 AM IST (next day)';

  return {
    flagged: true,
    queuedFor,
    check: {
      rule: 'QUIET_HOURS_IST',
      result: 'FLAGGED',
      detail: `${formattedHour} is outside business hours (9:00 AM – 8:00 PM IST) — outreach queued for ${queuedFor}.`,
    },
  };
}

export interface EscalationCheckResult {
  checks: GuardrailCheck[];
  reason: string;
}

/**
 * Step 5: Post-attempt Human Escalation check.
 * Triggered when an automated intervention fails and:
 * - amount >= highValueThresholdINR && attempts_made >= 1, OR
 * - escalateEnterpriseOnFail && customer_tier === "Enterprise"
 */
export function checkEscalation(
  tx: Transaction,
  config: GuardrailConfig,
): EscalationCheckResult | null {
  const isHighValue =
    tx.amount >= config.highValueThresholdINR && tx.attempts_made >= 1;
  const isEnterprise =
    config.escalateEnterpriseOnFail && tx.customer_tier === 'Enterprise';

  if (!isHighValue && !isEnterprise) {
    return null;
  }

  const checks: GuardrailCheck[] = [];
  const reasons: string[] = [];

  if (isHighValue) {
    const detail = `High-value failure (${formatINR(tx.amount)} >= ${formatINR(config.highValueThresholdINR)}) — routed to Human Account Manager`;
    checks.push({
      rule: 'HIGH_VALUE_ESCALATION',
      result: 'FLAGGED',
      detail,
    });
    reasons.push(detail);
  }

  if (isEnterprise) {
    const detail = 'Enterprise account failure — priority Human Account Manager escalation';
    checks.push({
      rule: 'ENTERPRISE_ESCALATION',
      result: 'FLAGGED',
      detail,
    });
    reasons.push(detail);
  }

  return {
    checks,
    reason: reasons.join('; '),
  };
}

/**
 * Check whether a transaction that hit the deferral cap should escalate to a human
 * instead of silently stopping (EC-BND-02).
 */
export function isDeferralCapEscalationEligible(
  tx: Transaction,
  config: GuardrailConfig,
): boolean {
  return (
    tx.amount >= config.highValueThresholdINR ||
    (config.escalateEnterpriseOnFail && tx.customer_tier === 'Enterprise')
  );
}
