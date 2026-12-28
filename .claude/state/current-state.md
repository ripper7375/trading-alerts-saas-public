---
type: Concept/AgentState
status: active
updated_at: 2026-12-28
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
  (`98543acd7af9`) approved by the Advisor, deployment not yet confirmed. Terminal switch and export-check tools are on `main`
  (PR 691, 2026-12-26), not reviewed line by line and not run on the VPS from that copy.
- **Security & CI (2026-10-23..11-21):** remediation WS-1..WS-17 built (code and its migrations are on Production);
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
  from 546 MB to 179 MB; Manage Subscription S1–S4 & DB Wave 2 (Units R, U, P-operation, F4) built. 2026-12-27:
  the deployed pages function went from 42.5 to 31.0 MB and `bundle-budget.json` caps it (PRs 696, 702, 704, 706).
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
- **PRO countdown meter on `/usage` (2026-12-21):** all three phases are merged
  ([PR #622](https://github.com/ripper7375/trading-alerts-saas-public/pull/622)); its switches default on, and the
  checks before opening it to users are in [waiting-on](./waiting-on.md).
- **Chart drawing and sharing (2026-12-25):** mouse drawing and saving the picture are on `main`
  ([PR #662](https://github.com/ripper7375/trading-alerts-saas-public/pull/662)), as are editing a drawing's style and the
  FREE lock ([PR #665](https://github.com/ripper7375/trading-alerts-saas-public/pull/665)) and sharing a chart picture
  ([PR #664](https://github.com/ripper7375/trading-alerts-saas-public/pull/664)); line alerts on a drawing sit behind
  `NEXT_PUBLIC_LINE_ALERTS_ENABLED`, which is off.
- **User ban (2026-12-27):** UB-1 to UB-3, the partner money holds and the suspended page are merged; next is
  UB-3d. Design and orders are private (gitignored folder `davintrade-user-ban/`).
- **Reseller public page (2026-12-27):** `/reseller` follows the current workflow
  ([PR #695](https://github.com/ripper7375/trading-alerts-saas-public/pull/695)).
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-12-28 typescript-side-by-side -->

> **TypeScript 7.1 runs the root type-check, tools keep the 6.0 API (2026-12-28, step 3 of the upgrade), branch
> `chore/ts-upgrade-step3`.**
> **Needs from Davin:** commit and pull request for the branch; a merge goes through merge-preflight.
> **Changed & verified:** root `package.json` has `typescript` = `npm:@typescript/typescript6@6.0.2` and
> `@typescript/native` = `npm:typescript@7.1.2`, plus the lockfile. `tsc` is 7.1.2, `tsc6` and
> `require('typescript')` are 6.0.3. Against a fresh 6.0 baseline on `109fee66`: the same 1,592 project files,
> type-check 0 errors (37 s to 4 s) and a planted error is caught; lint and build pass; 30,270 tests pass, 124 skipped
> (three shards, `TZ=UTC`, no coverage). Steps 1 and 2 (PRs #608, #609) were merged on 2026-12-19.
> **Unconfirmed / found:** `next build` still type-checks with 6.0, because Next picks `tsc6` from the
> `typescript` package. The three services stay on `~6.0.3`. A full move to 7.1 waits for typescript-eslint,
> ts-jest, Nest CLI, ts-node, openapi-typescript and the tests that import `typescript`. CI has not run on the branch.

<!-- session 2026-12-27 user-ban-actions-and-payout-hold -->

> **User ban: the admin console bans and unbans (partner accounts too), money of partners that are not active is held,
> and a banned account is shown a suspended page; all merged and deployed (2026-12-27).**
> **Needs from Davin:** see [waiting-on](./waiting-on.md).
> **Changed & verified:** PRs #697 (`b802df61`, payout hold; a read-only count on Production returned no rows first),
> #703 (`2129223e`, a cancelled Wise batch releases its commissions; Davin applied
> `20261227010000_disbursement_release_commission` before the merge), #700 (`1ee66de2`, reseller Wise batch cancel) and
> #699 (`e581d18a`, ban actions). Every deployment succeeded and no error was logged. Davin banned and unbanned one test
> FREE account: sign-in refused, then accepted; no gate warning on the case page while banned, so web and services use
> the same Redis; both events were delivered.
> **Unconfirmed / found:** no ban e-mail is sent until UB-4. Terminate was not tried; the payout hold has held no one
> yet. `npx prisma` fails in some worktrees ("Cannot find module"): run `node node_modules/prisma/build/index.js`.
> **Later the same day:** PRs 709 (`a20fa153`, affiliate accounts can be banned), 710 (`0bc28246`, reseller money is
> held), 712 (`e14b5ba3`, reseller accounts can be banned) and 714 (`5eb6b1d2`, `/account-suspended` page, also reached
> by a ban while the app is open) were merged and deployed. Davin then tried a ban against the new page on Production
> and reported that it works. No partner has been banned.
