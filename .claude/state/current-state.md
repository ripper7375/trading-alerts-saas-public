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

<!-- session 2026-12-12 wp-b2-transfer-orders -->

> **WP-B2 (2026-12-12): Thai bank-transfer orders, PromptPay QR, slip upload.** Branch `feat/th-transfer-orders`, stacked on `feat/th-line-trial-routes`. New `TransferOrder` table (every B3 column included, so B3 needs no second migration).
> `lib/transfer/`: PromptPay payload (CRC-16/CCITT-FALSE vector + independent TLV reader; tags ascending), baht quote (USD SystemConfig price x LIVE rate, rounded up, a fallback table refuses), slip check (JPEG/PNG/WebP by content, <= 4 MB, SHA-256 unique), order service (one open order per user; slip stored in the private R2 bucket BEFORE the order moves to review),
> customer view (names DavinTrade LLC and the payee name first; QR and bank details only while AWAITING_SLIP). Routes: `GET /api/payments/transfer` ({available}), `POST .../orders`, `GET .../orders/{ref}`, `POST .../orders/{ref}/slip`; all plain 404 to anyone who may not use transfer or does not own the order. Pages `/checkout/transfer` and `/checkout/transfer/{ref}` (pixel-free), a link under the card button.
> 22 keys x 20 dictionaries. Everything stays off until `TH_TRANSFER_ENABLED=true`.
> **For Davin:** apply `prisma/migrations/20261212000000_add_transfer_order`; set `TH_TRANSFER_PROMPTPAY_ID`, `TH_TRANSFER_PAYEE_NAME` (+ optional bank trio) on the web app; the R2 bucket needs write access for the existing R2 credentials; **scan the QR with a real banking app before anything else** (no unit test proves a bank accepts it); ask the bank whether a bill-payment QR with Ref1 exists (a personal QR does not carry our reference); accountant and lawyer before the first real payment.
> **Not done on purpose (WP-B3):** admin queue, approval/reject/refund, receipts, CSV, the admin e-mail on upload, the order-expiry job (an unpaid order already READS as EXPIRED), D11 "pending slip keeps PRO". money-service has no `TransferOrder` mirror yet (monolith-only in B2, as in B1).
> **Verified:** monolith tests, `tsc`, ESLint clean; see the PR for totals.

<!-- session 2026-12-10 wp-b1b-line-trial -->

> **WP-B1b (2026-12-10): LINE Login and the no-card trial surfaces.** Branch `feat/th-line-trial-routes`, stacked on `feat/th-trial-identity`. `lib/trial/line-login.ts` (HMAC-signed flow cookie binding state+nonce+user, `openid` scope only,
> ID token verified by LINE then audience/issuer/expiry/subject/nonce re-checked, errors never carry the secret). Routes: `GET /api/trial/no-card` (`{available}`, never a reason), `POST .../line/start` (plain 404 unless available),
> `GET .../line/callback` (always redirects to `/settings/billing?trial=started|refused|cancelled|error`, no `code`/`state` in the URL). UI: "No card?" block under the Stripe button (renders only on a server yes),
> outcome notice and a "trial ends on {date}" banner on the billing page; `GET /api/subscription` adds `trial.endsAt`. 7 keys x 20 dictionaries. `/api/trial` is pixel-free. Everything stays off until `TH_TRANSFER_ENABLED=true`.
> **For Davin before it can work:** a LINE Developers LINE Login channel; set `LINE_LOGIN_CHANNEL_ID`, `LINE_LOGIN_CHANNEL_SECRET`, `NEXT_PUBLIC_APP_URL`, and register `<APP_URL>/api/trial/no-card/line/callback` as the channel's callback URL. Tested only against a fake LINE: do one real run on staging first.
> **Not done on purpose:** `StartTrialNoCard` (the marketing-DB function `record_event_v1` was never read and probably rejects unknown names, so adding it blind could break tracking); a Thai-language review of the 7 new strings by a native reader.
> **Verified:** monolith tests, `tsc`, ESLint clean; see the PR for suite totals.
