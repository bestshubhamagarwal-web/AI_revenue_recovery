import { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Landmark,
  Loader2,
  Moon,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  selectFilteredTransactions,
  useRecoveryStore,
  type SortField,
} from '@/store';
import {
  TERMINAL_STATUSES,
  type CustomerTier,
  type PaymentMethod,
  type RecoveryStatus,
  type Transaction,
} from '@/types/transaction';
import { formatINR, formatIST } from '@/utils/formatters';

const PAGE_SIZE = 25;

function MethodIcon({ method }: { method: PaymentMethod }) {
  switch (method) {
    case 'UPI':
      return <Smartphone className="h-3.5 w-3.5 text-cyan-accent" aria-hidden="true" />;
    case 'Card':
      return <CreditCard className="h-3.5 w-3.5 text-brand" aria-hidden="true" />;
    case 'NetBanking':
      return <Landmark className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />;
    case 'Auto-Mandate':
      return <RefreshCw className="h-3.5 w-3.5 text-escalated" aria-hidden="true" />;
  }
}

function TierBadge({ tier }: { tier: CustomerTier }) {
  const style =
    tier === 'Enterprise'
      ? 'bg-escalated/15 text-escalated ring-escalated/30'
      : tier === 'Mid-Market'
        ? 'bg-cyan-accent/15 text-cyan-accent ring-cyan-accent/30'
        : 'bg-navy-900 text-slate-300 ring-navy-600';
  return <span className={`pill text-[10px] ${style}`}>{tier}</span>;
}

function StatusPill({ status }: { status: RecoveryStatus }) {
  switch (status) {
    case 'RECOVERED':
      return (
        <span className="pill bg-recovered/15 text-recovered ring-recovered/30">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          RECOVERED
        </span>
      );
    case 'AT_RISK':
      return (
        <span className="pill bg-atRisk/15 text-atRisk ring-atRisk/30">
          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
          AT_RISK
        </span>
      );
    case 'RECOVERING':
      return (
        <span className="pill bg-recovering/15 text-recovering ring-recovering/30">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
          RECOVERING
        </span>
      );
    case 'ESCALATED':
      return (
        <span className="pill bg-escalated/15 text-escalated ring-escalated/30">
          <UserCheck className="h-3 w-3" aria-hidden="true" />
          ESCALATED
        </span>
      );
    case 'STOPPED':
      return (
        <span className="pill bg-stopped/15 text-stopped ring-stopped/30">
          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
          STOPPED
        </span>
      );
  }
}

interface TransactionRowProps {
  tx: Transaction;
  maxRetries: number;
  highValueThreshold: number;
  isRunning: boolean;
  isSelected: boolean;
  onSelect: (txId: string) => void;
  onToggleOptOut: (txId: string) => void;
}

const TransactionRow = memo(function TransactionRow({
  tx,
  maxRetries,
  highValueThreshold,
  isRunning,
  isSelected,
  onSelect,
  onToggleOptOut,
}: TransactionRowProps) {
  const isTerminal = TERMINAL_STATUSES.includes(tx.status);
  const toggleDisabled = isTerminal || isRunning;
  const toggleTooltip = isTerminal
    ? 'Transaction is in a final state'
    : isRunning
      ? 'Locked during active batch run'
      : tx.opt_out
        ? 'Click to clear customer opt-out'
        : 'Click to simulate customer opt-out';
  const isHighValue = tx.amount >= highValueThreshold;

  return (
    <tr
      tabIndex={0}
      role="row"
      aria-selected={isSelected}
      onClick={() => onSelect(tx.transaction_id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(tx.transaction_id);
        }
      }}
      className={`cursor-pointer border-b border-navy-700/70 text-xs transition-colors hover:bg-navy-700/40 focus-visible:bg-navy-700/50 ${
        tx.status === 'RECOVERING' ? 'animate-pulse-row bg-recovering/10' : ''
      } ${isSelected ? 'bg-brand/15' : ''}`}
    >
      {/* 1. Transaction ID */}
      <td className="whitespace-nowrap px-3 py-2.5 font-mono font-medium text-cyan-accent">
        {tx.transaction_id}
      </td>

      {/* 2. Customer + Tier */}
      <td className="px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="max-w-[200px] truncate font-medium text-white" title={tx.customer_name}>
            {tx.customer_name}
          </span>
          <TierBadge tier={tx.customer_tier} />
        </div>
        <div className="font-mono text-[11px] text-slate-500">{tx.customer_id}</div>
      </td>

      {/* 3. Amount (₹) */}
      <td className="num whitespace-nowrap px-3 py-2.5 text-right font-semibold text-white">
        {formatINR(tx.amount)}
      </td>

      {/* 4. Payment Method */}
      <td className="whitespace-nowrap px-3 py-2.5 text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <MethodIcon method={tx.payment_method} />
          {tx.payment_method}
        </span>
      </td>

      {/* 5. Failure Code */}
      <td className="whitespace-nowrap px-3 py-2.5">
        <span className="rounded bg-navy-900 px-2 py-0.5 font-mono text-[11px] text-slate-300 ring-1 ring-inset ring-navy-600">
          {tx.failure_code}
        </span>
      </td>

      {/* 6. Attempts x/3 */}
      <td className="num whitespace-nowrap px-3 py-2.5 text-center text-slate-200">
        <span className={tx.attempts_made >= maxRetries ? 'font-semibold text-stopped' : ''}>
          {tx.attempts_made}/{maxRetries}
        </span>
      </td>

      {/* 7. Status */}
      <td className="whitespace-nowrap px-3 py-2.5">
        <StatusPill status={tx.status} />
      </td>

      {/* 8. Flags + Opt-Out Toggle */}
      <td className="whitespace-nowrap px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={toggleDisabled}
            title={toggleTooltip}
            aria-label={`Toggle opt-out for ${tx.transaction_id}`}
            aria-pressed={tx.opt_out}
            onClick={(e) => {
              e.stopPropagation();
              onToggleOptOut(tx.transaction_id);
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              tx.opt_out
                ? 'border-stopped/60 bg-stopped/15 text-stopped'
                : 'border-navy-600 bg-navy-950 text-slate-400 hover:border-stopped/50 hover:text-slate-200'
            }`}
          >
            <Ban className="h-3 w-3" aria-hidden="true" />
            {tx.opt_out ? 'Opted Out' : 'Opt-Out'}
          </button>

          {tx.quiet_hours_flagged && (
            <span
              className="pill bg-atRisk/15 text-atRisk ring-atRisk/30 text-[10px]"
              title="Outreach flagged and queued for 9:00 AM IST due to quiet hours"
            >
              <Moon className="h-3 w-3" aria-hidden="true" />
              QH
            </span>
          )}

          {isHighValue && (
            <span
              className="pill bg-escalated/15 text-escalated ring-escalated/30 text-[10px]"
              title={`High-value transaction (>= ${formatINR(highValueThreshold)})`}
            >
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              HV
            </span>
          )}
        </div>
      </td>

      {/* 9. Last Updated */}
      <td className="num whitespace-nowrap px-3 py-2.5 text-slate-400">
        <div>{formatIST(tx.last_updated)}</div>
        <div className="text-[10px] text-slate-500">
          {tx.days_since_failure === 0 ? 'Failed today' : `${tx.days_since_failure}d ago`}
        </div>
      </td>
    </tr>
  );
});

interface SortHeaderProps {
  field: SortField;
  label: string;
  align?: 'left' | 'right' | 'center';
  currentSortBy: SortField;
  currentSortDir: 'asc' | 'desc';
  onSort: (field: SortField) => void;
}

function SortHeader({
  field,
  label,
  align = 'left',
  currentSortBy,
  currentSortDir,
  onSort,
}: SortHeaderProps) {
  const active = currentSortBy === field;
  const justify =
    align === 'right' ? 'justify-end' : align === 'center' ? 'justify-center' : 'justify-start';
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`inline-flex w-full items-center gap-1 font-semibold uppercase tracking-wider transition-colors hover:text-white ${justify} ${
        active ? 'text-cyan-accent' : 'text-slate-400'
      }`}
    >
      <span>{label}</span>
      {active ? (
        currentSortDir === 'asc' ? (
          <ArrowUp className="h-3 w-3" aria-hidden="true" />
        ) : (
          <ArrowDown className="h-3 w-3" aria-hidden="true" />
        )
      ) : (
        <ArrowUpDown className="h-3 w-3 opacity-50" aria-hidden="true" />
      )}
    </button>
  );
}

/**
 * High-density sortable, paginated Transaction Queue table.
 */
export function TransactionTable() {
  const transactions = useRecoveryStore((s) => s.transactions);
  const filters = useRecoveryStore((s) => s.filters);
  const config = useRecoveryStore((s) => s.config);
  const isRunning = useRecoveryStore((s) => s.batch.isRunning);
  const selectedTxId = useRecoveryStore((s) => s.selectedTxId);
  const setFilters = useRecoveryStore((s) => s.setFilters);
  const clearFilters = useRecoveryStore((s) => s.clearFilters);
  const selectTransaction = useRecoveryStore((s) => s.selectTransaction);
  const toggleOptOut = useRecoveryStore((s) => s.toggleOptOut);

  const [page, setPage] = useState(1);

  // Reset pagination to page 1 whenever filters change (EC-FLT-09)
  const filterKey = JSON.stringify({
    search: filters.search,
    statuses: filters.statuses,
    failureCodes: filters.failureCodes,
    tiers: filters.tiers,
    amountPreset: filters.amountPreset,
  });
  useEffect(() => {
    setPage(1);
  }, [filterKey]);

  const filtered = useMemo(
    () => selectFilteredTransactions({ transactions, filters }),
    [transactions, filters],
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleSort = (field: SortField) => {
    if (filters.sortBy === field) {
      setFilters({ sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc' });
    } else {
      setFilters({ sortBy: field, sortDir: 'desc' });
    }
  };

  if (filtered.length === 0) {
    return (
      <div className="card flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
        <p className="text-sm font-medium text-slate-300">
          No transactions match these filters.
        </p>
        <button type="button" className="btn-ghost" onClick={clearFilters}>
          Clear filters
        </button>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-navy-700 bg-navy-900/90 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th className="px-3 py-3">Transaction ID</th>
              <th className="px-3 py-3">Customer &amp; Tier</th>
              <th className="px-3 py-3 text-right">
                <SortHeader
                  field="amount"
                  label="Amount"
                  align="right"
                  currentSortBy={filters.sortBy}
                  currentSortDir={filters.sortDir}
                  onSort={handleSort}
                />
              </th>
              <th className="px-3 py-3">Method</th>
              <th className="px-3 py-3">Failure Code</th>
              <th className="px-3 py-3 text-center">
                <SortHeader
                  field="attempts_made"
                  label="Attempts"
                  align="center"
                  currentSortBy={filters.sortBy}
                  currentSortDir={filters.sortDir}
                  onSort={handleSort}
                />
              </th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Flags &amp; Opt-Out</th>
              <th className="px-3 py-3">
                <SortHeader
                  field="last_updated"
                  label="Last Updated"
                  currentSortBy={filters.sortBy}
                  currentSortDir={filters.sortDir}
                  onSort={handleSort}
                />
              </th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((tx) => (
              <TransactionRow
                key={tx.transaction_id}
                tx={tx}
                maxRetries={config.maxRetries}
                highValueThreshold={config.highValueThresholdINR}
                isRunning={isRunning}
                isSelected={selectedTxId === tx.transaction_id}
                onSelect={selectTransaction}
                onToggleOptOut={toggleOptOut}
              />
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-navy-700 bg-navy-900/60 px-4 py-2.5 text-xs text-slate-400">
          <span data-testid="pagination-status" className="num">
            Page {safePage} of {totalPages} ({filtered.length} transactions)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="btn-ghost py-1 text-xs"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Prev
            </button>
            <button
              type="button"
              className="btn-ghost py-1 text-xs"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
