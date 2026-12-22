import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { TopNav } from '@/components/layout/TopNav';
import { KpiCards } from '@/components/overview/KpiCards';
import { BatchControlBar } from '@/components/runner/BatchControlBar';
import { GuardrailControls } from '@/components/runner/GuardrailControls';
import { selectKpis, useRecoveryStore } from '@/store';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';
import { formatINR } from '@/utils/formatters';

describe('Phase 5: Recovery Command Center & Runner Controls', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG, batchSpeedMs: 0 });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('E5-01 & E5-02: renders all 4 KPI cards with values matching selectKpis', () => {
    render(
      <>
        <TopNav />
        <KpiCards />
      </>,
    );

    expect(screen.getByText(/Total Revenue at Risk/i)).toBeInTheDocument();
    expect(screen.getByText(/Measured Revenue Recovered/i)).toBeInTheDocument();
    expect(screen.getByText(/Escalated to Human/i)).toBeInTheDocument();
    expect(screen.getByText(/Stopped \(Compliance\/Max Retries\)/i)).toBeInTheDocument();

    const kpis = selectKpis(useRecoveryStore.getState());
    expect(screen.getByTestId('kpi-at-risk-amount')).toHaveTextContent(formatINR(kpis.atRiskAmount));
    expect(screen.getByTestId('kpi-recovered-amount')).toHaveTextContent(
      formatINR(kpis.recoveredAmount),
    );
    expect(screen.getByTestId('topnav-recovered-ticker')).toHaveTextContent(
      formatINR(kpis.recoveredAmount),
    );
    expect(screen.getByTestId('kpi-escalated-amount')).toHaveTextContent(
      formatINR(kpis.escalatedAmount),
    );
    expect(screen.getByTestId('kpi-stopped-count')).toHaveTextContent(String(kpis.stoppedCount));
  });

  it('E5-07: Run button shows Running… when active and disables with message when queue is empty', () => {
    const { rerender } = render(<BatchControlBar />);

    // Simulate active run
    act(() => {
      useRecoveryStore.setState((s) => ({
        batch: { ...s.batch, isRunning: true, total: 75, processed: 10 },
      }));
    });
    rerender(<BatchControlBar />);
    const runningBtn = screen.getByRole('button', { name: /Running/i });
    expect(runningBtn).toBeDisabled();

    // Simulate empty AT_RISK queue
    act(() => {
      useRecoveryStore.setState((s) => ({
        transactions: s.transactions.map((t) => ({ ...t, status: 'RECOVERED' })),
        batch: { ...s.batch, isRunning: false, isPaused: false },
      }));
    });
    rerender(<BatchControlBar />);
    expect(screen.getByRole('button', { name: /Run Recovery Agent Batch/i })).toBeDisabled();
    expect(screen.getByText(/No AT_RISK transactions/i)).toBeInTheDocument();
  });

  it('E5-08: disables all guardrail controls while batch.isRunning is true', () => {
    useRecoveryStore.setState((s) => ({
      batch: { ...s.batch, isRunning: true },
    }));
    render(<GuardrailControls />);

    expect(screen.getByLabelText(/Escalation Threshold/i)).toBeDisabled();
    expect(screen.getByLabelText(/Simulated IST Clock/i)).toBeDisabled();
    expect(screen.getByLabelText(/Escalate Enterprise accounts on failure/i)).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Healthy$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Degraded$/i })).toBeDisabled();
  });

  it('E5-09: validates custom escalation threshold and keeps last valid value on bad inputs', () => {
    render(<GuardrailControls />);
    const input = screen.getByLabelText(/Escalation Threshold/i);

    for (const bad of ['0', '-1', '', 'abc', '200000']) {
      fireEvent.change(input, { target: { value: bad } });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(useRecoveryStore.getState().config.highValueThresholdINR).toBe(50_000);
    }

    fireEvent.change(input, { target: { value: '35000' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(useRecoveryStore.getState().config.highValueThresholdINR).toBe(35_000);
  });
});
