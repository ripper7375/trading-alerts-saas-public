---
type: Concept/AgentState
status: active
updated_at: 2026-12-10
last_numbered_session: '14-3 (CLOSED SUCCESSFUL 2026-08-30) — Phase 14 complete'
next_numbered_session: '12-0 (Phase 12, Stack D) — blocked on the handover-prompt re-draft, see waiting-on.md'
git_branch: main
max_sessions: 2
related_docs:
  - ./waiting-on.md
  - ./history/index.md
  - ./history/project-position-archive-2026-10-11.md
  - ../protocols/session-lifecycle.md
---

# Active session state

Holds **at most 2** session entries (newest first). When adding a third, rotate the oldest into
`history/YYYY-MM-sessions.md` per [session-lifecycle](../protocols/session-lifecycle.md).
Full historical details of earlier builds live in
[project-position-archive-2026-10-11.md](./history/project-position-archive-2026-10-11.md) (use `Grep`).

## Where the project stands

- **Playbook position:** last numbered session **14-3** (Phase 14 Web Chat complete, 2026-08-30);
  all subsequent work is ad-hoc. Next numbered: **12-0** (Stack D, gated on handover re-draft).
- **dLocal declined & to be retired (2026-11-23):** dLocal refused a prod account; app not launched,
  so integration was sandbox-only and is queued for retirement ([waiting-on.md](./waiting-on.md)).
  Replacement under study (2026-12-02, nothing executed): Stripe US via a Wyoming LLC, subscriptions kept. The
  "Stripe US migration order" (PRE-DRAFT) and the open-work table are in waiting-on.md; Davin's study notes and
  flow model are in the gitignored folder `davintrade-stripe-US-wyoming-llc/` (`05`/`06`).
- **Stack D (MCD0–3 & Build Steps 2–7):** all code, migrations, tests, and runbooks complete locally
  and on `origin/main`. MCD0–3 and SYN run in `shadow` on the gateway (stored, not shown to users).
  Stage B3 closed 2026-11-26; MCD0 1.1.0 deployed (`12f69ed3`) and M5 switched to `most_recent` (14:40Z) the same day. Terminal B hot standby
  built & dry-rehearsed (2026-11-21); Watchdog recency filter (`d2d78f762cf0`) live on VPS; D4 drift patch
  (`98543acd7af9`) approved by the Advisor, deployment not yet confirmed.
- **Security & CI (2026-10-23..11-21):** remediation WS-1..WS-17 built (pending deploy/migrations);
  PRs #511–#519 merged & deployed; Dependabot non-prod triage ([PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520))
  cut open alerts 5,498 -> 90; GitHub Ruleset Stage 1 (`27789976`) active on `main`; Node floor
  **24.22.3** (dev PCs upgraded; Brotli guard `e6fd6494` live; launch-day 415 watch open). All four Railway
  services run it from Dockerfiles since 2026-11-29 ([PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550),
  [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552), [PR #553](https://github.com/ripper7375/trading-alerts-saas-public/pull/553)).
- **Bundle & Billing/DB Wave 2:** [PR #537](https://github.com/ripper7375/trading-alerts-saas-public/pull/537) +
  [PR #536](https://github.com/ripper7375/trading-alerts-saas-public/pull/536) cut measured `.next`
  from 546 MB to 179 MB; Manage Subscription S1–S4 & DB Wave 2 (Units R, U, P-operation, F4) built.
- **Charts & Auth hardening (2026-11-28):**
  [PR #542](https://github.com/ripper7375/trading-alerts-saas-public/pull/542) (`8df7591e`) shipped terminal
  news/event vertical lines (`EventVerticalLine`), right margin (12 candles; 36 slots with M5 overlay), TF lock,
  and Relative Strength tooltip alignment;
  [PR #543](https://github.com/ripper7375/trading-alerts-saas-public/pull/543) (`4c22b6cc`) enforced fail-closed
  JWT callbacks, `session.user.id` guards across 38 server files and `permissions.ts`, and brought `davintrade-dev-db`
  to 42/42 migrations; [PR #544](https://github.com/ripper7375/trading-alerts-saas-public/pull/544) (`08fe44b8`) added
  the `'server'` error banner for `/login?error=Callback`. `davintrade.app` verified PRO/OAuth sessions, dashboard,
  terminal shell, and login banner.
- **Terminal candlesticks (2026-11-29):** [PR #548](https://github.com/ripper7375/trading-alerts-saas-public/pull/548)
  (`1b156784`) serves them from `market_data_v6` (prod smoke test passed); live ticks and the line-touch alert feed are still open
  ([plan](../../docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md), Phases 3 and 4).
- **Chart Zoom (2026-12-01):** the UI ([PR #556](https://github.com/ripper7375/trading-alerts-saas-public/pull/556),
  `43a2caa1`) and the `H1`/`H4` backend ([PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557), `cbee4ab6`) are on `main`; the menu is off in
  Production; Gate G-C passed; Phase D is blocked by `D7`.
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-12-10 tax-exclusive-threshold-alerts -->

> **Prices exclude tax; VAT threshold alerts (2026-12-10).** Branch `feat/tax-exclusive-and-threshold-alerts`, on top of `feat/phase1-gaps`. Davin's decision: USD 80/120 are tax-exclusive; tax is collected only where registered (never before registration).
> (1) The Regional threshold gauges now count bank-transfer and dLocal `Payment` rows, not Stripe invoices only (`lib/admin/analytics/threshold-sales.ts`).
> (2) `/api/cron/tax-threshold` (daily) mails `ADMIN_NOTIFY_EMAIL` at 60/80/95/100% or a first sale where there is no threshold; state in SystemConfig `tax_threshold_alert_state`. Malaysia was missing from the jurisdiction table and is added (RM 500,000), now 18 rows; every dashboard reads that table. Local-currency receipts count as received; USD sales convert at the live rate plus 5%. FREE users still show under Other Countries (no session write records a country).
> (3) `TaxExcludedNote` on nine price surfaces, 20 languages.
> **For Davin:** `CRON_SECRET`, `ADMIN_NOTIFY_EMAIL`, `RESEND_API_KEY` on Vercel, then Run the cron once; set the live Stripe price to tax-exclusive before the first sale; counsel to read the note. **The transfer flow cannot add VAT yet:** build it before registering in Thailand. Walkthrough: the private `davintrade-ads-strategy/plans/2026-12-10-merge-and-migration-walkthrough.md`.

<!-- session 2026-12-10 wp-b6-phase1-gaps -->

> **WP-B6 (2026-12-10): the planned items B3/P1 had left out.** Branch `feat/phase1-gaps`, stacked on `feat/th-reminders`. (1) A card checkout (both stacks) expires the account's unpaid transfer order. (2) A slip in review for 12 h queues `TRANSFER_REVIEW_OVERDUE`; operation-service mails `ADMIN_NOTIFY_EMAIL` (new on that service). (3) Daily Vercel cron `/api/cron/slip-retention` deletes slip images 90 days after the decision (D12; hash and record stay). (4) Revenue and regional queries count `BANK_TRANSFER`. (5) Billing, cancel, change-plan and the admin user page treat a transfer plan as prepaid ("Renew now" opens `/checkout/transfer`). (6) Admin user page marks a trial excluded from ad-test counts (D17).
> **Not built:** `StartTrialNoCard` (the marketing database's `record_event_v1` definition is not in this repository; `TrialGrant.path = 'no_card'` holds the fact meanwhile); an account with no `TrialGrant` cannot be marked excluded.
> **Also this day:** [PR #575](https://github.com/ripper7375/trading-alerts-saas-public/pull/575) pins Node 24.24.0 (security release) against `main`.
> **For Davin:** set `ADMIN_NOTIFY_EMAIL` on operation-service; `CRON_SECRET` must exist on Vercel; no new migration. The plan of record for the order of work is the private roadmap in `davintrade-ads-strategy/plans/`.
> **Stripe test-clock proof (test mode):** four-month trial, charge and renewal work. Found on `main`: the webhook endpoint sends API `2025-11-17.clover` while the handlers read `2024-11-20.acacia`, so `customer.subscription.updated` writes an invalid date in both stacks; and production `money-service` rejects test-mode deliveries with 400 (signature). Fix awaits Davin.
> **Verified:** see the PR for suite totals.
