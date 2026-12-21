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
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-12-21 pro-countdown-history -->

> **PRO countdown, Phase 2: top-up history under the meter (2026-12-21): built and verified; committed on branch `feat/pro-countdown-meter` (Plan 4); not pushed, not merged.**
> **Needs from Davin:** (1) confirm **Agreement clause 8.2** before the meter is opened: the last four characters of a redeemed code and its days are shown back to its owner (in the repo, clause 8.2 is the rule for the `reseller_*` wholesale keys, which this does not touch; the signed Agreement is not in the repo); (2) the manual check below once Phase 1 is opened to users; (3) everything listed in the Phase 1 entry still stands (merge and deploy Plan 1 first, e2e run, translation read).
> **Changed & verified:** `lib/billing/pro-countdown/top-ups.ts` (server-only read of the user's `REDEEMED` codes, reduced at once to `{ redeemedAt, dayCount, codeLast4 }`; no full code, handle or id leaves the module), `types.ts` (`TopUpRow`, `TOP_UP_ROW_KEYS`), `components/usage/top-up-history.tsx`, the page wiring in `app/usage/page.tsx` (read in the existing `Promise.all`, fail-soft, shown only for an ACTIVE snapshot, behind `PRO_COUNTDOWN_ENABLED`), a guarded `router.refresh()` in `use-pro-countdown.ts` when time is added, and 5 keys `usage.pro_time.history_*` in all 20 dictionaries (drafts). Tests added: top-ups (8), top-up component (5), hook refresh (2), page (5), key table (14 keys x 20 files). Totals and the build are in the Plan 4 close line below.
> **Rulings:** (a) the English of `history_amount` is "{amount} added", not "+{amount}": the translation scan needs a value that differs from English in all 17 languages for any key with three lowercase letters (the placeholder name counts); (b) the row field is `dayCount`, not `days`: the literal `days` in `types.ts` (imported by the page) is an untranslated dictionary key in 6 languages and tripped the scan.
> **Manual check (Davin, seeded dev user):** (1) one row per redeemed code, newest first, in the user's own time zone; (2) redeem a code in a second tab: the chip appears and, within seconds, the new row; (3) a code plan with no redeemed code shows the empty message; (4) `ar` mirrors and the code characters stay left to right; (5) a card, bank-transfer, partner and FREE user show no history.
> **Unconfirmed / found:** the 5 new translations are drafts no native reader has seen; nothing was run against a signed-in browser. Every `REVOKED` write in `money-service/src/reseller` filters `ACTIVE` or `PENDING_PAYMENT` codes, so a redeemed row never changes status.

<!-- session 2026-12-21 pro-countdown-meter -->

> **PRO plan countdown meter on `/usage`, Phase 1 (2026-12-21): committed in 4 commits on branch `feat/pro-countdown-meter` (cut from local `main` at `088a2f65`); not pushed, not merged.**
> **Needs from Davin:** (1) approve the Phase 2 (top-up history) and Phase 3 (push) plans: Plans 4 and 5 in `davintrade-pro-plan-countdown-meter/plans/` and the Phase 3 design `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-phase-3-push-design.md` (written, not built, not committed). Plan 5 needs your explicit sign-off on two operation-service files (the outbox consumer and the realtime gateway) and Plan 4 on Agreement clause 8.2 (the last four characters of a redeemed code shown to its owner);
> (2) before Phase 1 is opened to users: merge **Plan 1 first and deploy `money-service`** (the Executor never deploys), because the meter's "PRO stays on until about HH:MM"
> line assumes the new hourly `@Cron('50 * * * *')` check is live; (3) before the same moment: run `e2e/tests/pro-countdown.spec.ts` and the manual checklist below with a seeded
> **dev** user (the Executor never logs in): `E2E_PRO_COUNTDOWN=1`, `E2E_PRO_EMAIL`, `E2E_PRO_PASSWORD`; the seed is a PRO user whose Subscription has `billingProvider='RESELLER_CODE'`,
> `status='ACTIVE'`, `expiresAt = now + 40 days`, no Stripe or dLocal id; (4) decide whether to delete the other ~400 untracked stale compiled `*.js` / `*.js.map` files under
> `money-service/src` (the 34 in `src/crons` were deleted with your OK). Decisions of 2026-12-21: skip the e2e run and the translation read for now (Phase 1 is not opened to users
> meanwhile) and go straight on to Phase 2 and Phase 3. Kill switch: `PRO_COUNTDOWN_ENABLED=false`.
> **Changed & verified:** commits `1f688b30` (money-service hourly check, `resellerCodeOnly`), `a1c16b76` (`lib/billing/pro-countdown/*`, `app/api/usage/pro-countdown/route.ts`),
> `1bfb270e` (components, `/usage` page, 9 keys in all 20 dictionaries, e2e spec) and the docs commit (design doc `davintrade-pro-plan-countdown-meter/pro-plan-countdown-meter-architecture-design.md`,
> the 3 build plans, this entry). money-service suite with `--moduleFileExtensions ts js json`: 92 suites passed, 1 skipped; 1690 tests passed, 41 skipped. Monolith `npm run test:ci`:
> 867 suites passed, 1 failed, 3 skipped; 26825 tests passed, 19 failed, 67 skipped (baseline before my edits: 853 passed, 2 failed; 26672 passed, 20 failed). The one failing suite,
> `__tests__/lib/reseller/application-flow.test.ts`, fails the same way on the untouched tree and alone. `tsc --noEmit` 0 (monolith and money-service), eslint 0, Prettier clean,
> `npm run build` exit 0 with `/usage` and `/api/usage/pro-countdown` in the route list. After the commits the 27 suites of the new work (555 tests) pass again.
> **Manual checklist:** (1) digits tick and the note shows; (2) `expiresAt` = now + 48 h gives the amber "Expires soon" state, the access line and the link; (3) `expiresAt` 10 minutes ago
> (before the :50 run) gives the run-out state; (4) redeem a code in a second tab: the chip appears within 30 s; (5) light and dark; (6) phone width; (7) `ar` mirrors;
> (8) reduced motion; (9) card, bank-transfer, partner and trial PRO users show no block; (10) a FREE user's page is unchanged.
> **Unconfirmed / found:** the 17 non-English translations are drafts no native reader has seen (Davin: not a big deal). Nothing was run against a signed-in browser. The self-review
> (no subagent was asked for) found and fixed one defect after the full run (a re-sync aborted by hiding the tab counted as a failure; test RED then GREEN). Local `main` is 7 commits
> behind `origin/main` (user-ban UB-1a, reseller program page); a test merge of this branch into `origin/main` is conflict-free (`git merge-tree`), but all 20 dictionaries changed there,
> so rerun `__tests__/lib/i18n` and the page tests after merging. `lib/i18n/dictionaries` has 20 files (`ms-MY` included) while `.claude/rules/i18n-compliance.md` still says 19: the
> rule text is out of date, not the code. The checkout also holds changes this session did not make (Stack C docs, `.claude/state/waiting-on.md`, `next-env.d.ts` quote style): left alone.
