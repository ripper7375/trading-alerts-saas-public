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
  "session ended" notice) are deployed and verified. WS-22 (two-device limit) is pushed and awaits its deploy check and smoke test.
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

<!-- session 2026-12-16 ws-22-two-device-limit -->

> **Two-device limit WS-22 (2026-12-16), on `main`; committed (`80d36a89` operation-service, `200c652b` monolith) and pushed with this entry; money-service untouched.**
> **Needs from Davin:** after Vercel, operation-service and its worker are deployed and checked, the smoke test (order, deviations and handoff are in the
> gitignored security folder): sign in on A, then B; wait 6 minutes, use A, sign in on C: B is signed out, sees the notice and the mail names it.
> Decide later: the mail heading for a known device, English words in the device name, an iPhone named as macOS, and an old entry of the same browser counting
> against the limit.
> **Changed & verified:** every account stays signed in on at most two devices; a new sign-in signs out the least recently used one; a sign-in whose device
> cannot be recorded or limited is refused, in both stacks. No migration, variable or dependency. `test:ci` 24945 (24878 passed, 67 skipped),
> operation-service 1229 (1221 passed, 8 skipped); `tsc`, lint, build exit 0; 102 of 102 mutants killed; concurrent sign-ins on a local scratch
> PostgreSQL left two devices and no deadlock.
> **Unconfirmed / found:** not checked on a deployment, in a browser or through PgBouncer; many simultaneous sign-ins of one account refuse some of them.

<!-- session 2026-12-16 ws-21-sign-in-alerts -->

> **Sign-in alerts and "session ended" notice WS-21 (2026-12-16), on `main`; committed (`3b8fe0dd` operation-service, `420e50d5` monolith) and pushed; money-service untouched.**
> **Needs from Davin:** after Vercel, operation-service and its worker are deployed and checked, the smoke test (order, deviations and handoff are in the
> gitignored security folder): a new browser gets one mail and one alert, the same browser again none; end browser B from A and check that B's login page shows the notice once.
> **Check first:** the notice cookie is set from inside the `jwt` callback and was NOT verified in a browser (a server-rendered page cannot set it).
> **Changed & verified:** the server now raises the new-device alert at sign-in in the monolith and operation-service (language of the signing-in browser first);
> `track-login` writes nothing; `newDevice.signedOut` text in both e-mail mirrors; `auth.login.session_ended` in 20 dictionaries; five old English dictionary keys got
> real translations (Davin accepted). `test:ci` 24907 (24840 passed, 67 skipped), operation-service 1187 (1179 passed, 8 skipped); `tsc`, lint, build exit 0; 83 of 83 mutants killed.
> **Unconfirmed / found:** not checked on a deployment or in a real browser; `after()` is best effort (a stop can drop one mail); iPhone and iPad user agents parse as macOS (ported unchanged). WS-22 (two-device limit) is next.
