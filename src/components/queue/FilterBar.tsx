import { Filter, Search, X } from 'lucide-react';
import {
  selectFilteredTransactions,
  useRecoveryStore,
  type AmountPreset,
} from '@/store';
import {
  CUSTOMER_TIERS,
  FAILURE_CODES,
  RECOVERY_STATUSES,
  type CustomerTier,
  type FailureCode,
  type RecoveryStatus,
} from '@/types/transaction';

const AMOUNT_PRESETS: readonly { value: AmountPreset; label: string }[] = [
  { value: 'ALL', label: 'All' },
  { value: 'LT_10K', label: '< ₹10k' },
  { value: '10K_TO_50K', label: '₹10k–₹50k' },
  { value: 'GTE_50K', label: '₹50k+' },
];

const STATUS_LABELS: Record<RecoveryStatus, string> = {
  AT_RISK: 'At Risk',
  RECOVERING: 'Recovering',
  RECOVERED: 'Recovered',
  ESCALATED: 'Escalated',
  STOPPED: 'Stopped',
};

const FAILURE_LABELS: Record<FailureCode, string> = {
  BANK_DOWNTIME: 'Bank Downtime',
  SOFT_DECLINE: 'Soft Decline',
  INSUFFICIENT_FUNDS: 'Insufficient Funds',
  MANDATE_EXPIRED: 'Mandate Expired',
  CARD_EXPIRED: 'Card Expired',
};

function toggleItem<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/**
 * Multi-facet search and filter bar for the Transaction Queue.
 * Uses AND across categories and OR within each multi-select category.
 */
export function FilterBar() {
  const transactions = useRecoveryStore((s) => s.transactions);
  const filters = useRecoveryStore((s) => s.filters);
  const setFilters = useRecoveryStore((s) => s.setFilters);
  const clearFilters = useRecoveryStore((s) => s.clearFilters);

  const filtered = selectFilteredTransactions({ transactions, filters });
  const hasActiveFilters =
    filters.search.trim().length > 0 ||
    filters.statuses.length > 0 ||
    filters.failureCodes.length > 0 ||
    filters.tiers.length > 0 ||
    filters.amountPreset !== 'ALL';

  return (
    <div className="surface space-y-3 p-4" aria-label="Transaction queue filters">
      {/* Row 1: Search + Amount Presets + Count + Clear */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative min-w-[240px] flex-1 max-w-md">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search transactions"
            value={filters.search}
            onChange={(e) => setFilters({ search: e.target.value })}
            placeholder="Search TXN ID, customer name, or CUST ID…"
            className="w-full rounded-lg border border-navy-600 bg-navy-950 py-2 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-brand"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-400">Amount:</span>
          <div
            className="inline-flex rounded-lg border border-navy-600 bg-navy-950 p-0.5"
            role="group"
            aria-label="Amount filter presets"
          >
            {AMOUNT_PRESETS.map((preset) => {
              const active = filters.amountPreset === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setFilters({ amountPreset: preset.value })}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    active ? 'bg-brand text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span data-testid="queue-result-count" className="num text-xs text-slate-400">
            Showing <strong className="text-white">{filtered.length}</strong> of{' '}
            <strong className="text-slate-200">{transactions.length}</strong>
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 rounded-md border border-navy-600 bg-navy-950 px-2.5 py-1 text-xs font-medium text-slate-300 transition-colors hover:border-brand/60 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Multi-select chips for Status, Failure Code, Customer Tier */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-navy-700/80 pt-3">
        {/* Status */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">
            <Filter className="h-3 w-3" aria-hidden="true" />
            Status
          </span>
          {RECOVERY_STATUSES.map((status) => {
            const active = filters.statuses.includes(status);
            return (
              <button
                key={status}
                type="button"
                aria-pressed={active}
                onClick={() => setFilters({ statuses: toggleItem(filters.statuses, status) })}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-brand bg-brand/20 text-white'
                    : 'border-navy-600 bg-navy-950 text-slate-400 hover:border-navy-500 hover:text-slate-200'
                }`}
              >
                {STATUS_LABELS[status]}
              </button>
            );
          })}
        </div>

        {/* Failure Code */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Failure
          </span>
          {FAILURE_CODES.map((code) => {
            const active = filters.failureCodes.includes(code);
            return (
              <button
                key={code}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  setFilters({ failureCodes: toggleItem(filters.failureCodes, code) })
                }
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-cyan-accent bg-cyan-accent/15 text-cyan-accent'
                    : 'border-navy-600 bg-navy-950 text-slate-400 hover:border-navy-500 hover:text-slate-200'
                }`}
              >
                {FAILURE_LABELS[code]}
              </button>
            );
          })}
        </div>

        {/* Customer Tier */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Tier
          </span>
          {CUSTOMER_TIERS.map((tier: CustomerTier) => {
            const active = filters.tiers.includes(tier);
            return (
              <button
                key={tier}
                type="button"
                aria-pressed={active}
                onClick={() => setFilters({ tiers: toggleItem(filters.tiers, tier) })}
                className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-escalated bg-escalated/20 text-white'
                    : 'border-navy-600 bg-navy-950 text-slate-400 hover:border-navy-500 hover:text-slate-200'
                }`}
              >
                {tier}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
