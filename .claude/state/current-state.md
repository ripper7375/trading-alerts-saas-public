---
type: Concept/AgentState
status: active
updated_at: 2026-12-21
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

<!-- session 2026-12-21 pro-guardrails -->

> **PRO eligibility guardrails (2026-12-21): Davin's PRO rules audited against the code; the money-loss gaps are closed, a no-card trial may subscribe by card, and a transfer that keeps old days now tells the customer. Committed on branch `fix/pro-eligibility-guardrails`, stacked on `feat/pro-countdown-meter` (cut from it, not from `main`); not pushed, not merged.**
> **Needs from Davin:** (1) **Refunds:** the webhook guard cancels the duplicate card subscription and raises a HIGH `FraudAlert` (`DUPLICATE_PRO_PAYMENT`) but moves no money; an admin refunds. Say if you want an automatic refund (money movement: not done). (2) **Deploy:** money-service (its build runs `prisma generate` for the new FraudAlert subset; no migration) and operation-service (the e-mail paragraph); the monolith carries the same changes behind `MIGRATE_WRITE_APIS_MONEY_STRIPE`. Merge the countdown branch first, or rebase this one onto `main` after it. (3) The 18 new translations of `subscription.carried` are drafts no native reader has seen.
> **Decided by Davin (2026-12-21):** a transfer paid on a transfer plan, a code plan or in a trial stays allowed (the days stack, none is lost) but the customer must be told; redeeming a code in a trial and dLocal early renewal stay as they are; a user may subscribe before the trial ends.
> **Changed & verified:** `lib/billing/held-plan.ts` and its byte copy `money-service/src/stripe/held-plan.ts` (a test compares them): which plan a row holds (CARD = live status; PARTNER_COMP; PREPAID), `cardCheckoutConflictOf`, `runningTrialEndOf`, `trialEndForCheckout`. **Card checkout** (`app/api/checkout/route.ts`, `stripe-checkout.controller.ts`): ALREADY_PRO has one exception, a PRO account that is only in a running trial and holds no plan; its first charge is held to the trial end with Stripe `subscription_data.trial_end` (`createCheckoutSession` gained a last parameter `carryTrialUntil` in both copies), or charged at once when under 2 days 10 minutes remain; never a second trial.
> **Bank transfer:** `availability.ts` is closed while a live card or a partner comp plan runs; `review.ts` refuses approval for a partner plan (`PARTNER_PLAN_ACTIVE`, 409). **Customer notice (new):** when the approved payment starts after days still left on an earlier transfer plan, code plan or trial, `approveTransfer` returns `carriedDays`, adds `carriedDays` and `endsAt` to the `TIER_UPGRADED` outbox payload, and writes an English in-app notice ("Days carried over: N. Your PRO now runs until DD/MM/YYYY HH:mm UTC"); operation-service prints a localized paragraph in the confirmation e-mail (`subscription.carried`, 20 locales in both byte-copied catalogs, `carry` option of `buildSubscriptionConfirmationEmail`) with the days and the end date in the reader's own zone and date format.
> **Stripe webhook, both stacks** (`webhook-handlers.ts`, `stripe-webhook.service.ts`): a paid checkout on an account that holds another live plan is parked: the account is left as it was, the NEW subscription is cancelled, a HIGH alert and an in-app notice are written (`lib/stripe/duplicate-card-payment.ts`; money-service has the same method and a narrow `FraudAlert` subset in its `schema.prisma`). Evidence: `tsc --noEmit` clean in the monolith, money-service and operation-service; eslint clean on the changed monolith files; root jest on billing, transfer, stripe, email, reseller, dlocal, api and integration: 227 suites, 5513 tests passed; money-service: 92 suites, 1714 tests; operation-service: 82 suites, 1379 tests.
> **Unconfirmed / found:** nothing ran against live Stripe; the two-day `trial_end` minimum for Checkout is from Stripe's testing docs. A Checkout session stays payable for 24 hours, so the webhook guard is the backstop and sessions were not shortened. "Partner (Affiliate)" was read as the reseller partner's complimentary plan (`RESELLER_COMP`); no code path grants PRO to an affiliate. The confirmation e-mail used to print "7-Day Free Trial: your card will not be charged" on a bank-transfer payment; it is now left out for `provider: BANK_TRANSFER` only. A card customer who gets no trial (a returning one) still sees that line: found, not changed. A code redeemed on a code plan already shows its new end date but not "days carried over": not changed. dLocal create still checks only `tier=PRO` with an ACTIVE row (retired when `PRICING_V2_ENABLED`). The FraudAlert from money-service was not viewed on the admin fraud page; the e-mail was not rendered in a mail client. Not run: full `test:ci`, build, repo-wide lint.

<!-- session 2026-12-21 pro-countdown-push -->

> **PRO countdown, Phase 3: push (2026-12-21): built and verified; committed on branch `feat/pro-countdown-meter` (Plan 5); not pushed, not merged. All three phases (Plans 1 to 5) are now built; none is open to users.**
> **Needs from Davin (whole feature):** (1) merge **Plan 1 first and deploy money-service** (the hourly plan check the meter's "PRO stays on until about HH:MM" line assumes), deploy **operation-service** (Plan 5 adds the emitter; either order with the monolith is safe), then the monolith; the Executor never deploys; (2) before opening the meter: run `e2e/tests/pro-countdown.spec.ts` and the manual checks (Phase 1: 10 points, in the rotated 2026-12-21 `pro-countdown-meter` entry of `history/2026-12-sessions.md`; Phase 2: see the entry below; Phase 3: the two-tab check below) with a seeded dev user; (3) confirm **Agreement clause 8.2** for showing the last four characters of a redeemed code to its owner; (4) the 18 translations (14 keys) are drafts; (5) done 2026-12-21 on Davin's word: the other 402 untracked stale compiled `*.js`/`*.js.map` files under `money-service/src` were deleted (each had a source sibling, none tracked or referenced); the money-service suite is green without `--moduleFileExtensions` (92 suites, 1690 tests) and `tsc` is clean; (6) local `main` was 7 commits behind `origin/main` and the Phase 1 test merge was clean: re-check before merging (all 20 dictionaries changed there). Davin confirmed on 2026-12-21 that `OUTBOX_PUBLISHER_ENABLED=true` on the money-service Railway service.
> **Changed & verified:** operation-service: `src/realtime/pro-time-signal.ts` (channel `pro-time:changed`, event `pro_time_changed`, publish and parse), `realtime.gateway.ts` (a second `subscribe` and `deliverProTimeChanged`; handshake, auth, rooms and the alerts path untouched), `outbox-consumer.service.ts` (a no-data signal for `RESELLER_CODE_REDEEMED` and `TIER_DOWNGRADED`, before any payload check, claim or e-mail work, not awaited, failures only logged); all three diffs are insertions only and every existing test passes unedited. Monolith: `hooks/use-realtime-socket.ts` (optional `onProTimeChanged`), `components/usage/pro-time-push-bridge.tsx` (renders nothing, mounted only with `push`), `wake()` in `use-pro-countdown.ts`, `push` prop in `pro-plan-countdown.tsx`, `isProCountdownPushEnabled` (`PRO_COUNTDOWN_PUSH_ENABLED`, off only when exactly `false`) in `read.ts`, the page passes it. Totals: operation-service 82 suites passed + 1 skipped, 1369 tests passed + 8 skipped (baseline 81 and 1347), `tsc` 0; monolith `test:ci` 870 suites passed, 1 failed (the pre-existing `__tests__/lib/reseller/application-flow.test.ts`), 3 skipped; 26866 tests passed, 19 failed, 67 skipped; `tsc` 0, eslint 0, Prettier clean, `npm run build` exit 0.
> **Rulings:** a burst of signals when the 5 s gap allows makes one call now and at most one follow-up (not exactly one): a signal that lands during a call cannot know the call already saw the new state; a burst inside the gap makes exactly one call at its end.
> **Manual check (Davin, dev environment, operation-service deployed, seeded dev user on a code plan):** (1) open `/usage` in tab A, redeem a code in tab B: the chip and the new history row appear in about 3 to 10 s; (2) set `PRO_COUNTDOWN_PUSH_ENABLED=false` and reload: the chip takes up to 30 s and no socket is opened (Network panel); (3) stop operation-service: polling takes over with no error shown; (4) a card, bank-transfer, partner, trial and FREE user: no token request, no socket; (5) let a code plan run out and the hourly check withdraw it: the page drops the meter within seconds of the job.
> **Unconfirmed / found:** nothing was run against a live Redis, a live gateway or a signed-in browser (the gateway end-to-end test uses an in-memory Redis double). The push cannot be faster than money-service's 5-second outbox poll.
