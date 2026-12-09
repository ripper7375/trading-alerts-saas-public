---
type: Concept/AgentState
status: active
updated_at: 2026-12-09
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

<!-- session 2026-12-09 wp-b1a-trial-records -->

> **WP-B1a (2026-12-09): the records and rules behind the single-use trial.** Branch `feat/th-trial-identity`, stacked on `feat/prepaid-provider-neutral`. New `TrialGrant` (one per user, `card`|`no_card`) and `VerifiedIdentity`
> (keyed HMAC of a LINE subject, unique, no FK so deleting an account cannot erase it). `lib/trial/`: `trustedCountry` (ONLY `x-vercel-ip-country`; `cf-ipcountry` and `x-country-code` are ignored),
> `hashIdentity`, `startNoCardTrial` (one transaction; refusals roll back; no Subscription row), `isThTransferEnabled`. A card checkout marks the session `trial=1` and both webhooks upsert the grant.
> money-service gets an hourly `expire-no-card-trials` job (PRO + ACTIVE + past `trialEndDate`, no Subscription row, conditional write). Nothing user-facing yet.
> **For Davin: apply `prisma/migrations/20261211000000_add_trial_grant_and_identity` BEFORE deploying** (the card webhook now writes `TrialGrant`), and set `TRIAL_IDENTITY_HMAC_KEY` (>= 32 random chars, never rotate) on the web app.
> **Deviation from D16:** the trial start lives in the monolith, not money-service: eligibility needs a header only the monolith sees and no monolith -> money-service service credential exists. It writes no Subscription or payment. Inventing that credential is an auth change, so it stays for Davin.
> **Not done on purpose (WP-B1b):** LINE Login routes (needs a LINE Developers channel from Davin), the no-card button and billing state, `StartTrialNoCard` event, pixel-privacy paths for the callback. Not done: nulling `VerifiedIdentity.userId` when the deletion worker runs (privacy decision for Davin).
> **Verified:** monolith `test:ci`, money-service 1,369 and operation-service 1,023 passed, `tsc` clean in both.

<!-- session 2026-12-09 wp-p1-prepaid-neutral -->

> **WP-P1 (2026-12-09): provider-neutral prepaid plans.** Branch `feat/prepaid-provider-neutral`, stacked on `feat/four-month-public-surfaces`. New import-free `lib/billing/prepaid.ts` (byte copy in money-service) decides what a prepaid row is:
> a `dLocalPaymentId` (DLOCAL, as before) or a `billingProvider` of BANK_TRANSFER/SKRILL on a row with NO Stripe subscription. Both crons (reminder, downgrade) and `currentExpiryOf` use it; a live card subscriber is never downgraded.
> `providerOf`/`allowedActionsOf` know the new providers (bank transfer gets `renew_now`, not closed by the flag); a card checkout now clears every prepaid column on the reused row; dLocal completion stamps `Payment.paidAt`.
> **For Davin: apply `prisma/migrations/20261210000000_add_prepaid_provider_fields` BEFORE deploying money-service and the monolith** (7 nullable columns; header has the pre-check and rollback). The Executor did not apply it.
> **Not done on purpose (comes with WP-B):** billing/cancel/change-plan pages and invoice list still branch on `provider === 'DLOCAL'` only; invoices/receipts and revenue SQL for non-dLocal payments; writing `billingProvider` (nothing writes it yet).
> **Verified:** monolith `test:ci`, money-service 1,351 and operation-service 1,023 passed, `tsc`/`eslint` clean.
