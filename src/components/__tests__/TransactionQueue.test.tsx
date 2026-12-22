import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { FilterBar } from '@/components/queue/FilterBar';
import { TransactionTable } from '@/components/queue/TransactionTable';
import { useRecoveryStore } from '@/store';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';

describe('Phase 6: Transaction Queue & Filters', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG, batchSpeedMs: 0 });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('E6-01: renders all required table columns', () => {
    render(<TransactionTable />);
    expect(screen.getByText(/Transaction ID/i)).toBeInTheDocument();
    expect(screen.getByText(/Customer & Tier/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Amount/i })).toBeInTheDocument();
    expect(screen.getByText(/Method/i)).toBeInTheDocument();
    expect(screen.getByText(/Failure Code/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Attempts/i })).toBeInTheDocument();
    expect(screen.getByText(/^Status$/i)).toBeInTheDocument();
    expect(screen.getByText(/Flags & Opt-Out/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Last Updated/i })).toBeInTheDocument();
  });

  it('E6-02 & E6-03: searches case-insensitively with whitespace trimming and handles regex characters safely', () => {
    render(
      <>
        <FilterBar />
        <TransactionTable />
      </>,
    );
    const firstTx = useRecoveryStore.getState().transactions[0]!;
    const search = screen.getByLabelText(/Search transactions/i);

    fireEvent.change(search, { target: { value: `  ${firstTx.transaction_id.toLowerCase()}  ` } });
    expect(screen.getByTestId('queue-result-count')).toHaveTextContent('Showing 1 of 75');
    expect(screen.getByText(firstTx.transaction_id)).toBeInTheDocument();

    // Regex special characters do not crash
    fireEvent.change(search, { target: { value: '(*+\\' } });
    expect(screen.getByTestId('queue-result-count')).toHaveTextContent('Showing 0 of 75');
    expect(screen.getByText(/No transactions match these filters/i)).toBeInTheDocument();
  });

  it('E6-04, E6-05 & E6-06: combines amount presets and multi-select chips accurately and clears filters', () => {
    render(
      <>
        <FilterBar />
        <TransactionTable />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: '₹50k+' }));
    const highValueCount = useRecoveryStore
      .getState()
      .transactions.filter((t) => t.amount >= 50_000).length;
    expect(screen.getByTestId('queue-result-count')).toHaveTextContent(
      `Showing ${highValueCount} of 75`,
    );

    // Combine with Tier = SMB (no SMB transaction is >= ₹50k -> empty state)
    fireEvent.click(screen.getByRole('button', { name: /^SMB$/i }));
    expect(screen.getByText(/No transactions match these filters/i)).toBeInTheDocument();

    // Clear filters restores all 75
    fireEvent.click(screen.getAllByRole('button', { name: /Clear filters/i })[0]!);
    expect(screen.getByTestId('queue-result-count')).toHaveTextContent('Showing 75 of 75');
  });

  it('E6-07: sorts Amount ascending and descending', () => {
    render(<TransactionTable />);
    // Default sort is amount desc -> ₹1,25,000 is on page 1
    expect(screen.getByText('₹1,25,000')).toBeInTheDocument();

    // Click Amount header -> toggles to asc -> ₹499 is on page 1
    fireEvent.click(screen.getByRole('button', { name: /Amount/i }));
    expect(screen.getByText('₹499')).toBeInTheDocument();
  });

  it('E6-09: disables per-row opt-out toggle on terminal states and during batch run', () => {
    const firstId = useRecoveryStore.getState().transactions[0]!.transaction_id;

    act(() => {
      useRecoveryStore.setState((s) => ({
        transactions: s.transactions.map((t) =>
          t.transaction_id === firstId ? { ...t, status: 'RECOVERED', amount: 125_000 } : t,
        ),
      }));
    });

    const { rerender } = render(<TransactionTable />);
    const toggleBtn = screen.getByLabelText(`Toggle opt-out for ${firstId}`);
    expect(toggleBtn).toBeDisabled();
    expect(toggleBtn).toHaveAttribute('title', 'Transaction is in a final state');

    // During a run, all row toggles are disabled
    act(() => {
      useRecoveryStore.setState((s) => ({
        batch: { ...s.batch, isRunning: true },
      }));
    });
    rerender(<TransactionTable />);
    const allToggles = screen.getAllByLabelText(/Toggle opt-out for TXN_/i);
    expect(allToggles.every((btn) => (btn as HTMLButtonElement).disabled)).toBe(true);
  });

  it('E6-11: resets pagination to page 1 when filters change', () => {
    render(
      <>
        <FilterBar />
        <TransactionTable />
      </>,
    );

    expect(screen.getByTestId('pagination-status')).toHaveTextContent('Page 1 of 3');
    fireEvent.click(screen.getByRole('button', { name: /Next/i }));
    expect(screen.getByTestId('pagination-status')).toHaveTextContent('Page 2 of 3');

    // Change a filter -> resets to page 1
    fireEvent.click(screen.getByRole('button', { name: '₹10k–₹50k' }));
    if (screen.queryByTestId('pagination-status')) {
      expect(screen.getByTestId('pagination-status')).toHaveTextContent('Page 1 of');
    }
  });

  it('E6-12: clicking or pressing Enter on a row sets selectedTxId', () => {
    render(<TransactionTable />);
    const firstId = useRecoveryStore
      .getState()
      .transactions.slice()
      .sort((a, b) => b.amount - a.amount || a.transaction_id.localeCompare(b.transaction_id))[0]!
      .transaction_id;

    const cell = screen.getByText(firstId);
    const row = cell.closest('tr')!;
    fireEvent.click(row);
    expect(useRecoveryStore.getState().selectedTxId).toBe(firstId);

    act(() => {
      useRecoveryStore.getState().selectTransaction(null);
    });
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(useRecoveryStore.getState().selectedTxId).toBe(firstId);
  });
});
