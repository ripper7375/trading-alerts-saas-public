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
  **24.22.3** (dev PCs upgraded; Brotli guard `e6fd6494` live; launch-day 415 watch open). `operation-service`,
  its worker and `railway-gateway` run it from Dockerfiles since 2026-11-29 ([PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550),
  [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552)); `money-service` open.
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
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-11-30 money-service-dockerfile-draft -->

> **Ad-hoc session (2026-11-30), branch `chore/money-service-dockerfile-node-24` (local, **not pushed**):
> `railway-gateway` closed out after [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552)
> (`7fbac9d0`), and the `money-service` Dockerfile drafted and checked locally; details in the
> [handoff](../../docs/handoffs/2026-11-29-money-service-dockerfile-pr.md).**
> **Needs from Davin:** sign-off before any push of the `money-service` change (payments); the pull request needs
> `security-override`; confirm automatic deploys are off before a merge; before a deploy, the runbook gates,
> including the draining seconds (Railway default `0`); watch the gateway's first closed-bar cycle.
> **Changed & verified:** `main` fast-forwarded to `7fbac9d0`, unrelated files unchanged; old worktree and branch
> removed. Railway read: gateway `bbad6192` SUCCESS, pinned images, healthcheck succeeded. Local: security tests
> 616 passed; `money-service` type check and build passed, 82 suites / 1312 tests; image steps replayed and
> smoke-tested (`/health` healthy, clean stop); `.env` excluded from the build context.
> **Unconfirmed / found:** no Docker here, so the image is proven only by CI after a push; `/health` reports the
> database only; nothing was deployed.

<!-- session 2026-11-29 operation-service-dockerfile-closeout -->

> **Ad-hoc session (2026-11-29), `main` `c86e8091` ([PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550), merged 15:22Z): `operation-service` and its worker run
> from `operation-service/Dockerfile` (Node 24.22.3) in production; pilot closed out; details in the
> [handoff](../../docs/handoffs/2026-11-29-operation-service-dockerfile-pr.md).**
> **Needs from Davin:** merge the docs-only pull request that carries these files (a merge rebuilds the Vercel
> monolith); realign computer 1; next the `railway-gateway` Dockerfile, then `money-service`, both before the
> 2027-01-01 config cutoff.
> **Changed & verified:** `main` fast-forwarded `f0bf6c70` -> `c86e8091` with no working file rewritten; pilot
> worktree and local branch removed. Railway read: `757879a3` SUCCESS, pinned base image, healthcheck succeeded,
> `/health` 200 database up; worker `6fa87ed6` SUCCESS, pinned image, `[alert-worker] running`, account deletion
> worker enabled; `railway-gateway` skipped, no `money-service` deploy; PR checks 36 passed. Davin reports that the
> live sign-in on production passed. Docs: deploy runbook, infrastructure, waiting-on.
> **Unconfirmed / found:** the dashboard builder still says Railpack (the file overrides it until the cutoff); the
> worker entry in the security inventory waits for the gateway PR.
