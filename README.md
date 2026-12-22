# AI Revenue Recovery Agent

> **Find revenue that's slipping away and win it back.**

A local-first, single-page **Recovery Command Center** that simulates an autonomous, bounded, and auditable revenue-recovery agent for Indian fintech payments and recurring subscriptions (in INR `₹`). Runs 100% offline with zero external API keys or live payment credentials.

---

## Key Capabilities & Evaluation Criteria

1. **Measured Money Recovered:** Live animated `₹ Recovered` ticker, 4 KPI cards (Total Revenue at Risk, Measured Revenue Recovered `₹` & `%`, Escalated to Human, Stopped breakdown), and Recharts stacked bar charts segmented by `failure_code` and `payment_method`. Every rupee shown in the UI reconciles 1:1 with `amount_recovered` in the audit log.
2. **Compliant Escalation:** Automatic routing of high-value failures (`≥ ₹50,000`, configurable) and `Enterprise` account failures to a Human Account Manager, alongside IST quiet-hours enforcement (`9:00 AM – 8:00 PM IST`).
3. **Clear Stopping Rules (Bounded Recovery):** Deterministic pre- and post-execution guardrails enforcing hard stops on `RECOVERED`, `opt_out = true`, `attempts_made >= 3`, and a deferral cap (5 deferrals) so queues always terminate cleanly without infinite loops.
4. **Complete Audit Trail & Compliance Export:** Every agent evaluation emits an immutable chronological `AuditLogEntry` (`Detection → Root Cause Diagnosis → Intervention Chosen → Guardrail Checks → Outcome → Timestamp`) inspectable in the slide-over Audit Trail Drawer and exportable as RFC-4180 Excel-safe CSV or structured JSON.

---

## Quick Start

### Prerequisites
- Node.js 18+ and npm

### Setup & Run
```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

### Available Scripts
```bash
npm run dev          # Start local Vite dev server
npm run build        # Strict TypeScript type-check + production build (tsc -b && vite build)
npm run preview      # Preview the production build locally
npm run test         # Run full Vitest test suite (unit, store, UI, and E2E demo tests)
npm run test:watch   # Run Vitest in watch mode
npm run typecheck    # Run strict TypeScript check without emitting files
```

---

## Architecture Summary

The application uses a layered, client-side architecture where the **AI Recovery Agent Engine** is isolated as pure, deterministic TypeScript modules with zero UI or network dependencies:

```text
src/
├── types/          # Strict TS domain schemas (Transaction, AuditLogEntry, GuardrailConfig)
├── data/           # Deterministic Mulberry32 seeded INR dataset generator (75 events)
├── engine/         # Pure agent pipeline: guardrails, diagnosis, gatewaySimulator, recoveryAgent
├── store/          # Zustand store, async step-by-step batch runner, memoized KPI & chart selectors
├── utils/          # INR/IST formatters, Mulberry32 PRNG, CSV/JSON compliance exporters
├── hooks/          # useCountUp (with prefers-reduced-motion support)
└── components/
    ├── layout/     # TopNav (live ₹ ticker, IST badge, full audit export), BatchToast
    ├── overview/   # KpiCards (4 KPI cards), RecoveryCharts (Recharts stacked bars)
    ├── runner/     # BatchControlBar (Run/Pause/Reset/Speed), GuardrailControls (live playground)
    ├── queue/      # FilterBar (search, multi-select chips, amount presets), TransactionTable
    └── audit/      # AuditTrailDrawer (chronological 6-stage timeline + single-tx export)
```

### Connected Workflows
| Workflow | Trigger Failure Codes | Agent Strategy |
| :--- | :--- | :--- |
| **Payment Degradation → Root Cause → Smart Retry** | `BANK_DOWNTIME`, `SOFT_DECLINE` | Checks simulated gateway health before executing `SMART_RETRY`; defers without consuming an attempt when gateway is `DEGRADED`. |
| **Failed-Subscription Recovery** | `INSUFFICIENT_FUNDS`, `CARD_EXPIRED`, `MANDATE_EXPIRED` | Never blind-retries expired credentials (`CARD_EXPIRED` / `MANDATE_EXPIRED` always route to `UPDATE_PAYMENT_METHOD_LINK`; `INSUFFICIENT_FUNDS` routes to `WHATSAPP_EMAIL_NUDGE`). Enforces IST quiet hours before customer outreach. |

---

## Guardrail Rules (Precedence Order)

1. **`ALREADY_RECOVERED` (Hard Stop):** Transactions already in `RECOVERED` status are skipped (`amount_recovered = 0`) to prevent double-counting.
2. **`OPT_OUT_COMPLIANCE` (Hard Stop):** Any transaction with `opt_out === true` is immediately `STOPPED` with zero attempts consumed — overrides both max retries and human escalation.
3. **`MAX_RETRIES` (Hard Stop):** Transactions with `attempts_made >= 3` are immediately `STOPPED` with no intervention.
4. **`QUIET_HOURS_IST` (Outreach Gate):** Customer outreach interventions (`WHATSAPP_EMAIL_NUDGE`, `UPDATE_PAYMENT_METHOD_LINK`) outside `9:00 AM – 8:00 PM IST` are `FLAGGED`, queued for `9:00 AM IST`, and consume **zero attempts**. Smart retries are unaffected.
5. **`GATEWAY_HEALTH` (Retry Gate):** When the simulated gateway is `DEGRADED`, `SMART_RETRY` interventions are `RETRY_DEFERRED` and consume **zero attempts**.
6. **`HIGH_VALUE_ESCALATION` & `ENTERPRISE_ESCALATION` (Post-Failure):** After a failed intervention, transactions with `amount >= highValueThresholdINR` (default `₹50,000`) or `Enterprise` tier (when `escalateEnterpriseOnFail` is enabled) are routed to `ESCALATED` (Human Account Manager).
7. **`DEFERRAL_LIMIT` (Bounded Termination):** After 5 consecutive deferrals on the same transaction, it is escalated (if high-value/Enterprise) or `STOPPED` so no transaction can loop forever.

---

## Demo Walkthrough Script

Follow these 8 steps in the running Command Center to demonstrate every evaluation criterion:

1. **Baseline Load:** Open the app. Verify ~75 `AT_RISK` events, total `₹` at risk in the KPI cards, and pre-seeded opt-out (`🚫`) and `3/3` retry records in the Transaction Queue.
2. **Batch #1 (Business Hours `2:00 PM IST`, Healthy Gateway):** Click **Run Recovery Agent Batch**. Watch the live `₹ Recovered` ticker and charts climb in real time. Pre-seeded opt-out and `3/3` records transition immediately to `STOPPED`; failed `₹50,000+` and `Enterprise` transactions transition to `ESCALATED`.
3. **Audit Drill-Down:** Filter by `ESCALATED` + `Enterprise` and click an escalated high-value row (or press `Enter`). Inspect the 6-stage chronological timeline with `PASSED` / `BLOCKED` / `FLAGGED` guardrail pills and escalation banner, then export its single-transaction JSON.
4. **Quiet Hours Test:** Switch the simulated IST clock in Guardrail Controls to **10:30 PM (Quiet)** and run **Batch #2**. Outreach interventions are `FLAGGED` (`🌙`) and queued for `9:00 AM IST` without consuming attempts.
5. **Gateway Degradation Test:** Switch IST clock back to **2:00 PM**, set Gateway Health to **Degraded**, and run **Batch #3** (if all `BANK_DOWNTIME`/`SOFT_DECLINE` events already resolved during Batches #1–#2, click **Reset** first to demonstrate on fresh Smart Retry candidates). `BANK_DOWNTIME` and `SOFT_DECLINE` smart retries are `RETRY_DEFERRED` without consuming attempts.
6. **Opt-Out Compliance Test:** Set Gateway Health back to **Healthy**, toggle **Opt-Out** on any remaining `AT_RISK` row, and run the next batch. Verify the row is immediately `STOPPED` with `OPT_OUT_COMPLIANCE: BLOCKED`.
7. **Bounded Recovery:** Continue running batches until the `AT_RISK` queue reaches `0`. Every transaction terminates in `RECOVERED`, `ESCALATED`, or `STOPPED` with `attempts_made <= 3`, and the Run button disables cleanly with an all-resolved message.
8. **Compliance Export:** Click **Export Audit** in the top navigation bar to download the full CSV and JSON compliance audit logs. Verify the JSON `summary.total_revenue_recovered_inr` and `recovery_rate_percent` match the Command Center KPI cards exactly.

---

## References
- [ProblemStatement.md](./ProblemStatement.md)
- [Architecture.md](./Architecture.md)
- [ImplementationPlan.md](./ImplementationPlan.md)
- [edge-case.md](./edge-case.md)
- [eval.md](./eval.md)
