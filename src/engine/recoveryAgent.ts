import type { AuditLogEntry, GuardrailCheck } from '@/types/audit';
import type { GuardrailConfig } from '@/types/config';
import type { Transaction } from '@/types/transaction';
import { formatINR } from '@/utils/formatters';
import type { Rng } from '@/utils/prng';
import { diagnose } from './diagnosis';
import { checkGatewayHealth, resolveOutcome } from './gatewaySimulator';
import {
  MAX_DEFERRALS,
  checkEscalation,
  checkPreActionGuardrails,
  checkQuietHours,
  isDeferralCapEscalationEligible,
} from './guardrails';

export interface EvaluationContext {
  batchRunId: string;
  rng: Rng;
  /** Injected ISO-8601 timestamp so the engine stays pure and deterministic. */
  now: string;
  /** Monotonic sequence number for stable audit ordering. */
  sequence: number;
  /** Optional explicit audit_id; defaults to `AUD_${9000 + sequence}`. */
  auditId?: string;
}

export interface EvaluationResult {
  updatedTx: Transaction;
  auditEntry: AuditLogEntry;
}

function buildAuditId(ctx: EvaluationContext): string {
  return ctx.auditId ?? `AUD_${9000 + ctx.sequence}`;
}

function buildDetectionSummary(tx: Transaction): string {
  return `Detected ${tx.status} ${tx.payment_method} failure (${formatINR(tx.amount)}) — ${tx.failure_code}`;
}

function computeGraceRetryIso(nowIso: string): string {
  const baseMs = Date.parse(nowIso);
  if (Number.isNaN(baseMs)) {
    return nowIso;
  }
  const twentyFourHoursMs = 24 * 60 * 60 * 1000;
  return new Date(baseMs + twentyFourHoursMs).toISOString();
}

/**
 * Pure, immutable single-transaction evaluation pipeline (Architecture §6.2).
 *
 * Every code path returns a fresh Transaction object and exactly one AuditLogEntry.
 * `amount_recovered` is strictly > 0 only when `outcome === "RECOVERED"`.
 */
export function evaluateTransaction(
  tx: Transaction,
  config: GuardrailConfig,
  ctx: EvaluationContext,
): EvaluationResult {
  const detectionSummary = buildDetectionSummary(tx);
  const auditId = buildAuditId(ctx);

  // --- Step 1: Pre-action hard stops ---
  const preCheck = checkPreActionGuardrails(tx, config);
  if (preCheck.blocked) {
    const newStatus = preCheck.newStatus ?? tx.status;
    const outcome = preCheck.outcome ?? 'STOPPED';
    const updatedTx: Transaction = {
      ...tx,
      status: newStatus,
      last_intervention: 'NONE',
      stop_reason: preCheck.stopReason ?? tx.stop_reason,
      last_updated: ctx.now,
    };

    const auditEntry: AuditLogEntry = {
      audit_id: auditId,
      batch_run_id: ctx.batchRunId,
      sequence: ctx.sequence,
      entry_type: 'AGENT',
      transaction_id: tx.transaction_id,
      customer_name: tx.customer_name,
      amount: tx.amount,
      detection_summary: detectionSummary,
      root_cause_diagnosis: 'Halted by pre-action compliance/stopping guardrail',
      intervention_chosen: 'NONE',
      guardrail_checks: preCheck.checks,
      previous_status: tx.status,
      new_status: newStatus,
      outcome,
      amount_recovered: 0,
      attempts_before: tx.attempts_made,
      attempts_after: tx.attempts_made,
      simulated_hour_ist: config.simulatedHourIST,
      stop_reason: preCheck.stopReason,
      timestamp: ctx.now,
    };

    return { updatedTx, auditEntry };
  }

  const checks: GuardrailCheck[] = [...preCheck.checks];

  // --- Step 2: Root-cause diagnosis -> intervention ---
  const diagnosis = diagnose(tx);

  // Unknown failure code fallback (EC-DIAG-05): escalate safely without retrying.
  if (diagnosis.intervention === 'HUMAN_ESCALATION') {
    const reason = diagnosis.rootCause;
    const updatedTx: Transaction = {
      ...tx,
      status: 'ESCALATED',
      last_intervention: 'HUMAN_ESCALATION',
      escalation_reason: reason,
      last_updated: ctx.now,
    };

    const auditEntry: AuditLogEntry = {
      audit_id: auditId,
      batch_run_id: ctx.batchRunId,
      sequence: ctx.sequence,
      entry_type: 'AGENT',
      transaction_id: tx.transaction_id,
      customer_name: tx.customer_name,
      amount: tx.amount,
      detection_summary: detectionSummary,
      root_cause_diagnosis: diagnosis.rootCause,
      intervention_chosen: 'HUMAN_ESCALATION',
      guardrail_checks: checks,
      previous_status: tx.status,
      new_status: 'ESCALATED',
      outcome: 'ESCALATED',
      amount_recovered: 0,
      attempts_before: tx.attempts_made,
      attempts_after: tx.attempts_made,
      simulated_hour_ist: config.simulatedHourIST,
      escalation_reason: reason,
      timestamp: ctx.now,
    };

    return { updatedTx, auditEntry };
  }

  // --- Step 3: IST Quiet Hours check ---
  const quietCheck = checkQuietHours(diagnosis.intervention, config);
  checks.push(quietCheck.check);

  if (quietCheck.flagged) {
    const nextDeferrals = (tx.deferral_count ?? 0) + 1;

    // Deferral cap (EC-BND-02): prevent infinite deferrals if clock never changes.
    if (nextDeferrals >= MAX_DEFERRALS) {
      const escalate = isDeferralCapEscalationEligible(tx, config);
      if (escalate) {
        const reason = `Deferral limit reached (${nextDeferrals}/${MAX_DEFERRALS}) during quiet hours — routed to Human Account Manager`;
        const updatedTx: Transaction = {
          ...tx,
          status: 'ESCALATED',
          last_intervention: diagnosis.intervention,
          quiet_hours_flagged: true,
          deferral_count: nextDeferrals,
          escalation_reason: reason,
          last_updated: ctx.now,
        };
        const auditEntry: AuditLogEntry = {
          audit_id: auditId,
          batch_run_id: ctx.batchRunId,
          sequence: ctx.sequence,
          entry_type: 'AGENT',
          transaction_id: tx.transaction_id,
          customer_name: tx.customer_name,
          amount: tx.amount,
          detection_summary: detectionSummary,
          root_cause_diagnosis: diagnosis.rootCause,
          intervention_chosen: diagnosis.intervention,
          guardrail_checks: checks,
          previous_status: tx.status,
          new_status: 'ESCALATED',
          outcome: 'ESCALATED',
          amount_recovered: 0,
          attempts_before: tx.attempts_made,
          attempts_after: tx.attempts_made,
          simulated_hour_ist: config.simulatedHourIST,
          queued_for: quietCheck.queuedFor,
          escalation_reason: reason,
          timestamp: ctx.now,
        };
        return { updatedTx, auditEntry };
      }

      const stopReason = `Deferral limit reached (${nextDeferrals}/${MAX_DEFERRALS})`;
      const updatedTx: Transaction = {
        ...tx,
        status: 'STOPPED',
        last_intervention: diagnosis.intervention,
        quiet_hours_flagged: true,
        deferral_count: nextDeferrals,
        stop_reason: stopReason,
        last_updated: ctx.now,
      };
      const auditEntry: AuditLogEntry = {
        audit_id: auditId,
        batch_run_id: ctx.batchRunId,
        sequence: ctx.sequence,
        entry_type: 'AGENT',
        transaction_id: tx.transaction_id,
        customer_name: tx.customer_name,
        amount: tx.amount,
        detection_summary: detectionSummary,
        root_cause_diagnosis: diagnosis.rootCause,
        intervention_chosen: diagnosis.intervention,
        guardrail_checks: checks,
        previous_status: tx.status,
        new_status: 'STOPPED',
        outcome: 'STOPPED',
        amount_recovered: 0,
        attempts_before: tx.attempts_made,
        attempts_after: tx.attempts_made,
        simulated_hour_ist: config.simulatedHourIST,
        queued_for: quietCheck.queuedFor,
        stop_reason: stopReason,
        timestamp: ctx.now,
      };
      return { updatedTx, auditEntry };
    }

    const updatedTx: Transaction = {
      ...tx,
      status: 'AT_RISK',
      last_intervention: diagnosis.intervention,
      quiet_hours_flagged: true,
      deferral_count: nextDeferrals,
      last_updated: ctx.now,
    };

    const auditEntry: AuditLogEntry = {
      audit_id: auditId,
      batch_run_id: ctx.batchRunId,
      sequence: ctx.sequence,
      entry_type: 'AGENT',
      transaction_id: tx.transaction_id,
      customer_name: tx.customer_name,
      amount: tx.amount,
      detection_summary: detectionSummary,
      root_cause_diagnosis: diagnosis.rootCause,
      intervention_chosen: diagnosis.intervention,
      guardrail_checks: checks,
      previous_status: tx.status,
      new_status: 'AT_RISK',
      outcome: 'OUTREACH_QUEUED',
      amount_recovered: 0,
      attempts_before: tx.attempts_made,
      attempts_after: tx.attempts_made,
      simulated_hour_ist: config.simulatedHourIST,
      queued_for: quietCheck.queuedFor,
      timestamp: ctx.now,
    };

    return { updatedTx, auditEntry };
  }

  // --- Step 4: Gateway health check for Smart Retry ---
  if (diagnosis.intervention === 'SMART_RETRY') {
    const gatewayHealth = checkGatewayHealth(config);
    if (gatewayHealth === 'DEGRADED') {
      checks.push({
        rule: 'GATEWAY_HEALTH',
        result: 'BLOCKED',
        detail: 'Gateway health check failed — retry deferred without consuming an attempt.',
      });

      const nextDeferrals = (tx.deferral_count ?? 0) + 1;

      if (nextDeferrals >= MAX_DEFERRALS) {
        const escalate = isDeferralCapEscalationEligible(tx, config);
        if (escalate) {
          const reason = `Deferral limit reached (${nextDeferrals}/${MAX_DEFERRALS}) — persistent gateway degradation`;
          const updatedTx: Transaction = {
            ...tx,
            status: 'ESCALATED',
            last_intervention: 'SMART_RETRY',
            deferral_count: nextDeferrals,
            escalation_reason: reason,
            last_updated: ctx.now,
          };
          const auditEntry: AuditLogEntry = {
            audit_id: auditId,
            batch_run_id: ctx.batchRunId,
            sequence: ctx.sequence,
            entry_type: 'AGENT',
            transaction_id: tx.transaction_id,
            customer_name: tx.customer_name,
            amount: tx.amount,
            detection_summary: detectionSummary,
            root_cause_diagnosis: diagnosis.rootCause,
            intervention_chosen: 'SMART_RETRY',
            guardrail_checks: checks,
            previous_status: tx.status,
            new_status: 'ESCALATED',
            outcome: 'ESCALATED',
            amount_recovered: 0,
            attempts_before: tx.attempts_made,
            attempts_after: tx.attempts_made,
            simulated_hour_ist: config.simulatedHourIST,
            escalation_reason: reason,
            timestamp: ctx.now,
          };
          return { updatedTx, auditEntry };
        }

        const stopReason = `Deferral limit reached (${nextDeferrals}/${MAX_DEFERRALS}) — persistent gateway degradation`;
        const updatedTx: Transaction = {
          ...tx,
          status: 'STOPPED',
          last_intervention: 'SMART_RETRY',
          deferral_count: nextDeferrals,
          stop_reason: stopReason,
          last_updated: ctx.now,
        };
        const auditEntry: AuditLogEntry = {
          audit_id: auditId,
          batch_run_id: ctx.batchRunId,
          sequence: ctx.sequence,
          entry_type: 'AGENT',
          transaction_id: tx.transaction_id,
          customer_name: tx.customer_name,
          amount: tx.amount,
          detection_summary: detectionSummary,
          root_cause_diagnosis: diagnosis.rootCause,
          intervention_chosen: 'SMART_RETRY',
          guardrail_checks: checks,
          previous_status: tx.status,
          new_status: 'STOPPED',
          outcome: 'STOPPED',
          amount_recovered: 0,
          attempts_before: tx.attempts_made,
          attempts_after: tx.attempts_made,
          simulated_hour_ist: config.simulatedHourIST,
          stop_reason: stopReason,
          timestamp: ctx.now,
        };
        return { updatedTx, auditEntry };
      }

      const updatedTx: Transaction = {
        ...tx,
        status: 'AT_RISK',
        last_intervention: 'SMART_RETRY',
        deferral_count: nextDeferrals,
        last_updated: ctx.now,
      };

      const auditEntry: AuditLogEntry = {
        audit_id: auditId,
        batch_run_id: ctx.batchRunId,
        sequence: ctx.sequence,
        entry_type: 'AGENT',
        transaction_id: tx.transaction_id,
        customer_name: tx.customer_name,
        amount: tx.amount,
        detection_summary: detectionSummary,
        root_cause_diagnosis: diagnosis.rootCause,
        intervention_chosen: 'SMART_RETRY',
        guardrail_checks: checks,
        previous_status: tx.status,
        new_status: 'AT_RISK',
        outcome: 'RETRY_DEFERRED',
        amount_recovered: 0,
        attempts_before: tx.attempts_made,
        attempts_after: tx.attempts_made,
        simulated_hour_ist: config.simulatedHourIST,
        timestamp: ctx.now,
      };

      return { updatedTx, auditEntry };
    }

    checks.push({
      rule: 'GATEWAY_HEALTH',
      result: 'PASSED',
      detail: 'Payment gateway health verified (HEALTHY).',
    });
  }

  // --- Step 5: Execute intervention & resolve outcome ---
  const newAttempts = tx.attempts_made + 1;
  const graceRetryScheduledAt =
    diagnosis.intervention === 'NUDGE_AND_GRACE_RETRY'
      ? computeGraceRetryIso(ctx.now)
      : undefined;

  const { recovered } = resolveOutcome(tx, diagnosis.intervention, ctx.rng);

  // --- Step 6: Post-attempt evaluation ---
  if (recovered) {
    const recoveredAmount = Math.round(tx.amount);
    const updatedTx: Transaction = {
      ...tx,
      status: 'RECOVERED',
      attempts_made: newAttempts,
      last_intervention: diagnosis.intervention,
      quiet_hours_flagged: false,
      last_updated: ctx.now,
    };

    const auditEntry: AuditLogEntry = {
      audit_id: auditId,
      batch_run_id: ctx.batchRunId,
      sequence: ctx.sequence,
      entry_type: 'AGENT',
      transaction_id: tx.transaction_id,
      customer_name: tx.customer_name,
      amount: tx.amount,
      detection_summary: detectionSummary,
      root_cause_diagnosis: diagnosis.rootCause,
      intervention_chosen: diagnosis.intervention,
      guardrail_checks: checks,
      previous_status: tx.status,
      new_status: 'RECOVERED',
      outcome: 'RECOVERED',
      amount_recovered: recoveredAmount,
      attempts_before: tx.attempts_made,
      attempts_after: newAttempts,
      simulated_hour_ist: config.simulatedHourIST,
      grace_retry_scheduled_at: graceRetryScheduledAt,
      timestamp: ctx.now,
    };

    return { updatedTx, auditEntry };
  }

  // Not recovered — evaluate Escalation BEFORE Max Retries stop (edge-case.md §1).
  const candidateAfterAttempt: Transaction = {
    ...tx,
    attempts_made: newAttempts,
    last_intervention: diagnosis.intervention,
    quiet_hours_flagged: false,
    last_updated: ctx.now,
  };

  const escalation = checkEscalation(candidateAfterAttempt, config);
  if (escalation) {
    checks.push(...escalation.checks);
    const updatedTx: Transaction = {
      ...candidateAfterAttempt,
      status: 'ESCALATED',
      escalation_reason: escalation.reason,
    };

    const auditEntry: AuditLogEntry = {
      audit_id: auditId,
      batch_run_id: ctx.batchRunId,
      sequence: ctx.sequence,
      entry_type: 'AGENT',
      transaction_id: tx.transaction_id,
      customer_name: tx.customer_name,
      amount: tx.amount,
      detection_summary: detectionSummary,
      root_cause_diagnosis: diagnosis.rootCause,
      intervention_chosen: diagnosis.intervention,
      guardrail_checks: checks,
      previous_status: tx.status,
      new_status: 'ESCALATED',
      outcome: 'ESCALATED',
      amount_recovered: 0,
      attempts_before: tx.attempts_made,
      attempts_after: newAttempts,
      simulated_hour_ist: config.simulatedHourIST,
      grace_retry_scheduled_at: graceRetryScheduledAt,
      escalation_reason: escalation.reason,
      timestamp: ctx.now,
    };

    return { updatedTx, auditEntry };
  }

  // Max retries post-check
  if (newAttempts >= config.maxRetries) {
    const stopReason = `Max Retries Exhausted (${newAttempts}/${config.maxRetries})`;
    checks.push({
      rule: 'MAX_RETRIES',
      result: 'BLOCKED',
      detail: `${stopReason} — transaction stopped.`,
    });

    const updatedTx: Transaction = {
      ...candidateAfterAttempt,
      status: 'STOPPED',
      stop_reason: stopReason,
    };

    const auditEntry: AuditLogEntry = {
      audit_id: auditId,
      batch_run_id: ctx.batchRunId,
      sequence: ctx.sequence,
      entry_type: 'AGENT',
      transaction_id: tx.transaction_id,
      customer_name: tx.customer_name,
      amount: tx.amount,
      detection_summary: detectionSummary,
      root_cause_diagnosis: diagnosis.rootCause,
      intervention_chosen: diagnosis.intervention,
      guardrail_checks: checks,
      previous_status: tx.status,
      new_status: 'STOPPED',
      outcome: 'STOPPED',
      amount_recovered: 0,
      attempts_before: tx.attempts_made,
      attempts_after: newAttempts,
      simulated_hour_ist: config.simulatedHourIST,
      grace_retry_scheduled_at: graceRetryScheduledAt,
      stop_reason: stopReason,
      timestamp: ctx.now,
    };

    return { updatedTx, auditEntry };
  }

  // Otherwise return to AT_RISK for the next batch run
  const updatedTx: Transaction = {
    ...candidateAfterAttempt,
    status: 'AT_RISK',
  };

  const auditEntry: AuditLogEntry = {
    audit_id: auditId,
    batch_run_id: ctx.batchRunId,
    sequence: ctx.sequence,
    entry_type: 'AGENT',
    transaction_id: tx.transaction_id,
    customer_name: tx.customer_name,
    amount: tx.amount,
    detection_summary: detectionSummary,
    root_cause_diagnosis: diagnosis.rootCause,
    intervention_chosen: diagnosis.intervention,
    guardrail_checks: checks,
    previous_status: tx.status,
    new_status: 'AT_RISK',
    outcome: 'RETRY_FAILED',
    amount_recovered: 0,
    attempts_before: tx.attempts_made,
    attempts_after: newAttempts,
    simulated_hour_ist: config.simulatedHourIST,
    grace_retry_scheduled_at: graceRetryScheduledAt,
    timestamp: ctx.now,
  };

  return { updatedTx, auditEntry };
}
