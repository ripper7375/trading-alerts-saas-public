---
type: Concept/AgentState
status: active
updated_at: 2026-12-02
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

<!-- session 2026-12-01 zoom-h1h4-gate-g-c -->

> **Ad-hoc session (2026-12-01), branch `docs/zoom-h1-h4-phase-b-c` (from `cbee4ab6`): ZOOM-H1H4 Gate G-C is PASSED
> and the Phase B and C records go to `main` by a documentation-only pull request. Phase D is BLOCKED by `D7`. Details
> in section 12 of the [handoff](../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** approve the merge of that pull request. Phase D needs all of: the Thai Windows VPS collector
> resumed, SQL 3 showing a live `M15` bar opened less than 30 minutes before, and your explicit yes.
> **Changed & verified:** documents only (handoff and `.claude/state/`); no product code, Vercel, database or dashboard
> change. Davin, signed in on `www.davintrade.app`: no Zoom menu, `M15 - M5` as before. `origin/main` was still
> `cbee4ab6` after a fetch.
> **Unconfirmed / found:** the Executor saw no signed-in Production page or candle answer; Production candle freshness
> was not measured (SQL 3 not run).

<!-- session 2026-12-01 zoom-h1h4-phase-c -->

> **Ad-hoc session (2026-12-01), ZOOM-H1H4 Phase C: [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557) is merged to `main`
> (`cbee4ab6`) and Production is verified signed out; Gate G-C waits for Davin. Details in section 12 of the
> [handoff](../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** check Production signed in (no Zoom menu, `M15 - M5` as before) and accept Gate G-C; say how
> the Phase B and C documents get committed (still uncommitted in the worktree). Phase D needs live candles (`D7`)
> and its own yes.
> **Changed & verified:** the merge, then documents. `main` checks: 26 success, 1 expected failure (migration
> `20261114000000` is not on Production; left so). Vercel `dpl_3MWPiM9TmM8WfNaHE1FyPza93tfd` Ready; signed out `/`
> 200, `/free` and `/terminal` 307, `H1` candles 401, `/dev/workspace` 404; `CHART_ZOOM_ENABLED` set for Preview
> only; no error log line on the new deployment.
> **Unconfirmed / found:** no signed-in Production page or candle answer; GitHub rejected the short SHA in the
> merge command, so the full SHA of the same commit was used; no Railway service redeployed.
