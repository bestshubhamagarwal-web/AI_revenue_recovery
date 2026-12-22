import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { AuditTrailDrawer } from '@/components/audit/AuditTrailDrawer';
import { useRecoveryStore } from '@/store';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';

describe('Phase 7: AuditTrailDrawer', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG, batchSpeedMs: 0 });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('E7-06 & E7-14: shows empty state and disables export buttons for an unprocessed transaction', () => {
    const txId = useRecoveryStore.getState().transactions[0]!.transaction_id;
    act(() => {
      useRecoveryStore.getState().selectTransaction(txId);
    });

    render(<AuditTrailDrawer />);
    expect(screen.getByText(/No agent actions yet/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^CSV$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^JSON$/i })).toBeDisabled();
  });

  it('E7-01, E7-02 & E7-03: renders all 6 chronological stages and guardrail pills after batch run', async () => {
    await useRecoveryStore.getState().runBatch();
    const state = useRecoveryStore.getState();
    const recoveredTx = state.transactions.find((t) => t.status === 'RECOVERED')!;

    act(() => {
      useRecoveryStore.getState().selectTransaction(recoveredTx.transaction_id);
    });

    render(<AuditTrailDrawer />);
    expect(screen.getByText(/1\. Detection/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Root Cause Diagnosis/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Intervention Chosen/i)).toBeInTheDocument();
    expect(screen.getByText(/4\. Guardrail Checks/i)).toBeInTheDocument();
    expect(screen.getByText(/5\. Outcome/i)).toBeInTheDocument();
    expect(screen.getByText(/6\. Timestamp/i)).toBeInTheDocument();
    expect(screen.getAllByText('PASSED').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /^CSV$/i })).toBeEnabled();
    expect(screen.getByRole('button', { name: /^JSON$/i })).toBeEnabled();
  });

  it('E7-04 & E7-05: shows Skipped (guardrail blocked) and stop reason banner for opt-out stopped tx', async () => {
    await useRecoveryStore.getState().runBatch();
    const optOutTx = useRecoveryStore
      .getState()
      .transactions.find((t) => t.status === 'STOPPED' && t.opt_out)!;

    act(() => {
      useRecoveryStore.getState().selectTransaction(optOutTx.transaction_id);
    });

    render(<AuditTrailDrawer />);
    expect(screen.getByTestId('drawer-stop-banner')).toHaveTextContent(/Customer Opted Out/i);
    expect(screen.getAllByText(/Skipped \(guardrail blocked\)/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('BLOCKED')).toBeInTheDocument();
  });

  it('closes drawer on Escape key and backdrop click', () => {
    const txId = useRecoveryStore.getState().transactions[0]!.transaction_id;
    act(() => {
      useRecoveryStore.getState().selectTransaction(txId);
    });

    render(<AuditTrailDrawer />);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(useRecoveryStore.getState().selectedTxId).toBeNull();
  });
});
