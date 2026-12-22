import { useState } from 'react';
import { Activity, Clock, Info, Moon, Shield, SlidersHorizontal } from 'lucide-react';
import { useRecoveryStore } from '@/store';
import { AMOUNT_MAX_INR, AMOUNT_MIN_INR } from '@/types/transaction';
import {
  formatINR,
  formatSimulatedHourIST,
  isWithinBusinessHoursIST,
} from '@/utils/formatters';

const THRESHOLD_PRESETS = [25_000, 50_000, 75_000] as const;

/**
 * Interactive Guardrail Playground allowing users to test escalation thresholds,
 * Enterprise routing, IST quiet hours, and gateway health between batch runs.
 * All controls lock automatically while a batch is running (E5-08).
 */
export function GuardrailControls() {
  const config = useRecoveryStore((s) => s.config);
  const isRunning = useRecoveryStore((s) => s.batch.isRunning);
  const updateConfig = useRecoveryStore((s) => s.updateConfig);

  const [customInput, setCustomInput] = useState<string>(String(config.highValueThresholdINR));
  const [thresholdError, setThresholdError] = useState<string | null>(null);

  const inBusinessHours = isWithinBusinessHoursIST(config.simulatedHourIST);

  const handlePresetClick = (value: number) => {
    setCustomInput(String(value));
    setThresholdError(null);
    updateConfig({ highValueThresholdINR: value });
  };

  const handleCustomThresholdChange = (raw: string) => {
    setCustomInput(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      setThresholdError(`Enter an amount between ${formatINR(AMOUNT_MIN_INR)} and ${formatINR(AMOUNT_MAX_INR)}`);
      return;
    }
    const parsed = Number(trimmed);
    if (
      !Number.isFinite(parsed) ||
      !Number.isInteger(parsed) ||
      parsed < AMOUNT_MIN_INR ||
      parsed > AMOUNT_MAX_INR
    ) {
      setThresholdError(
        `Threshold must be an integer between ${formatINR(AMOUNT_MIN_INR)} and ${formatINR(AMOUNT_MAX_INR)}`,
      );
      return;
    }
    setThresholdError(null);
    updateConfig({ highValueThresholdINR: parsed });
  };

  return (
    <section aria-label="Guardrail configuration" className="surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-cyan-accent" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-white">Guardrail Playground</h2>
          {isRunning && (
            <span className="pill bg-navy-800 text-slate-400 ring-navy-600">
              Locked during batch run
            </span>
          )}
        </div>
        <span
          className="pill bg-navy-800 text-slate-300 ring-navy-600 num"
          title="Hard-coded compliance ceiling: no transaction may exceed 3 automated recovery attempts."
        >
          <Shield className="h-3 w-3 text-cyan-accent" aria-hidden="true" />
          Hard Stop: {config.maxRetries}/{config.maxRetries} Max Retries
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {/* 1. High-Value Escalation Threshold */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="escalation-threshold-input"
              className="block text-xs font-medium text-slate-200"
            >
              Escalation Threshold (INR)
            </label>
            <span
              title="Any failed transaction at or above this INR amount is immediately routed to a Human Account Manager instead of retrying."
              aria-label="Rule info: high-value limit"
              className="cursor-help text-slate-400 hover:text-cyan-accent"
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {THRESHOLD_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isRunning}
                onClick={() => handlePresetClick(preset)}
                className={`rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                  config.highValueThresholdINR === preset && !thresholdError
                    ? 'border-brand bg-brand/20 text-white'
                    : 'border-navy-600 bg-navy-950 text-slate-400 hover:text-white'
                }`}
              >
                ₹{preset / 1000}k
              </button>
            ))}
            <input
              id="escalation-threshold-input"
              type="text"
              inputMode="numeric"
              disabled={isRunning}
              value={customInput}
              onChange={(e) => handleCustomThresholdChange(e.target.value)}
              aria-invalid={Boolean(thresholdError)}
              className="num w-24 rounded-md border border-navy-600 bg-navy-950 px-2 py-1 text-xs text-white focus:border-brand disabled:cursor-not-allowed disabled:opacity-50"
              placeholder="50000"
            />
          </div>
          {thresholdError ? (
            <p role="alert" className="text-[11px] text-stopped">
              {thresholdError}
            </p>
          ) : (
            <p className="text-[11px] text-slate-400">
              Active: <span className="num text-slate-200">{formatINR(config.highValueThresholdINR)}</span>+
            </p>
          )}
        </div>

        {/* 2. Simulated IST Clock */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <label htmlFor="ist-clock-slider" className="text-xs font-medium text-slate-200">
                Simulated IST Clock
              </label>
              <span
                title="Customer outreach is allowed only between 9:00 AM and 8:00 PM IST. Outside this window, outreach is flagged and queued for 9:00 AM IST without consuming an attempt."
                aria-label="IST quiet hours rule explanation"
                className="cursor-help text-slate-400 hover:text-cyan-accent"
              >
                <Info className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </div>
            <span
              className={`num text-[11px] font-semibold ${
                inBusinessHours ? 'text-cyan-accent' : 'text-atRisk'
              }`}
            >
              {formatSimulatedHourIST(config.simulatedHourIST)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => updateConfig({ simulatedHourIST: 14 })}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                inBusinessHours
                  ? 'border-brand bg-brand/20 text-white'
                  : 'border-navy-600 bg-navy-950 text-slate-400 hover:text-white'
              }`}
            >
              <Clock className="h-3 w-3" aria-hidden="true" />
              2:00 PM
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => updateConfig({ simulatedHourIST: 22.5 })}
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                !inBusinessHours
                  ? 'border-atRisk/60 bg-atRisk/20 text-atRisk'
                  : 'border-navy-600 bg-navy-950 text-slate-400 hover:text-white'
              }`}
            >
              <Moon className="h-3 w-3" aria-hidden="true" />
              10:30 PM
            </button>
          </div>
          <input
            id="ist-clock-slider"
            type="range"
            min={0}
            max={23.5}
            step={0.5}
            disabled={isRunning}
            value={config.simulatedHourIST}
            onChange={(e) => updateConfig({ simulatedHourIST: Number(e.target.value) })}
            className="h-1.5 w-full cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>

        {/* 3. Gateway Health */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <span className="block text-xs font-medium text-slate-200">Payment Gateway Health</span>
            <span
              title="When Degraded, Smart Retry interventions (BANK_DOWNTIME, SOFT_DECLINE) are safely deferred without wasting a retry attempt."
              aria-label="Gateway health rule explanation"
              className="cursor-help text-slate-400 hover:text-cyan-accent"
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Gateway health">
            <button
              type="button"
              disabled={isRunning}
              onClick={() => updateConfig({ gatewayHealth: 'HEALTHY' })}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                config.gatewayHealth === 'HEALTHY'
                  ? 'border-recovered/60 bg-recovered/15 text-recovered'
                  : 'border-navy-600 bg-navy-950 text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Healthy
            </button>
            <button
              type="button"
              disabled={isRunning}
              onClick={() => updateConfig({ gatewayHealth: 'DEGRADED' })}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                config.gatewayHealth === 'DEGRADED'
                  ? 'border-atRisk/60 bg-atRisk/15 text-atRisk'
                  : 'border-navy-600 bg-navy-950 text-slate-400 hover:text-white'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              Degraded
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            Degraded defers Smart Retries without consuming attempts.
          </p>
        </div>

        {/* 4. Enterprise Escalation Toggle */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5">
            <span className="block text-xs font-medium text-slate-200">Enterprise Escalation</span>
            <span
              title="When enabled, any failed Enterprise-tier transaction is immediately escalated to a Human Account Manager regardless of amount."
              aria-label="Enterprise escalation rule explanation"
              className="cursor-help text-slate-400 hover:text-cyan-accent"
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              aria-label="Escalate Enterprise accounts on failure"
              disabled={isRunning}
              checked={config.escalateEnterpriseOnFail}
              onChange={(e) => updateConfig({ escalateEnterpriseOnFail: e.target.checked })}
              className="h-4 w-4 rounded border-navy-600 bg-navy-950 accent-brand disabled:cursor-not-allowed disabled:opacity-50"
            />
            <span className="text-xs text-slate-200">
              Escalate Enterprise on fail
            </span>
          </label>
          <p className="text-[11px] text-slate-400">
            Routes failed Enterprise accounts directly to a Human AM.
          </p>
        </div>
      </div>
    </section>
  );
}
