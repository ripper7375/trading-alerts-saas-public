---
type: Concept/AgentState
status: active
updated_at: 2026-12-17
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
- **CI fix pending approval (2026-12-17):** the `operation-service` check failed on `users.password-budget.e2e.spec.ts` (a test
  defect from `881b5204`). Fix is on `fix/operation-service-password-budget-e2e`, verified locally, not committed; see
  [waiting-on.md](./waiting-on.md) §Security, CI & Governance.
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

<!-- session 2026-12-17 password-budget-e2e-ci-fix -->

> **CI fix: `users.password-budget.e2e.spec.ts` (2026-12-17): fix on branch `fix/operation-service-password-budget-e2e` (cut from `main` at
> `56b3e338`), NOT committed, pushed or opened as a PR. Stopped at the order's gate (e.1).**
> **Needs from Davin:** approval to commit the spec and these state files, push the branch and open the PR to `main`; after that the
> `NestJS Services CI / operation-service` check on the PR must be read and reported green. PR #606 and `feat/reseller-architecture` were not touched.
> **Changed & verified:** only `operation-service/src/users/users.password-budget.e2e.spec.ts` (a test defect; no production code).
> The file now binds the HTTP server once (`await app.listen(0)` in `beforeAll`), so `supertest` no longer starts and closes its own
> listener when the first request of the 8-way burst finishes. Requests are tracked and awaited in `afterEach`, so none crosses into the
> next test. The burst test uses `Promise.allSettled`, asserts 0 rejected, 5 x 401, 3 x 429 and 5 `bcrypt.compare` calls. `afterAll`
> runs `closeAllConnections?.()` then `app.close()`. Evidence from `operation-service`: the spec passed 10 of 10 runs (14 tests each,
> `--detectOpenHandles`, no warnings); `npm test -- --ci` passed twice (1339 tests, 1331 passed, 8 skipped); `prisma:generate`, the
> `packages/types` build, `tsc --noEmit` and `npm run build` exit 0; prettier check passes. operation-service ESLint is N/A (no config, no
> `lint` script; the root config ignores it).
> **Unconfirmed / found:** the race did NOT reproduce on this machine (Windows, Node v24.22.3, 12 logical CPUs) before the fix: the spec
> passed alone, under `--runInBand` and in the multi-worker run. The diagnosis (supertest 7.2.2 `lib/test.js` 61-63 and 141-154) is from reading code; CI
> proof is the PR check. One local `npm test -- --ci` run before the fix failed in two unrelated suites (`correlation-id.middleware.e2e`:
> "Jest worker ran out of memory"; `two-factor.service.spec`: libcrypto malloc failure in `scryptSync`), a local memory-pressure effect with 11
> workers; both later full runs were green. No product defect was found in `users.service.ts` or `two-factor-token.util.ts`.

<!-- session 2026-12-17 verify-2fa-recovery -->

> **`/verify-2fa` recovery screens (2026-12-17, Milestone 2 of 2): pushed (`1bcc3acb`, `bfe83d4b`, `11ec21ac`), deployed and
> verified live on Production by Davin the same day.**
> **Needs from Davin:** nothing; the live check is closed in [resolved-waiting-on.md](./history/resolved-waiting-on.md).
> **Changed & verified:** both stacks answer a refused sign-in code with 429 plus `reason` (`CHALLENGE_EXPIRED`, or
> `USER_COOLDOWN` with `retryAfterSeconds` and `Retry-After`). The page counts the step's wrong codes, suggests a backup code
> from the third, replaces the form after the fifth, and shows a card for an expired step and a countdown for the cooldown. 12
> keys in all 20 dictionaries. Limits, status and `error` text unchanged. `test:ci` 25381 (25314 passed, 67 skipped);
> operation-service 1339 (1331 passed, 8 skipped); both `tsc`, lint and the operation-service build exit 0; 20 of 20 mutants
> killed; the three states seen in a local dev preview with a stubbed verify answer.
> **Deployed:** the push of `11ec21ac` built Vercel, `operation-service` and its worker; `/health` answered
> `database.status = "up"` and the worker logged `[alert-worker] running`; `railway-gateway` and `pgbouncer` were skipped.
> **Unconfirmed / found:** Davin reported the live check as passed, without detail; translations not read by native speakers;
> the monolith `next build` was not run. `AllExceptionsFilter` drops any body field it does not build itself, so new ones need their
> own handling there. Through the proxy, `Retry-After` is not forwarded (the body carries the seconds).
