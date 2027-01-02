---
type: Concept/BlockersAndTraps
status: active
severity: high
updated_at: 2027-01-02
tags: [blockers, deploys, migrations, verification, stack-c, stack-d]
related_docs:
  - ../architecture/database-traps.md
  - ./history/resolved-waiting-on.md
  - ./history/waiting-on-details-archive-2026-11-25.md
  - ./history/waiting-on-details-archive-2026-12-15.md
  - ./history/waiting-on-details-archive-2026-12-29.md
  - ./current-state.md
---

# Waiting on — open blockers and unverified items

Concise index of genuinely open items. When resolved, move to
[resolved-waiting-on.md](./history/resolved-waiting-on.md). Full verbatim pre-slim details
(snapshot 2026-11-25) are in [waiting-on-details-archive-2026-11-25.md](./history/waiting-on-details-archive-2026-11-25.md);
search it with `Grep` instead of bulk-reading.

> Before committing, run `node scripts/agents/check-operating-docs.mjs` (without `--tracked-only`) so relative
> links never break on `main`.

## Payments & Launch

- **Remittance Agent, before the program is switched on (2027-01-02) - OPEN (Davin):** on the remittance R2 bucket,
  CORS (`PUT` from the site; `content-type`, `if-none-match`) and a lifecycle rule deleting `remittance-staging/`
  after 1 day; `REMITTANCE_TICKET_SECRET` of 32+ characters, same on Vercel and Railway. **M4c:** admin view of late
  proofs; `riskTier = 'HIGH'` for editor software and paid-before-order ([handoff](../../docs/handoffs/remittance-m4b.md)).
- **Reseller problem cases, a code that does not work (2026-12-31) - OPEN (Davin):** merged and deployed ([PR #740](https://github.com/ripper7375/trading-alerts-saas-public/pull/740)),
  migration applied, `reseller_claim_enabled` off; the public texts are deployed ([PR #743](https://github.com/ripper7375/trading-alerts-saas-public/pull/743)). **A lawyer has not read
  the new `/privacy` paragraph on payment slips, which shows now.** Before the switch: clause 3.5, a browser walkthrough
  and a native read of the translations. Order in the [handoff](../../docs/handoffs/2026-12-31-reseller-problem-cases.md).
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
- **Free samples: before the link check and the automatic review go on (updated 2026-12-30) - OPEN (Davin):** merged
  ([PR #661](https://github.com/ripper7375/trading-alerts-saas-public/pull/661) and
  [PR #731](https://github.com/ripper7375/trading-alerts-saas-public/pull/731) to
  [PR #734](https://github.com/ripper7375/trading-alerts-saas-public/pull/734)), migration applied, both check switches
  off and `trial_abuse.mode` = `off`. The privacy text is published. In this order: (1) confirm
  `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are both set on Vercel, setting them together;
  (2) turn on `sample_code_link_check_enabled` alone and review what it records, then decide on
  `sample_code_link_check_enforce`; (3) open the new Admin screens in a browser; (4) set `trial_abuse.mode` to
  `shadow` with test accounts and review the findings; (5) check the database role of `operation-service` holds the
  privileges listed in `sample-action.store.ts` (`core_app` in `prisma/roles/roles.sql` does not yet; a missing one
  stops the job, which logs it); (6) only then `enforce`. A lawyer should read the consent, Privacy and Terms texts,
  and no native speaker has read the translations.
  The appeal form for suspended accounts uses the same two Turnstile keys.
- **User ban (updated 2027-01-02) - OPEN (Davin):** UB-1 to UB-6d are merged and deployed
  ([PR #754](https://github.com/ripper7375/trading-alerts-saas-public/pull/754) is the latest). Before any switch: a lawyer reads the new privacy texts. Detection: set
  `user_ban.mode` to `shadow` and check one test sample on the Watchlist tab. Sign-up restriction: `user_ban.identity_capture`
  on and left to collect, then `user_ban.signup_guard` = `shadow`, review the Blocked signups tab, only then `enforce`.
  Not recorded as tried in a browser or in Production: register and social sign-in with a switch on, the two new tabs, a
  partner ban, Terminate, the closure notice, an admin alert e-mail and the Stripe actions with the live key (confirm it
  has Subscriptions: Write). Non-English appeal and e-mail texts are unread drafts. The e-mail promises an answer within 3
  days as fixed text (edit it if `user_ban.sla.appeal_hours` changes); a user with no saved language gets English.
  `core_app` in `prisma/roles/roles.sql` has no grant on `OutboxEvent`: check before the service moves to that role. If a
  ban answers that the gate failed, send it again.
- **Search and AI discovery (2026-12-31) - OPEN (Davin):** after
  [PR #737](https://github.com/ripper7375/trading-alerts-saas-public/pull/737), submit the sitemap in Google Search
  Console and Bing Webmaster Tools; the non-English texts are drafts no native reader has seen.
- **PRO countdown meter (PR 622) - OPEN (Davin):** on in Production (2026-12-27: no `PRO_COUNTDOWN_ENABLED` on
  Vercel). Its 167 unit tests pass; the e2e spec, the manual checks and the legal reading of Reseller Agreement 8.2 are
  not done. Do them before launch, or set `PRO_COUNTDOWN_ENABLED=false`.
- **Reseller page hero (2026-12-28) - OPEN (Davin):** merged ([PR #717](https://github.com/ripper7375/trading-alerts-saas-public/pull/717)).
  The non-English texts are unreviewed drafts; the page with the program on was not checked. The `40% - 60% GP` figure
  is public again by Davin's decision and is fixed text (`reseller.landing.hero_step_margin_range`): edit it when
  prices change.
- **Marketing header ignores sign-in (2026-12-29) - OPEN (Davin, optional):** `MarketingNavbar` shows "Log In" to
  signed-in visitors too, while the landing hero hides "Try the 5-minute preview" from them, so the button seems to
  vanish for no reason. A used-up preview does not hide it. The signed-in view of `/redeem` was not opened.
- **Database backups (2026-12-27) - OPEN (Davin):** decide on a backup schedule before launch.
- **Reseller payments: withholding tax (WHT) - to build later (Davin, 2026-12-24), not in Phase 1:** nothing
  calculates or deducts it; a bonus is paid in full. Needed: per-payment calculation by income type and payee,
  deduction before transfer, the payee's tax ID, the WHT certificate (50 ทวิ), monthly filing and remittance to
  the Revenue Department, a ledger and reports. Ask the accountant first whether and at what rate it applies.
  The two admin payment screens say so (`WhtNotice`, `app/admin/resellers/_lib/ui.tsx`).
- **Reseller View Bonus v2 M4 (2026-12-23) - OPEN (Davin):** merged ([PR #641](https://github.com/ripper7375/trading-alerts-saas-public/pull/641)).
  Before `RESELLER_WISE_PAYOUT_ENABLED=true`: Pre-M4 (Wise Business USD batch groups) and a batch cancel tried in the
  Wise sandbox. [Handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m4.md).
- **Reseller View Bonus v2 M3 (2026-12-22) - OPEN (Davin):** merged ([PR #640](https://github.com/ripper7375/trading-alerts-saas-public/pull/640)).
  `RESELLER_YOUTUBE_API_ENABLED` and `YOUTUBE_OAUTH_*` stay unset until Pre-M3 closes (Google Cloud project, consent
  verification) **and** M0 amends v3.3 Clauses 5.2 and 5.5 plus the privacy policy.
  [Handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m3.md).
- **Reseller View Bonus v2 M2 (2026-12-22) - OPEN (Davin):** merged (PR #637), deployed, both switches off; new drafts
  stay v3.1 until Pre-M2 closes (3-phone benchmark, evidence bucket + CORS, paid `GEMINI_API_KEY`).
  [Handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m2.md).
- **Reseller View Bonus v2 M1 (2026-12-22) - OPEN (Davin):** on `main` (PR #627); still open: read the v3.3 wording.
  [Handoff](../../docs/handoffs/2026-12-22-reseller-view-bonus-m1.md).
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
- **Terminal ads TA-T5 release (updated 2026-12-29) — OPEN (Davin):** the code is on `main` (`26d77550`) and deployed,
  but `OUTBOX_PUBLISHER_ENABLED` and `MARKETING_DB_INGEST_URL` are not set on `operation-service` or its worker (names
  read 2026-12-29). Open: migrate `<MARKETING_DB>` (not verified), set them and the Meta variables, then the F-1 live
  test (waits for the DavinTrade LLC Meta portfolio, Pixel, token). Checklist: `TA-T5-report.md` §6.
- **dLocal retirement order (2026-11-23) — OPEN (Davin + Advisor):** dLocal declined a production account; sandbox
  only. Needs: post-dLocal payment method for 10 countries (proposed in the Stripe US order), 3-day trial / Renew-now
  fate, `DLOCAL_*` env vars, sandbox webhook, wording/OpenAPI. Footprint: `git grep -il dlocal`.
- **Owner's plan (2026-12-11):** form DavinTrade LLC himself, then move to Stripe US **before ads** (order below).
- **Stripe US migration order (2026-12-02) — PRE-DRAFT, not CONFIRMED, nothing executed (Davin + Advisor):** gates
  before DRAFT: (G1) LLC, EIN, US bank, activated account; (G2) Stripe's written support for the category; (G3)
  decisions D1–D7. **D2 (fixed INR/BRL prices) ⚠ NEEDS EXPLICIT SIGN-OFF (money).** Read first the gitignored
  `davintrade-stripe-US-wyoming-llc/` (`05`/`06`); [work packages](./history/waiting-on-details-archive-2026-12-15.md).
- **Skrill payment channel design (2026-12-07) — PRE-DRAFT, nothing executed (Davin + Advisor):** read
  `davintrade-skrill-payment/00` (gitignored) first. Gates: non-US seller of record, Skrill's written OK, static egress
  IP. D-S1, D-S2, D-S3, D-S6, D-S7, D-S11 are money/legal sign-offs; keep the prepaid machinery when retiring dLocal.

## Security, CI & Governance

- **Admin sign-in finding (2026-11-26) — OPEN (Davin):** read, not tested. Details are only in the gitignored
  `davintrade-pre-launch-security-check-lists/` (note dated 2026-11-26).
- **Checks on `main` (2026-12-27) — OPEN (Davin, optional):** ruleset `27789976` requires a PR and `merge-gate`.
  `Monitor Bundle Size` is not required, so over budget only turns it red; add it to block the merge. A wanted increase
  goes into `bundle-budget.json` in the same PR. On 2027-01-02 browser JavaScript was 4.08 of 4.1 MB, `.next` 79.47 of 80.
- **Load tests (2026-12-27) — OPEN (Davin, when there is a target):** the weekly run is skipped until the
  `STAGING_URL` secret and the `LOAD_TEST_SCHEDULE_ENABLED=true` variable are set.
- **Dependabot non-prod triage (2026-11-21) — WATCH OPEN (Davin):** the daily run of 2026-12-27 had `failed=0`
  (82 alerts remaining). Rotate `DEPENDABOT_TRIAGE_TOKEN` before 2027-03-23.
- **Security follow-up PRs (#511–#519, 2026-11-21) — OPEN (Davin):** `money-service` webhook watch at launch;
  optional `pgbouncer` check; read `node -v` on Railway, Vercel, chat VPS; keep
  `20261114000000_add_trendline_context_tables` unapplied (migration check fails on it, expected) until `F1`–`F5` are
  fixed and Davin approves; 6 major upgrades, checkout sync, pipeline blueprint deferred. [Details](./history/waiting-on-details-archive-2026-12-15.md),
  [checklist](../../docs/handoffs/2026-11-21-post-security-followup-checklist.md).
- **Pre-launch security remediation WS-1..WS-17 (2026-10-23..24) — OPEN (Davin):** Phase 0 ops items and the WS-1..15
  Deviations/deploy waves; check `PAYMENT_DETAILS_ENCRYPTION_KEY` and the backfill before affiliate writes. Plan:
  gitignored `davintrade-pre-launch-security-check-lists/`; [details](./history/waiting-on-details-archive-2026-12-29.md).
- **WS-19 Postgres root CA rotation (due ~2027-12-22, before 2028-02-20) — SCHEDULED WATCH (Davin):** the pinned
  `<PROD_DB>` root in `POSTGRES_CA_CERT` expires 2028-02-20. About 60 days before, follow the five steps in the
  [details](./history/waiting-on-details-archive-2026-12-29.md).

- **Node 24.22.3 floor & Brotli guard (`e6fd6494`, 2026-11-12) — OPEN (Davin):** the gateway's first closed-bar cycle
  on its Dockerfile image; the first real `money-service` webhook deliveries (runbook B.4, with the launch-day 415
  check); optional `zstd` refusal; draining seconds on the other three services.
  [Steps](../../docs/runbooks/railway-services-deploy.md).
- **Node.js security release of 2026-12-09, floor `22.24.0` / `24.24.0` — OPEN (Davin):** Railway is done (build logs of
  2026-12-25 pull `24.24.0`). **Open:** dev machines (computer 1 read `24.22.3` on 2026-12-25; computer 2 is on `24.24.0`, read 2026-12-27);
  the Vercel patch (not read); the chat VPS image (restore checklist below); `node_runtime_floors` in
  `security/security-inventory.yaml` still `24.22.3` / `22.23.5` (`security-override` PR).
- **pnpm CVE-2026-145650 (2026-12-08) — NOT AFFECTED, 1 read open (Davin):** Vercel and Railway install settings
  (computer 2 runs `10.34.9`, read 2026-12-27). Any move to pnpm 12 must be `>= 12.10.0`. [Details](./history/waiting-on-details-archive-2026-12-15.md).
- **Railway Config as Code cutoff 2027-01-01 — nothing has to move (Davin: optional):** after the first deploy past
  the cutoff, check the build log shows the Dockerfile and the worker still checks alerts. [Details](./history/waiting-on-details-archive-2026-12-15.md).
- **Credential clean-up leftovers (2026-10-31) — OPEN (Davin):** confirm 7 legacy password strings were never real,
  enable `secret_scanning_non_provider_patterns`, revoke old Vercel/Railway tokens, resolve Steps 7, 9, 10, and rotate
  `NEXTAUTH_SECRET` and `RESEND_API_KEY` before launch; [details](./history/waiting-on-details-archive-2026-12-29.md).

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
- **Centroid Watchdog D4 follow-the-drift (2026-11-25) — OPEN:** D4 (`98543acd7af9`) approved, deployment with a state
  re-seed not confirmed (`docs/handoffs/2026-11-25-watchdog-follow-review-followup.md`); webhook stays empty.
- **Terminal B hot standby & promote (2026-11-10..23) — OPEN (Davin):**
  Dry switch rehearsal passed 2026-11-21. Open: **Decision 1** (how RETUNING ends) before live promote / B5,
  auto-start policy after VPS reboot (runbook §9.8), and `install_services.bat` path comments.
- **Build steps 2–7 rollout & approvals — CODE COMPLETE, FLAGS OFF:** Production's migration history shows their
  migrations applied (the check of 2026-12-28 lists only `20261114000000` as pending; tables not inspected). Open: live
  smoke tests, keys and config, native/counsel reviews, `knowledge-service` deploy (**behind the MCD0 gate above**).
  [Per step](./history/waiting-on-details-archive-2026-12-15.md).
- **VPS push-worker & gateway items (2026-09-09..11):** confirm which gateway the VPS push worker targets; measure its
  throughput; address look-ahead bias on historical indicators; Decision Layer blocked
  (`v2_29_davintrade_decision_layer/` holds a blueprint, no code).

## Infrastructure, Database, Billing & UI

- **Chart Zoom, Phase D (2026-11-30) — OPEN, BLOCKED by `D7` (Thai Windows VPS, then Davin):** the Zoom menu stays off.
  Needs the VPS collector resumed, a fresh `M15` bar on Production and Davin's approval
  ([handoff](../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md), sections 9 and 12).
- **Chat VPS restore checklist (paused; pgAdmin check, 3-in-1 rebuild, `WS-13`, `WS-23`) — OPEN (Davin):** in order:
  the pgAdmin check of [contabo-chat-stack.md](../../docs/runbooks/contabo-chat-stack.md) §4 FIRST (any hit: stop), the
  3-in-1 rebuild from `origin/main` (Node `22.24.0+`), then DNS and smoke tests. Full steps: [details](./history/waiting-on-details-archive-2026-12-29.md).
- **Empty `/pro/currency-index` chart on production (2026-11-28) — OPEN (Davin; gated on Thai Windows VPS):** the only
  producer of `currency_gold_indices` was never installed. Next: Phase 1 restore, then Lane 4 in the
  [2026-11-27 handoff](../../docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md). Optional pre-launch polish
  (honest empty/stale UI). Root cause and settled choices: [details](./history/waiting-on-details-archive-2026-12-15.md).
- **Terminal chart line alerts & live ticks (2026-11-28) — OPEN (gated on Thai Windows VPS and an open market):** no
  publisher of `prices:*` found; Davin chooses 3A, 3B or 3C. Keep `NEXT_PUBLIC_LINE_ALERTS_ENABLED` off until there is
  one. Phase 4 needs an ADR and security sign-off.
  [Plan](../../docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md), [details](./history/waiting-on-details-archive-2026-12-29.md).
- **FREE drawing style edits (2026-12-25) — OPEN (Davin):** creation by FREE is refused (PR 669), but `PATCH` still
  lets FREE change the colour, width and text of a saved drawing. Shipped that way.
- **Database ledger & Wave 2 scaling (2026-09-01..10-24) — OPEN:**
  `20260214000000_rag_dual_memory` marked applied in `_prisma_migrations` with 0 tables created (execute
  SQL manually when needed); Redis T5 latency decision (Unit R); Unit P-operation & F4 push/review;
  gateway/money-service pool deadline orders undrafted.
- **Billing, e-mails & UI verification — OPEN (Davin):**
  - _Manage Subscription S1–S4:_ migration applied; check `STRIPE_PORTAL_CONFIGURATION_ID` (not read) and the
    authenticated checkout/portal review (S4 overlaps dLocal retirement).
  - _Disbursement payout settings (F83/F84):_ deploy + go-live checks; _15th indicator rollout_.
  - _Shared FX rates `REDIS_URL`_, _SystemConfig pricing deploy+test_, _Localized e-mails draft review_,
    _Chart-render 2 remaining items_, _Phase 12 handover prompt re-draft_, _`/help` & `/about` 404 on prod_,
    and pre-launch authenticated UI click-throughs (zh-TW, 18-batch locales, All Round Clock, sign-out, BI
    dashboards, `/settings/billing` FREE banner, Journey B).
