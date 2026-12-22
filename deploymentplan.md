# Vercel Deployment Plan: AI Revenue Recovery Agent

> **Repository:** https://github.com/bestshubhamagarwal-web/AI_revenue_recovery.git  
> **Stack:** Vite 8 + React 19 + TypeScript 7 + Tailwind CSS 3 + Zustand + Recharts  
> **Runtime Model:** 100% client-side static SPA — zero backend APIs, zero external secrets, zero required environment variables.

---

## 1. Project Build Profile

Vercel auto-detects Vite projects, and this repository builds cleanly with the following settings:

| Setting | Value |
| :--- | :--- |
| **Framework Preset** | `Vite` |
| **Root Directory** | `./` (repository root) |
| **Install Command** | `npm ci` (or default `npm install`) |
| **Build Command** | `npm run build` (`tsc -b && vite build`) |
| **Output Directory** | `dist` |
| **Node.js Version** | `20.x` or `22.x` (LTS) |
| **Environment Variables** | None required |

---

## 2. Pre-Deployment Checklist

Run these checks locally before the first deploy (and before merging changes to `main`):

```bash
npm run typecheck   # Strict TypeScript check (tsc -b --noEmit)
npm run test        # Full Vitest suite (13 files, 100 tests)
npm run build       # Production bundle into dist/
npm run preview     # Optional local smoke test of dist/
```

Confirm:
- [ ] `npm run typecheck`, `npm run test`, and `npm run build` all exit `0`.
- [ ] `git status` is clean and pushed to `origin/main`.
- [ ] No `.env` files, API keys, or live payment credentials exist in the repo.

---

## 3. Option A — Deploy via Vercel Git Integration (Recommended)

Connecting the GitHub repository gives you automatic **Production** deployments on every push to `main` and automatic **Preview** URLs for every branch/pull request.

### Steps
1. Sign in to [vercel.com](https://vercel.com) and click **Add New… → Project**.
2. Click **Import Git Repository** and select `bestshubhamagarwal-web/AI_revenue_recovery`.
3. Verify the auto-detected settings:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `./`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
4. Leave **Environment Variables** empty (none are needed).
5. Click **Deploy**.
6. Wait ~30–60 seconds for the build to finish and open the generated `https://<project>.vercel.app` URL.

### Branch Workflow
- Push to any feature branch / open a PR → Vercel builds and posts an isolated **Preview URL**.
- Merge to `main` → Vercel automatically builds and promotes to **Production**.

---

## 4. Option B — Deploy via Vercel CLI

Use the CLI for quick manual deploys or local prebuilt verification.

### One-Time Setup
```bash
npm install -g vercel
vercel login
vercel link
```

### Preview & Production Commands
```bash
# Deploy a preview URL
vercel deploy

# Deploy directly to production
vercel deploy --prod

# Optional: force a clean rebuild (bypass build cache)
vercel deploy --prod --force
```

### Local Prebuilt Workflow (Optional)
Build locally first, inspect `.vercel/output`, then upload only the build artifact:
```bash
vercel build --prod
vercel deploy --prebuilt --prod
```

---

## 5. Optional `vercel.json` (Security Headers & SPA Fallback)

The app currently works with zero `vercel.json`. If you want hardened HTTP security headers and an explicit SPA fallback (useful if client-side routes are added later), add a `vercel.json` at the repo root:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "X-Content-Type-Options", "value": "nosniff" },
        { "key": "X-Frame-Options", "value": "DENY" },
        { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" }
      ]
    }
  ],
  "rewrites": [
    { "source": "/((?!assets/|favicon\\.svg).*)", "destination": "/index.html" }
  ]
}
```

---

## 6. Optional GitHub Actions CI Gate

Vercel runs `npm run build` automatically, but does **not** run your Vitest suite. Adding `.github/workflows/ci.yml` guarantees every PR and push to `main` passes type-checking, all 100 tests, and the production build:

```yaml
name: CI
on:
  push:
    branches: [main]
  pull_request:

jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run typecheck
      - run: npm run test
      - run: npm run build
```

> **Tip:** In Vercel Project Settings → **Git → Deployment Checks**, you can require the `CI / verify` GitHub check to pass before Vercel promotes a `main` deployment to production.

---

## 7. Post-Deployment Verification

After the production URL goes live, run this quick smoke test:

1. **Page Load & Console:** Open the production URL → verify the dark-navy Command Center renders 75 `AT_RISK` events with zero browser console errors.
2. **Batch Recovery:** Click **Run Recovery Agent Batch** → confirm the live `₹ Recovered` ticker, 4 KPI cards, and Recharts stacked bar charts update progressively.
3. **Guardrail Playground:** Test **10:30 PM (Quiet Hours)** and **Degraded Gateway** between batches → confirm `OUTREACH_QUEUED` (`🌙`) and `RETRY_DEFERRED` without consuming attempts.
4. **Audit Trail & Exports:** Click any processed row to open the Audit Trail Drawer → download both **CSV** and **JSON** exports (single-transaction and full TopNav export) and verify `summary.total_revenue_recovered_inr` matches the KPI card.
5. **Responsiveness:** Check viewport widths at `360px` (mobile), `768px` (tablet), and `1280px+` (desktop).

---

## 8. Operations: Inspect, Promote & Rollback

```bash
# List recent deployments
vercel ls

# Inspect build metadata for a specific deployment
vercel inspect <deployment-url>

# Roll back production instantly to a previous known-good deployment
vercel rollback <previous-deployment-url-or-id>

# Check rollback status
vercel rollback status

# Re-enable auto-assignment / promote a staged production build
vercel promote <deployment-url-or-id>
```

> **Note:** Running `vercel rollback` pauses automatic production domain assignment for future pushes until you run `vercel promote`.

### Custom Domain (Optional)
1. Go to Vercel Dashboard → **Project Settings → Domains**.
2. Add your custom domain (e.g., `recovery.yourdomain.com`).
3. Configure the DNS `CNAME` (for subdomains) or `A` record (for apex domains) shown by Vercel; TLS certificates are provisioned automatically.
