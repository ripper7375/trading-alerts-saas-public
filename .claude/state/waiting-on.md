---
type: Concept/BlockersAndTraps
status: active
severity: high
updated_at: 2026-12-11
tags: [blockers, deploys, migrations, verification, stack-c, stack-d]
related_docs:
  - ../architecture/database-traps.md
  - ./history/resolved-waiting-on.md
  - ./history/waiting-on-details-archive-2026-11-25.md
  - ./current-state.md
---

# Waiting on — open blockers and unverified items

Concise index of genuinely open items. When resolved, move to
[resolved-waiting-on.md](./history/resolved-waiting-on.md). Full verbatim pre-slim details
(snapshot 2026-11-25) are in [waiting-on-details-archive-2026-11-25.md](./history/waiting-on-details-archive-2026-11-25.md);
search it with `Grep` instead of bulk-reading.

> **Commit bundle reminder:** Before committing `waiting-on.md` or `.claude/state/`, always stage their linked
> untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and
> [waiting-on-details-archive-2026-11-25.md](./history/waiting-on-details-archive-2026-11-25.md) — and verify with
> `node scripts/agents/check-operating-docs.mjs` (without `--tracked-only`) so relative links never break on `main`.

## Payments & Launch

- **VAT collection (2026-12-11) — OPEN (Davin):** before registering anywhere, follow
  [stripe-tax-activation.md](../../docs/runbooks/stripe-tax-activation.md). The Thai Stripe account cannot use
  Stripe Tax and PromptPay orders have no VAT line, so do not set `STRIPE_TAX_ENABLED`.
- **Terminal ads TA-T5 release (2026-12-08) — OPEN (Davin):** built locally, uncommitted. Order: migrate
  `<MARKETING_DB>`; deploy `operation-service` + worker; then `money-service`. Needs
  `OUTBOX_PUBLISHER_ENABLED=true`, `MARKETING_DB_INGEST_URL` (both operation services) and the Meta variables.
  F-1 live test (`website` kept) waits for the DavinTrade LLC Meta portfolio, Pixel, token. Checklist: `TA-T5-report.md` §6.
- **dLocal retirement order (2026-11-23) — OPEN (Davin + Advisor):** dLocal declined a production
  account, so integration is sandbox-only and DavinTrade has not launched. Void: real dLocal webhooks,
  sandbox runs, dLocal half of B.4 / 415 watch. Needs retirement order: post-dLocal payment method for
  10 countries, 3-day trial / Renew-now fate, `DLOCAL_*` env vars, sandbox webhook, wording/OpenAPI.
  Re-derive footprint with `git grep -il dlocal`. The "post-dLocal payment method" decision is proposed in
  the Stripe US migration order below.
- **Owner's plan (2026-12-11):** form DavinTrade LLC himself, then move to Stripe US **before ads** (order below).
- **Stripe US migration order (2026-12-02) — PRE-DRAFT, not CONFIRMED, nothing executed (Davin + Advisor):**
  Why: the Thai Stripe account settles in THB only (no multi-currency settlement in TH), so our USD prices are
  not eligible for Adaptive Pricing, and Stripe Tax is off for it. A Wyoming LLC would open a Stripe US account
  (USD settlement). The live Thai account has 0 customers and 0 subscriptions, so no data migration.
  **Read first:** gitignored folder `davintrade-stripe-US-wyoming-llc/` (plain text, not links; it syncs by Syncthing,
  not git): `05`/`06` payment-flows-and-open-work (EN/TH: what Davin studied and concluded, the agreed flow model,
  open-work table O1–O12), `01`/`02` Stripe inquiry drafts, `03`/`04` website-copy recommendations.
  Agreed model: India/Brazil = UPI AutoPay / Pix Automático on fixed INR/BRL prices plus cards in INR/BRL; other
  countries = cards with Adaptive Pricing (Nigeria USD only) plus stablecoin (USDC, subscription unclear); Skrill and
  direct crypto-to-wallet are outside Stripe and not decided. Stripe replaces dLocal's local methods in 2 of 10 countries.
  **Gates before DRAFT:** (G1) LLC formed, EIN, US bank account, Stripe US account activated; (G2) Stripe's
  written answer that this business is supported (it sells analysis software, no brokerage, no orders; the list
  does not name the category, so Stripe decides in review); (G3) the decisions below.
  **Decisions (Davin):** D1 enable Adaptive Pricing for all countries (Dashboard toggle or `adaptive_pricing`
  param); D2 ⚠ NEEDS EXPLICIT SIGN-OFF (money): fixed INR/BRL prices via `currency_options` so UPI AutoPay and
  Pix Automático can bill monthly — needs a pre-built Price instead of the inline USD `price_data` in
  `buildProLineItem` and a SystemConfig sync; D3 Japan: keep or pause `ja` marketing pending Stripe's answer;
  D4 fate of the 3-day trial / Renew-now (one-time `payment` mode is the only route to non-card local methods);
  D5 Stripe Tax on (`STRIPE_TAX_ENABLED`, tax registrations, `tax_behavior` per currency); D6 Nigeria is not in
  Adaptive Pricing's list: USD card only; D7 stablecoin payments (Stripe "Stablecoins and Crypto"): USD
  presentment and settlement, US businesses (not New York), no chargebacks, 10,000 USD cap per payment, stablecoins
  only (USDC; not BTC/ETH). Subscription support looks like a request-access preview and renewal authorization,
  trial support, cancellation and fees are undocumented, so accept it only after Stripe confirms in writing
  (question 6 in the Stripe inquiry); otherwise offer it for one-time Renew-now (D4) at most.
  **Work packages after APPROVED:** W1 swap the 5 Stripe env vars (secret key, webhook secret, publishable key,
  Pro price id, portal config id) on Vercel and the Railway services; W2 recreate product/price (USD), webhook
  endpoint, portal configuration and payment-method settings in the US account; W3 add `adaptive_pricing` in
  `lib/stripe/stripe.ts` and `money-service/src/stripe/stripe.service.ts` if not using the Dashboard toggle;
  W4 (only if D2) line-item builder and SystemConfig sync; W5 website-copy order (claims that contradict "places
  no orders", renewal and refund disclosures, "is / is not" notice; all 19 dictionaries); W6 dLocal retirement
  (separate order); W7 sandbox verification with `test+location_XX@example.com` for IN, BR, ID, TH, ZA, with the
  7-day trial and an affiliate coupon, then check `presentment_details` in the webhooks.
  **Unverified (test in sandbox or ask Stripe):** Adaptive Pricing with a trial; whether renewals keep the
  exchange rate; UPI for a US business in subscription mode; whether the Japan rule applies to a US account;
  Stripe's decision on the business category; stablecoin subscriptions (access, renewals, trial, fees); what
  currency Checkout shows cards when `currency_options` exist; Skrill (currencies, subscription, countries);
  direct crypto receipt (not recommended); whether inline `price_data` can carry `currency_options`.
  **Also open:** website-copy order and content review (`03`/`04`); after D2/dLocal retirement update the
  "money charged is USD (Stripe/dLocal)" rule in `.claude/rules/i18n-compliance.md` and the dLocal text in
  README/ARCHITECTURE. Money and auth steps escalate to Davin (non-negotiable 5).
- **Skrill payment channel design (2026-12-07) — PRE-DRAFT, nothing executed (Davin + Advisor):** architecture in the
  gitignored folder `davintrade-skrill-payment/` (plain text, syncs by Syncthing; `01` EN, `02` TH; English wins;
  `03`/`04` = merchant-eligibility inquiry to Skrill, DRAFT, not sent: Davin fills `[CONFIRM]` blanks and sends `03`;
  `00` = Davin's own step-by-step checklist in Thai, read it first when resuming this work).
  Davin, 2026-12-07: order execution and copy trading (`mt5-execution-stack/`, `davintrade-copytrade-service/`) will be
  a spin-off business on davinx.app that reads DavinTrade's analysis through an API, never DavinTrade features. The
  inquiry discloses it, and davinx.app payments must never run through DavinTrade's merchant accounts. Proposal: Phase 1 = prepaid periods through Skrill Quick
  Checkout (reuse dLocal's stacked expiry, `renew_now`, reminder and downgrade crons after a provider-neutral refactor),
  code in `money-service` only (no monolith twin), additive schema (`skrill*` columns, `SkrillStatusEvent`,
  `Commission.providerPaymentId`); Phase 2 = Skrill Recurring Billing after sandbox proof. **Gates:** Skrill's FAQ says
  it accepts no new US merchants, so the Wyoming LLC cannot be the Skrill merchant (D-S2: non-US seller of record);
  Skrill's written OK for the category; static egress IP for MQI/refunds. Decisions D-S1..D-S11 in section 11 of the
  design (D-S1 prepaid vs "stays a subscription", D-S2, D-S3, D-S6, D-S7, D-S11 are money/legal sign-offs). The dLocal
  retirement order must keep the prepaid machinery (design section 13).

## Security, CI & Governance

- **Admin sign-in finding (2026-11-26) — OPEN (Davin):** read, not tested. Details are only in the gitignored
  `davintrade-pre-launch-security-check-lists/` (note dated 2026-11-26).
- **Ruleset Stage 2 on `main` (2026-11-21) — OPEN (Davin):** Stage 1 (`27789976`, no delete/force-push)
  is active. Stage 2 (PR required + checks) is drafted in gitignored
  `davintrade-security-monitoring-pipeline/rulesets/README.md` and needs Davin's explicit sign-off.
- **Dependabot non-prod triage (2026-11-21) — WATCH OPEN (Davin):** [PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520)
  cleared 5,408 non-prod alerts (90 live remain). Open: (1) confirm daily scheduled run (`17 19 * * *`
  UTC) keeps `failed=0`; (2) rotate `DEPENDABOT_TRIAGE_TOKEN` every 90 days (by 2027-02-19).
- **Security follow-up PRs (#511–#519, 2026-11-21) — OPEN items (Davin):**
  (a) `money-service` launch-day webhook watch (Stripe/RiseWorks 2xx, no 5xx; dLocal void);
  (b) optional `pgbouncer` `verify-1-3b` grant check & 1.26.x decision;
  (c) unread exact `node -v` patch on Railway, Vercel, and chat VPS;
  (d) `Check Production Migration Status` on `main` (`24/25` green after `prisma-migration` retired 2026-11-28)
  fails **expectedly** and solely on unapplied `20261114000000_add_trendline_context_tables` (`41/42`
  applied in `<PROD_DB>`; read-only drift heads-up, non-blocking, `TRENDLINE_CONTEXT_ENABLED` off on
  `railway-gateway`) — keep unapplied until Trendline Context defects `F1`–`F5` are fixed and Davin
  approves rollout (which will turn checks `25/25`);
  (e) 6 service major-upgrade advisories (OpenTelemetry `0.x`, `zod`) deferred;
  (f) local checkout sync (mind 3 chat VPS docs from [PR #515](https://github.com/ripper7375/trading-alerts-saas-public/pull/515));
  (g) security-pipeline blueprint update deferred.
  Checklist: [2026-11-21-post-security-followup-checklist.md](../../docs/handoffs/2026-11-21-post-security-followup-checklist.md).
- **Pre-launch security remediation WS-1..WS-17 (2026-10-23..24) — OPEN (Davin):**
  Full plan/checklists live in gitignored `davintrade-pre-launch-security-check-lists/`.
  Open: Phase 0 ops items, Deviations/deploy waves for WS-1..15 (`20261024000000`, `20261025000000`,
  `20261026000000` are already applied in prod per `main` CI check and on `davintrade-dev-db` 2026-11-28; check
  `PAYMENT_DETAILS_ENCRYPTION_KEY` + backfill status before affiliate writes), follow-ups WS-8b and WS-12b, and
  go/no-go on WS-18 (nonce CSP) & WS-19 (Postgres TLS).
- **Node 24.22.3 floor & Brotli guard (`e6fd6494`, 2026-11-12) — OPEN (Davin):**
  Developer machine upgraded to `24.22.3`; guard deployed 2026-11-17. **Done 2026-11-29:** all four Railway
  services live on `24.22.3` from pinned Dockerfiles: `operation-service` (`757879a3`) and its worker
  (`6fa87ed6`), [PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550) `c86e8091`;
  `railway-gateway` (`bbad6192`, Python `3.11.18`), [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552)
  `7fbac9d0`; `money-service` (`6e30b8d7`, healthcheck `/health`, draining seconds 30),
  [PR #553](https://github.com/ripper7375/trading-alerts-saas-public/pull/553) `3db3cea8`
  ([handoff](../../docs/handoffs/2026-11-29-money-service-dockerfile-pr.md)).
  **Open:** the gateway's first closed-bar cycle on the new image (market closed at the deploy); the first real
  `money-service` webhook deliveries (runbook B.4), also the launch-day 415 check; verify patch >= `22.23.5` /
  `24.22.3` on Vercel and chat VPS; optional `zstd` refusal decision; draining seconds on the other three
  services (no variable, Railway default `0`, read 2026-11-30). Steps:
  [railway-services-deploy](../../docs/runbooks/railway-services-deploy.md).
- **Node.js security release of 2026-12-09 (advance notice read 2026-12-03) — WATCH (Davin):**
  nodejs.org announces new `26.x`, `24.x` and `22.x` "on or shortly after" 2026-12-09, highest severity HIGH on each
  line. No CVE IDs, patched versions or affected components yet (page updated 2026-12-02; [notice](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases)).
  After release: read the post, check CVEs (`gh api advisories`, NVD), raise the tag and digest in the three
  `*/Dockerfile` (`money-service`, `operation-service`, `railway-gateway`; money/deploy gates apply, ask Davin),
  rebuild the chat stack image (`node:22-alpine`, unpinned; `docs/runbooks/contabo-chat-stack.md`), read the live
  patch on Vercel, and upgrade the dev machine. New patch floor to record in `infrastructure.md`.
- **pnpm CVE-2026-145650 news check (2026-12-08) — NOT AFFECTED, 2 reads open (Davin):** path traversal via a
  dependency's `version` string in pnpm `12.0.0`–`12.9.x`, only with `enable-global-virtual-store=true` on a fresh or
  resolving install; CVSS 10.0 (CNA), fixed in `12.10.0` ([GHSA-385w-h9pq-mg7q](https://github.com/advisories/GHSA-385w-h9pq-mg7q)).
  Repo pins `pnpm@10.34.9` (`packageManager` and every `pnpm/action-setup`), the setting is absent from tracked
  config and from PC1 config/env, and `pnpm-lock.yaml` has no tarball/git deps. **Open:** `pnpm --version` on
  computer 2; read the Vercel and Railway install settings (not opened). Any move to pnpm 12 must be `>= 12.10.0`.
- **Railway Config as Code cutoff 2027-01-01 (checked 2026-12-10) — nothing has to move (Davin: optional):** read
  from the live service config and docs.railway.com. Railway uses a `Dockerfile` found in the service's root directory
  whatever the builder field says (it shows Railpack); healthcheck paths and the worker's `npm run start:worker` are in
  the dashboard; the files' other values equal the Dockerfile `CMD`, `NODE_ENV` or Railway's defaults. Optional: set
  builder = Dockerfile in the dashboard, and delete the five `railway.toml` / `railway.json` files with another deploy.
  After the first deploy past the cutoff, check the build log shows the Dockerfile and the worker still checks alerts.
- **Credential clean-up leftovers (2026-10-31) — OPEN (Davin):**
  Confirm 7 legacy password strings in `docs/migration/claude-chat-example-conversation.md` were never real;
  enable `secret_scanning_non_provider_patterns`; revoke old Vercel/Railway tokens; resolve Steps 7, 9, 10;
  fix stale `NOT pushed` note wording on next code batch; and queue pre-launch rotation of `NEXTAUTH_SECRET`
  (Vercel Prod + `operation-service` + `money-service`) and `RESEND_API_KEY` (same 3 targets), which also existed
  in the retired `prisma-migration` service (`Services (0)` removed 2026-11-28; see
  [resolved-waiting-on.md](./history/resolved-waiting-on.md)).

## Stack D, VPS Pipeline & Trading Engine

- **⛔ HARD PRE-DEPLOY GATE — `knowledge-service` (Davin, 2026-11-26) — OPEN:** do **not** build or deploy
  `knowledge-service` until `knowledge-service/corpus/D2/mcd0.md` states the MCD0 1.1.0 bounds, the text is
  approved again, and `knowledge-service/tests/test_corpus_d1_d2.py` passes (not in CI; needs `pytest`).
  Today it still states the 1.0.0 bounds to the user.
- **Stage B4 & calibration (2026-11-26) — OPEN:** B3 closed 2026-11-26
  (`docs/handoffs/2026-11-26-b3-evidence/b3-exit-record.md`). Davin confirmed the Advisor's Q1–Q5
  (`docs/handoffs/2026-11-26-antigravity-reply-b3-b4.md`). Davin confirmed 2026-11-26: M5 `most_recent` (applied
  later with MCD0 1.1.0), flags 10–25% per TF, keep `draft-1`, Q5 close steps, log filter with that deploy. Sweep:
  Davin confirmed MCD0 1.1.0 = variant A4. **Pushed and deployed 2026-11-26** (`12f69ed3`; gateway and Vercel).
  **M5 switched to `most_recent` from slot 1795704000 (2026-11-26 14:40Z)**, `ACTIVE_INDICATOR_FROM_GATEWAY` unset;
  database check 12/12 over 13 slots (`docs/handoffs/2026-11-26-m5-switch/`). Open: measure MCD0 flag rates on the
  new setting over several trading days (first hour M5 7/13, all `FIT_B`: too small to judge; switch accepted
  2026-11-27, thresholds not to be adjusted on it; print `fit_b` beside `fit_a` at the next check); the new MCD2/MCD3
  statistics series count from that slot. Open before B5: `draft-2`; SYN half-risk from the MCD3 modifier; M15
  `non_b` permanent breakdown driving LONG snapbacks (now full risk more often); MCD3 reads bars older than the
  288-bar priority push (3 `INVALID` 19–20 Nov). No B4 `--write`; `InpExtendLinesToCurrent` unread.
- **Web cutover to the gateway's active indicator (Step 2 §7) — OPEN (Davin):** the flag is unset, so the web chart
  overlay defaults to `best_fit_a` while the sensors read M5 `most_recent`; the VPS renderer images are unchecked.
  Waits for the write-key decision of §1.5, then a §7 order. Done 2026-11-27 (Davin): `MARKET_GATEWAY_API_KEY` is
  type Secret in Vercel, value unchanged.
- **Centroid Watchdog D4 follow-the-drift (2026-11-25) — OPEN:**
  Recency filter `d2d78f762cf0` live; D4 (`98543acd7af9`, 6 bars) APPROVED by the Advisor, not deployed: Davin
  still to confirm the deployment with a state re-seed
  (`docs/handoffs/2026-11-25-watchdog-follow-review-followup.md`); webhook stays empty.
- **Terminal B hot standby & promote (2026-11-10..23) — OPEN (Davin):**
  Dry switch rehearsal passed 2026-11-21. Open: **Decision 1** (how RETUNING ends) before live promote / B5,
  auto-start policy after VPS reboot (runbook §9.8), and `install_services.bat` path comments.
- **Build steps 2–7 rollout & approvals — CODE COMPLETE, FLAGS OFF:**
  - _Step 2–4:_ Unapplied migrations (`20261002000000`, `20261003000000`, `20261004000000`), `symbol_specs`
    exporter live test, Python-in-Railway-image choice, B4 stats/replay commands, SYN live run & ADR-088.
  - _Step 5 (Engine 4 / Report 2):_ `submission_id` column decision before `20261010000000`,
    `ENGINE4_AUDIT_HMAC_KEY`, `config/engine4/tier1-events.json` IDs (D13), native/counsel read (D14).
  - _Step 6 (Intake / Knowledge):_ Native/counsel review of glossary & 10 refusal texts, live Understand
    model benchmark (stand-in only so far), `knowledge-service` Docker build & deploy (`S0`–`S7`, **behind the
    MCD0 gate above**),
    Panel C Option A confirmation & `deploy.yml`/`tests.yml` `workflow_call` fix (F5).
  - _Step 7 (Prompt & AI Reply):_ Unapplied migration `20261014010000_add_ai_metering_tables` &
    `20261014000000_add_reply_trace_and_chat_tables`, live model smoke (`S1`), `PRO_MONTHLY_UNITS` &
    reaper schedule, native/counsel sign-off on `config/reply/` prompts/wording/34 goldens/19 demos (`S5`),
    runbook `S0`–`S9`.
- **VPS push-worker & gateway items (2026-09-09..11):**
  Confirm which gateway the VPS push worker targets; measure push-worker throughput; address look-ahead
  bias on historical indicators; Decision Layer blocked (`v2_29_davintrade_decision_layer/` empty);
  (`railway-gateway` watch path is `/railway-gateway/**`, read 2026-11-26.)

## Infrastructure, Database, Billing & UI

- **Chart Zoom, Phase D (2026-11-30) — OPEN, BLOCKED by `D7` (Thai Windows VPS, then Davin):** the Zoom menu stays off
  in Production. Gate G-C passed 2026-12-01. Phase D needs all of: the Thai Windows VPS collector resumed; SQL 3 on
  Production, run while the market is open, showing the newest `M15` bar opened less than 30 minutes before; Davin's
  explicit approval of Phase D. Production candles have stood still since 2026-11-26
  ([handoff](../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md), sections 9 and 12).
- **Chat VPS pgAdmin check (2026-11-08) — OPEN (Davin):**
  On next snapshot restore/rebuild, run [contabo-chat-stack.md](../../docs/runbooks/contabo-chat-stack.md) §4
  commands first + rebuild 3-in-1 per `davintrade-webchat-stack/POST-SNAPSHOT-CHAT-VPS-REBUILD-RUNBOOK.md`.
- **Empty `/pro/currency-index` chart on production (2026-11-28) — OPEN (Davin; gated on Thai Windows VPS):**
  Root cause verified 2026-11-28: the only producer of `currency_gold_indices`, `DavinTradeCurrencyIndexEngine`, was
  never installed, and its Vultr MT5 VPS was destroyed 2026-11-27. Production returns `{"indices":[]}`; the gateway
  logged 0 requests to the endpoint in 7 days. Not a weekend, query or migration fault (`<PROD_DB>` not read by SQL).
  Next: Phase 1 restore, then the Lane 4 steps in the
  [2026-11-27 handoff](../../docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md)
  (commit that untracked handoff together with `waiting-on.md` so the link stays intact).
  Settled 2026-11-28 (Davin): 7 FX M5 charts on Terminal A; the engine reads A's existing `OHLCV_XAUUSD_M5.txt`
  (no second XAUUSD chart). Closing or retiring A without moving the charts and updating `CGI_EXPORT_DIR` pauses
  Lane 4 with no alarm. Future isolation upgrade: Terminal S (`C:\MT5-S`) once RAM >= 6–8 GB.
  _Optional pre-launch polish (Option B, not scheduled):_ honest empty/stale UI (no false `Spread: 0.00%`, mark an
  old session as stale); new text needs all 19 dictionaries.
- **Terminal chart line alerts & live ticks (2026-11-28, narrowed 2026-11-29) — OPEN:**
  _Candlesticks **RESOLVED 2026-11-29**:_ the Option C database feed
  ([PR #548](https://github.com/ripper7375/trading-alerts-saas-public/pull/548), `1b156784`) and the `z-[15]`
  loading/error overlays are in production; signed-in smoke test passed (Davin). The chart opens no price socket.
  Still open, gated on the Thai Windows VPS and an open market
  ([plan](../../docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md)):
  (Phase 3, line-touch alerts) no publisher of `prices:*` was found (inferred; Redis traffic not read) while the UI
  says real-time line alerts are live; Davin also chooses 3A, 3B or 3C.
  (Phase 4, live ticks) `mt5-service/app/services/indicator_reader.py` forwards MT5 `rates[time]` unconverted
  (possible broker-time vs UTC offset; verify before any live feed); needs an ADR and a security sign-off.
- **Database ledger & Wave 2 scaling (2026-09-01..10-24) — OPEN:**
  `20260214000000_rag_dual_memory` marked applied in `_prisma_migrations` with 0 tables created (execute
  SQL manually when needed); Redis T5 latency decision (Unit R); Unit P-operation & F4 push/review;
  gateway/money-service pool deadline orders undrafted.
- **Billing, e-mails & UI verification — OPEN (Davin):**
  - _Manage Subscription S1–S4 (`48bf2bcf`, `1f0b9755`, `e02c8b08`, `9b40bf3d`):_ `STRIPE_PORTAL_CONFIGURATION_ID`,
    apply `20261021000000_add_subscription_management_fields` FIRST, deploy order (`operation` -> `money` -> monolith),
    authenticated checkout/portal review (S4 overlaps dLocal retirement).
  - _Account deletion F21 (`20261019000000_add_user_deleted_at`):_ apply BEFORE deploy.
  - _Disbursement payout settings (F83/F84):_ deploy + go-live checks; _15th indicator rollout_.
  - _Shared FX rates `REDIS_URL`_, _SystemConfig pricing deploy+test_, _Localized e-mails draft review_,
    _Chart-render 2 remaining items_, _Phase 12 handover prompt re-draft_, _`/help` & `/about` 404 on prod_,
    and pre-launch authenticated UI click-throughs (zh-TW, 18-batch locales, All Round Clock, sign-out, BI
    dashboards, `/settings/billing` FREE banner, Journey B).
