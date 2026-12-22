import { render, screen } from '@testing-library/react';
import App from '@/App';
import { useRecoveryStore } from '@/store';
import { DEFAULT_GUARDRAIL_CONFIG } from '@/types/config';

describe('App shell', () => {
  beforeEach(() => {
    useRecoveryStore.getState().updateConfig({ ...DEFAULT_GUARDRAIL_CONFIG });
    useRecoveryStore.getState().resetData(75, 20261221);
  });

  it('renders the product title and tagline', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: /AI Revenue Recovery/i })).toBeInTheDocument();
    expect(screen.getByText(/Find revenue that's slipping away/i)).toBeInTheDocument();
  });

  it('renders the live primary batch CTA enabled when AT_RISK transactions exist', () => {
    render(<App />);
    expect(
      screen.getByRole('button', { name: /Run Recovery Agent Batch/i }),
    ).toBeEnabled();
  });

  it('resolves the @/ path alias', async () => {
    const mod = await import('@/components/layout/TopNav');
    expect(typeof mod.TopNav).toBe('function');
  });
});
