import type { AuditLogEntry } from '@/types/audit';
import {
  FAILURE_CODES,
  PAYMENT_METHODS,
  type CustomerTier,
  type FailureCode,
  type PaymentMethod,
  type RecoveryStatus,
  type Transaction,
} from '@/types/transaction';

export type AmountPreset = 'ALL' | 'LT_10K' | '10K_TO_50K' | 'GTE_50K';
export type SortField =
  | 'amount'
  | 'attempts_made'
  | 'days_since_failure'
  | 'last_updated'
  | 'transaction_id';
export type SortDirection = 'asc' | 'desc';

export interface TransactionFilters {
  search: string;
  statuses: RecoveryStatus[];
  failureCodes: FailureCode[];
  tiers: CustomerTier[];
  amountPreset: AmountPreset;
  sortBy: SortField;
  sortDir: SortDirection;
}

export const DEFAULT_FILTERS: Readonly<TransactionFilters> = Object.freeze({
  search: '',
  statuses: [],
  failureCodes: [],
  tiers: [],
  amountPreset: 'ALL',
  sortBy: 'amount',
  sortDir: 'desc',
});

export interface RecoveryKpis {
  initialAtRiskTotal: number;
  atRiskAmount: number;
  atRiskCount: number;
  recoveredAmount: number;
  recoveredCount: number;
  /** Null when initialAtRiskTotal === 0 (UI renders "—", never NaN/Infinity). */
  recoveryRatePercent: number | null;
  escalatedAmount: number;
  escalatedCount: number;
  stoppedAmount: number;
  stoppedCount: number;
  stoppedOptOutCount: number;
  stoppedMaxRetriesCount: number;
  stoppedDeferralLimitCount: number;
}

export interface ChartBucket {
  key: string;
  recovered: number;
  outstanding: number;
  escalated: number;
  stopped: number;
}

export interface SelectorStateSlice {
  transactions: Transaction[];
  auditLogs: AuditLogEntry[];
  initialAtRiskTotal: number;
  filters: TransactionFilters;
}

/**
 * Compute all Command Center KPIs from the reactive store.
 * - At-risk includes both AT_RISK and RECOVERING (no flicker during batch ticks).
 * - Recovered ₹ is summed solely from auditLogs.amount_recovered (no double counting).
 * - Stopped split categories always sum to stoppedCount.
 */
export function selectKpis(
  state: Pick<SelectorStateSlice, 'transactions' | 'auditLogs' | 'initialAtRiskTotal'>,
): RecoveryKpis {
  let atRiskAmount = 0;
  let atRiskCount = 0;
  let recoveredCount = 0;
  let escalatedAmount = 0;
  let escalatedCount = 0;
  let stoppedAmount = 0;
  let stoppedCount = 0;
  let stoppedOptOutCount = 0;
  let stoppedMaxRetriesCount = 0;
  let stoppedDeferralLimitCount = 0;

  for (const tx of state.transactions) {
    switch (tx.status) {
      case 'AT_RISK':
      case 'RECOVERING':
        atRiskAmount += tx.amount;
        atRiskCount += 1;
        break;
      case 'RECOVERED':
        recoveredCount += 1;
        break;
      case 'ESCALATED':
        escalatedAmount += tx.amount;
        escalatedCount += 1;
        break;
      case 'STOPPED': {
        stoppedAmount += tx.amount;
        stoppedCount += 1;
        const reason = (tx.stop_reason ?? '').toLowerCase();
        if (reason.includes('opt')) {
          stoppedOptOutCount += 1;
        } else if (reason.includes('deferral')) {
          stoppedDeferralLimitCount += 1;
        } else {
          stoppedMaxRetriesCount += 1;
        }
        break;
      }
    }
  }

  const recoveredAmount = state.auditLogs.reduce((sum, entry) => sum + entry.amount_recovered, 0);
  const recoveryRatePercent =
    state.initialAtRiskTotal > 0
      ? Number(((recoveredAmount / state.initialAtRiskTotal) * 100).toFixed(1))
      : null;

  return {
    initialAtRiskTotal: state.initialAtRiskTotal,
    atRiskAmount,
    atRiskCount,
    recoveredAmount,
    recoveredCount,
    recoveryRatePercent,
    escalatedAmount,
    escalatedCount,
    stoppedAmount,
    stoppedCount,
    stoppedOptOutCount,
    stoppedMaxRetriesCount,
    stoppedDeferralLimitCount,
  };
}

function accumulateBucket(
  buckets: Map<string, ChartBucket>,
  key: string,
  tx: Transaction,
): void {
  const bucket = buckets.get(key);
  if (!bucket) return;

  switch (tx.status) {
    case 'RECOVERED':
      bucket.recovered += tx.amount;
      break;
    case 'ESCALATED':
      bucket.escalated += tx.amount;
      break;
    case 'STOPPED':
      bucket.stopped += tx.amount;
      break;
    case 'AT_RISK':
    case 'RECOVERING':
      bucket.outstanding += tx.amount;
      break;
  }
}

/** Stacked-bar breakdown across all 5 failure codes (always includes ₹0 buckets). */
export function selectByFailureCode(
  state: Pick<SelectorStateSlice, 'transactions'>,
): ChartBucket[] {
  const buckets = new Map<FailureCode, ChartBucket>(
    FAILURE_CODES.map((code) => [
      code,
      { key: code, recovered: 0, outstanding: 0, escalated: 0, stopped: 0 },
    ]),
  );

  for (const tx of state.transactions) {
    accumulateBucket(buckets, tx.failure_code, tx);
  }

  return Array.from(buckets.values());
}

/** Stacked-bar breakdown across all 4 payment methods (always includes ₹0 buckets). */
export function selectByPaymentMethod(
  state: Pick<SelectorStateSlice, 'transactions'>,
): ChartBucket[] {
  const buckets = new Map<PaymentMethod, ChartBucket>(
    PAYMENT_METHODS.map((method) => [
      method,
      { key: method, recovered: 0, outstanding: 0, escalated: 0, stopped: 0 },
    ]),
  );

  for (const tx of state.transactions) {
    accumulateBucket(buckets, tx.payment_method, tx);
  }

  return Array.from(buckets.values());
}

function matchesAmountPreset(amount: number, preset: AmountPreset): boolean {
  switch (preset) {
    case 'ALL':
      return true;
    case 'LT_10K':
      return amount < 10_000;
    case '10K_TO_50K':
      return amount >= 10_000 && amount < 50_000;
    case 'GTE_50K':
      return amount >= 50_000;
  }
}

/**
 * Filter and sort transactions using AND across categories, OR within multi-selects,
 * literal case-insensitive search, and stable secondary sort by transaction_id.
 */
export function selectFilteredTransactions(
  state: Pick<SelectorStateSlice, 'transactions' | 'filters'>,
): Transaction[] {
  const { search, statuses, failureCodes, tiers, amountPreset, sortBy, sortDir } = state.filters;
  const query = search.trim().toLowerCase();

  const filtered = state.transactions.filter((tx) => {
    if (query.length > 0) {
      const hay =
        `${tx.transaction_id} ${tx.customer_name} ${tx.customer_id}`.toLowerCase();
      if (!hay.includes(query)) {
        return false;
      }
    }
    if (statuses.length > 0 && !statuses.includes(tx.status)) {
      return false;
    }
    if (failureCodes.length > 0 && !failureCodes.includes(tx.failure_code)) {
      return false;
    }
    if (tiers.length > 0 && !tiers.includes(tx.customer_tier)) {
      return false;
    }
    if (!matchesAmountPreset(tx.amount, amountPreset)) {
      return false;
    }
    return true;
  });

  const dir = sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (sortBy) {
      case 'amount':
        cmp = a.amount - b.amount;
        break;
      case 'attempts_made':
        cmp = a.attempts_made - b.attempts_made;
        break;
      case 'days_since_failure':
        cmp = a.days_since_failure - b.days_since_failure;
        break;
      case 'last_updated':
        cmp = a.last_updated.localeCompare(b.last_updated);
        break;
      case 'transaction_id':
        cmp = a.transaction_id.localeCompare(b.transaction_id);
        break;
    }
    if (cmp !== 0) {
      return cmp * dir;
    }
    // Stable secondary sort by transaction_id (EC-FLT-07)
    return a.transaction_id.localeCompare(b.transaction_id);
  });
}

/** Chronological audit trail entries for a single transaction. */
export function selectAuditForTx(
  state: Pick<SelectorStateSlice, 'auditLogs'>,
  txId: string | null,
): AuditLogEntry[] {
  if (!txId) return [];
  return state.auditLogs
    .filter((entry) => entry.transaction_id === txId)
    .sort((a, b) => a.sequence - b.sequence);
}
