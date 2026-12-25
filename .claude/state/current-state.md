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
- **Chart drawing and sharing (2026-12-25):** mouse drawing and saving the picture are on `main`
  ([PR #662](https://github.com/ripper7375/trading-alerts-saas-public/pull/662)), as are editing a drawing's style and the
  FREE lock ([PR #665](https://github.com/ripper7375/trading-alerts-saas-public/pull/665)) and sharing a chart picture
  ([PR #664](https://github.com/ripper7375/trading-alerts-saas-public/pull/664)); line alerts on a drawing sit behind
  `NEXT_PUBLIC_LINE_ALERTS_ENABLED`, which is off.
- **Open follow-ups:** see [waiting-on.md](./waiting-on.md). DB traps: [database-traps.md](../architecture/database-traps.md).
  **Commit bundle note:** when committing `.claude/state/` (`waiting-on.md`, `current-state.md`), stage their linked
  untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and `.claude/`
  archive files — so links never break in a clean checkout (verify with `node scripts/agents/check-operating-docs.mjs`).

## Latest sessions (verbatim)

<!-- session 2026-12-25 reseller-claim-activation -->

> **Reseller claim on redeem (2026-12-25): a buyer can register an unpaid code and gets PRO once the wholesale payment is confirmed; fake, cancelled and reused codes warn at once. Branch `feat/reseller-claim-stage1`, draft PR, not merged.**
> **Needs from Davin:** the merge decision (the migration is applied to production); before the switch goes on, the lawyer's review of contract v3.4 and the rollout order in the [handoff](../../docs/handoffs/2026-12-25-reseller-claim-activation.md); say whether any reseller has already signed v3.3 or received codes; decide the two questions under "Open for Davin" there.
> **Changed & verified:** types, lint, `next build`, root Jest 968 suites / 29571 passed (6 / 104 skipped), all 72 migrations on an empty scratch database, reseller database specs, a local browser walk-through; `money-service` unchanged. Final review fixes are in (`8c93bbd5`).
> **Unconfirmed / found:** admin screens not opened in a browser, money-service confirm and e-mail delivery not run; translations are drafts; `application.pg.spec.ts` fails on its own uncheck-summed wallet fixture (old).

<!-- session 2026-12-25 landing-hero-slideshow -->

> **Landing hero redesign (2026-12-25): merged to `main` (PR 673, `2371f361`) and deployed.** New headline layout, a
> five-picture audience slideshow and a link to the guest preview.
> **Needs from Davin:** before PRO sales open, switch the AI chat on (`REPLY_ENABLED`): the hero advertises conversational
> AI, his choice as pre-launch marketing. Optional: replace pictures with generator errors (price axis `5800.00` under
> `3400.00`, garbled ticker words).
> **Changed & verified:** `landing-hero.tsx`, new `hero-slideshow.tsx` and its test, five pictures in `public/`, words in
> all 20 dictionaries. Root Jest 953 suites / 29286 passed (6 / 104 skipped), types and lint passed; all PR checks green.
> **After the merge:** Vercel deployed; every Railway service was skipped (watched paths unchanged). On davintrade.app
> the hero, all five slides and the preview link showed, and `/terminal-ads` answered 200. On `main` 21 checks passed
> and only the migration-history check failed; it was red on the two commits before as well.
> **Unconfirmed / found:** translations are drafts; swipe is tested in Jest only, not on a touch device; the old
> `davintrade-research-*-revised1.jpeg` pictures are unused and remain. Homepage visitors now reach `/terminal-ads`, so
> that ad funnel's figures will include them.
