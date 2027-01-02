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
- **Remittance Agent (2027-01-02):** merged: M1a to M4a (M4a: [PR 767](https://github.com/ripper7375/trading-alerts-saas-public/pull/767)).
  M4b (`/pay/local`, payment proofs) is in PR review ([handoff](../../docs/handoffs/remittance-m4b.md)).
  Nothing sells a pass: the program is off. Next: M4c.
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

<!-- session 2027-01-02 remittance-m4b -->

> **Remittance M4b is in PR review, not merged (2027-01-02), branch `claude/remittance-m4b`.**
> **Needs from Davin:** sign off the merge (web app and `money-service` deploy; no migration, no grant). All 12
> choices approved 2027-01-02; the setup before the program is switched on is in
> [waiting-on.md](./waiting-on.md). M3 (PR 765) and M4a (PR 767) are merged.
> **Changed & verified:** `/pay/local`, upload intents, proof inspection, signed ticket, `proof-attached`, THB in
> whole baht, billing label, CSP and path rules. Root Jest 32,806 passed, `money-service` 2,074, PostgreSQL 18
> specs 33/33, both type checks and builds. Handoff: `docs/handoffs/remittance-m4b.md`.
> **Unconfirmed / found:** nothing deployed, no real R2 or CORS; the signed-in payment panel was not tried in a
> browser; browser JavaScript is 4.07 of 4.1 MB (D-1 allows 4.5); open PR 770 edits `route-classes.ts` too.

<!-- session 2027-01-02 remittance-m4a -->

> **Remittance M4a is in PR review, not merged (2027-01-02), branch `claude/remittance-m4a`.**
> **Needs from Davin:** sign off the merge of [PR 767](https://github.com/ripper7375/trading-alerts-saas-public/pull/767)
> (`money-service` and the web app deploy). All 14 choices approved 2027-01-02. After the merge, with the program
> still off, the order expiry job runs every minute and the ledger reconciliation at 03:20 UTC (it pauses an agent
> whose wallet differs from the ledger).
> **Changed & verified:** assignment queue, order create and read, agent availability, queue and wallet, public
> country list, ending unpaid orders (time limit, card checkout in both stacks, account deletion). Root Jest 32,577
> passed, `money-service` 2,042, both type checks and builds; PostgreSQL 18: M4a concurrency 17/17, M3 money paths
> 10/10. Handoff: `docs/handoffs/remittance-m4a.md`.
> **Unconfirmed / found:** nothing deployed, no real Redis or Stripe delivery; no admin alert when under two agents
> can take orders; M4c activation must build the end date from `currentExpiryOf`, or reseller days are lost.
