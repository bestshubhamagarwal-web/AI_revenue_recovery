import { describe, expect, it } from 'vitest';
import { diagnose } from '@/engine/diagnosis';
import {
  RECOVERY_PROBABILITIES,
  checkGatewayHealth,
  resolveOutcome,
} from '@/engine/gatewaySimulator';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';
import type { FailureCode, Transaction } from '@/types/transaction';

function makeTx(failureCode: FailureCode): Transaction {
  return {
    transaction_id: 'TXN_10010',
    customer_id: 'CUST_2010',
    customer_name: 'Deccan Foods & Spices',
    customer_tier: 'Mid-Market',
    amount: 15_000,
    payment_method: 'Card',
    failure_code: failureCode,
    attempts_made: 0,
    days_since_failure: 2,
    status: 'AT_RISK',
    opt_out: false,
    last_updated: '2026-12-21T08:30:00.000Z',
    workflow_type: 'FAILED_SUBSCRIPTION',
  };
}

describe('diagnosis: diagnose()', () => {
  it('EC-DIAG-03: maps BANK_DOWNTIME and SOFT_DECLINE to SMART_RETRY', () => {
    expect(diagnose(makeTx('BANK_DOWNTIME')).intervention).toBe('SMART_RETRY');
    expect(diagnose(makeTx('SOFT_DECLINE')).intervention).toBe('SMART_RETRY');
  });

  it('maps INSUFFICIENT_FUNDS to NUDGE_AND_GRACE_RETRY', () => {
    const res = diagnose(makeTx('INSUFFICIENT_FUNDS'));
    expect(res.intervention).toBe('NUDGE_AND_GRACE_RETRY');
    expect(res.allowsBlindRetry).toBe(false);
  });

  it('EC-DIAG-01 & EC-DIAG-02: maps MANDATE_EXPIRED and CARD_EXPIRED to UPDATE_PAYMENT_METHOD_LINK (never SMART_RETRY)', () => {
    const mandate = diagnose(makeTx('MANDATE_EXPIRED'));
    expect(mandate.intervention).toBe('UPDATE_PAYMENT_METHOD_LINK');
    expect(mandate.intervention).not.toBe('SMART_RETRY');
    expect(mandate.allowsBlindRetry).toBe(false);

    const card = diagnose(makeTx('CARD_EXPIRED'));
    expect(card.intervention).toBe('UPDATE_PAYMENT_METHOD_LINK');
    expect(card.intervention).not.toBe('SMART_RETRY');
    expect(card.allowsBlindRetry).toBe(false);
  });

  it('falls back to HUMAN_ESCALATION for an unknown failure_code', () => {
    const corrupt = {
      ...makeTx('SOFT_DECLINE'),
      failure_code: 'CORRUPT_CODE' as FailureCode,
    };
    const res = diagnose(corrupt);
    expect(res.intervention).toBe('HUMAN_ESCALATION');
    expect(res.rootCause).toContain('Unclassified');
  });
});

describe('gatewaySimulator: checkGatewayHealth & resolveOutcome', () => {
  it('returns configured gateway health', () => {
    expect(checkGatewayHealth({ ...DEFAULT_GUARDRAIL_CONFIG, gatewayHealth: 'HEALTHY' })).toBe(
      'HEALTHY',
    );
    expect(checkGatewayHealth({ ...DEFAULT_GUARDRAIL_CONFIG, gatewayHealth: 'DEGRADED' })).toBe(
      'DEGRADED',
    );
  });

  it('EC-OUT-01: respects strict rng() < p boundary for all failure codes', () => {
    for (const [code, p] of Object.entries(RECOVERY_PROBABILITIES) as [FailureCode, number][]) {
      const tx = makeTx(code);
      const intervention = diagnose(tx).intervention;

      // Exact boundary fails
      expect(resolveOutcome(tx, intervention, () => p).recovered).toBe(false);
      // Just below boundary succeeds
      expect(resolveOutcome(tx, intervention, () => p - 0.0001).recovered).toBe(true);
    }
  });

  it('returns recovered = false for NONE or HUMAN_ESCALATION', () => {
    const tx = makeTx('BANK_DOWNTIME');
    expect(resolveOutcome(tx, 'NONE', () => 0)).toEqual({ recovered: false, probability: 0 });
    expect(resolveOutcome(tx, 'HUMAN_ESCALATION', () => 0)).toEqual({
      recovered: false,
      probability: 0,
    });
  });
});
