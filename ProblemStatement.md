# Project Track: AI Revenue Recovery

> **Tagline:** Find revenue that's slipping away and win it back

## 1. Problem Statement & Vision

Build an AI agent that detects revenue at risk, determines the right intervention, and executes a bounded recovery workflow: from payment failures and checkout abandonment to overdue receivables.

### Why Now

Revenue loss rarely happens in one clean step. A payment degrades, a checkout gets abandoned, a subscription fails, or an invoice goes overdue. AI can now close the loop from detecting the problem to diagnosing it, choosing the right intervention, and recovering the money.

### Core Evaluation Criteria (The Bar)

Don't just identify the problem. The solution must demonstrate:

1. **Measured money recovered** across a batch.
2. **Compliant escalation** workflows.
3. **Clear stopping rules** (bounded recovery).
4. **A complete audit trail**.

---

## 2. MVP Build Spec (For Antigravity)

To keep the prototype focused, deep, and fully functional, build the MVP around two connected workflows:

1. **Payment Degradation -> Root Cause -> Smart Retry**
2. **Failed-Subscription Recovery**

### A. Local Mock Data Schema (Seed Data)

Generate a realistic local JSON dataset of **50–100 failed payment/subscription events** in INR (`₹`) with the following fields:

| Field | Type / Values | Notes |
| :--- | :--- | :--- |
| `transaction_id` | `string` | e.g., `TXN_10492` |
| `customer_id` | `string` | Customer identifier |
| `customer_name` | `string` | Customer display name |
| `customer_tier` | `"SMB" \| "Mid-Market" \| "Enterprise"` | Customer segment |
| `amount` | `number` | In INR, ranging from `₹499` to `₹1,25,000` |
| `payment_method` | `"UPI" \| "Card" \| "NetBanking" \| "Auto-Mandate"` | Payment instrument used |
| `failure_code` | `"INSUFFICIENT_FUNDS" \| "BANK_DOWNTIME" \| "MANDATE_EXPIRED" \| "CARD_EXPIRED" \| "SOFT_DECLINE"` | Failure reason |
| `attempts_made` | `number` | `0–3` |
| `days_since_failure` | `number` | Days elapsed since failure |
| `status` | `"AT_RISK" \| "RECOVERING" \| "RECOVERED" \| "ESCALATED" \| "STOPPED"` | Current recovery state |
| `opt_out` | `boolean` | Customer opt-out flag |
| `last_updated` | `string` (ISO timestamp) | Last state update timestamp |

### B. Agent Decision Logic (Diagnosis -> Intervention)

For each `AT_RISK` transaction, the agent must classify the root cause and pick the right intervention:

- **`BANK_DOWNTIME` or `SOFT_DECLINE` -> Smart Retry:** Delay and auto-retry when gateway health recovers (simulate health check).
- **`INSUFFICIENT_FUNDS` -> Nudge + Grace Retry:** Send a polite WhatsApp/Email payment link reminder and schedule a retry after 24–48 hours.
- **`MANDATE_EXPIRED` or `CARD_EXPIRED` -> Update Payment Method Link:** Immediately send a self-serve mandate/card update link (do **not** blindly retry).

### C. Explicit Stopping & Escalation Rules (Bounded Workflow)

The agent must enforce these guardrails on every run:

1. **Hard Stop (Max Retries):** Stop automated outreach/retries if `attempts_made >= 3`.
2. **Hard Stop (Compliance/Opt-Out):** Immediately halt if `opt_out === true`.
3. **Hard Stop (Success):** Halt further actions as soon as `status === "RECOVERED"`.
4. **Human Escalation (High Value):** If `amount >= 50000` (₹50,000+) and the first automated intervention fails (or it is an `Enterprise` account), route to **Human Account Manager Escalation** instead of retrying.
5. **Quiet Hours Check:** Flag outreach messages scheduled outside 9:00 AM – 8:00 PM IST.

### D. Required UI Screens & Components

1. **Recovery Command Center (Overview):**
   - KPI cards: *Total Revenue at Risk (₹)*, *Measured Revenue Recovered (₹ & %)*, *Escalated to Human*, *Stopped (Compliance/Max Retries)*.
   - Chart/breakdown of recovery performance by `failure_code` and `payment_method`.
2. **Batch Simulation Runner:**
   - A primary **"Run Recovery Agent Batch"** button that processes the `AT_RISK` queue step-by-step with realistic simulated outcomes (e.g., partial recovery based on intervention fit) and visibly updates the `₹ Recovered` ticker.
   - Controls to toggle/test guardrails (e.g., simulate opt-out or adjust escalation threshold).
3. **Transaction Queue & Filters:**
   - Searchable/filterable table of all transactions by `status`, `failure_code`, `customer_tier`, and `amount`.
4. **Audit Trail Drawer (Per Transaction):**
   - Clicking any row opens a chronological audit log showing: *Detection -> Root Cause Diagnosis -> Intervention Chosen -> Guardrail Check (Passed/Blocked) -> Outcome -> Timestamp*.
   - Include a downloadable/exportable Audit Log view (CSV/JSON) for compliance review.

### E. Technical Preferences

- Single-page responsive dashboard with a clean, modern fintech aesthetic (inspired by Razorpay's dark-navy/blue accents and crisp tables).
- Use local state/mock data (no external API keys or live payment credentials required) so the entire batch simulation runs smoothly out of the box.
