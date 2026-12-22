import { useMemo } from 'react';
import { Clock, FileJson, FileSpreadsheet, IndianRupee, Moon, ShieldCheck } from 'lucide-react';
import { useCountUp } from '@/hooks/useCountUp';
import { selectKpis, useRecoveryStore } from '@/store';
import {
  buildExportFilename,
  downloadFile,
  exportAuditCSV,
  exportAuditJSON,
} from '@/utils/exporters';
import {
  formatINR,
  formatSimulatedHourIST,
  isWithinBusinessHoursIST,
} from '@/utils/formatters';

/**
 * Top application bar with live ₹ Recovered ticker, simulated IST clock badge,
 * and full-batch compliance audit export (CSV / JSON).
 */
export function TopNav() {
  const transactions = useRecoveryStore((s) => s.transactions);
  const auditLogs = useRecoveryStore((s) => s.auditLogs);
  const config = useRecoveryStore((s) => s.config);
  const initialAtRiskTotal = useRecoveryStore((s) => s.initialAtRiskTotal);
  const isRunning = useRecoveryStore((s) => s.batch.isRunning);

  const kpis = useMemo(
    () => selectKpis({ transactions, auditLogs, initialAtRiskTotal }),
    [transactions, auditLogs, initialAtRiskTotal],
  );
  const animatedRecovered = useCountUp(kpis.recoveredAmount);
  const inBusinessHours = isWithinBusinessHoursIST(config.simulatedHourIST);
  const hasLogs = auditLogs.length > 0;

  const handleExportCSV = () => {
    const csv = exportAuditCSV(auditLogs);
    downloadFile(csv, buildExportFilename('csv'), 'text/csv;charset=utf-8;');
  };

  const handleExportJSON = () => {
    const json = exportAuditJSON(auditLogs, kpis, config);
    downloadFile(json, buildExportFilename('json'), 'application/json;charset=utf-8;');
  };

  return (
    <header className="sticky top-0 z-30 border-b border-navy-700 bg-navy-950/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand shadow-glow">
            <ShieldCheck className="h-5 w-5 text-white" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-base font-bold leading-tight sm:text-lg">AI Revenue Recovery</h1>
            <p className="hidden text-xs text-slate-400 sm:block">
              Find revenue that&apos;s slipping away and win it back
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {/* Simulated IST Clock Badge */}
          <div
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium lg:flex ${
              inBusinessHours
                ? 'border-navy-700 bg-navy-900 text-slate-300'
                : 'border-atRisk/40 bg-atRisk/10 text-atRisk'
            }`}
            title={
              inBusinessHours
                ? 'Simulated IST clock is within allowed outreach hours (9:00 AM – 8:00 PM IST)'
                : 'Quiet hours active — customer outreach will be flagged and queued for 9:00 AM IST'
            }
          >
            {inBusinessHours ? (
              <Clock className="h-3.5 w-3.5 text-cyan-accent" aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-atRisk" aria-hidden="true" />
            )}
            <span className="num">{formatSimulatedHourIST(config.simulatedHourIST)}</span>
          </div>

          {/* Live ₹ Recovered Ticker */}
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors ${
              isRunning
                ? 'border-recovered/60 bg-recovered/10'
                : 'border-navy-700 bg-navy-900'
            }`}
            aria-label="Live revenue recovered"
          >
            <IndianRupee
              className={`h-4 w-4 text-recovered ${isRunning ? 'animate-pulse' : ''}`}
              aria-hidden="true"
            />
            <span className="hidden text-xs text-slate-400 sm:inline">Recovered</span>
            <span
              data-testid="topnav-recovered-ticker"
              className="num text-sm font-semibold text-recovered"
            >
              {formatINR(animatedRecovered)}
            </span>
          </div>

          {/* Compliance Audit Export Buttons */}
          <div className="flex items-center gap-1.5" role="group" aria-label="Export full audit log">
            <button
              type="button"
              className="btn-ghost px-2.5 py-1.5 text-xs"
              disabled={!hasLogs}
              onClick={handleExportCSV}
              title={
                hasLogs
                  ? 'Export full compliance audit log as CSV'
                  : 'Run a recovery batch to enable compliance audit export'
              }
            >
              <FileSpreadsheet className="h-4 w-4 text-recovered" aria-hidden="true" />
              <span className="hidden sm:inline">CSV</span>
            </button>
            <button
              type="button"
              className="btn-ghost px-2.5 py-1.5 text-xs"
              disabled={!hasLogs}
              onClick={handleExportJSON}
              title={
                hasLogs
                  ? 'Export full compliance audit log as JSON'
                  : 'Run a recovery batch to enable compliance audit export'
              }
            >
              <FileJson className="h-4 w-4 text-cyan-accent" aria-hidden="true" />
              <span className="hidden sm:inline">JSON</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
