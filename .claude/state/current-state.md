---
type: Concept/AgentState
status: active
updated_at: 2026-12-09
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

<!-- session 2026-12-09 phase1-app-changes-plan -->

> **Phase 1 app changes (2026-12-09), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): the Phase 0 plan
> (pricing, payment and notification changes) is APPROVED by Davin; nothing is built. The affiliate program is to be
> hidden for Phase 1. Private plan, gitignored: `davintrade-ads-strategy/plans/` (dated 2026-12-09).**
> **Needs from Davin:** land the uncommitted `TA-*` work first (same files); a LINE Developers channel; accountant and
> lawyer advice before any real transfer payment.
> **WP-0 (landing the `TA-*` work):** pull request 563 is open, branch `feat/terminal-ads-preview-tracking-trial-guard`, six commits, full local checks green,
> CI running; not merged. The company name and address in the footer and `/privacy` were left out on purpose (uncommitted local change) until the company exists.
> **WP-AF (affiliate neutral at 0%):** branch `feat/affiliate-neutral-at-zero`, stacked on that pull request. The SystemConfig discount and commission are a ceiling on
> every code (both stacks); public pages stop advertising the program while both are 0 (it still works by link). Davin sets the two rates himself; until then nothing changes.
> **Changed:** private-folder entries in `.gitignore`; no schema or setting.
> **Unconfirmed:** the live Stripe subscription count (read blocked by the permission check) and per-key price rows.

<!-- session 2026-12-08 ta-p12-pre-ads-ui-polish -->

> **Ad-hoc order TA-P12 + End-modal 45s tweak (2026-12-08), branch `docs/waiting-on-node-dec-2026-release` (`ef8ada86`): Arabic navbar spacing (`marketing-navbar.tsx:55,85,183` `gap-3`/`gap-6`), fake `3` alerts badge removal (`chat-sidebar.tsx:95,165,295`), and `PREVIEW_REDIRECT_SECONDS = 45` (`lib/ads/preview-clock.ts:23`) are BUILT & REVIEWED_PASS locally, uncommitted. Report: `TA-P12-report.md`.**
> **Verified:** `TA-P12` `6` suites / `129` tests, then after 45s tweak `17` suites / `537` tests (`__tests__/lib/ads/` + `__tests__/components/ads/`), `eslint` 0, `tsc` 0, `npm run build` 0 (`next-env.d.ts` clean), `check-operating-docs.mjs` PASS (53 files); `localhost:3000` stopped cleanly.
> **Position at EOD:** All planned local ad-preview & Q3 code work (`TA-P1..P5`, `P7..P12`, `T1..T5`, `L1`, `X1`) is `REVIEWED_PASS` uncommitted; next gates are Gate A #3 (native/counsel review), US LLC + Stripe US (`X2`) + Meta `DavinTrade LLC` portfolio, and staged commit/PR/deploy (`operation-service`, `money-service`, `.app` before `.com`).
