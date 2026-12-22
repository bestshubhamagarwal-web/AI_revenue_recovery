import { create } from 'zustand';
import {
  DEFAULT_SEED_COUNT,
  DEFAULT_SEED_VALUE,
  generateSeedData,
} from '@/data/seedGenerator';
import { evaluateTransaction } from '@/engine/recoveryAgent';
import type { AuditLogEntry } from '@/types/audit';
import {
  DEFAULT_GUARDRAIL_CONFIG,
  EMPTY_BATCH_METRICS,
  type BatchMetrics,
  type BatchRunSummary,
  type GuardrailConfig,
} from '@/types/config';
import { TERMINAL_STATUSES, type Transaction } from '@/types/transaction';
import { createMulberry32, type Rng } from '@/utils/prng';
import { DEFAULT_FILTERS, type TransactionFilters } from './selectors';

export interface BatchState {
  isRunning: boolean;
  isPaused: boolean;
  runId: string | null;
  batchCounter: number;
  processed: number;
  total: number;
  currentTxId: string | null;
  recoveredThisRun: number;
  lastSummary: BatchRunSummary | null;
}

export interface RunBatchOptions {
  /** Optional evaluator override (used by tests to simulate engine exceptions). */
  evaluator?: typeof evaluateTransaction;
}

export interface RecoveryStoreState {
  transactions: Transaction[];
  auditLogs: AuditLogEntry[];
  config: GuardrailConfig;
  batch: BatchState;
  batchHistory: BatchRunSummary[];
  filters: TransactionFilters;
  selectedTxId: string | null;
  initialAtRiskTotal: number;
  seed: number;
  auditSequence: number;

  // Actions
  runBatch: (options?: RunBatchOptions) => Promise<void>;
  pauseBatch: () => void;
  resetData: (count?: number, seed?: number) => void;
  updateConfig: (partial: Partial<GuardrailConfig>) => void;
  toggleOptOut: (txId: string) => void;
  setFilters: (partial: Partial<TransactionFilters>) => void;
  clearFilters: () => void;
  selectTransaction: (id: string | null) => void;
}

interface ActiveRunContext {
  token: number;
  runId: string;
  startedAt: string;
  queue: string[];
  cursor: number;
  configSnapshot: GuardrailConfig;
  rng: Rng;
  metrics: BatchMetrics;
}

// Module-scoped runner lifecycle controls (non-serializable runtime state)
let sessionToken = 0;
let pauseRequested = false;
let activeRun: ActiveRunContext | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, Math.max(0, ms));
  });
}

function computeInitialAtRiskTotal(transactions: readonly Transaction[]): number {
  return transactions
    .filter((tx) => tx.status === 'AT_RISK')
    .reduce((sum, tx) => sum + tx.amount, 0);
}

function normalizeLoadedTransactions(raw: Transaction[]): {
  transactions: Transaction[];
  repairLogs: AuditLogEntry[];
} {
  const seen = new Set<string>();
  const transactions: Transaction[] = [];
  const repairLogs: AuditLogEntry[] = [];
  let seq = 0;

  for (const tx of raw) {
    if (seen.has(tx.transaction_id)) {
      console.error(`[useRecoveryStore] Duplicate transaction_id ignored: ${tx.transaction_id}`);
      continue;
    }
    seen.add(tx.transaction_id);

    if (tx.status === 'RECOVERING') {
      const now = new Date().toISOString();
      seq += 1;
      transactions.push({ ...tx, status: 'AT_RISK', last_updated: now });
      repairLogs.push({
        audit_id: `AUD_SYS_${seq}`,
        batch_run_id: 'SYSTEM',
        sequence: seq,
        entry_type: 'SYSTEM',
        transaction_id: tx.transaction_id,
        customer_name: tx.customer_name,
        amount: tx.amount,
        detection_summary: `Recovered interrupted RECOVERING state for ${tx.transaction_id}`,
        root_cause_diagnosis: 'Reset stuck RECOVERING transaction to AT_RISK on load',
        intervention_chosen: 'NONE',
        guardrail_checks: [],
        previous_status: 'RECOVERING',
        new_status: 'AT_RISK',
        outcome: 'SKIPPED',
        amount_recovered: 0,
        attempts_before: tx.attempts_made,
        attempts_after: tx.attempts_made,
        simulated_hour_ist: DEFAULT_GUARDRAIL_CONFIG.simulatedHourIST,
        timestamp: now,
      });
    } else {
      transactions.push({ ...tx });
    }
  }

  return { transactions, repairLogs };
}

function createInitialBatchState(): BatchState {
  return {
    isRunning: false,
    isPaused: false,
    runId: null,
    batchCounter: 0,
    processed: 0,
    total: 0,
    currentTxId: null,
    recoveredThisRun: 0,
    lastSummary: null,
  };
}

function updateMetricsFromEntry(metrics: BatchMetrics, entry: AuditLogEntry): void {
  metrics.evaluated += 1;
  switch (entry.outcome) {
    case 'RECOVERED':
      metrics.recovered_count += 1;
      metrics.recovered_amount += entry.amount_recovered;
      break;
    case 'RETRY_FAILED':
      metrics.retry_failed_count += 1;
      break;
    case 'OUTREACH_QUEUED':
      metrics.outreach_queued_count += 1;
      break;
    case 'RETRY_DEFERRED':
      metrics.deferred_count += 1;
      break;
    case 'ESCALATED':
      metrics.escalated_count += 1;
      metrics.escalated_amount += entry.amount;
      break;
    case 'STOPPED':
      if ((entry.stop_reason ?? '').toLowerCase().includes('opt')) {
        metrics.stopped_opt_out_count += 1;
      } else {
        metrics.stopped_max_retries_count += 1;
      }
      break;
    case 'SKIPPED':
      metrics.skipped_count += 1;
      break;
  }
}

function createInitialState(
  count: number = DEFAULT_SEED_COUNT,
  seed: number = DEFAULT_SEED_VALUE,
) {
  const { transactions, repairLogs } = normalizeLoadedTransactions(
    generateSeedData(count, seed),
  );
  return {
    transactions,
    auditLogs: repairLogs,
    config: { ...DEFAULT_GUARDRAIL_CONFIG },
    batch: createInitialBatchState(),
    batchHistory: [] as BatchRunSummary[],
    filters: { ...DEFAULT_FILTERS, statuses: [], failureCodes: [], tiers: [] },
    selectedTxId: null as string | null,
    initialAtRiskTotal: computeInitialAtRiskTotal(transactions),
    seed,
    auditSequence: repairLogs.length,
  };
}

export const useRecoveryStore = create<RecoveryStoreState>((set, get) => ({
  ...createInitialState(),

  runBatch: async (options?: RunBatchOptions) => {
    const state = get();

    // Double-run guard (EC-RUN-01)
    if (state.batch.isRunning) {
      return;
    }

    const evaluator = options?.evaluator ?? evaluateTransaction;
    pauseRequested = false;

    // Resume from paused snapshot (EC-RUN-03) or start a fresh batch snapshot (EC-BND-01)
    if (state.batch.isPaused && activeRun && activeRun.token === sessionToken) {
      set((s) => ({
        batch: {
          ...s.batch,
          isRunning: true,
          isPaused: false,
        },
      }));
    } else {
      const queue = state.transactions
        .filter((tx) => tx.status === 'AT_RISK')
        .map((tx) => tx.transaction_id);

      if (queue.length === 0) {
        return;
      }

      const nextCounter = state.batch.batchCounter + 1;
      const runId = `BATCH_${String(nextCounter).padStart(2, '0')}`;
      const configSnapshot: GuardrailConfig = { ...state.config };
      const rng = createMulberry32(state.seed + nextCounter * 9973);

      activeRun = {
        token: sessionToken,
        runId,
        startedAt: new Date().toISOString(),
        queue,
        cursor: 0,
        configSnapshot,
        rng,
        metrics: { ...EMPTY_BATCH_METRICS },
      };

      set((s) => ({
        batch: {
          ...s.batch,
          isRunning: true,
          isPaused: false,
          runId,
          batchCounter: nextCounter,
          processed: 0,
          total: queue.length,
          currentTxId: null,
          recoveredThisRun: 0,
        },
      }));
    }

    const run = activeRun;
    if (!run) return;

    while (run.cursor < run.queue.length) {
      // Cancelled via resetData() mid-run (EC-RUN-04)
      if (run.token !== sessionToken) {
        return;
      }

      // Paused cleanly between transactions (EC-RUN-02)
      if (pauseRequested) {
        set((s) => ({
          batch: {
            ...s.batch,
            isRunning: false,
            isPaused: true,
            currentTxId: null,
          },
        }));
        return;
      }

      const txId = run.queue[run.cursor];
      if (!txId) {
        run.cursor += 1;
        continue;
      }

      // Re-read latest transaction from store (EC-RUN-06)
      const latestTx = get().transactions.find((t) => t.transaction_id === txId);
      if (!latestTx) {
        run.cursor += 1;
        continue;
      }

      const previousStatus = latestTx.status;

      // Mark RECOVERING for live pulse animation
      set((s) => ({
        transactions: s.transactions.map((t) =>
          t.transaction_id === txId ? { ...t, status: 'RECOVERING' } : t,
        ),
        batch: {
          ...s.batch,
          currentTxId: txId,
        },
      }));

      // Yield even when batchSpeedMs === 0 so the UI stays responsive (EC-RUN-07)
      await sleep(run.configSnapshot.batchSpeedMs);

      // Re-check cancellation token after async wait (EC-RUN-04)
      if (run.token !== sessionToken) {
        return;
      }

      // Re-read again to pick up any last-millisecond opt-out change, restoring pre-RECOVERING status
      const currentFromStore = get().transactions.find((t) => t.transaction_id === txId);
      if (!currentFromStore) {
        run.cursor += 1;
        continue;
      }

      const txToEvaluate: Transaction = {
        ...currentFromStore,
        status: previousStatus,
      };

      const now = new Date().toISOString();
      const nextSeq = get().auditSequence + 1;

      try {
        const { updatedTx, auditEntry } = evaluator(txToEvaluate, run.configSnapshot, {
          batchRunId: run.runId,
          rng: run.rng,
          now,
          sequence: nextSeq,
        });

        updateMetricsFromEntry(run.metrics, auditEntry);
        run.cursor += 1;

        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.transaction_id === txId ? updatedTx : t,
          ),
          auditLogs: [...s.auditLogs, auditEntry],
          auditSequence: nextSeq,
          batch: {
            ...s.batch,
            processed: run.cursor,
            recoveredThisRun: run.metrics.recovered_amount,
          },
        }));
      } catch (err) {
        // Error isolation (EC-RUN-08): restore previous status, log SYSTEM_ERROR, continue batch
        const errorMessage = err instanceof Error ? err.message : String(err);
        const errorAudit: AuditLogEntry = {
          audit_id: `AUD_ERR_${nextSeq}`,
          batch_run_id: run.runId,
          sequence: nextSeq,
          entry_type: 'SYSTEM',
          transaction_id: txId,
          customer_name: txToEvaluate.customer_name,
          amount: txToEvaluate.amount,
          detection_summary: `SYSTEM_ERROR evaluating ${txId}`,
          root_cause_diagnosis: errorMessage,
          intervention_chosen: 'NONE',
          guardrail_checks: [],
          previous_status: previousStatus,
          new_status: previousStatus,
          outcome: 'SKIPPED',
          amount_recovered: 0,
          attempts_before: txToEvaluate.attempts_made,
          attempts_after: txToEvaluate.attempts_made,
          simulated_hour_ist: run.configSnapshot.simulatedHourIST,
          timestamp: now,
        };

        run.cursor += 1;

        set((s) => ({
          transactions: s.transactions.map((t) =>
            t.transaction_id === txId ? { ...txToEvaluate, status: previousStatus } : t,
          ),
          auditLogs: [...s.auditLogs, errorAudit],
          auditSequence: nextSeq,
          batch: {
            ...s.batch,
            processed: run.cursor,
          },
        }));
      }

      // Check if pause was requested during this transaction's tick (EC-RUN-02)
      if (pauseRequested && run.cursor < run.queue.length) {
        set((s) => ({
          batch: {
            ...s.batch,
            isRunning: false,
            isPaused: true,
            currentTxId: null,
          },
        }));
        return;
      }
    }

    // Final cancellation guard before committing summary
    if (run.token !== sessionToken) {
      return;
    }

    const initialAtRisk = get().initialAtRiskTotal;
    const summary: BatchRunSummary = {
      batch_run_id: run.runId,
      status: 'COMPLETED',
      started_at: run.startedAt,
      completed_at: new Date().toISOString(),
      queue_size: run.queue.length,
      metrics: { ...run.metrics },
      initial_at_risk_amount: initialAtRisk,
      recovery_rate_percent:
        initialAtRisk > 0
          ? Number(((run.metrics.recovered_amount / initialAtRisk) * 100).toFixed(1))
          : 0,
      config_snapshot: run.configSnapshot,
    };

    activeRun = null;

    set((s) => ({
      batch: {
        ...s.batch,
        isRunning: false,
        isPaused: false,
        currentTxId: null,
        lastSummary: summary,
      },
      batchHistory: [...s.batchHistory, summary],
    }));
  },

  pauseBatch: () => {
    if (!get().batch.isRunning) return;
    pauseRequested = true;
  },

  resetData: (count = DEFAULT_SEED_COUNT, seed = DEFAULT_SEED_VALUE) => {
    // Invalidate any in-flight async batch ticks (EC-RUN-04)
    sessionToken += 1;
    pauseRequested = false;
    activeRun = null;

    const currentConfig = get().config;
    const fresh = createInitialState(count, seed);
    set({
      ...fresh,
      config: { ...currentConfig },
    });
  },

  updateConfig: (partial) => {
    set((s) => ({
      config: { ...s.config, ...partial },
    }));
  },

  toggleOptOut: (txId) => {
    set((s) => ({
      transactions: s.transactions.map((tx) => {
        if (tx.transaction_id !== txId) return tx;
        if (TERMINAL_STATUSES.includes(tx.status)) return tx;
        return { ...tx, opt_out: !tx.opt_out };
      }),
    }));
  },

  setFilters: (partial) => {
    set((s) => ({
      filters: { ...s.filters, ...partial },
    }));
  },

  clearFilters: () => {
    set({
      filters: { ...DEFAULT_FILTERS, statuses: [], failureCodes: [], tiers: [] },
    });
  },

  selectTransaction: (id) => {
    set({ selectedTxId: id });
  },
}));
