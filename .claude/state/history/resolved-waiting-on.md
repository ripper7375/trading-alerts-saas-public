---
type: Concept/ResolvedBlockers
status: archived
source: CLAUDE.md '## Waiting on' items marked RESOLVED (L4896-L5317)
tags: [history, blockers, resolved]
---

# Resolved Waiting-on items

Blocks are verbatim copies from the pre-OKF `CLAUDE.md` (backup: `CLAUDE-480KB-PRE-OKF-BACKUP.md`, sha256 `ad804d40…68a1ef`, also in git history before this refactor). Each `<!-- CLAUDE.md Lx-Ly -->` comment gives the original line range. Order is the original file order (newest first, with some out-of-order ad-hoc entries).

Open items live in [../waiting-on.md](../waiting-on.md).

<!-- operation-service-password-budget-e2e-ci, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (fixed in `740fb99c`, merged as [PR #607](https://github.com/ripper7375/trading-alerts-saas-public/pull/607) at `2edb03d6`; the `NestJS Services CI / operation-service` job passed on the PR, run 50044183523, and `operation-service` verified on `main` the same day: `tsc`, build and `npm test -- --ci` exit 0, 1331 passed, 8 skipped).**
  What was open:
  **`operation-service` CI red on `users.password-budget.e2e.spec.ts` (2026-12-17) — OPEN (Davin):** fix built and verified locally on
  branch `fix/operation-service-password-budget-e2e` (spec only; see the 2026-12-17 `password-budget-e2e-ci-fix` entry in
  [current-state.md](./current-state.md)). Not committed or pushed. Needs Davin's approval to commit, push and open the PR to `main`; then read
  the `NestJS Services CI / operation-service` check on that PR and confirm it is green. The race did not reproduce locally, so only that
  CI run proves it. Do not touch PR #606 or `feat/reseller-architecture`.

<!-- verify-2fa-recovery-screens, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (pushed in `1bcc3acb`, `bfe83d4b`, `11ec21ac`; Davin's live Production smoke test passed on 2026-12-17, at `11ec21ac`. Railway built `operation-service` and its worker, `/health` answered `database.status = "up"`, and the worker logged `[alert-worker] running`).**
  What was open:
  **`/verify-2fa` recovery screens (2026-12-17) — OPEN (Davin):** committed locally (`1bcc3acb`, `bfe83d4b`), not pushed.
  After the deploy, on Production with 2FA on: a wrong code shows the attempts left; the fifth replaces the form with
  "Verification Step Expired"; after 10 wrong codes in 15 minutes the next sign-in step shows a countdown (that account
  cannot sign in until it ends).

<!-- password-change-attempt-budget, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (pushed in `881b5204`, `aa3a2581`, `9a417ff0`; Davin's live Production smoke test passed on 2026-12-17, at `11ec21ac`).**
  What was open:
  **Password-change attempt budget (2026-12-17) — OPEN:** committed locally (`881b5204`, `aa3a2581`), push with Milestone 2.
  After the deploy, check on Production: the sixth wrong current password at Settings > Account "change password" answers
  `Too many failed attempts`. It blocks that action for 15 minutes.

<!-- backup-codes-attempt-budget, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (pushed in `3458060a`, `20c37617`, `f62d5e95`; Davin's live Production smoke test passed on 2026-12-17, at `11ec21ac`).**
  What was open:
  **Backup-code regeneration attempt budget (2026-12-17) — OPEN (Davin):** on `origin/main` (`f62d5e95`); deployment not
  checked. Check on Production with 2FA on: the sixth wrong password at Settings > Security "regenerate backup codes"
  answers `Too many failed attempts`. It blocks that action for 15 minutes.

<!-- ws-18-terminal-console-check, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (Davin, live Production at `11ec21ac` (chart link fix `5688ec80`, `76c788ce`): `0` `connect-src` CSP errors on signed-in PRO `/terminal`, and the R2 image opens cleanly).**
  What was open:
  **WS-18 `/terminal` console check after the chart link fix is deployed (optional, Davin):** signed in as PRO in Chrome,
  confirm no `connect-src` CSP violation for the R2 chart address. `/admin/dashboards` and `/usage` passed 2026-12-17.
  Rollback of WS-18: revert `d7569d18`.

<!-- 2fa-disable-attempt-budget, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (pushed and deployed at `a7f10942`: `21dadc21` operation-service, `6b49ae30` web app. Davin's live
  Production smoke test passed: five wrong attempts were allowed and the sixth returned
  `Too many failed attempts. Please try again later.` The reset after 15 minutes was not part of his report).**
  What was open:
  **`2fa/disable` attempt budget (WS-8b Deviation 8(d), 2026-12-16) — committed, NOT pushed, OPEN (Davin):** push `main`
  (Vercel, `operation-service` and its worker deploy; `money-service` stays manual), then on a test account with 2FA:
  five wrong attempts on Settings → Security, the sixth says `Too many failed attempts`, wait 15 minutes, switch off works.

<!-- ws-18-signed-in-console-check, resolved 2026-12-17 -->

- **RESOLVED 2026-12-17 (Davin, live Production at `a7f10942`: `0` CSP violations signed in on `/admin/dashboards` and
  `/usage`. Signed-in PRO `/terminal` showed one `connect-src` violation: the chart download link was prefetched and the
  fetch followed its redirect to R2. Fixed by using a plain anchor in `5688ec80`; the check after that deploy stays in
  `waiting-on.md`).**
  What was open:
  **WS-18 signed-in/admin console sanity check (optional, Davin):** confirm `0` CSP console errors on signed-in
  `/dashboard` and `/admin` in Chrome — public Production pages already passed 2026-12-16. Rollback: revert `d7569d18`.

<!-- chart-zoom-gate-g-c, resolved 2026-12-01 -->

- **RESOLVED 2026-12-01 (Davin checked Production signed in: no Zoom menu, `M15 - M5` as before; Gate G-C passed; he
  authorized a documentation-only pull request for the Phase B and C records).**
  What was open:
  **Chart Zoom `H1`/`H4` backend, Gate G-C (2026-12-01) — OPEN (Davin):** [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557)
  is merged (`cbee4ab6`) and the signed-out Production checks pass. He still has to check Production signed in (no
  Zoom menu, `M15 - M5` as before), accept the gate, and say how the Phase B and C documents get committed
  (uncommitted in worktree `zoom-h1h4`) ([handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md), section 12).

<!-- chart-zoom-gate-g-b, resolved 2026-12-01 -->

- **RESOLVED 2026-12-01 (Davin accepted Gate G-B and authorized the merge; PR #557 merged as `cbee4ab6`).**
  What was open:
  **Chart Zoom `H1`/`H4` backend, Gate G-B (2026-12-01) — OPEN (Davin):** Phase B is run on the Preview: `B1` to
  `B6` and `B8` to `B10` pass; `B7` and the PRO news lines are not testable. Do not merge
  [PR #557](https://github.com/ripper7375/trading-alerts-saas-public/pull/557) before he accepts the table; Phase C
  needs his own yes ([handoff](../../../docs/handoffs/2026-11-30-zoom-h1-h4-backend.md), sections 8 and 12).

<!-- prisma-migration-retired, resolved 2026-11-28 -->

- **RESOLVED 2026-11-28 — Failing Railway `prisma-migration` project investigated and retired.**
  What was open: Railway project `prisma-migration` failed at build on every `main` push (`08fe44b8` log: Nixpacks
  detected Deno via `seed-code/lovable-mobile-app` and failed `deno cache components/affiliate/index.ts`), and its
  DB/secret contents were unknown.
  **How it closed:** Read-only Railway inspection on 2026-11-28 showed `prisma-migration` ran no migrations (it was an
  abandoned April/May 2026 Next.js copy using root `railway.json` / `nixpacks.toml`). Davin audited its 22 variables
  against the alias table: `DATABASE_URL`, `DIRECT_URL`, `POSTGRESQL_URI`, `REDIS_URL` all pointed to `<STAGING_DB>` /
  staging, `NEXT_PUBLIC_MT5_WS_URL` pointed to `https://localhost:5001`, `ADMIN_API_KEY` & `STRIPE_SECRET_KEY` were
  non-prod, and only `NEXTAUTH_SECRET` and `RESEND_API_KEY` matched Production. Disconnected GitHub source, then removed
  the service (`Services (0)`, `Volumes (0)`, `Buckets (0)` verified via Railway MCP; empty project shell harmless if
  kept or deleted). Pre-launch rotation of `NEXTAUTH_SECRET` and `RESEND_API_KEY` remains noted in
  [../waiting-on.md](../waiting-on.md); updated [railway-services-deploy.md](../../../docs/runbooks/railway-services-deploy.md).

<!-- login-callback-error-banner, resolved 2026-11-28 -->

- **RESOLVED 2026-11-28 — Login `/login?error=Callback` error banner ([PR #544](https://github.com/ripper7375/trading-alerts-saas-public/pull/544), `08fe44b8`).**
  What was open: `components/auth/login-form.tsx` landed silently on `/login` for `/login?error=Callback` (and other
  OAuth server/provider error codes) without displaying an error banner.
  **How it closed:** PR #544 (`12776243`, merged as `08fe44b8`) mapped `Callback`, `OAuthCallback`, `OAuthSignin`, and
  `OAuthCreateAccount` to the existing `'server'` error banner (`Something went wrong. Please try again later.`,
  already translated across all 19 dictionaries), with 6 new Jest tests in `__tests__/components/auth/login-form.test.tsx`.
  All 28 GitHub checks passed (`647` Jest suites / `21,635` tests local pre-push), Vercel Production succeeded (`08:51` UTC),
  and live checks on `davintrade.app` confirmed the banner displays on `/login?error=Callback` and stays hidden on `/login`.

<!-- preview-db-scope-and-oauth, resolved 2026-11-28 -->

- **RESOLVED 2026-11-28 — Vercel Preview DB scope conflict and Production Google/X OAuth verification.**
  What was open (verbatim summary): the `2026-09-09` note recorded Vercel `DATABASE_URL` as All Environments
  (previews hitting prod DB) and `DIRECT_URL` as Production-only, conflicting with Preview `809ixlxlg` logs hitting
  `davintrade-dev-db` on `2026-11-28`; also needed live Google/X OAuth verification on `davintrade.app/api/auth/session`
  after PR #543 (`4c22b6cc`).
  **How it closed:** Davin verified Vercel Environment Variables on `trading-alerts-saas-frontend` (2026-11-28): both
  `DATABASE_URL` and `DIRECT_URL` have been split into separate `Production`, `Preview`, and `Development` Secret entries
  since Oct 31 (confirming Preview queries `davintrade-dev-db`, not `<PROD_DB>`), and `NEXT_PUBLIC_AUTH_BRIDGE_ENABLED`
  is `Production`-only (`Added Aug 3`, unset on Preview/Development). Google OAuth (`FREE`) and X OAuth (`PRO`) both
  passed live on `davintrade.app/api/auth/session` (`id`, `tier`, `role` populated; `/dashboard` rendered matching tier).
  Updated [database-traps.md](../../architecture/database-traps.md). Only the optional `/login?error=Callback` UI banner
  decision remains in [../waiting-on.md](../waiting-on.md).

<!-- operation-service e-mail prices, resolved 2026-10-20 -->

- **RESOLVED 2026-10-20 (committed as `74797dbe` and pushed) — item (5) of the localized-e-mails entry of `waiting-on.md`.** What was open (verbatim): (5) operation-service still prints the PRO list price ($29 / $290) in its subscription and payment-failed e-mails (pre-existing, its outbox events carry no price; the SystemConfig guard does not scan it). Deploy order does not matter (the services are independent).
  **How it closed:** money-service puts `priceUsd` and `billingPeriod` in the `TIER_UPGRADED` and `PAYMENT_FAILED` outbox events, the operation-service consumer passes them to the e-mails, and `LEGACY_PRO_PRICE_USD` and the `monthlyPrice = 29` default are removed (newest entry of `current-state.md`). The services are no longer independent for these two events: money-service must be deployed first.

<!-- NestJS remediation plan review, P0 auth, resolved 2026-10-16 -->

- **RESOLVED 2026-10-16 — the P0 auth finding of the NestJS remediation plan review.** What was open (verbatim from the quick index of `waiting-on.md`): **P0, auth, needs Davin:** `FIXED_TEST_ACCOUNTS` in `operation-service` and in the monolith's still-registered `CredentialsProvider` accept hard-coded passwords for `admin@tradingalerts.com` in production and skip 2FA, and the production `/login` page shows them ("Quick Test Credentials", `components/auth/login-form.tsx:266-348`). Davin's production click-throughs use these accounts, so a fix needs a replacement (review §2; relates to F80). Also open: whether the monolith Stripe webhook endpoint still receives events next to money-service's (double-commission race, review §4.6). The plan goes back to the Advisor for revision (review §6).
  **How it closed:** the Advisor fixed it and Claude Code verified it in `bd67b30c` ("security(auth): remove fixed admin accounts, gate test accounts in prod, and hand off Tier 0-2 plan"): the two fixed admin accounts are gone from `operation-service/src/auth/auth.service.ts` and `lib/auth/auth-options.ts`, the other fixed test accounts work only in development, test and Vercel previews, and `components/auth/login-form.tsx` shows its "Quick Test Credentials" panel only in development and test. Production click-throughs use real database accounts. The Stripe-endpoint half of that item stayed open.

<!-- the two machine-local test failures, resolved 2026-10-14 -->

- **RESOLVED 2026-10-14 — the two machine-local test failures of the whole-repository run.** What was open (verbatim from the "still true" list in the step 6 part 4 item of `waiting-on.md`): **two tests of the whole-repository run fail on this Windows checkout for local reasons** (`__tests__/lib/engine4/levels.test.ts`: `zone_params.yaml` is CRLF here and its regex needs LF; `__tests__/pages/affiliate/statements.test.tsx`: the machine's default locale is `th-TH` and the test expects `July 2026`); not touched, Davin's call.
  **How it closed:** Davin fixed both and pushed them (commit `545de3f0`, "fix(tests): resolve machine-local test failures for Windows CRLF and system locale": it changes `__tests__/lib/engine4/levels.test.ts` and `app/affiliate/dashboard/statements/page.tsx`). His word in the chat: every test passes, and `type-check` and `test:quick` pass in the pre-push hook. The whole-repository run of build step 7 part 1 (403 suites, 12,780 tests, 2 failing) predates the fix.

<!-- build step 6 part 9, resolved 2026-10-14 -->

- **RESOLVED 2026-10-14 — build step 6 part 9 (the English base, "2day", the push).** What was open (from the quick index of `waiting-on.md`): the English base (`labelled/approval.json`) was PENDING and the Dockerfile's `gate replay --require-approved` refused until it was signed; the scope check refused "2day" (today) as the two-day timeframe; `main` was five commits ahead of `origin/main` because the push was denied by the permission classifier.
  **How it closed:** Davin said in the chat that he had read `labelled/review.md` and approved the English base; `approval.json` was written APPROVED, Davin, 2026-10-14 with `content_sha256` untouched (the sign-off had come inside the pasted order of part 10, so it was asked for first, as part 9's lesson says), and `gate build / check / replay --require-approved` and `gate labelled-review --check` exit 0; `2day` typed as one word is read as "today" in `lib/intake/text/scope.ts` (the labelled set keeps "todya" because its text is hashed); part 9 had been pushed between the sessions (`origin/main` equalled `main` at `77bdeaca` when part 10 began). Still open from that line: the live run, the native readers, the two `routing-v1` questions, the image build (see the part 10 line of [waiting-on](../waiting-on.md)).

<!-- build step 6 part 7, resolved 2026-10-13 -->

- **RESOLVED 2026-10-13 — build step 6 part 7 (the five areas and the readings).** What was open (verbatim from the quick index of `waiting-on.md`): (1) **read `corpus/review/_D1.md` and `_D2-MCD0.md` to `_D2-MCD3.md` and approve each area** by editing `corpus/approval/<area>.json` (`status`, `approved_by`, `approved_at`); the image build (`--require-approved`) fails until all five and D3 to D5 are approved · (2) the readings of the hand-off section 6, above all **Explain reads D1 only, so "what does MCD1_UP_IN_CORRIDOR mean?" never gets its playbook (0 of 32 under Explain, 32 of 32 under the other five intents)**, then the per-file tags with a declared state line, the UOEDT and LOEDT names from the repository, the added "Terms" section, the quoted thresholds, and "trend opposing bias" not being a CAUTIONARY cause · (3) unchanged: Railway (D3 A), the native readers (D14), the first image build, Python 3.11 on Linux · later: D3 to D5 (part 8), the labelled set and recall gate, with the candidate window measured again (part 9), the runbook and the architecture 4.6 amendment from 1,500 to 450 tokens (part 10, D17)
  **How it closed:** Davin approved the five areas (`corpus/approval/{D1,D2-MCD0,D2-MCD1,D2-MCD2,D2-MCD3}.json`: APPROVED, Davin, 2026-10-13, `content_sha256` untouched), kept `routing-v1` as approved (Explain reads D1 only; he and the Advisor will re-evaluate it in part 9's labelled evaluation, so no matrix version bump now) and approved readings 3 to 6 (UOEDT and LOEDT names, the "Terms the sensors use" section, the quoted thresholds, the CAUTIONARY causes) as built; the part 8 order also asked to re-measure the candidate window (done: worst rank 4 of 141, 40 stays).

<!-- build step 6 part 3, resolved 2026-10-13 -->

- **RESOLVED 2026-10-13 — build step 6 part 3 (the term list, the readings, the pushes).** What was open (from the quick index of `waiting-on.md`): (1) approve the English term list (hand-off Appendix A; edit `config/intake/review/terms/approval.json`, then `python scripts/intake/glossary_tool.py record`); (3) the readings of the part 3 hand-off section 6, above all the term count, the never-translated set, what "instant-prompt strings" means, the reason texts and the replies; (4) push `4bb61dec` (the digit-table test fix) and the part 3 commits.
  **How it closed:** Davin approved the 73-term English list (`approval.json` of area `terms`: APPROVED, Davin, 2026-10-12; `content_sha256` untouched; `glossary_tool.py record` had nothing to write because the term list has no per-form status, and `check` reports 20 areas, 1 approved, 19 pending, 0 problems) and approved all twelve readings as built, and the Italian "Ask AI Chart Analyst" key was translated ("Chiedi all'Analista Grafico IA"). `4bb61dec` and the part 3 commits were already on `origin/main` when the session began. Item (2), the native readers and counsel, stays open.

<!-- build step 6 part 2, resolved 2026-10-11 -->

- **RESOLVED 2026-10-11 — build step 6 part 2 (readings and push).** What was open (verbatim from the quick index of `waiting-on.md`): text intake and the scope check (`lib/intake/text/`, the seed `config/intake/glossary.v1.json`) BUILT and COMMITTED LOCALLY (`aefaf1b5`, 20 paths, not pushed); `tests.yml` installs PyYAML and jsonschema (`88019649`) and `main` is pushed through it; nothing deployed or migrated, no dependency, nothing wired, no model called; mutation check 1,126 mutants, 2 alive and equivalent · OPEN, Davin: (1) the readings of the part 2 hand-off section 6, above all the door's units and limits, the ambiguous-number rule, the removal of every invisible character and the strict scope ([hand-off](../../../docs/handoffs/2026-10-11-0230-step6-part2.md)) (2) push `aefaf1b5`, `d3eb05df` (a test-helper fix: the last push turned `Next.js CI (Progressive)` red because its runner's jsonschema 4.10 cannot follow the schemas' relative `$id`) and the docs commit (3) UNVERIFIED how production is deployed: `.github/workflows/deploy.yml` is invalid (it calls `tests.yml` with `uses:` and no workflow has `on: workflow_call`, so no job of it runs), and `E2E Tests` and `Check Production Migration Status` fail on every push; none of them was touched · next: part 3 (the real glossary, reason texts and fixed replies in 19 locales; Davin approves the English term list first) ·
  **How it closed:** Davin and the Advisor approved every part 2 reading as built (the door's UTF-16 limits, the ambiguous-number flag, the removal of every invisible character, the strict gold scope) and kept `d3eb05df`; `aefaf1b5`, `d3eb05df` and `adbc2200` were pushed (`88019649..adbc2200`, the pre-push hook passed). The push turned `Tests` and `Next.js CI (Progressive)` red on one test (the digit table on CI's newer Unicode); the fix `4bb61dec` is local and open in the part 3 item, and so are the `deploy.yml`, `E2E Tests` and `Check Production Migration Status` failures.

<!-- build step 6 part 1, resolved 2026-10-11 -->

- **RESOLVED 2026-10-11 — build step 6 part 1.** What was open (verbatim from the quick index of `waiting-on.md`): contracts, roster and locales (`lib/intake/`, `config/intake/`, `scripts/intake/build_roster.py`, `knowledge-service/config/registry-codes.json`) BUILT and COMMITTED LOCALLY (`577b0144`, 31 files by explicit paths, not pushed); the step 6 plan is APPROVED (D3, D4 and D5 option (A), every other decision as recommended); nothing deployed or migrated, no dependency, no route or UI; mutation check 967 mutants, 9 alive and equivalent · OPEN, Davin: (1) the ten readings of the part 1 hand-off section 6, above all the packet contract ([hand-off](../../../docs/handoffs/2026-10-10-2328-step6-part1.md)) (2) whether CI installs PyYAML and jsonschema: `tests.yml` has no Python step, so the roster drift check and the schema parity suite skip silently there (3) push `577b0144` and the docs commit · next: part 2 (text intake), no new answer needed ·
  **How it closed:** Davin and the Advisor approved the part 1 packet contract as built (his order of 2026-10-11); `tests.yml` got `setup-python` 3.11 and `pip install pyyaml==6.0.2 jsonschema==4.25.0` (`88019649`, CI run 38097048781 showed the roster drift check and the schema parity suites running); `main` was pushed through `88019649` after the pre-push hook passed (type-check, 335 suites, 8,509 tests). One consequence found afterwards: `Next.js CI (Progressive)`, a separate workflow on the image's own Python, ran the same suites with jsonschema 4.10 and failed; the helper fix is `d3eb05df` (local, open in the part 2 item).

<!-- CLAUDE.md L4939-L4957 -->

- **RESOLVED 2026-09-11 — the R2 chart-render path is DEPLOYED AND LIVE end to end.** Bucket
  `davintrade-renders` created private, five `R2_*` vars set in Vercel (Production) and redeployed,
  `MT5Renderer` registered under NSSM and uploading, both objects present and refreshing, and the
  PRO/FREE entitlement verified in a real browser. Full account in the 2026-09-11 ad-hoc entry at
  the top of this file. **Two things a later session still needs to know:**
  **(a) Bucket privacy is dashboard-confirmed, not script-proven.** The Definition of Done asked
  for it to be "verified by T4's public-access check, not assumed", and that literal wording is
  **not** met. The reason is worth keeping: **an unsigned GET against the S3 endpoint is refused
  even on a PUBLIC bucket** — R2's S3 API is never anonymous — so the check as originally specified
  would have passed on a public bucket and produced false assurance. Public read on R2 lives on a
  _different_ hostname (the managed `pub-<hash>.r2.dev` domain, or a connected custom domain).
  Davin confirmed in the dashboard that r2.dev is disabled and no custom domain exists. To close
  it properly, set `CF_API_TOKEN` (a Cloudflare API token with **Workers R2 Storage: Read**, a
  different credential from the S3 keys) and re-run `scratch/verify-r2.ts`, whose check 5c then
  answers definitively. Until then that check reports **UNPROVEN**, deliberately, rather than PASS.
  **(b) The renders are currently SYNTHETIC.** `MT5Renderer` reads
  `C:\Scripts\renderer\fixture.db`, a seeded fixture whose bars are dated around **9 June 2026**.
  Real candles wait on the `.ex5` rebuild (its own blocking item above). A June-dated axis on a
  downloaded PNG is the fixture, not a bug.

<!-- CLAUDE.md L4977-L4992 -->

- **RESOLVED 2026-09-11 — the MQL5 recompile and VPS deployment are DONE.** This entry stood as the
  top blocking item from 2026-09-09, warning that the 10 statistic-emitting binaries were a build
  behind the EDT Quality Metrics blocks added at 14:52–14:54. **That is no longer true.** Davin
  compiled all 13 indicators **plus** `EconomicCalendarExport_v2_29.mq5` natively in MetaEditor on
  the Windows Server 2022 VPS with 0 errors, and committed the binaries (`aa0335ae`).
  **Re-verified here, not taken on trust:** every one of the **15** `.mq5` sources in `mq5/` now has
  an `.ex5` **newer than its source** — 0 missing, 0 stale, by direct mtime comparison. The
  collector, schema and push worker are deployed and `MT5Collector` / `MT5PushWorker` /
  `MT5Renderer` all run under NSSM.
  **Worth keeping from the original entry, because the hazard it described was real and is the
  thing to check if this ever regresses:** a stale binary here **hides itself**. The pipeline looks
  entirely healthy — timestamps correct, cycles validating, `indicator_statistics` rows genuinely
  written — while every new statistic field is NULL, because an old-format `_Statistic.txt` lacks
  those sections and the parser correctly reads _missing_ as NULL rather than 0. Nothing errors.
  **So after any future indicator rebuild, confirm a fresh `_Statistic.txt` actually contains an
  `[EDT CHANNEL]` section before trusting a green cycle.**

<!-- CLAUDE.md L4993-L5022 -->

- **RESOLVED 2026-09-09 — the four pending migrations are applied to PRODUCTION, and the
  database picture is now settled for good.** Davin applied them with
  `prisma.production.config.ts` against `<PROD_DB>`; verified afterwards:
  `market_data_v6` present with 90 columns (`best_fit_a` ×8, `best_fit_b` ×8), `cycle_id` and
  `collected_at` both `NOT NULL`, `indicator_statistics` + `indicator_configs` created,
  `UserAppearance.theme` default `'light'`, 19 migrations recorded with **0 failed** — and the
  live data untouched (24 users / 2 accounts / 5 payments / 1 commission / 2 alerts, identical
  before and after).
  **The database question that consumed most of the day, settled with evidence:**
  - **`<PROD_DB>` is production.** Confirmed three ways: `railway-gateway`'s
    `DATABASE_URL` resolves to `postgres.railway.internal` (this service's private address); it
    holds 39 app tables with 7 months of real activity (2026-01-22 → 2026-08-15); and it carries
    the `User.profile` column, the exact fix that made live OAuth work on 2026-09-01.
  - **`<STAGING_DB>` is a staging clone.** Full app schema including `User`,
    49 tables, `market_data_v6` present but **0 rows**. It is what `.env.local` points at.
  - **Production had never had `market_data_v6` at all.** `20260705000000_add_market_data_v6` was
    recorded `applied` with **`steps=0`** on _both_ databases — i.e. marked applied without
    executing. The table was created here for the first time on 2026-09-09 by running that
    migration's SQL directly via `prisma db execute`, which made the recorded state true without
    any migration-history surgery. **This is the fourth instance of the `db push`-bypassing-
    migration-history drift class** the 2026-09-01 entry documented three times; it now warrants a
    real audit rather than another one-off note.
  - **Corollary worth internalising: the v6 pipeline has never written a row to Postgres.** The
    gateway was pointed at a database with no `market_data_v6` in it. Every other symptom lines up
    — `completed 0` on the queue for days, the `.ex5` never redeployed, the timestamp bug sitting
    unfixed as the "#1 gating item" for two years.
  - **Methodological note that cost real time:** `maglev` and `turntable` are Railway's _shared_
    TCP proxy hostnames — many services sit behind each, and the **port** identifies the service.
    Reasoning about which project owns an endpoint from its hostname is unsound. Read the
    service's own Settings → Networking panel.

<!-- CLAUDE.md L5023-L5034 -->

- **RESOLVED 2026-09-09 — Postgres superuser password rotated after exposure.** The credential
  appeared in screenshots during the migration work. Rotated end to end and verified: all three
  referencing services reconnected, `/affiliate/leaderboard` (which hits Prisma per request)
  returns 200. Full procedure, including the five gotchas that actually bit, is now a runbook:
  `docs/runbooks/rotate-postgres-credentials.md`. The two worth knowing here:
  **services do NOT auto-restart when a referenced variable changes** — they must be redeployed,
  and a large `uptime` in a health response is how you spot one that hasn't — and **a placeholder
  in an instruction can be executed literally**: the password was briefly set to the string `NEW`
  because a command used `'NEW'` as a stand-in. Prefer `\password`, which has no placeholder.
  Also mapped and recorded: three separate DB passwords exist (`postgres`, `core_app`,
  `money_svc`); the pgbouncer userlist contains only the latter two, so rotating `postgres` does
  **not** touch pgbouncer and does **not** affect `money-service`.

<!-- CLAUDE.md L5048-L5077 -->

- **RESOLVED 2026-09-09 — staging project audited and the dead monolith service deleted.** The
  project **named** "postgre for staging" (`ce1d2134-…`) turned out to hold a **full duplicate
  stack**, not just a database: `Postgres` (= `turntable`, the local-dev DB both `.env` and
  `.env.local` point at), a second `railway-gateway`, `Redis`, and
  `trading-alerts-saas-public` — a deployment of this repo.
  **`trading-alerts-saas-public` deleted** after a full examination, every check pointing the same
  way: **20 deployments, all FAILED, never once succeeded** (created 2026-09-04); its URL served
  404; `volumes: []` so no state; source was this GitHub repo so nothing unique lived on it; no
  custom domain; no tracked file referenced its hostname; and the only Railway references to it
  were the auto-injected `RAILWAY_SERVICE_TRADING_ALERTS_SAAS_PUBLIC_URL` sibling variables. Its
  sole effect on the world was **a failed build on every push to `main`** — it was GitHub-connected
  to this repo with no watch paths, so several of today's own pushes triggered failures there. Four
  hand-configured variables were lost with it (`NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `POSTGRESQL_URI`,
  `REDIS_URL`), all trivially reconstructable; the secret signs sessions for an app that never
  started.
  **Deletion confirmed by two independent probes**, not by a success message: the service vanished
  from the listing, **and** `RAILWAY_SERVICE_TRADING_ALERTS_SAAS_PUBLIC_URL` disappeared from all
  three siblings (Railway strips it only on a real delete). Production verified unaffected
  afterwards — gateway `healthy`, `/affiliate/leaderboard` 200.
  **Two process lessons, both of which produced a false "done" today:**
  1. **`railway service delete` via CLI reported an ambiguous decode error while actually
     failing.** Probably 2FA in non-interactive mode (the CLI here is 5.27.0, several versions
     behind). Never treat a CLI mutation as done without re-probing the object.
  2. **The Railway UI stages destructive changes and requires the "Apply N changes → Deploy"
     button.** Clicking "Remove" only marks the service `Removed — Service will be deleted`. This
     is the _same_ pattern as the 2026-08-31 Root Directory incident already in this file.
     **The database itself was deliberately kept** — it is the local dev DB and the only migration
     rehearsal target, which today proved worth having. Recommended follow-up: **rename** the project
     to something honest (`davintrade-dev-db`), since the misleading name is what caused three
     sessions to misread the topology, and deleting it would break local development.

<!-- CLAUDE.md L5082-L5091 -->

- **RESOLVED 2026-09-09 — `railway-gateway` could not build at all.** `NODE_ENV=production` made
  npm omit devDependencies, while the build needs them: first `@nestjs/cli` (`sh: 1: nest: not
found`, exit 127), then `@types/express`/`@types/compression` (TS7016). It had been broken for
  hours behind a warm build cache and only surfaced when enough rebuilds ran. **This blocked the
  password rotation** — a service that cannot deploy cannot pick up a new credential. Fixed by
  matching the two sibling services: `@nestjs/cli` moved to `dependencies` (as in
  operation-service and money-service) plus a `nixpacks.toml` mirroring operation-service's
  (`NPM_CONFIG_PRODUCTION=false`, explicit install/build phases). Commits `60dd7edc`, `b327f997`.
  **General lesson: any redeploy can surface an unrelated latent build failure**, so confirm a
  service can deploy _before_ depending on a redeploy to carry a change.

<!-- CLAUDE.md L5140-L5144 -->

- **RESOLVED 2026-09-09 — centroid EDT fractal source / unreproducible certification.** Dissolved
  rather than fixed, by removing the Python calculation split entirely: there is no longer a
  Python EDT stage to use the wrong fractal source, and no port to certify. The finding is
  preserved in `FIELD-CONSISTENCY-AUDIT-v2_29.md` §5 and carried forward as an open bug to fix
  **first** if the calc stack is ever revived. Original entry follows for context:

<!-- CLAUDE.md L5145-L5161 -->

- **~~MAJOR — centroid EDT fractal source: certification unreproducible, production may use the
  wrong fractal source~~** (2026-09-09 field-consistency-audit session) — `golden_certification.py`
  crashes on every centroid variant (`TypeError: CentroidRegressionParams.__init__() got an
  unexpected keyword argument 'fractals'`), empirically reproduced against real M5/M15 data;
  confirmed via full `git log` that `centroid_regression.py`'s `calculate()` has never accepted a
  `fractals` override, so it has always self-detected fractals from raw OHLCV highs/lows — the
  exact approach `CERTIFICATION.md`'s own "Production rule" says was tested and rejected in favor
  of the staged `horiz_high_map`/`horiz_low_map` columns. Production's `calculate_stage()` is
  wired the identical self-detecting way (confirmed by reading the exact call site). This means
  the M15 50/50 / M5 39/50 "CERTIFIED" verdict for every centroid variant's Base_FL/UOEDT/LOEDT
  is stale, unreproducible evidence, and the EDT values currently live in production may not be
  the ones actually certified. Needs Davin's decision: restore fractal-injection support and
  re-certify against real MT5 data, or formally revise `CERTIFICATION.md`/the blueprint's own
  §6.4 to accept self-detected fractals as the intended design. Full detail:
  `backend-stack-c/1_EA-and-backfill-worker-on-contabo-vps/v2_29_data_pipeline_architecture/
FIELD-CONSISTENCY-AUDIT-v2_29.md` §5. Not something this Executor can resolve unilaterally — it's
  a correctness judgment call on certified trading math, not a naming/type/nullability fix.

<!-- CLAUDE.md L5162-L5169 -->

- **RESOLVED 2026-09-09 — `market_data_v6` provenance NOT NULL migration applied.**
  `20260909000000_market_data_v6_provenance_not_null` tightens `cycle_id`/`collected_at` to
  `NOT NULL`, matching `sqlite_schema_v6_xauusd.sql`'s own constraint and `promote_cycle()`'s
  actual (always-populated) behavior. It went in as part of Davin's `migrate deploy` run rather
  than after the recommended `SELECT COUNT(*) ... WHERE cycle_id IS NULL OR collected_at IS NULL`
  pre-flight — but the check turned out to be belt-and-braces: `SET NOT NULL` errors out if a
  single violating row exists, so a clean apply proves there were none. **Subject to the same
  staging-vs-production question as the item above.**

<!-- CLAUDE.md L5245-L5251 -->

- **RESOLVED 2026-09-01:** OAuth `error=Callback` — see the two same-day ad-hoc entries above.
  Root cause was untracked schema drift (`User.profile`, then a second layer:
  `MarketingAsset`/`MarketingAssetStatus`/`MarketingAssetCategory`), not the apex/www cookie theory
  the first entry chased — that fix stayed in as valid hardening but wasn't the active cause.
  Davin confirmed live, in his own browser, that both Google and Twitter/X sign-in now work.
  **LinkedIn was never actually tested** (Davin's original report and every live check this session
  ran only covered Google/Twitter/X) — flagged in case it still needs its own confirmation pass.

<!-- waiting-on.md, resolved 2026-10-01 -->

- **RESOLVED 2026-10-01 — replica v3 is tracked.** The MCD3 fixture for replica v3 (the only real consolidated trend) names
  `market_data_v6_replicated_v3.xlsx` by SHA-256; Davin committed the workbook (with v2, v4 and the replica batches) in `dde1420e`
  "01102026_15:20". The committed blob's SHA-256 (`cce23cda…0bffd`) equals the one in `fixtures/2026-09-28T1415Z.source.md`; the v4
  and v1 hashes match too. Original item, text as it stood:
  - **MCD3 fixtures need replica v3 tracked (2026-10-01).** `market_data_v6_replicated_v3.xlsx` (2 MB) and `_v2.xlsx` are
    untracked; the v3 fixture (the only real consolidated trend) names it by SHA-256 in `fixtures/2026-09-28T1415Z.source.md`.
    Until Davin commits it, the provenance and equivalence tests skip the v3 parts in a fresh checkout. The kit also writes an
    absolute `D:/...` workbook path into `<slot>.source.md` for a workbook outside the engine folder (v3 and v4, as for MCD1 and
    MCD2); the SHA-256 is what matters.

<!-- session 2026-10-01 mcd3-p6 -->

- **RESOLVED 2026-10-01 — MCD3 envelope size: Davin approved a ceiling of 670 tokens (A22).** Moved here from `waiting-on.md`. The independent check (task P6) added that with the candidates of live data (every variant populated, architecture review A3) the seven consolidated states are 624 to 632 tokens even when VALID and the worst case is 656 (two upstream cautions and RETUNING); MCD1 (392) and MCD2 (386) stay far below, so the three-sensor worst case is about 1,430 of 2,000 (ADR-048). The manifest A22 reads "Pass (Approved by Davin: derived dual-horizon ceiling <= 670 tokens)" and two `test_t12_*` tests pin the ceiling. The original item, verbatim:

  > - **MCD3 envelope size (2026-10-01, task P3): the real CAUTIONARY readings are 607 and 611 tokens, over the standard's
  >   600 ("should").** The plain real envelopes pass (515, 550, 587). Two 64-character `config_hash` values cost about 72
  >   tokens and are mandated; six levels about 132; the commentary about 124; `details` about 77. Options for Davin, none
  >   applied: accept; shorten templates T01 to T07 (about 35 tokens); drop the two trend words from `details` (about 15).
  >   Manifest `mcd3-manifest-work-completion.md` A22 and §7; pinned below 650 by a test.

<!-- moved from waiting-on.md on 2026-10-01 (task P7) -->

- **RESOLVED 2026-10-01 (task P7, MCD2 and MCD1 2.0.1; hand-off [2026-10-01-1453-p7b-mcd2-mcd1.md](../../../docs/handoffs/2026-10-01-1453-p7b-mcd2-mcd1.md)).**
  MCD2's window is now `min(T_EDT − 1, 288)` closed bars and a channel under 48 closed bars is INVALID + `INSUFFICIENT_BARS`; MCD1 requires the
  channel to hold `N_micro` closed bars (`T_EDT − 1 ≥ N_micro`, else INVALID + `INSUFFICIENT_BARS`). Parameter `t_edt_open_bar_rows` = 1; decision entry
  ADR-083 (Proposed). The item, verbatim as it stood:

  > - **MCD2 and MCD1 windows reach one bar before a short channel (2026-10-01) — simulated, open, not fixed.** The
  >   committed MCD2 reads `max(48, min(T_EDT, 288))` closed M5 bars. Because `T_EDT` counts the forming bar (item above),
  >   an M5 channel with `T_EDT` 49 to 288 has only `T_EDT − 1` closed bars with a channel, so MCD2's tier 2 reads a null
  >   and ends INVALID + `DISCONTINUITY`; MCD1 does the same at `T_EDT` ≤ 96 (its window floor). Simulated on the v1
  >   bundle (`T_EDT` 289 and above VALID; 288 and below INVALID); **no replica triggers it** (smallest real `T_EDT`
  >   is 314, the v3 fractal), but live fractal channels can be short, and MCD3 would then see
  >   `UPSTREAM_UNAVAILABLE:MCD2`. MCD3's window is `T_EDT − 1` and is not affected. The fix is a PATCH to MCD2 and
  >   MCD1 (window = `min(T_EDT − 1, cap)`, no fixture changes): task P7, Davin's call. Hand-off:
  >   [2026-10-01-0703-mcd3-p2.md](../../../docs/handoffs/2026-10-01-0703-mcd3-p2.md) §7 item 2. **Davin deferred the P7 patch until after
  >   the MCD3 stage-3 sign-off (2026-10-01); he granted that sign-off the same day, so the patch is now the next task.** A background-task chip for it was offered and left open.
  >   **Part (a) of P7 is written (2026-10-01):** a "Change 2026-10-01" section in `mcd2/concept.md` and `mcd1/concept.md` (PATCH, 2.0.1;
  >   no fixture output moves; fixtures' smallest `T_EDT` is 314 on M5 and 500 on M15). It waits for Davin's confirmation, with one question
  >   first: `min(T_EDT − 1, cap)` applied literally also drops the 48-bar (MCD2) and 96-bar (MCD1) floors, so the sections keep them as
  >   minimums (INVALID + `INSUFFICIENT_BARS`). Hand-off: [2026-10-01-1435-p7a-mcd2-mcd1.md](../../../docs/handoffs/2026-10-01-1435-p7a-mcd2-mcd1.md).

<!-- session 2026-10-02 step2-part10 -->

- **RESOLVED 2026-10-02 (build step 2 part 10) — how RETUNING can end on the real pipeline.** As it stood after part 9: _"The ordered definition of the re-push count can never reach 0 on the real
  collector (it re-queues the whole window every cycle), so RETUNING would not end; Davin decides before step 3 reads the flag."_ The cause: `promote_cycle()` rewrites every bar of the window with
  `INSERT OR REPLACE` and does not list `synced_at`, so after every cycle all of the roughly 3,000 M5 rows are unsent again, and the manifest is built right after the cycle's newest bars were sent. The sender's
  `repush_rows_unsent` (unsent rows older than `slot - 300`) was therefore about 2,700 or more in every manifest, never 0, promote or not (pinned by
  `test_the_collectors_full_requeue_leaves_the_whole_window_unsent_at_manifest_time`).
  **Resolution:** Davin chose Option A in the part 10 order. The gateway counts, while a symbol is RETUNING, the M5 rows of the window (`slot - 3000 * 300` to the slot) in `market_data_v6` whose `cycle_id` is below the
  promote cycle's `m5_collection_cycle_id`; at 0, the first manifest that is verified (READY) ends it and a `RETUNE_COMPLETE` event is written. The sender's field stays as a diagnostic. ADR-015 was amended in place
  and STACK-D-ARCHITECTURE.md section 1.6 item 2 changed with it. Also gone with it: part 9's note that a sender without the count never ends a RETUNING, so a promote between the gateway deploy and the VPS file
  deploy is harmless now. **Still open from it:** Davin to confirm the one-step reading of "followed by one verified manifest" (hand-off `2026-10-02-1300-step2-part10.md`, decision 1).

<!-- build step 3 part 1 questions, settled 2026-10-03 -->

- **RESOLVED 2026-10-03 (Davin) — build step 3 part 1 questions** (the Python cycle runner, `docs/handoffs/2026-10-02-2359-step3-part1.md` section 6): (1) a CAUTIONARY MCD0 marks nobody, option (a) as built: only a VALID MCD0 defect propagates
  (`PROPAGATING_STATUSES` in `inheritance.py`); (2) both extra flag rules stay (no MCD above an MCD it reads, no channel MCD above MCD0); (3) a guard failure stays INVALID with `EVALUATOR_ERROR` (no new reason code);
  (6) the bundle sizing is accepted: 1.1 to 1.7 GB compressed for 90 days (build step 3 part 2 measured 1.14 to 1.79 GB from the real fixtures). **Carried, still open:** (4) whether a gate needs checklist items 7 and 8 (so whether MCD0 can reach `live`):
  Davin will formalise gate applicability in steps 4 and 6; (5) per-MCD rollback is a commit and a gateway deploy (flags in the committed `worker_config.yaml`); an optional env override is for part 4.

<!-- build step 3 part 2 questions, settled 2026-10-03 -->

- **RESOLVED 2026-10-03 (Davin) - build step 3 part 2 questions D1 to D6** (the sensor tables, `docs/handoffs/2026-10-03-0050-step3-part2.md` section 6), all approved as built: (D1) the table shapes (`cycle_slot` as unix seconds Int, snake_case
  timestamps, `config_hash_key` as the canonical JSON string of the envelope's `config_hash`, all the audit and version columns kept); (D2) the JSONB copy of the envelope stays beside `envelope_json`; (D3) `mcd_outputs` has no retention (kept
  indefinitely), and **part 4 owns the 90-day cleanup of `market_cycle_inputs`: delete where `cycle_slot < now - 90 days` after each cycle**; (D4) the six measured columns of `state_statistics` stay nullable behind the n >= 30 CHECK, and
  `opposing_level_rate` stays NULL until step 4; (D5) append-only by key, not by trigger; (D6) the two extra CHECKs stay. The migration `20261003000000_add_sensor_tables` is therefore final as a file; it is still NOT applied (B0).

<!-- build step 3 part 3 questions, settled 2026-10-03 -->

- **RESOLVED 2026-10-03 (Davin) - build step 3 part 3 decisions** (the cycle inputs loader, `docs/handoffs/2026-10-03-0215-step3-part3.md` section 6): (1) the bundle carries the columns the evaluators read, not 33 on every bar (the last closed bar of each timeframe carries every candidate),
  approved as built; (2) the M15 cover rule in `closed-channel.ts` stays; (3) **option (a)**: `mcd_worker/cli.py` and `cycle_runner.py` return `bundle_canonical_json` and the worker stores that exact Python-serialised text in `market_cycle_inputs.bundle_gz`
  (built in part 4); (4) Q13 confirmed as built (refusal only when both timeframes USE the same source under two tunings); (5) the `closed_bars_digest` check is deferred to the Phase B live measurement. Decision 6 (M15 left out when its cycle is not READY) was not answered and stays as built.

<!-- build step 3 part 4 decisions, resolved 2026-10-03 -->

- **RESOLVED 2026-10-03 — Davin's decisions on the part 4 hand-off (build step 3, the sensor worker), as built.** (1) a skipped job is recorded in the job's return value and a log line, no table; (2) the reading of a cycle that cannot be loaded is STALE with the kit's `DATA_STALE`, no kit change; (3) and (4) the worker writes nothing when every MCD is off, and the retry window is 2 s then 6 s; (5) the three edits to `app.module.ts`, `package.json` and `.env.example` are confirmed; (6) the engine reaches the Railway image through the plan's `sync-sensor-kit.js` (a copy of the engine inside the gateway package), option (a), a Phase B task, nothing in part 5; (7) and (8) Ajv `strictTypes: false` stays and `runner_version` stays 1.0.0. The text of the open list, as the part 4 session left it:

  Open then, all Davin's: (1) a skipped job is recorded in the job's return value (Bull keeps 100) and a log line, not a table; (2) a cycle that cannot be loaded gets STALE readings with the kit's `DATA_STALE`; (3) every MCD off writes nothing; (4) retry window 2 s then 6 s, then STALE; a READY row that
  appears after the STALE rows are written is never evaluated; (5) confirm `app.module.ts`, the `sync:mcd-output-schema` script and `.env.example`; (6) engine in the Railway image; (7) Ajv `strictTypes: false` for the kit's schema, or a PATCH to the schema; (8) `runner_version` stays 1.0.0;
  (9) `test/sensor-tables.pg.spec.ts` "the retention delete is served by the cycle_slot index" depends on planner statistics (fails on a table that has held rows, passes on a fresh one; the real cleanup uses the index on a populated table); (10) part 3's decision 6.
  Items (9) and (10) were not addressed in his reply and stay open as built (see [waiting-on](../waiting-on.md)).

<!-- build step 3 part 5 decisions and the plan's Q9 b answers, resolved 2026-10-03 -->

- **RESOLVED 2026-10-03 (Davin) - build step 3 part 5 decisions (replay and determinism, `docs/handoffs/2026-10-03-0830-step3-part5.md` section 6), all confirmed as built.** (1) all six replay verdicts stay, including `STORED_READING_CORRUPT` and
  `NOT_REPLAYABLE` with its cause; (2) a tampered bundle ends the replay before the Python runner starts; (3) to (6) the JSON round trip of the stored text, the temporary configuration that carries the stored flags, the fixture hash comparison and the
  read-only `--db` stay as built; (7) part 4's carry-forwards: item 9 (the planner-dependent index-use test of part 2) is taken up in part 7, and item 10 (part 3's decision 6) stays as built, the M15 reading is left out, and the cycle STALE, when its cycle is
  not READY. **Plan Q9 (b), the arithmetic of `state_statistics`, answered the same day:** the reference price is the close of the last closed M5 bar at the slot (`last_closed_bar.close`, the bar opened at T - 300); the forward move at the horizon H
  (2 h = 24 M5 bars, 12 h = 144) is `P_horizon - P_ref` for LONG and NEUTRAL / STAND_ASIDE (raw), `P_ref - P_horizon` for SHORT, in USD per ounce; the spread is the first and third quartile beside the median; the adverse excursion, never negative, is
  `max(0, P_ref - min(low))` for LONG, `max(0, max(high) - P_ref)` for SHORT and `max(|P_ref - min(low)|, |max(high) - P_ref|)` for NEUTRAL / STAND_ASIDE, over the bars of `[T, T + H]`; `opposing_level_rate` stays NULL until step 4 defines levels and stops
  (part 2 D4). Built in part 6 (`mcd_worker/statistics/`).

<!-- build step 3 part 6 decisions, resolved 2026-10-03 -->

- **RESOLVED 2026-10-03 (Davin) - build step 3 part 6 decisions (`state_statistics` and the n >= 30 gate, `docs/handoffs/2026-10-03-1000-step3-part6.md` section 6), all confirmed as built.** (1) strict window integrity stays: an outcome needs every M5 bar of its window, so an occurrence whose window spans
  a closure or a gap is left out of n and is never stretched; (2) ADR-022 stays as written: n counts cycle occurrences (not independent episodes); (3) the choice of which readings count as occurrences (CAUTIONARY readings, readings under enforced RETUNING) is DEFERRED to the B4
  historical replay, to be decided on the real counts; (4) the Q9 (b) arithmetic is recorded in `docs/STACK-D-ARCHITECTURE.md` section 2.8 (done in part 7); (5) all the smaller builder's calls of hand-off section 6 stay as built (the `PROVISIONAL` reasons and words, `NO_HISTORY` for a series never seen,
  one bias per state in a series, the golden rows under `mcd_worker/tests/data/`).

<!-- session 2026-10-03 step3-phase-a-commit, resolved -->

- **RESOLVED 2026-10-03 — session B's findings F1 to F5 on build step 3 Phase A** (check: `docs/handoffs/2026-10-03-1415-step3-session-b-check.md`; Davin's answers applied in `docs/handoffs/2026-10-03-1510-step3-commit.md`).
  **F1** "a detection mismatch gives CAUTIONARY" was not met as written (the specs and tests end the reading STALE or INVALID): option (a), the words changed, not the MCDs: architecture 2.4 and 2.11 and standard T6 say CAUTIONARY is recorded at tier 1 and the checks continue; `sensors-worker.pg.spec.ts` has the scenario through the whole worker (STALE with `[DETECTION_MISMATCH, NO_STATS_AT_SLOT]`, on M5 and on M15); no MCD version change.
  **F2** item 7 ("during a promote every sensor reports CAUTIONARY") holds only with `SENSOR_RETUNING_ENFORCED=true`: architecture 2.11 item 7 says enforcement defaults to false in production until the B5 promote rehearsal. **F3** "flag off until all nine items pass" was out of date: architecture 2.9 and 2.11 item 9, standard R14 and section 13 say `shadow` requires items 1 to 6 and `live` all nine (Q7).
  **F4** runbook section 7 said a missing interpreter is retried three times: it is discarded at once (as is a refused configuration, exit 2); a crash, a timeout and a database failure are retried. **F5** `mcd_worker/guards.py` now also refuses "percent", "percentage" and the plural in free texts (whole words, any case).
  Also resolved here: part 7's open item "the `DETECTION_MISMATCH` scenario through the worker is not in a spec" (it is, with F1).

<!-- session 2026-10-03 step3-sync-kit, resolved -->

- **RESOLVED 2026-10-03 — the open items of the Phase A commit hand-off that the sync-kit order closed** (`docs/handoffs/2026-10-03-1535-step3-sync-kit.md`). (a) The standard's version: PATCH **1.0.5**, header "Version 1.0.5, 3 October 2026 (PATCH: align R14, T6 and §13 with Decision Q7 and approved MCD specs)", commit `66dca628`. (b) `docs/handoffs/2026-10-02-1635-step2-commit.md` was untracked and linked from two step 3 hand-offs: it is committed with the step 3 commit hand-off in `66dca628`. (c) `scripts/sync-sensor-kit.js` "not built": built and committed in `4797ffa8` (the runbook's 34 files in `railway-gateway/sensors/`, `npm run sync:sensor-kit` and `check:sensor-kit`, 58 tests).
  The text of the open items as the Phase A wrap-up left them: "(3) before B0, `sync-sensor-kit.js` and Python in the Railway image; before B4, a statistics command and a point-in-time replay; (4) the standard's header says 1.0.4 although R14, T6 and section 13 changed: PATCH 1.0.5 or not (Davin); (5) `docs/handoffs/2026-10-02-1635-step2-commit.md` is untracked and linked from two step 3 hand-offs: commit it or not (Davin)." Python in the image, the statistics command and the point-in-time replay stay open.

<!-- session 2026-10-04 step4-part2, resolved -->

- **RESOLVED 2026-10-04 (Davin) — the five readings of the build step 4 part 1 hand-off** (`docs/handoffs/2026-10-04-0156-step4-part1.md` section 6): (1) a data stand-aside is an INVALID or STALE reading with STAND_ASIDE (the primary sensor STALE gives `UPSTREAM_STALE:<id>`, otherwise `UPSTREAM_UNAVAILABLE:<id>`), approved as built; (2) a cycle with no match counts every available sensor as read for caution, approved; (3) MCD3's redundant `UPSTREAM_CAUTIONARY:<id>` echoes are dropped from the reasons a reading carries: **changed in part 2**, with the safeguard that a CAUTIONARY reading keeps them only when nothing else explains the caution; (4) the loader requires the data check as each trader type's first row, approved; (5) `inputs` is an object per sensor and the architecture 3.5 example is corrected in part 7, approved. The rules table of 3.4 was approved as `draft-1` on the same date.

<!-- session 2026-10-04 step4-part3, resolved -->

- **RESOLVED 2026-10-04 (Davin) — the six readings of the build step 4 part 2 hand-off** (`docs/handoffs/2026-10-04-0226-step4-part2.md` section 6), all approved as built: (1) D7 (e) kept as built, a level between the reference price and the zone's far edge counts as the opposing level too (conservative obstacle detection); (2) M15 levels count as structure and as confluence; (3) levels come from every available sensor, not only those the matched rule read; (4) a LONG whose price is below the whole M5 channel has no zones (`NO_ZONE_SOURCES`), noted for Report 1's wording (step 7); (5) the `context_levels` JSON shape `{"M5": {"sr_1": 4369.57, "sr_2": null, ...}, "M15": {...}}` approved (built in part 3); (6) the extended zone audit fields approved. He then ordered part 3 (runner integration, additive `context_levels`, the `SYN` flag, rebuilt fixtures; the 12 MCD envelope hashes byte-identical; standard version bumped; `sync-sensor-kit` verified), which is built: hand-off `docs/handoffs/2026-10-04-0319-step4-part3.md`.

<!-- session 2026-10-04 step4-part4, resolved -->

- **RESOLVED 2026-10-04 (Davin) — the build step 4 part 3 hand-off** (`docs/handoffs/2026-10-04-0319-step4-part3.md`), approved including its decisions 1 to 6: (1) the sensor kit sync list grew in part 3 (45 files) rather than part 5, kept as built; (2) `INPUTS_REFUSED` is a legal `data_status` of a SYN reading; (3) a failed synthesis gives no SYN rows for the cycle (`synthesis.error`); (4) `synthesis` is part of `deterministic_dict`; (5) the gateway's bundle validator allows `context_levels`; (6) the two small gateway edits beyond the bundle type. He ordered parts 1 to 3 committed locally by explicit paths in logical commits (no `git add -A`, no push), which is done (`45d6695d`, `bade01c9`, `091c67fc`, `d44575be`, `46e7f9f8`), and then part 4, built: hand-off `docs/handoffs/2026-10-04-0508-step4-part4.md`.

<!-- session 2026-10-04 step4-part5, resolved -->

- **RESOLVED 2026-10-04 (Davin) — the build step 4 part 4 hand-off** (`docs/handoffs/2026-10-04-0508-step4-part4.md`), approved including its six choices: (1) no foreign keys; (2) the database re-derives the SHA-256 and the JSONB copy of every stored text; (3) **option (a)** for transaction safety: the writer pre-validates readings, zones and every CHECK invariant in TypeScript before the single atomic transaction (built in part 5); (4) retention not defined, kept like `mcd_outputs`; (5) refused readings are logged (built in part 5; counted by part 6's kit); (6) the constants in the database (5 zones, a stop of at least 13) need a new migration to change, and a test must hold `zone_params.yaml`'s `min_stop_distance` to the database's 13 (built in part 5, `sensors-synthesis-rows.spec.ts`). He ordered part 4 committed locally in one clean commit by explicit paths (done: `d800adc5`) and then part 5, built: hand-off `docs/handoffs/2026-10-04-0813-step4-part5.md`.

<!-- session 2026-10-04 step4-part6, resolved -->

- **RESOLVED 2026-10-04 (Davin) — the build step 4 part 5 hand-off** (`docs/handoffs/2026-10-04-0813-step4-part5.md`), approved including its decisions 1 to 5: (1) **keep `SYN_TABLES_MISSING`** (the gateway asks once whether the two SYN tables exist and leaves the SYN rows out if not, so a gateway with `SYN` on before the migration loses no sensor rows); (2) refused readings are **counted from the log lines and the job outcomes** (built in part 6: `--log`, `--jobs`, `--redis`); (3) `context_levels` are read when the job runs and frozen in the stored bundle; (4) the twin of the 25 CHECKs stays a second copy; (5) there is no gateway-side SYN switch (the flag is the engine's). He ordered part 5 committed locally by explicit paths (done: `4302b510`, not pushed) and then part 6, built: hand-off `docs/handoffs/2026-10-04-1118-step4-part6.md`.

<!-- session 2026-10-09 step4-part7, resolved -->

- **RESOLVED 2026-10-09 (Davin's order) — build step 4 part 6 is committed locally as `506018d1`** (25 files by explicit path; hand-off `docs/handoffs/2026-10-04-1118-step4-part6.md`). The work had been kept in `stash@{0}` (`wip-railway-gateway-step4-part6`), restored with `git stash apply` (the stash is still there: applied, not dropped). The one conflict (`davintrade-16-language-localization-remediation/16-language-localization-remediation-manifest-work-completion.md`) was resolved by keeping HEAD's version; the unrelated mobile-app and asset changes were not touched (the status was identical before and after). The restore wrote the 25 files back with CRLF, which failed one spec (the shebang check of `scripts/replay-cycle.js`); they were converted back to LF and the gateway was re-run clean (63 suites, 10 skipped, 2,686 tests, 0 failures; `tsc` clean). **Not resolved by the order:** the six choices of the part 6 hand-off section 6 (still open above). Also found: parts 1 to 5 (`45d6695d` to `4302b510`) are already on `origin/main`, so the "NOT pushed (seven commits)" lines of the older entries are out of date; only `506018d1` (and part 7, uncommitted) are not pushed.
- **RESOLVED 2026-10-09 — build step 4 part 7 is built** (the first golden scenarios, architecture 3.5 and 3.7 corrected, ADR-084 to ADR-092, the runbook's SYN steps, the closing): see the part 7 entry above and `docs/handoffs/2026-10-09-1024-step4-part7.md`. Its own open items are in the part 7 entry of [waiting-on.md](../waiting-on.md).
- **RESOLVED 2026-10-09 (Davin) — the part 7 hand-off** (`docs/handoffs/2026-10-09-1024-step4-part7.md`) is reviewed and approved, **and all 16 golden scenarios are signed** (`approved_by` Davin, `approved_on` 2026-10-09; the hashes recorded when each was generated were left as he reviewed them; `python -B -m mcd_worker.tools.golden check --require-approved` passes with 16 approved, 0 pending, 0 problems). Part 7 was then committed locally by explicit paths (not pushed) and `stash@{0}` (`wip-railway-gateway-step4-part6`, already committed as `506018d1`) was dropped. His other choices of the hand-off section 6 are not answered by this order and stay open in [waiting-on.md](../waiting-on.md).

<!-- session 2026-10-10 step5-part3, resolved -->

- **RESOLVED 2026-10-10 (Davin's order) — build step 5 part 2 is committed locally as `c1d49d9f`** (25 files by explicit path; hand-off `docs/handoffs/2026-10-09-2224-step5-part2.md`), **and the ten readings of its section 6 are approved as built.** The open text this replaces, verbatim:

- Build step 5 part 2 (2026-10-10): structure levels, stop options, room and badge BUILT and NOT committed (Davin: stop after part 2), nothing deployed, no migration, no dependency, nothing in the app imports the module · **part 1 is COMMITTED LOCALLY (`b6cb56ae`, not pushed) after Davin approved the eight readings of its hand-off as built (resolved)** · OPEN, Davin: (1) the ten readings of `docs/handoffs/2026-10-09-2224-step5-part2.md` section 6, built as the default: where a stop option comes from, Min SLD on the stop, the pre-selection, **the badge table's open cells** (conflict, "the trend on M5 and M15", the highest fitting scenario within the cap, none at the 1.50 floor for a counter-trend setup), room and badge on the target's chart level, **degrade when a stored zone disagrees with its levels (an addition)**, the reader all-or-nothing and not in the barrel, the loosened guard for `read/`, `DecimalLike` admits `Rational`, files beyond the plan's list · (2) commit part 2 by explicit path; push `506018d1`, `706852a0`, `6e8d6a2f`, `b6cb56ae` and part 2 · (3) the plan's own to-dos (D12, D13, D14, D16) as in the line below · production must pass `expectedInputsSha256` and `expectedEnvelopeSha256` from the SYN reading to the reader · next: part 3 (the offer check, the Tier-1 blackout, the broker figures) ·

- **RESOLVED 2026-10-10 (Davin's order, in the part 2 session) — build step 5 part 1 is committed locally as `b6cb56ae`** (26 files by explicit path; hand-off `docs/handoffs/2026-10-09-1620-step5-part1.md`), **and the eight readings of its section 6 are approved as built.** The open text this replaces, verbatim:

- Build step 5 part 1 (2026-10-09): arithmetic and sizing (`lib/engine4/`, the oracle `scripts/engine4/oracle.py`, 9 test files with 2,048 tests) BUILT and NOT committed (Davin: do not commit or push), nothing deployed, no migration, no dependency, nothing imports the module yet · **the step 5 plan is APPROVED in full by Davin (D1 to D17, A1 to A7, every recommended option)** (resolved) · OPEN, Davin: (1) the readings of the hand-off `docs/handoffs/2026-10-09-1620-step5-part1.md` section 6, built as the default: **the leverage steps use the fill price (a gap in D3, money maths)**, the broker's maximum lot is a third limit, the counter-trend cap (profile: Trend Countering only; a counter-trend setup lowers Normal to 2.50), no leverage floor above zero, exact underflow figures rounded UP by the template, a self-contradicting broker row refused, targets shown on an underflow, the 2.3 MB fixture · (2) commit part 1 by explicit path; push `506018d1`, `706852a0`, `6e8d6a2f` and part 1 · (3) the plan's own to-dos, none blocks building: D12 provision `ENGINE4_AUDIT_HMAC_KEY` (part 5), D13 the Tier-1 event ids from production `economic_events` (part 3, to go live: until then the check fails closed), D14 counsel on the disclaimer and consent wording (part 7), D16 the red root `tsc` (364 errors, all in the untracked `davintrade-mobile-app/`) · "every mutant killed" is not literally true: 26 of 435 survive as equivalent or unreachable (hand-off section 4) · next: part 2 (structure levels, stop options, room, badge) ·

<!-- session 2026-10-10 step5-part4, resolved -->

- **RESOLVED 2026-10-10 (Davin's order) — build step 5 part 3 is committed locally as `07cc26ec`** (31 files by explicit path; hand-off `docs/handoffs/2026-10-09-2340-step5-part3.md`), **and the thirteen readings of its section 6 are approved as built.** The open text this replaces, verbatim:

- Build step 5 part 3 (2026-10-10): the offer check, the Tier-1 blackout, the broker figures and three readers BUILT and NOT committed (Davin: stop after part 3), nothing deployed, no migration, no dependency, nothing in the app imports the module · **part 2 is COMMITTED LOCALLY (`c1d49d9f`, not pushed) after Davin approved the ten readings of its hand-off as built (resolved)** · OPEN, Davin: (1) the thirteen readings of `docs/handoffs/2026-10-09-2340-step5-part3.md` section 6, built as the default: **the live data status comes from the gateway, not a TypeScript twin (not supplied = not offered)**, what else fails closed beyond the empty list (an incomplete Tier-1 list, an unreadable calendar, an unusable synthesis, no zone or price, bad specs), window edges inclusive and an unknown `time_mode` approximate, what counts as a changed synthesis, what the past-invalidation test uses, half risk from `retuning_observed`, a style notice both ways, the calendar's age is the age of the newest observation, the extra fields of the Tier-1 file, `Number(<bigint>)` allowed by the guard, typed default clients with no cast, files beyond the plan's list · (2) **D13: the four Tier-1 event ids from production `economic_events` (the read-only query is in the hand-off section 9): until then every offer is "not offered: calendar list not set"**, and until the exporter runs on a terminal (F9) "no broker figures" · (3) commit part 3 by explicit path; push `506018d1`, `706852a0`, `6e8d6a2f`, `b6cb56ae`, `c1d49d9f` and part 3 · (4) the plan's other to-dos (D12, D14, D16) · when the ids are in the file, three tests that document the empty state change in the same commit (hand-off section 5) · production must pass `expectedInputsSha256` and `expectedEnvelopeSha256` to the structure reader (part 2) · findings: the calendar's age is the age of the newest observation (rows are written on change), and `lib/economic-events/queries.ts` can return a stale observation (hand-off section 7) · next: part 4 (the single validator and the modal definition) ·

<!-- session 2026-10-10 step5-part5, resolved -->

- **RESOLVED 2026-10-10 (Davin's order) — build step 5 part 4 is committed locally as `eba2b64d`** (20 files by explicit path; hand-off `docs/handoffs/2026-10-10-0320-step5-part4.md`), **the thirteen readings of its section 6 are approved as built, and D12 is approved: a `key_version` integer is stored beside each `user_id_hash`, and an old hash is never recomputed when `ENGINE4_AUDIT_HMAC_KEY` is rotated.** The open text this replaces, verbatim:

- Build step 5 part 4 (2026-10-10): the entry bound, the single validator and the modal definition BUILT and NOT committed (Davin: stop after part 4), nothing deployed, no migration, no dependency, nothing in the app imports the module · **part 3 is COMMITTED LOCALLY (`07cc26ec`, not pushed) after Davin approved the thirteen readings of its hand-off as built (resolved)** · OPEN, Davin: (1) the thirteen readings of `docs/handoffs/2026-10-10-0320-step5-part4.md` section 6, built as the default: what `ValidatedSetup` holds (the validation, the sizing, the scenarios, the underflow help; NOT the badge), the fields (all required, `stopDistance` in dollars, equity read under check 1), an entry is a zone price or a custom entry by its VALUE, the 5% filter before the day range and what is not known refuses a custom entry, the one-day range (closed bars, no minimum count), check 6 is the offer check run again (rows 6, 7 and 9; the blackout is check 5, the broker figures check 7), no broker figures fails check 7, the PASS / FAIL / SKIPPED statuses, the override record above the half-risk pre-set, the modal definition (a zone past its invalidation stays a flagged pill), no separate Engine 4 version string, additive changes to earlier parts · (2) **D12 before part 5: what happens to old hashes when `ENGINE4_AUDIT_HMAC_KEY` is rotated (my default: never recomputed, a key version stored beside each hash)** · (3) D13, the Tier-1 ids (until then check 5 fails for every setup); commit part 4 by explicit path; push `506018d1`, `706852a0`, `6e8d6a2f`, `b6cb56ae`, `c1d49d9f`, `07cc26ec` and part 4 · (4) the plan's other to-dos (D14, D16) · the reader of the M5 bars (`market_data_v6`: `timestamp`, `high`, `low`) is not built (part 6) · production must pass `expectedInputsSha256` and `expectedEnvelopeSha256` to the structure reader (part 2) · next: part 5 (the three tables and stores, a migration FILE) ·

<!-- session 2026-10-10 step5-part6, resolved -->

- **RESOLVED 2026-10-10 (Davin's order) — build step 5 part 5 is committed as `19b8b216` (Davin pushed it later the same day)** (25 files by explicit path; hand-off `docs/handoffs/2026-10-10-0445-step5-part5.md`), **and the twelve readings of its section 6 are approved as built** (the CURRENT profile cascades on deleting the account while the history and the consent record keep `user_id` NULL; the migration is in `prisma/migrations/`; canonical decimal TEXT; the counter-trend cap is also a database rule; an unchanged save writes no snapshot; a missing `ENGINE4_AUDIT_HMAC_KEY` stops every write and only `NODE_ENV=test` uses the public test key; the trigger lets `user_id` go to NULL; what the consent record stores; what `recordConsent` refuses; `ENGINE4_VERSION = '1.0.0'`). The open text this replaces, verbatim:

- Build step 5 part 5 (2026-10-10): the three tables (`user_trade_preferences`, `user_trade_preferences_history`, `trade_consent_records`), the keyed user-id hash and the stores BUILT and NOT committed (Davin: stop after part 5); **the migration `20261010000000_add_engine4_tables` is a FILE, NOT applied** (applied only on a throwaway local PostgreSQL 18, zero drift), nothing deployed, no dependency, nothing in the app imports the module · **part 4 is COMMITTED LOCALLY (`eba2b64d`, not pushed) after Davin approved the thirteen readings of its hand-off and D12 (resolved)** · OPEN, Davin: (1) the twelve readings of `docs/handoffs/2026-10-10-0445-step5-part5.md` section 6, built as the default: **the CURRENT profile cascades on deleting the account while the history and the consent record keep `user_id` NULL (a departure from the order's literal "SET NULL")**, the migration is in `prisma/migrations/` (the order's folder does not exist), the profile figures are canonical decimal TEXT, the counter-trend cap is also a database rule, an unchanged save writes no snapshot, **a missing `ENGINE4_AUDIT_HMAC_KEY` stops every write and only `NODE_ENV=test` uses the public test key**, the trigger lets `user_id` go to NULL (so a `User.id` cannot be changed while audit rows name it), what the consent record stores, what `recordConsent` refuses, `ENGINE4_VERSION = '1.0.0'` · (2) **before any route writes: provision `ENGINE4_AUDIT_HMAC_KEY` (32 characters or more) and `ENGINE4_AUDIT_HMAC_KEY_VERSION` in Vercel, run `prisma migrate status`, and apply this migration (it needs none of the three older pending ones)** · (3) D13, the Tier-1 ids; commit part 5 by explicit path; push the seven local commits (`506018d1`, `706852a0`, `6e8d6a2f`, `b6cb56ae`, `c1d49d9f`, `07cc26ec`, `eba2b64d`) and part 5 · (4) retention (7 years, architecture 7.5) has no job and the trigger forbids a DELETE, so the first retention job needs its own decision · (5) D14, D16 of the plan · next: part 6 (the routes, the first callers of the stores, and the reader of the M5 bars) ·

<!-- session 2026-10-10 step5-part7, resolved -->

- **RESOLVED 2026-10-10 (Davin's order) — build step 5 part 6 is committed locally as `b60f5223`** (44 files by explicit path, one of them part 6's sixth route-layer test file, which the order's list had left out; hand-off `docs/handoffs/2026-10-10-0840-step5-part6.md`; not pushed), **and all the decisions of its section 6 are approved as built** (the consent route requires `shownSetupSha256`; one submit, one record through a Redis guard that fails open; a `shadow` SYN reading is offered and the flag reported; the badge is decided on the server and not when the levels cannot be read; the template and disclaimer versions are DRAFT strings; the names and shapes of the routes). The open text this replaces, verbatim:

- Build step 5 part 6 (2026-10-10): the four routes `app/api/engine4/{profile,offer,size,consent}`, the route layer `lib/engine4/server/` and the readers of the closed M5 bars and of one stored synthesis reading BUILT and NOT committed (Davin: stop after part 6); **off unless `ENGINE4_REPORT2_ENABLED` is exactly `true` (set nowhere), 404 to everybody otherwise**, nothing deployed, no migration, no dependency, nothing in the app calls the routes · **part 5 is COMMITTED (`19b8b216`) and PUSHED (Davin pushed everything through it while part 6 was built) after he approved the twelve readings of its hand-off as built (resolved)** · OPEN, Davin: (1) the readings of `docs/handoffs/2026-10-10-0840-step5-part6.md` section 6, built as the default: **the consent route requires `shownSetupSha256` and refuses a setup that is not the one shown (409 `SETUP_CHANGED`)** (3); **one submit writes one record through a Redis guard that fails open, not a database guarantee: as built, or a unique `submission_id` column in the part 5 migration, or both (recommended before the flag goes live)** (4); **a `shadow` SYN reading is offered like a `live` one, the flag is reported** (6); the badge is decided on the server and not decided when the levels cannot be read (7); the template and disclaimer versions are DRAFT strings (8); the names and shapes of the routes (1) · (2) **before the flag goes on: provision `ENGINE4_AUDIT_HMAC_KEY` (32 characters or more) and its version, `REDIS_URL` and `MARKET_GATEWAY_URL` / `MARKET_GATEWAY_API_KEY` where the routes run, run `prisma migrate status`, apply the part 5 migration** · (3) D13, the Tier-1 ids; commit part 6 by explicit path · (4) **RESOLVED while part 6 was built: the push, and D16 (Davin's commits `00470ef3`, `c72f95bd` and `f1adf52d` fixed the 5 errors his `6674f302` had added and excluded `davintrade-mobile-app` in `tsconfig.json`; the root `tsc` exits 0 with 0 errors)** · (5) retention, D14 · still true: no rate limit and no `Origin` check on the routes; the two new market readers never ran against a real database; the Redis guard cannot stop two racing presses when Redis is down · next: part 7 (Report 2, the modal and the card) ·

<!-- session 2026-10-10 step5-part8, resolved -->

- **RESOLVED 2026-10-10 (Davin's order) - build step 5 part 7 is committed locally as `913d4f28`** (74 files by explicit path, the hook ran clean, not pushed) after he approved all 11 decisions of its hand-off section 6 as built (money as unconverted dollars through `formatChargedAmount`; the template and disclaimer versions `draft-1`; a custom entry offers only a custom stop; the swap is not shown; the calendar's age is not shown; the consent bar's id tracking; the modal sizes every settled set of fields; the 177 translations are drafts; the allowed range rounded inward; a figure in a sentence is a placeholder; the preview route is local only).

- The part 7 entry as it stood before (verbatim, replaced in [waiting-on](../waiting-on.md) by a shorter line):

  Build step 5 part 7 (2026-10-10): Report 2's UI BUILT and NOT committed (Davin: stop after part 7): `lib/engine4/templates/` (the fixed template, its 177 words, its messages, the browser's prechecks), `components/report2/` (the Trade Setup modal, the card, the pills, the stop picker, the scenario table, the risk pair, the consent bar, the notices), 177 `report2.*` keys in all 19 dictionaries, and the development preview `app/dev/report2` (404 in production); nothing deployed, no migration, no dependency, **nothing in the product opens the modal**, the routes stay off unless `ENGINE4_REPORT2_ENABLED` is exactly `true` · **part 6 is COMMITTED LOCALLY (`b60f5223`, not pushed) after Davin approved all the decisions of its hand-off section 6 as built (resolved)** · OPEN, Davin: (1) the readings of `docs/handoffs/2026-10-10-1340-step5-part7.md` section 6, built as the default: **money is unconverted dollars through `formatChargedAmount`, not `formatCurrency()`** (1); **the version strings moved to the template as `draft-1`, two pinned tests changed** (2); **a custom entry has only a custom stop, no list of structural stops (the `size` answer does not carry the options; a small server change)** (3); **the swap is not shown (`ValidatedSetup` has no swap; a server change and his decision on its sign and unit)** (4); the calendar's age is not shown (5); **the 177 translations are drafts of mine that no native speaker has read, and the nine `DRAFT_TEXT_KEYS` wait for counsel (D14)** (8) · (2) commit part 7 by explicit path, and push `b60f5223` with it when he decides · (3) a mutation pass over `templates/` and the consent bar if he wants one (none was run) · (4) the gated specs (`engine4-tables`, `engine4-routes`) were not run this session: run them once on a scratch PostgreSQL before the flag goes on · still true: `ENGINE4_AUDIT_HMAC_KEY`, `REDIS_URL` and the gateway variables, the part 5 migration, D13 (the Tier-1 ids), a unique `submission_id` column (recommended), retention, no rate limit and no `Origin` check · next: part 8 (worked examples, document corrections, runbook, closing), then a session B check of step 5 ·

<!-- session 2026-10-11 step5-part8-approval, resolved -->

- **RESOLVED 2026-10-11 (Davin's chat order) - the ten build step 5 worked examples are APPROVED**, and he approved the readings of the part 8 hand-off section 6 as built (6.8's $500 case is also a leverage shortfall; examples 02 and 03 sized at 1.50%; a Tier-1 release ahead is also a holding-window warning with its edge unprobed; the ADR wording; the other six). The Executor wrote `APPROVED`, `Davin` and `2026-10-11` into the ten `approval.json` on his order, hashes untouched; `python scripts/engine4/worked_examples.py check --require-approved` and `ENGINE4_REQUIRE_APPROVED=1 npx jest __tests__/lib/engine4/worked-examples.test.ts` both exit 0. Part 8 was committed locally the same day (not pushed).

- The part 8 entry as it stood before (verbatim, replaced in [waiting-on](../waiting-on.md) by a shorter line):

  Build step 5 part 8 (2026-10-10, the last part): the worked examples, the document corrections, ADR-093 to ADR-097, the runbook and the closing BUILT and NOT committed (Davin: stop after part 8); **build step 5 is complete in code (parts 1 to 8)**; part 7 is COMMITTED LOCALLY (`913d4f28`, not pushed; `b60f5223` is already on `origin/main`) · OPEN, Davin: (1) **approve the ten worked examples one by one** (`__tests__/lib/engine4/worked-examples/*/review.md`, then `approval.json`; `python scripts/engine4/worked_examples.py check --require-approved` and `ENGINE4_REQUIRE_APPROVED=1 npx jest __tests__/lib/engine4/worked-examples.test.ts` fail until he does) · (2) the readings of `docs/handoffs/2026-10-10-1526-step5-part8.md` section 6, built as the default: **6.8's $500 case is also a leverage shortfall (2) and is rewritten with two causes**, examples 02 and 03 are sized at 1.50% (3), a Tier-1 release ahead is also a holding-window warning and that warning's edge is unprobed (4), the ADR wording is mine (8) · (3) **the `submission_id` column: decide BEFORE applying the migration** (runbook E0a) · (4) commit part 8 by explicit path and push `913d4f28` with it when he decides · (5) before the flag goes on, `docs/runbooks/deploy-stack-d-step5.md`: `ENGINE4_AUDIT_HMAC_KEY` and its version, `REDIS_URL`, `MARKET_GATEWAY_URL` / `MARKET_GATEWAY_API_KEY`, the migration (and which database holds `User`, E0b), D13 (the Tier-1 ids), F9 (the `symbol_specs` exporter), the two gated specs, D14 and a native read · still true: retention (7 years) has no job and the trigger forbids a DELETE, no rate limit and no `Origin` check, F11 (the account-deletion job) · next: a session B check of build step 5, then steps 6 and 7 ·

<!-- session 2026-10-13 step6-part5, resolved -->

- **RESOLVED 2026-10-13 (Davin's chat order) — the dispatch matrix `routing-v1` is APPROVED** (`config/intake/matrix-review/approval.json`: status APPROVED, approved by Davin, 2026-10-13, `content_sha256` untouched; `python scripts/intake/matrix_tool.py check --require-approved` exits 0 with 0 problems), **and he approved the sixteen readings of the part 4 hand-off section 6 as built**, reading 6 included: D2 (b) stays as written in `routing-v1`, so the trend sensors are warnings in the counter-trend readings and Direction gives the whole board there (a different rule would be a `routing-v2` change in `warnings.ts`, the Python tool and the matrix notes). Parts 1 to 4 are on `origin/main` (`ff0e5899`).

- The part 4 entry as it stood before (verbatim, replaced in [waiting-on](../waiting-on.md) by a shorter line):

  Build step 6 part 4 (2026-10-13): the snapshot reader, the sensor board, the dispatch matrix and the router (`lib/intake/{slots,facts,matrix,warnings,board,router}.ts`, `lib/intake/read/{snapshot,events,profile}.ts`, `config/intake/dispatch-matrix.v1.json`, `scripts/intake/matrix_tool.py`, `config/intake/matrix-review/`) BUILT and COMMITTED LOCALLY (`b1707852`, `1a7991b0`, `101ace91`); the `git push origin main` was REFUSED by the pre-push hook (the two failures below), so NOT pushed; nothing deployed or migrated, no dependency, nothing wired; 33 suites and 2,289 tests in `__tests__/lib/intake`, a gated PostgreSQL spec of 23 on PostgreSQL 18.1, mutation check 1,449 of 1,487 killed on the TypeScript (the 38 alive read) and 505 of 523 on a sample of the review tool (the 18 alive read) · OPEN, Davin: (1) **read `config/intake/matrix-review/review.md` and approve the matrix** (edit `approval.json`: status, name, date; `python scripts/intake/matrix_tool.py check --require-approved` is the gate), above all the lines "For Direction, M\* is every live sensor": D2 (b) as written makes the trend sensors warnings in the counter-trend readings (2) the readings of the part 4 hand-off section 6, the first six matter most ([hand-off](../../../docs/handoffs/2026-10-13-0810-step6-part4.md)) (3) before part 6: the knowledge domains per intent live in the matrix and the knowledge service must read them from it · still true: **two tests of the whole-repository run fail on this Windows checkout for local reasons** (`__tests__/lib/engine4/levels.test.ts`: `zone_params.yaml` is CRLF here and its regex needs LF; `__tests__/pages/affiliate/statements.test.tsx`: the machine's default locale is `th-TH` and the test expects `July 2026`); not touched, Davin's call · the profile reader has no gated test (needs the user schema); the 4.4 sample board in the architecture is still the first sketch (part 10); the Python-backed Jest suites skip silently without a working `python` plus `jsonschema` and `yaml` (gotchas file) · next: part 5 (gate, orchestrator, routes and the packet) ·

<!-- session 2026-10-19 market-data-v6-named-columns, resolved -->

- **RESOLVED 2026-10-19 (Davin's chat order, branch `claude/gallant-ptolemy-pdy5tr`) — operation-service's channel proxy knows `fractal_edt`.** `operation-service/src/market-data/market-data.schemas.ts` has `CHANNEL_SOURCES` (the seven centroid variants and the fractal EDT) and `channelColumns()` (mirrors `lib/active-indicator/sources.ts`: `fractal_uoedt`, `fractal_best_fl`, `fractal_loedt`); `MarketDataService` validates against that list and reads those columns; the operation-service mirror of `MarketDataV6` gained the three fractal columns (they exist since `20260705000000_add_market_data_v6`; `prisma generate` only). For CC-F parity the monolith route's flag-off check accepts the same 8 sources. Held by `operation-service/src/market-data/market-data-v6-select.guard.spec.ts` (the sources pinned to the monolith's list; every source's columns in the mirror and in the monolith's schema) and both stacks' channel tests; the real `MarketDataService` returned the fractal channel on a throwaway PostgreSQL 16.

- Step 2 part 6 item (c) as it stood before (verbatim, replaced in [waiting-on](../waiting-on.md) by a shorter line):

  (c) With `MIGRATE_MARKET_DATA_CHANNEL=true` the route resolves the setting first and forwards the indicator to operation-service, but operation-service does not know `fractal_edt`: with the fractal EDT active
  that path answers 400. The flag defaults off; operation-service was not touched (out of scope).

<!-- Next.js 16.4.6 bump, resolved 2026-11-22 -->

- Next.js 16.4.6 bump (2026-11-22; [session entry](../current-state.md)): **RESOLVED 2026-11-22 (Davin).** Merged as [PR #532](https://github.com/ripper7375/trading-alerts-saas-public/pull/532) at 14:29Z (`0c0102e4`: `package.json` six lines and `pnpm-lock.yaml`, after 28 of 28 green checks: tsc, lint, build, `test:ci` 641 suites and 21,653 tests, audit gate); the Vercel production deployment succeeded at 14:32Z, and Davin then signed in on production with Google and with the email form: both worked, so no rollback was needed. Not a security patch: 16.4.5 already fixed the 7 advisories of 16 to 19 Nov. The Vercel preview of the PR could not finish a Google sign-in (`redirect_uri_mismatch`: no `*.vercel.app` host is in Google’s allow-list), which is why the callback leg and the session were tested on production. Not tried: the reply stream under `next start` (Vercel does not run that server). The local main checkout, 49 commits behind `origin/main` that evening, was moved to it the same night with `git reset --keep`.

## Resolved items moved on 2026-11-25 (during waiting-on.md slimming)

- **Terminal B feed lag (2026-11-20):** fixed by copying A's throttled `.ex5` builds (`8db6c851`) to B on 2026-11-19 and verified across 209/210 rounds through the US session.
- **Collector switch dry rehearsal (2026-11-21):** ran in closed window (`02:33Z–03:05Z`, no `FORCE`), switched collector to B for 14 min and restored A byte-identically; Monday open check passed 12/12 cycles.
- **Stage B3 window selection & Watchdog recency deploy (2026-11-23):** Advisor D1 option (b) settled B3 = 19–25 Nov UTC; recency filter `d2d78f762cf0` deployed at `01:56Z` (superseded next step by D4 drift patch `98543acd7af9`).
- **Dependabot initial cleanup (2026-11-21):** PR #520 merged (`fccced7c`) and dismissed 5,408 non-production alerts (leaving 90 live alerts).
- **CI red on `main` items 1–4 (2026-10-31):** production audit gate exception/override, `PRODUCTION_DIRECT_URL` secret reset, Secrets Detection dotless placeholder fix, and manual-only E2E workflow all fixed.
- **Credential clean-up Steps 0–5 & 8 (2026-10-31) & Ruleset Stage 1 (2026-11-21):** staging passwords rotated, unused GitHub secrets removed, aliases enforced (Rule 9), and Ruleset `27789976` activated on `main`.
- **Developer machine Node 24.22.3 upgrade (2026-11-23):** both PCs moved to `24.22.3` with global `pnpm@10.34.9` and Git `2.56.1.windows.1`.

## Resolved 2026-12-15: Node 24.22.3 floor, the finished part

- **Node 24.22.3 floor & Brotli guard (`e6fd6494`, 2026-11-12), done:**
  Developer machine upgraded to `24.22.3`; guard deployed 2026-11-17. **Done 2026-11-29:** all four Railway
  services live on `24.22.3` from pinned Dockerfiles: `operation-service` (`757879a3`) and its worker
  (`6fa87ed6`), [PR #550](https://github.com/ripper7375/trading-alerts-saas-public/pull/550) `c86e8091`;
  `railway-gateway` (`bbad6192`, Python `3.11.18`), [PR #552](https://github.com/ripper7375/trading-alerts-saas-public/pull/552)
  `7fbac9d0`; `money-service` (`6e30b8d7`, healthcheck `/health`, draining seconds 30),
  [PR #553](https://github.com/ripper7375/trading-alerts-saas-public/pull/553) `3db3cea8`
  ([handoff](../../../docs/handoffs/2026-11-29-money-service-dockerfile-pr.md)).

## Resolved 2026-12-16: WS-20 and WS-21 session hardening

Moved from `waiting-on.md`, verbatim. The status register of the order records both as deployed and verified: WS-20 on
2026-12-15 (money-service deployed last; OAuth and admin sign-in checked live) and WS-21 on 2026-12-16 (smoke tests 1 and 2
passed, the notice seen once on the login page).

- **WS-20 sign-in second step (2026-12-15) — pushed, money-service NOT deployed, OPEN (Davin):** after Vercel and
  operation-service are deployed and checked, deploy money-service by hand, last, at low traffic; every admin signs in once
  more; then the smoke test. Order, deviations and handoff are in the gitignored security folder. WS-22 follows (draft).
- **WS-21 sign-in alerts and "session ended" notice (2026-12-16) — pushed, deploy check and smoke test OPEN (Davin):** after Vercel and
  operation-service (and its worker) are live: one mail and alert for a new browser, none for the same one; browser B ended from A shows the
  notice once (the cookie from the `jwt` callback is unverified in a browser). money-service untouched. Details in the security folder.

## Resolved 2026-12-16: WS-22 two-device limit

Moved from `waiting-on.md`, verbatim. The status register of the order records WS-22 as deployed and verified on 2026-12-16
(Vercel, operation-service and its worker live; the live smoke test passed).

- **WS-22 two-device limit (2026-12-16) — pushed, deploy check and smoke test OPEN (Davin):** after Vercel and operation-service
  (and its worker) are live: sign in on A, then B; wait 6 minutes, use A, sign in on C: B is signed out (within about 30 s, an open
  socket 90 s), sees the notice and the mail names it; A and C work; after signing out one device the next sign-in signs out nobody.
  money-service untouched. Details in the security folder.

## Resolved 2026-12-16

Moved from `waiting-on.md`. The grants: applied to `<PROD_DB>`, verified and pushed (`5523c098`; Davin, 2026-12-16). WS-8b:
deployed and smoke-tested 2026-12-16 (status register of the gitignored security plan). Original text:

- **`money_svc` Stripe write grants (2026-12-16) — OPEN (Davin: commit, then apply):** Part A (`e3209e0d`) matched
  `roles.sql` to the `<PROD_DB>` table grants. Part B (Davin approved: `Notification`, `Invoice`, `TrialGrant`) is
  scratch-verified, ready for commit, **not on `<PROD_DB>`**: until then `notification.create`, `invoice.upsert` and
  `trialGrant.upsert` are refused there. Apply `20261216000000_grant_money_svc_stripe_write_tables` **alone**:
  `prisma db execute --file <its migration.sql>`, then `prisma migrate resolve --applied <name>`, both with
  `--config prisma.production.config.ts`. Never `migrate deploy` (it would also apply `20261114000000`).
- **WS-8b two-factor code limit (2026-12-16) — pushed, deploy check and smoke test OPEN (Davin):** after Vercel and operation-service
  (and its worker) are live: on a test account, 10 wrong codes over two sign-ins, then the next code of a third sign-in is refused (wait
  15 minutes afterwards). money-service untouched. Details in the security folder.

## Resolved 2026-12-16: chat reconnect replayed an expired token (WS-23 Deviation 8)

Moved from `waiting-on.md`. Fixed in `e32598b5` (`lib/socket-client.ts`: a fresh token on every reconnect), on
`origin/main`; tests include a local Socket.IO server with the chat stack's own verifier. Not tried against a live chat
server (the chat VPS is paused). Original text:

- **Chat reconnect replays an expired token (found 2026-12-16) — BACKLOG, no order:** older than WS-23. After a dropped network more
  than 5 minutes after connecting, Socket.IO sends the first token again, the chat server refuses it and a signed-in user continues
  as a guest (read in the code, not reproduced). Likely fix: fetch a fresh token on every connection attempt (`lib/socket-client.ts`).

## Resolved 2026-12-16: WS-19 verified Postgres TLS, initial activation

Moved from `waiting-on.md`. `main` is pushed through `9ed400af` (`04c93ed7` operation-service, `f83b245b` monolith).
Davin then set `POSTGRES_CA_CERT` to the `<PROD_DB>` `CN=root-ca` PEM (valid `2025-11-22` to `2028-02-20`) on Vercel
Production (type `Config`, not Secret), Railway `operation-service` and Railway `operation-service-worker`;
`money-service` is left out on purpose. He verified live that all post-deploy checks are clean (2026-12-16; not
re-checked by the Executor). The root rotation stays open as a scheduled watch in `waiting-on.md`. Original text:

- **WS-19 verified Postgres TLS (2026-12-16) — committed (`04c93ed7`, `f83b245b`), not pushed, OPEN (Davin):** push `main`, then,
  as the final manual step, set `POSTGRES_CA_CERT` (Vercel, `operation-service` and its worker; not `money-service`), and set a
  reminder for the root rotation. Steps, dates and rollback: the WS-19 handoff (gitignored security folder).

## Resolved 2026-12-16: WS-18 nonce CSP, public Production check

Moved from `waiting-on.md`. Stage 2 (enforced, `d7569d18`, `af4ca945`) is on `origin/main`. Checked on
`https://www.davintrade.app` `/`, `/pricing`, `/th`, `/academy`, `/econ-news` (Davin's order, 2026-12-16):
`Content-Security-Policy` with `'nonce-...' 'strict-dynamic'`, 0 CSP errors. The Executor re-read the five response headers
only (all 200, both directives present), not the browser console. The optional signed-in/admin console check stays open
in `waiting-on.md`. Original text:

- **WS-18 nonce CSP, Stage 2 enforced (2026-12-16) — pushed (`d7569d18`, `af4ca945`, on `origin/main`), OPTIONAL check
  (Davin):** passed on the Vercel Preview (Davin, 0 app CSP errors). If wanted, a signed-in and admin sanity check on
  Production: DevTools console (no report is collected anywhere), and `nonce=` on every `/_next/static` script in
  `view-source` of `/pricing`. Rollback: revert `d7569d18` and redeploy. Known gaps: gitignored security plan, §5 WS-18
  Stage 2 Deviations 3 to 5.

## Resolved 2026-12-16: React #418 hydration error not reproducible on Production

Moved from `waiting-on.md`. Checked on `https://www.davintrade.app` `/`, `/pricing`, `/th`, `/academy`, `/econ-news`
(Davin's order, 2026-12-16): no hydration error in the console and client interactivity works. The local build's error is
attributed to running without a live database. `/terms` and `/help`, also in the original list, were not part of this
check. Original text:

- **React #418 hydration error on public pages (found 2026-12-16) — UNVERIFIED, not to be investigated now (Davin):** seen on
  `/`, `/pricing`, `/terms`, `/help`, `/academy`, `/econ-news`, `/th` in a local production build without a database, with and
  without WS-18. Production not checked.

## Resolved 2026-12-16: WS-12b session hardening

Moved from `waiting-on.md`, verbatim:

- **WS-12b session hardening (2026-12-15) — DEPLOYED and smoke-tested (Davin):** grant applied, all services live.

## Resolved 2026-12-25: Node.js security release of 2026-12-09, Railway images

- **Node.js security release of 2026-12-09, images part, done:** [PR #575](https://github.com/ripper7375/trading-alerts-saas-public/pull/575)
  (merged 2026-12-10) pinned `node:24.24.0-bookworm-slim` by digest in the three service Dockerfiles. Railway build
  logs of 2026-12-25 pull that digest. CVE reading of 2026-12-10: the listed CVEs need APIs that a search of `app/`,
  `lib/` and the service sources did not find in use (`http2` server, SNI contexts, mTLS, custom `https.Agent`,
  Permission Model); the bundled `llhttp`, `openssl`, `undici` and `zstd` updates were the reason to take it.
  Parts still open: [waiting-on](../waiting-on.md).

## Resolved 2026-12-27: M4 merge, and the PR-and-check rule on `main`

Moved from `waiting-on.md`, verbatim (M4 was merged as PR 641; the ruleset read on 2026-12-27 has the
`pull_request` and `required_status_checks` rules). What is still open is in [waiting-on](../waiting-on.md).

- **Reseller View Bonus v2 M4 (2026-12-23) - OPEN (Davin):** draft PR from `feat/reseller-view-bonus-m4`, not merged.
  `20261222030000` and `20261222040000` are applied to `<PROD_DB>` (Davin, 2026-12-23). Needs: sign off the
  `money-service` change before the merge, and Pre-M4 (Wise Business USD batch groups) before
  `RESELLER_WISE_PAYOUT_ENABLED=true`. See the [handoff](../../../docs/handoffs/2026-12-22-reseller-view-bonus-m4.md).
  Also before it goes on (2026-12-27): try a batch cancel in the Wise sandbox; the fix (claims released only on
  group `CANCELLED`, Cancel pressed again while Wise works) is tested against Wise's docs, not Wise.
- **Ruleset Stage 2 on `main` (2026-11-21) — OPEN (Davin):** Stage 1 (`27789976`, no delete/force-push)
  is active. Stage 2 (PR required + checks) is drafted in gitignored
  `davintrade-security-monitoring-pipeline/rulesets/README.md` and needs Davin's explicit sign-off.

## Resolved 2026-12-29 (state gap check)

- **Payout-change notice wording:** fixed by `7c5de897`; `money-service` was last deployed at `0bc28246`, which
  contains it. In-app alert messages stay in English, as for every alert type.
- **`application.pg.spec.ts` checksummed `wallet()` (View Bonus M1):** done by `1b1a0abf` (2026-12-26).
- **Migrations `20261019000000_add_user_deleted_at` and `20261021000000_add_subscription_management_fields`:**
  no longer pending on Production (migration check of 2026-12-28).
- **Commit bundle reminder:** the linked handoff and archive files are tracked.

### Original text

- **Payout-change notice says "affiliate account" (2026-12-23) - deferred by Davin to the M0 / polish follow-up:** fix
  before `RESELLER_WISE_PAYOUT_ENABLED` goes on (`operation-service` email `payoutDetails.body` and the in-app alert,
  all locales; `lib/email/i18n/` is its byte twin).
