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
  verified. WS-23 (the support-chat socket ends with the session) is pushed (`81641cfc`, reconnect fix `e32598b5`); its server cap waits for
  the chat VPS. WS-18 (nonce CSP): Stage 1 deployed; Stage 2, enforced (`d7569d18`, `af4ca945`), is on `origin/main`; only an
  optional signed-in/admin Production check remains. WS-19 (verified Postgres TLS) is pushed (`9ed400af`) and active in
  Production (`POSTGRES_CA_CERT`, 2026-12-16); root CA rotation watch ~2027-12-22.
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

<!-- session 2026-12-16 ws-19-postgres-tls -->

> **Verified Postgres TLS, WS-19 (2026-12-16): pushed to `origin/main` (`04c93ed7`, `f83b245b`, `9ed400af`); ACTIVE in Production.**
> **Done by Davin:** `POSTGRES_CA_CERT` set on Vercel Production (`Config`), `operation-service` and its worker (not `money-service`);
> all post-deploy checks clean (his live check). **Next:** only the root CA rotation watch (~2027-12-22,
> [waiting-on.md](./waiting-on.md)).
> **Changed & verified:** the web app's and operation-service's pools verify the database server against the pinned root once the variable
> is set, and refuse a URL with `sslmode`, `sslrootcert` or `ssl` (Davin approved the third). Unset, only one warning is new. No migration
> or dependency. `test:ci` 25288 (25221 passed, 67 skipped); operation-service 1272 (1264 passed, 8 skipped); both `tsc`, lint and both
> builds exit 0; 29 of 29 mutants caught; TLS behaviour shown on a local stand-in server and a temporary PostgreSQL 18.
> **Unconfirmed / found:** the build session did not exercise Production, Vercel or Railway; the activation above is Davin's report. Two
> test fixtures changed after the full run, so that CI's secret scan passes; the database tests were run again (174 and 28 passed).

<!-- session 2026-12-16 ws-18-csp-enforced -->

> **Nonce CSP enforced, WS-18 Stage 2 (2026-12-16), `d7569d18` and `af4ca945` pushed to `origin/main`.**
> **Optional (Davin):** on Production, a signed-in/admin sanity check: the DevTools console, and `nonce=` on every `/_next/static`
> script in `view-source` of `/pricing`.
> **Changed & verified:** pages get `Content-Security-Policy` with a per-request nonce from `proxy.ts`; `next.config.js` keeps the
> static policy only for `/api/**` and the paths the proxy matcher skips. No migration, variable, dependency or text change.
> `test:ci` 25219 (25152 passed, 67 skipped); `tsc` and lint exit 0; 27 of 27 mutants killed; local `next build` + headless Chromium:
> 0 violations on 13 public pages. Davin checked the Vercel Preview: passed, 0 app CSP errors.
> **Unconfirmed / found:** which pages and browsers the Preview check covered is not recorded; signed-in pages, Firefox and Safari were
> not checked by the Executor. Known gaps are in the gitignored security plan, §5 WS-18 Stage 2 Deviations 3 to 5. WS-23 Deviation 8
> (the chat token replayed on reconnect) is fixed in `e32598b5`, on `origin/main`; not tried against a live chat server (VPS paused).
