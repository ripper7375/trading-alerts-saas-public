---
type: Concept/AgentState
status: active
updated_at: 2026-12-22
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
- **Session hardening (2026-12-15..17):** WS-12b, WS-20 (second step for OAuth sign-ins), WS-21 (server-side sign-in
  alerts, "session ended" notice), WS-22 (two-device limit), WS-8b (limit on wrong two-factor codes), WS-18 (enforced
  nonce CSP, public pages checked) and WS-19 (verified Postgres TLS, root CA watch ~2027-12-22) are deployed. WS-23 (the
  support-chat socket ends with the session) is pushed; its server cap waits for the chat VPS. The attempt budgets for
  `2fa/disable`, backup-code regeneration and password change, the `/verify-2fa` recovery screens and the `/terminal` chart
  link fix are pushed, deployed and verified live on Production (2026-12-17, `origin/main` at `11ec21ac`).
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
- **PRO countdown meter on `/usage` (2026-12-21):** all three phases (hourly plan check, the countdown, the top-up history, the push) are built and committed on branch `feat/pro-countdown-meter`, not merged and not open to users; see the `pro-countdown-push` entry below for what Davin has to do first.
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-12-22 reseller-view-bonus-m1 -->

> **Reseller View Bonus v2, Milestone 1 (2026-12-22): built and verified in worktree `.claude/worktrees/reseller-m1`, branch `feat/reseller-view-bonus-m1` (from `origin/main` `fe1c2048`). Not committed, not pushed; migration `20261222000000_reseller_view_bonus_v2_m1` not applied anywhere.**
> **Needs from Davin:** review and commit; read the v3.3 agreement wording and the translation drafts; follow the rollout order (migration, then monolith and money-service at once) with the reseller program off. v3.1 stays the version for new drafts until M2 is live.
> **Verified:** `tsc` 0 (both apps), lint 0, root Jest 883 suites / 27624 passed, money-service 92 suites / 1735 passed, reseller Postgres specs 124 passed. `application.pg.spec.ts` fails on a stale wallet fixture older than this work. Details and deviations: [handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m1.md).

<!-- session 2026-12-21 pro-guardrails -->

> **PRO eligibility guardrails (2026-12-21): Davin's PRO rules audited against the code; the money-loss gaps are closed, a no-card trial may subscribe by card, and a transfer that keeps old days now tells the customer. Committed on branch `fix/pro-eligibility-guardrails`, stacked on `feat/pro-countdown-meter` (cut from it, not from `main`); not pushed, not merged.**
> **Needs from Davin:** (1) **Refunds:** the webhook guard cancels the duplicate card subscription and raises a HIGH `FraudAlert` (`DUPLICATE_PRO_PAYMENT`) but moves no money; an admin refunds. Say if you want an automatic refund (money movement: not done). (2) **Deploy:** money-service (its build runs `prisma generate` for the new FraudAlert subset; no migration) and operation-service (the e-mail paragraph); the monolith carries the same changes behind `MIGRATE_WRITE_APIS_MONEY_STRIPE`. Merge the countdown branch first, or rebase this one onto `main` after it. (3) The 18 new translations of `subscription.carried` are drafts no native reader has seen.
> **Decided by Davin (2026-12-21):** a transfer paid on a transfer plan, a code plan or in a trial stays allowed (the days stack, none is lost) but the customer must be told; redeeming a code in a trial and dLocal early renewal stay as they are; a user may subscribe before the trial ends.
> **Changed & verified:** `lib/billing/held-plan.ts` and its byte copy `money-service/src/stripe/held-plan.ts` (a test compares them): which plan a row holds (CARD = live status; PARTNER_COMP; PREPAID), `cardCheckoutConflictOf`, `runningTrialEndOf`, `trialEndForCheckout`. **Card checkout** (`app/api/checkout/route.ts`, `stripe-checkout.controller.ts`): ALREADY_PRO has one exception, a PRO account that is only in a running trial and holds no plan; its first charge is held to the trial end with Stripe `subscription_data.trial_end` (`createCheckoutSession` gained a last parameter `carryTrialUntil` in both copies), or charged at once when under 2 days 10 minutes remain; never a second trial.
> **Bank transfer:** `availability.ts` is closed while a live card or a partner comp plan runs; `review.ts` refuses approval for a partner plan (`PARTNER_PLAN_ACTIVE`, 409). **Customer notice (new):** when the approved payment starts after days still left on an earlier transfer plan, code plan or trial, `approveTransfer` returns `carriedDays`, adds `carriedDays` and `endsAt` to the `TIER_UPGRADED` outbox payload, and writes an English in-app notice ("Days carried over: N. Your PRO now runs until DD/MM/YYYY HH:mm UTC"); operation-service prints a localized paragraph in the confirmation e-mail (`subscription.carried`, 20 locales in both byte-copied catalogs, `carry` option of `buildSubscriptionConfirmationEmail`) with the days and the end date in the reader's own zone and date format.
> **Stripe webhook, both stacks** (`webhook-handlers.ts`, `stripe-webhook.service.ts`): a paid checkout on an account that holds another live plan is parked: the account is left as it was, the NEW subscription is cancelled, a HIGH alert and an in-app notice are written (`lib/stripe/duplicate-card-payment.ts`; money-service has the same method and a narrow `FraudAlert` subset in its `schema.prisma`). Evidence: `tsc --noEmit` clean in the monolith, money-service and operation-service; eslint clean on the changed monolith files; root jest on billing, transfer, stripe, email, reseller, dlocal, api and integration: 227 suites, 5513 tests passed; money-service: 92 suites, 1714 tests; operation-service: 82 suites, 1379 tests.
> **Unconfirmed / found:** nothing ran against live Stripe; the two-day `trial_end` minimum for Checkout is from Stripe's testing docs. A Checkout session stays payable for 24 hours, so the webhook guard is the backstop and sessions were not shortened. "Partner (Affiliate)" was read as the reseller partner's complimentary plan (`RESELLER_COMP`); no code path grants PRO to an affiliate. The confirmation e-mail used to print "7-Day Free Trial: your card will not be charged" on a bank-transfer payment; it is now left out for `provider: BANK_TRANSFER` only. A card customer who gets no trial (a returning one) still sees that line: found, not changed. A code redeemed on a code plan already shows its new end date but not "days carried over": not changed. dLocal create still checks only `tier=PRO` with an ACTIVE row (retired when `PRICING_V2_ENABLED`). The FraudAlert from money-service was not viewed on the admin fraud page; the e-mail was not rendered in a mail client. Not run: full `test:ci`, build, repo-wide lint.
