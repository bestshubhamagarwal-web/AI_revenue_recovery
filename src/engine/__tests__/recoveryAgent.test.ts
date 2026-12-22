import { describe, expect, it } from 'vitest';
import { generateSeedData } from '@/data/seedGenerator';
import { MAX_DEFERRALS } from '@/engine/guardrails';
import { evaluateTransaction, type EvaluationContext } from '@/engine/recoveryAgent';
import type { AuditLogEntry } from '@/types/audit';
import { DEFAULT_GUARDRAIL_CONFIG, type GuardrailConfig } from '@/types/config';
import type { Transaction } from '@/types/transaction';
import { createMulberry32 } from '@/utils/prng';

const FIXED_NOW = '2026-12-21T08:30:00.000Z';

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    transaction_id: 'TXN_10492',
    customer_id: 'CUST_2041',
    customer_name: 'Kaveri Logistics Pvt Ltd',
    customer_tier: 'SMB',
    amount: 12_500,
    payment_method: 'UPI',
    failure_code: 'BANK_DOWNTIME',
    attempts_made: 0,
    days_since_failure: 1,
    status: 'AT_RISK',
    opt_out: false,
    last_updated: '2026-12-20T08:30:00.000Z',
    workflow_type: 'PAYMENT_DEGRADATION',
    ...overrides,
  };
}

function makeCtx(overrides: Partial<EvaluationContext> = {}): EvaluationContext {
  return {
    batchRunId: 'BATCH_01',
    rng: () => 0.0,
    now: FIXED_NOW,
    sequence: 1,
    ...overrides,
  };
}

describe('Arch §10: Verification & Edge-Case Matrix', () => {
  it('Scenario 1 (EC-STOP-01): opt_out === true immediately halts (STOPPED), attempts unchanged', () => {
    const tx = makeTx({ opt_out: true, attempts_made: 0 });
    const { updatedTx, auditEntry } = evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, makeCtx());

    expect(updatedTx.status).toBe('STOPPED');
    expect(updatedTx.attempts_made).toBe(0);
    expect(updatedTx.stop_reason).toBe('Customer Opted Out');
    expect(auditEntry.outcome).toBe('STOPPED');
    expect(auditEntry.amount_recovered).toBe(0);
    expect(
      auditEntry.guardrail_checks.some(
        (c) => c.rule === 'OPT_OUT_COMPLIANCE' && c.result === 'BLOCKED',
      ),
    ).toBe(true);
  });

  it('Scenario 2 (EC-STOP-02): attempts_made === 3 immediately halts (STOPPED), no intervention', () => {
    const tx = makeTx({ attempts_made: 3 });
    const { updatedTx, auditEntry } = evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, makeCtx());

    expect(updatedTx.status).toBe('STOPPED');
    expect(updatedTx.attempts_made).toBe(3);
    expect(auditEntry.intervention_chosen).toBe('NONE');
    expect(auditEntry.outcome).toBe('STOPPED');
    expect(
      auditEntry.guardrail_checks.some((c) => c.rule === 'MAX_RETRIES' && c.result === 'BLOCKED'),
    ).toBe(true);
  });

  it('Scenario 3: status === RECOVERED is skipped with amount_recovered = 0 and no duplicate counting', () => {
    const tx = makeTx({ status: 'RECOVERED', amount: 45_000, attempts_made: 1 });
    const { updatedTx, auditEntry } = evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, makeCtx());

    expect(updatedTx.status).toBe('RECOVERED');
    expect(updatedTx.attempts_made).toBe(1);
    expect(auditEntry.outcome).toBe('SKIPPED');
    expect(auditEntry.amount_recovered).toBe(0);
    expect(
      auditEntry.guardrail_checks.some(
        (c) => c.rule === 'ALREADY_RECOVERED' && c.result === 'BLOCKED',
      ),
    ).toBe(true);
  });

  it('Scenario 4 (EC-DIAG-01 & EC-DIAG-02): MANDATE_EXPIRED and CARD_EXPIRED pick UPDATE_PAYMENT_METHOD_LINK, never SMART_RETRY', () => {
    for (const code of ['MANDATE_EXPIRED', 'CARD_EXPIRED'] as const) {
      const tx = makeTx({
        failure_code: code,
        payment_method: code === 'MANDATE_EXPIRED' ? 'Auto-Mandate' : 'Card',
        workflow_type: 'FAILED_SUBSCRIPTION',
      });
      const { auditEntry } = evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, makeCtx());
      expect(auditEntry.intervention_chosen).toBe('UPDATE_PAYMENT_METHOD_LINK');
      expect(auditEntry.intervention_chosen).not.toBe('SMART_RETRY');
    }
  });

  it('Scenario 5 (EC-GW-01): BANK_DOWNTIME when gatewayHealth === DEGRADED defers without consuming an attempt', () => {
    const tx = makeTx({ failure_code: 'BANK_DOWNTIME', attempts_made: 1 });
    const config: GuardrailConfig = { ...DEFAULT_GUARDRAIL_CONFIG, gatewayHealth: 'DEGRADED' };
    const { updatedTx, auditEntry } = evaluateTransaction(tx, config, makeCtx());

    expect(updatedTx.status).toBe('AT_RISK');
    expect(updatedTx.attempts_made).toBe(1);
    expect(auditEntry.outcome).toBe('RETRY_DEFERRED');
    expect(auditEntry.amount_recovered).toBe(0);
    expect(
      auditEntry.guardrail_checks.some(
        (c) => c.rule === 'GATEWAY_HEALTH' && c.result === 'BLOCKED',
      ),
    ).toBe(true);
  });

  it('Scenario 6 (EC-ESC-01): ₹75,000 transaction + failed 1st intervention routes immediately to ESCALATED', () => {
    const tx = makeTx({ amount: 75_000, customer_tier: 'Mid-Market', attempts_made: 0 });
    const { updatedTx, auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.99 }),
    );

    expect(updatedTx.status).toBe('ESCALATED');
    expect(updatedTx.attempts_made).toBe(1);
    expect(updatedTx.escalation_reason).toContain('₹75,000');
    expect(auditEntry.outcome).toBe('ESCALATED');
    expect(
      auditEntry.guardrail_checks.some(
        (c) => c.rule === 'HIGH_VALUE_ESCALATION' && c.result === 'FLAGGED',
      ),
    ).toBe(true);
  });

  it('Scenario 7 (EC-ESC-04): Enterprise account + failed intervention routes immediately to ESCALATED', () => {
    const tx = makeTx({ amount: 25_000, customer_tier: 'Enterprise', attempts_made: 0 });
    const { updatedTx, auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.99 }),
    );

    expect(updatedTx.status).toBe('ESCALATED');
    expect(updatedTx.escalation_reason).toContain('Enterprise');
    expect(
      auditEntry.guardrail_checks.some(
        (c) => c.rule === 'ENTERPRISE_ESCALATION' && c.result === 'FLAGGED',
      ),
    ).toBe(true);
  });

  it('Scenario 8 (EC-QH-08 & EC-QH-10): simulatedHourIST = 22 flags QUIET_HOURS_IST and queues outreach without consuming an attempt', () => {
    const tx = makeTx({
      failure_code: 'INSUFFICIENT_FUNDS',
      payment_method: 'UPI',
      workflow_type: 'FAILED_SUBSCRIPTION',
      attempts_made: 0,
    });
    const config: GuardrailConfig = { ...DEFAULT_GUARDRAIL_CONFIG, simulatedHourIST: 22 };
    const { updatedTx, auditEntry } = evaluateTransaction(tx, config, makeCtx());

    expect(updatedTx.status).toBe('AT_RISK');
    expect(updatedTx.attempts_made).toBe(0);
    expect(updatedTx.quiet_hours_flagged).toBe(true);
    expect(auditEntry.outcome).toBe('OUTREACH_QUEUED');
    expect(auditEntry.amount_recovered).toBe(0);
    expect(auditEntry.simulated_hour_ist).toBe(22);
    expect(auditEntry.queued_for).toContain('9:00 AM IST');
    expect(
      auditEntry.guardrail_checks.some(
        (c) => c.rule === 'QUIET_HOURS_IST' && c.result === 'FLAGGED',
      ),
    ).toBe(true);
  });

  it('Scenario 9 (EC-OUT-05): batch sum of audit amount_recovered equals exact sum of RECOVERED transaction amounts', () => {
    const seed = generateSeedData(75, 42);
    const rng = createMulberry32(99);
    const audits: AuditLogEntry[] = [];
    const updated: Transaction[] = [];

    seed.forEach((tx, idx) => {
      const res = evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, {
        batchRunId: 'BATCH_01',
        rng,
        now: FIXED_NOW,
        sequence: idx + 1,
      });
      updated.push(res.updatedTx);
      audits.push(res.auditEntry);
    });

    const recoveredTxSum = updated
      .filter((t) => t.status === 'RECOVERED')
      .reduce((sum, t) => sum + t.amount, 0);
    const auditRecoveredSum = audits.reduce((sum, a) => sum + a.amount_recovered, 0);

    expect(auditRecoveredSum).toBe(recoveredTxSum);
    expect(Number.isInteger(auditRecoveredSum)).toBe(true);
    expect(recoveredTxSum).toBeGreaterThan(0);
  });
});

describe('Engine Edge Cases & Invariants', () => {
  it('does not mutate the input transaction (immutability)', () => {
    const tx = makeTx();
    const snapshot = structuredClone(tx);
    evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, makeCtx());
    expect(tx).toEqual(snapshot);
  });

  it('EC-STOP-03: attempts_made = 2 runs final attempt and stops on failure for non-escalatable SMB', () => {
    const tx = makeTx({ attempts_made: 2, amount: 4_000, customer_tier: 'SMB' });
    const { updatedTx, auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.99 }),
    );
    expect(updatedTx.attempts_made).toBe(3);
    expect(updatedTx.status).toBe('STOPPED');
    expect(updatedTx.stop_reason).toContain('3/3');
    expect(auditEntry.outcome).toBe('STOPPED');
  });

  it('EC-STOP-06: Enterprise ₹1,00,000 with opt_out = true is STOPPED, never ESCALATED', () => {
    const tx = makeTx({ amount: 100_000, customer_tier: 'Enterprise', opt_out: true });
    const { updatedTx, auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.99 }),
    );
    expect(updatedTx.status).toBe('STOPPED');
    expect(updatedTx.stop_reason).toBe('Customer Opted Out');
    expect(auditEntry.outcome).toBe('STOPPED');
  });

  it('EC-DIAG-08: Enterprise/high-value tries automated intervention first and recovers if rng succeeds', () => {
    const tx = makeTx({ amount: 80_000, customer_tier: 'Enterprise', attempts_made: 0 });
    const { updatedTx, auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.01 }),
    );
    expect(updatedTx.status).toBe('RECOVERED');
    expect(auditEntry.amount_recovered).toBe(80_000);
  });

  it('EC-ESC-07: High-value failure on 3rd attempt escalates instead of silently stopping', () => {
    const tx = makeTx({ amount: 60_000, customer_tier: 'Mid-Market', attempts_made: 2 });
    const { updatedTx, auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.99 }),
    );
    expect(updatedTx.attempts_made).toBe(3);
    expect(updatedTx.status).toBe('ESCALATED');
    expect(auditEntry.outcome).toBe('ESCALATED');
  });

  it('EC-ESC-11: High-value deferred by quiet hours or degraded gateway stays AT_RISK (not escalated)', () => {
    const txOutreach = makeTx({
      amount: 90_000,
      customer_tier: 'Enterprise',
      failure_code: 'INSUFFICIENT_FUNDS',
      workflow_type: 'FAILED_SUBSCRIPTION',
    });
    const qh = evaluateTransaction(
      txOutreach,
      { ...DEFAULT_GUARDRAIL_CONFIG, simulatedHourIST: 22 },
      makeCtx(),
    );
    expect(qh.updatedTx.status).toBe('AT_RISK');

    const txRetry = makeTx({
      amount: 90_000,
      customer_tier: 'Enterprise',
      failure_code: 'BANK_DOWNTIME',
    });
    const gw = evaluateTransaction(
      txRetry,
      { ...DEFAULT_GUARDRAIL_CONFIG, gatewayHealth: 'DEGRADED' },
      makeCtx(),
    );
    expect(gw.updatedTx.status).toBe('AT_RISK');
  });

  it('records grace_retry_scheduled_at for INSUFFICIENT_FUNDS and human-readable detection_summary', () => {
    const tx = makeTx({
      failure_code: 'INSUFFICIENT_FUNDS',
      workflow_type: 'FAILED_SUBSCRIPTION',
      amount: 18_500,
    });
    const { auditEntry } = evaluateTransaction(
      tx,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx({ rng: () => 0.99 }),
    );
    expect(auditEntry.grace_retry_scheduled_at).toBe('2026-12-22T08:30:00.000Z');
    expect(auditEntry.detection_summary).toContain('₹18,500');
    expect(auditEntry.detection_summary).toContain('UPI');
    expect(auditEntry.root_cause_diagnosis.length).toBeGreaterThan(0);
  });

  it('enforces deferral cap (5 deferrals) for both quiet hours and degraded gateway', () => {
    // Quiet hours: SMB stops at 5th deferral, High-Value escalates at 5th deferral
    const smbQh = evaluateTransaction(
      makeTx({
        failure_code: 'INSUFFICIENT_FUNDS',
        workflow_type: 'FAILED_SUBSCRIPTION',
        amount: 3_000,
        deferral_count: MAX_DEFERRALS - 1,
      }),
      { ...DEFAULT_GUARDRAIL_CONFIG, simulatedHourIST: 22 },
      makeCtx(),
    );
    expect(smbQh.updatedTx.status).toBe('STOPPED');
    expect(smbQh.updatedTx.stop_reason).toContain('Deferral limit');

    const hvQh = evaluateTransaction(
      makeTx({
        failure_code: 'INSUFFICIENT_FUNDS',
        workflow_type: 'FAILED_SUBSCRIPTION',
        amount: 75_000,
        deferral_count: MAX_DEFERRALS - 1,
      }),
      { ...DEFAULT_GUARDRAIL_CONFIG, simulatedHourIST: 22 },
      makeCtx(),
    );
    expect(hvQh.updatedTx.status).toBe('ESCALATED');

    // Degraded gateway: SMB stops at 5th deferral, Enterprise escalates at 5th deferral
    const smbGw = evaluateTransaction(
      makeTx({
        failure_code: 'BANK_DOWNTIME',
        amount: 3_000,
        deferral_count: MAX_DEFERRALS - 1,
      }),
      { ...DEFAULT_GUARDRAIL_CONFIG, gatewayHealth: 'DEGRADED' },
      makeCtx(),
    );
    expect(smbGw.updatedTx.status).toBe('STOPPED');

    const entGw = evaluateTransaction(
      makeTx({
        failure_code: 'BANK_DOWNTIME',
        amount: 20_000,
        customer_tier: 'Enterprise',
        deferral_count: MAX_DEFERRALS - 1,
      }),
      { ...DEFAULT_GUARDRAIL_CONFIG, gatewayHealth: 'DEGRADED' },
      makeCtx(),
    );
    expect(entGw.updatedTx.status).toBe('ESCALATED');
  });

  it('escalates unknown failure codes safely without consuming an attempt', () => {
    const corrupt = makeTx({ failure_code: 'MYSTERY_CODE' as Transaction['failure_code'] });
    const { updatedTx, auditEntry } = evaluateTransaction(
      corrupt,
      DEFAULT_GUARDRAIL_CONFIG,
      makeCtx(),
    );
    expect(updatedTx.status).toBe('ESCALATED');
    expect(updatedTx.attempts_made).toBe(0);
    expect(auditEntry.intervention_chosen).toBe('HUMAN_ESCALATION');
  });
});

describe('Property Tests: Boundedness, Termination, Money Conservation & Determinism', () => {
  it('E3-05 (EC-BND-05): across 1,000 random multi-batch runs, attempts_made never decreases and never exceeds maxRetries', () => {
    for (let run = 0; run < 1_000; run++) {
      const rng = createMulberry32(1000 + run);
      let tx = makeTx({
        transaction_id: `TXN_${String(10000 + run).padStart(5, '0')}`,
        amount: Math.floor(rng() * 124_500) + 499,
        customer_tier: rng() < 0.15 ? 'Enterprise' : rng() < 0.45 ? 'Mid-Market' : 'SMB',
        attempts_made: Math.floor(rng() * 3),
        opt_out: rng() < 0.1,
        failure_code: (
          [
            'BANK_DOWNTIME',
            'SOFT_DECLINE',
            'INSUFFICIENT_FUNDS',
            'MANDATE_EXPIRED',
            'CARD_EXPIRED',
          ] as const
        )[Math.floor(rng() * 5)]!,
      });

      const config: GuardrailConfig = {
        ...DEFAULT_GUARDRAIL_CONFIG,
        simulatedHourIST: rng() < 0.25 ? 22 : 14,
        gatewayHealth: rng() < 0.25 ? 'DEGRADED' : 'HEALTHY',
      };

      for (let step = 0; step < 10; step++) {
        if (tx.status !== 'AT_RISK') break;
        const prevAttempts = tx.attempts_made;
        const { updatedTx } = evaluateTransaction(tx, config, {
          batchRunId: `BATCH_0${step + 1}`,
          rng,
          now: FIXED_NOW,
          sequence: step + 1,
        });
        expect(updatedTx.attempts_made).toBeGreaterThanOrEqual(prevAttempts);
        expect(updatedTx.attempts_made).toBeLessThanOrEqual(config.maxRetries);
        tx = updatedTx;
      }
    }
  });

  it('E3-06 & E3-07: repeated batches empty AT_RISK within maxRetries + deferralCap + 1 batches and conserve money', () => {
    let txns = generateSeedData(75, 2026);
    const rng = createMulberry32(777);
    const allAudits: AuditLogEntry[] = [];
    const maxBatches = DEFAULT_GUARDRAIL_CONFIG.maxRetries + MAX_DEFERRALS + 1;
    let seq = 1;

    for (let batch = 1; batch <= maxBatches; batch++) {
      const atRiskIds = new Set(txns.filter((t) => t.status === 'AT_RISK').map((t) => t.transaction_id));
      if (atRiskIds.size === 0) break;

      txns = txns.map((tx) => {
        if (!atRiskIds.has(tx.transaction_id)) return tx;
        const res = evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, {
          batchRunId: `BATCH_${String(batch).padStart(2, '0')}`,
          rng,
          now: FIXED_NOW,
          sequence: seq++,
        });
        allAudits.push(res.auditEntry);
        return res.updatedTx;
      });
    }

    // Queue completely drained
    expect(txns.filter((t) => t.status === 'AT_RISK')).toHaveLength(0);
    // Every transaction in terminal state
    for (const tx of txns) {
      expect(['RECOVERED', 'ESCALATED', 'STOPPED']).toContain(tx.status);
    }
    // Money conservation: sum of audit amount_recovered === sum of RECOVERED tx amounts
    const recoveredTxSum = txns
      .filter((t) => t.status === 'RECOVERED')
      .reduce((sum, t) => sum + t.amount, 0);
    const auditRecoveredSum = allAudits.reduce((sum, a) => sum + a.amount_recovered, 0);
    expect(auditRecoveredSum).toBe(recoveredTxSum);
  });

  it('E3-08: same seed + same config produces identical audit logs across reruns', () => {
    const runOnce = () => {
      const seed = generateSeedData(75, 20261221);
      const rng = createMulberry32(555);
      return seed.map(
        (tx, idx) =>
          evaluateTransaction(tx, DEFAULT_GUARDRAIL_CONFIG, {
            batchRunId: 'BATCH_01',
            rng,
            now: FIXED_NOW,
            sequence: idx + 1,
          }).auditEntry,
      );
    };

    expect(runOnce()).toEqual(runOnce());
  });
});
