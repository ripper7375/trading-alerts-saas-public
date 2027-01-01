---
type: Concept/AgentState
status: active
updated_at: 2027-01-02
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
- **User ban (2027-01-02):** UB-1 to UB-6d are merged and deployed: the service and admin console, the partner money
  holds, the suspended page, appeals, e-mails, a sign-up restriction with its admin screens, and security detection in
  the web app and both APIs, which only records. Sign-up restriction and detection are switched off. Next: UB-7
  (hardening), not drafted. Design and orders are private (gitignored folder `davintrade-user-ban/`).
- **Remittance Agent (2027-01-02):** M1a, the database layer, is merged ([PR #753](https://github.com/ripper7375/trading-alerts-saas-public/pull/753)) and its
  migrations are on Production; no code reads the tables yet. Next: M1b
  ([handoff](../../docs/handoffs/2027-01-01-remittance-m1a.md)).
- **Search and AI discovery (2026-12-31):** [PR #737](https://github.com/ripper7375/trading-alerts-saas-public/pull/737)
  added `/what-is-davintrade`, `/llms.txt`, a sitemap and `robots.txt`; all four answered 200
  ([notes](../../docs/ai-search-discovery.md)).
- **Free-sample review (2026-12-30):** T2 is merged and deployed, switched off: findings for Admin, ending or
  restoring an extra free sample, consent on `/redeem`, and automatic actions behind `trial_abuse.mode`
  ([waiting-on](./waiting-on.md)).
- **Reseller public page (2026-12-28):** `/reseller` follows the current workflow
  ([PR #695](https://github.com/ripper7375/trading-alerts-saas-public/pull/695)) and has a new hero
  ([PR #717](https://github.com/ripper7375/trading-alerts-saas-public/pull/717)); `/redeem` has the site header
  ([PR #720](https://github.com/ripper7375/trading-alerts-saas-public/pull/720)).
- **Reseller problem cases (2026-12-31):** a buyer whose code does not work can appeal and an Admin decides
  ([PR #740](https://github.com/ripper7375/trading-alerts-saas-public/pull/740)); deployed, switched off with claim on redeem.
  Its public texts are deployed too ([PR #743](https://github.com/ripper7375/trading-alerts-saas-public/pull/743)); the `/privacy` paragraph shows now.
- **TypeScript (2026-12-28):** the root type-check runs 7.1 while the tools keep the 6.0 API
  ([PR #718](https://github.com/ripper7375/trading-alerts-saas-public/pull/718)); the services stay on 6.0.3.
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  Before committing `.claude/state/`, run `node scripts/agents/check-operating-docs.mjs`.

## Latest sessions (verbatim)

<!-- session 2027-01-02 ub6-complete -->

> **Security detection now covers the web app and both APIs, still switched off (2027-01-02).**
> **Needs from Davin:** unchanged: a lawyer reads the security paragraph on `/privacy`; then `user_ban.mode` may be
> set to `shadow` (records only, nothing is blocked) and one test sample checked on the Watchlist tab.
> **Changed & verified:** [PR #749](https://github.com/ripper7375/trading-alerts-saas-public/pull/749) (`bdead04cd`), [PR #750](https://github.com/ripper7375/trading-alerts-saas-public/pull/750) (`f8fadbcf5`),
> [PR #751](https://github.com/ripper7375/trading-alerts-saas-public/pull/751) (`88ec1a9e6`), [PR #752](https://github.com/ripper7375/trading-alerts-saas-public/pull/752) (`872d7847e`) and
> [PR #754](https://github.com/ripper7375/trading-alerts-saas-public/pull/754) (`9cc4ddcdd`) are merged, all 6 deployment statuses success for each.
> [PR #756](https://github.com/ripper7375/trading-alerts-saas-public/pull/756) (`b594c3dcb`) fixes `GET /alerts/line`, which answered 404. After the last two:
> `/`, `/login` and both API health checks answered 200, no Vercel runtime error in 15 minutes, and `main` CI was
> green except the held trendline migration check. Merged by other sessions: [PR #755](https://github.com/ripper7375/trading-alerts-saas-public/pull/755) (FX
> fallback accepts rates dated one day ahead) and [PR #753](https://github.com/ripper7375/trading-alerts-saas-public/pull/753) (Remittance M1a).
> **Unconfirmed / found:** detection has not run in Production; the line-alert list was not tried on the live site;
> browser JavaScript is 4.08 of 4.1 MB and `.next` 79.47 of 80 MB, so the next UI change needs room first; the
> rules not built yet moved to UB-7 (private folder).

<!-- session 2027-01-01 ub6-detection -->

> **Security detection (UB-6a, UB-6b) is in Production, switched off (2027-01-01).**
> **Needs from Davin:** a lawyer reads the security paragraph on `/privacy`, which shows now; then `user_ban.mode` may be
> set to `shadow` (records only, nothing is blocked) and one test sample checked on the Watchlist tab.
> **Changed & verified:** [PR #744](https://github.com/ripper7375/trading-alerts-saas-public/pull/744) (`47b9be1d2`) and [PR #746](https://github.com/ripper7375/trading-alerts-saas-public/pull/746) (`4a1a49d09`) are merged;
> [PR #747](https://github.com/ripper7375/trading-alerts-saas-public/pull/747) (`a913bcb02`) fixes one test that failed from 2027-01-01 because of a fixed date. All 6 deployment
> statuses are success; `/`, `/login`, `/register`, `/privacy` and `/pricing` answered 200, two signed-in APIs 401, no
> runtime error in Vercel. UB-6b was tried end to end on a local production build with PostgreSQL, Redis and the worker.
> For switch-on: `UB_KEYRING` is there by name on Vercel, `operation-service` and its worker, and the Admin kill switch
> card reads from Redis in Production.
> **Unconfirmed / found:** detection has not run in Production; the web proxy now opens its own database and Redis
> connections, also while off; browser JavaScript is 4.07 of 4.1 MB; the remaining work is listed in the private folder.
