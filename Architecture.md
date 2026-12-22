# System Architecture: AI Revenue Recovery Agent

> **Reference:** Built against [ProblemStatement.md](./ProblemStatement.md)  
> **Tagline:** Find revenue that's slipping away and win it back

---

## 1. Executive Overview & Architectural Goals

The **AI Revenue Recovery Agent** is a self-contained, local-first web application that simulates and visualizes an autonomous, bounded revenue-recovery pipeline for Indian fintech payments and subscriptions (in INR `₹`).

The architecture is designed around the four core evaluation criteria:

1. **Measured Money Recovered:** Real-time, auditable tracking of `₹` at risk vs. `₹` recovered (absolute and `%`) across batch runs, segmented by failure root cause and payment method.
2. **Compliant Escalation:** Automatic routing of high-value (`₹50,000+`) failures and `Enterprise` accounts to Human Account Managers, alongside IST quiet-hours enforcement (`9:00 AM – 8:00 PM IST`).
3. **Clear Stopping Rules (Bounded Recovery):** Deterministic pre- and post-execution guardrails enforcing hard stops on `status === "RECOVERED"`, `opt_out === true`, and `attempts_made >= 3`.
4. **Complete Audit Trail:** Every transaction emits an immutable, chronological log (`Detection -> Root Cause Diagnosis -> Intervention Chosen -> Guardrail Check -> Outcome -> Timestamp`) exportable as CSV and JSON.

### Connected MVP Workflows

| Workflow | Trigger Condition | Agent Focus |
| :--- | :--- | :--- |
| **1. Payment Degradation -> Root Cause -> Smart Retry** | Transient gateway/issuer failures (`BANK_DOWNTIME`, `SOFT_DECLINE`) on UPI, Card, or NetBanking | Verify gateway health before retrying; avoid blind retries during outages |
| **2. Failed-Subscription Recovery** | Recurring/mandate failures (`INSUFFICIENT_FUNDS`, `MANDATE_EXPIRED`, `CARD_EXPIRED`) on Auto-Mandate or Card | Send targeted outreach (WhatsApp/Email nudge or self-serve mandate/card update link) while respecting opt-outs, quiet hours, and escalation thresholds |

---

## 2. Recommended Tech Stack & Project Structure

To ensure zero external API dependencies, instant local execution, and a crisp Razorpay-inspired fintech UI, the application uses a **client-side layered architecture** where the AI Recovery Engine is isolated as pure TypeScript modules (making it trivially portable to a Node.js/Python backend later).

### Tech Stack

| Layer | Technology | Rationale |
| :--- | :--- | :--- |
| **Framework** | React 18/19 + TypeScript + Vite | Fast HMR, strict type safety for financial schemas and guardrail rules |
| **Styling** | Tailwind CSS | Rapid implementation of dark-navy fintech surfaces, crisp tables, and `tabular-nums` currency alignment |
| **Charts** | Recharts | Declarative bar/stacked charts for recovery performance by `failure_code` and `payment_method` |
| **Icons** | Lucide React | Clean, consistent iconography for status badges, guardrails, and timeline steps |
| **State Management** | Zustand (or React `useReducer` + Context) | Predictable atomic updates during live batch ticks without unnecessary table re-renders |
| **Formatting** | Native `Intl.NumberFormat('en-IN')` | Accurate Indian currency formatting (`₹1,25,000`) and IST timezone handling |

### Directory Structure

```text
src/
├── types/
│   ├── transaction.ts        # Transaction, FailureCode, PaymentMethod, CustomerTier, Status
│   ├── audit.ts              # AuditLogEntry, GuardrailCheckResult, AuditStage
│   └── config.ts             # GuardrailConfig, SimulationSettings, BatchMetrics
├── data/
│   └── seedGenerator.ts      # Deterministic 75-record INR dataset generator (50–100 range)
├── engine/
│   ├── guardrails.ts         # Hard-stop rules, escalation check, IST quiet-hours validator
│   ├── diagnosis.ts          # Root-cause classifier & intervention router
│   ├── gatewaySimulator.ts   # Simulated payment gateway health & fit-based outcome resolver
│   └── recoveryAgent.ts      # Orchestrates single-transaction & step-by-step batch execution
├── store/
│   └── useRecoveryStore.ts   # Reactive state for transactions, audit logs, config, & batch runner
├── utils/
│   ├── formatters.ts         # INR formatting (₹1,25,000), IST clock helpers
│   └── exporters.ts          # CSV & JSON compliance audit log generators + file download
├── components/
│   ├── layout/
│   │   └── TopNav.tsx        # App header, live ₹ Recovered ticker, Export Audit button
│   ├── overview/
│   │   ├── KpiCards.tsx      # 4 core KPI cards (At Risk, Recovered ₹/%, Escalated, Stopped)
│   │   └── RecoveryCharts.tsx# Performance breakdown by failure_code & payment_method
│   ├── runner/
│   │   ├── BatchControlBar.tsx   # "Run Recovery Agent Batch", Pause/Reset, Speed selector
│   │   └── GuardrailControls.tsx # Threshold slider, Quiet Hours simulator, Gateway health toggle
│   ├── queue/
│   │   ├── FilterBar.tsx     # Search + Status, Failure Code, Tier, Amount range filters
│   │   └── TransactionTable.tsx  # Sortable, high-density fintech table with quick opt-out toggle
│   └── audit/
│       └── AuditTrailDrawer.tsx  # Slide-over timeline drawer per transaction + single/all export
└── App.tsx
```

---

## 3. High-Level System Architecture

```mermaid
flowchart TD
    Seed["Seed Dataset Generator (50-100 INR Events)"] --> Store["Central Reactive State Store"]
    Config["Guardrail & Simulation Controls"] --> Runner["Batch Simulation Runner"]
    Store --> Runner

    subgraph Engine["AI Recovery Agent Engine (Pure TypeScript)"]
        Detect["1. Detection & Queue Intake"]
        PreGuard["2. Pre-Action Guardrails (Success / Opt-Out / Max Retries)"]
        Diagnose["3. Root-Cause Diagnosis & Intervention Router"]
        QuietCheck["4. IST Quiet Hours Check (9 AM - 8 PM IST)"]
        Execute["5. Simulated Execution & Gateway Health Check"]
        PostGuard["6. Post-Attempt Escalation & Stopping Evaluator"]
        AuditEmit["7. Immutable Audit Trail Emitter"]

        Detect --> PreGuard
        PreGuard -->|Blocked| AuditEmit
        PreGuard -->|Passed| Diagnose
        Diagnose --> QuietCheck
        QuietCheck --> Execute
        Execute --> PostGuard
        PostGuard --> AuditEmit
    end

    Runner -->|Step-by-Step Async Tick| Detect
    AuditEmit --> Store

    Store --> UI_Overview["Recovery Command Center (KPIs & Charts)"]
    Store --> UI_Queue["Transaction Queue & Multi-Facet Filters"]
    Store --> UI_Drawer["Per-Transaction Audit Trail Drawer"]
    Store --> Export["Compliance Exporter (CSV / JSON)"]
```

---

## 4. Domain Data Models & Schemas

### 4.1 Core Transaction Schema

Matches every required field from `ProblemStatement.md` with strict TypeScript unions:

```ts
export type CustomerTier = "SMB" | "Mid-Market" | "Enterprise";

export type PaymentMethod = "UPI" | "Card" | "NetBanking" | "Auto-Mandate";

export type FailureCode =
  | "INSUFFICIENT_FUNDS"
  | "BANK_DOWNTIME"
  | "MANDATE_EXPIRED"
  | "CARD_EXPIRED"
  | "SOFT_DECLINE";

export type RecoveryStatus =
  | "AT_RISK"
  | "RECOVERING"
  | "RECOVERED"
  | "ESCALATED"
  | "STOPPED";

export type InterventionType =
  | "SMART_RETRY"
  | "NUDGE_AND_GRACE_RETRY"
  | "UPDATE_PAYMENT_METHOD_LINK"
  | "HUMAN_ESCALATION"
  | "NONE";

export interface Transaction {
  transaction_id: string;        // e.g., "TXN_10492"
  customer_id: string;           // e.g., "CUST_2041"
  customer_name: string;         // e.g., "Kaveri Logistics Pvt Ltd"
  customer_tier: CustomerTier;
  amount: number;                // INR, 499 to 125000
  payment_method: PaymentMethod;
  failure_code: FailureCode;
  attempts_made: number;         // 0 to 3
  days_since_failure: number;    // e.g., 0 to 14
  status: RecoveryStatus;
  opt_out: boolean;
  last_updated: string;          // ISO-8601 timestamp

  // Derived / runtime metadata (populated by the agent)
  workflow_type: "PAYMENT_DEGRADATION" | "FAILED_SUBSCRIPTION";
  last_intervention?: InterventionType;
  quiet_hours_flagged?: boolean;
  escalation_reason?: string;
  stop_reason?: string;
}
```

### 4.2 Audit Trail Schema

Every agent decision appends a structured `AuditLogEntry` to both the transaction's timeline and the global compliance log:

```ts
export interface GuardrailCheck {
  rule:
    | "MAX_RETRIES"
    | "OPT_OUT_COMPLIANCE"
    | "ALREADY_RECOVERED"
    | "HIGH_VALUE_ESCALATION"
    | "ENTERPRISE_ESCALATION"
    | "QUIET_HOURS_IST";
  result: "PASSED" | "BLOCKED" | "FLAGGED";
  detail: string;
}

export interface AuditLogEntry {
  audit_id: string;              // e.g., "AUD_9001"
  batch_run_id: string;          // e.g., "BATCH_01"
  transaction_id: string;
  customer_name: string;
  amount: number;
  detection_summary: string;     // e.g., "Detected AT_RISK UPI failure (₹18,500)"
  root_cause_diagnosis: string;  // e.g., "Transient issuer/gateway outage (BANK_DOWNTIME)"
  intervention_chosen: InterventionType;
  guardrail_checks: GuardrailCheck[];
  previous_status: RecoveryStatus;
  new_status: RecoveryStatus;
  outcome: "RECOVERED" | "RETRY_FAILED" | "OUTREACH_QUEUED" | "ESCALATED" | "STOPPED";
  amount_recovered: number;      // > 0 only when outcome === "RECOVERED"
  timestamp: string;             // ISO-8601 timestamp
}
```

### 4.3 Guardrail & Simulation Configuration Schema

Allows users to interactively test guardrails directly from the UI:

```ts
export interface GuardrailConfig {
  maxRetries: number;               // Default: 3
  highValueThresholdINR: number;    // Default: 50000 (₹50,000)
  escalateEnterpriseOnFail: boolean;// Default: true
  simulatedHourIST: number;         // 0-23 (Default: 14 -> 2:00 PM IST; set to 22 to test Quiet Hours)
  gatewayHealth: "HEALTHY" | "DEGRADED"; // Default: "HEALTHY"
  batchSpeedMs: number;             // Tick delay per transaction (e.g., 120ms, 40ms, 0ms)
}
```

---

## 5. Seed Dataset Strategy

To make the prototype realistic and immediately demonstrable without external APIs, `seedGenerator.ts` generates a deterministic set of **75 failed payment/subscription events** (configurable 50–100) using a seeded PRNG so demos are reproducible.

### Target Distribution

| Dimension | Distribution Strategy |
| :--- | :--- |
| **Amounts (`₹499` – `₹1,25,000`)** | Tier-aligned: `SMB` (`₹499 – ₹12,000`), `Mid-Market` (`₹12,000 – ₹55,000`), `Enterprise` (`₹45,000 – ₹1,25,000`). Ensures ~15–20% cross the `₹50,000` high-value threshold. |
| **Customer Tiers** | ~55% `SMB`, ~30% `Mid-Market`, ~15% `Enterprise` |
| **Payment Methods** | ~35% `UPI`, ~25% `Card`, ~15% `NetBanking`, ~25% `Auto-Mandate` |
| **Failure Codes** | Balanced across `BANK_DOWNTIME` (22%), `SOFT_DECLINE` (20%), `INSUFFICIENT_FUNDS` (26%), `MANDATE_EXPIRED` (18%), `CARD_EXPIRED` (14%) |
| **Initial Status** | ~85% `AT_RISK` (ready for batch), ~8% pre-set `attempts_made = 3` (to showcase immediate Max-Retries Hard Stop), ~7% pre-set `opt_out = true` (to showcase immediate Compliance Hard Stop) |
| **Customer Names** | Realistic Indian SaaS, D2C, and B2B merchant/customer names (e.g., *Aarav Technologies*, *Deccan Foods*, *Vayu Logistics*, *Nisha Verma*) |

---

## 6. AI Recovery Agent Engine

### 6.1 Transaction State Machine

```mermaid
stateDiagram-v2
    [*] --> AT_RISK
    AT_RISK --> STOPPED : Opt-Out = true OR Attempts >= 3
    AT_RISK --> RECOVERING : Guardrails Passed -> Intervention Triggered
    RECOVERING --> RECOVERED : Intervention Succeeded (Hard Stop)
    RECOVERING --> ESCALATED : Failed & (Amount >= ₹50k OR Enterprise)
    RECOVERING --> STOPPED : Failed & Attempts reached 3
    RECOVERING --> AT_RISK : Failed & Attempts < 3 (Eligible for next batch)
    RECOVERED --> [*]
    ESCALATED --> [*]
    STOPPED --> [*]
```

### 6.2 Step-by-Step Decision & Guardrail Pipeline

For every transaction evaluated during a batch run, `recoveryAgent.ts` executes the following deterministic sequence:

#### Step 1: Pre-Action Hard-Stop Checks (Strict Priority Order)
1. **Hard Stop (Success):** If `status === "RECOVERED"`, skip immediately (`ALREADY_RECOVERED -> BLOCKED`).
2. **Hard Stop (Compliance / Opt-Out):** If `opt_out === true`, transition to `STOPPED`, set `stop_reason = "Customer Opted Out"`, and emit audit entry (`OPT_OUT_COMPLIANCE -> BLOCKED`).
3. **Hard Stop (Max Retries):** If `attempts_made >= config.maxRetries` (default `3`), transition to `STOPPED`, set `stop_reason = "Max Retries Reached (3/3)"`, and emit audit entry (`MAX_RETRIES -> BLOCKED`).

#### Step 2: Root-Cause Diagnosis -> Intervention Routing

| `failure_code` | Workflow | Root-Cause Diagnosis | Chosen Intervention | Blind Retry? |
| :--- | :--- | :--- | :--- | :--- |
| `BANK_DOWNTIME` | Payment Degradation | Issuer or NPCI/bank gateway outage | **Smart Retry** (simulate gateway health check first; delay if degraded) | Only when healthy |
| `SOFT_DECLINE` | Payment Degradation | Temporary processor/network decline | **Smart Retry** (gateway health check + auto-retry) | Only when healthy |
| `INSUFFICIENT_FUNDS` | Failed Subscription | Account/wallet balance temporarily low | **Nudge + Grace Retry** (WhatsApp/Email payment link + schedule retry in 24–48h) | No (nudges first) |
| `MANDATE_EXPIRED` | Failed Subscription | Auto-debit / e-Mandate expired or revoked | **Update Payment Method Link** (self-serve mandate renewal link) | **Never** |
| `CARD_EXPIRED` | Failed Subscription | Saved debit/credit card expired | **Update Payment Method Link** (self-serve card update link) | **Never** |

#### Step 3: Quiet Hours Compliance Check (IST)
- Applies to customer-facing outreach interventions (`NUDGE_AND_GRACE_RETRY`, `UPDATE_PAYMENT_METHOD_LINK`).
- Checks `config.simulatedHourIST`:
  - **Allowed Window:** `9 <= hour < 20` (`9:00 AM – 8:00 PM IST`) -> `QUIET_HOURS_IST: PASSED`.
  - **Outside Window:** `< 9` or `>= 20` -> `QUIET_HOURS_IST: FLAGGED`, sets `quiet_hours_flagged = true`, queues outreach for `9:00 AM IST` next morning instead of dispatching immediately, and logs the compliance flag in the audit trail.

#### Step 4: Simulated Execution & Outcome Resolution
- **Smart Retry (`BANK_DOWNTIME`, `SOFT_DECLINE`):**
  - Checks `config.gatewayHealth`. If `DEGRADED`, defers retry without burning an attempt and logs `"Gateway health check failed — retry deferred"`.
  - If `HEALTHY`, increments `attempts_made += 1` and evaluates recovery probability (~72% for `BANK_DOWNTIME`, ~65% for `SOFT_DECLINE`).
- **Nudge + Grace Retry (`INSUFFICIENT_FUNDS`):**
  - If quiet hours passed, dispatches WhatsApp/Email nudge, increments `attempts_made += 1`, and evaluates recovery probability (~52%).
- **Update Payment Method Link (`MANDATE_EXPIRED`, `CARD_EXPIRED`):**
  - If quiet hours passed, sends self-serve update link, increments `attempts_made += 1`, and evaluates recovery probability (~58% for `CARD_EXPIRED`, ~50% for `MANDATE_EXPIRED`).

#### Step 5: Post-Attempt Escalation & Stopping Evaluation
- **If Recovered:**
  - `status = "RECOVERED"`, record `amount_recovered = tx.amount`, enforce **Hard Stop (Success)** for all future runs.
- **If Not Recovered:**
  - **Human Escalation Check:** If `(tx.amount >= config.highValueThresholdINR && tx.attempts_made >= 1)` OR `(config.escalateEnterpriseOnFail && tx.customer_tier === "Enterprise")`:
    - Transition `status = "ESCALATED"`
    - Set `escalation_reason` (e.g., `"High-value failure (₹78,000 >= ₹50,000) — routed to Human Account Manager"` or `"Enterprise account failure — priority AM escalation"`)
    - Record `HIGH_VALUE_ESCALATION` / `ENTERPRISE_ESCALATION` in audit trail.
  - **Max Retries Post-Check:** Else if `tx.attempts_made >= config.maxRetries`:
    - Transition `status = "STOPPED"`, set `stop_reason = "Max Retries Exhausted (3/3)"`.
  - **Otherwise:**
    - Remain `AT_RISK` (available for subsequent recovery batch runs until recovered, escalated, or stopped).

---

## 7. Batch Simulation Runner Architecture

The Batch Simulation Runner gives the demo a live, observable operational feel rather than an opaque instant mutation:

```mermaid
sequenceDiagram
    actor User
    participant UI as BatchControlBar
    participant Runner as Batch Simulation Runner
    participant Agent as RecoveryAgent Engine
    participant Store as Reactive Store

    User->>UI: Click "Run Recovery Agent Batch"
    UI->>Runner: startBatch(queue, guardrailConfig)
    loop For each eligible transaction in queue
        Runner->>Store: Mark tx as RECOVERING (visual pulse)
        Runner->>Agent: evaluateTransaction(tx, guardrailConfig)
        Agent-->>Runner: { updatedTx, auditEntry }
        Runner->>Store: Commit updatedTx + append auditEntry + update KPI ticker
        Runner->>Runner: await sleep(batchSpeedMs)
    end
    Runner->>Store: Mark batch complete + emit BatchRunSummary
    Store-->>UI: Display final ₹ Recovered & Recovery Rate %
```

### Interactive Guardrail Testing Controls
Users can modify guardrails before or between batch runs to verify compliance behavior:
- **Escalation Threshold Control:** Adjust the default `₹50,000` threshold (e.g., `₹25,000`, `₹50,000`, `₹75,000`).
- **Simulated IST Clock Toggle:** Switch between **Business Hours (2:00 PM IST)** and **Quiet Hours (10:30 PM IST)** to observe quiet-hours flagging in real time.
- **Gateway Health Toggle:** Switch between **Healthy** and **Degraded** to observe Smart Retry deferring attempts safely.
- **Per-Row Opt-Out Toggle:** Toggle `opt_out` directly on any `AT_RISK` row in the queue and re-run the batch to verify immediate compliance halting.
- **Re-Run & Reset:** Run multiple batch passes (to watch retries progress to `3/3` and hit Max Retries Hard Stop) or reset to the clean initial dataset.

---

## 8. UI / UX & Component Architecture

### Visual Aesthetic (Razorpay-Inspired Fintech Design)
- **Color Palette:**
  - Deep Navy Canvas: `#0B1221` / Slate Surface: `#111C33` / Elevated Card: `#162340`
  - Primary Accent (Razorpay Blue): `#2563EB` / Highlight Cyan: `#38BDF8`
  - Semantic Status Colors:
    - `RECOVERED`: Emerald (`#10B981`)
    - `AT_RISK`: Amber/Orange (`#F59E0B`)
    - `RECOVERING`: Electric Blue (`#3B82F6`, animated pulse)
    - `ESCALATED`: Violet/Indigo (`#8B5CF6`)
    - `STOPPED`: Rose/Slate (`#EF4444` for opt-out/max retries)
- **Typography:** Inter / Plus Jakarta Sans for UI labels; monospace or `font-variant-numeric: tabular-nums` for all `₹` amounts, percentages, and timestamps so table columns align cleanly.

### Required Screens & Component Mapping

1. **Recovery Command Center (Top Overview):**
   - **4 KPI Cards:**
     - *Total Revenue at Risk (`₹`)* — sum of `AT_RISK` + `RECOVERING` amounts + count
     - *Measured Revenue Recovered (`₹` & `%`)* — live animated ticker + recovery rate % of initial at-risk pool
     - *Escalated to Human* — count & total `₹` routed to Account Managers
     - *Stopped (Compliance / Max Retries)* — count & breakdown (Opt-Out vs. Max Retries)
   - **Analytics Charts (2-Column Grid):**
     - *Recovery Performance by `failure_code`* (Grouped/Stacked Bar Chart: Recovered ₹ vs. Remaining/Escalated ₹)
     - *Recovery Performance by `payment_method`* (UPI, Card, NetBanking, Auto-Mandate breakdown)

2. **Batch Simulation Runner & Guardrail Bar:**
   - Primary CTA button: **"Run Recovery Agent Batch"** with live progress bar (`Processed 34 / 64`) and live `₹ Recovered` counter.
   - Collapsible or inline **Guardrail Playground** controls (Threshold, IST Time / Quiet Hours, Gateway Health, Speed, Reset).

3. **Transaction Queue & Filters:**
   - Search input (`transaction_id`, `customer_name`, `customer_id`).
   - Multi-facet filters: `status`, `failure_code`, `customer_tier`, and `amount` presets (All, `< ₹10k`, `₹10k – ₹50k`, `₹50k+ High Value`).
   - Crisp sortable table displaying: Transaction ID, Customer & Tier badge, Amount (`₹`), Payment Method, Failure Code, Attempts (`x/3`), Status pill, Quiet Hours / Opt-Out indicators, and row click affordance.

4. **Audit Trail Drawer (Per Transaction):**
   - Opens as a right-hand slide-over drawer when clicking any transaction row.
   - Displays transaction summary header + chronological vertical timeline of every `AuditLogEntry`:
     - **Detection** -> **Root Cause Diagnosis** -> **Intervention Chosen** -> **Guardrail Checks** (green `PASSED` / red `BLOCKED` / amber `FLAGGED` pills) -> **Outcome** -> **IST & ISO Timestamp**.
   - Action buttons to export either **This Transaction's Audit Log** or the **Full Batch Compliance Audit Log** in **CSV** or **JSON**.

---

## 9. Compliance Audit Export Specification

Both exports are generated purely client-side via `Blob` + download trigger in `exporters.ts`.

### CSV Schema (`revenue_recovery_audit_<timestamp>.csv`)
Columns:
`audit_id, batch_run_id, timestamp, transaction_id, customer_name, amount_inr, detection_summary, root_cause_diagnosis, intervention_chosen, guardrail_results, previous_status, new_status, outcome, amount_recovered_inr`

### JSON Schema (`revenue_recovery_audit_<timestamp>.json`)
```json
{
  "exported_at": "2026-12-21T16:40:00.000Z",
  "summary": {
    "total_events_evaluated": 75,
    "total_revenue_recovered_inr": 642500,
    "recovery_rate_percent": 58.4,
    "escalated_count": 9,
    "stopped_opt_out_count": 6,
    "stopped_max_retries_count": 7
  },
  "guardrail_config_snapshot": {
    "maxRetries": 3,
    "highValueThresholdINR": 50000,
    "simulatedHourIST": 14,
    "gatewayHealth": "HEALTHY"
  },
  "audit_logs": [ /* AuditLogEntry[] */ ]
}
```

---

## 10. Verification & Edge-Case Test Matrix

Before finalizing the MVP, the engine and UI must pass the following verification checks:

| # | Scenario | Expected Agent Behavior |
| :--- | :--- | :--- |
| 1 | `opt_out === true` on an `AT_RISK` transaction | Immediately halts (`STOPPED`), `attempts_made` unchanged, `OPT_OUT_COMPLIANCE: BLOCKED` in audit trail |
| 2 | `attempts_made === 3` on an `AT_RISK` transaction | Immediately halts (`STOPPED`), no retry or outreach sent, `MAX_RETRIES: BLOCKED` in audit trail |
| 3 | `status === "RECOVERED"` on subsequent batch run | Skipped cleanly (`ALREADY_RECOVERED: BLOCKED`), no duplicate outreach or double-counted ₹ |
| 4 | `MANDATE_EXPIRED` or `CARD_EXPIRED` | Selects `UPDATE_PAYMENT_METHOD_LINK`; **never** executes `SMART_RETRY` |
| 5 | `BANK_DOWNTIME` when `gatewayHealth === "DEGRADED"` | Defers retry, does not waste an attempt, logs health check failure |
| 6 | `amount >= 50000` (e.g., `₹75,000`) and 1st intervention fails | Routes immediately to `ESCALATED` (Human Account Manager) instead of scheduling retry #2 |
| 7 | `customer_tier === "Enterprise"` and intervention fails | Routes immediately to `ESCALATED` with Enterprise escalation reason |
| 8 | Outreach triggered at `10:30 PM IST` (`simulatedHourIST = 22`) | Flags `QUIET_HOURS_IST: FLAGGED`, queues outreach for 9:00 AM IST, visible in UI & Audit Drawer |
| 9 | Batch run completes | `₹ Recovered` KPI equals exact sum of `amount_recovered` across all `RECOVERED` transactions; CSV/JSON downloads valid files |
