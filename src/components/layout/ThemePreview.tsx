import { CheckCircle2, AlertTriangle, Loader2, UserRoundCog, OctagonX } from 'lucide-react';
import type { ReactNode } from 'react';

interface StatusToken {
  label: string;
  className: string;
  swatch: string;
  icon: ReactNode;
}

const STATUS_TOKENS: StatusToken[] = [
  {
    label: 'RECOVERED',
    className: 'text-recovered bg-recovered/10 ring-recovered/30',
    swatch: 'bg-recovered',
    icon: <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />,
  },
  {
    label: 'AT_RISK',
    className: 'text-atRisk bg-atRisk/10 ring-atRisk/30',
    swatch: 'bg-atRisk',
    icon: <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />,
  },
  {
    label: 'RECOVERING',
    className: 'text-recovering bg-recovering/10 ring-recovering/30',
    swatch: 'bg-recovering',
    icon: <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />,
  },
  {
    label: 'ESCALATED',
    className: 'text-escalated bg-escalated/10 ring-escalated/30',
    swatch: 'bg-escalated',
    icon: <UserRoundCog className="h-3.5 w-3.5" aria-hidden="true" />,
  },
  {
    label: 'STOPPED',
    className: 'text-stopped bg-stopped/10 ring-stopped/30',
    swatch: 'bg-stopped',
    icon: <OctagonX className="h-3.5 w-3.5" aria-hidden="true" />,
  },
];

const SURFACES = [
  { name: 'navy-950', hex: '#0B1221', className: 'bg-navy-950' },
  { name: 'navy-900', hex: '#111C33', className: 'bg-navy-900' },
  { name: 'navy-800', hex: '#162340', className: 'bg-navy-800' },
  { name: 'brand', hex: '#2563EB', className: 'bg-brand' },
  { name: 'cyan-accent', hex: '#38BDF8', className: 'bg-cyan-accent' },
];

const SAMPLE_AMOUNTS = ['₹499', '₹18,500', '₹50,000', '₹1,25,000'];

/**
 * Phase 0 design-system preview, used to check theme tokens (eval E0-07 / E0-08).
 * Replaced by the Recovery Command Center in Phase 5.
 */
export function ThemePreview() {
  return (
    <section aria-labelledby="theme-preview-title" className="space-y-6">
      <div className="card p-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-cyan-accent">Phase 0 · Scaffolding</p>
        <h2 id="theme-preview-title" className="mt-1 text-2xl font-bold">
          Recovery Command Center
        </h2>
        <p className="mt-2 max-w-2xl text-sm text-slate-400">
          Project scaffold and design system are ready. The agent engine, batch runner, transaction queue and
          audit trail arrive in later phases.
        </p>
        <button type="button" className="btn-primary mt-5" disabled>
          Run Recovery Agent Batch
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5">
          <h3 className="text-sm font-semibold">Surfaces &amp; Accents</h3>
          <ul className="mt-4 space-y-2">
            {SURFACES.map((s) => (
              <li key={s.name} className="flex items-center gap-3 text-sm">
                <span className={`h-6 w-6 rounded-md ring-1 ring-white/10 ${s.className}`} aria-hidden="true" />
                <span className="font-mono text-slate-300">{s.name}</span>
                <span className="ml-auto font-mono text-xs text-slate-500">{s.hex}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold">Status Tokens</h3>
          <ul className="mt-4 space-y-2.5">
            {STATUS_TOKENS.map((t) => (
              <li key={t.label} className="flex items-center gap-3">
                <span className={`h-2.5 w-2.5 rounded-full ${t.swatch}`} aria-hidden="true" />
                <span className={`pill ${t.className}`}>
                  {t.icon}
                  {t.label}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="card p-5">
          <h3 className="text-sm font-semibold">Tabular INR Alignment</h3>
          <table className="mt-4 w-full text-sm">
            <tbody>
              {SAMPLE_AMOUNTS.map((amt) => (
                <tr key={amt} className="border-b border-navy-700 last:border-0">
                  <td className="py-2 text-slate-400">Amount</td>
                  <td className="num py-2 text-right text-white">{amt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
