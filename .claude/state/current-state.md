---
type: Concept/AgentState
status: active
updated_at: 2026-12-25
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
- **Chart drawing (2026-12-25):** mouse drawing and saving the picture are in a PR, not merged; no screen can
  attach a line alert yet.
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-12-25 chart-image-and-drawing -->

> **Terminal chart (2026-12-25): saving the picture and mouse drawing fixed, on `fix/chart-image-export`, in a PR against `main`, not merged.**
> **Needs from Davin:** merge it (this deploys); then start the two proposed sessions one at a time (line alerts; toolbar text/colour editing and a FREE lock). Line alerts also still need the `prices:*` choice (3A/3B/3C).
> **Changed & verified:** right-click saves the whole chart (drawings, overlays, labels), also over blank space; PRO draws all six tools with the mouse, also in blank space, where slots count XAUUSD trading time (`marketTime.ts`); only one drawing is selected across the two charts, so the trash button cannot erase a second one; FREE still cannot draw. Root Jest 937 suites / 29056 passed and `next build` passed before the fast-forward to `adf8c864`; after it types, lint and 441 chart tests passed. Browser: `/dev/workspace`, sample data.
> **Unconfirmed / found:** no save to a real database, no touch device, the native Save dialog was not completed; holidays are not in the market calendar; across a closure a sloped line's alert price (clock time) differs from the drawn line; a text mark always reads "Text".

<!-- session 2026-12-23 reseller-view-bonus-m4 -->

> **Reseller View Bonus v2, Milestone 4 (2026-12-23): monthly Wise payout batches and reseller Wise recipients, behind `RESELLER_WISE_PAYOUT_ENABLED` (off), on `feat/reseller-view-bonus-m4`, in a draft PR against `main`, not merged.**
> **Needs from Davin:** sign off the `money-service` change before the merge; close Pre-M4. **Done:** he applied the two `2026122203/04` migrations to `<PROD_DB>`. **Decided:** keep the bounce hold and the sweep bound; the notice wording waits for M0 / polish.
> **Changed & verified:** types (both apps), lint, audit, operating docs 0; root Jest 905 suites / 28100 passed plus 4 new screen tests; money-service 93 suites / 1785 passed; PG 18 specs 53 (as `money_svc`) + 44 passed.
> **Unconfirmed / found:** nothing ran against real Wise; no screen was viewed in a browser; `next build` not run; translations are drafts. Details: [handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m4.md).
