import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { BatchToast } from '@/components/layout/BatchToast';
import { GuardrailControls } from '@/components/runner/GuardrailControls';
import { useRecoveryStore } from '@/store';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';

describe('Phase 8: Polish, Toasts & Guardrail Tooltips', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG, batchSpeedMs: 0 });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('E8-08: displays batch completion toast with run ID, recovered ₹, and % and supports dismissal', async () => {
    render(<BatchToast />);
    expect(screen.queryByTestId('batch-completion-toast')).not.toBeInTheDocument();

    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const toast = screen.getByTestId('batch-completion-toast');
    expect(toast).toHaveTextContent(/Batch BATCH_01 Complete/i);
    expect(toast).toHaveTextContent(/₹/);
    expect(toast).toHaveTextContent(/%/);

    fireEvent.click(screen.getByLabelText(/Dismiss batch notification/i));
    expect(screen.queryByTestId('batch-completion-toast')).not.toBeInTheDocument();
  });

  it('EC-RUN-11: zero-recovery batch (quiet hours + degraded gateway) renders ₹0 (0.0%) and deferred count', async () => {
    useRecoveryStore.getState().updateConfig({
      simulatedHourIST: 22.5,
      gatewayHealth: 'DEGRADED',
      batchSpeedMs: 0,
    });
    render(<BatchToast />);

    await act(async () => {
      await useRecoveryStore.getState().runBatch();
    });

    const toast = screen.getByTestId('batch-completion-toast');
    expect(toast).toHaveTextContent('₹0');
    expect(toast).toHaveTextContent('0.0%');
    expect(toast).toHaveTextContent(/deferred/i);
  });

  it('E8-11: renders plain-language guardrail rule explanations on every control', () => {
    render(<GuardrailControls />);
    expect(screen.getByLabelText(/Rule info: high-value limit/i)).toHaveAttribute(
      'title',
      expect.stringContaining('Human Account Manager'),
    );
    expect(screen.getByLabelText(/IST quiet hours rule explanation/i)).toHaveAttribute(
      'title',
      expect.stringContaining('9:00 AM'),
    );
    expect(screen.getByLabelText(/Gateway health rule explanation/i)).toHaveAttribute(
      'title',
      expect.stringContaining('deferred'),
    );
    expect(screen.getByLabelText(/Enterprise escalation rule explanation/i)).toHaveAttribute(
      'title',
      expect.stringContaining('Enterprise'),
    );
  });
});
