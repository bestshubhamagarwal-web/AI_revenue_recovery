# Phase-wise Implementation Plan: AI Revenue Recovery Agent

> **References:** [ProblemStatement.md](./ProblemStatement.md) · [Architecture.md](./Architecture.md)  
> **Goal:** Ship a fully functional, local-first, single-page Recovery Command Center that demonstrates **measured ₹ recovered**, **compliant escalation**, **clear stopping rules**, and a **complete audit trail**.

---

## Phase Overview

| Phase | Name | Key Output | Depends On | Est. Effort |
| :--- | :--- | :--- | :--- | :--- |
| **0** | Project Scaffolding & Design System | Running Vite + React + TS + Tailwind app with fintech theme tokens | — | 0.5 day |
| **1** | Domain Types & Seed Data | Strict TS schemas + deterministic 75-record INR dataset | 0 | 0.5 day |
| **2** | Recovery Agent Engine (Core Logic) | Guardrails, diagnosis router, gateway simulator, agent orchestrator | 1 | 1–1.5 days |
| **3** | Engine Verification (Unit Tests) | Vitest suite covering the 9-case test matrix | 2 | 0.5 day |
| **4** | State Store & Batch Simulation Runner | Zustand store, async step-by-step batch loop, KPI selectors | 2 | 0.5–1 day |
| **5** | UI: Command Center & Runner Controls | TopNav ticker, KPI cards, charts, batch bar, guardrail playground | 4 | 1 day |
| **6** | UI: Transaction Queue & Filters | Searchable, filterable, sortable table with opt-out toggle | 4 | 0.5–1 day |
| **7** | UI: Audit Trail Drawer & Compliance Export | Timeline drawer + CSV/JSON exporters | 4, 6 | 0.5–1 day |
| **8** | Integration, Polish & Responsiveness | Animations, empty states, mobile layout, accessibility | 5–7 | 0.5 day |
| **9** | End-to-End Verification & Demo Readiness | Full scenario walkthrough, README, demo script | 8 | 0.5 day |

**Total estimate:** ~6–8 working days (single developer).

```mermaid
flowchart LR
    P0["P0 Scaffold"] --> P1["P1 Types & Seed"]
    P1 --> P2["P2 Agent Engine"]
    P2 --> P3["P3 Engine Tests"]
    P2 --> P4["P4 Store & Runner"]
    P4 --> P5["P5 Command Center UI"]
    P4 --> P6["P6 Queue & Filters"]
    P6 --> P7["P7 Audit Drawer & Export"]
    P5 --> P8["P8 Polish"]
    P7 --> P8
    P3 --> P9["P9 E2E Verification"]
    P8 --> P9
```

---

## Phase 0 — Project Scaffolding & Design System

**Objective:** A clean, running baseline with the Razorpay-inspired dark-navy theme ready to use.

### Tasks
1. Scaffold the app: `npm create vite@latest . -- --template react-ts`.
2. Install dependencies:
   - Runtime: `zustand`, `recharts`, `lucide-react`, `clsx`
   - Dev: `tailwindcss`, `postcss`, `autoprefixer`, `vitest`, `@testing-library/react`, `jsdom`
3. Configure Tailwind with design tokens from Architecture §8:
   - Surfaces: `navy-950 #0B1221`, `navy-900 #111C33`, `navy-800 #162340`
   - Accents: `brand #2563EB`, `cyan #38BDF8`
   - Status colors: `recovered #10B981`, `atRisk #F59E0B`, `recovering #3B82F6`, `escalated #8B5CF6`, `stopped #EF4444`
4. Add fonts (Inter / Plus Jakarta Sans) and a global `tabular-nums` utility for currency columns.
5. Create the folder skeleton from Architecture §2 (`types/`, `data/`, `engine/`, `store/`, `utils/`, `components/*`).
6. Configure strict TypeScript (`"strict": true`, `noUncheckedIndexedAccess`) and path alias `@/` → `src/`.

### Deliverables
- `npm run dev` renders an empty dark-navy shell with header placeholder.
- `npm run test` runs (zero tests) successfully.

### Exit Criteria
- [ ] App boots with no console errors.
- [ ] Theme tokens usable as Tailwind classes (e.g., `bg-navy-900`, `text-recovered`).

---

## Phase 1 — Domain Types & Seed Data

**Objective:** Lock the data contract and generate a realistic, reproducible dataset.

### Tasks
1. **`types/transaction.ts`** — `CustomerTier`, `PaymentMethod`, `FailureCode`, `RecoveryStatus`, `InterventionType`, `Transaction` (all 12 required fields + runtime metadata: `workflow_type`, `last_intervention`, `quiet_hours_flagged`, `escalation_reason`, `stop_reason`).
2. **`types/audit.ts`** — `GuardrailCheck`, `AuditLogEntry`, `AuditStage`.
3. **`types/config.ts`** — `GuardrailConfig`, `BatchMetrics`, `BatchRunSummary`, plus `DEFAULT_GUARDRAIL_CONFIG` (`maxRetries: 3`, `highValueThresholdINR: 50000`, `escalateEnterpriseOnFail: true`, `simulatedHourIST: 14`, `gatewayHealth: "HEALTHY"`, `batchSpeedMs: 120`).
4. **`utils/formatters.ts`** — `formatINR()` via `Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })`, `formatIST()`, `isWithinBusinessHoursIST(hour)`.
5. **`data/seedGenerator.ts`**:
   - Seeded PRNG (e.g., mulberry32) for deterministic output.
   - Generate **75 records** (param-configurable 50–100) following the distribution table in Architecture §5 (tier-aligned amounts, payment method & failure code mix).
   - Derive `workflow_type` (`BANK_DOWNTIME`/`SOFT_DECLINE` → `PAYMENT_DEGRADATION`; others → `FAILED_SUBSCRIPTION`).
   - Inject edge cases: ~8% `attempts_made = 3`, ~7% `opt_out = true`, ~15–20% ≥ ₹50,000.
   - Realistic Indian customer/merchant names; IDs like `TXN_10492`, `CUST_2041`.

### Deliverables
- `generateSeedData(count?: number, seed?: number): Transaction[]`

### Exit Criteria
- [ ] All amounts within ₹499 – ₹1,25,000; all enums valid.
- [ ] Same seed ⇒ identical dataset across reloads.
- [ ] Dataset contains at least one record for every failure code, payment method, tier, and edge case.

---

## Phase 2 — Recovery Agent Engine (Core Logic)

**Objective:** Implement the bounded, auditable decision pipeline as **pure, side-effect-free TypeScript** (no React imports).

### Tasks
1. **`engine/guardrails.ts`**
   - `checkPreActionGuardrails(tx, config): { blocked: boolean; checks: GuardrailCheck[]; newStatus?; stopReason? }` — strict order: `ALREADY_RECOVERED` → `OPT_OUT_COMPLIANCE` → `MAX_RETRIES`.
   - `checkQuietHours(intervention, config): GuardrailCheck` — applies only to outreach interventions; `FLAGGED` outside 9:00–20:00 IST.
   - `checkEscalation(tx, config): GuardrailCheck | null` — `amount >= threshold && attempts_made >= 1` OR (`escalateEnterpriseOnFail` && `Enterprise`).
2. **`engine/diagnosis.ts`**
   - `diagnose(tx): { rootCause: string; intervention: InterventionType; allowsBlindRetry: boolean }` mapping per Architecture §6.2 Step 2.
   - Guarantee `MANDATE_EXPIRED` / `CARD_EXPIRED` never map to `SMART_RETRY`.
3. **`engine/gatewaySimulator.ts`**
   - `checkGatewayHealth(config)` → `HEALTHY | DEGRADED`.
   - `resolveOutcome(tx, intervention, rng)` using fit-based probabilities (`BANK_DOWNTIME` 72%, `SOFT_DECLINE` 65%, `INSUFFICIENT_FUNDS` 52%, `CARD_EXPIRED` 58%, `MANDATE_EXPIRED` 50%).
   - Accept an injectable RNG for deterministic testing.
4. **`engine/recoveryAgent.ts`**
   - `evaluateTransaction(tx, config, ctx: { batchRunId, rng, now }): { updatedTx: Transaction; auditEntry: AuditLogEntry }` implementing Steps 1–5:
     1. Pre-action hard stops → early return with audit entry.
     2. Diagnosis → intervention.
     3. Quiet-hours check → if `FLAGGED`, set `quiet_hours_flagged`, queue outreach for 9:00 AM IST, outcome `OUTREACH_QUEUED`, **no attempt consumed**.
     4. Gateway check for Smart Retry → if `DEGRADED`, defer, **no attempt consumed**.
     5. Execute → increment `attempts_made`, resolve outcome.
     6. Post-attempt: `RECOVERED` → hard stop; else escalation → `ESCALATED`; else `attempts >= max` → `STOPPED`; else back to `AT_RISK`.
   - Build human-readable `detection_summary` and `root_cause_diagnosis` strings with INR formatting.
   - Always return a new object (immutable updates) and refresh `last_updated`.

### Deliverables
- Fully typed engine modules with zero UI dependencies.

### Exit Criteria
- [ ] Every code path produces exactly one `AuditLogEntry`.
- [ ] `amount_recovered > 0` only when `outcome === "RECOVERED"`.
- [ ] Engine compiles under strict TS with no `any`.

---

## Phase 3 — Engine Verification (Unit Tests)

**Objective:** Prove guardrails and bounded behavior before any UI is built.

### Tasks
Write Vitest specs in `src/engine/__tests__/` covering the Architecture §10 matrix:

| Test | Assertion |
| :--- | :--- |
| Opt-out halt | `STOPPED`, attempts unchanged, `OPT_OUT_COMPLIANCE: BLOCKED` |
| Max retries halt | `attempts_made = 3` ⇒ `STOPPED`, no intervention, `MAX_RETRIES: BLOCKED` |
| Already recovered | Skipped, `amount_recovered = 0`, no duplicate counting |
| Expired mandate/card | Intervention = `UPDATE_PAYMENT_METHOD_LINK`, never `SMART_RETRY` |
| Degraded gateway | `BANK_DOWNTIME` deferred, attempts unchanged |
| High-value failure | ₹75,000 + failed attempt ⇒ `ESCALATED` with high-value reason |
| Enterprise failure | Enterprise + failed attempt ⇒ `ESCALATED` with Enterprise reason |
| Quiet hours | `simulatedHourIST = 22` ⇒ `QUIET_HOURS_IST: FLAGGED`, outreach queued |
| Batch totals | Sum of `amount_recovered` across audits equals Σ amounts of `RECOVERED` txns |
| Seed integrity | Count, ranges, enum validity, determinism |

### Exit Criteria
- [ ] All tests green; engine coverage ≥ 90% lines.

---

## Phase 4 — State Store & Batch Simulation Runner

**Objective:** Reactive app state and a visible, step-by-step batch processor.

### Tasks
1. **`store/useRecoveryStore.ts`** (Zustand):
   - State: `transactions`, `auditLogs`, `config`, `batch: { isRunning, isPaused, runId, processed, total, currentTxId, recoveredThisRun }`, `filters`, `selectedTxId`, `initialAtRiskTotal`.
   - Actions: `runBatch()`, `pauseBatch()`, `resetData()`, `updateConfig(partial)`, `toggleOptOut(txId)`, `setFilters()`, `selectTransaction(id)`.
2. **Batch runner logic** (`runBatch`):
   - Snapshot eligible queue (`status === "AT_RISK"`).
   - Generate `batchRunId` (`BATCH_01`, `BATCH_02`, …).
   - For each tx: set `RECOVERING` (visual pulse) → `await sleep(batchSpeedMs)` → `evaluateTransaction` → commit `updatedTx` + append `auditEntry` → update ticker.
   - Respect pause / reset mid-run via cancellation token.
   - Emit `BatchRunSummary` on completion.
3. **Derived selectors** (memoized):
   - `selectKpis` — at-risk ₹ & count, recovered ₹ & % (vs. `initialAtRiskTotal`), escalated count & ₹, stopped count split (opt-out vs. max retries).
   - `selectByFailureCode`, `selectByPaymentMethod` — recovered vs. outstanding vs. escalated ₹ per bucket.
   - `selectFilteredTransactions`, `selectAuditForTx(txId)`.
4. Optional: persist state to `localStorage` so a page refresh keeps results.

### Exit Criteria
- [ ] Running a batch from the browser console updates state progressively.
- [ ] Re-running batches progresses attempts toward 3/3 and hard stops.
- [ ] KPI recovered ₹ always equals Σ `amount_recovered` in audit logs.

---

## Phase 5 — UI: Recovery Command Center & Runner Controls

**Objective:** The top-of-page operational overview.

### Tasks
1. **`layout/TopNav.tsx`** — product title + tagline, animated live **₹ Recovered** ticker, simulated IST clock badge, "Export Audit" button.
2. **`overview/KpiCards.tsx`** — 4 cards:
   - Total Revenue at Risk (₹ + count)
   - Measured Revenue Recovered (₹ + % with progress ring/bar)
   - Escalated to Human (count + ₹)
   - Stopped (Compliance / Max Retries) with split breakdown
3. **`overview/RecoveryCharts.tsx`** — two Recharts stacked bar charts (by `failure_code`, by `payment_method`): Recovered / Outstanding / Escalated ₹, INR-formatted tooltips & axes.
4. **`runner/BatchControlBar.tsx`** — primary **"Run Recovery Agent Batch"** CTA, Pause/Resume, Reset, speed selector (Slow / Normal / Instant), progress bar (`Processed 34 / 64`), current transaction indicator.
5. **`runner/GuardrailControls.tsx`** — escalation threshold selector (₹25k / ₹50k / ₹75k / custom), Enterprise escalation toggle, IST time toggle (Business 2:00 PM vs. Quiet 10:30 PM / slider), gateway health toggle, max retries display. Controls disabled while a batch is running.

### Exit Criteria
- [ ] Clicking Run visibly animates the ticker, KPIs, and charts in real time.
- [ ] Changing guardrails between runs changes outcomes as expected.

---

## Phase 6 — UI: Transaction Queue & Filters

**Objective:** A crisp, high-density fintech table for all transactions.

### Tasks
1. **`queue/FilterBar.tsx`** — search (`transaction_id`, `customer_name`, `customer_id`), multi-select chips for `status`, `failure_code`, `customer_tier`, amount presets (All, < ₹10k, ₹10k–₹50k, ₹50k+), "Clear filters", result count.
2. **`queue/TransactionTable.tsx`**:
   - Columns: Transaction ID · Customer + Tier badge · Amount (₹, right-aligned tabular) · Payment Method icon · Failure Code · Attempts `x/3` · Status pill · Flags (Opt-Out 🚫, Quiet Hours 🌙, High Value) · Last Updated.
   - Sortable by amount, attempts, days since failure, last updated.
   - Row pulse highlight while `RECOVERING`.
   - Per-row opt-out toggle (only for non-final statuses; disabled during batch run).
   - Row click → `selectTransaction(id)` to open audit drawer.
   - Pagination or virtualization for smooth rendering (75–100 rows is fine without virtualization).

### Exit Criteria
- [ ] All filters combine correctly (AND logic) with search.
- [ ] Toggling opt-out then re-running the batch shows immediate `STOPPED` with compliance reason.

---

## Phase 7 — UI: Audit Trail Drawer & Compliance Export

**Objective:** Transparent, per-transaction explainability and exportable compliance records.

### Tasks
1. **`audit/AuditTrailDrawer.tsx`**:
   - Right slide-over with transaction summary header (ID, customer, tier, ₹ amount, method, failure code, current status, attempts).
   - Vertical chronological timeline per `AuditLogEntry`: **Detection → Root Cause Diagnosis → Intervention Chosen → Guardrail Checks (PASSED / BLOCKED / FLAGGED pills) → Outcome → Timestamp (IST + ISO)**.
   - Show `escalation_reason` / `stop_reason` banners when present.
   - Empty state: "No agent actions yet — run a recovery batch."
   - Close via ✕, overlay click, or `Esc`.
2. **`utils/exporters.ts`**:
   - `exportAuditCSV(entries)` — columns per Architecture §9, proper escaping of commas/quotes.
   - `exportAuditJSON(entries, kpis, config)` — includes `exported_at`, summary, guardrail config snapshot, `audit_logs`.
   - `downloadFile(content, filename, mime)` via `Blob` + object URL.
3. Export entry points: drawer ("Export this transaction: CSV / JSON") and TopNav ("Export full audit log: CSV / JSON").

### Exit Criteria
- [ ] Every processed transaction shows a complete timeline.
- [ ] Downloaded CSV opens cleanly in Excel/Sheets; JSON validates and matches schema.

---

## Phase 8 — Integration, Polish & Responsiveness

**Objective:** Production-quality feel and usability.

### Tasks
1. Responsive layout: KPI cards 4 → 2 → 1 columns; charts stack on mobile; table horizontal scroll; drawer full-width on small screens.
2. Micro-interactions: count-up ticker animation, status pill transitions, row pulse, toast notifications on batch completion ("Batch BATCH_02 recovered ₹3,42,500 (41.2%)").
3. Loading / empty / all-resolved states (e.g., "No AT_RISK transactions left — all recovered, escalated, or stopped").
4. Accessibility: keyboard navigation for table rows & drawer, ARIA labels on toggles, color + icon (not color-only) status indicators, sufficient contrast on navy.
5. Performance: memoized selectors, `React.memo` on table rows, avoid full re-render per tick.
6. Quiet-hours & guardrail tooltips explaining each rule in plain language.

### Exit Criteria
- [ ] No layout breaks from 360px to 1920px widths.
- [ ] Lighthouse accessibility score ≥ 90.

---

## Phase 9 — End-to-End Verification & Demo Readiness

**Objective:** Confirm the four evaluation criteria are visibly demonstrable.

### Demo Scenario Script
1. **Baseline:** Load app → Command Center shows ~₹ at risk across ~75 events; pre-seeded opt-out & 3/3 records present.
2. **Batch #1 (Business hours, healthy gateway):** Run → watch ₹ Recovered ticker climb; opt-out & max-retry records instantly `STOPPED`; high-value/Enterprise failures `ESCALATED`.
3. **Audit drill-down:** Open an escalated ₹78,000 Enterprise transaction → full timeline with guardrail pills → export JSON.
4. **Quiet hours test:** Switch IST clock to 10:30 PM → Batch #2 → outreach interventions `FLAGGED` and queued for 9:00 AM.
5. **Gateway degradation test:** Set gateway `DEGRADED` → Batch #3 → `BANK_DOWNTIME`/`SOFT_DECLINE` retries deferred without consuming attempts.
6. **Opt-out compliance test:** Toggle opt-out on an `AT_RISK` row → re-run → immediate `STOPPED`.
7. **Bounded recovery:** Run additional batches until queue is empty → every transaction ends in `RECOVERED`, `ESCALATED`, or `STOPPED` (no infinite loops).
8. **Compliance export:** Download full CSV + JSON audit logs; verify totals match KPI cards.

### Tasks
- Run the full scenario manually and fix any discrepancies.
- Write `README.md`: overview, setup (`npm install && npm run dev`), architecture summary, guardrail rules, demo script, test command.
- Final `npm run build` + `npm run test` pass.

### Exit Criteria (Definition of Done)
- [ ] **Measured money recovered:** KPI ₹ & % match audit-log totals exactly across batches.
- [ ] **Compliant escalation:** All ₹50k+ failed and Enterprise failed transactions routed to Human AM; quiet hours flagged.
- [ ] **Clear stopping rules:** No transaction exceeds 3 attempts; opt-outs never contacted; recovered never re-processed.
- [ ] **Complete audit trail:** Every agent action logged and exportable as CSV/JSON.
- [ ] Runs fully offline with no API keys or credentials.

---

## Risks & Mitigations

| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| Random outcomes make demos inconsistent | Medium | Seeded RNG per batch; optional "Deterministic Demo Mode" toggle |
| UI jank during rapid batch ticks | Medium | Batched state commits, memoized selectors, `React.memo` rows, "Instant" speed mode |
| Escalation rule ambiguity (Enterprise on first failure vs. always) | Low | Follow Architecture §6.2 Step 5 (escalate on failure); expose `escalateEnterpriseOnFail` toggle |
| Quiet-hours deferral leaving txns permanently queued | Low | Queued outreach returns to `AT_RISK` and executes on next in-hours batch |
| Double-counting recovered ₹ across runs | High | `ALREADY_RECOVERED` hard stop + KPI derived solely from audit `amount_recovered` |
