---
type: Concept/AgentState
status: active
updated_at: 2026-12-16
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
- **Session hardening (2026-12-15..16):** WS-12b, WS-20 (second step for OAuth sign-ins) and WS-21 (server-side sign-in alerts,
  "session ended" notice), WS-22 (two-device limit) and WS-8b (limit on wrong two-factor codes per account) are deployed and
  verified. WS-23 (the support-chat socket ends with the session) is pushed (`81641cfc`); its server cap waits for the chat VPS.
  WS-18 Stage 1 (nonce CSP, Report-Only) is committed (`6ab9b88c`), not pushed.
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

<!-- session 2026-12-16 ws-18-csp-report-only -->

> **Nonce CSP, Report-Only, WS-18 Stage 1 (2026-12-16), on `main`; committed (`6ab9b88c`), NOT pushed or deployed.**
> **Needs from Davin:** the push; then, on the deployment, the DevTools console check of the signed-out and signed-in pages (list in the
> handoff, gitignored security folder). Stage 2 (enforce) is not approved.
> **Changed & verified:** `proxy.ts`, `app/layout.tsx`, new `lib/security/csp.ts`: non-API responses also carry
> `Content-Security-Policy-Report-Only` with a per-request nonce; the enforced policy in `next.config.js` is unchanged, so nothing is blocked.
> No migration, variable, dependency or text change. `test:ci` 25102 (25035 passed, 67 skipped); `tsc` and lint exit 0; 25 of 25 mutants
> killed; local `next build` + headless Chrome: every script tag carries the nonce, 0 violations on 13 public pages.
> **Unconfirmed / found:** signed-in pages, Firefox, Safari, `next dev` and Vercel not run. Stage 2 must keep a static CSP for `/api/**` and
> static image files, which never get the nonce policy. React error #418 on seven public pages in a local build, with and without this
> change; production not checked (waiting-on.md).

<!-- session 2026-12-16 ws-23-chat-socket-session-end -->

> **Support chat ends with the session, WS-23 (2026-12-16), on `main`; committed (`bff94805`), NOT pushed or deployed.**
> **Needs from Davin:** the push; then check the Vercel deploy. The 15-minute server cap needs the paused chat VPS restored from its snapshot and
> the chat stack rebuilt; the smoke test is in the handoff (gitignored security folder).
> **Changed & verified:** the browser closes the chat socket on every sign-out path, on a session end or account switch and on an `/api/` `401`
> (the refresh probe's no-op answer is ignored), and re-opens it only when the user opens the chat or sends; the chat server closes an
> authenticated socket after 15 minutes. No migration, variable, dependency or text change. `test:ci` 25049 (24982 passed, 67 skipped); `tsc`,
> lint, chat server typecheck and build exit 0; 58 of 58 mutants killed; local round trip with a real Socket.IO server 10 of 10.
> **Unconfirmed / found:** the app was not run in a browser and nothing ran on a VPS; a reconnect after a dropped network more than 5 minutes
> after connecting replays the expired token (backlog in waiting-on.md); Davin accepted Deviations 0 to 11.
