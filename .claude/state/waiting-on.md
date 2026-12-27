---
type: Concept/BlockersAndTraps
status: active
severity: high
updated_at: 2026-12-27
tags: [blockers, deploys, migrations, verification, stack-c, stack-d]
related_docs:
  - ../architecture/database-traps.md
  - ./history/resolved-waiting-on.md
  - ./history/waiting-on-details-archive-2026-11-25.md
  - ./history/waiting-on-details-archive-2026-12-15.md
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

- **Stripe live webhook with no matching row (2026-12-25) - OPEN (Davin):** production logged
  `[Webhook] Subscription not found` once, 2026-12-12 23:08 UTC, for a live-account subscription. Open that delivery in
  the Stripe Dashboard: if the subscription is active and was charged, a payer has no row.
- **Reseller ratings and reviews, Stage 2 (2026-12-26) - OPEN (Davin):** merged
  ([PR #685](https://github.com/ripper7375/trading-alerts-saas-public/pull/685)) and deployed 2026-12-26;
  `20261227000000_reseller_reviews` is applied to production. `reseller_reviews_enabled` is off, and after the deploy
  Production answered `RESELLER_PROGRAM_DISABLED`. Before the switch: lawyer check and contract v3.4. Order in the
  [handoff](../../docs/handoffs/2026-12-26-reseller-ratings.md).
- **Reseller claim on redeem, Stage 1 (2026-12-25) - OPEN (Davin):** merged ([PR #672](https://github.com/ripper7375/trading-alerts-saas-public/pull/672)) and deployed 2026-12-25, switch off;
  `20261226000000_reseller_claim_on_redeem` is applied to production (2026-12-25). Before the switch goes on,
  follow the rollout order in the [handoff](../../docs/handoffs/2026-12-25-reseller-claim-activation.md)
  (`operation-service` up before the switch; contract v3.4; a public contact per reseller).
- **AI chat before PRO sales (2026-12-25) - OPEN (Davin):** the landing hero advertises conversational AI as
  pre-launch marketing. Set `REPLY_ENABLED` before PRO is sold.
- **Free sample codes: before the redemption check goes live (2026-12-25) - OPEN (Davin):** merged
  ([PR #661](https://github.com/ripper7375/trading-alerts-saas-public/pull/661)), migration applied, both switches
  off. In this order: (1) publish the privacy text for the device characteristics the check stores; (2) confirm
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set on Vercel, setting them together;
  (3) turn on `sample_code_link_check_enabled` alone, review what it records, then decide on
  `sample_code_link_check_enforce`.
- **User ban (2026-12-27) - OPEN (Davin):** (1) affiliate and reseller accounts can be banned (PRs 709, 712), no
  partner ban tried yet; (2) set `UB_KEYRING` before UB-4 (e-mails, appeals); (3) Terminate is untried; (4) if a ban
  answers that the gate failed, send it again.
- **PRO countdown meter (PR 622) - OPEN (Davin):** on in Production (2026-12-27: no `PRO_COUNTDOWN_ENABLED` on
  Vercel). Its 167 unit tests pass; the e2e spec, the manual checks and the legal reading of Reseller Agreement 8.2 are
  not done. Do them before launch, or set `PRO_COUNTDOWN_ENABLED=false`.
- **Database backups (2026-12-27) - OPEN (Davin):** decide on a backup schedule before launch.
- **Reseller payments: withholding tax (WHT) - to build later (Davin, 2026-12-24), not in Phase 1:** nothing
  calculates or deducts it; a bonus is paid in full. Needed: per-payment calculation by income type and payee,
  deduction before transfer, the payee's tax ID, the WHT certificate (50 ทวิ), monthly filing and remittance to
  the Revenue Department, a ledger and reports. Ask the accountant first whether and at what rate it applies.
  The two admin payment screens say so (`WhtNotice`, `app/admin/resellers/_lib/ui.tsx`).
- **Reseller View Bonus v2 M4 (2026-12-23) - OPEN (Davin):** merged
  ([PR #641](https://github.com/ripper7375/trading-alerts-saas-public/pull/641)). Before `RESELLER_WISE_PAYOUT_ENABLED=true`:
  Pre-M4 (Wise Business USD batch groups), and try a batch cancel in the Wise sandbox (2026-12-27: the fix, claims
  released only on group `CANCELLED`, is tested against Wise's docs, not Wise).
  [Handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m4.md).
- **Payout-change notice says "affiliate account" (2026-12-23) - deferred by Davin to the M0 / polish follow-up:** fix
  before `RESELLER_WISE_PAYOUT_ENABLED` goes on (`operation-service` email `payoutDetails.body` and the in-app alert,
  all locales; `lib/email/i18n/` is its byte twin).
- **Reseller View Bonus v2 M3 (2026-12-22) - OPEN (Davin):** merged ([PR #640](https://github.com/ripper7375/trading-alerts-saas-public/pull/640)),
  migration applied to `<PROD_DB>`, Vercel live, Railway skipped. `RESELLER_YOUTUBE_API_ENABLED` and `YOUTUBE_OAUTH_*` stay unset until Pre-M3
  closes (separate Google Cloud project, consent verification) **and** M0 amends v3.3 Clauses 5.2 and 5.5 plus the
  privacy policy (batch approval pays on the API figure, decided 2026-12-22). See the
  [handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m3.md).
- **Reseller View Bonus v2 M2 (2026-12-22) - OPEN (Davin):** merged (PR #637, `9c5ad15d`), migration applied to
  `<PROD_DB>`, deployed. Both switches stay off and new drafts stay v3.1 until Pre-M2 closes (3-phone benchmark,
  evidence bucket + CORS, paid `GEMINI_API_KEY`). See the
  [handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m2.md).
- **Reseller View Bonus v2 M1 (2026-12-22) - on `main` (PR #627, `acf03f1e`):** still open: read the v3.3 wording;
  give `application.pg.spec.ts` a checksummed `wallet()`. See the
  [handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m1.md).
- **PRO eligibility guardrails (2026-12-21) — DEPLOYED, checks OPEN (Davin):** PR #625, then PR #628 (`3495b0a1`, a
  duplicate's invoice could overwrite a plan and `/checkout` blocked a trial user); `money-service` and Vercel were
  deployed with it on 2026-12-22. Never roll back to `5302c338`. Open: read the 18 `subscription.carried` translations;
  check the first real payments. Admin refunds duplicates.
  Details: `davintrade-pro-plan-upgrade-guardrails/pro-plan-upgrade-guardrails-manifest-work-completion.md`.
- **Reseller Program go-live (2026-12-19) - OPEN (Davin):** not open on Production (`RESELLER_PROGRAM_DISABLED`,
  2026-12-26). The env kill switch `RESELLER_PROGRAM_ENABLED` (set to `false` on Vercel and `money-service` at the
  2026-12-19 deploy) overrides the `reseller_program_enabled` setting. Go-live checklist:
  `docs/runbooks/reseller-go-live.md`, not in the repository yet.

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
  Wyoming LLC and a Stripe US account (USD settlement); the live Thai account has no customers, so no data migration.
  Gates before DRAFT: (G1) LLC, EIN, US bank, activated account; (G2) Stripe's written support for the category;
  (G3) decisions D1–D7. **D2 (fixed INR/BRL prices) ⚠ NEEDS EXPLICIT SIGN-OFF (money).** Read first the gitignored
  `davintrade-stripe-US-wyoming-llc/` (`05`/`06`); decisions, work packages W1–W7 and unverified list:
  [details](./history/waiting-on-details-archive-2026-12-15.md).
- **Skrill payment channel design (2026-12-07) — PRE-DRAFT, nothing executed (Davin + Advisor):** gitignored folder
  `davintrade-skrill-payment/` (`00` = Davin's checklist, read first; inquiry `03` not sent). Gates: a non-US seller of
  record (D-S2: no new US merchants), Skrill's written OK, static egress IP. D-S1, D-S2, D-S3, D-S6, D-S7, D-S11 are
  money/legal sign-offs; the dLocal retirement order must keep the prepaid machinery. [Details](./history/waiting-on-details-archive-2026-12-15.md).

## Security, CI & Governance

- **Admin sign-in finding (2026-11-26) — OPEN (Davin):** read, not tested. Details are only in the gitignored
  `davintrade-pre-launch-security-check-lists/` (note dated 2026-11-26).
- **Checks on `main` (2026-12-27) — OPEN (Davin, optional):** ruleset `27789976` requires a PR and `merge-gate`.
  `Monitor Bundle Size` is not required, so over budget only turns it red; add it to block the merge. A wanted increase
  goes into `bundle-budget.json` in the same PR.
- **Load tests (2026-12-27) — OPEN (Davin, when there is a target):** the weekly run is skipped until the
  `STAGING_URL` secret and the `LOAD_TEST_SCHEDULE_ENABLED=true` variable are set.
- **Dependabot non-prod triage (2026-11-21) — WATCH OPEN (Davin):** [PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520)
  cleared 5,408 non-prod alerts (90 live remain). 2026-12-23: Davin replaced `DEPENDABOT_TRIAGE_TOKEN` (90-day expiry)
  and run `51325453982` succeeded (`failed=0`, 91 live remain). Open: (1) confirm the daily run (`17 19 * * *` UTC)
  keeps `failed=0`; (2) rotate the token before 2027-03-23.
- **Security follow-up PRs (#511–#519, 2026-11-21) — OPEN (Davin):** `money-service` webhook watch at launch;
  optional `pgbouncer` check; read `node -v` on Railway, Vercel, chat VPS; keep
  `20261114000000_add_trendline_context_tables` unapplied (migration check fails on it, expected) until `F1`–`F5` are
  fixed and Davin approves; 6 major upgrades, checkout sync, pipeline blueprint deferred. [Details](./history/waiting-on-details-archive-2026-12-15.md),
  [checklist](../../docs/handoffs/2026-11-21-post-security-followup-checklist.md).
- **Pre-launch security remediation WS-1..WS-17 (2026-10-23..24) — OPEN (Davin):**
  Full plan/checklists live in gitignored `davintrade-pre-launch-security-check-lists/`.
  Open: Phase 0 ops items, Deviations/deploy waves for WS-1..15 (`20261024000000`, `20261025000000`,
  `20261026000000` are already applied in prod per `main` CI check and on `davintrade-dev-db` 2026-11-28; check
  `PAYMENT_DETAILS_ENCRYPTION_KEY` + backfill status before affiliate writes), follow-up WS-8b **resolved** (deployed and smoke-tested 2026-12-16).
- **WS-19 Postgres root CA rotation (due ~2027-12-22, before 2028-02-20) — SCHEDULED WATCH (Davin):** the `<PROD_DB>`
  `CN=root-ca` certificate, pinned in `POSTGRES_CA_CERT` (live 2026-12-16), is valid `2025-11-22` to `2028-02-20`. Only a
  `CN=root-ca` change needs an env change; a `CN=localhost` leaf rotation does not. About 60 days before expiry:
  1. Read the chain: `openssl s_client -starttls postgres -connect <PROD_DB_HOST>:<PROD_DB_PORT> -showcerts`. If it
     still shows only the old root, check again later.
  2. Confirm the old and new roots each carry a `SubjectKeyIdentifier` (`openssl x509 -noout -ext subjectKeyIdentifier`);
     both are named `CN=root-ca`, so a two-root bundle depends on it.
  3. Append the new `CN=root-ca` PEM block after the current one in `POSTGRES_CA_CERT` (multi-root bundles work:
     `lib/db/postgres-tls.ts`, `operation-service/src/prisma/postgres-tls.ts`) on Vercel Production (`Config`), Railway
     `operation-service` and Railway `operation-service-worker`, never `money-service`. Keep `?sslmode=`,
     `?sslrootcert=` and `?ssl=` out of their database URLs.
  4. Redeploy those three; check database pages, the `operation-service` `/health` body (`"database":{"status":"up"}`;
     HTTP 200 alone is not enough) and the worker logs.
  5. Remove the old root only after Railway's cutover completes.

  If Railway switches early and queries fail with `self-signed certificate in certificate chain`, add the new root, or
  delete the variable and redeploy (TLS unverified, as before WS-19). More detail, if present on the machine: gitignored
  `davintrade-pre-launch-security-check-lists/WS-19-handoff-2026-12-16.md`.

- **Node 24.22.3 floor & Brotli guard (`e6fd6494`, 2026-11-12) — OPEN (Davin):**
  Details moved 2026-12-15 to [resolved-waiting-on.md](./history/resolved-waiting-on.md).
  **Open:** the gateway's first closed-bar cycle on its Dockerfile image; the first real `money-service` webhook
  deliveries (runbook B.4), also the launch-day 415 check; optional `zstd` refusal decision; draining seconds on the
  other three services (no variable, Railway default `0`, read 2026-11-30). Steps:
  [railway-services-deploy](../../docs/runbooks/railway-services-deploy.md).
- **Node.js security release of 2026-12-09, floor `22.24.0` / `24.24.0` — OPEN (Davin):** Railway is done (build logs of
  2026-12-25 pull `24.24.0`). **Open:** dev machines (computer 1 read `24.22.3` on 2026-12-25; computer 2 is on `24.24.0`, read 2026-12-27);
  the Vercel patch (not read); the chat VPS image (restore checklist below); `node_runtime_floors` in
  `security/security-inventory.yaml` still `24.22.3` / `22.23.5` (`security-override` PR).
- **pnpm CVE-2026-145650 (2026-12-08) — NOT AFFECTED, 1 read open (Davin):** Vercel and Railway install settings
  (computer 2 runs `10.34.9`, read 2026-12-27). Any move to pnpm 12 must be `>= 12.10.0`. [Details](./history/waiting-on-details-archive-2026-12-15.md).
- **Railway Config as Code cutoff 2027-01-01 — nothing has to move (Davin: optional):** after the first deploy past
  the cutoff, check the build log shows the Dockerfile and the worker still checks alerts. [Details](./history/waiting-on-details-archive-2026-12-15.md).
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
- **Stage B4 & calibration (2026-11-26) — OPEN:** MCD0 1.1.0 live, M5 `most_recent` since 2026-11-26. Open: measure
  MCD0 flag rates over several trading days (do not adjust thresholds on the first hour). Before B5: `draft-2`, SYN
  half-risk from the MCD3 modifier, M15 `non_b` breakdown, MCD3 288-bar window. No B4 `--write`. [Details](./history/waiting-on-details-archive-2026-12-15.md).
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
- **Build steps 2–7 rollout & approvals — CODE COMPLETE, FLAGS OFF:** unapplied migrations (`20261002000000`,
  `20261003000000`, `20261004000000`, `20261014000000`, `20261014010000`), live smoke tests, keys and config,
  native/counsel reviews, `knowledge-service` deploy (**behind the MCD0 gate above**). Per step: [details](./history/waiting-on-details-archive-2026-12-15.md).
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
- **Chat VPS restore checklist (paused; pgAdmin check, 3-in-1 rebuild, `WS-13`, `WS-23`) — OPEN (Davin):** in this order:
  1. Read [infrastructure.md](../architecture/infrastructure.md) and
     [contabo-chat-stack.md](../../docs/runbooks/contabo-chat-stack.md); run its §4 pgAdmin check FIRST, before touching
     containers. Any hit: stop.
  2. Mandatory 3-in-1 rebuild from `origin/main` per the
     [rebuild runbook](../../davintrade-webchat-stack/POST-SNAPSHOT-CHAT-VPS-REBUILD-RUNBOOK.md), so the VPS gets `WS-13`
     (strict HS256 chat JWT, no email claim), the Node `22.24.0+` / Alpine security floor and `WS-23` (15-minute cap on
     signed-in FREE/PRO sockets, `infra/contabo-chat-stack/apps/server/src/session-lifetime.ts`; the web app's reconnect
     fix `e32598b5` is already live). That runbook and `security/security-inventory.yaml` still say `22.23.5`: run the
     drift check with `--min-node-v22 22.24.0`.
  3. Re-create the `chat-api.davintrade.app` DNS A record (`<CHAT_VPS_IP>`), run the runbook's §5 checks, then the 2 live
     smoke tests in `davintrade-pre-launch-security-check-lists/WS-23-handoff-2026-12-16.md` (gitignored).
- **Empty `/pro/currency-index` chart on production (2026-11-28) — OPEN (Davin; gated on Thai Windows VPS):** the only
  producer of `currency_gold_indices` was never installed. Next: Phase 1 restore, then Lane 4 in the
  [2026-11-27 handoff](../../docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md). Optional pre-launch polish
  (honest empty/stale UI). Root cause and settled choices: [details](./history/waiting-on-details-archive-2026-12-15.md).
- **Terminal chart line alerts & live ticks (2026-11-28) — OPEN (gated on Thai Windows VPS and an open market):**
  Phase 3: no publisher of `prices:*` found while the UI says line alerts are live; Davin chooses 3A, 3B or 3C.
  Phase 4: verify the `rates[time]` offset; needs an ADR and security sign-off. Candlesticks resolved 2026-11-29.
  2026-12-25: the two-chart view can add, list and remove line alerts, and extend a trendline to the right, behind
  `NEXT_PUBLIC_LINE_ALERTS_ENABLED` (off by default: turn it on only once `prices:*` has a publisher). Also: the worker
  prices a sloped line by clock time, the chart draws it by bar count, so they differ across market closures.
  [Plan](../../docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md), [details](./history/waiting-on-details-archive-2026-12-15.md).
- **FREE drawing style edits (2026-12-25) — OPEN (Davin):** creation by FREE is refused (PR 669), but `PATCH` still
  lets FREE change the colour, width and text of a saved drawing. Shipped that way.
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
