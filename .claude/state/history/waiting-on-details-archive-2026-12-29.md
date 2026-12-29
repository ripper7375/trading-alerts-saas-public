---
type: Concept/SessionHistory
status: archived
source: .claude/state/waiting-on.md (verbatim before the 2026-12-29 condensing)
tags: [history, blockers]
---

# Waiting-on details — snapshot 2026-12-29

Entries as they stood before they were condensed or updated on 2026-12-29 (only the relative link prefixes are
adjusted). The current status is in [waiting-on](../waiting-on.md); this file is not updated.

> **Commit bundle reminder:** Before committing `waiting-on.md` or `.claude/state/`, always stage their linked
> untracked files together — especially `docs/handoffs/2026-11-27-stack-d-handoff-and-vultr-cutoff.md` and
> [waiting-on-details-archive-2026-11-25.md](./waiting-on-details-archive-2026-11-25.md) — and verify with
> `node scripts/agents/check-operating-docs.mjs` (without `--tracked-only`) so relative links never break on `main`.

- **User ban (2026-12-27) - OPEN (Davin):** (1) affiliate and reseller accounts can be banned (PRs 709, 712), no
  partner ban tried yet; (2) set `UB_KEYRING` before UB-4 (e-mails, appeals); (3) Terminate is untried; (4) if a ban
  answers that the gate failed, send it again.

- **Reseller View Bonus v2 M4 (2026-12-23) - OPEN (Davin):** merged
  ([PR #641](https://github.com/ripper7375/trading-alerts-saas-public/pull/641)). Before `RESELLER_WISE_PAYOUT_ENABLED=true`:
  Pre-M4 (Wise Business USD batch groups), and try a batch cancel in the Wise sandbox (2026-12-27: the fix, claims
  released only on group `CANCELLED`, is tested against Wise's docs, not Wise).
  [Handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m4.md).

- **Reseller View Bonus v2 M3 (2026-12-22) - OPEN (Davin):** merged ([PR #640](https://github.com/ripper7375/trading-alerts-saas-public/pull/640)),
  migration applied to `<PROD_DB>`, Vercel live, Railway skipped. `RESELLER_YOUTUBE_API_ENABLED` and `YOUTUBE_OAUTH_*` stay unset until Pre-M3
  closes (separate Google Cloud project, consent verification) **and** M0 amends v3.3 Clauses 5.2 and 5.5 plus the
  privacy policy (batch approval pays on the API figure, decided 2026-12-22). See the
  [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m3.md).

- **Reseller View Bonus v2 M2 (2026-12-22) - OPEN (Davin):** merged (PR #637, `9c5ad15d`), migration applied to
  `<PROD_DB>`, deployed. Both switches stay off and new drafts stay v3.1 until Pre-M2 closes (3-phone benchmark,
  evidence bucket + CORS, paid `GEMINI_API_KEY`). See the
  [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m2.md).

- **Reseller View Bonus v2 M1 (2026-12-22) - on `main` (PR #627, `acf03f1e`):** still open: read the v3.3 wording;
  give `application.pg.spec.ts` a checksummed `wallet()`. See the
  [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m1.md).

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

- **Stripe US migration order (2026-12-02) — PRE-DRAFT, not CONFIRMED, nothing executed (Davin + Advisor):**
  Wyoming LLC and a Stripe US account (USD settlement); the live Thai account has no customers, so no data migration.
  Gates before DRAFT: (G1) LLC, EIN, US bank, activated account; (G2) Stripe's written support for the category;
  (G3) decisions D1–D7. **D2 (fixed INR/BRL prices) ⚠ NEEDS EXPLICIT SIGN-OFF (money).** Read first the gitignored
  `davintrade-stripe-US-wyoming-llc/` (`05`/`06`); decisions, work packages W1–W7 and unverified list:
  [details](./waiting-on-details-archive-2026-12-15.md).

- **Skrill payment channel design (2026-12-07) — PRE-DRAFT, nothing executed (Davin + Advisor):** gitignored folder
  `davintrade-skrill-payment/` (`00` = Davin's checklist, read first; inquiry `03` not sent). Gates: a non-US seller of
  record (D-S2: no new US merchants), Skrill's written OK, static egress IP. D-S1, D-S2, D-S3, D-S6, D-S7, D-S11 are
  money/legal sign-offs; the dLocal retirement order must keep the prepaid machinery. [Details](./waiting-on-details-archive-2026-12-15.md).

- **Dependabot non-prod triage (2026-11-21) — WATCH OPEN (Davin):** [PR #520](https://github.com/ripper7375/trading-alerts-saas-public/pull/520)
  cleared 5,408 non-prod alerts (90 live remain). 2026-12-23: Davin replaced `DEPENDABOT_TRIAGE_TOKEN` (90-day expiry)
  and run `51325453982` succeeded (`failed=0`, 91 live remain). Open: (1) confirm the daily run (`17 19 * * *` UTC)
  keeps `failed=0`; (2) rotate the token before 2027-03-23.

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

- **Credential clean-up leftovers (2026-10-31) — OPEN (Davin):**
  Confirm 7 legacy password strings in `docs/migration/claude-chat-example-conversation.md` were never real;
  enable `secret_scanning_non_provider_patterns`; revoke old Vercel/Railway tokens; resolve Steps 7, 9, 10;
  fix stale `NOT pushed` note wording on next code batch; and queue pre-launch rotation of `NEXTAUTH_SECRET`
  (Vercel Prod + `operation-service` + `money-service`) and `RESEND_API_KEY` (same 3 targets), which also existed
  in the retired `prisma-migration` service (`Services (0)` removed 2026-11-28; see
  [resolved-waiting-on.md](./resolved-waiting-on.md)).

- **Build steps 2–7 rollout & approvals — CODE COMPLETE, FLAGS OFF:** unapplied migrations (`20261002000000`,
  `20261003000000`, `20261004000000`, `20261014000000`, `20261014010000`), live smoke tests, keys and config,
  native/counsel reviews, `knowledge-service` deploy (**behind the MCD0 gate above**). Per step: [details](./waiting-on-details-archive-2026-12-15.md).

- **VPS push-worker & gateway items (2026-09-09..11):**
  Confirm which gateway the VPS push worker targets; measure push-worker throughput; address look-ahead
  bias on historical indicators; Decision Layer blocked (`v2_29_davintrade_decision_layer/` empty);
  (`railway-gateway` watch path is `/railway-gateway/**`, read 2026-11-26.)

- **Chat VPS restore checklist (paused; pgAdmin check, 3-in-1 rebuild, `WS-13`, `WS-23`) — OPEN (Davin):** in this order:
  1. Read [infrastructure.md](../../architecture/infrastructure.md) and
     [contabo-chat-stack.md](../../../docs/runbooks/contabo-chat-stack.md); run its §4 pgAdmin check FIRST, before touching
     containers. Any hit: stop.
  2. Mandatory 3-in-1 rebuild from `origin/main` per the
     [rebuild runbook](../../../davintrade-webchat-stack/POST-SNAPSHOT-CHAT-VPS-REBUILD-RUNBOOK.md), so the VPS gets `WS-13`
     (strict HS256 chat JWT, no email claim), the Node `22.24.0+` / Alpine security floor and `WS-23` (15-minute cap on
     signed-in FREE/PRO sockets, `infra/contabo-chat-stack/apps/server/src/session-lifetime.ts`; the web app's reconnect
     fix `e32598b5` is already live). That runbook and `security/security-inventory.yaml` still say `22.23.5`: run the
     drift check with `--min-node-v22 22.24.0`.
  3. Re-create the `chat-api.davintrade.app` DNS A record (`<CHAT_VPS_IP>`), run the runbook's §5 checks, then the 2 live
     smoke tests in `davintrade-pre-launch-security-check-lists/WS-23-handoff-2026-12-16.md` (gitignored).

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

- **Pre-launch security remediation WS-1..WS-17 (2026-10-23..24) — OPEN (Davin):**
  Full plan/checklists live in gitignored `davintrade-pre-launch-security-check-lists/`.
  Open: Phase 0 ops items, Deviations/deploy waves for WS-1..15 (`20261024000000`, `20261025000000`,
  `20261026000000` are already applied in prod per `main` CI check and on `davintrade-dev-db` 2026-11-28; check
  `PAYMENT_DETAILS_ENCRYPTION_KEY` + backfill status before affiliate writes), follow-up WS-8b **resolved** (deployed and smoke-tested 2026-12-16).

- **Node 24.22.3 floor & Brotli guard (`e6fd6494`, 2026-11-12) — OPEN (Davin):**
  Details moved 2026-12-15 to [resolved-waiting-on.md](./resolved-waiting-on.md).
  **Open:** the gateway's first closed-bar cycle on its Dockerfile image; the first real `money-service` webhook
  deliveries (runbook B.4), also the launch-day 415 check; optional `zstd` refusal decision; draining seconds on the
  other three services (no variable, Railway default `0`, read 2026-11-30). Steps:
  [railway-services-deploy](../../../docs/runbooks/railway-services-deploy.md).

- **Centroid Watchdog D4 follow-the-drift (2026-11-25) — OPEN:**
  Recency filter `d2d78f762cf0` live; D4 (`98543acd7af9`, 6 bars) APPROVED by the Advisor, not deployed: Davin
  still to confirm the deployment with a state re-seed
  (`docs/handoffs/2026-11-25-watchdog-follow-review-followup.md`); webhook stays empty.

- **Chart Zoom, Phase D (2026-11-30) — OPEN, BLOCKED by `D7` (Thai Windows VPS, then Davin):** the Zoom menu stays off
  in Production. Gate G-C passed 2026-12-01. Phase D needs all of: the Thai Windows VPS collector resumed; SQL 3 on
  Production, run while the market is open, showing the newest `M15` bar opened less than 30 minutes before; Davin's
  explicit approval of Phase D. Production candles have stood still since 2026-11-26
  ([handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md), sections 9 and 12).

- **Terminal chart line alerts & live ticks (2026-11-28) — OPEN (gated on Thai Windows VPS and an open market):**
  Phase 3: no publisher of `prices:*` found while the UI says line alerts are live; Davin chooses 3A, 3B or 3C.
  Phase 4: verify the `rates[time]` offset; needs an ADR and security sign-off. Candlesticks resolved 2026-11-29.
  2026-12-25: the two-chart view can add, list and remove line alerts, and extend a trendline to the right, behind
  `NEXT_PUBLIC_LINE_ALERTS_ENABLED` (off by default: turn it on only once `prices:*` has a publisher). Also: the worker
  prices a sloped line by clock time, the chart draws it by bar count, so they differ across market closures.
  [Plan](../../../docs/architecture/TERMINAL-CHART-OHLCV-ARCHITECTURE-AND-PLAN.md), [details](./waiting-on-details-archive-2026-12-15.md).
