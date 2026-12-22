import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditTrailDrawer } from '@/components/audit/AuditTrailDrawer';
import { selectAuditForTx, selectKpis, useRecoveryStore } from '@/store';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';
import { TERMINAL_STATUSES } from '@/types/transaction';
import {
  AUDIT_CSV_HEADERS,
  exportAuditCSV,
  exportAuditJSON,
  type AuditExportJsonPayload,
} from '@/utils/exporters';

describe('Phase 9: End-to-End Demo Scenario Verification (E9-01 .. E9-09)', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({
      ...DEFAULT_GUARDRAIL_CONFIG,
      batchSpeedMs: 0,
    });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('executes the complete 8-step demo scenario and satisfies all 4 core criteria', async () => {
    // -------------------------------------------------------------------------
    // Step 1 (E9-01): Baseline load
    // -------------------------------------------------------------------------
    const baseline = useRecoveryStore.getState();
    expect(baseline.transactions).toHaveLength(75);
    expect(baseline.initialAtRiskTotal).toBeGreaterThan(0);

    const preSeededOptOuts = baseline.transactions.filter((tx) => tx.opt_out);
    const preSeededMaxRetries = baseline.transactions.filter((tx) => tx.attempts_made >= 3);
    expect(preSeededOptOuts.length).toBeGreaterThan(0);
    expect(preSeededMaxRetries.length).toBeGreaterThan(0);

    const baselineKpis = selectKpis(baseline);
    expect(baselineKpis.atRiskCount).toBe(75);
    expect(baselineKpis.recoveredAmount).toBe(0);
    expect(baselineKpis.recoveredCount).toBe(0);

    // -------------------------------------------------------------------------
    // Step 2 (E9-02): Batch #1 — Business hours (2:00 PM IST), Healthy gateway
    // -------------------------------------------------------------------------
    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const afterBatch1 = useRecoveryStore.getState();
    const kpis1 = selectKpis(afterBatch1);
    expect(kpis1.recoveredAmount).toBeGreaterThan(0);
    expect(kpis1.recoveredCount).toBeGreaterThan(0);

    // All pre-seeded opt-out and max-retry transactions are immediately STOPPED
    for (const tx of preSeededOptOuts) {
      const updated = afterBatch1.transactions.find((t) => t.transaction_id === tx.transaction_id);
      expect(updated?.status).toBe('STOPPED');
      expect(updated?.attempts_made).toBe(tx.attempts_made);
    }
    for (const tx of preSeededMaxRetries) {
      const updated = afterBatch1.transactions.find((t) => t.transaction_id === tx.transaction_id);
      expect(updated?.status).toBe('STOPPED');
      expect(updated?.attempts_made).toBe(tx.attempts_made);
    }

    // High-value (₹50k+) or Enterprise failures are ESCALATED
    const escalatedAfterBatch1 = afterBatch1.transactions.filter((t) => t.status === 'ESCALATED');
    expect(escalatedAfterBatch1.length).toBeGreaterThan(0);
    for (const esc of escalatedAfterBatch1) {
      const qualifies = esc.amount >= 50000 || esc.customer_tier === 'Enterprise';
      expect(qualifies).toBe(true);
      expect(esc.opt_out).toBe(false);
    }

    // Money reconciliation after Batch #1
    const auditRecoveredSum1 = afterBatch1.auditLogs.reduce(
      (sum, entry) => sum + entry.amount_recovered,
      0,
    );
    expect(kpis1.recoveredAmount).toBe(auditRecoveredSum1);

    // -------------------------------------------------------------------------
    // Step 3 (E9-03): Audit drill-down on an escalated Enterprise / high-value tx
    // -------------------------------------------------------------------------
    const targetEscalated =
      escalatedAfterBatch1.find((t) => t.customer_tier === 'Enterprise' && t.amount >= 50000) ??
      escalatedAfterBatch1.find((t) => t.customer_tier === 'Enterprise') ??
      escalatedAfterBatch1[0]!;

    useRecoveryStore.getState().selectTransaction(targetEscalated.transaction_id);
    const { unmount } = render(<AuditTrailDrawer />);

    expect(screen.getByText(targetEscalated.transaction_id)).toBeInTheDocument();
    expect(screen.getByText(/Detection/i)).toBeInTheDocument();
    expect(screen.getByText(/Root Cause Diagnosis/i)).toBeInTheDocument();
    expect(screen.getByText(/Intervention Chosen/i)).toBeInTheDocument();
    expect(screen.getByText(/Guardrail Checks/i)).toBeInTheDocument();

    const singleTxEntries = selectAuditForTx(
      afterBatch1,
      targetEscalated.transaction_id,
    );
    expect(singleTxEntries.length).toBeGreaterThan(0);
    const singleJson = JSON.parse(
      exportAuditJSON(singleTxEntries, kpis1, afterBatch1.config),
    ) as AuditExportJsonPayload;
    expect(singleJson.audit_logs.every((e) => e.transaction_id === targetEscalated.transaction_id)).toBe(
      true,
    );
    unmount();
    useRecoveryStore.getState().selectTransaction(null);

    // -------------------------------------------------------------------------
    // Step 4 (E9-04): Quiet hours test (10:30 PM IST) → Batch #2
    // -------------------------------------------------------------------------
    useRecoveryStore.getState().updateConfig({ simulatedHourIST: 22.5, gatewayHealth: 'HEALTHY' });
    const auditCountBeforeBatch2 = useRecoveryStore.getState().auditLogs.length;

    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const afterBatch2 = useRecoveryStore.getState();
    const batch2Entries = afterBatch2.auditLogs.slice(auditCountBeforeBatch2);
    const quietFlagged = batch2Entries.filter((entry) =>
      entry.guardrail_checks.some(
        (c) => c.rule === 'QUIET_HOURS_IST' && c.result === 'FLAGGED',
      ),
    );
    expect(quietFlagged.length).toBeGreaterThan(0);
    for (const entry of quietFlagged) {
      expect(entry.outcome).toBe('OUTREACH_QUEUED');
      expect(entry.attempts_after).toBe(entry.attempts_before);
    }

    // -------------------------------------------------------------------------
    // Step 5 (E9-05): Gateway degradation test (DEGRADED)
    // -------------------------------------------------------------------------
    // Note: if all Smart Retry txns already resolved in Batches #1–#2, E9-05 is also
    // verified in its own dedicated test below against the full 75-tx seed.
    const remainingSmartRetry = useRecoveryStore
      .getState()
      .transactions.filter(
        (t) =>
          t.status === 'AT_RISK' &&
          !t.opt_out &&
          t.attempts_made < 3 &&
          (t.failure_code === 'BANK_DOWNTIME' || t.failure_code === 'SOFT_DECLINE'),
      );
    useRecoveryStore.getState().updateConfig({ simulatedHourIST: 14, gatewayHealth: 'DEGRADED' });
    const auditCountBeforeBatch3 = useRecoveryStore.getState().auditLogs.length;

    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const afterBatch3 = useRecoveryStore.getState();
    const batch3Entries = afterBatch3.auditLogs.slice(auditCountBeforeBatch3);
    const deferredRetries = batch3Entries.filter((entry) => entry.outcome === 'RETRY_DEFERRED');
    if (remainingSmartRetry.length > 0) {
      expect(deferredRetries.length).toBeGreaterThan(0);
    }
    for (const entry of deferredRetries) {
      expect(entry.attempts_after).toBe(entry.attempts_before);
      expect(entry.amount_recovered).toBe(0);
    }

    // -------------------------------------------------------------------------
    // Step 6 (E9-06): Opt-out compliance test on an AT_RISK row
    // -------------------------------------------------------------------------
    useRecoveryStore.getState().updateConfig({ simulatedHourIST: 14, gatewayHealth: 'HEALTHY' });
    const atRiskForOptOut = useRecoveryStore
      .getState()
      .transactions.find((t) => t.status === 'AT_RISK' && !t.opt_out);
    expect(atRiskForOptOut).toBeDefined();

    const optOutTxId = atRiskForOptOut!.transaction_id;
    const attemptsBeforeOptOut = atRiskForOptOut!.attempts_made;
    useRecoveryStore.getState().toggleOptOut(optOutTxId);

    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const afterBatch4 = useRecoveryStore.getState();
    const optOutTxAfter = afterBatch4.transactions.find((t) => t.transaction_id === optOutTxId);
    expect(optOutTxAfter?.status).toBe('STOPPED');
    expect(optOutTxAfter?.attempts_made).toBe(attemptsBeforeOptOut);
    const optOutAudit = selectAuditForTx(afterBatch4, optOutTxId).at(-1);
    expect(optOutAudit?.outcome).toBe('STOPPED');
    expect(
      optOutAudit?.guardrail_checks.some(
        (c) => c.rule === 'OPT_OUT_COMPLIANCE' && c.result === 'BLOCKED',
      ),
    ).toBe(true);

    // -------------------------------------------------------------------------
    // Step 7 (E9-07): Bounded recovery — run until AT_RISK queue is empty
    // -------------------------------------------------------------------------
    let safetyCounter = 0;
    while (
      useRecoveryStore.getState().transactions.some((t) => t.status === 'AT_RISK') &&
      safetyCounter < 10
    ) {
      safetyCounter += 1;
      await act(async () => {
        await useRecoveryStore.getState().runBatch();
      });
    }

    const finalState = useRecoveryStore.getState();
    const finalKpis = selectKpis(finalState);

    // Queue is completely drained; every transaction is in a terminal state
    expect(finalKpis.atRiskCount).toBe(0);
    expect(finalState.transactions.every((t) => TERMINAL_STATUSES.includes(t.status))).toBe(true);

    // No transaction exceeds maxRetries (3)
    expect(finalState.transactions.every((t) => t.attempts_made <= finalState.config.maxRetries)).toBe(
      true,
    );

    // No RECOVERED transaction was ever re-processed or double-counted
    const recoveredTxs = finalState.transactions.filter((t) => t.status === 'RECOVERED');
    const sumRecoveredTxAmounts = recoveredTxs.reduce((s, t) => s + t.amount, 0);
    const sumAuditRecoveredAmounts = finalState.auditLogs.reduce(
      (s, e) => s + e.amount_recovered,
      0,
    );
    expect(finalKpis.recoveredAmount).toBe(sumRecoveredTxAmounts);
    expect(finalKpis.recoveredAmount).toBe(sumAuditRecoveredAmounts);

    // -------------------------------------------------------------------------
    // Step 8 (E9-08): Compliance export (full CSV + JSON)
    // -------------------------------------------------------------------------
    const csv = exportAuditCSV(finalState.auditLogs);
    const csvLines = csv.replace(/^\uFEFF/, '').split('\r\n');
    expect(csvLines[0]).toBe(AUDIT_CSV_HEADERS.join(','));
    expect(csvLines.length - 1).toBe(finalState.auditLogs.length);

    const jsonStr = exportAuditJSON(finalState.auditLogs, finalKpis, finalState.config);
    const parsedJson = JSON.parse(jsonStr) as AuditExportJsonPayload;
    expect(parsedJson.summary.total_events_evaluated).toBe(finalState.auditLogs.length);
    expect(parsedJson.summary.total_revenue_recovered_inr).toBe(finalKpis.recoveredAmount);
    expect(parsedJson.summary.recovery_rate_percent).toBe(finalKpis.recoveryRatePercent);
    expect(parsedJson.summary.escalated_count).toBe(finalKpis.escalatedCount);
    expect(parsedJson.summary.stopped_opt_out_count).toBe(finalKpis.stoppedOptOutCount);
    expect(parsedJson.summary.stopped_max_retries_count).toBe(finalKpis.stoppedMaxRetriesCount);
  });

  it('E9-05: Degraded gateway defers BANK_DOWNTIME and SOFT_DECLINE retries without consuming attempts', async () => {
    useRecoveryStore.getState().updateConfig({
      simulatedHourIST: 14,
      gatewayHealth: 'DEGRADED',
      batchSpeedMs: 0,
    });

    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const state = useRecoveryStore.getState();
    const deferredRetries = state.auditLogs.filter((entry) => entry.outcome === 'RETRY_DEFERRED');
    expect(deferredRetries.length).toBeGreaterThan(0);
    for (const entry of deferredRetries) {
      expect(entry.intervention_chosen).toBe('SMART_RETRY');
      expect(entry.attempts_after).toBe(entry.attempts_before);
      expect(entry.amount_recovered).toBe(0);
      expect(entry.new_status).toBe('AT_RISK');
    }
  });

  it('E9-09: Reset & replay produces identical final ₹ recovered (deterministic seed)', async () => {
    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });
    const firstRunRecovered = selectKpis(useRecoveryStore.getState()).recoveredAmount;
    const firstRunCount = selectKpis(useRecoveryStore.getState()).recoveredCount;

    // Reset and replay with identical config
    useRecoveryStore.getState().resetData(75, 20261221);
    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });
    const secondRunRecovered = selectKpis(useRecoveryStore.getState()).recoveredAmount;
    const secondRunCount = selectKpis(useRecoveryStore.getState()).recoveredCount;

    expect(secondRunRecovered).toBe(firstRunRecovered);
    expect(secondRunCount).toBe(firstRunCount);
  });
});
