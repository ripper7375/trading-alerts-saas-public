---
type: Concept/AgentState
status: active
updated_at: 2026-11-30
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
- **Chart Zoom (2026-11-30):** the UI is merged ([PR #556](https://github.com/ripper7375/trading-alerts-saas-public/pull/556),
  `43a2caa1`; switched off in Production); the `H1`/`H4` backend is built and waits at Gate G-A.
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-11-30 zoom-h1h4-phase-a -->

> **Ad-hoc session (2026-11-30), branch `feat/zoom-h1-h4-candles` (worktree `.claude/worktrees/zoom-h1h4`, base
> `43a2caa1`): ZOOM-H1H4 Phase A is built and verified; [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557)
> is open and Gate G-A waits for Davin; details in section 12 of the
> [handoff](../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md).**
> **Needs from Davin:** accept Gate G-A (the PR is not to be merged yet); for Phase B, sign in on the Preview with
> existing PRO and FREE accounts, knowing the Preview uses the Production database and each sign-in writes a session
> row there.
> **Changed & verified:** the OHLCV route builds `H1`/`H4` from stored `M15` rows; each zoom profile asks its own bar
> counts. `tsc` and lint pass, `test:ci` 655 suites / 21,866 tests passed, build 170 MB, `/dev/workspace` checked on
> the three profiles, one fresh-context review (no Critical or Important finding).
> **Unconfirmed / found:** no signed-in page, real database rows, Preview or forming candle seen; four Minor review
> items deferred. This machine's `ignore-scripts=true` skips `postinstall`; the worktree is sparse without
> `seed-code/`.

<!-- session 2026-11-30 zoom-bird-eye-view-ui -->

> **Ad-hoc session (2026-11-30), branch `feat/zoom-bird-eye-view-ui` (worktree `.claude/worktrees/zoom-ui`, base
> `7520db6c`; committed and pushed on Davin's OK, no pull request yet): UI of the chart ZOOM profiles `M15 - M5`, `H1 - M15` and `H4 - H1`; details in
> the [handoff](../../docs/handoffs/2026-11-30-zoom-bird-eye-view-ui.md).**
> **Needs from Davin:** look at the Vercel preview (the Zoom menu needs `CHART_ZOOM_ENABLED=true` there), then
> open and merge the pull request; the plan's `Q1` (`H4` boundary) and `Q5` (depth) before the backend; a native
> read of the new translations.
> **Changed & verified:** sidebar Zoom submenu, view-only toolbar, `(View-Only)` pane labels, the profile
> remembered per browser, `CHART_ZOOM_ENABLED` (set nowhere), sample candles on `/dev/workspace`, 19
> dictionaries; the FREE watermark checked on all three profiles. `tsc`, ESLint and Prettier clean; `test:ci` 651
> suites passed, 6 skipped, 2 failed only for the worktree's missing `node_modules` (73/73 in the main checkout);
> related suites on their own 30 / 560. Browser: PRO, FREE, `en-US`, `th`, `ar`, reload.
> **Unconfirmed / found:** build not run; signed-in pages not opened; the server serves no `H1`/`H4` yet;
> Padlock TF cannot cover the zoomed-out span until each profile passes its own bar counts.
> **Follow-up:** Davin missed real candles, the M5 Overlay and the high-impact news row in the preview. The
> branch changes no data read; `/dev/workspace` now has sample channel, news and containment data and a
> stand-in session, so all draw there. Full Jest in the worktree: 654 suites passed, 6 skipped, 0 failed.
> Unconfirmed: two production screenshots hours apart show the same last candle (the feed may be stale).
