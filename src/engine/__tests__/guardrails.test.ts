import { describe, expect, it } from 'vitest';
import {
  checkEscalation,
  checkPreActionGuardrails,
  checkQuietHours,
  isDeferralCapEscalationEligible,
} from '@/engine/guardrails';
import { DEFAULT_GUARDRAIL_CONFIG, type GuardrailConfig } from '@/types/config';
import type { Transaction } from '@/types/transaction';

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    transaction_id: 'TXN_10001',
    customer_id: 'CUST_2001',
    customer_name: 'Aarav Technologies Pvt Ltd',
    customer_tier: 'SMB',
    amount: 5_000,
    payment_method: 'UPI',
    failure_code: 'BANK_DOWNTIME',
    attempts_made: 0,
    days_since_failure: 1,
    status: 'AT_RISK',
    opt_out: false,
    last_updated: '2026-12-21T08:30:00.000Z',
    workflow_type: 'PAYMENT_DEGRADATION',
    ...overrides,
  };
}

describe('guardrails: checkPreActionGuardrails', () => {
  it('blocks ALREADY_RECOVERED first even if opt_out and attempts_made = 3 (EC-DATA-14)', () => {
    const tx = makeTx({ status: 'RECOVERED', opt_out: true, attempts_made: 3 });
    const res = checkPreActionGuardrails(tx, DEFAULT_GUARDRAIL_CONFIG);
    expect(res.blocked).toBe(true);
    expect(res.newStatus).toBe('RECOVERED');
    expect(res.outcome).toBe('SKIPPED');
    expect(res.checks[0]?.rule).toBe('ALREADY_RECOVERED');
    expect(res.checks[0]?.result).toBe('BLOCKED');
  });

  it('skips already terminal ESCALATED and STOPPED transactions', () => {
    const esc = checkPreActionGuardrails(makeTx({ status: 'ESCALATED' }), DEFAULT_GUARDRAIL_CONFIG);
    expect(esc.blocked).toBe(true);
    expect(esc.outcome).toBe('SKIPPED');
    expect(esc.newStatus).toBe('ESCALATED');

    const stopped = checkPreActionGuardrails(makeTx({ status: 'STOPPED' }), DEFAULT_GUARDRAIL_CONFIG);
    expect(stopped.blocked).toBe(true);
    expect(stopped.outcome).toBe('SKIPPED');
    expect(stopped.newStatus).toBe('STOPPED');
  });

  it('EC-STOP-01 & EC-DATA-13: OPT_OUT_COMPLIANCE takes precedence over MAX_RETRIES', () => {
    const tx = makeTx({ opt_out: true, attempts_made: 3 });
    const res = checkPreActionGuardrails(tx, DEFAULT_GUARDRAIL_CONFIG);
    expect(res.blocked).toBe(true);
    expect(res.newStatus).toBe('STOPPED');
    expect(res.stopReason).toBe('Customer Opted Out');
    expect(res.checks.some((c) => c.rule === 'OPT_OUT_COMPLIANCE' && c.result === 'BLOCKED')).toBe(
      true,
    );
  });

  it('EC-STOP-02 & EC-DATA-07: blocks attempts_made >= maxRetries including corrupt values like 4', () => {
    const atLimit = checkPreActionGuardrails(
      makeTx({ attempts_made: 3 }),
      DEFAULT_GUARDRAIL_CONFIG,
    );
    expect(atLimit.blocked).toBe(true);
    expect(atLimit.newStatus).toBe('STOPPED');
    expect(atLimit.stopReason).toBe('Max Retries Reached (3/3)');

    const aboveLimit = checkPreActionGuardrails(
      makeTx({ attempts_made: 4 }),
      DEFAULT_GUARDRAIL_CONFIG,
    );
    expect(aboveLimit.blocked).toBe(true);
    expect(aboveLimit.stopReason).toBe('Max Retries Reached (4/3)');

    const lowerConfig: GuardrailConfig = { ...DEFAULT_GUARDRAIL_CONFIG, maxRetries: 2 };
    const lowered = checkPreActionGuardrails(makeTx({ attempts_made: 2 }), lowerConfig);
    expect(lowered.blocked).toBe(true);
    expect(lowered.stopReason).toBe('Max Retries Reached (2/2)');
  });

  it('passes eligible AT_RISK transactions', () => {
    const res = checkPreActionGuardrails(makeTx({ attempts_made: 2 }), DEFAULT_GUARDRAIL_CONFIG);
    expect(res.blocked).toBe(false);
    expect(res.checks.every((c) => c.result === 'PASSED')).toBe(true);
  });
});

describe('guardrails: checkQuietHours (IST)', () => {
  it('EC-QH-01 & EC-QH-03: allows 9:00 AM and 7:xx PM IST', () => {
    const at9 = checkQuietHours('NUDGE_AND_GRACE_RETRY', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 9,
    });
    expect(at9.flagged).toBe(false);
    expect(at9.check.result).toBe('PASSED');

    const at19 = checkQuietHours('UPDATE_PAYMENT_METHOD_LINK', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 19.99,
    });
    expect(at19.flagged).toBe(false);
    expect(at19.check.result).toBe('PASSED');
  });

  it('EC-QH-02 & EC-QH-04: flags 8:00 AM (same day 9 AM) and 8:00 PM (next day 9 AM)', () => {
    const at8 = checkQuietHours('NUDGE_AND_GRACE_RETRY', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 8,
    });
    expect(at8.flagged).toBe(true);
    expect(at8.check.result).toBe('FLAGGED');
    expect(at8.queuedFor).toContain('same day');

    const at20 = checkQuietHours('UPDATE_PAYMENT_METHOD_LINK', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 20,
    });
    expect(at20.flagged).toBe(true);
    expect(at20.check.result).toBe('FLAGGED');
    expect(at20.queuedFor).toContain('next day');
  });

  it('flags midnight (same day) and 23:00 (next day)', () => {
    const at0 = checkQuietHours('NUDGE_AND_GRACE_RETRY', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 0,
    });
    expect(at0.flagged).toBe(true);
    expect(at0.queuedFor).toContain('same day');

    const at23 = checkQuietHours('NUDGE_AND_GRACE_RETRY', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 23,
    });
    expect(at23.flagged).toBe(true);
    expect(at23.queuedFor).toContain('next day');
  });

  it('skips quiet-hours flagging for non-outreach SMART_RETRY even at 10:30 PM IST', () => {
    const res = checkQuietHours('SMART_RETRY', {
      ...DEFAULT_GUARDRAIL_CONFIG,
      simulatedHourIST: 22.5,
    });
    expect(res.flagged).toBe(false);
    expect(res.check.result).toBe('PASSED');
    expect(res.check.detail).toContain('N/A');
  });
});

describe('guardrails: checkEscalation', () => {
  it('EC-ESC-01 & EC-ESC-02: escalates at ₹50,000 and does not escalate SMB at ₹49,999', () => {
    const atThreshold = checkEscalation(
      makeTx({ amount: 50_000, attempts_made: 1, customer_tier: 'Mid-Market' }),
      DEFAULT_GUARDRAIL_CONFIG,
    );
    expect(atThreshold).not.toBeNull();
    expect(atThreshold?.checks.map((c) => c.rule)).toEqual(['HIGH_VALUE_ESCALATION']);

    const belowThreshold = checkEscalation(
      makeTx({ amount: 49_999, attempts_made: 1, customer_tier: 'SMB' }),
      DEFAULT_GUARDRAIL_CONFIG,
    );
    expect(belowThreshold).toBeNull();
  });

  it('EC-ESC-04: escalates Enterprise below threshold when toggle is on, skips when off', () => {
    const tx = makeTx({ amount: 12_000, attempts_made: 1, customer_tier: 'Enterprise' });
    const on = checkEscalation(tx, { ...DEFAULT_GUARDRAIL_CONFIG, escalateEnterpriseOnFail: true });
    expect(on?.checks.map((c) => c.rule)).toEqual(['ENTERPRISE_ESCALATION']);

    const off = checkEscalation(tx, {
      ...DEFAULT_GUARDRAIL_CONFIG,
      escalateEnterpriseOnFail: false,
    });
    expect(off).toBeNull();
  });

  it('EC-ESC-06: records both rules when high-value and Enterprise both apply', () => {
    const tx = makeTx({ amount: 78_000, attempts_made: 1, customer_tier: 'Enterprise' });
    const res = checkEscalation(tx, DEFAULT_GUARDRAIL_CONFIG);
    expect(res).not.toBeNull();
    expect(res?.checks.map((c) => c.rule)).toEqual([
      'HIGH_VALUE_ESCALATION',
      'ENTERPRISE_ESCALATION',
    ]);
    expect(res?.reason).toContain('₹78,000');
    expect(res?.reason).toContain('Enterprise');
  });

  it('evaluates deferral-cap escalation eligibility accurately', () => {
    expect(
      isDeferralCapEscalationEligible(makeTx({ amount: 50_000 }), DEFAULT_GUARDRAIL_CONFIG),
    ).toBe(true);
    expect(
      isDeferralCapEscalationEligible(
        makeTx({ amount: 5_000, customer_tier: 'Enterprise' }),
        DEFAULT_GUARDRAIL_CONFIG,
      ),
    ).toBe(true);
    expect(
      isDeferralCapEscalationEligible(
        makeTx({ amount: 5_000, customer_tier: 'SMB' }),
        DEFAULT_GUARDRAIL_CONFIG,
      ),
    ).toBe(false);
  });
});
