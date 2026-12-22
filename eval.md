# Phase-wise Evaluation Plan: AI Revenue Recovery Agent

> **References:** [ProblemStatement.md](./ProblemStatement.md) · [Architecture.md](./Architecture.md) · [ImplementationPlan.md](./ImplementationPlan.md) · [edge-case.md](./edge-case.md)  
> **Purpose:** Objective, repeatable checks that decide whether each implementation phase is **done** before the next one starts. Every check has a method, a pass criterion and links to the edge cases it covers.

---

## How to Use This Document

### Eval Methods

| Method | Description |
| :--- | :--- |
| `CMD` | Shell command with an objective exit code or output (e.g., `npm run test`) |
| `AUTO` | Automated test (Vitest unit / store / React Testing Library) |
| `MANUAL` | Human walkthrough in the browser, with exact steps and expected result |
| `INSPECT` | Code review / static check against a stated rule |

### Gate Rules

- **Blocking (B):** Must pass 100%. One failure blocks the phase.
- **Non-blocking (NB):** Should pass. Failures are logged as follow-ups, and the phase can still close if the **phase score is ≥ 90%**.
- **Phase Score** = passed checks ÷ total checks (blocking + non-blocking).
- **Regression rule:** Every later phase must re-run the `AUTO` and `CMD` evals of all earlier phases (`npm run test && npm run build`).

### Standard Commands

```powershell
npm run dev            # Start the local dev server
npm run build          # Type-check + production build (tsc -b && vite build)
npm run test           # Vitest (run mode)
npm run test -- --coverage   # Coverage report
npm run lint           # ESLint (if configured)
```

---

## Phase 0: Project Scaffolding & Design System

**Goal:** A clean, runnable baseline with theme tokens and folder structure.

| ID | Check | Method | Pass Criterion | Gate |
| :--- | :--- | :--- | :--- | :--- |
| E0-01 | Dependencies install cleanly | `CMD` `npm install` | Exit code 0; no unresolved peer-dependency errors | B |
| E0-02 | Dev server boots | `CMD` `npm run dev` | Server starts; page loads at the local URL with no console errors | B |
| E0-03 | Production build succeeds | `CMD` `npm run build` | Exit code 0; `dist/` produced | B |
| E0-04 | Test runner works | `CMD` `npm run test` | Vitest runs and exits 0 (a placeholder test is fine) | B |
| E0-05 | Strict TypeScript enabled | `INSPECT` `tsconfig` | `"strict": true`, `noUncheckedIndexedAccess: true`, `@/` alias resolves | B |
| E0-06 | Folder skeleton matches Architecture §2 | `INSPECT` | `types/`, `data/`, `engine/`, `store/`, `utils/`, `components/{layout,overview,runner,queue,audit}` exist | NB |
| E0-07 | Theme tokens available | `MANUAL` | `bg-navy-950/900/800`, `text-brand`, `text-recovered/atRisk/recovering/escalated/stopped` render the hex values from Architecture §8 | B |
| E0-08 | Typography | `MANUAL` | Inter / Plus Jakarta Sans loaded; a `tabular-nums` utility lines up numbers in a test column | NB |
| E0-09 | Dependency hygiene | `INSPECT` `package.json` | Only the planned libs (react, zustand, recharts, lucide-react, clsx, tailwind, vitest, RTL); no payment SDKs or API-key libs | NB |

**Exit gate:** All B pass. Score ≥ 90%.

---

## Phase 1: Domain Types & Seed Data

**Goal:** A locked data contract and a realistic, reproducible INR dataset.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E1-01 | `Transaction` type has all 12 required fields with exact union types | `INSPECT` | Field names and enums match ProblemStatement §A exactly | B | — |
| E1-02 | Default seed size | `AUTO` | `generateSeedData()` returns 75 records | B | — |
| E1-03 | Count clamped | `AUTO` | `(10)` → 50, `(500)` → 100 | NB | EC-DATA-01 |
| E1-04 | Determinism | `AUTO` | Two calls with the same seed are deep-equal | B | EC-DATA-02 |
| E1-05 | Unique IDs | `AUTO` | `new Set(ids).size === records.length`; IDs match `/^TXN_\d{5}$/` | B | EC-DATA-03 |
| E1-06 | Amount range | `AUTO` | Every `amount` is an integer in [499, 125000] | B | EC-DATA-04/05 |
| E1-07 | Boundary amounts present | `AUTO` | Dataset has ₹499, ₹1,25,000, ₹50,000 and ₹49,999 | B | EC-DATA-04/06 |
| E1-08 | Enum coverage | `AUTO` | Every `failure_code`, `payment_method`, `customer_tier` appears at least once | B | EC-DATA-18 |
| E1-09 | Distribution targets | `AUTO` | Tier mix ≈ 55/30/15 (±10 pts); 15–20% ≥ ₹50k (±5 pts); failure-code mix within ±8 pts of Architecture §5 | NB | — |
| E1-10 | Edge-case injection | `AUTO` | At least 1 record with `attempts_made = 3`, at least 1 with `opt_out = true`, at least 1 with both | B | EC-DATA-13 |
| E1-11 | Realistic method/failure pairs | `AUTO` | No `CARD_EXPIRED` on UPI/NetBanking; `MANDATE_EXPIRED` only on Auto-Mandate | NB | EC-DATA-10 |
| E1-12 | `workflow_type` derivation | `AUTO` | `BANK_DOWNTIME`/`SOFT_DECLINE` → `PAYMENT_DEGRADATION`; others → `FAILED_SUBSCRIPTION` | B | EC-DIAG-07 |
| E1-13 | Validator rejects bad records | `AUTO` | `isValidTransaction` rejects amount ≤ 0, `NaN`, negative attempts/days, unknown enums, bad ISO date | B | EC-DATA-05/08/09/16 |
| E1-14 | INR formatting | `AUTO` | `formatINR(125000) === "₹1,25,000"`, `formatINR(0) === "₹0"`, `formatINR(123456789) === "₹12,34,56,789"` | B | EC-KPI-07 |
| E1-15 | IST helper does not depend on the device timezone | `AUTO` | With `TZ=America/New_York`, `formatIST` still renders Asia/Kolkata time | B | EC-QH-10 |
| E1-16 | Unicode / comma-heavy names present | `AUTO` | At least one name with a comma or quote and one with non-ASCII characters | NB | EC-DATA-17 |

**Exit gate:** All B pass, `npm run build` green, score ≥ 90%.

---

## Phase 2: Recovery Agent Engine (Core Logic)

**Goal:** Pure, bounded, auditable decision logic.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E2-01 | Engine purity | `INSPECT` | No `react`, `zustand`, `window`, `Date.now()` or `Math.random()` inside `src/engine/` (time and RNG are injected) | B | EC-OUT-01 |
| E2-02 | No `any` types | `CMD` `npx tsc --noEmit` + grep `: any` in `src/engine` | Zero results | B | — |
| E2-03 | One audit entry per evaluation | `AUTO` | Every call to `evaluateTransaction` returns exactly one `AuditLogEntry` | B | — |
| E2-04 | Immutability | `AUTO` | The input `tx` object is unchanged after evaluation (deep-equal to a snapshot taken before the call) | B | EC-AUD-07 |
| E2-05 | Precedence order | `AUTO` | Table-driven test of all 11 rows of edge-case.md §1 | B | §1 matrix |
| E2-06 | Opt-out overrides max retries | `AUTO` | `opt_out + attempts=3` → `STOPPED`, reason = opt-out | B | EC-DATA-13 |
| E2-07 | Opt-out overrides escalation | `AUTO` | ₹1,00,000 Enterprise with opt-out → `STOPPED`, never `ESCALATED` | B | EC-STOP-06 |
| E2-08 | Routing table | `AUTO` | All 5 failure codes map to the intervention in Architecture §6.2 | B | EC-DIAG-01..04 |
| E2-09 | Unknown failure code | `AUTO` | → `HUMAN_ESCALATION`, no retry | NB | EC-DIAG-05 |
| E2-10 | Quiet-hour boundaries | `AUTO` | Hours 8, 20, 0, 23 → `FLAGGED`; 9, 19 → `PASSED`; queued time is right (same day vs next day) | B | EC-QH-01..05 |
| E2-11 | Quiet hours skip Smart Retry | `AUTO` | `BANK_DOWNTIME` at hour 22 → no flag (`N/A`) | B | EC-QH-07 |
| E2-12 | Deferrals use no attempt | `AUTO` | Quiet-hour flag and degraded gateway both leave `attempts_made` unchanged and `amount_recovered = 0` | B | EC-QH-08, EC-GW-01 |
| E2-13 | Escalation threshold boundary | `AUTO` | ₹50,000 fail → `ESCALATED`; ₹49,999 SMB fail → `AT_RISK` | B | EC-ESC-01/02 |
| E2-14 | Enterprise escalation toggle | `AUTO` | Toggle on → `ESCALATED`; toggle off → `AT_RISK` | B | EC-ESC-04/05 |
| E2-15 | Escalation before stop | `AUTO` | High-value fail at attempt 3 → `ESCALATED` | B | EC-ESC-07 |
| E2-16 | No escalation without a failed attempt | `AUTO` | High-value deferred (quiet hours/gateway) → stays `AT_RISK` | B | EC-ESC-11 |
| E2-17 | Deferral cap | `AUTO` | 5th deferral → `ESCALATED` (high value) or `STOPPED` ("Deferral limit reached") | NB | EC-BND-02 |
| E2-18 | Probability boundary | `AUTO` | `rng = p` → fail; `rng = p - ε` → success | NB | EC-OUT-02 |
| E2-19 | Money integrity | `AUTO` | `amount_recovered === tx.amount` only when the outcome is `RECOVERED`, otherwise `0`; always an integer | B | EC-OUT-04/05 |
| E2-20 | Human-readable audit strings | `AUTO` | `detection_summary` includes the INR-formatted amount and method; `root_cause_diagnosis` is not empty | NB | — |
| E2-21 | Audit metadata | `AUTO` | Entry includes `simulated_hour_ist`, a monotonic `sequence` number and `batch_run_id` | NB | EC-QH-11, EC-AUD-03 |

**Exit gate:** All B pass. Engine compiles under strict mode. Score ≥ 90%.

---

## Phase 3: Engine Verification (Unit Tests)

**Goal:** Prove correctness and boundedness with a comprehensive automated suite.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E3-01 | Suite passes | `CMD` `npm run test` | 0 failures, 0 skipped P0 tests | B | — |
| E3-02 | Line coverage | `CMD` `npm run test -- --coverage` | `src/engine/**` ≥ 90% lines, ≥ 85% branches | B | — |
| E3-03 | Architecture §10 matrix | `AUTO` | All 9 scenarios have a named test (`describe("Arch §10")`) | B | — |
| E3-04 | Every unit-layer P0 edge case covered | `INSPECT` | Each P0 case with layer `Unit` in edge-case.md has at least 1 test whose title includes its ID (e.g., `it("EC-STOP-01 …")`) | B | All Unit P0 |
| E3-05 | Property test: bounded attempts | `AUTO` | 1,000 random multi-batch runs (seeded): `attempts_made` never decreases, never goes above `maxRetries` | B | EC-BND-05 |
| E3-06 | Property test: termination | `AUTO` | Repeated batches on a healthy gateway during business hours empty the `AT_RISK` queue within `maxRetries + deferralCap + 1` batches | B | EC-BND-03 |
| E3-07 | Property test: money conservation | `AUTO` | Σ `amount_recovered` across audits = Σ amounts of `RECOVERED` transactions | B | EC-KPI-03 |
| E3-08 | Deterministic rerun | `AUTO` | Same seed + same config → identical audit logs (ignoring timestamps) | NB | EC-OUT-03 |
| E3-09 | Suite runtime | `CMD` | Full suite finishes in under 10 seconds | NB | — |

**Exit gate:** All B pass. The coverage report is saved as an artifact.

---

## Phase 4: State Store & Batch Simulation Runner

**Goal:** Correct reactive state and a safe, visible, step-by-step batch lifecycle.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E4-01 | Initial state | `AUTO` | Store loads 75 transactions; `initialAtRiskTotal` = Σ of `AT_RISK` amounts at load | B | EC-KPI-01 |
| E4-02 | Queue snapshot | `AUTO` | Each transaction is evaluated at most once per batch | B | EC-BND-01 |
| E4-03 | Progressive commits | `AUTO` (fake timers) | After N ticks, exactly N transactions are processed; `processed`/`total` are accurate | B | — |
| E4-04 | Double-run guard | `AUTO` | Calling `runBatch()` twice at once starts only one run | B | EC-RUN-01 |
| E4-05 | Pause / resume | `AUTO` | Pause leaves no transaction `RECOVERING`; resume continues from the original snapshot | NB | EC-RUN-02/03 |
| E4-06 | Reset mid-run | `AUTO` | Late commits from the old `runId` are discarded; state equals a fresh seed | B | EC-RUN-04 |
| E4-07 | Config snapshot | `AUTO` | Changing the config after `runBatch()` starts does not affect that run | B | EC-RUN-05 |
| E4-08 | Latest transaction re-read | `AUTO` | Opt-out set in the store during a run is respected when that transaction is reached | B | EC-RUN-06 |
| E4-09 | Error isolation | `AUTO` | An engine exception on one transaction → `SYSTEM_ERROR` audit entry, transaction status restored, batch continues | NB | EC-RUN-08 |
| E4-10 | Instant mode does not block the UI | `AUTO`/`MANUAL` | At `batchSpeedMs = 0` the loop yields; UI stays responsive (no "page unresponsive") | NB | EC-RUN-07 |
| E4-11 | KPI selector accuracy | `AUTO` | At-risk includes `RECOVERING`; recovered ₹ = audit sum; stopped parts add up to the total | B | EC-KPI-03/05/06 |
| E4-12 | Divide-by-zero | `AUTO` | `initialAtRiskTotal = 0` → recovery % is `null` (shown as `—`) | B | EC-KPI-02 |
| E4-13 | Seeded-recovered exclusion | `AUTO` | Transactions seeded as `RECOVERED` are not in "Measured Revenue Recovered" | NB | EC-KPI-04 |
| E4-14 | Bucket selectors | `AUTO` | `selectByFailureCode` / `selectByPaymentMethod` sums equal the overall totals | B | — |
| E4-15 | Audit immutability | `AUTO` | Audit log is append-only; entries are frozen in dev mode | B | EC-AUD-07 |
| E4-16 | Persistence (if built) | `AUTO` | Corrupt save → fallback to seed; `RECOVERING` set back to `AT_RISK` on load; schema version mismatch → reset | NB | EC-PER-01..04, EC-DATA-12 |
| E4-17 | Batch summary | `AUTO` | `BatchRunSummary` has `runId`, processed count, ₹ recovered, counts per outcome | NB | EC-RUN-11 |

**Exit gate:** All B pass. Phases 0–3 regression green.

---

## Phase 5: UI — Recovery Command Center & Runner Controls

**Goal:** A live operational overview whose numbers always match the store.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E5-01 | 4 KPI cards render | `AUTO` (RTL) | Titles: Total Revenue at Risk, Measured Revenue Recovered (₹ & %), Escalated to Human, Stopped (Compliance/Max Retries) | B | — |
| E5-02 | KPI values match selectors | `AUTO` | Rendered text equals the formatted selector output | B | — |
| E5-03 | Live ticker during a batch | `MANUAL` | Click **Run Recovery Agent Batch** → TopNav ₹ Recovered ticker and the KPI card go up step by step (not one jump at the end) | B | — |
| E5-04 | Progress indicator | `MANUAL` | Shows `Processed X / Y` and highlights the current transaction | B | — |
| E5-05 | Charts render | `MANUAL` | Both charts (by `failure_code`, by `payment_method`) show Recovered / Outstanding / Escalated series with INR tooltips | B | EC-KPI-08 |
| E5-06 | Chart totals reconcile | `MANUAL` | Sum of the Recovered series across buckets = KPI recovered ₹ | B | — |
| E5-07 | Run button states | `AUTO` | Disabled + "Running…" while running; disabled with a message when the queue is empty | B | EC-RUN-01, EC-BND-04 |
| E5-08 | Guardrail controls lock during a run | `AUTO` | Threshold, IST clock, gateway and Enterprise toggle are disabled while `isRunning` | B | EC-RUN-05 |
| E5-09 | Threshold validation | `AUTO` | Inputs `0`, `-1`, `""`, `abc`, `200000` are rejected with an inline error; the last valid value is kept | NB | EC-ESC-10 |
| E5-10 | Guardrail changes take effect | `MANUAL` | Set IST to 10:30 PM → run → outreach rows show the 🌙 flag. Set gateway to Degraded → run → Smart Retry rows deferred | B | EC-QH-04, EC-GW-01 |
| E5-11 | Speed selector | `MANUAL` | Slow / Normal / Instant visibly change the tick rate | NB | — |
| E5-12 | Zero-recovery batch | `MANUAL` | Quiet hours + Degraded → toast shows ₹0 (0%) with no `NaN` | NB | EC-RUN-11 |
| E5-13 | Visual fidelity | `MANUAL` | Dark-navy surfaces, blue accent, status colours as in Architecture §8; numbers `tabular-nums` | NB | — |

**Exit gate:** All B pass. Screenshot of the Command Center during an active batch saved for the demo.

---

## Phase 6: UI — Transaction Queue & Filters

**Goal:** An accurate, fast, filterable transaction table.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E6-01 | All columns present | `AUTO` | ID, Customer + Tier, Amount, Method, Failure Code, Attempts `x/3`, Status, Flags, Last Updated | B | — |
| E6-02 | Search | `AUTO` | Matches by `transaction_id`, `customer_name`, `customer_id`; case-insensitive; trims whitespace | B | EC-FLT-01 |
| E6-03 | Regex-safe search | `AUTO` | Searching `(`, `*`, `\` does not throw | B | EC-FLT-02 |
| E6-04 | Amount presets | `AUTO` | ₹9,999 → `< ₹10k`; ₹10,000 and ₹49,999 → `₹10k–₹50k`; ₹50,000 → `₹50k+` | B | EC-FLT-03 |
| E6-05 | Filter combination | `AUTO` | AND across categories, OR within a category; result count matches the rows shown | B | EC-FLT-04 |
| E6-06 | Empty state | `AUTO` | Zero matches → message + working "Clear filters" | NB | EC-FLT-05 |
| E6-07 | Sorting | `AUTO` | Amount / attempts / days / last updated sort both ways; ties stable by ID | NB | EC-FLT-07 |
| E6-08 | Opt-out toggle → compliance stop | `MANUAL` | Toggle opt-out on an `AT_RISK` row → run → row becomes `STOPPED` (Opt-Out); "Stopped" KPI goes up | B | EC-STOP-08 |
| E6-09 | Toggle disabled on final states and during runs | `AUTO` | `RECOVERED`/`ESCALATED`/`STOPPED` rows and any row during a run → toggle disabled + tooltip | B | EC-STOP-10, EC-RUN-06 |
| E6-10 | Live row updates | `MANUAL` | During a batch, rows pulse while `RECOVERING` and update status; scroll position kept | NB | EC-FLT-06 |
| E6-11 | Pagination reset | `AUTO` | Changing filters resets to page 1 | NB | EC-FLT-09 |
| E6-12 | Row click opens drawer | `AUTO` | Click / `Enter` on a row sets `selectedTxId` | B | EC-UI-04 |

**Exit gate:** All B pass.

---

## Phase 7: UI — Audit Trail Drawer & Compliance Export

**Goal:** Complete per-transaction explainability and valid compliance exports.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E7-01 | Timeline stages | `AUTO` | Each entry shows Detection → Root Cause → Intervention → Guardrail Checks → Outcome → Timestamp (IST + ISO) | B | — |
| E7-02 | Chronological order | `AUTO` | Entries sorted by `sequence`, grouped by `batch_run_id` | B | EC-AUD-02/03 |
| E7-03 | Guardrail pills | `AUTO` | `PASSED` green, `BLOCKED` red, `FLAGGED` amber, each with an icon + text | B | EC-UI-03 |
| E7-04 | Blocked transaction timeline | `AUTO` | Opt-out stop shows diagnosis/intervention as "Skipped (guardrail blocked)" | B | EC-AUD-04 |
| E7-05 | Reason banners | `AUTO` | `escalation_reason` / `stop_reason` shown when present | NB | — |
| E7-06 | Empty drawer | `AUTO` | Unprocessed transaction → "No agent actions yet" | NB | EC-AUD-01 |
| E7-07 | Live update | `MANUAL` | Open the drawer on a queued row, run the batch → the new entry appears without reopening | NB | EC-AUD-06 |
| E7-08 | CSV schema | `AUTO` | Header matches Architecture §9 exactly; one row per audit entry | B | — |
| E7-09 | CSV escaping | `AUTO` | Name `Shree "Ganesh", Pune` round-trips through a CSV parser unchanged | B | EC-EXP-03 |
| E7-10 | CSV formula injection | `AUTO` | Name `=HYPERLINK(...)` is exported as `'=HYPERLINK(...)` | NB | EC-EXP-04 |
| E7-11 | Excel compatibility | `MANUAL` | CSV opens in Excel / Sheets with correct Unicode (UTF-8 BOM); amounts are numeric | NB | EC-EXP-02 |
| E7-12 | JSON validity & totals | `AUTO` | `JSON.parse` succeeds; `summary` totals equal the KPI selectors; includes `guardrail_config_snapshot` | B | EC-EXP-08 |
| E7-13 | Filename safety | `AUTO` | Filename has no `:`; single-transaction exports include the transaction ID | NB | EC-EXP-06/09 |
| E7-14 | Empty export | `AUTO` | No audit entries → buttons disabled, or a valid empty file | NB | EC-EXP-01 |
| E7-15 | Close behaviour | `MANUAL` | `Esc`, overlay click and ✕ close it; focus returns to the row | NB | EC-AUD-08 |

**Exit gate:** All B pass. A sample CSV + JSON export saved for compliance review.

---

## Phase 8: Integration, Polish & Responsiveness

**Goal:** Production-quality UX, accessibility and performance.

| ID | Check | Method | Pass Criterion | Gate | Edge Cases |
| :--- | :--- | :--- | :--- | :--- | :--- |
| E8-01 | Responsive layout | `MANUAL` (DevTools) | At 360 / 768 / 1280 / 1920 px: KPIs 1 / 2 / 4 / 4 columns; no horizontal page overflow; drawer full width on mobile | B | EC-UI-01 |
| E8-02 | Lighthouse accessibility | `CMD`/`MANUAL` | Score ≥ 90 | B | — |
| E8-03 | Lighthouse performance (prod build) | `MANUAL` | Score ≥ 85 on `npm run build && npx vite preview` | NB | — |
| E8-04 | Keyboard navigation | `MANUAL` | Full flow (run batch → focus row → open drawer → export → close) with keyboard only | B | EC-UI-04 |
| E8-05 | Contrast | `MANUAL` | Body text and pill labels meet WCAG AA (4.5:1) on the navy surfaces | B | — |
| E8-06 | Reduced motion | `MANUAL` | With `prefers-reduced-motion`, ticker / pulse animations are turned off | NB | EC-UI-05 |
| E8-07 | Render performance | `MANUAL` (React Profiler) | Under 16ms per tick commit at 120ms speed with 100 rows; only changed rows re-render | NB | EC-UI-06 |
| E8-08 | Toasts | `MANUAL` | Batch completion toast shows run ID, ₹ recovered and % | NB | EC-RUN-11 |
| E8-09 | Empty / all-resolved states | `MANUAL` | Queue empty → clear message; Run disabled | B | EC-BND-04 |
| E8-10 | Long names | `MANUAL` | Truncated with an ellipsis + tooltip | NB | EC-UI-02 |
| E8-11 | Guardrail tooltips | `MANUAL` | Each guardrail control has a plain-language explanation | NB | — |
| E8-12 | Console clean | `MANUAL` | No errors or React key warnings during a full demo run | B | — |

**Exit gate:** All B pass. Full regression (`npm run test && npm run build`) green.

---

## Phase 9: End-to-End Verification & Demo Readiness

**Goal:** Clearly demonstrate the four core evaluation criteria offline.

### 9.1 Scenario Walkthrough Evals

| ID | Scenario (from ImplementationPlan §9) | Pass Criterion | Gate |
| :--- | :--- | :--- | :--- |
| E9-01 | **Baseline load** | KPIs show the total at risk across about 75 events; pre-seeded opt-out and 3/3 records visible | B |
| E9-02 | **Batch #1:** business hours, healthy gateway | Ticker climbs; opt-out / 3/3 records → `STOPPED`; ₹50k+ / Enterprise failures → `ESCALATED` | B |
| E9-03 | **Audit drill-down** on an escalated high-value Enterprise transaction | Full timeline with guardrail pills; JSON export of that transaction is valid | B |
| E9-04 | **Quiet hours** (10:30 PM IST) → Batch #2 | Outreach interventions `FLAGGED` and queued for 9:00 AM; no attempts used | B |
| E9-05 | **Degraded gateway** → Batch #3 | `BANK_DOWNTIME`/`SOFT_DECLINE` deferred; attempts unchanged | B |
| E9-06 | **Opt-out toggle** → re-run | Toggled row → `STOPPED` (Opt-Out) immediately | B |
| E9-07 | **Bounded recovery:** run until the queue is empty | Every transaction ends in `RECOVERED` / `ESCALATED` / `STOPPED`; none has more than 3 attempts | B |
| E9-08 | **Full compliance export** | CSV + JSON downloaded; JSON summary totals = KPI cards exactly | B |
| E9-09 | **Reset & replay** | Reset → re-run the same sequence → identical final ₹ recovered (deterministic seed) | NB |

### 9.2 Core Criteria Scorecard (Definition of Done)

| Criterion (ProblemStatement) | Evidence Required | Pass Criterion | Gate |
| :--- | :--- | :--- | :--- |
| **1. Measured money recovered** | KPI card, ticker, JSON summary, E3-07 test | ₹ and % reconcile exactly across UI, audit log and export | B |
| **2. Compliant escalation** | E2-13..16 tests, E9-02/03 walkthrough | All eligible failures escalated; opt-outs never escalated or contacted; quiet hours flagged | B |
| **3. Clear stopping rules** | E3-05/06 property tests, E9-07 | No transaction above `maxRetries`; recovered never re-processed; queue always ends in a final state | B |
| **4. Complete audit trail** | E2-03 test, E7-01..12, E9-08 | Every agent action has exactly one audit entry and is exportable as CSV/JSON | B |

### 9.3 Release Checks

| ID | Check | Method | Pass Criterion | Gate |
| :--- | :--- | :--- | :--- | :--- |
| E9-10 | Clean install from scratch | `CMD` `Remove-Item -Recurse node_modules; npm install; npm run build; npm run test` | All exit 0 | B |
| E9-11 | Offline operation | `MANUAL` | DevTools → Network "Offline" → reload preview build → full demo works | B |
| E9-12 | No secrets or external calls | `INSPECT` | No API keys, `.env` secrets or outbound `fetch` to external hosts | B |
| E9-13 | README completeness | `INSPECT` | Overview, setup, architecture summary, guardrail rules, demo script, test command | NB |
| E9-14 | Open decisions resolved | `INSPECT` | OD-01..06 in edge-case.md each marked Confirmed / Changed | NB |

**Exit gate (Release):** All B pass across Phases 0–9 + the core criteria scorecard 4/4.

---

## Summary: Evals per Phase

| Phase | Total Evals | Blocking | Non-blocking | Primary Method |
| :--- | :--- | :--- | :--- | :--- |
| 0: Scaffolding | 9 | 6 | 3 | CMD / INSPECT |
| 1: Types & Seed | 16 | 12 | 4 | AUTO |
| 2: Agent Engine | 21 | 16 | 5 | AUTO |
| 3: Engine Tests | 9 | 7 | 2 | CMD / AUTO |
| 4: Store & Runner | 17 | 11 | 6 | AUTO |
| 5: Command Center UI | 13 | 9 | 4 | AUTO / MANUAL |
| 6: Queue & Filters | 12 | 8 | 4 | AUTO |
| 7: Audit & Export | 15 | 7 | 8 | AUTO |
| 8: Polish | 12 | 6 | 6 | MANUAL |
| 9: E2E & Release | 14 + 4 criteria | 11 + 4 | 3 | MANUAL / CMD |
| **Total** | **138 + 4 criteria** | **93 + 4** | **45** | — |

### Eval Run Log Template

Copy this for each phase sign-off:

```markdown
### Phase N Sign-off: YYYY-MM-DD
- Commit: <sha>
- Blocking: X / Y passed
- Non-blocking: A / B passed
- Phase Score: NN%
- Failed / deferred checks: E?-??: <reason> -> <follow-up>
- Regression (test + build): PASS / FAIL
- Sign-off: <name>
```
