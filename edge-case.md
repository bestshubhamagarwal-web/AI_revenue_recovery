# Edge Cases & Corner Scenarios: AI Revenue Recovery Agent

> **References:** [ProblemStatement.md](./ProblemStatement.md) · [Architecture.md](./Architecture.md) · [ImplementationPlan.md](./ImplementationPlan.md)  
> **Purpose:** A full list of the boundary, conflict and failure cases the Recovery Agent engine, store, batch runner, UI and exporters must handle. Each case has an expected behaviour, a priority and the test layer that should cover it.

### Legend

| Field | Values |
| :--- | :--- |
| **Priority** | **P0** = breaks an evaluation criterion (money, compliance, stopping, audit) · **P1** = wrong behaviour or bad UX · **P2** = polish / robustness |
| **Test Layer** | `Unit` (engine, Vitest) · `Store` (Zustand + runner) · `UI` (React Testing Library / manual) · `E2E` (Phase 9 demo walkthrough) |
| **Phase** | Implementation phase from ImplementationPlan.md that owns the fix |

---

## 1. Guardrail Precedence Matrix (Source of Truth)

When more than one rule applies to the same transaction, the agent resolves them in this **fixed order**. Every case below follows this table.

| Order | Rule | Applies When | Result | Uses an Attempt? |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `ALREADY_RECOVERED` | `status === "RECOVERED"` | Skip, no state change | No |
| 2 | Terminal-state skip | `status === "ESCALATED"` or `"STOPPED"` | Skip, not in the batch queue | No |
| 3 | `OPT_OUT_COMPLIANCE` | `opt_out === true` | `STOPPED` (`stop_reason = "Customer Opted Out"`) | No |
| 4 | `MAX_RETRIES` (pre-check) | `attempts_made >= maxRetries` | `STOPPED` (`stop_reason = "Max Retries Reached"`) | No |
| 5 | Diagnosis → Intervention | Always, if 1–4 passed | Choose intervention | — |
| 6 | `QUIET_HOURS_IST` | Outreach interventions only, hour outside 9:00–20:00 | `FLAGGED`, outreach queued | No |
| 7 | Gateway health | `SMART_RETRY` only, gateway `DEGRADED` | Deferred | No |
| 8 | Execute + resolve outcome | Passed 6 and 7 | `attempts_made += 1` | **Yes** |
| 9 | `HIGH_VALUE_ESCALATION` / `ENTERPRISE_ESCALATION` | Failed attempt and (`amount >= threshold` or Enterprise with toggle on) | `ESCALATED` | — |
| 10 | `MAX_RETRIES` (post-check) | Failed, not escalated, `attempts_made >= maxRetries` | `STOPPED` | — |
| 11 | Return to queue | Failed, none of the above | `AT_RISK` | — |

> [!IMPORTANT]
> **Escalation (9) comes before the max-retries stop (10).** A high-value or Enterprise transaction that fails its final attempt goes to a human account manager, not to a silent stop. That way high-value revenue is never dropped without a person seeing it.

---

## 2. Data & Seed Integrity

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-DATA-01 | Seed count outside 50–100 (e.g., `generateSeedData(10)` or `(500)`) | Clamp to the 50–100 range and log a dev warning | P2 | Unit | 1 |
| EC-DATA-02 | Same seed generated twice | Identical datasets (IDs, amounts, order) | P1 | Unit | 1 |
| EC-DATA-03 | Duplicate `transaction_id` | Generator guarantees unique IDs; store keys by `transaction_id`; a duplicate on load is rejected with a console error | P0 | Unit | 1 |
| EC-DATA-04 | `amount` at the boundaries: exactly ₹499 and exactly ₹1,25,000 | Valid; seed includes at least one of each boundary | P1 | Unit | 1 |
| EC-DATA-05 | `amount` ≤ 0, < ₹499, > ₹1,25,000, `NaN` or non-integer | Rejected by the validator (`isValidTransaction`); never reaches the engine | P1 | Unit | 1 |
| EC-DATA-06 | `amount` exactly ₹50,000 / ₹49,999 | Both present in the seed to exercise the escalation boundary (see EC-ESC-01/02) | P0 | Unit | 1 |
| EC-DATA-07 | `attempts_made` > 3 (corrupt data) | Treated as `>= maxRetries` → `STOPPED` by the pre-check; the UI shows the real value, e.g. `4/3` | P1 | Unit | 2 |
| EC-DATA-08 | `attempts_made` negative or non-integer | Validator rejects, or clamps to 0 with a warning | P2 | Unit | 1 |
| EC-DATA-09 | `days_since_failure` negative | Rejected; `0` is valid (failed today) | P2 | Unit | 1 |
| EC-DATA-10 | Unrealistic method/failure pairs (e.g., `CARD_EXPIRED` on `UPI`, `MANDATE_EXPIRED` on `NetBanking`) | Generator only allows realistic pairs: `CARD_EXPIRED` → Card / Auto-Mandate (card-backed); `MANDATE_EXPIRED` → Auto-Mandate; `BANK_DOWNTIME` → UPI / NetBanking / Card; `SOFT_DECLINE` → Card / UPI; `INSUFFICIENT_FUNDS` → any | P1 | Unit | 1 |
| EC-DATA-11 | Seed record already `RECOVERED` / `ESCALATED` / `STOPPED` | Allowed; skipped by the runner; counted in the KPIs from the start | P1 | Store | 4 |
| EC-DATA-12 | Seed record with `status: "RECOVERING"` (or state saved in the middle of a batch) | Reset to `AT_RISK` on load so nothing is stuck; logged as a `SYSTEM` audit note | P1 | Store | 4 |
| EC-DATA-13 | Seed record has both `opt_out = true` **and** `attempts_made = 3` | `STOPPED` with **opt-out** as the reason (compliance comes first, per the precedence matrix) | P0 | Unit | 2 |
| EC-DATA-14 | Seed record has `opt_out = true` **and** `status = "RECOVERED"` | Stays `RECOVERED` (counted as recovered); no outreach; no opt-out stop | P0 | Unit | 2 |
| EC-DATA-15 | Several transactions for the same `customer_id` where only one has `opt_out = true` | MVP: opt-out is **per transaction** (as in the schema). See Open Decision OD-01 for applying it per customer | P1 | Unit | 2 |
| EC-DATA-16 | Invalid `last_updated` ISO string | Validator replaces it with the load time and warns | P2 | Unit | 1 |
| EC-DATA-17 | Customer names with commas, quotes, apostrophes, Unicode (e.g., `Shree Gaṇesh Traders, "Pune"`) | Shown correctly; escaped in CSV (see EC-EXP-03) | P1 | Unit | 1, 7 |
| EC-DATA-18 | Seed has no transaction for some `failure_code` or `payment_method` | Not allowed: the generator guarantees every enum value appears at least once (so every chart bucket is filled) | P1 | Unit | 1 |

---

## 3. Pre-Action Hard Stops

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-STOP-01 | `opt_out = true`, `AT_RISK`, `attempts_made = 0` | `STOPPED`; attempts stay 0; no outreach or retry; audit `OPT_OUT_COMPLIANCE: BLOCKED` | P0 | Unit | 2 |
| EC-STOP-02 | `attempts_made = 3`, `AT_RISK` | `STOPPED`; attempts stay 3; no intervention; audit `MAX_RETRIES: BLOCKED` | P0 | Unit | 2 |
| EC-STOP-03 | `attempts_made = 2` | Allowed through; one final attempt runs; if it fails, the post-check gives `STOPPED` (or `ESCALATED` if eligible) | P0 | Unit | 2 |
| EC-STOP-04 | `RECOVERED` transaction in a later batch | Not in the queue; no audit entry is created (avoids noisy duplicates); never counted twice in recovered ₹ | P0 | Store | 4 |
| EC-STOP-05 | `maxRetries` set lower than the current attempts (e.g., config 2, transaction at 2) | Pre-check stops it immediately with reason `"Max Retries Reached (2/2)"` | P1 | Unit | 2 |
| EC-STOP-06 | Hard stop on an Enterprise / ₹50k+ transaction that is opted out | `STOPPED`, **not** escalated. Opt-out compliance overrides escalation. An optional note "High-value opt-out, AM notified manually" is a UI tag only, not outreach | P0 | Unit | 2 |
| EC-STOP-07 | Hard stop on an Enterprise / ₹50k+ transaction already at 3/3 attempts (pre-check) | `STOPPED` by the pre-check. It was never escalated, because escalation only follows an attempt that fails inside this batch. See OD-02 | P1 | Unit | 2 |
| EC-STOP-08 | Opt-out toggled **on** for an `AT_RISK` transaction between batches | The next batch gives `STOPPED` with compliance reason; KPI "Stopped (Compliance)" goes up | P0 | E2E | 6 |
| EC-STOP-09 | Opt-out toggled **off** again before the next batch | Transaction is processed normally (it never left `AT_RISK`) | P1 | Store | 6 |
| EC-STOP-10 | Opt-out toggle on `RECOVERED` / `ESCALATED` / `STOPPED` rows | Toggle disabled with the tooltip "Transaction is in a final state" | P1 | UI | 6 |

---

## 4. Diagnosis & Intervention Routing

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-DIAG-01 | `MANDATE_EXPIRED` | `UPDATE_PAYMENT_METHOD_LINK`; **never** `SMART_RETRY`; `allowsBlindRetry = false` | P0 | Unit | 2 |
| EC-DIAG-02 | `CARD_EXPIRED` | `UPDATE_PAYMENT_METHOD_LINK`; never retried blindly | P0 | Unit | 2 |
| EC-DIAG-03 | `BANK_DOWNTIME` / `SOFT_DECLINE` | `SMART_RETRY` with a gateway health check first | P0 | Unit | 2 |
| EC-DIAG-04 | `INSUFFICIENT_FUNDS` | `NUDGE_AND_GRACE_RETRY`; audit records `grace_retry_scheduled_at` = now + 24–48h (simulated) | P1 | Unit | 2 |
| EC-DIAG-05 | Unknown or missing `failure_code` (corrupt data) | Fallback: `HUMAN_ESCALATION` with reason `"Unclassified failure — manual review"`; never a blind retry | P1 | Unit | 2 |
| EC-DIAG-06 | Second attempt on an `UPDATE_PAYMENT_METHOD_LINK` transaction (first link ignored) | Resend the update link (a reminder), still no blind retry; attempts go up | P1 | Unit | 2 |
| EC-DIAG-07 | `workflow_type` classification | `BANK_DOWNTIME`/`SOFT_DECLINE` → `PAYMENT_DEGRADATION`; the rest → `FAILED_SUBSCRIPTION`; shown in the drawer header | P2 | Unit | 1 |
| EC-DIAG-08 | Intervention chosen for an Enterprise / high-value transaction on its **first** attempt (attempts = 0) | Normal automated intervention first; escalation only **after** that fails (per ProblemStatement "first automated intervention fails"). See OD-03 | P0 | Unit | 2 |

---

## 5. IST Quiet Hours

The allowed outreach window is **09:00 ≤ hour < 20:00 IST** (start included, end excluded).

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-QH-01 | `simulatedHourIST = 9` (9:00 AM) | `PASSED`; outreach sent | P0 | Unit | 2 |
| EC-QH-02 | `simulatedHourIST = 8` (8:xx AM) | `FLAGGED`; queued for **9:00 AM the same day** | P0 | Unit | 2 |
| EC-QH-03 | `simulatedHourIST = 19` (7:xx PM) | `PASSED` | P0 | Unit | 2 |
| EC-QH-04 | `simulatedHourIST = 20` (8:00 PM) | `FLAGGED` (end excluded); queued for **9:00 AM the next day** | P0 | Unit | 2 |
| EC-QH-05 | `simulatedHourIST = 0` (midnight) / `23` | `FLAGGED`; midnight → same-day 9 AM, 23 → next-day 9 AM | P1 | Unit | 2 |
| EC-QH-06 | Minute-level precision (e.g., 19:59 vs 20:00) if the slider supports minutes | Compare total minutes: `540 ≤ m < 1200` | P2 | Unit | 2 |
| EC-QH-07 | Quiet hours with `SMART_RETRY` (`BANK_DOWNTIME`) | **Not flagged**: a gateway retry contacts no customer. Audit notes `QUIET_HOURS_IST: N/A (non-outreach)` | P1 | Unit | 2 |
| EC-QH-08 | Quiet-hours flag on an outreach intervention | `attempts_made` unchanged; `status` back to `AT_RISK`; `quiet_hours_flagged = true`; outcome `OUTREACH_QUEUED`; `amount_recovered = 0` | P0 | Unit | 2 |
| EC-QH-09 | Clock moved back to business hours, batch re-run on a flagged transaction | Outreach runs; `quiet_hours_flagged` cleared (history kept in the audit trail) | P1 | Store | 4 |
| EC-QH-10 | Real browser timezone is not IST (e.g., user in the US) | All quiet-hour logic uses the **simulated IST hour**, never the device's local time. Display uses `Asia/Kolkata` via `Intl` | P0 | Unit | 1, 2 |
| EC-QH-11 | Audit timestamp vs simulated hour mismatch (real time 3 PM, simulated 10:30 PM) | Audit stores the real ISO timestamp **and** `simulated_hour_ist`, so reviewers understand the flag | P1 | Unit | 2 |
| EC-QH-12 | Quiet-hours outreach flagged in **every** batch (clock never changed) | Bounded: each batch costs no attempt, but a deferral counter caps it (see EC-BND-02) | P1 | Store | 4 |

---

## 6. Gateway Health (Smart Retry)

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-GW-01 | `gatewayHealth = DEGRADED` with `BANK_DOWNTIME` | Retry deferred; attempts unchanged; audit note "Gateway health check failed — retry deferred"; status `AT_RISK` | P0 | Unit | 2 |
| EC-GW-02 | `DEGRADED` with `INSUFFICIENT_FUNDS` / expired card or mandate | Not affected (outreach does not depend on gateway health); proceeds normally | P1 | Unit | 2 |
| EC-GW-03 | Gateway switched from `DEGRADED` to `HEALTHY` between batches | Deferred retries run on the next batch | P1 | Store | 4 |
| EC-GW-04 | Gateway stays `DEGRADED` for many batches | Bounded by the deferral cap (EC-BND-02) → `ESCALATED` (high value) or `STOPPED` with reason "Persistent gateway degradation" | P1 | Store | 4 |
| EC-GW-05 | `HEALTHY` gateway but retry outcome fails | Attempt used; normal post-attempt evaluation | P0 | Unit | 2 |

---

## 7. Human Escalation

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-ESC-01 | `amount = 50000` exactly, first attempt fails | `ESCALATED` (`>=` comparison) | P0 | Unit | 2 |
| EC-ESC-02 | `amount = 49999`, SMB/Mid-Market, first attempt fails | Not escalated → back to `AT_RISK` (attempts 1/3) | P0 | Unit | 2 |
| EC-ESC-03 | High-value transaction, first attempt **succeeds** | `RECOVERED`; no escalation | P0 | Unit | 2 |
| EC-ESC-04 | Enterprise with ₹12,000 (below threshold), first attempt fails, toggle **on** | `ESCALATED` with reason `ENTERPRISE_ESCALATION` | P0 | Unit | 2 |
| EC-ESC-05 | Enterprise, below threshold, fails, toggle **off** | Normal retry path → `AT_RISK` | P1 | Unit | 2 |
| EC-ESC-06 | Both high value **and** Enterprise | Single `ESCALATED` transition; both checks recorded in the audit; `escalation_reason` lists both | P1 | Unit | 2 |
| EC-ESC-07 | High-value fails at attempt 3 | `ESCALATED` (escalation before stop) | P0 | Unit | 2 |
| EC-ESC-08 | Threshold changed (₹50k → ₹25k) between batches | New threshold applies to later failures only; already-escalated transactions are unchanged | P1 | Store | 4 |
| EC-ESC-09 | Threshold raised (₹50k → ₹75k) after some transactions were escalated | Existing `ESCALATED` transactions stay escalated (final state); no re-processing | P1 | Store | 4 |
| EC-ESC-10 | Custom threshold input: `0`, negative, empty, non-numeric, or above ₹1,25,000 | Validation: minimum ₹499, maximum ₹1,25,000; invalid input rejected with an inline error; the last valid value is kept | P1 | UI | 5 |
| EC-ESC-11 | High-value transaction deferred by quiet hours or gateway (no attempt made) | **Not** escalated, since no intervention has failed yet | P0 | Unit | 2 |
| EC-ESC-12 | `ESCALATED` transaction appears in a later batch | Final state, so it is skipped; no automated outreach after a human takes over | P0 | Store | 4 |

---

## 8. Outcome Resolution & Randomness

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-OUT-01 | Tests need a deterministic outcome | Engine accepts an injected `rng`; tests pass a stub that returns a fixed value (`0.0` = success, `0.99` = fail) | P0 | Unit | 2, 3 |
| EC-OUT-02 | RNG returns exactly the probability boundary (e.g., `0.72` for `BANK_DOWNTIME`) | Defined as `rng() < p` = success, so `0.72` fails; documented and tested | P2 | Unit | 2 |
| EC-OUT-03 | Reset, then re-run with the same seed | Identical outcomes (seeded batch RNG derived from `seed + batchNumber`) | P1 | Store | 4 |
| EC-OUT-04 | "Partial recovery" wording in the ProblemStatement | Means **some transactions in a batch** recover, not partial payment amounts. `amount_recovered` is all-or-nothing per transaction. See OD-04 | P1 | Unit | 2 |
| EC-OUT-05 | Recovered amount precision | INR kept as integer rupees; no floating-point sums; all totals use integer addition | P0 | Unit | 2, 4 |

---

## 9. Bounded Workflow & Termination

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-BND-01 | Each transaction is evaluated **at most once per batch** | The queue snapshot is taken at batch start; transactions sent back to `AT_RISK` during the batch wait for the next batch | P0 | Store | 4 |
| EC-BND-02 | Endless deferrals (quiet hours / degraded gateway) | Add `deferral_count` with a cap (default **5**). At the cap → `ESCALATED` if high value / Enterprise, otherwise `STOPPED` with reason "Deferral limit reached". See OD-05 | P1 | Unit | 2 |
| EC-BND-03 | Run batches repeatedly until the queue is empty | Every transaction ends in `RECOVERED`, `ESCALATED` or `STOPPED`; no transaction ever exceeds `maxRetries` attempts | P0 | E2E | 9 |
| EC-BND-04 | Run clicked when the `AT_RISK` queue is empty | Button disabled with the message "No AT_RISK transactions — all recovered, escalated, or stopped" | P1 | UI | 5, 8 |
| EC-BND-05 | Invariant: `attempts_made` never decreases and never goes above `maxRetries` because of the engine | Asserted in property-style tests over 1,000 random batch runs | P0 | Unit | 3 |

---

## 10. Batch Runner Concurrency & Lifecycle

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-RUN-01 | Run button double-clicked or clicked again during a run | Guarded by `isRunning`; the second click does nothing; button shows a spinner / "Running…" | P0 | Store | 4 |
| EC-RUN-02 | Pause in the middle of a batch | The current transaction finishes atomically, then the loop pauses; no transaction left in `RECOVERING` | P1 | Store | 4 |
| EC-RUN-03 | Resume after pause | Continues from the next unprocessed transaction in the **original snapshot** | P1 | Store | 4 |
| EC-RUN-04 | Reset in the middle of a batch | Cancellation token flips; late async commits from the old `runId` are discarded; state goes back to a clean seed | P0 | Store | 4 |
| EC-RUN-05 | Guardrail config changed during a batch | Controls disabled while running; config **snapshotted at batch start** in any case | P0 | Store/UI | 4, 5 |
| EC-RUN-06 | Opt-out toggled on a queued row during a run | Toggle disabled while running. As a safeguard, the runner **re-reads the latest transaction from the store** before evaluating it, so a late opt-out is still respected | P0 | Store | 4, 6 |
| EC-RUN-07 | Speed set to "Instant" (`0ms`) | Still yields to the event loop between transactions (or batches commits) so the UI does not freeze | P1 | Store | 4, 8 |
| EC-RUN-08 | Engine throws an exception on one transaction | Caught; the transaction goes back to its previous status; a `SYSTEM_ERROR` audit entry is written; the batch continues | P1 | Store | 4 |
| EC-RUN-09 | Component unmounts or the browser tab is hidden during a run | Loop runs in the store, not in the component; timers may be throttled in background tabs, but results stay correct | P2 | Store | 4 |
| EC-RUN-10 | Batch ID sequence after reset | Resets to `BATCH_01`; audit IDs stay unique within a session | P2 | Store | 4 |
| EC-RUN-11 | Batch completes with 0 recoveries (e.g., quiet hours + degraded gateway) | Toast: "Batch BATCH_03 recovered ₹0 (0%) — 12 deferred"; no divide-by-zero | P1 | UI | 8 |

---

## 11. KPI & Metrics Math

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-KPI-01 | Recovery % denominator | `initialAtRiskTotal` = sum of amounts of all transactions that were `AT_RISK` at seed load (a fixed baseline); set again only on reset | P0 | Store | 4 |
| EC-KPI-02 | `initialAtRiskTotal = 0` | Recovery % shows `—` (not `NaN%` or `Infinity%`) | P1 | Store/UI | 4, 5 |
| EC-KPI-03 | Recovered ₹ vs audit consistency | `Σ RECOVERED tx.amount` must equal `Σ auditLogs.amount_recovered`; checked by a dev-mode invariant | P0 | Store | 4 |
| EC-KPI-04 | Records seeded as `RECOVERED` | Kept out of "Measured Revenue Recovered" (the agent did not recover them); shown as "Previously recovered". See OD-06 | P1 | Store | 4 |
| EC-KPI-05 | "Total Revenue at Risk" includes `RECOVERING` | Yes: at risk = `AT_RISK` + `RECOVERING`, so the number does not flicker during a run | P1 | Store | 4 |
| EC-KPI-06 | Stopped KPI breakdown | Split by `stop_reason` category: Opt-Out, Max Retries, Deferral Limit; the parts add up to the total | P1 | Store | 4 |
| EC-KPI-07 | Large totals in Indian format | ₹12,34,56,789 (lakh/crore grouping); ₹0 shows as `₹0`; no decimals | P1 | Unit | 1 |
| EC-KPI-08 | Chart bucket with ₹0 in every series | Bar still shows with zero height and a tooltip, so the axis does not jump | P2 | UI | 5 |
| EC-KPI-09 | Ticker animation interrupted by reset | Animation snaps to the new value (₹0) right away; no stale count-up | P2 | UI | 8 |

---

## 12. Transaction Queue, Search & Filters

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-FLT-01 | Search is case-insensitive and ignores extra whitespace (`"  txn_10492 "`) | Matches `TXN_10492` | P1 | UI | 6 |
| EC-FLT-02 | Search contains regex special characters (`(`, `*`, `+`, `\`) | Treated as literal text (`includes`, not `RegExp`); no crash | P1 | UI | 6 |
| EC-FLT-03 | Amount preset boundaries | `< ₹10k` = `amount < 10000`; `₹10k–₹50k` = `10000 ≤ amount < 50000`; `₹50k+` = `amount ≥ 50000` (same as the escalation threshold); no gaps or overlaps | P1 | UI | 6 |
| EC-FLT-04 | Several filters combined | AND across categories, OR within a multi-select category | P1 | UI | 6 |
| EC-FLT-05 | Filters match zero rows | Empty state "No transactions match these filters" + "Clear filters" button | P1 | UI | 6 |
| EC-FLT-06 | Row status changes during a batch while a status filter is on (e.g., filter = `AT_RISK`) | Row may leave the filtered view live; table keeps its scroll position; no flicker or crash | P1 | UI | 6, 8 |
| EC-FLT-07 | Sort tie (same amount) | Stable secondary sort by `transaction_id` | P2 | UI | 6 |
| EC-FLT-08 | Selected transaction (drawer open) is hidden by a filter | Drawer stays open and keeps updating | P2 | UI | 7 |
| EC-FLT-09 | Pagination after filtering shrinks the results | Current page reset to 1 when filters change | P2 | UI | 6 |

---

## 13. Audit Trail Drawer

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-AUD-01 | Transaction with no agent actions yet | Empty state: "No agent actions yet — run a recovery batch" | P1 | UI | 7 |
| EC-AUD-02 | Several entries over several batches | Oldest first, grouped by `batch_run_id` | P0 | UI | 7 |
| EC-AUD-03 | Two entries with the same millisecond timestamp | Ordered by a monotonic `sequence` number, not by timestamp alone | P1 | Unit | 2 |
| EC-AUD-04 | Pre-action stop (opt-out / max retries) | Timeline still shows Detection → Guardrail Check (`BLOCKED`) → Outcome (`STOPPED`); diagnosis/intervention shown as "Skipped (guardrail blocked)" | P0 | UI | 7 |
| EC-AUD-05 | Deferred (quiet hours / gateway) | Guardrail pill `FLAGGED` (amber) and the queued time / deferral reason shown | P1 | UI | 7 |
| EC-AUD-06 | Drawer open while that transaction is being processed | Timeline updates live with the new entry | P1 | UI | 7 |
| EC-AUD-07 | Audit entries are immutable | Entries are append-only; no edit/delete API; frozen objects in dev mode (`Object.freeze`) | P0 | Store | 4 |
| EC-AUD-08 | Drawer closes on `Esc`, overlay click and ✕; focus returns to the row | Accessible focus trap while open | P2 | UI | 8 |
| EC-AUD-09 | Reset while the drawer is open | Drawer closes (or shows the empty state) because old audit data is cleared | P2 | UI | 7 |

---

## 14. Compliance Export (CSV / JSON)

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-EXP-01 | Export with zero audit entries | Export buttons disabled with a tooltip, or a header-only CSV / JSON with an empty `audit_logs` array; never a broken file | P1 | UI | 7 |
| EC-EXP-02 | `₹` symbol / Unicode names in CSV opened in Excel | CSV written as UTF-8 **with BOM** (`\uFEFF`) so Excel shows it correctly; amount columns are plain numbers (`amount_inr`), not `₹` strings | P1 | Unit | 7 |
| EC-EXP-03 | Field contains a comma, quote or newline | RFC 4180 escaping: wrap in quotes, double any inner quotes | P0 | Unit | 7 |
| EC-EXP-04 | CSV formula injection (name starts with `=`, `+`, `-`, `@`) | Prefix with `'` to neutralise it in spreadsheet apps | P1 | Unit | 7 |
| EC-EXP-05 | `guardrail_checks` array in a flat CSV | Serialised as `RULE:RESULT` joined by `;` (e.g., `OPT_OUT_COMPLIANCE:BLOCKED;MAX_RETRIES:PASSED`) | P1 | Unit | 7 |
| EC-EXP-06 | Filename with an ISO timestamp (`:` is invalid on Windows) | Sanitised: `revenue_recovery_audit_2026-12-21T16-40-00.csv` | P1 | Unit | 7 |
| EC-EXP-07 | Export in the middle of a batch | Allowed; exports a consistent snapshot of entries committed so far; JSON summary flags `"batch_in_progress": true` | P2 | Store | 7 |
| EC-EXP-08 | JSON summary totals vs KPI cards | Exactly equal (computed by the same selectors) | P0 | Unit | 7 |
| EC-EXP-09 | Single-transaction export vs full export | Single export holds only that `transaction_id`'s entries; filename includes the ID | P2 | UI | 7 |
| EC-EXP-10 | Object URL cleanup after download | `URL.revokeObjectURL` called so repeated exports don't leak memory | P2 | Unit | 7 |

---

## 15. Persistence & State Recovery (Optional `localStorage`)

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-PER-01 | Corrupt or schema-incompatible saved JSON | Caught; fall back to a fresh seed; show a toast "Saved state was invalid — reset to seed data" | P1 | Store | 4 |
| EC-PER-02 | Page refreshed in the middle of a batch | Batch not resumed; any `RECOVERING` transaction set back to `AT_RISK` (EC-DATA-12); `isRunning = false` | P1 | Store | 4 |
| EC-PER-03 | `localStorage` unavailable (private mode / quota exceeded) | App works fully in memory; persistence fails quietly with a console warning | P2 | Store | 4 |
| EC-PER-04 | Schema version changes between builds | Save a `schemaVersion`; on mismatch, reset to seed | P2 | Store | 4 |

---

## 16. UI, Responsiveness & Accessibility

| ID | Scenario | Expected Behaviour | Priority | Layer | Phase |
| :--- | :--- | :--- | :--- | :--- | :--- |
| EC-UI-01 | 360px mobile width | KPI cards in 1 column; charts stacked; table scrolls horizontally; drawer full width | P1 | UI | 8 |
| EC-UI-02 | Very long customer names | Truncated with an ellipsis + full name in a tooltip; no row overflow | P2 | UI | 8 |
| EC-UI-03 | Status shown by colour only | Every status pill has an icon + text label (accessible to colour-blind users) | P1 | UI | 8 |
| EC-UI-04 | Keyboard-only use | Rows focusable; `Enter` opens the drawer; toggles reachable with `Tab`; visible focus ring on the navy theme | P1 | UI | 8 |
| EC-UI-05 | `prefers-reduced-motion` | Ticker count-up and row pulse turned off or simplified | P2 | UI | 8 |
| EC-UI-06 | 100 rows updating quickly | Memoised rows; no dropped frames at the 120ms tick (aim for less than 16ms render per tick) | P1 | UI | 8 |

---

## 17. Open Decisions (Resolved for v1.0)

| ID | Question | Resolution (Confirmed Default) | Status |
| :--- | :--- | :--- | :--- |
| **OD-01** | Should an opt-out apply to **all** of a customer's transactions (`customer_id`) or just the one transaction? | Per transaction (matches the schema). Applying it per customer is stricter for compliance and easy to add | Confirmed |
| **OD-02** | Should a high-value / Enterprise transaction seeded at 3/3 attempts be escalated instead of stopped? | Stopped (pre-check); shown with a "High-value — review" tag in the UI | Confirmed |
| **OD-03** | Should Enterprise accounts go to a human **immediately** (before any automated attempt) or only after the first failure? | After the first failed automated intervention; configurable with `escalateEnterpriseOnFail` | Confirmed |
| **OD-04** | Is real partial payment (e.g., recovering ₹30k of ₹50k) in scope? | No. Recovery is all-or-nothing per transaction | Confirmed |
| **OD-05** | What should the deferral cap be for quiet hours / gateway deferrals, and what should happen when it is reached? | Cap 5 → escalate if high value / Enterprise, otherwise `STOPPED` | Confirmed |
| **OD-06** | Should transactions seeded as `RECOVERED` count toward "Measured Revenue Recovered"? | No. Only agent-driven recoveries count (keeps the "measured" number honest) | Confirmed |

---

## 18. Coverage Summary

| Category | Cases | P0 | Primary Phase |
| :--- | :--- | :--- | :--- |
| Data & Seed Integrity | 18 | 4 | 1 |
| Pre-Action Hard Stops | 10 | 6 | 2 |
| Diagnosis & Routing | 8 | 4 | 2 |
| IST Quiet Hours | 12 | 6 | 2 |
| Gateway Health | 5 | 2 | 2 |
| Human Escalation | 12 | 7 | 2 |
| Outcome & Randomness | 5 | 2 | 2 |
| Bounded Workflow | 5 | 3 | 2, 4 |
| Batch Runner Lifecycle | 11 | 4 | 4 |
| KPI & Metrics | 9 | 2 | 4 |
| Queue, Search & Filters | 9 | 0 | 6 |
| Audit Trail Drawer | 9 | 3 | 7 |
| Compliance Export | 10 | 2 | 7 |
| Persistence | 4 | 0 | 4 |
| UI & Accessibility | 6 | 0 | 8 |
| **Total** | **133** | **45** | — |

> [!TIP]
> All **P0** cases at the `Unit` and `Store` layers should be automated in Phase 3 (and extended in Phase 4) before UI work begins. `E2E` cases go into the Phase 9 demo walkthrough.
