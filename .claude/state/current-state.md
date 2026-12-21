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

<!-- session 2026-12-21 pro-countdown-meter -->

> **PRO plan countdown meter on `/usage`, Phase 1 (2026-12-21): committed in 4 commits on branch `feat/pro-countdown-meter` (cut from local `main` at `088a2f65`); not pushed, not merged.**
> **Needs from Davin:** (1) approve the Phase 2 (top-up history) and Phase 3 (push) plans, which are written next in `davintrade-pro-plan-countdown-meter/plans/`;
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

<!-- session 2026-12-17 password-budget-e2e-ci-fix -->

> **CI fix: `users.password-budget.e2e.spec.ts` (2026-12-17): committed `740fb99c`, merged as [PR #607](https://github.com/ripper7375/trading-alerts-saas-public/pull/607)
> (`2edb03d6` on `main`); the `NestJS Services CI / operation-service` job passed on the PR (run 50044183523).**
> **Needs from Davin:** nothing. Computer 1 can realign to `origin/main` and update PR #606 from it. PR #606 and `feat/reseller-architecture` were not touched.
> **Changed & verified:** only `operation-service/src/users/users.password-budget.e2e.spec.ts` (a test defect; no production code).
> The file binds the HTTP server once (`await app.listen(0)` in `beforeAll`), so `supertest` no longer starts and closes its own
> listener when the first request of the 8-way burst finishes. Requests are tracked and awaited in `afterEach`. The burst test uses
> `Promise.allSettled` and asserts 0 rejected, 5 x 401, 3 x 429 and 5 `bcrypt.compare` calls. `afterAll` runs `closeAllConnections?.()`
> then `app.close()`. Before the push: the spec passed 10 of 10 runs (`--detectOpenHandles`, no warnings); `npm test -- --ci` passed
> twice. On `main` after the merge: `prisma:generate`, the `packages/types` build, `tsc --noEmit` and `npm run build` exit 0; `npm test -- --ci`
> 1339 (1331 passed, 8 skipped). operation-service ESLint is N/A (no config, no `lint` script).
> **Unconfirmed / found:** the race did NOT reproduce on this machine (Windows, Node v24.22.3, 12 logical CPUs) before the fix; the diagnosis
> (supertest 7.2.2 `lib/test.js` 61-63 and 141-154) is from reading code, and the green CI run is the only proof. One local pre-fix
> `npm test -- --ci` run failed in two unrelated suites (`correlation-id.middleware.e2e`: worker out of memory; `two-factor.service.spec`:
> libcrypto malloc failure), a local memory-pressure effect with 11 workers; later full runs were green. No product defect was found in
> `users.service.ts` or `two-factor-token.util.ts`. The remote branch was deleted by GitHub on merge; the local branch was removed.
