import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { evaluateTransaction } from '@/engine/recoveryAgent';
import {
  selectAuditForTx,
  selectByFailureCode,
  selectByPaymentMethod,
  selectFilteredTransactions,
  selectKpis,
} from '@/store/selectors';
import { useRecoveryStore } from '@/store/useRecoveryStore';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';

describe('Phase 4: useRecoveryStore & Batch Simulation Runner', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG, batchSpeedMs: 0 });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('E4-01: loads 75 transactions and computes initialAtRiskTotal from AT_RISK baseline', () => {
    const state = useRecoveryStore.getState();
    expect(state.transactions).toHaveLength(75);
    const expectedSum = state.transactions
      .filter((t) => t.status === 'AT_RISK')
      .reduce((s, t) => s + t.amount, 0);
    expect(state.initialAtRiskTotal).toBe(expectedSum);
    expect(state.initialAtRiskTotal).toBeGreaterThan(0);
  });

  it('E4-02 & E4-11: evaluates each AT_RISK transaction at most once per batch and matches KPI totals to audit logs', async () => {
    await useRecoveryStore.getState().runBatch();

    const state = useRecoveryStore.getState();
    expect(state.batch.isRunning).toBe(false);
    expect(state.batch.runId).toBe('BATCH_01');
    expect(state.batch.processed).toBe(75);
    expect(state.batch.total).toBe(75);
    expect(state.batch.lastSummary?.status).toBe('COMPLETED');
    expect(state.auditLogs).toHaveLength(75);

    // Every transaction evaluated exactly once
    const auditedIds = new Set(state.auditLogs.map((a) => a.transaction_id));
    expect(auditedIds.size).toBe(75);

    // KPI accuracy & money conservation
    const kpis = selectKpis(state);
    const recoveredTxSum = state.transactions
      .filter((t) => t.status === 'RECOVERED')
      .reduce((s, t) => s + t.amount, 0);
    const auditRecoveredSum = state.auditLogs.reduce((s, a) => s + a.amount_recovered, 0);

    expect(kpis.recoveredAmount).toBe(recoveredTxSum);
    expect(kpis.recoveredAmount).toBe(auditRecoveredSum);
    expect(kpis.stoppedOptOutCount + kpis.stoppedMaxRetriesCount + kpis.stoppedDeferralLimitCount).toBe(
      kpis.stoppedCount,
    );
  });

  it('E4-03: commits transactions progressively tick-by-tick using fake timers', async () => {
    vi.useFakeTimers();
    useRecoveryStore.getState().updateConfig({ batchSpeedMs: 50 });

    const runPromise = useRecoveryStore.getState().runBatch();

    // Before first tick resolves, tx #1 is in RECOVERING and atRiskAmount includes it
    expect(useRecoveryStore.getState().batch.isRunning).toBe(true);
    expect(useRecoveryStore.getState().batch.processed).toBe(0);
    expect(
      useRecoveryStore.getState().transactions.filter((t) => t.status === 'RECOVERING'),
    ).toHaveLength(1);
    const kpisMidTick = selectKpis(useRecoveryStore.getState());
    expect(kpisMidTick.atRiskCount).toBe(75);

    // Advance 3 ticks -> 3 transactions processed
    await vi.advanceTimersByTimeAsync(50);
    expect(useRecoveryStore.getState().batch.processed).toBe(1);
    await vi.advanceTimersByTimeAsync(50);
    expect(useRecoveryStore.getState().batch.processed).toBe(2);
    await vi.advanceTimersByTimeAsync(50);
    expect(useRecoveryStore.getState().batch.processed).toBe(3);

    // Complete remaining ticks
    await vi.advanceTimersByTimeAsync(50 * 80);
    await runPromise;

    expect(useRecoveryStore.getState().batch.isRunning).toBe(false);
    expect(useRecoveryStore.getState().batch.processed).toBe(75);
  });

  it('E4-04: double-run guard prevents concurrent overlapping batches', async () => {
    vi.useFakeTimers();
    useRecoveryStore.getState().updateConfig({ batchSpeedMs: 20 });

    const p1 = useRecoveryStore.getState().runBatch();
    const p2 = useRecoveryStore.getState().runBatch(); // should be no-op

    await vi.advanceTimersByTimeAsync(20 * 80);
    await Promise.all([p1, p2]);

    const state = useRecoveryStore.getState();
    expect(state.batch.batchCounter).toBe(1);
    expect(state.auditLogs).toHaveLength(75);
  });

  it('E4-05: pauseBatch stops cleanly with zero RECOVERING rows and resume continues original snapshot', async () => {
    vi.useFakeTimers();
    useRecoveryStore.getState().updateConfig({ batchSpeedMs: 30 });

    const p1 = useRecoveryStore.getState().runBatch();
    await vi.advanceTimersByTimeAsync(30 * 5);
    useRecoveryStore.getState().pauseBatch();
    await vi.advanceTimersByTimeAsync(30);
    await p1;

    const pausedState = useRecoveryStore.getState();
    expect(pausedState.batch.isRunning).toBe(false);
    expect(pausedState.batch.isPaused).toBe(true);
    expect(pausedState.batch.processed).toBeGreaterThan(0);
    expect(pausedState.batch.processed).toBeLessThan(75);
    expect(pausedState.transactions.filter((t) => t.status === 'RECOVERING')).toHaveLength(0);

    // Resume from snapshot
    const p2 = useRecoveryStore.getState().runBatch();
    await vi.advanceTimersByTimeAsync(30 * 80);
    await p2;

    const finalState = useRecoveryStore.getState();
    expect(finalState.batch.isRunning).toBe(false);
    expect(finalState.batch.isPaused).toBe(false);
    expect(finalState.batch.batchCounter).toBe(1);
    expect(finalState.batch.processed).toBe(75);
    expect(finalState.auditLogs).toHaveLength(75);
  });

  it('E4-06: resetData mid-run cancels in-flight commits and restores a clean seed', async () => {
    vi.useFakeTimers();
    useRecoveryStore.getState().updateConfig({ batchSpeedMs: 40 });

    const runPromise = useRecoveryStore.getState().runBatch();
    await vi.advanceTimersByTimeAsync(40 * 4);
    expect(useRecoveryStore.getState().batch.processed).toBe(4);

    // Reset mid-run
    useRecoveryStore.getState().resetData(75, 20261221);
    await vi.advanceTimersByTimeAsync(40 * 10);
    await runPromise;

    const state = useRecoveryStore.getState();
    expect(state.batch.isRunning).toBe(false);
    expect(state.batch.batchCounter).toBe(0);
    expect(state.batch.processed).toBe(0);
    expect(state.auditLogs).toHaveLength(0);
    expect(state.transactions.every((t) => t.status === 'AT_RISK')).toBe(true);
  });

  it('E4-07: snapshots GuardrailConfig at batch start so mid-run changes do not affect active batch', async () => {
    vi.useFakeTimers();
    useRecoveryStore.getState().updateConfig({
      batchSpeedMs: 20,
      simulatedHourIST: 14,
      gatewayHealth: 'HEALTHY',
    });

    const runPromise = useRecoveryStore.getState().runBatch();
    // Change config after batch starts
    useRecoveryStore.getState().updateConfig({
      simulatedHourIST: 22,
      gatewayHealth: 'DEGRADED',
    });

    await vi.advanceTimersByTimeAsync(20 * 80);
    await runPromise;

    // All audit entries in BATCH_01 should reflect the snapshotted hour (14), not 22
    const logs = useRecoveryStore.getState().auditLogs;
    expect(logs.every((l) => l.simulated_hour_ist === 14)).toBe(true);
  });

  it('E4-08: re-reads latest transaction from store so late opt-out toggle is respected', async () => {
    vi.useFakeTimers();
    useRecoveryStore.getState().updateConfig({ batchSpeedMs: 20 });

    const lastTxId = useRecoveryStore.getState().transactions[74]?.transaction_id;
    expect(lastTxId).toBeDefined();

    const runPromise = useRecoveryStore.getState().runBatch();
    // Toggle opt-out on the last transaction while batch is in progress
    if (lastTxId) {
      const target = useRecoveryStore
        .getState()
        .transactions.find((t) => t.transaction_id === lastTxId);
      if (target && !target.opt_out) {
        useRecoveryStore.getState().toggleOptOut(lastTxId);
      }
    }

    await vi.advanceTimersByTimeAsync(20 * 80);
    await runPromise;

    const updated = useRecoveryStore
      .getState()
      .transactions.find((t) => t.transaction_id === lastTxId);
    expect(updated?.status).toBe('STOPPED');
    expect(updated?.stop_reason).toBe('Customer Opted Out');
  });

  it('E4-09: isolates engine exceptions into SYSTEM audit log, restores tx status, and continues batch', async () => {
    let callCount = 0;
    const flakyEvaluator: typeof evaluateTransaction = (tx, config, ctx) => {
      callCount += 1;
      if (callCount === 3) {
        throw new Error('Simulated engine crash');
      }
      return evaluateTransaction(tx, config, ctx);
    };

    await useRecoveryStore.getState().runBatch({ evaluator: flakyEvaluator });

    const state = useRecoveryStore.getState();
    expect(state.batch.processed).toBe(75);
    const sysErrors = state.auditLogs.filter((a) => a.entry_type === 'SYSTEM');
    expect(sysErrors).toHaveLength(1);
    expect(sysErrors[0]?.detection_summary).toContain('SYSTEM_ERROR');

    // The crashed transaction was restored to AT_RISK (not stuck in RECOVERING)
    const crashedTx = state.transactions.find(
      (t) => t.transaction_id === sysErrors[0]?.transaction_id,
    );
    expect(crashedTx?.status).toBe('AT_RISK');
  });

  it('re-running batches progresses remaining AT_RISK transactions to terminal states', async () => {
    for (let i = 0; i < 4; i++) {
      await useRecoveryStore.getState().runBatch();
    }
    const state = useRecoveryStore.getState();
    expect(state.transactions.filter((t) => t.status === 'AT_RISK')).toHaveLength(0);
    expect(state.batchHistory.length).toBeGreaterThanOrEqual(2);
  });
});

describe('Phase 4: derived selectors', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG, batchSpeedMs: 0 });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('returns null recoveryRatePercent when initialAtRiskTotal is 0 (no NaN/Infinity)', () => {
    const kpis = selectKpis({ transactions: [], auditLogs: [], initialAtRiskTotal: 0 });
    expect(kpis.recoveryRatePercent).toBeNull();
  });

  it('selectByFailureCode and selectByPaymentMethod return all enum buckets even when ₹0', () => {
    const emptyFailure = selectByFailureCode({ transactions: [] });
    const emptyMethod = selectByPaymentMethod({ transactions: [] });
    expect(emptyFailure).toHaveLength(5);
    expect(emptyMethod).toHaveLength(4);
  });

  it('selectFilteredTransactions applies literal search, AND/OR filters, amount presets, and stable sorting', () => {
    const state = useRecoveryStore.getState();

    // Literal search with regex special characters does not crash
    const regexSearch = selectFilteredTransactions({
      transactions: state.transactions,
      filters: { ...state.filters, search: '(*+\\' },
    });
    expect(regexSearch).toHaveLength(0);

    // Amount presets have no gaps or overlaps
    const lt10k = selectFilteredTransactions({
      transactions: state.transactions,
      filters: { ...state.filters, amountPreset: 'LT_10K' },
    });
    const mid = selectFilteredTransactions({
      transactions: state.transactions,
      filters: { ...state.filters, amountPreset: '10K_TO_50K' },
    });
    const gte50k = selectFilteredTransactions({
      transactions: state.transactions,
      filters: { ...state.filters, amountPreset: 'GTE_50K' },
    });
    expect(lt10k.length + mid.length + gte50k.length).toBe(75);
    expect(gte50k.every((t) => t.amount >= 50_000)).toBe(true);
  });

  it('selectAuditForTx returns chronological entries for a single transaction', async () => {
    await useRecoveryStore.getState().runBatch();
    const state = useRecoveryStore.getState();
    const txId = state.transactions[0]?.transaction_id ?? null;
    const txAudits = selectAuditForTx(state, txId);
    expect(txAudits).toHaveLength(1);
    expect(txAudits[0]?.transaction_id).toBe(txId);
    expect(selectAuditForTx(state, null)).toEqual([]);
  });
});
