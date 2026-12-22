import { AuditTrailDrawer } from '@/components/audit/AuditTrailDrawer';
import { BatchToast } from '@/components/layout/BatchToast';
import { TopNav } from '@/components/layout/TopNav';
import { KpiCards } from '@/components/overview/KpiCards';
import { RecoveryCharts } from '@/components/overview/RecoveryCharts';
import { FilterBar } from '@/components/queue/FilterBar';
import { TransactionTable } from '@/components/queue/TransactionTable';
import { BatchControlBar } from '@/components/runner/BatchControlBar';
import { GuardrailControls } from '@/components/runner/GuardrailControls';

/**
 * Recovery Command Center main application shell.
 */
export default function App() {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>
      <TopNav />
      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 py-6 sm:px-6 lg:px-8"
      >
        <KpiCards />
        <BatchControlBar />
        <GuardrailControls />
        <RecoveryCharts />
        <section aria-label="Transaction queue" className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-white">Transaction Queue</h2>
              <p className="text-xs text-slate-400">
                Click any row (or press Enter) to inspect its chronological compliance audit trail.
              </p>
            </div>
          </div>
          <FilterBar />
          <TransactionTable />
        </section>
      </main>
      <AuditTrailDrawer />
      <BatchToast />
      <footer className="border-t border-navy-700 py-4 text-center text-xs text-slate-400">
        Local simulation only: no external APIs or live payment credentials.
      </footer>
    </div>
  );
}
